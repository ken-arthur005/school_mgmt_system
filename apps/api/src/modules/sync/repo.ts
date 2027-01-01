import { type Db, schema, type Tx } from '@school-mgmt/db';
import { SYNC_PAGE_SIZE, type SyncCursor, type SyncTable } from '@school-mgmt/shared';
import { and, asc, eq, exists, inArray, isNull, or, type SQL, sql } from 'drizzle-orm';
import { alias, type AnyPgColumn, type PgTable } from 'drizzle-orm/pg-core';
import type { StudentReach } from '../../access';
import { guardianInReach } from '../guardians/repo';
import { studentInReach } from '../students/repo';

const { academicYears, classes, families, guardians, levels, studentGuardians } = schema;
const { classListChecks, studentMedicalNotes, students, enrolments } = schema;

/**
 * What one person may hold on their device: the same reaches the API uses for each kind of
 * record (access.ts), so the device never gets a row the API wouldn't show them.
 */
export interface SyncScope {
  schoolId: string;
  students: StudentReach | null;
  guardians: StudentReach | null;
  medicalNotes: StudentReach | null;
  /** Classes whose list checks they see: their own, or every class for those who manage classes. */
  classLists: StudentReach | null;
  /** The Families page (families.read) lists every family, not only reached students'. */
  allFamilies: boolean;
}

/*
 * studentInReach() looks at `enrolments` in a subquery. A query that itself reads enrolments must
 * use an alias, or Postgres would match the inner table against itself and let every row through.
 */
const syncEnrolments = alias(enrolments, 'sync_enrolments');
const classEnrolments = alias(enrolments, 'class_enrolments');

type Columns = Record<string, AnyPgColumn | SQL.Aliased>;

interface TableSpec {
  table: PgTable;
  id: AnyPgColumn;
  syncTxid: AnyPgColumn;
  /** Sent to devices, by their snake_case names (see syncRowSchemas in @school-mgmt/shared). */
  columns: Columns;
  /** Which rows this person may hold; null when they may hold none of the table. */
  where: (scope: SyncScope) => SQL | null;
}

const whenStudents = (scope: SyncScope, condition: (reach: StudentReach) => SQL | undefined) =>
  scope.students === null ? null : (condition(scope.students) ?? null);

