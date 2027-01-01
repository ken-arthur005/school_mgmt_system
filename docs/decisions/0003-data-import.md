# 0003: Importing students from a spreadsheet (Sprint 5)

Status: accepted, 01/01/2027.

## Context

The school's records are on paper and in scattered Excel files. About 917 students and their
parents must come in safely before launch. We haven't seen the real file, so we can't count on its
headings, and it will have mistakes: missing phones, odd class names, the same child twice, one
parent written once per child.

## Decision

**A wizard in the app that the office runs, with every check on the server.** The sheet is read,
checked and corrected as often as needed; then everyone is added in one transaction, or nobody is.

- **The office confirms the columns.** We guess from the headings and show how the first rows were
  read. Name order (surname first or last) is a choice per column.
- **Mistakes are fixed in Excel, not in the app.** The fix list gives Excel's row numbers and
  prints. Every row must be right, or left out on purpose, before anything is added. A corrected
  upload keeps the earlier choices.
- **Uploading again is safe.** Students already on file are recognised and never changed.
  Differences are listed for a person to decide.
- **The server doesn't guess about people.** Possible repeat students must be answered. Parents are
  joined on their own only when phone **and** name match; other parents who share a phone are shown
  unticked. Families are proposed for children who share a parent and a surname.
- **Checks aren't stored, they are worked out.** `checkImport()` is a pure function of the rows, the
  office's answers and who is on file. It runs again inside the import's transaction. If its
  fingerprint differs from what the person saw, nothing is saved and they look again.
- **The file isn't kept** (Act 843). Rows are held only while the import is open, then cleared. The
  import tables aren't audited, so those rows don't live on in `audit_log`. What gets created is.
- **WhatsApp consent** is yes only if the office ticks that the parents agreed, or the file says so.

## What we chose against

- **A script run by the developer.** Quicker to build, but the people who know the students
  couldn't fix or check anything, and real data would sit on a developer's laptop.
- **Editing rows in the app.** A second spreadsheet to build, and the school's own file would stay
  wrong.
- **Adding the good rows and skipping the bad.** Leaves a half-imported school, and nobody is sure
  who is missing.
- **Updating existing students from the file.** An old file would undo newer corrections.
- **An `.xlsx` library from npm.** The npm copy of SheetJS is old and has known security problems,
  so the API uses 0.20.3 from SheetJS's own site. Only the import route reads files.

## Limits

- 5 MB, 5,000 rows, one sheet at a time, one unfinished import per school.
- At most two parents per student. Religion, address, occupation and medical notes aren't read.
- Two parents with one name and two phone numbers aren't noticed. Joining parents who are already
  on file isn't built.
- A finished import can't be undone as a whole. See `docs/runbooks/import.md`.

## Measured

A messy made-up file of 917 students (`pnpm import:sample`): about 1 second to read and about 1.5
seconds to add, on a laptop with a local database. A second upload adds nobody. Supabase will be
slower; time the rehearsal.
