import { type Db, schema, type Tx } from '@school-mgmt/db';
import {
  can,
  GIVEN_ROLES,
  type GivenRole,
  holdsTopRole,
  loginBlock,
  type StaffCreate,
  type StaffDetail,
  type StaffEdit,
  type StaffListResponse,
  type StaffLogin,
  type StaffRoles,
  type TemporaryPassword,
  uuidv7,
} from '@school-mgmt/shared';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { AuthUser } from '../../access';
import { badRequest, forbidden, notFound } from '../../plugins/errors';
import { photoLinks, type Services } from '../../services';
import { signOutDevicesOf } from '../devices/repo';
import { conflict, setupChange } from '../setup/change';
import { syncTeacherRoles } from '../setup/teacher-roles';
import { temporaryPassword } from './passwords';
import * as repo from './repo';

const { classes, staff, userRoles, users } = schema;

const NO_STAFF = 'We could not find this member of staff.';

const fullName = (person: { firstName: string; surname: string }) =>
  `${person.firstName} ${person.surname}`;

export async function listStaff(services: Services, user: AuthUser): Promise<StaffListResponse> {
  const rows = await repo.listStaff(services.db, { schoolId: user.schoolId });
  const link = await photoLinks(
    services,
    rows.map((row) => row.photoPath),
  );
  return { items: rows.map(({ photoPath, ...row }) => ({ ...row, photoUrl: link(photoPath) })) };
}

async function describeLogin(
  db: Db,
  user: AuthUser,
  userId: string | null,
): Promise<StaffLogin | null> {
  if (!can(user.roles, 'accounts.manage')) return null;
  const login =
    userId === null ? null : await repo.findLogin(db, { schoolId: user.schoolId, userId });
  if (login === null) {
    return { status: 'none', roles: [], mustChangePassword: false, block: null };
  }
  return {
    status: login.switchedOffAt === null ? 'on' : 'off',
    roles: login.roles,
    mustChangePassword: login.mustChangePassword,
    block: loginBlock(user, login),
  };
}

export async function getStaff(
  services: Services,
  user: AuthUser,
  id: string,
): Promise<StaffDetail> {
  const member = await repo.findStaff(services.db, { schoolId: user.schoolId, id });
  if (member === null) throw notFound(NO_STAFF);
  const [link, login] = await Promise.all([
    photoLinks(services, [member.photoPath]),
    describeLogin(services.db, user, member.userId),
  ]);
  return {
    id: member.id,
    surname: member.surname,
    firstName: member.firstName,
    otherNames: member.otherNames,
    jobTitle: member.jobTitle,
    employmentType: member.employmentType,
    phone: member.phone,
    email: member.email,
    photoUrl: link(member.photoPath),
    login,
  };
}

export async function createStaff(
  services: Services,
  user: AuthUser,
  input: StaffCreate,
): Promise<StaffDetail> {
  await setupChange(services, user, async (tx) => {
    // Sent twice over a bad connection: the person is already there.
    if ((await repo.findStaff(tx, { schoolId: user.schoolId, id: input.id })) !== null) return;
    await tx.insert(staff).values({ ...input, schoolId: user.schoolId, createdBy: user.userId });
  });
  return getStaff(services, user, input.id);
}

async function memberToChange(db: Db | Tx, user: AuthUser, id: string) {
  const member = await repo.findStaff(db, { schoolId: user.schoolId, id });
  if (member === null) throw notFound(NO_STAFF);
  const login =
    member.userId === null
      ? null
      : await repo.findLogin(db, { schoolId: user.schoolId, userId: member.userId });
  return { member, login };
}

/** Refuses changes to your own login, or to a top login when you don't hold a top role. */
function checkMayChange(user: AuthUser, login: repo.Login): void {
  switch (loginBlock(user, login)) {
    case 'self':
      throw forbidden('You can’t change your own login. Please ask someone else who can.');
    case 'top_role':
      throw forbidden('Only the proprietress or the system administrator can change this login.');
    case null:
  }
}

async function loginToChange(db: Db | Tx, user: AuthUser, id: string) {
  const { member, login } = await memberToChange(db, user, id);
  if (login === null || login.authUserId === null) {
    throw conflict('no_login', `${fullName(member)} has no login yet.`);
  }
  checkMayChange(user, login);
  return { member, login, authUserId: login.authUserId };
}

export async function editStaff(
  services: Services,
  user: AuthUser,
  id: string,
  edit: StaffEdit,
): Promise<StaffDetail> {
  await setupChange(services, user, async (tx) => {
    const { member, login } = await memberToChange(tx, user, id);
    const newLoginEmail = login !== null && edit.email !== member.email;
    if (newLoginEmail) {
      // Whoever controls the sign-in email controls the login.
      checkMayChange(user, login);
      if (edit.email === null) {
        throw badRequest('They sign in with this email, so it can’t be left empty.');
      }
    }
    await tx.update(staff).set(edit).where(eq(staff.id, id));
    if (login !== null) {
      await tx
        .update(users)
        .set({ displayName: fullName(edit) })
        .where(eq(users.id, login.userId));
    }
    if (fullName(edit) !== fullName(member)) {
      // Devices get the class teacher's name with the class, so send those classes again.
      await tx
        .update(classes)
        .set({ updatedAt: sql`now()` })
        .where(eq(classes.formTeacherStaffId, id));
    }
    // Last, so that if Supabase refuses, nothing above is kept either.
    if (newLoginEmail && login.authUserId !== null && edit.email !== null) {
      await services.staffAuth.setEmail(login.authUserId, edit.email);
    }
  });
  return getStaff(services, user, id);
}

