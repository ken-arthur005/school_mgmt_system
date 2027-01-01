import { type Db, schema, type Tx } from '@school-mgmt/db';
import {
  IMPORT_FIELDS,
  type ImportCheck,
  type ImportClasses,
  type ImportColumns,
  type ImportDecisions,
  type ImportDraftResponse,
  type ImportField,
  type ImportJob,
  type ImportLeftOut,
  type ImportRun,
  type ImportUploadQuery,
  type ImportUploadResponse,
  uuidv7,
} from '@school-mgmt/shared';
import { inArray, sql } from 'drizzle-orm';
import type { AuthUser } from '../../access';
import { badRequest, notFound } from '../../plugins/errors';
import type { Services } from '../../services';
import { nextAdmissionNumbers } from '../enrolment/admission-numbers';
import { currentYear, startInYear } from '../enrolment/service';
import { familyNameFor } from '../families/service';
import { conflict, setupChange } from '../setup/change';
import { checkImport, type ImportPlan } from './check';
import { writtenClass } from './class-names';
import { guessColumns } from './guess-columns';
import { readSheet, type SheetRow } from './read-sheet';
import * as repo from './repo';

const SAMPLE_ROWS = 3;

// --- Reading an import -----------------------------------------------------------------------------

function columnsOf(job: repo.JobRow): (ImportField | null)[] {
  const columns: (ImportField | null)[] = job.headings.map(() => null);
  for (const field of IMPORT_FIELDS) {
    const index = job.columnMatches[field];
    if (index !== undefined && index < columns.length) columns[index] = field;
  }
  return columns;
}

const matchesOf = (columns: readonly (ImportField | null)[]): Record<string, number> =>
  Object.fromEntries(columns.flatMap((field, index) => (field === null ? [] : [[field, index]])));

async function describe(db: Db | Tx, job: repo.JobRow): Promise<ImportJob> {
  const samples = await repo.listFirstRows(db, job.id, SAMPLE_ROWS);
  const counts = await repo.countRows(db, job.id);
  const counted = (outcome: string) => counts.find((row) => row.outcome === outcome)?.rows ?? 0;
  return {
    id: job.id,
    status: job.status,
    yearName: job.yearName,
    rowCount: counts.reduce((sum, row) => sum + row.rows, 0),
    headings: job.headings,
    samples: samples.flatMap((row) => (row.cells === null ? [] : [row.cells])),
    columns: columnsOf(job),
    classId: job.classId,
    consentConfirmed: job.consentConfirmedAt !== null,
    counts:
      job.status === 'imported'
        ? {
            added: counted('added'),
            existing: counted('existing'),
            leftOut: counted('left_out'),
          }
        : null,
  };
}

async function jobOrFail(db: Db | Tx, user: AuthUser, id: string): Promise<repo.JobRow> {
  const job = await repo.findJob(db, { schoolId: user.schoolId, id });
  if (job === null) throw notFound('We could not find this import.');
  return job;
}

function checkDraft(job: repo.JobRow): void {
  if (job.status !== 'draft') {
    throw conflict('import_finished', 'This import is already finished.');
  }
}

export async function getDraft(
  { db }: Services,
  { schoolId }: AuthUser,
): Promise<ImportDraftResponse> {
  const job = await repo.findDraft(db, { schoolId });
  return { job: job === null ? null : await describe(db, job) };
}

export async function getJob({ db }: Services, user: AuthUser, id: string): Promise<ImportJob> {
  return describe(db, await jobOrFail(db, user, id));
}

