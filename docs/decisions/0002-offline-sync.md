# 0002: Offline sync with Dexie and our own endpoints, not PowerSync (Sprint 4)

Status: accepted, 29/11/2026.

## Context

Staff lose internet and power often, so the staff app must keep working offline and catch up
later (CLAUDE.md §1, §5). The original plan was PowerSync (Postgres → SQLite on the device, an
upload queue to our API). Sprint 4 was the spike to keep it or fall back to Dexie and our own
queue. We compared them properly before building, and chose Dexie.

## Why not PowerSync

PowerSync does the hard parts of sync well: change tracking from the Postgres change stream,
consistent snapshots, records entering or leaving someone's set, and keeping unsent edits on top.
But for one small school it brings more than it saves:

- **An extra service to run or pay for.** PowerSync Cloud (free for development, from $49/month in
  production) or self-hosted on Render. Self-hosting needs Supabase's direct database connection,
  which is IPv6-only, and Render has no IPv6, so it also needs Supabase's paid IPv4 add-on.
- **Another company holding student data** (PowerSync Cloud), to list under Act 843.
- **Permissions in two places.** PowerSync's sync rules would repeat `permissions.ts` and the
  reach rules in YAML: a second security boundary, which CI can't test.
- **A heavier first download.** SQLite compiled to WebAssembly, on cheap phones and costly data.

Our data is small (one school: about 900 students, at most a few thousand rows per person), which
makes the simpler approach safe.

## Decision

**Dexie (IndexedDB) on the device, and four sync endpoints on our API.**

- **What each person holds** is decided by `apps/api/src/modules/sync/repo.ts`, built from the
  same reach rules as every other route (`studentReach`, `studentInReach`, `guardianInReach`). A
  subject teacher gets no guardians or medical notes; a housemaster gets this year's boarders.
- **Change tracking.** Synced tables carry `sync_txid` (the transaction that last wrote the row,
  `pg_current_xact_id()`, kept current by a trigger). A device keeps a cursor per table and asks
  `POST /sync/pull` for rows after it.
- **The late-save fix.** A pull only hands out rows from transactions older than the oldest one
  still running (`pg_snapshot_xmin(pg_current_snapshot())`), inside one `REPEATABLE READ`
  snapshot. A slow save can therefore never be skipped: it (and anything after it) arrives on the
  next pull. Tested in `apps/api/src/modules/sync/sync.test.ts`.
- **Rows entering or leaving a person's set without changing** (a student moves class, a teacher
  is given another class, a new school year): when a pull is complete it also sends a SHA-256 of
  the ids the person should hold, per table. If the device's own fingerprint differs it fetches
  the id list (`/sync/ids`), drops what isn't listed and fetches what's missing (`/sync/rows`).
- **Writes.** An offline change is written to Dexie and an outbox entry in one transaction, and
  re-applied after every pull, so fresh server data never hides it. `POST /sync/upload` checks
  each change against an allow-list and sends it through the normal domain service (today only
  guardian contact edits), answering `ok` or `refused` per change. A change sent twice changes
  nothing (only fields whose value differs are written).
- **Failures.** No signal or a server fault: keep the change, try again with backoff (5 s doubling
  to 5 min, at once on reconnecting). Refused: try 3 times about 25 s apart, then undo it on the
  device (fetch the server's row back) and list it under "Some changes didn't save".
- **Sign-in** uses the normal Supabase token plus the registered device (`x-device-id`); there is
  no separate sync token. A device signed out remotely gets `401 device_signed_out` on its next
  call and wipes itself.
- **When it runs:** after sign-in, every 30 s while the app is open, on reconnecting and on
  returning to the app; in one tab at a time (Web Locks).

## What we measured

- **Download:** the first load is about 280 kB compressed, against about 260 kB before the sprint
  (Dexie is about 31 kB compressed). PowerSync's SQLite alone would have added more than that.
- **Correctness:** API tests check each role's rows against the database, paging, fingerprints,
  idempotent uploads and the late-save case. Device tests (fake-indexeddb) cover storing pulls,
  keeping unsent edits on top, give-up-and-undo, and fingerprint repair.
- **Reliability:** the Playwright test `apps/web/e2e/offline.spec.ts` goes offline, edits, comes
  back and checks the server, 10 times in a row. It passed at phone size and on desktop
  (29/11/2026, about 2 minutes each). The developer repeats this on a real phone.
- **First download:** a teacher's (one class) takes a few seconds; the office's (the whole school)
  took roughly 20–40 s from a laptop running the API locally against the dev database in Ireland.
  On Render (Frankfurt, next to the database) it should be much quicker; measure it there. If it
  stays slow, send bigger pages (`SYNC_PAGE_SIZE`) so a first download needs fewer round trips.
- **Effort:** about one sprint for the sync parts, most of which (devices, upload endpoint,
  local screens, status bar) PowerSync would have needed too.

## Known limits

- **Data on the phone isn't encrypted.** Protection is remote sign-out and the wipe on sign-out.
- **Remote sign-out has a gap.** The device is refused at once, but the Supabase login stays
  valid until it expires, so a copied token could register as a new device. Sprint 10.
- **A long transaction holds back everyone's new changes** until it finishes. Never wrong, only
  late.
- **Each pull recomputes the fingerprints** for that person. Cheap at our size; revisit if a pull
  gets slow (e.g. only send them every few minutes).
- **A teacher's name on a class** is copied when the class row is sent, so a renamed teacher shows
  the old name until the class changes.
- **Searching by a parent's phone** finds nothing for roles that don't hold parents (subject
  teachers); online the API could find them.

## Since then

- **Sprint 5** added the second kind of offline change, class list checks, and `class_list_checks`
  as a synced table. The app now tells `/sync/pull` which tables it can store, so a phone that
  hasn't updated keeps syncing. A check of a list that has since changed is undone at the first
  refusal, not the third.

## When to revisit

If the app serves many schools, or real-time features need changes within seconds, compare again
with a sync engine. Until then this keeps everything in our own code, tested in CI.
