import { randomInt } from 'node:crypto';
import { schema, withActor } from '@school-mgmt/db';
import type { PasswordChange } from '@school-mgmt/shared';
import { eq } from 'drizzle-orm';
import { actorOf, type AuthUser } from '../../access';
import { badRequest, forbidden } from '../../plugins/errors';
import type { Services } from '../../services';

const { users } = schema;

/** No letters or numbers that look alike (0 and o, 1, i and l), as these get written on paper. */
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

/** Three groups of four, e.g. `h7km-3wpq-x9rt`: easy to read out, far too many to guess. */
export function temporaryPassword(): string {
  const group = () =>
    Array.from({ length: 4 }, () => ALPHABET.charAt(randomInt(ALPHABET.length))).join('');
  return [group(), group(), group()].join('-');
}

/** Replaces the caller's password with one they chose, and lets them into the app. */
export async function changePassword(
  services: Services,
  user: AuthUser,
  change: PasswordChange,
): Promise<void> {
  const [row] = await services.db
    .select({ authUserId: users.authUserId })
    .from(users)
    .where(eq(users.id, user.userId));
  const authUserId = row?.authUserId ?? null;
  if (authUserId === null) throw forbidden();
  if (!(await services.staffAuth.passwordMatches(authUserId, change.currentPassword))) {
    throw badRequest('The temporary password is not correct. Please check it and try again.');
  }
  await services.staffAuth.setPassword(authUserId, change.newPassword);
  await withActor(services.db, actorOf(user), (tx) =>
    tx.update(users).set({ mustChangePassword: false }).where(eq(users.id, user.userId)),
  );
}