/** Reads everything the check needs, one moment's picture of the records. */
async function runCheck(db: Db | Tx, user: AuthUser, job: repo.JobRow, today: string) {
  const { schoolId } = user;
  const inYear = { schoolId, academicYearId: job.academicYearId };
  const rows = await repo.listRows(db, job.id);
  return checkImport({
    headings: job.headings,
    columns: columnsOf(job),
    rows: rows.map((row) => ({ ...row, cells: row.cells ?? [] })),
    classId: job.classId,
    classMatches: job.classMatches,
    consentConfirmed: job.consentConfirmedAt !== null,
    decisions: await repo.listDecisions(db, job.id),
    classes: await repo.listClasses(db, inYear),
    students: await repo.listStudents(db, inYear),
    guardians: await repo.listGuardians(db, { schoolId }),
    links: await repo.listLinks(db, { schoolId }),
    today,
  });
}

export async function getCheck(
  { db }: Services,
  user: AuthUser,
  id: string,
  today: string,
): Promise<ImportCheck> {
  return db.transaction(
    async (tx) => {
      const job = await jobOrFail(tx, user, id);
      checkDraft(job);
      return (await runCheck(tx, user, job, today)).check;
    },
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  );
}

// --- Preparing it ----------------------------------------------------------------------------------

/** Answers that still hold in a corrected file: every row they mention is exactly as it was. */
function keptDecisions(
  decisions: Awaited<ReturnType<typeof repo.listDecisions>>,
  unchanged: ReadonlySet<number>,
) {
  return decisions.filter(({ key }) =>
    key
      .split(/[:,]/)
      .filter((part) => /^r?\d+(\.\d)?$/.test(part))
      .every((part) => unchanged.has(Number.parseInt(part.replace('r', ''), 10))),
  );
}

const contents = (row: { cells: readonly string[] | null }) => (row.cells ?? []).join('\u0000');

/**
 * Starts an import, or puts a corrected file in place of the unfinished one. What the office
 * already chose is kept wherever it still fits. The file itself is not stored.
 */
export async function upload(
  services: Services,
  user: AuthUser,
  file: unknown,
  { sheet: sheetIndex, replaces }: ImportUploadQuery,
  today: string,
): Promise<ImportUploadResponse> {
  if (!Buffer.isBuffer(file)) throw badRequest('Please choose an Excel or CSV file.');
  const sheet = readSheet(file, sheetIndex);
  if (sheet.kind === 'choose_sheet') return sheet;
  const { schoolId, userId: createdBy } = user;

  const jobId = await setupChange(services, user, async (tx) => {
    const year = await currentYear(tx, user, today);
    const draft = await repo.findDraft(tx, { schoolId });
    if (draft === null && replaces !== undefined) {
      throw conflict('import_finished', 'This import is already finished.');
    }
    if (draft !== null && draft.id !== replaces) {
      throw conflict(
        'draft_exists',
        'There is already an unfinished import. Finish it or throw it away first.',
      );
    }

    const guessed = matchesOf(guessColumns(sheet.headings, sheet.rows));
    let id = uuidv7();
    let leftOut = new Set<string>();
    if (draft === null) {
      await tx.insert(schema.importJobs).values({
        id,
        schoolId,
        createdBy,
        academicYearId: year.id,
        headings: sheet.headings,
        columnMatches: guessed,
      });
    } else {
      id = draft.id;
      await repo.lockJob(tx, { schoolId, id });
      const before = await repo.listRows(tx, id);
      const sameColumns = draft.headings.join('\n') === sheet.headings.join('\n');
      const old = new Map(before.map((row) => [row.rowNumber, contents(row)]));
      const unchanged = new Set(
        sheet.rows
          .filter((row) => old.get(row.rowNumber) === contents(row))
          .map((row) => row.rowNumber),
      );
      const kept = sameColumns ? keptDecisions(await repo.listDecisions(tx, id), unchanged) : [];
      leftOut = new Set(before.filter((row) => row.leftOut).map(contents));
      await repo.updateJob(tx, id, {
        academicYearId: year.id,
        headings: sheet.headings,
        ...(sameColumns ? {} : { columnMatches: guessed }),
        // The classes chosen belong to one year.
        ...(draft.academicYearId === year.id ? {} : { classMatches: {}, classId: null }),
      });
      await repo.deleteRows(tx, id);
      await repo.deleteDecisions(tx, id);
      await repo.insertAll(
        tx,
        schema.importDecisions,
        kept.map((decision) => ({ ...decision, schoolId, createdBy, jobId: id })),
      );
    }
    await repo.insertAll(
      tx,
      schema.importRows,
      sheet.rows.map((row: SheetRow) => ({
        ...row,
        schoolId,
        createdBy,
        jobId: id,
        leftOut: leftOut.has(contents(row)),
      })),
    );
    return id;
  });
  return { kind: 'job', job: await getJob(services, user, jobId) };
}

