import { schema, type Tx } from '@school-mgmt/db';
import type { StaffRole } from '@school-mgmt/shared';
import { and, eq, gte, inArray, isNull } from 'drizzle-orm';
import type { AuthUser } from '../../access';
import * as repo from './repo';
import { currentYearStart } from './years';

const { academicYears, classes, staffAssignments, userRoles } = schema;

const TEACHER_ROLES = ['class_teacher', 'subject_teacher'] as const satisfies readonly StaffRole[];

/** The teacher roles someone's classes give them (docs/decisions/0001-data-model.md). */
export function teacherRolesFor(
  formClassIds: ReadonlySet<string>,
  taughtClassIds: readonly string[],
): (typeof TEACHER_ROLES)[number][] {
  return TEACHER_ROLES.filter((role) =>
    role === 'class_teacher'
      ? formClassIds.size > 0
      : taughtClassIds.some((id) => !formClassIds.has(id)),
  );
}

/**
 * Gives these people the teacher roles their classes call for, and takes away the ones they don't:
 * a form teacher is a class teacher; teaching outside your own form class makes you a subject
 * teacher. This year and later years count, so next year's teachers are ready on the first day.
 * Nobody edits these two roles by hand. Staff with no login get them when they are given one.
 */
export async function syncTeacherRoles(
  tx: Tx,
  user: AuthUser,
  staffIds: readonly (string | null)[],
  today: string,
): Promise<void> {
  const ids = [...new Set(staffIds.filter((id) => id !== null))];
  const people = await repo.listStaffNames(tx, user, ids);
  if (people.length === 0) return;
  const from = await currentYearStart(tx, user.schoolId, today);
  const liveClass = and(isNull(classes.archivedAt), gte(academicYears.startsOn, from));

  for (const { staffId, userId } of people) {
    if (userId === null) continue;
    const formClasses = await tx
      .select({ id: classes.id })
      .from(classes)
      .innerJoin(academicYears, eq(academicYears.id, classes.academicYearId))
      .where(and(eq(classes.formTeacherStaffId, staffId), liveClass));
    const taught = await tx
      .selectDistinct({ id: classes.id })
      .from(staffAssignments)
      .innerJoin(classes, eq(classes.id, staffAssignments.classId))
      .innerJoin(academicYears, eq(academicYears.id, classes.academicYearId))
      .where(
        and(eq(staffAssignments.staffId, staffId), isNull(staffAssignments.archivedAt), liveClass),
      );
    const wanted = teacherRolesFor(
      new Set(formClasses.map((row) => row.id)),
      taught.map((row) => row.id),
    );
    const held = await tx
      .select({ id: userRoles.id, role: userRoles.role })
      .from(userRoles)
      .where(
        and(
          eq(userRoles.userId, userId),
          inArray(userRoles.role, TEACHER_ROLES),
          isNull(userRoles.archivedAt),
        ),
      );

    const extra = held.filter((row) => !wanted.some((role) => role === row.role));
    if (extra.length > 0) {
      await tx
        .update(userRoles)
        .set({ archivedAt: new Date() })
        .where(
          inArray(
            userRoles.id,
            extra.map((row) => row.id),
          ),
        );
    }
    const missing = wanted.filter((role) => !held.some((row) => row.role === role));
    if (missing.length > 0) {
      await tx.insert(userRoles).values(
        missing.map((role) => ({
          userId,
          role,
          schoolId: user.schoolId,
          createdBy: user.userId,
        })),
      );
    }
  }
}