const SPECS: Record<SyncTable, TableSpec> = {
  academic_years: {
    table: academicYears,
    id: academicYears.id,
    syncTxid: academicYears.syncTxid,
    columns: {
      id: academicYears.id,
      name: academicYears.name,
      starts_on: academicYears.startsOn,
      ends_on: academicYears.endsOn,
      archived_at: academicYears.archivedAt,
    },
    where: (scope) => whenStudents(scope, () => eq(academicYears.schoolId, scope.schoolId)),
  },
  levels: {
    table: levels,
    id: levels.id,
    syncTxid: levels.syncTxid,
    columns: {
      id: levels.id,
      code: levels.code,
      name: levels.name,
      stage: levels.stage,
      sort_order: levels.sortOrder,
      archived_at: levels.archivedAt,
    },
    where: (scope) => whenStudents(scope, () => eq(levels.schoolId, scope.schoolId)),
  },
  classes: {
    table: classes,
    id: classes.id,
    syncTxid: classes.syncTxid,
    columns: {
      id: classes.id,
      academic_year_id: classes.academicYearId,
      level_id: classes.levelId,
      stream: classes.stream,
      name: classes.name,
      form_teacher_staff_id: classes.formTeacherStaffId,
      // Written out in full: inside a one-table select Drizzle leaves column names unqualified.
      form_teacher_name: sql<
        string | null
      >`(select nullif(concat_ws(' ', s.first_name, s.surname), '')
        from staff s where s.id = "classes"."form_teacher_staff_id")`.as('form_teacher_name'),
      archived_at: classes.archivedAt,
    },
    // Every class for school-wide reach; otherwise their own classes and the classes of students
    // they can see (a housemaster's boarders).
    where: (scope) =>
      whenStudents(scope, (reach) =>
        and(
          eq(classes.schoolId, scope.schoolId),
          reach.kind === 'all'
            ? undefined
            : or(
                reach.classIds.length > 0 ? inArray(classes.id, reach.classIds) : undefined,
                exists(
                  sql`(select 1 from ${enrolments} ${classEnrolments} where ${and(
                    eq(classEnrolments.classId, classes.id),
                    isNull(classEnrolments.archivedAt),
                    studentInReach(reach, classEnrolments.studentId),
                  )})`,
                ),
              ),
        ),
      ),
  },
  families: {
    table: families,
    id: families.id,
    syncTxid: families.syncTxid,
    columns: { id: families.id, name: families.name, archived_at: families.archivedAt },
    where: (scope) =>
      whenStudents(scope, (reach) =>
        and(
          eq(families.schoolId, scope.schoolId),
          scope.allFamilies
            ? undefined
            : inArray(
                families.id,
                sql`(select ${students.familyId} from ${students} where ${and(
                  eq(students.schoolId, scope.schoolId),
                  studentInReach(reach, students.id),
                )})`,
              ),
        ),
      ),
  },
  students: {
    table: students,
    id: students.id,
    syncTxid: students.syncTxid,
    columns: {
      id: students.id,
      admission_number: students.admissionNumber,
      surname: students.surname,
      first_name: students.firstName,
      other_names: students.otherNames,
      sex: students.sex,
      date_of_birth: students.dateOfBirth,
      admitted_on: students.admittedOn,
      status: students.status,
      photo_path: students.photoPath,
      ghana_card_number: students.ghanaCardNumber,
      nhis_number: students.nhisNumber,
      religion: students.religion,
      family_id: students.familyId,
      archived_at: students.archivedAt,
    },
    where: (scope) =>
      whenStudents(scope, (reach) =>
        and(eq(students.schoolId, scope.schoolId), studentInReach(reach, students.id)),
      ),
  },
  enrolments: {
    table: syncEnrolments,
    id: syncEnrolments.id,
    syncTxid: syncEnrolments.syncTxid,
    columns: {
      id: syncEnrolments.id,
      student_id: syncEnrolments.studentId,
      class_id: syncEnrolments.classId,
      academic_year_id: syncEnrolments.academicYearId,
      status: syncEnrolments.status,
      is_boarder: syncEnrolments.isBoarder,
      archived_at: syncEnrolments.archivedAt,
    },
    where: (scope) =>
      whenStudents(scope, (reach) =>
        and(
          eq(syncEnrolments.schoolId, scope.schoolId),
          isNull(syncEnrolments.archivedAt),
          studentInReach(reach, syncEnrolments.studentId),
        ),
      ),
  },
  guardians: {
    table: guardians,
    id: guardians.id,
    syncTxid: guardians.syncTxid,
    columns: {
      id: guardians.id,
      surname: guardians.surname,
      first_name: guardians.firstName,
      other_names: guardians.otherNames,
      primary_phone: guardians.primaryPhone,
      secondary_phone: guardians.secondaryPhone,
      whatsapp_phone: guardians.whatsappPhone,
      email: guardians.email,
      occupation: guardians.occupation,
      address: guardians.address,
      digital_address: guardians.digitalAddress,
      photo_path: guardians.photoPath,
      archived_at: guardians.archivedAt,
    },
    where: (scope) =>
      scope.guardians === null
        ? null
        : (and(
            eq(guardians.schoolId, scope.schoolId),
            isNull(guardians.archivedAt),
            guardianInReach(scope.guardians, guardians.id),
          ) ?? null),
  },
  student_guardians: {
    table: studentGuardians,
    id: studentGuardians.id,
    syncTxid: studentGuardians.syncTxid,
    columns: {
      id: studentGuardians.id,
      student_id: studentGuardians.studentId,
      guardian_id: studentGuardians.guardianId,
      relationship: studentGuardians.relationship,
      is_main_contact: studentGuardians.isMainContact,
      whatsapp_opt_in: studentGuardians.whatsappOptIn,
      archived_at: studentGuardians.archivedAt,
    },
    // The same links the API shows: live links to live guardians of students in reach.
    where: (scope) =>
      scope.guardians === null
        ? null
        : (and(
            eq(studentGuardians.schoolId, scope.schoolId),
            isNull(studentGuardians.archivedAt),
            exists(
              sql`(select 1 from ${guardians} where ${and(
                eq(guardians.id, studentGuardians.guardianId),
                isNull(guardians.archivedAt),
              )})`,
            ),
            studentInReach(scope.guardians, studentGuardians.studentId),
          ) ?? null),
  },
  student_medical_notes: {
    table: studentMedicalNotes,
    id: studentMedicalNotes.id,
    syncTxid: studentMedicalNotes.syncTxid,
    columns: {
      id: studentMedicalNotes.id,
      student_id: studentMedicalNotes.studentId,
      note: studentMedicalNotes.note,
      created_at: studentMedicalNotes.createdAt,
      archived_at: studentMedicalNotes.archivedAt,
    },
    where: (scope) =>
      scope.medicalNotes === null
        ? null
        : (and(
            eq(studentMedicalNotes.schoolId, scope.schoolId),
            isNull(studentMedicalNotes.archivedAt),
            studentInReach(scope.medicalNotes, studentMedicalNotes.studentId),
          ) ?? null),
  },
  class_list_checks: {
    table: classListChecks,
    id: classListChecks.id,
    syncTxid: classListChecks.syncTxid,
    columns: {
      id: classListChecks.id,
      class_id: classListChecks.classId,
      result: classListChecks.result,
      note: classListChecks.note,
      students_fingerprint: classListChecks.studentsFingerprint,
      checked_by: sql<
        string | null
      >`(select u.display_name from users u where u.id = "class_list_checks"."created_by")`.as(
        'checked_by',
      ),
      created_at: classListChecks.createdAt,
      archived_at: classListChecks.archivedAt,
    },
    where: ({ classLists, schoolId }) =>
      classLists === null
        ? null
        : (and(
            eq(classListChecks.schoolId, schoolId),
            // An empty list matches nothing: a class teacher without a class holds none.
            classLists.kind === 'all'
              ? undefined
              : inArray(classListChecks.classId, classLists.classIds),
          ) ?? null),
  },
};

