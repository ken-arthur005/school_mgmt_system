import {
  type ClassListCheck,
  type GuardianEdit,
  idFingerprintText,
  SYNC_TABLES,
  type SyncCursor,
  type SyncPullResponse,
  type SyncRow,
  type SyncRows,
  syncRowSchemas,
  type SyncTable,
  uuidv7,
} from '@school-mgmt/shared';
import {
  type ClassListCheckEntry,
  type LocalDb,
  type OutboxEntry,
  readMeta,
  syncedTable,
  writeMeta,
} from './db';

/** The guardian columns each editable field is stored in on the device. */
const GUARDIAN_COLUMNS = {
  surname: 'surname',
  firstName: 'first_name',
  otherNames: 'other_names',
  primaryPhone: 'primary_phone',
  secondaryPhone: 'secondary_phone',
  whatsappPhone: 'whatsapp_phone',
  email: 'email',
  occupation: 'occupation',
  address: 'address',
  digitalAddress: 'digital_address',
} as const satisfies Record<keyof GuardianEdit, keyof SyncRows['guardians']>;

const ALL_STORES = (db: LocalDb) => [...SYNC_TABLES.map((table) => db[table]), db.outbox, db.meta];

/** Checks rows from the server against the shared shapes before they are stored. */
function parseRows(table: SyncTable, rows: readonly unknown[]): SyncRow[] {
  const schema = syncRowSchemas[table];
  return rows.map((row) => schema.parse(row));
}

/** Puts one unsent change on the local copy. Call inside a transaction that covers its tables. */
async function applyEntry(db: LocalDb, entry: OutboxEntry): Promise<void> {
  // A class list check changes no row: screens read it from the outbox.
  if (entry.kind !== 'guardian_edit') return;
  const guardian = await db.guardians.get(entry.rowId);
  if (guardian === undefined) return;
  const update: Partial<SyncRows['guardians']> = {};
  for (const [field, value] of Object.entries(entry.changes) as [keyof GuardianEdit, unknown][]) {
    Object.assign(update, { [GUARDIAN_COLUMNS[field]]: value });
  }
  await db.guardians.update(entry.rowId, update);
  // The server clears WhatsApp consent when the number changes; show the same until it answers.
  if (
    entry.changes.whatsappPhone !== undefined &&
    entry.changes.whatsappPhone !== guardian.whatsapp_phone
  ) {
    await db.student_guardians
      .where('guardian_id')
      .equals(entry.rowId)
      .modify({ whatsapp_opt_in: false });
  }
}

/** Re-applies every unsent change, oldest first, so fresh server data never hides one. */
async function reapplyOutbox(db: LocalDb): Promise<void> {
  const entries = await db.outbox.orderBy('createdAt').toArray();
  for (const entry of entries) await applyEntry(db, entry);
}

/**
 * Stores one pull answer in a single transaction: tables this person may no longer hold are
 * emptied, new and changed rows are stored, cursors move on, and unsent changes go back on top.
 */
export async function applyPull(db: LocalDb, response: SyncPullResponse): Promise<void> {
  await db.transaction('rw', ALL_STORES(db), async () => {
    for (const table of SYNC_TABLES) {
      if (!response.visible.includes(table)) await syncedTable(db, table).clear();
    }
    const before = (await readMeta(db, 'cursors')) ?? {};
    // Only tables this person still holds keep a cursor.
    const cursors: Partial<Record<SyncTable, SyncCursor>> = {};
    for (const table of response.visible) {
      const page = response.tables[table];
      const previous = before[table];
      if (page !== undefined) {
        await syncedTable(db, table).bulkPut(parseRows(table, page.rows));
        cursors[table] = page.cursor;
      } else if (previous !== undefined) {
        cursors[table] = previous;
      }
    }
    await writeMeta(db, 'cursors', cursors);
    await writeMeta(db, 'access', response.access);
    await writeMeta(db, 'visible', response.visible);
    await reapplyOutbox(db);
  });
}

/**
 * Keeps only the rows whose ids the server listed. Returns the listed ids this device doesn't
 * have yet: rows that came into the person's set without changing (e.g. a student moved into
 * their class).
 */