/** Changes an unfinished import, one person at a time. */
async function changeDraft(
  services: Services,
  user: AuthUser,
  id: string,
  change: (tx: Tx, job: repo.JobRow) => Promise<void>,
): Promise<ImportJob> {
  await services.db.transaction(async (tx) => {
    await repo.lockJob(tx, { schoolId: user.schoolId, id });
    const job = await jobOrFail(tx, user, id);
    checkDraft(job);
    await change(tx, job);
  });
  return getJob(services, user, id);
}

async function checkClasses(tx: Tx, user: AuthUser, job: repo.JobRow, ids: readonly string[]) {
  const ours = await repo.listClasses(tx, {
    schoolId: user.schoolId,
    academicYearId: job.academicYearId,
  });
  if (!ids.every((id) => ours.some((item) => item.id === id))) {
    throw notFound('We could not find one of these classes. Please choose again.');
  }
}

export function setColumns(
  services: Services,
  user: AuthUser,
  id: string,
  { columns, classId }: ImportColumns,
): Promise<ImportJob> {
  return changeDraft(services, user, id, async (tx, job) => {
    if (columns.length !== job.headings.length) {
      throw conflict('import_changed', 'The file has changed. Please look at it again.');
    }
    if (classId !== null) {
      if (columns.includes('className')) {
        throw badRequest('The sheet has a class column, so it can’t also be one class.');
      }
      await checkClasses(tx, user, job, [classId]);
    }
    await repo.updateJob(tx, id, { columnMatches: matchesOf(columns), classId });
  });
}

export function setClasses(
  services: Services,
  user: AuthUser,
  id: string,
  { matches }: ImportClasses,
): Promise<ImportJob> {
  return changeDraft(services, user, id, async (tx, job) => {
    await checkClasses(
      tx,
      user,
      job,
      matches.map((match) => match.classId),
    );
    await repo.updateJob(tx, id, {
      classMatches: {
        ...job.classMatches,
        ...Object.fromEntries(matches.map(({ name, classId }) => [writtenClass(name), classId])),
      },
    });
  });
}

export function setLeftOut(
  services: Services,
  user: AuthUser,
  id: string,
  { rowNumbers, leftOut }: ImportLeftOut,
): Promise<ImportJob> {
  return changeDraft(services, user, id, async (tx) => {
    const { importRows } = schema;
    await tx
      .update(importRows)
      .set({ leftOut })
      .where(
        sql`${importRows.jobId} = ${id} and ${inArray(importRows.rowNumber, [...rowNumbers])}`,
      );
  });
}

export function setDecisions(
  services: Services,
  user: AuthUser,
  id: string,
  { decisions }: ImportDecisions,
): Promise<ImportJob> {
  return changeDraft(services, user, id, async (tx) => {
    // The last answer to a question counts, here as in the table.
    const byQuestion = new Map(decisions.map((item) => [`${item.kind} ${item.key}`, item]));
    const { importDecisions: table } = schema;
    await tx
      .insert(table)
      .values(
        [...byQuestion.values()].map((decision) => ({
          ...decision,
          schoolId: user.schoolId,
          createdBy: user.userId,
          jobId: id,
        })),
      )
      .onConflictDoUpdate({
        target: [table.jobId, table.kind, table.key],
        set: { answer: sql`excluded.answer` },
      });
  });
}

