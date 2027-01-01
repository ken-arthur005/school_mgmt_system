# Importing students

For the office: **School setup → Import students** (needs internet). The owner, head, front office
and system admin can do it.

## Before you start

- This year, its classes, and the class teachers are set up (School setup).
- Every phone and computer in use has the latest version of the app.
- The list is one Excel or CSV sheet: one student per row, headings at the top. Each student needs a
  name, M or F, a class, and a parent's first name, surname and phone number. Dates of birth and
  admission can be filled in later.
- You know whether the parents have agreed to WhatsApp messages.

## The steps

1. **Choose the file.** If it has several sheets, pick one; do the others afterwards.
2. **Columns.** Check every guess, and the "How we read the first rows" box. Names the wrong way
   round? Choose the other "Full name" for that column.
3. **Fix mistakes.** Match any class names we don't know. Then print the list, fix those rows in
   Excel, save, and upload the corrected file. Leave a row out only if that child shouldn't be added.
4. **Check people.** Answer every "Same student?". Look at parents who share a phone.
5. **Import.** Check the totals against the school's own count, tick the WhatsApp box only if it is
   true, and press **Add**.

You can close the app and carry on later. Nobody is added before the last button.

## Afterwards

- Compare each class's number with the paper register.
- Ask the class teachers to check their lists, and follow them under **Class list checks**.

## Rehearsing (developer, never on production)

`pnpm db:reset` **wipes the database in `packages/db/.env`**. Check which one that is first.

1. `pnpm db:reset --no-students`: the school, classes and staff, with nobody enrolled.
2. `pnpm auth:dev-logins`: links the dev logins again.
3. `pnpm import:sample`: writes `import-sample.xlsx` (with mistakes) and `import-sample-fixed.xlsx`
   to the project folder.
4. Import the first, look at the fix list, upload the second as the corrected file, and import.
5. Upload `import-sample-fixed.xlsx` again: it must add nobody.
6. Confirm a class list from a real phone in airplane mode, then reconnect.
7. `pnpm db:reset` and `pnpm auth:dev-logins` bring the usual seed back. The end-to-end tests need it.

## The real import (Sprint 11)

Not possible yet: Sprint 10 makes the production environment and the way to start an empty school.

1. Take a backup, and know how to restore it (Sprint 10's runbook).
2. Production holds no made-up people.
3. Follow the steps above with the school's file, with someone from the office.
4. Delete copies of the file from downloads, email and USB sticks. The app doesn't keep one.

## If something goes wrong

| What you see                                                           | What to do                                                                                               |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| "There is already an unfinished import" or someone else's import opens | One at a time: finish it, or throw it away.                                                              |
| Records changed since you looked                                       | Someone edited a student meanwhile. Look through the steps again, then import.                           |
| The internet dropped while adding                                      | Open the screen again. Either everyone was added or nobody was. Uploading again never adds anyone twice. |
| A few wrong students were added                                        | Open each one and correct it, or use **Mark as left**.                                                   |
| The whole import was wrong                                             | There is no undo button. Restore the backup, before other work is done.                                  |