export async function keepOnly(
  db: LocalDb,
  table: SyncTable,
  ids: readonly string[],
): Promise<string[]> {
  const wanted = new Set(ids);
  const store = syncedTable(db, table);
  return db.transaction('rw', store, async () => {
    const held = await store.toCollection().primaryKeys();
    await store.bulkDelete(held.filter((id) => !wanted.has(id)));
    const heldSet = new Set(held);
    return ids.filter((id) => !heldSet.has(id));
  });
}

/**
 * Stores rows fetched by id. Ids that were asked for but not returned are no longer this
 * person's, so they are removed. Unsent changes go back on top.
 */
export async function putRows(
  db: LocalDb,
  table: SyncTable,
  asked: readonly string[],
  rows: readonly unknown[],
): Promise<void> {
  const parsed = parseRows(table, rows);
  const returned = new Set(parsed.map((row) => row.id));
  await db.transaction('rw', ALL_STORES(db), async () => {
    await syncedTable(db, table).bulkPut(parsed);
    await syncedTable(db, table).bulkDelete(asked.filter((id) => !returned.has(id)));
    await reapplyOutbox(db);
  });
}

/** A fingerprint of a set of ids, computed like the server's. */
export async function idFingerprint(ids: readonly string[]): Promise<string> {
  const bytes = new TextEncoder().encode(idFingerprintText(ids));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** A fingerprint of the ids held in a table. */
export async function localFingerprint(db: LocalDb, table: SyncTable): Promise<string> {
  return idFingerprint(await syncedTable(db, table).toCollection().primaryKeys());
}

const waitingNow = (now: number) => ({
  id: uuidv7(now),
  createdAt: now,
  refusals: 0,
  lastRefusedAt: null,
  // The internet may return before sync first tries to send it. Sync also sets this on failure.
  waited: !navigator.onLine,
});

/**
 * Saves a guardian edit on this device: the change shows at once and waits in the outbox until
 * the server accepts it. `changes` must already be checked with `guardianEditSchema`.
 */
export async function queueGuardianEdit(
  db: LocalDb,
  guardianId: string,
  changes: GuardianEdit,
  now: number = Date.now(),
): Promise<OutboxEntry> {
  const entry: OutboxEntry = {
    ...waitingNow(now),
    kind: 'guardian_edit',
    rowId: guardianId,
    changes,
  };
  await db.transaction('rw', ALL_STORES(db), async () => {
    await db.outbox.add(entry);
    await applyEntry(db, entry);
  });
  return entry;
}

/**
 * Saves a class teacher's word on their list on this device until the server accepts it. It takes
 * the place of an unsent one for the same class: only the last word counts.
 */
export async function queueClassListCheck(
  db: LocalDb,
  classId: string,
  check: ClassListCheck,
  now: number = Date.now(),
): Promise<void> {
  await db.transaction('rw', db.outbox, async () => {
    await db.outbox
      .filter((entry) => entry.kind === 'class_list_check' && entry.rowId === classId)
      .delete();
    await db.outbox.add({
      ...waitingNow(now),
      kind: 'class_list_check',
      rowId: classId,
      changes: check,
    });
  });
}

/**
 * The server accepted a check: keep it here, so the class doesn't look unchecked until the
 * server's own row arrives with the next pull.
 */
export async function keepAcceptedCheck(db: LocalDb, entry: ClassListCheckEntry): Promise<void> {
  const { changes } = entry;
  const others = await db.class_list_checks.where('class_id').equals(entry.rowId).toArray();
  // This phone's clock may be behind the server's, but this check is still the latest.
  const latest = Math.max(entry.createdAt, ...others.map((row) => Date.parse(row.created_at) + 1));
  const me = await readMeta(db, 'me');
  await db.class_list_checks.put({
    id: entry.id,
    class_id: entry.rowId,
    result: changes.result,
    note: changes.result === 'problem' ? changes.note : null,
    students_fingerprint: changes.studentsFingerprint,
    checked_by: me?.displayName ?? null,
    created_at: new Date(latest).toISOString(),
    archived_at: null,
  });
}
