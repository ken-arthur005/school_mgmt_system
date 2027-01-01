import { type Db, schema, type Tx } from '@school-mgmt/db';
import type { ImportRowOutcome } from '@school-mgmt/shared';
import { and, asc, count, eq, isNull, sql } from 'drizzle-orm';
import type { PgTable, PgUpdateSetSource } from 'drizzle-orm/pg-core';
import { thisYearsEnrolment } from '../students/repo';

const {
  academicYears,
  classes,
  enrolments,
  guardians,
  importDecisions,
  importJobs,
  importRows,
  levels,
  studentGuardians,
  students,
} = schema;

type Reader = Db | Tx;
interface InSchool {
  schoolId: string;
}

const jobColumns = {
  id: importJobs.id,
  status: importJobs.status,
  academicYearId: importJobs.academicYearId,
  yearName: academicYears.name,
  headings: importJobs.headings,
  columnMatches: importJobs.columnMatches,
  classMatches: importJobs.classMatches,
  classId: importJobs.classId,
  consentConfirmedAt: importJobs.consentConfirmedAt,
};

export async function findDraft(db: Reader, { schoolId }: InSchool) {
  const [row] = await db
    .select(jobColumns)
    .from(importJobs)
    .innerJoin(academicYears, eq(academicYears.id, importJobs.academicYearId))
    .where(and(eq(importJobs.schoolId, schoolId), eq(importJobs.status, 'draft')));
  return row ?? null;
}

export async function findJob(db: Reader, { schoolId, id }: InSchool & { id: string }) {
  const [row] = await db
    .select(jobColumns)
    .from(importJobs)
    .innerJoin(academicYears, eq(academicYears.id, importJobs.academicYearId))
    .where(and(eq(importJobs.schoolId, schoolId), eq(importJobs.id, id)));
  return row ?? null;
}
export type JobRow = NonNullable<Awaited<ReturnType<typeof findJob>>>;

/** Holds the import, so two people working on it take turns. */
export async function lockJob(tx: Tx, { schoolId, id }: InSchool & { id: string }): Promise<void> {
  await tx
    .select({ id: importJobs.id })
    .from(importJobs)
    .where(and(eq(importJobs.schoolId, schoolId), eq(importJobs.id, id)))
    .for('update');
}

export async function updateJob(
  tx: Tx,
  id: string,
  changes: PgUpdateSetSource<typeof importJobs>,
): Promise<void> {
  await tx.update(importJobs).set(changes).where(eq(importJobs.id, id));
}

export async function listRows(db: Reader, jobId: string) {
  return db
    .select({
      rowNumber: importRows.rowNumber,
      cells: importRows.cells,
      leftOut: importRows.leftOut,
    })
    .from(importRows)
    .where(eq(importRows.jobId, jobId))
    .orderBy(asc(importRows.rowNumber));
}

export async function listFirstRows(db: Reader, jobId: string, limit: number) {
  return db
    .select({ cells: importRows.cells })
    .from(importRows)
    .where(eq(importRows.jobId, jobId))
    .orderBy(asc(importRows.rowNumber))
    .limit(limit);
}

export async function countRows(db: Reader, jobId: string) {
  return db
    .select({ outcome: importRows.outcome, rows: count() })
    .from(importRows)
    .where(eq(importRows.jobId, jobId))
    .groupBy(importRows.outcome);
}

export async function listDecisions(db: Reader, jobId: string) {
  return db
    .select({
      kind: importDecisions.kind,
      key: importDecisions.key,
      answer: importDecisions.answer,
    })
    .from(importDecisions)
    .where(eq(importDecisions.jobId, jobId));
}

const BATCH_SIZE = 500;

/** Inserts any number of rows: Postgres takes a limited number of values at a time. */
export async function insertAll<T extends PgTable>(
  tx: Tx,
  table: T,
  rows: readonly T['$inferInsert'][],
): Promise<void> {
  for (let start = 0; start < rows.length; start += BATCH_SIZE) {
    await tx.insert(table).values(rows.slice(start, start + BATCH_SIZE));
  }
}

