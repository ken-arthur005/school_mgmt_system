# Project notes

Running notes that carry across sprints: decisions made in discussion, conventions that aren't
obvious from the code, and things later sprints will need. Rules live in `CLAUDE.md`; longer
reasoning lives in `docs/decisions/`. Update this file as decisions happen, not only at sprint end.

## Carried forward / open items

- **Admission number format:** `YYYY/NNNN` for now (Sprint 5); the school may still choose another.
- **2FA** for `owner`, `head`, `bursar`, `admin`, `system_admin`: deferred to Sprint 10.
- **Phone sign-in:** Sprint 8, via Supabase's Send SMS hook → our SMS adapter (see Sprint 2).
- **Deploys:** Render `autoDeploy` is on, on purpose: a push to `main` deploys the API. Set new
  variables and run new migrations **before** pushing.
- **Sprint 3 deploy:** done and confirmed by the developer (28/11/2026), including
  `SUPABASE_SECRET_KEY` on Render. Supabase `school_mgmt_system` (dev) has migrations 0000-0004,
  seed data, dev logins and the private `photos` bucket.
- **Device id:** filled from Sprint 4 (`x-device-id` on every call; see Sprint 4 below).
- **Boarders** are `enrolments.is_boarder` in the current year (the seed sets it for JHS 3).
  Housemasters see these students. Houses and beds come in Phase 4.
- **Archiving** students and guardians: not built. Students are added and marked as left (Sprint 5);
  a guardian is only created together with a link to a student. The import
  matches duplicate guardians in a file; joining two already on file isn't built.
- **Web bundle:** about 280 kB compressed on first load after Sprint 4 (260 kB before). The
  shared chunk holds Supabase and the phone-number library; trim if it grows.
- **Money permissions are coarse** (`fees.read`, `fees.manage`, `payments.read`,
  `payments.record`, `payments.reverse`; owner, head and bursar only). Split them in Sprints 6–7,
  e.g. who reverses payments and who approves discounts (still an open question in CLAUDE.md).
- **Student fields not editable through PATCH /students:** admission number (server-assigned),
  status (changes with enrolment: promotion/withdrawal flows), `admitted_on`, photo (its own
  endpoint).

## Sprint 5: School setup and data import

Decisions from the planning discussion (01/01/2027):

- **No real data this sprint.** The live app stays `APP_ENV=staging` with made-up data. At launch:
  wipe, switch to production, then import the real file.
- **Admission numbers:** keep the file's; otherwise `YYYY/NNNN` (admission year, or the current
  academic year's starting year).
- **Missing details:** date of birth and admission date may be blank. Names, sex, class and one
  guardian phone are required. The office can fill in both dates later, but not blank them.
- **Import:** nothing is added until every row is fixed or left out. A second upload adds only new
  students and lists differences. Likely duplicate parents are always shown, pre-ticked only when
  phone and name match.
- **WhatsApp consent** defaults to yes, but only once the office ticks that the parents agreed.
- **`system_admin`** (the developer) now does everything the office does, plus setup and accounts.
  No money. Its devices hold every student record.
- **Staff logins:** a temporary password, changed at first sign-in. Only owner and system_admin may
  grant `owner` or `system_admin`, or reset or switch off those accounts.

How it works:

- **New permissions:** `setup.manage`, `accounts.manage` (owner, head, system_admin),
  `classes.manage`, `students.enrol`, `students.import` (also admin), `class_lists.confirm`
  (class teachers).
- **Migrations 0007 and 0008** are on Supabase (dev), applied by the developer. Phones must take the
  app update before the first import: the old app can't read a blank date of birth.
- **Import tables aren't audited,** so personal data cleared from them doesn't live on in
  `audit_log`. What an import creates is audited as usual.
- **`pnpm db:reset --no-students`** seeds the school, classes and staff with nobody enrolled, to
  rehearse the import.
- **School setup** (`modules/setup`, `features/setup`): years and terms, levels and subjects for
  `setup.manage`; classes and teachers for `classes.manage`, so the office too. Online only. Every
  change goes through `setupChange()`, which holds the school's row so changes take turns. So
  does putting a student in a class, because a class is only removed when empty.
- **The current year is a date, not a setting:** on a year's first day the whole app moves to its
  classes. A year that has begun and has classes can't be moved into the future.
