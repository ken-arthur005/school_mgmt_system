import { z } from 'zod';
import {
  classListResultSchema,
  enrolmentStatusSchema,
  levelStageSchema,
  relationshipSchema,
  religionSchema,
  sexSchema,
  studentStatusSchema,
} from '../enums';
import { classListCheckSchema } from './class-lists';
import { dateOnlySchema, timestampSchema } from './common';
import { guardianEditSchema } from './guardians';

/*
 * Offline sync (Sprint 4, docs/decisions/0002-offline-sync.md). Devices keep a copy of the rows
 * their permissions reach, in IndexedDB (Dexie). Row shapes mirror the database columns we send
 * (snake_case), so the device stores them as they come.
 */

export const SYNC_TABLES = [
  'academic_years',
  'levels',
  'classes',
  'families',
  'students',
  'enrolments',
  'guardians',
  'student_guardians',
  'student_medical_notes',
  'class_list_checks',
] as const;
export const syncTableSchema = z.enum(SYNC_TABLES);
export type SyncTable = z.infer<typeof syncTableSchema>;

const archivedAt = timestampSchema.nullable();

export const syncRowSchemas = {
  academic_years: z.object({
    id: z.uuid(),
    name: z.string(),
    starts_on: dateOnlySchema,
    ends_on: dateOnlySchema,
    archived_at: archivedAt,
  }),
  levels: z.object({
    id: z.uuid(),
    code: z.string(),
    name: z.string(),
    stage: levelStageSchema,
    sort_order: z.number().int(),
    archived_at: archivedAt,
  }),
  classes: z.object({
    id: z.uuid(),
    academic_year_id: z.uuid(),
    level_id: z.uuid(),
    stream: z.string().nullable(),
    name: z.string(),
    form_teacher_staff_id: z.uuid().nullable(),
    /** Copied from staff when the class is sent; a teacher's name change shows on the next change. */
    form_teacher_name: z.string().nullable(),
    archived_at: archivedAt,
  }),
  families: z.object({
    id: z.uuid(),
    name: z.string(),
    archived_at: archivedAt,
  }),
  students: z.object({
    id: z.uuid(),
    admission_number: z.string(),
    surname: z.string(),
    first_name: z.string(),
    other_names: z.string().nullable(),
    sex: sexSchema,
    date_of_birth: dateOnlySchema.nullable(),
    admitted_on: dateOnlySchema.nullable(),
    status: studentStatusSchema,
    photo_path: z.string().nullable(),
    ghana_card_number: z.string().nullable(),
    nhis_number: z.string().nullable(),
    religion: religionSchema.nullable(),
    family_id: z.uuid().nullable(),
    archived_at: archivedAt,
  }),
  enrolments: z.object({
    id: z.uuid(),
    student_id: z.uuid(),
    class_id: z.uuid(),
    academic_year_id: z.uuid(),
    status: enrolmentStatusSchema,
    is_boarder: z.boolean(),
    archived_at: archivedAt,
  }),
  guardians: z.object({
    id: z.uuid(),
    surname: z.string(),
    first_name: z.string(),
    other_names: z.string().nullable(),
    primary_phone: z.string(),
    secondary_phone: z.string().nullable(),
    whatsapp_phone: z.string(),
    email: z.string().nullable(),
    occupation: z.string().nullable(),
    address: z.string().nullable(),
    digital_address: z.string().nullable(),
    photo_path: z.string().nullable(),
    archived_at: archivedAt,
  }),
  student_guardians: z.object({
    id: z.uuid(),
    student_id: z.uuid(),
    guardian_id: z.uuid(),
    relationship: relationshipSchema,
    is_main_contact: z.boolean(),
    whatsapp_opt_in: z.boolean(),
    archived_at: archivedAt,
  }),
  student_medical_notes: z.object({
    id: z.uuid(),
    student_id: z.uuid(),
    note: z.string(),
    created_at: timestampSchema,
    archived_at: archivedAt,
  }),
  class_list_checks: z.object({
    id: z.uuid(),
    class_id: z.uuid(),
    result: classListResultSchema,
    note: z.string().nullable(),
    students_fingerprint: z.string(),
    /** Who checked the list, copied from their login when the row is sent. */
    checked_by: z.string().nullable(),
    created_at: timestampSchema,
    archived_at: archivedAt,
  }),
} as const satisfies Record<SyncTable, z.ZodType>;

export type SyncRows = { [T in SyncTable]: z.infer<(typeof syncRowSchemas)[T]> };
export type SyncRow = SyncRows[SyncTable];

/**
 * Which students a data set reaches, so the device can shape screens the way the API would (e.g.
 * leave out guardians for a student the caller may see but whose guardians they may not). Display
 * only: the server already sent nothing beyond it.
 */
export const syncReachSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('all') }),
  z.object({ kind: z.literal('limited'), classIds: z.array(z.uuid()), boarders: z.boolean() }),
]);
export type SyncReach = z.infer<typeof syncReachSchema>;

export const syncAccessSchema = z.object({
  /** The school's current academic year (decided on the server, in Africa/Accra). */
  academicYearId: z.uuid().nullable(),
  students: syncReachSchema.nullable(),
  guardians: syncReachSchema.nullable(),
  medicalNotes: syncReachSchema.nullable(),
});
export type SyncAccess = z.infer<typeof syncAccessSchema>;

/**
 * Where a device is up to in one table: the last row it received, ordered by (transaction, id).
 * The transaction id is a Postgres xid8, carried as a decimal string.
 */
export const syncCursorSchema = z.object({
  txid: z.string().regex(/^\d{1,20}$/),
  id: z.uuid(),
});
export type SyncCursor = z.infer<typeof syncCursorSchema>;