/** Who said the parents agreed, and when (Act 843). */
export function setConsent(
  services: Services,
  user: AuthUser,
  id: string,
  confirmed: boolean,
  now: Date,
): Promise<ImportJob> {
  return changeDraft(services, user, id, async (tx, job) => {
    if (confirmed === (job.consentConfirmedAt !== null)) return;
    await repo.updateJob(tx, id, {
      consentConfirmedAt: confirmed ? now : null,
      consentConfirmedBy: confirmed ? user.userId : null,
    });
  });
}

/** Headings go too: in a sheet without any, the first child's row was taken for them. */
const FINISHED = { headings: [], columnMatches: {}, classMatches: {} };

export async function discard(
  services: Services,
  user: AuthUser,
  id: string,
  now: Date,
): Promise<ImportJob> {
  await services.db.transaction(async (tx) => {
    await repo.lockJob(tx, { schoolId: user.schoolId, id });
    const job = await jobOrFail(tx, user, id);
    if (job.status === 'discarded') return; // Sent twice.
    checkDraft(job);
    await repo.clearRows(tx, id);
    await repo.deleteDecisions(tx, id);
    await repo.updateJob(tx, id, { ...FINISHED, status: 'discarded', finishedAt: now });
  });
  return getJob(services, user, id);
}

// --- Importing -------------------------------------------------------------------------------------

/**
 * Adds everyone, or nobody. Every check runs again inside the same transaction, and the answer
 * must be what the person saw: if a record changed since, they look again first.
 */
export async function run(
  services: Services,
  user: AuthUser,
  id: string,
  { fingerprint }: ImportRun,
  now: Date,
  today: string,
): Promise<ImportJob> {
  await setupChange(services, user, async (tx) => {
    await repo.lockJob(tx, { schoolId: user.schoolId, id });
    const job = await jobOrFail(tx, user, id);
    // Pressed twice, or sent again over a bad connection: the first one did it.
    if (job.status === 'imported') return;
    checkDraft(job);
    const year = await currentYear(tx, user, today);
    if (year.id !== job.academicYearId) {
      throw conflict(
        'past_year',
        'A new academic year has begun since this file was uploaded. Please upload it again.',
      );
    }
    const { check, plan } = await runCheck(tx, user, job, today);
    if (check.fingerprint !== fingerprint) {
      throw conflict(
        'import_changed',
        'Something has changed since you last looked. Please check the list again.',
      );
    }
    if (!check.ready) {
      throw conflict('not_ready', 'Some rows still need to be fixed or answered.');
    }
    const added = await insertPlan(tx, user, plan, { now, year });
    const outcomes = new Map<number, { outcome: 'added' | 'existing'; studentId: string }>([
      ...[...added].map(([row, studentId]) => [row, { outcome: 'added', studentId }] as const),
      ...plan.existing.map(
        ({ rowNumber, studentId }) => [rowNumber, { outcome: 'existing', studentId }] as const,
      ),
    ]);
    const rows = await repo.listRows(tx, id);
    await repo.finishRows(
      tx,
      id,
      rows.map(({ rowNumber }) => ({
        rowNumber,
        ...(outcomes.get(rowNumber) ?? { outcome: 'left_out' as const, studentId: null }),
      })),
    );
    await repo.updateJob(tx, id, { ...FINISHED, status: 'imported', finishedAt: now });
  });
  return getJob(services, user, id);
}

