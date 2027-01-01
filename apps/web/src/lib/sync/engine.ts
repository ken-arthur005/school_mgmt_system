import {
  SYNC_PAGE_SIZE,
  SYNC_TABLES,
  syncIdsResponseSchema,
  type SyncOperation,
  type SyncPullRequest,
  type SyncPullResponse,
  syncPullResponseSchema,
  syncRowsResponseSchema,
  type SyncTable,
  type SyncUploadResponse,
  syncUploadResponseSchema,
} from '@school-mgmt/shared';
import { useSyncExternalStore } from 'react';
import { api, ApiError, OfflineError } from '@/lib/api';
import { applyPull, keepAcceptedCheck, keepOnly, localFingerprint, putRows } from './apply';
import { type LocalDb, localDb, type OutboxEntry, readMeta, writeMeta } from './db';
import { afterRefusal, backoffMs, readyToSend } from './retry-policy';

/** The four calls sync makes. Tests pass their own. */
export interface SyncClient {
  pull: (body: SyncPullRequest) => Promise<SyncPullResponse>;
  ids: (table: SyncTable) => Promise<string[]>;
  rows: (table: SyncTable, ids: string[]) => Promise<unknown[]>;
  upload: (ops: SyncOperation[]) => Promise<SyncUploadResponse>;
}

export const apiClient: SyncClient = {
  pull: (body) => api('/sync/pull', syncPullResponseSchema, { method: 'POST', body }),
  ids: async (table) =>
    (await api('/sync/ids', syncIdsResponseSchema, { method: 'POST', body: { table } })).ids,
  rows: async (table, ids) =>
    (await api('/sync/rows', syncRowsResponseSchema, { method: 'POST', body: { table, ids } }))
      .rows,
  upload: (ops) => api('/sync/upload', syncUploadResponseSchema, { method: 'POST', body: { ops } }),
};

const UPLOAD_BATCH = 100;

/** Fetches rows by id in pages and stores them (or drops the ones no longer the person's). */
async function fetchRows(db: LocalDb, client: SyncClient, table: SyncTable, ids: string[]) {
  for (let start = 0; start < ids.length; start += SYNC_PAGE_SIZE) {
    const asked = ids.slice(start, start + SYNC_PAGE_SIZE);
    await putRows(db, table, asked, await client.rows(table, asked));
  }
}

/** Who a refused change was for, by name. */
async function nameFor(db: LocalDb, entry: OutboxEntry): Promise<string> {
  if (entry.kind === 'class_list_check') return (await db.classes.get(entry.rowId))?.name ?? '';
  const guardian = await db.guardians.get(entry.rowId);
  return guardian === undefined ? '' : `${guardian.first_name} ${guardian.surname}`;
}

/**
 * Sends waiting changes. Accepted ones leave the outbox. Refused ones wait and are tried again;
 * after the third refusal (or the first, if trying again can't help) the change is undone on the
 * phone (the server's row is fetched back) and listed under "didn't save" with the server's reason.
 * `onDelivered` hears how many changes that had been waiting for a connection were accepted.
 */
async function upload(
  db: LocalDb,
  client: SyncClient,
  now: () => number,
  onDelivered: (count: number) => void,
): Promise<void> {
  const waiting = await db.outbox.orderBy('createdAt').toArray();
  const ready = waiting.filter((entry) => readyToSend(entry, now())).slice(0, UPLOAD_BATCH);
  if (ready.length === 0) return;

  let results: SyncUploadResponse['results'];
  try {
    ({ results } = await client.upload(
      ready.map(({ id, kind, rowId, changes }) => ({ id, kind, rowId, changes })),
    ));
  } catch (error) {
    // Kept with the change, so it is still known if the app is closed before the internet returns.
    await db.outbox.bulkUpdate(ready.map(({ id }) => ({ key: id, changes: { waited: true } })));
    throw error;
  }
  let delivered = 0;
  const undone: string[] = [];
  for (const result of results) {
    const entry = ready.find((candidate) => candidate.id === result.id);
    if (entry === undefined) continue;
    if (result.status === 'ok') {
      await db.transaction('rw', db.outbox, db.class_list_checks, db.meta, async () => {
        await db.outbox.delete(entry.id);
        if (entry.kind === 'class_list_check') await keepAcceptedCheck(db, entry);
      });
      if (entry.waited === true) delivered += 1;
      continue;
    }
    // Replaced by a newer one while it was being sent: what the server said no longer matters.
    if ((await db.outbox.get(entry.id)) === undefined) continue;
    const { entry: next, giveUp } = afterRefusal(entry, now(), result.code);
    if (!giveUp) {
      await db.outbox.put(next);
      continue;
    }
    const who = await nameFor(db, entry);
    await db.transaction('rw', db.outbox, db.problems, async () => {
      await db.outbox.delete(entry.id);
      await db.problems.put({
        id: entry.id,
        kind: entry.kind,
        who,
        fields: entry.kind === 'guardian_edit' ? Object.keys(entry.changes) : [],
        ...(entry.kind === 'class_list_check' && entry.changes.result === 'problem'
          ? { note: entry.changes.note }
          : {}),
        message: result.message,
        at: now(),
      });
    });
    if (entry.kind === 'guardian_edit') undone.push(entry.rowId);
  }
  if (delivered > 0) onDelivered(delivered);
  // Undo: put back what the server has (other unsent changes are re-applied on top).
  if (undone.length > 0) await fetchRows(db, client, 'guardians', [...new Set(undone)]);
}