- **Finished years are frozen:** their classes and teachers can't be changed. Renaming a level
  renames its classes from the current year on.
- **Class names come from the level and letter.** A level has one class, or classes with letters,
  never both. A new class copies the subjects its level took this year, or last time it ran.
- **Subjects are set per level** and applied to each of its classes. One that somebody teaches, or a
  Ghanaian language students chose, can't be taken off.
- **Teacher roles are automatic** (`setup/teacher-roles.ts`, rules in ADR 0001): call
  `syncTeacherRoles()` after anything that changes who teaches what, and when a login is created.
  Nothing else may write `class_teacher` or `subject_teacher`.
- **Staff accounts** (`modules/staff`, `features/staff`) need `accounts.manage`; the office sees staff
  but nothing about logins. Supabase Auth is reached only through the `StaffAuth` adapter
  (`staff/auth-accounts.ts`); tests use an in-memory one. An account made in Supabase is removed
  again if our own save fails.
- **Who may change a login** is one shared rule, `loginBlock()` in `permissions.ts`: nobody changes
  their own, and only owner and system_admin touch a login holding either of those roles. Changing a
  sign-in email counts, because whoever controls the email controls the login.
- **A login needs at least one role**, given by hand or from a class. Someone who later loses their
  last one (a teacher with no classes) is told to ask the office (`no_role`).
- **Temporary passwords** are shown once, never stored or logged. While `must_change_password` is
  set, the API answers only `GET /me`, `POST /devices` and `POST /me/password` (routes marked
  `beforePasswordChange`). Changing a password ends every session, so the app signs in again.
- **Switching a login off** sets `users.archived_at`, bans the Supabase account and signs out the
  devices the person used last, which wipes them. An office computer they shared but weren't the last
  to use stays signed in for the others; their own login is refused there too.
- **Adding, moving and leaving** (`modules/enrolment`, permission `students.enrol`), online only and
  for this year's classes only. Next year's classes are filled by promotion (Phase 3).
  - Admission numbers come from `nextAdmissionNumbers()`, which must run inside `setupChange()` so
    two students never get the same one. The import (step 5) must use it too.
  - Adding asks first if a student with that name, or a guardian with that phone, is on file.
  - Moving changes the year's one enrolment; `audit_log` keeps the old class. A Ghanaian language
    the new class doesn't offer is cleared.
  - Leaving sets `withdrawn` or `transferred` on the student and this year's enrolment, with the
    last day. Class, guardians and family stay, so "Bring back" (also the Undo) restores them.
  - JHS 3 is ticked as boarding by default (`usuallyBoards()`); the office can change it.
  - The search screen can also show students who have left, for school-wide roles.
- **Import** (`modules/imports`, `features/imports`, permission `students.import`), online only:
  - The sheet's rows are kept in `import_rows` only until the import finishes or is thrown away.
    Problems and matches are never stored: `checkImport()` works them out from the rows, the
    office's answers and who is on file, and again inside the import's own transaction. If its
    fingerprint differs from what the person saw, nothing is saved and they look again.
  - Only the columns in `IMPORT_FIELDS` are read. Religion, address and the like are not.
  - A student is on file if the admission number matches, or name and date of birth. With a date
    missing, the same name and a parent's phone also counts. Any other match is asked.
  - A row whose student is on file is never an error, since nothing is taken from it.
  - Parents are only compared when they share a phone number. Two people with one name and two
    numbers stay separate and aren't asked about.
  - Names all in capitals are tidied ("MENSAH" → "Mensah"). Two-digit years mean 20xx.
  - Limits: 5 MB, 5,000 rows, one unfinished import per school.
  - `pnpm import:sample` writes a messy made-up list and its corrected copy to the project folder
    (ignored by git). Rehearse after `pnpm db:reset --no-students`.
