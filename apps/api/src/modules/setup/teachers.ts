import { schema } from '@school-mgmt/db';
import type { ClassTeachers, SetupClassDetail, Teacher } from '@school-mgmt/shared';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { AuthUser } from '../../access';
import { notFound } from '../../plugins/errors';
import type { Services } from '../../services';
import { setupChange } from './change';
import { classToChange, findYear } from './classes';
import * as repo from './repo';
import { syncTeacherRoles } from './teacher-roles';

const { classes, staffAssignments } = schema;

const NO_STAFF = 'We could not find this member of staff.';

const toTeacher = (row: Teacher): Teacher => ({
  staffId: row.staffId,
  firstName: row.firstName,
  surname: row.surname,
});

export async function getClass(
  services: Services,
  user: AuthUser,
  id: string,
  today: string,
): Promise<SetupClassDetail> {
  const { db } = services;
  const [row] = await repo.listClasses(
    db,
    user,
    and(eq(classes.id, id), isNull(classes.archivedAt)),
  );
  if (row === undefined) throw notFound('We could not find this class.');
  const [year, taken, assignments, [formTeacher]] = await Promise.all([
    findYear(db, user, row.academicYearId, today),
    repo.listClassSubjects(db, [id]),
    repo.listAssignments(db, [id]),
    repo.listStaffNames(db, user, row.formTeacherStaffId === null ? [] : [row.formTeacherStaffId]),
  ]);
  return {
    id,
    name: row.name,
    year,
    formTeacher: formTeacher === undefined ? null : toTeacher(formTeacher),
    subjects: taken.map(({ subjectId, name }) => ({
      subjectId,
      name,
      teachers: assignments.filter((item) => item.subjectId === subjectId).map(toTeacher),
    })),
  };
}

export async function setFormTeacher(
  services: Services,
  user: AuthUser,
  id: string,
  staffId: string | null,
  today: string,
) {
  await setupChange(services, user, async (tx) => {
    const row = await classToChange(tx, user, id, today);
    if (row.formTeacherStaffId === staffId) return;
    if (staffId !== null && (await repo.listStaffNames(tx, user, [staffId])).length === 0) {
      throw notFound(NO_STAFF);
    }
    await tx.update(classes).set({ formTeacherStaffId: staffId }).where(eq(classes.id, id));
    await syncTeacherRoles(tx, user, [row.formTeacherStaffId, staffId], today);
  });
}

/** Sets who teaches the listed subjects in a class; other subjects are left alone. */
export async function setTeachers(
  services: Services,
  user: AuthUser,
  id: string,
  input: ClassTeachers,
  today: string,
) {
  await setupChange(services, user, async (tx) => {
    await classToChange(tx, user, id, today);
    const taken = new Set((await repo.listClassSubjects(tx, [id])).map((row) => row.subjectId));
    if (!input.subjects.every((subject) => taken.has(subject.subjectId))) {
      throw notFound('This class doesn’t take one of these subjects.');
    }
    const wantedStaff = [...new Set(input.subjects.flatMap((subject) => subject.staffIds))];
    if ((await repo.listStaffNames(tx, user, wantedStaff)).length !== wantedStaff.length) {
      throw notFound(NO_STAFF);
    }

    const before = await repo.listAssignments(tx, [id]);
    const removed = before.filter((row) =>
      input.subjects.some(
        (subject) => subject.subjectId === row.subjectId && !subject.staffIds.includes(row.staffId),
      ),
    );
    const added = input.subjects.flatMap(({ subjectId, staffIds }) =>
      [...new Set(staffIds)]
        .filter(
          (staffId) =>
            !before.some((row) => row.subjectId === subjectId && row.staffId === staffId),
        )
        .map((staffId) => ({
          classId: id,
          subjectId,
          staffId,
          schoolId: user.schoolId,
          createdBy: user.userId,
        })),
    );
    if (removed.length > 0) {
      await tx
        .update(staffAssignments)
        .set({ archivedAt: new Date() })
        .where(
          inArray(
            staffAssignments.id,
            removed.map((row) => row.id),
          ),
        );
    }
    if (added.length > 0) await tx.insert(staffAssignments).values(added);
    await syncTeacherRoles(
      tx,
      user,
      [...removed, ...added].map((row) => row.staffId),
      today,
    );
  });
}