/** Gives and takes the roles that are given by hand, leaving the teacher roles alone. */
async function setGivenRoles(
  tx: Tx,
  user: AuthUser,
  userId: string,
  held: readonly { id: string; role: string }[],
  wanted: readonly GivenRole[],
): Promise<void> {
  const given = held.filter((row) => GIVEN_ROLES.some((role) => role === row.role));
  const extra = given.filter((row) => !wanted.some((role) => role === row.role));
  const missing = [...new Set(wanted)].filter((role) => !given.some((row) => row.role === role));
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

/** Without a role a login opens nothing, so the person would only be told "no". */
async function checkHasRole(tx: Tx, user: AuthUser, userId: string): Promise<void> {
  const login = await repo.findLogin(tx, { schoolId: user.schoolId, userId });
  if (login === null || login.roles.length === 0) {
    throw conflict(
      'needs_role',
      'Tick at least one role. For a teacher, you can choose their classes first instead.',
    );
  }
}

function checkMayGive(user: AuthUser, roles: readonly GivenRole[]): void {
  if (holdsTopRole(roles) && !holdsTopRole(user.roles)) {
    throw forbidden(
      'Only the proprietress or the system administrator can give the Proprietress or System administrator role.',
    );
  }
}

/** Gives someone a login with a temporary password, which they change when they first sign in. */
export async function giveLogin(
  services: Services,
  user: AuthUser,
  id: string,
  { roles }: StaffRoles,
  today: string,
): Promise<TemporaryPassword> {
  checkMayGive(user, roles);
  const check = async (db: Db | Tx) => {
    const { member } = await memberToChange(db, user, id);
    if (member.userId !== null) {
      throw conflict('has_login', `${fullName(member)} already has a login.`);
    }
    if (member.email === null) {
      throw conflict('no_email', 'Add their email address first. They will sign in with it.');
    }
    return { member, email: member.email };
  };
  const { email } = await check(services.db);
  const password = temporaryPassword();
  // Outside the transaction: a call to Supabase shouldn't hold up everyone else's changes.
  const authUserId = await services.staffAuth.create(email, password);
  try {
    await setupChange(services, user, async (tx) => {
      const now = await check(tx);
      // Their email was changed in the meantime: start again with the new one.
      if (now.email !== email) throw conflict('email_changed', 'Please try again.');
      const userId = uuidv7();
      await tx.insert(users).values({
        id: userId,
        schoolId: user.schoolId,
        authUserId,
        displayName: fullName(now.member),
        mustChangePassword: true,
        createdBy: user.userId,
      });
      await tx.update(staff).set({ userId }).where(eq(staff.id, id));
      await setGivenRoles(tx, user, userId, [], roles);
      await syncTeacherRoles(tx, user, [id], today);
      await checkHasRole(tx, user, userId);
    });
  } catch (error) {
    // Don't leave an account behind that nobody knows about and that blocks the email address.
    await services.staffAuth.remove(authUserId).catch((cause: unknown) => {
      services.log.error({ err: cause, authUserId }, 'could not remove an unused login');
    });
    throw error;
  }
  return { staff: await getStaff(services, user, id), temporaryPassword: password };
}

export async function setRoles(
  services: Services,
  user: AuthUser,
  id: string,
  { roles }: StaffRoles,
): Promise<StaffDetail> {
  checkMayGive(user, roles);
  await setupChange(services, user, async (tx) => {
    const { login } = await loginToChange(tx, user, id);
    await setGivenRoles(tx, user, login.userId, login.held, roles);
    await checkHasRole(tx, user, login.userId);
  });
  return getStaff(services, user, id);
}

/** A new temporary password for someone who forgot theirs. Their old one stops working. */
export async function resetPassword(
  services: Services,
  user: AuthUser,
  id: string,
): Promise<TemporaryPassword> {
  const password = temporaryPassword();
  await setupChange(services, user, async (tx) => {
    const { member, login, authUserId } = await loginToChange(tx, user, id);
    if (login.switchedOffAt !== null) {
      throw conflict('login_off', `${fullName(member)}’s login is off. Switch it on first.`);
    }
    await tx.update(users).set({ mustChangePassword: true }).where(eq(users.id, login.userId));
    await services.staffAuth.setPassword(authUserId, password);
  });
  return { staff: await getStaff(services, user, id), temporaryPassword: password };
}

/** Off: they can't sign in, and the school's data leaves the devices they use. */
export async function switchLogin(
  services: Services,
  user: AuthUser,
  id: string,
  on: boolean,
  now: Date,
): Promise<StaffDetail> {
  await setupChange(services, user, async (tx) => {
    const { login, authUserId } = await loginToChange(tx, user, id);
    if (on) {
      await tx.update(users).set({ archivedAt: null }).where(eq(users.id, login.userId));
    } else {
      await tx
        .update(users)
        .set({ archivedAt: now })
        .where(and(eq(users.id, login.userId), isNull(users.archivedAt)));
      await signOutDevicesOf(tx, { userId: login.userId, by: user.userId, at: now });
    }
    await services.staffAuth.setSwitchedOn(authUserId, on);
  });
  return getStaff(services, user, id);
}
