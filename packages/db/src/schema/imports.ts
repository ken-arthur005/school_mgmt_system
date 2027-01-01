import {
  IMPORT_DECISION_ANSWERS,
  IMPORT_DECISION_KINDS,
  IMPORT_JOB_STATUSES,
  IMPORT_ROW_OUTCOMES,
} from '@school-mgmt/shared';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { baseColumns, oneOf, users } from './core';
import { students } from './people';
import { academicYears, classes } from './setup';

/**
 * One spreadsheet of students. The file itself is never stored, and the rows' contents are cleared
 * once the import finishes or is discarded (Act 843: keep only what's needed). Not audited: the
 * students, guardians and enrolments it creates are.
 */
export const importJobs = pgTable(
  'import_jobs',
  {
    ...baseColumns(),
    academicYearId: uuid('academic_year_id')
      .notNull()
      .references(() => academicYears.id, { onDelete: 'restrict' }),
    status: text('status', { enum: IMPORT_JOB_STATUSES }).notNull().default('draft'),
    // The sheet's own column headings, in order.
    headings: jsonb('headings').$type<string[]>().notNull(),
    // Our field -> the position of its column in the sheet.
    columnMatches: jsonb('column_matches').$type<Record<string, number>>().notNull(),
    // A class name as written in the sheet -> our class id, for names we couldn't work out.
    classMatches: jsonb('class_matches')
      .$type<Record<string, string>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    // Every row's class, when the sheet has no class column.
    classId: uuid('class_id').references(() => classes.id, { onDelete: 'restrict' }),
    // The office said these parents agreed to WhatsApp messages (Act 843): who and when.
    consentConfirmedAt: timestamp('consent_confirmed_at', { withTimezone: true }),
    consentConfirmedBy: uuid('consent_confirmed_by').references(() => users.id, {
      onDelete: 'restrict',
    }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('import_jobs_one_draft_per_school')
      .on(t.schoolId)
      .where(sql`${t.status} = 'draft'`),
    index('import_jobs_academic_year_id_idx').on(t.academicYearId),
    check('import_jobs_status_valid', oneOf(t.status, IMPORT_JOB_STATUSES)),
    check('import_jobs_finished_at_set', sql`(${t.status} = 'draft') = (${t.finishedAt} IS NULL)`),
    check(
      'import_jobs_consent_by_set',
      sql`(${t.consentConfirmedAt} IS NULL) = (${t.consentConfirmedBy} IS NULL)`,
    ),
  ],
);

export const importRows = pgTable(
  'import_rows',
  {
    ...baseColumns(),
    jobId: uuid('job_id')
      .notNull()
      .references(() => importJobs.id, { onDelete: 'restrict' }),
    // As numbered in the spreadsheet, so people can find the row in Excel.
    rowNumber: integer('row_number').notNull(),
    // The row as written, one value per column. Null once the job is finished.
    cells: jsonb('cells').$type<string[]>(),
    leftOut: boolean('left_out').notNull().default(false),
    // Set when the import runs.
    outcome: text('outcome', { enum: IMPORT_ROW_OUTCOMES }),
    studentId: uuid('student_id').references(() => students.id, { onDelete: 'restrict' }),
  },
  (t) => [
    unique('import_rows_job_row_key').on(t.jobId, t.rowNumber),
    index('import_rows_student_id_idx').on(t.studentId),
    check('import_rows_outcome_valid', oneOf(t.outcome, IMPORT_ROW_OUTCOMES)),
  ],
);

/** The office's answer to one "are these the same?" question. */
export const importDecisions = pgTable(
  'import_decisions',
  {
    ...baseColumns(),
    jobId: uuid('job_id')
      .notNull()
      .references(() => importJobs.id, { onDelete: 'restrict' }),
    kind: text('kind', { enum: IMPORT_DECISION_KINDS }).notNull(),
    // Made of row numbers and ids, never names or phone numbers: decisions outlive the rows.
    key: text('key').notNull(),
    answer: text('answer', { enum: IMPORT_DECISION_ANSWERS }).notNull(),
  },
  (t) => [
    unique('import_decisions_job_kind_key').on(t.jobId, t.kind, t.key),
    check('import_decisions_kind_valid', oneOf(t.kind, IMPORT_DECISION_KINDS)),
    check('import_decisions_answer_valid', oneOf(t.answer, IMPORT_DECISION_ANSWERS)),
  ],
);