export type SyncRowOut = Record<string, unknown>;

/** Timestamps travel as ISO strings, like every other API response. */
function serialize(row: Record<string, unknown>): SyncRowOut {
  return Object.fromEntries(
    Object.entries(row).map(([key, value]) => [
      key,
      value instanceof Date ? value.toISOString() : value,
    ]),
  );
}

/** The tables this person may hold, in a fixed order, with the condition for each. */
export function visibleTables(scope: SyncScope): { table: SyncTable; where: SQL }[] {
  return (Object.keys(SPECS) as SyncTable[]).flatMap((table) => {
    const where = SPECS[table].where(scope);
    return where === null ? [] : [{ table, where }];
  });
}

/**
 * The oldest transaction still running when this read began. Everything written by transactions
 * below it has finished, so a device that has seen up to here has missed nothing; anything from
 * that transaction onwards is sent on a later pull. This is what stops a slow save from being
 * skipped (docs/decisions/0002-offline-sync.md).
 */
export async function safeTxid(tx: Tx): Promise<string> {
  const rows = await tx.execute<{ txid: string }>(
    sql`select pg_snapshot_xmin(pg_current_snapshot())::text as txid`,
  );
  const txid = rows[0]?.txid;
  if (txid === undefined) throw new Error('No snapshot');
  return txid;
}

/** One page of rows written after the cursor and before the safe point, oldest first. */
export async function changedRows(
  tx: Tx,
  params: { table: SyncTable; where: SQL; cursor: SyncCursor; safe: string },
): Promise<{ rows: SyncRowOut[]; cursor: SyncCursor; more: boolean }> {
  const spec = SPECS[params.table];
  const found: Record<string, unknown>[] = await tx
    .select({ ...spec.columns, sync_txid: sql<string>`${spec.syncTxid}::text`.as('sync_txid') })
    .from(spec.table)
    .where(
      and(
        params.where,
        sql`(${spec.syncTxid}, ${spec.id}) > (${params.cursor.txid}::xid8, ${params.cursor.id}::uuid)`,
        sql`${spec.syncTxid} < ${params.safe}::xid8`,
      ),
    )
    .orderBy(asc(spec.syncTxid), asc(spec.id))
    .limit(SYNC_PAGE_SIZE + 1);

  const more = found.length > SYNC_PAGE_SIZE;
  const page = more ? found.slice(0, SYNC_PAGE_SIZE) : found;
  const last = page.at(-1);
  // A full page continues from its last row; otherwise the device has everything before `safe`.
  const cursor: SyncCursor =
    more && last !== undefined
      ? { txid: String(last.sync_txid), id: String(last.id) }
      : { txid: params.safe, id: '00000000-0000-0000-0000-000000000000' };
  return {
    // sync_txid was only needed for the cursor; devices store the row without it.
    rows: page.map((row) =>
      serialize(Object.fromEntries(Object.entries(row).filter(([key]) => key !== 'sync_txid'))),
    ),
    cursor,
    more,
  };
}

/** Every id this person may hold in the table. */
export async function idsInScope(db: Db | Tx, params: { table: SyncTable; where: SQL }) {
  const spec = SPECS[params.table];
  const rows = await db.select({ id: spec.id }).from(spec.table).where(params.where);
  return rows.map((row) => String(row.id));
}

/** These rows, where the person may hold them. */
export async function rowsByIds(
  db: Db | Tx,
  params: { table: SyncTable; where: SQL; ids: readonly string[] },
): Promise<SyncRowOut[]> {
  const spec = SPECS[params.table];
  const rows: Record<string, unknown>[] = await db
    .select(spec.columns)
    .from(spec.table)
    .where(and(params.where, inArray(spec.id, [...params.ids])));
  return rows.map((row) => serialize(row));
}
