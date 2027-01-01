import { type Db, schema, type Tx } from '@school-mgmt/db';
import type { StaffRole } from '@school-mgmt/shared';
import { and, asc, eq, isNull } from 'drizzle-orm';

const { staff, userRoles, users } = schema;

export async function listStaff(db: Db, params: { schoolId: string }) {
  return db
    .select({
      id: staff.id,
      surname: staff.surname,
      firstName: staff.firstName,
      jobTitle: staff.jobTitle,
      photoPath: staff.photoPath,
    })
    .from(staff)
    .where(and(eq(staff.schoolId, params.schoolId), isNull(staff.archivedAt)))
    .orderBy(asc(staff.surname), asc(staff.firstName), asc(staff.id));
}

/** A current member of this school's staff, or null. */
export async function findStaff(db: Db | Tx, params: { schoolId: string; id: string }) {
  const [row] = await db
    .select()
    .from(staff)
    .where(
      and(eq(staff.schoolId, params.schoolId), eq(staff.id, params.id), isNull(staff.archivedAt)),
    );
  return row ?? null;
}

/** A login and its roles, whether it is switched on or off. */
export async function findLogin(db: Db | Tx, params: { schoolId: string; userId: string }) {
  const [user] = await db
    .select({
      userId: users.id,
      authUserId: users.authUserId,
      mustChangePassword: users.mustChangePassword,
      switchedOffAt: users.archivedAt,
    })
    .from(users)
    .where(and(eq(users.schoolId, params.schoolId), eq(users.id, params.userId)));
  if (user === undefined) return null;
  const held = await db
    .select({ id: userRoles.id, role: userRoles.role })
    .from(userRoles)
    .where(and(eq(userRoles.userId, params.userId), isNull(userRoles.archivedAt)))
    .orderBy(asc(userRoles.role));
  const roles: StaffRole[] = held.map((row) => row.role);
  return { ...user, held, roles };
}
export type Login = NonNullable<Awaited<ReturnType<typeof findLogin>>>;