/** The start of a table: before every row. */
export const SYNC_START: SyncCursor = { txid: '0', id: '00000000-0000-0000-0000-000000000000' };

/** The tables the first version of the app knew. Later versions say what they know (`tables`). */
export const FIRST_SYNC_TABLES = [
  'academic_years',
  'levels',
  'classes',
  'families',
  'students',
  'enrolments',
  'guardians',
  'student_guardians',
  'student_medical_notes',
] as const satisfies readonly SyncTable[];

/** `POST /sync/pull`. A table with no cursor is sent from the start. */
export const syncPullRequestSchema = z.strictObject({
  cursors: z.partialRecord(syncTableSchema, syncCursorSchema),
  /**
   * The tables this version of the app can store. An app that hasn't been updated yet would stop
   * syncing if it were sent one it doesn't know, so it is only sent these.
   */
  tables: z.array(z.string().max(63)).max(100).optional(),
});
export type SyncPullRequest = z.infer<typeof syncPullRequestSchema>;

/** The most rows per table in one pull or rows request. */
export const SYNC_PAGE_SIZE = 500;

const tablePageSchema = z.object({
  rows: z.array(z.record(z.string(), z.unknown())),
  cursor: syncCursorSchema,
  /** More rows are waiting: pull again straight away. */
  more: z.boolean(),
});

export const syncPullResponseSchema = z.object({
  access: syncAccessSchema,
  /** The tables this person may hold. The device empties any table not listed. */
  visible: z.array(syncTableSchema),
  tables: z.partialRecord(syncTableSchema, tablePageSchema),
  /**
   * Per visible table, a fingerprint of the ids the device should hold (see `idFingerprint`).
   * Only sent once no table has `more`.
   */
  fingerprints: z.partialRecord(syncTableSchema, z.string()).nullable(),
});
export type SyncPullResponse = z.infer<typeof syncPullResponseSchema>;

/** `POST /sync/ids`: every id the device should hold in one table. */
export const syncIdsRequestSchema = z.strictObject({ table: syncTableSchema });
export const syncIdsResponseSchema = z.object({ ids: z.array(z.uuid()) });
export type SyncIdsResponse = z.infer<typeof syncIdsResponseSchema>;

/** `POST /sync/rows`: these rows, if the caller may hold them. Ids not returned must be dropped. */
export const syncRowsRequestSchema = z.strictObject({
  table: syncTableSchema,
  ids: z.array(z.uuid()).min(1).max(SYNC_PAGE_SIZE),
});
export type SyncRowsRequest = z.infer<typeof syncRowsRequestSchema>;
export const syncRowsResponseSchema = z.object({
  rows: z.array(z.record(z.string(), z.unknown())),
});

/** One change made on a device, possibly offline. */
export const syncOperationSchema = z.discriminatedUnion('kind', [
  z.object({
    /** Made on the device; also the key that makes a re-sent change harmless. */
    id: z.uuid(),
    kind: z.literal('guardian_edit'),
    rowId: z.uuid(),
    /** Checked against `guardianEditSchema` on the server, one change at a time. */
    changes: z.record(z.string(), z.unknown()),
  }),
  z.object({
    /** Also becomes the id of the saved check. */
    id: z.uuid(),
    kind: z.literal('class_list_check'),
    /** The class. */
    rowId: z.uuid(),
    /** Checked against `classListCheckSchema` on the server. */
    changes: z.record(z.string(), z.unknown()),
  }),
]);
export type SyncOperation = z.infer<typeof syncOperationSchema>;

/** The changes a device may queue, with the fields the server will accept. */
export const SYNC_OPERATION_SCHEMAS = {
  guardian_edit: guardianEditSchema,
  class_list_check: classListCheckSchema,
} as const;

export const syncUploadRequestSchema = z.strictObject({
  ops: z.array(syncOperationSchema).min(1).max(100),
});
export type SyncUploadRequest = z.infer<typeof syncUploadRequestSchema>;

export const syncOperationResultSchema = z.discriminatedUnion('status', [
  z.object({ id: z.uuid(), status: z.literal('ok') }),
  /** The server said no (not allowed, invalid, gone). Sending it again won't help. */
  z.object({ id: z.uuid(), status: z.literal('refused'), code: z.string(), message: z.string() }),
]);
export type SyncOperationResult = z.infer<typeof syncOperationResultSchema>;

export const syncUploadResponseSchema = z.object({
  results: z.array(syncOperationResultSchema),
});
export type SyncUploadResponse = z.infer<typeof syncUploadResponseSchema>;

/** The text both sides hash: the ids, sorted, one per line. */
export function idFingerprintText(ids: Iterable<string>): string {
  return [...ids].sort().join('\n');
}

/**
 * True when the student is in this reach, judged from their enrolments the way the API does:
 * an active enrolment in the current year in one of the classes, or boarding this year.
 */
export function reachIncludes(
  reach: SyncReach | null,
  academicYearId: string | null,
  enrolments: readonly {
    class_id: string;
    academic_year_id: string;
    status: string;
    is_boarder: boolean;
    archived_at: string | null;
  }[],
): boolean {
  if (reach === null) return false;
  if (reach.kind === 'all') return true;
  if (academicYearId === null) return false;
  return enrolments.some(
    (enrolment) =>
      enrolment.archived_at === null &&
      enrolment.academic_year_id === academicYearId &&
      enrolment.status === 'active' &&
      ((reach.boarders && enrolment.is_boarder) || reach.classIds.includes(enrolment.class_id)),
  );
}