/** Saves the plan and returns row number → new student id. */
async function insertPlan(
  tx: Tx,
  user: AuthUser,
  plan: ImportPlan,
  { now, year }: { now: Date; year: { id: string; startsOn: string } },
): Promise<Map<number, string>> {
  const base = { schoolId: user.schoolId, createdBy: user.userId };
  const studentIds = new Map(plan.students.map((row) => [row.rowNumber, uuidv7()]));
  const studentId = (rowNumber: number): string => {
    const id = studentIds.get(rowNumber);
    if (id === undefined) throw new Error('The import plan names a row it does not add');
    return id;
  };

  // --- Families ---
  const familyOf = new Map<number, string>();
  const newFamilies: (typeof schema.families.$inferInsert)[] = [];
  const joining = new Map<string, string[]>();
  for (const family of plan.families) {
    const familyId = family.familyId ?? uuidv7();
    if (family.familyId === null) {
      newFamilies.push({ ...base, id: familyId, name: familyNameFor(family.surname) });
    }
    for (const rowNumber of family.rowNumbers) familyOf.set(rowNumber, familyId);
    if (family.studentIds.length > 0) joining.set(familyId, family.studentIds);
  }
  await repo.insertAll(tx, schema.families, newFamilies);
  for (const [familyId, ids] of joining) {
    await tx.update(schema.students).set({ familyId }).where(inArray(schema.students.id, ids));
  }

  // --- Students ---
  const toStudent = (row: ImportPlan['students'][number], admissionNumber: string) => ({
    ...base,
    id: studentId(row.rowNumber),
    admissionNumber,
    surname: row.surname,
    firstName: row.firstName,
    otherNames: row.otherNames,
    sex: row.sex,
    dateOfBirth: row.dateOfBirth,
    admittedOn: row.admittedOn,
    familyId: familyOf.get(row.rowNumber) ?? null,
  });
  // Numbers from the sheet go in first, so the ones we make up follow on from them.
  await repo.insertAll(
    tx,
    schema.students,
    plan.students.flatMap((row) =>
      row.admissionNumber === null ? [] : [toStudent(row, row.admissionNumber)],
    ),
  );
  const byYear = new Map<string, ImportPlan['students']>();
  for (const row of plan.students.filter((item) => item.admissionNumber === null)) {
    const admissionYear = (row.admittedOn ?? year.startsOn).slice(0, 4);
    byYear.set(admissionYear, [...(byYear.get(admissionYear) ?? []), row]);
  }
  for (const [admissionYear, rows] of byYear) {
    const numbers = await nextAdmissionNumbers(tx, {
      schoolId: user.schoolId,
      year: admissionYear,
      count: rows.length,
    });
    await repo.insertAll(
      tx,
      schema.students,
      rows.map((row, index) => toStudent(row, numbers[index] ?? '')),
    );
  }
  await repo.insertAll(
    tx,
    schema.enrolments,
    plan.students.map((row) => ({
      ...base,
      studentId: studentId(row.rowNumber),
      classId: row.class.id,
      academicYearId: year.id,
      enrolledOn: startInYear(row.admittedOn, year.startsOn),
      isBoarder: row.isBoarder,
    })),
  );

  // --- Parents ---
  const guardianIds = new Map(plan.guardians.map((guardian) => [guardian.ref, uuidv7()]));
  await repo.insertAll(
    tx,
    schema.guardians,
    plan.guardians.map((guardian) => ({
      ...base,
      id: guardianIds.get(guardian.ref) ?? '',
      surname: guardian.surname,
      firstName: guardian.firstName,
      otherNames: guardian.otherNames,
      primaryPhone: guardian.phone,
      secondaryPhone: guardian.otherPhone,
      whatsappPhone: guardian.whatsappPhone ?? guardian.phone,
    })),
  );
  const hasMain = new Set<number>();
  await repo.insertAll(
    tx,
    schema.studentGuardians,
    plan.links.map(({ rowNumber, guardian, relationship, whatsappOptIn }) => {
      const isMainContact = !hasMain.has(rowNumber);
      hasMain.add(rowNumber);
      return {
        ...base,
        studentId: studentId(rowNumber),
        guardianId:
          guardian.kind === 'onFile' ? guardian.id : (guardianIds.get(guardian.ref) ?? ''),
        relationship,
        isMainContact,
        whatsappOptIn,
        whatsappOptInAt: whatsappOptIn ? now : null,
      };
    }),
  );
  return studentIds;
}
