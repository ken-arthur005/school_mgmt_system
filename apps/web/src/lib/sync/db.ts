import type {
  ClassListCheck,
  GuardianEdit,
  Me,
  SyncAccess,
  SyncCursor,
  SyncRow,
  SyncRows,
  SyncTable,
} from '@school-mgmt/shared';
import Dexie, { type EntityTable, type Table } from 'dexie';

interface Waiting {
  /** Made on the device; the server uses it to recognise a change sent twice. */
  id: string;
  createdAt: number;
  /** How many times the server has said no, and when it last did. */
  refusals: number;
  lastRefusedAt: number | null;
  /** It could not be sent at first (no internet), so the person is told when it finally goes. */
  waited?: boolean;
}

/**
 * Applied to the local copy at once, and again after every pull, so fresh server data never
 * hides it.
 */
export interface GuardianEditEntry extends Waiting {
  kind: 'guardian_edit';
  rowId: string;
  /** What the server is sent (the API's field names, phones in +233 form). */
  changes: GuardianEdit;
}

/**
 * A class teacher's word on their list. Screens read it from here until the server accepts it
 * (`classListState` in views.ts); only then does it join the other checks.
 */
export interface ClassListCheckEntry extends Waiting {
  kind: 'class_list_check';
  /** The class. */
  rowId: string;
  changes: ClassListCheck;
}

/** A change made on this device and not yet accepted by the server. Sent by the sync engine. */
export type OutboxEntry = GuardianEditEntry | ClassListCheckEntry;

/** A change the server kept refusing, undone on the phone. Shown until the user dismisses it. */
export interface SyncProblem {
  id: string;
  /** Missing on problems saved before there was more than one kind: a guardian edit. */
  kind?: OutboxEntry['kind'];
  /** Who the change was for: the guardian's name, or the class. */
  who: string;
  /** The fields that were changed, by their labels' keys. */
  fields: string[];
  /** What they had written, so it isn't lost. */
  note?: string;
  message: string;
  at: number;
}

/** Small values kept beside the data. */
export interface MetaValues {
  /** Whose records these are. Signing in as someone else wipes them first. */
  userId: string;
  /** Where this device is up to in each table. */
  cursors: Partial<Record<SyncTable, SyncCursor>>;
  access: SyncAccess;
  visible: SyncTable[];
  /** The first full download has finished. */
  ready: boolean;
  lastSyncedAt: number;
  /** The signed-in person, so the app opens without internet. */
  me: Me;
}

export interface MetaRow<K extends keyof MetaValues = keyof MetaValues> {
  key: K;
  value: MetaValues[K];
}

type SyncedTables = { [T in SyncTable]: EntityTable<SyncRows[T], 'id'> };

export type LocalDb = Dexie &
  SyncedTables & {
    outbox: Table<OutboxEntry, string>;
    problems: EntityTable<SyncProblem, 'id'>;
    meta: EntityTable<MetaRow, 'key'>;
  };

/** Indexes are the fields screens look rows up by; everything else is read whole. */
export function createLocalDb(name = 'bha-staff'): LocalDb {
  const db = new Dexie(name) as LocalDb;
  db.version(1).stores({
    academic_years: 'id',
    levels: 'id',
    classes: 'id, academic_year_id',
    families: 'id',
    students: 'id, family_id',
    enrolments: 'id, student_id, class_id',
    guardians: 'id',
    student_guardians: 'id, student_id, guardian_id',
    student_medical_notes: 'id, student_id',
    outbox: 'id, createdAt',
    problems: 'id',
    meta: 'key',
  });
  // `at`: the list of changes that didn't save is shown newest first.
  db.version(2).stores({ class_list_checks: 'id, class_id', problems: 'id, at' });
  return db;
}

/** The app's one local database. */
export const localDb = createLocalDb();

/** One synced table, for code that treats every table alike (storing pulled rows, ids). */
export function syncedTable(db: LocalDb, table: SyncTable): Table<SyncRow, string> {
  return db[table] as unknown as Table<SyncRow, string>;
}

export async function readMeta<K extends keyof MetaValues>(
  db: LocalDb,
  key: K,
): Promise<MetaValues[K] | undefined> {
  const row = await db.meta.get(key);
  return row?.value as MetaValues[K] | undefined;
}

export async function writeMeta<K extends keyof MetaValues>(
  db: LocalDb,
  key: K,
  value: MetaValues[K],
): Promise<void> {
  await db.meta.put({ key, value });
}

/** Empties everything on this device: data, unsent changes and problems. */
export async function wipeLocalDb(db: LocalDb): Promise<void> {
  await db.delete();
  await db.open();
}
