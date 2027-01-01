import { CLASS_LIST_RESULTS } from '@school-mgmt/shared';
import { sql } from 'drizzle-orm';
import { check, index, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { baseColumns, oneOf, syncColumns } from './core';
import { classes } from './setup';

/**
 * A class teacher's word on their class list. Each check is a new row; the newest one counts, and
 * only while the class still holds the same students (`students_fingerprint`).
 */
export const classListChecks = pgTable(
  'class_list_checks',
  {
    ...baseColumns(),
    ...syncColumns(),
    classId: uuid('class_id')
      .notNull()
      .references(() => classes.id, { onDelete: 'restrict' }),
    result: text('result', { enum: CLASS_LIST_RESULTS }).notNull(),
    // What is wrong, in the teacher's words.
    note: text('note'),
    // The students the teacher saw (see idFingerprintText in @school-mgmt/shared).
    studentsFingerprint: text('students_fingerprint').notNull(),
  },
  (t) => [
    index('class_list_checks_sync_idx').on(t.syncTxid, t.id),
    index('class_list_checks_class_created_idx').on(t.classId, t.createdAt),
    check('class_list_checks_result_valid', oneOf(t.result, CLASS_LIST_RESULTS)),
    check(
      'class_list_checks_problem_has_note',
      sql`${t.result} <> 'problem' OR btrim(coalesce(${t.note}, '')) <> ''`,
    ),
  ],
);