/** Import rows are working copies, not records, so the old ones really go. */
export async function deleteRows(tx: Tx, jobId: string): Promise<void> {
  await tx.delete(importRows).where(eq(importRows.jobId, jobId));
}
export async function deleteDecisions(tx: Tx, jobId: string): Promise<void> {
  await tx.delete(importDecisions).where(eq(importDecisions.jobId, jobId));
}

/** Notes what became of each row and clears what was written in it. */
export async function finishRows(
  tx: Tx,
  jobId: string,
  outcomes: readonly { rowNumber: number; outcome: ImportRowOutcome; studentId: string | null }[],
): Promise<void> {
  const values = JSON.stringify(
    outcomes.map(({ rowNumber, outcome, studentId }) => ({
      row_number: rowNumber,
      outcome,
      student_id: studentId,
    })),
  );
  await tx.execute(sql`
    update import_rows r set cells = null, outcome = v.outcome, student_id = v.student_id
    from jsonb_to_recordset(${values}::jsonb)
      as v(row_number integer, outcome text, student_id uuid)
    where r.job_id = ${jobId} and r.row_number = v.row_number`);
}

export async function clearRows(tx: Tx, jobId: string): Promise<void> {
  await tx.update(importRows).set({ cells: null }).where(eq(importRows.jobId, jobId));
}

// --- Who is on file ------------------------------------------------------------------------------

export async function listClasses(
  db: Reader,
  { schoolId, academicYearId }: InSchool & { academicYearId: string },
) {
  return db
    .select({
      id: classes.id,
      name: classes.name,
      levelName: levels.name,
      levelCode: levels.code,
      stage: levels.stage,
      stream: classes.stream,
    })
    .from(classes)
    .innerJoin(levels, eq(levels.id, classes.levelId))
    .where(
      and(
        eq(classes.schoolId, schoolId),
        eq(classes.academicYearId, academicYearId),
        isNull(classes.archivedAt),
      ),
    )
    .orderBy(asc(levels.sortOrder), asc(classes.name));
}

/** Everyone on file, including students who have left: they aren't to be added again. */
export async function listStudents(
  db: Reader,
  { schoolId, academicYearId }: InSchool & { academicYearId: string },
) {
  return db
    .select({
      id: students.id,
      admissionNumber: students.admissionNumber,
      surname: students.surname,
      firstName: students.firstName,
      otherNames: students.otherNames,
      sex: students.sex,
      dateOfBirth: students.dateOfBirth,
      admittedOn: students.admittedOn,
      status: students.status,
      familyId: students.familyId,
      className: classes.name,
    })
    .from(students)
    .leftJoin(enrolments, thisYearsEnrolment(academicYearId))
    .leftJoin(classes, eq(classes.id, enrolments.classId))
    .where(and(eq(students.schoolId, schoolId), isNull(students.archivedAt)))
    .orderBy(asc(students.id));
}

export async function listGuardians(db: Reader, { schoolId }: InSchool) {
  return db
    .select({
      id: guardians.id,
      surname: guardians.surname,
      firstName: guardians.firstName,
      otherNames: guardians.otherNames,
      primaryPhone: guardians.primaryPhone,
      secondaryPhone: guardians.secondaryPhone,
      whatsappPhone: guardians.whatsappPhone,
    })
    .from(guardians)
    .where(and(eq(guardians.schoolId, schoolId), isNull(guardians.archivedAt)))
    .orderBy(asc(guardians.id));
}

export async function listLinks(db: Reader, { schoolId }: InSchool) {
  return db
    .select({
      studentId: studentGuardians.studentId,
      guardianId: studentGuardians.guardianId,
    })
    .from(studentGuardians)
    .where(and(eq(studentGuardians.schoolId, schoolId), isNull(studentGuardians.archivedAt)))
    .orderBy(asc(studentGuardians.id));
}