- **Class list checks** (`modules/class-lists`, `features/classes`, table `class_list_checks`):
  - The class teacher says "This list is correct" or "Something is wrong" with a note, online or
    offline. Every check is a new row; the latest one counts.
  - Each check carries a fingerprint of the students the teacher saw. The server refuses it if the
    class has changed (`class_list_changed`), and the phone gives up at once, not after three tries.
  - Any student joining or leaving the class makes the list "Changed since it was checked". Fixing
    a name or a date doesn't, so the teacher closes that problem with "It is correct now".
  - Who holds them: the class's own teacher, and everyone with `classes.manage`. Not the bursar,
    subject teachers or housemaster. The office follows progress at `/classes/checks`.
  - Unsent checks stay in the outbox and screens read them from there (`lastWords` in `views.ts`).
    Putting them straight in the synced table would let the next pull remove them, because the
    server doesn't list their ids yet.
- **Sync sends only tables the app knows:** the app lists its tables in `/sync/pull`. Without the
  list (an app from before this change) it gets `FIRST_SYNC_TABLES`, so adding a synced table no
  longer stops phones that haven't updated. Never add to `FIRST_SYNC_TABLES`.
- **Dexie version 2:** adds `class_list_checks`, and an index on `problems.at`. Without that index,
  opening "Some changes didn't save" crashed the app (since Sprint 4).
- **End-to-end tests:** `e2e/school-setup.spec.ts` covers a temporary password, a small import and
  an offline class list check. It can be run again and again on the dev data: it ends with the
  teacher's usual password, and the two imported children (in Creche) are added only once. It needs
  `E2E_HEAD_EMAIL` in `apps/api/.env`.
- **More:** `docs/decisions/0003-data-import.md` (why the import works this way) and
  `docs/runbooks/import.md` (how to rehearse and run it).
- **API tests:** `setup.test.ts`, `staff.test.ts`, `enrolment.test.ts`, `class-lists.test.ts`,
  `imports.test.ts` (two) and `access-matrix.test.ts` each have their own database
  (`startTestApp(database)`), because they change classes, teachers and logins the other files count on.

## Sprint 4: Offline spike

Decisions from the planning discussion:

- **Dexie + our own sync endpoints, not PowerSync.** Reasons in CLAUDE.md §5 and
  `docs/decisions/0002-offline-sync.md`. PowerSync was compared in detail (Cloud vs self-hosted on
  Render, its own tokens vs Supabase's) and dropped before any setup.
- **PIN unlock** moved to "maybe later" in CLAUDE.md §18.
- **What syncs:** students, guardians, student_guardians, families, classes, levels, academic
  years, enrolments, medical notes, each limited by the role's reach. The bursar gets all students
  and guardians, read-only. Photos stay online-only (`POST /photos/links`); offline, faces show
  initials.
- **Offline writes:** only guardian edits (contact details; names too for the office), and class list
  checks since Sprint 5. Everything
  else needs the internet: those buttons take `needsInternet` and say "(Needs internet)".
- **All roles** sync, every 30 s while open, plus on opening, reconnecting and returning to the
  app.
- **Refused changes:** tried 3 times about 25 s apart, then undone on the device with the
  server's reason under "Some changes didn't save". No signal or server faults: retried for ever.
- **Sign-out:** the button warns about unsent changes, then wipes the device's copy. An expired
  login keeps it; signing in as someone else wipes it first.
- **Devices:** registered at every sign-in, codes D1, D2… (for provisional receipts later),
  `app.device_id` in the audit log. Remote sign-out on "Signed-in devices": anyone for devices
  they last used, owner, head and system_admin for any (`devices.manage`). Clearing the browser
  makes a new device.
- **Sync bar** under the top bar: "All saved" / "Saved on this phone. Will send when the internet
  is back." / "Sending…" / "Some changes didn't save. Tap to see."
- **"You're back online" pop-up** (added 01/01/2027): when changes that could not be sent at first
  reach the server, a message says how many were sent, with a small animated cloud. Changes sent
  straight away don't show it. The outbox entry carries `waited`, so it also works after the app
  was closed and reopened. Text in `lib/sync/status.ts`, pop-up in `changes-sent-notice.tsx`.
- **Installable app:** "Beverly Hills Academy", short name "BHA Staff", prompt to update, icons
  from the crest (`pnpm --filter @school-mgmt/web icons`).

Decided while building:

- **`/sync/upload` checks permission per change**, not per request, so a role that may not edit
  parents gets "refused" (undo with a reason) instead of a 403 that would stop the whole upload.
- **A guardian edit writes only fields that really change**, so a resent change adds no audit
  entry and doesn't clear WhatsApp consent again.
- **Audit ignores `sync_txid`** (migration 0006 replaces `audit_row_change()`, keeping 0002's
  actor check).
- **The API answers compressed** (`@fastify/compress`, over 1 kB): the office's first download is
  the whole school.

How it works (things later sprints build on):

- **API:** `modules/sync` (`/sync/pull`, `/sync/ids`, `/sync/rows`, `/sync/upload`) and
  `modules/devices`. What a device may hold is `modules/sync/repo.ts` (one scope per table, built
  from `studentInReach` / `guardianInReach`). A subquery that reads `enrolments` needs an alias
  there, or it matches itself.
- **Every signed-in request needs `x-device-id`** except `POST /devices`
  (`config.deviceOptional`). Unknown → `401 device_not_registered` (the app registers and
  retries); signed out → `401 device_signed_out` (the app wipes itself). API tests send the run's
  test device from `bearer()`.
- **Adding a synced table:** `syncColumns()` + the `set_sync_txid` trigger (db), `SYNC_TABLES` and
  `syncRowSchemas` (shared), a spec in `modules/sync/repo.ts` (api), a Dexie store (bump the
  version in `lib/sync/db.ts`) and a view in `lib/sync/views.ts` (web).
- **Adding an offline change:** a new kind in `syncOperationSchema`, its handler and permission in
  `modules/sync/service.ts`, an outbox kind and `applyEntry` case in `lib/sync/apply.ts`.
- **Web:** `lib/sync/` (Dexie `db.ts`, `engine.ts`, `apply.ts`, `views.ts`, `use-local.ts`,
  `status.ts`, `retry-policy.ts`), `lib/session.ts` (who owns the local copy), `lib/device.ts`.
- **E2E:** `apps/web/e2e/offline.spec.ts`. Locally the web app must use the local API
  (`VITE_API_URL=http://localhost:3000`). Set `E2E_SUBJECT_TEACHER_EMAIL` to also check a subject
  teacher holds no parents.
- **Supabase dev** has migrations 0000–0006 (applied 29/11/2026).
- **First download** for the office took roughly 20–40 s from a laptop (local API, dev database
  in Ireland), so the e2e sign-in waits up to 60 s. Measure it on Render.
- **Local e2e:** your `apps/web/.env` points at the deployed API. Run the e2e with
  `VITE_API_URL=http://localhost:3000` until the Sprint 4 API is deployed.

## Sprint 3: Staff app and student records

Decisions from the planning discussion:

- **Online only.** TanStack Query, with data access in `features/*/hooks` so Sprint 4 can swap in
  offline reads (it became Dexie, not PowerSync). **PIN unlock and PWA install moved to Sprint 4**
  (the PIN later moved to "maybe later").
- **Sign-in:** email + password. Forgotten password = "Ask the office".
- **Home:** only working task buttons; one combined home for several roles; a plain empty home for
  `system_admin`. **Dashboard shows real counts only** (students, classes, my class size). Charts
  wait for Sprint 9.
- **Search:** one box with two groups, Students and Parents. Subject teachers see students only.
- **Medical notes:** owner, head and admin edit. A wrong note is archived and replaced.
- **Photos:** optional, for students, guardians and staff; no consent step. Students and guardians:
  owner, head, admin, and the class teacher for their form class. Staff: their own on "My profile";
  owner, head and admin through a simple staff list.
- **Families are separate from guardianship.** `families` + `students.family_id`; one family per
  child; "brothers and sisters" means same family, not shared guardian. A caregiver looking after
  another family's child is just a guardian link. Automatic, editable name ("Mensah family").
  Families page: owner, head, admin manage; bursar views.
- **Linking:** owner, head, admin. At least one guardian and exactly one main contact. Merging
  duplicate guardians waits (Sprint 5 import).
- **WhatsApp:** changing the main phone offers "Also use this for WhatsApp" (ticked). Changing the
  WhatsApp number clears consent; only people who can link may record it again.
- **Look:** soft green panels in light, charcoal with a gold accent in dark. School is Beverly
  Hills Academy; logos and inspiration are in `docs/design/`. Figtree, no animation library.

How it works (things later sprints build on):

- **Web data access** is in `features/*/hooks.ts` (TanStack Query over `lib/api.ts`). Sprint 4 swapped
  reads to the device's Dexie copy there. Every save refreshes all loaded screens (`lib/use-save.ts`).
- **Search text stays in memory** (`lib/search-text.tsx`), never in the address bar.
- **Links:** `modules/links`. The student row is locked while its guardians change, so "one main
  contact, at least one guardian" holds. Removing is archiving; "Undo" restores.
- **Families:** a family with no children is kept but not listed.
- **Photos:** private Supabase bucket `photos` (`pnpm storage:setup`, once per environment), paths
  `school/table/row/uuid.jpg`, signed links that last 10 minutes. Old files are kept.
- **Creates take ids from the device** (links, new guardians, medical notes, families), so a
  repeated save adds nothing.
- `apps/web/src/routeTree.gen.ts` is written by the router plugin (on `dev` and `build`). Commit it.
- **End-to-end tests** (`pnpm test:e2e`) run locally against the dev Supabase project, not in CI.
- Web crest images in `apps/web/public/brand/` are small copies of `docs/design/`.

Sprint 3 wrap-up (28/11/2026):

- The developer confirmed the teacher flow works on the deployed app from a real phone.
- Speed is acceptable for now. Each local browser-test flow took about 20 seconds; the cause was
  not measured. Look at it alongside the web bundle size in Sprint 4.

## Sprint 0: Toolkit and first deploy

- API on Render (Docker, Frankfurt), web as a Cloudflare Worker serving static files. Steps in
  `docs/runbooks/deploy.md`.
- Routes that need no sign-in are marked with `config: { public: true }` (e.g. `/health`).
- CI (`.github/workflows/ci.yml`) runs format check, typecheck, lint, test and build on every PR,
  with a throwaway Postgres 17 for the database tests.

## Sprint 1: Data model

- Decisions and exceptions to the standard columns: `docs/decisions/0001-data-model.md`.
- **Audit actor:** triggers read `app.user_id` / `app.device_id`, set per transaction with
  `set_config(..., true)`. `audit_log` is append-only.
- **System user:** one per school (`users.is_system`). The actor for seeds and background jobs.
- **Data API lockout:** RLS on with no policies, `anon`/`authenticated` have no grants. Every new
  table's migration must do the same.
- **Tests:** database tests use the local Docker Postgres (`pnpm db:test:up`, `TEST_DATABASE_URL`,
  must be localhost). Helpers in `packages/db/src/test/database.ts`: `connectTestDb`,
  `inRollback`, `seedLookup`.
- **Seed fixtures** (`packages/db/src/seed/fixtures.ts`) are hand-written people with known names
  for exact-row tests, e.g. Kofi Darkwa = form teacher of Basic 4A; Kwesi Anan = teaches Maths and
  Science in Basic 5–6, form teacher of none.
- Form teacher is `classes.form_teacher_staff_id`; who teaches what is `staff_assignments`.

## Sprint 2: Secure API

Decisions from the planning discussion:

- **Logins: email + password now; phone + password in Sprint 8.** Supabase only enables phone
  sign-in once an SMS provider is configured, and its built-in ones (Twilio, MessageBird, Vonage,
  Textlocal) aren't our Ghana providers. In Sprint 8, point Supabase's "Send SMS" hook at our own
  SMS adapter, then turn on Auth → Providers → Phone in the dashboard (the Supabase MCP can't
  change auth settings). Every dev login already has a confirmed phone number, so nothing else
  changes. Accounts are created by an admin, already confirmed. In dev,
  `pnpm auth:dev-logins` creates them; it refuses production.
- **Token check:** verified locally against Supabase's JWKS with `jose`. Tests sign their own
  tokens with a local key; CI never calls Supabase.
- **Out of scope = 403, not 404.** Shows the record exists, but the user can't see it. Money
  routes are 403 for teachers.
- **Current academic year** = the latest year whose `starts_on` ≤ today in `Africa/Accra`. During
  the holiday gap, last year's classes stay visible.
- **Teacher scope comes from the data**; roles stay in `user_roles`:
  - `class_teacher`: read + edit in classes where they're form teacher (current year).
  - `subject_teacher`: read only, in classes from their `staff_assignments` (current year).
  - A role with no matching classes sees nothing.
- **Class teachers edit contact details only** (guardian phone, WhatsApp, email, address,
  occupation…). Not admission number, date of birth, status, class or names.
- **Who can do what:**

  | Role            | Students            | Guardians                                             | Medical notes | Money |
  | --------------- | ------------------- | ----------------------------------------------------- | ------------- | ----- |
  | owner, head     | read + edit all     | read + edit all                                       | read          | yes   |
  | admin           | read + edit all     | read + edit all                                       | read          | no    |
  | bursar          | read all            | read all                                              | no            | yes   |
  | class_teacher   | read form class     | read + edit contact details of form class's guardians | form class    | no    |
  | subject_teacher | read taught classes | no                                                    | no            | no    |
  | housemaster     | read boarders       | read boarders' guardians                              | boarders      | no    |
  | system_admin    | no                  | no                                                    | no            | no    |

- **Money actions** are in the permissions map already, even though no money routes exist yet.
- **Search:** case-insensitive name and admission number, plus guardian phone in any common Ghana
  format. No `pg_trgm`. Search is `POST /students/search` and `POST /guardians/search` with the
  text in the body: names and phones must never be in a URL, because URLs are logged (§9).
  `GET /students` and `GET /guardians` take only ids and fixed values (status, class, page).
- **Lists** show active students by default, with a filter for the rest.
- **Edits:** last write wins; the old value is in `audit_log`.
- **No actor, no write:** the database refuses audited changes when `app.user_id` isn't set.
  Seeds and jobs use the System user.

Decided while building:

- **Class teachers edit no student fields**, only guardians' contact details. They may edit a
  guardian linked to their class even if that guardian also has a child in another class.
- **A guardian's children list** only shows the children the caller may see.
- **Archived student → 409** (`archived`) on edit. Archived guardians are treated as not found.
- **A valid Supabase login with no linked `users` row → 403** ("not linked to a staff account"),
  not 401, because signing in again won't help. The System user can never sign in.

How it works (things later sprints build on):

- **Permissions:** `packages/shared/src/permissions.ts`. `PERMISSIONS` = role → actions;
  `REACH` = role → which students its actions reach (`school`, `form_classes`, `taught_classes`,
  `boarders`). A user with several roles gets the union, per action.
- **Every route declares `config: { permission }`** (or `public: true`). The app throws at
  startup if a route has neither. `permission` can be a list: any one is enough, and the service
  decides what each allows (see `PATCH /guardians/:id`).
- **Request flow:** `plugins/auth.ts` checks the token (401), loads the user, roles, current
  year and teacher classes, then checks the route's permission (403). Services then check reach
  with `studentReach(user, action)` from `apps/api/src/access.ts`: unknown id → 404, out of
  reach → 403.
- **Writes** go through `withActor(db, { userId }, tx => …)` from `@school-mgmt/db`.
- **`now` is injectable** in `buildApp(env, { db, jwks, now })`; tests fix it to 15/10/2026.
- **Tests:** API tests have their own database, `school_mgmt_test_api`, on the
  `TEST_DATABASE_URL` server, so they can run in parallel with the db tests. Test helpers for
  other packages come from `@school-mgmt/db/testing`. `inRollback` acts as the System user unless
  told `{ actor: null }`. API test tokens are signed with a local key; `sub` = `users.id`.
- **Dev logins:** `pnpm auth:dev-logins` (needs `SUPABASE_SECRET_KEY` and `DEV_LOGIN_PASSWORD`
  in `apps/api/.env`). Re-run after every `pnpm db:reset`: it relinks by email.
- **Deploy:** the API now needs `DATABASE_URL` and `SUPABASE_URL` on Render. The Docker image
  bundles our workspace packages into `dist`, so any npm package they import (drizzle-orm,
  postgres, libphonenumber-js, zod) must also be a direct dependency of `apps/api`.

Sprint 2 wrap-up:

- Verified end to end against Supabase dev: Kofi Darkwa signed in with email + password, read
  his class (Basic 4A, 35 students), could not find his own daughter in KG 2A, got 403 on an
  office-only edit; the head saw all 917; no token gave 401. Server logs held ids only.
- Migration `0002_require_audit_actor` is applied to Supabase dev.
- No money routes exist yet: "403 on money" is guaranteed by the permissions map (tested for
  every role × action) and will be covered route by route when Sprints 6–7 add them.