/** Pulls until the server has nothing more, then checks the id fingerprints. */
async function pull(db: LocalDb, client: SyncClient, onPage: () => void): Promise<void> {
  for (let page = 0; page < 1000; page += 1) {
    const cursors = (await readMeta(db, 'cursors')) ?? {};
    const response = await client.pull({ cursors, tables: [...SYNC_TABLES] });
    await applyPull(db, response);
    onPage();
    if (response.fingerprints === null) continue;

    // Rows can enter or leave a person's set without changing (a student moves class, a teacher
    // is given another class, a new school year). The fingerprints show it; ids and rows fix it.
    for (const table of response.visible) {
      const expected = response.fingerprints[table];
      if (expected === undefined || expected === (await localFingerprint(db, table))) continue;
      const missing = await keepOnly(db, table, await client.ids(table));
      await fetchRows(db, client, table, missing);
    }
    return;
  }
  throw new Error('Sync did not finish');
}

/** One full sync: send what's waiting, then bring this device up to date. */
export async function syncOnce(
  db: LocalDb,
  client: SyncClient,
  options: {
    now?: () => number;
    onPage?: () => void;
    onDelivered?: (count: number) => void;
  } = {},
): Promise<void> {
  const now = options.now ?? Date.now;
  await upload(db, client, now, options.onDelivered ?? (() => undefined));
  await pull(db, client, options.onPage ?? (() => undefined));
  await writeMeta(db, 'ready', true);
  await writeMeta(db, 'lastSyncedAt', now());
}

// --- Running sync in the app -------------------------------------------------------------------

export interface SyncState {
  running: boolean;
  /** Why the last attempt failed, or null if it worked. */
  failure: 'offline' | 'server' | null;
  /** Pages received in the current run, to show progress on the first download. */
  pages: number;
}

let state: SyncState = { running: false, failure: null, pages: 0 };
const listeners = new Set<() => void>();

function setState(next: Partial<SyncState>): void {
  state = { ...state, ...next };
  listeners.forEach((notify) => {
    notify();
  });
}

export function useSyncState(): SyncState {
  return useSyncExternalStore(
    (notify) => {
      listeners.add(notify);
      return () => listeners.delete(notify);
    },
    () => state,
  );
}

const deliveredListeners = new Set<(count: number) => void>();

/** Calls back when changes that were waiting for the internet have reached the server. */
export function onChangesDelivered(listener: (count: number) => void): () => void {
  deliveredListeners.add(listener);
  return () => {
    deliveredListeners.delete(listener);
  };
}

/** How often an open app checks for changes. */
const EVERY_MS = 30_000;

let started = false;
let failures = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
let again = false;

function schedule(delay: number): void {
  if (!started) return;
  if (timer !== null) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void run();
  }, delay);
}

/** Runs `work` in only one tab at a time; other tabs see the results through Dexie. */
async function inOneTab(work: () => Promise<void>): Promise<void> {
  if (typeof navigator !== 'undefined' && 'locks' in navigator) {
    await navigator.locks.request('sync', { ifAvailable: true }, async (lock) => {
      if (lock !== null) await work();
    });
    return;
  }
  await work();
}

async function run(): Promise<void> {
  if (!started) return;
  if (state.running) {
    again = true;
    return;
  }
  setState({ running: true, pages: 0 });
  let delay = EVERY_MS;
  try {
    await inOneTab(() =>
      syncOnce(localDb, apiClient, {
        onPage: () => {
          setState({ pages: state.pages + 1 });
        },
        onDelivered: (count) => {
          deliveredListeners.forEach((notify) => {
            notify(count);
          });
        },
      }),
    );
    failures = 0;
    setState({ failure: null });
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      // Signed out (or this device was): the sign-out handling takes it from here.
      stopSync();
    } else {
      failures += 1;
      setState({ failure: error instanceof OfflineError ? 'offline' : 'server' });
      // Wait longer after each failure; coming back online tries again at once.
      delay = backoffMs(failures);
    }
  } finally {
    setState({ running: false });
  }
  if (again) {
    again = false;
    delay = 0;
  }
  schedule(document.visibilityState === 'visible' ? delay : Math.max(delay, EVERY_MS));
}

/** Sync as soon as possible (after an edit, or when the internet comes back). */
export function requestSync(): void {
  failures = 0;
  schedule(0);
}

function onVisibility(): void {
  if (document.visibilityState === 'visible') requestSync();
}

/** Starts syncing for the signed-in person: now, every 30 s while open, and on reconnecting. */
export function startSync(): void {
  if (started) return;
  started = true;
  window.addEventListener('online', requestSync);
  document.addEventListener('visibilitychange', onVisibility);
  requestSync();
}

export function stopSync(): void {
  started = false;
  if (timer !== null) clearTimeout(timer);
  timer = null;
  window.removeEventListener('online', requestSync);
  document.removeEventListener('visibilitychange', onVisibility);
}
