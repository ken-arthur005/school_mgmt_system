import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { baseColumns, users } from './core';

/**
 * A browser install of the staff app (Sprint 4). The id is generated on the device; the short code
 * (shown as D1, D2…) is assigned by the API and later prefixes provisional receipt numbers.
 * Not audited: it holds no money, results or student records.
 */
export const devices = pgTable(
  'devices',
  {
    ...baseColumns(),
    code: integer('code').notNull(),
    // What the device is, e.g. "Android phone · Chrome". Never personal data.
    label: text('label').notNull(),
    // Who used it last. A shared office computer may be used by several people.
    lastUserId: uuid('last_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    // Remote sign-out (a lost phone). The device can't use the API again; signing in on that
    // browser afterwards registers a new device.
    signedOutAt: timestamp('signed_out_at', { withTimezone: true }),
    signedOutBy: uuid('signed_out_by').references(() => users.id, { onDelete: 'restrict' }),
  },
  (t) => [
    uniqueIndex('devices_school_code_key').on(t.schoolId, t.code),
    index('devices_last_user_id_idx').on(t.lastUserId),
    check('devices_code_positive', sql`${t.code} > 0`),
    check('devices_label_not_blank', sql`btrim(${t.label}) <> ''`),
    check(
      'devices_signed_out_by_required',
      sql`(${t.signedOutAt} IS NULL) = (${t.signedOutBy} IS NULL)`,
    ),
  ],
);
