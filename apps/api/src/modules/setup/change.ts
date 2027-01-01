import { schema, type Tx, withActor } from '@school-mgmt/db';
import { eq } from 'drizzle-orm';
import { actorOf, type AuthUser } from '../../access';
import { ApiError } from '../../plugins/errors';
import type { Services } from '../../services';

const UNIQUE_VIOLATION = '23505';

/** The Postgres error code, whether or not Drizzle wrapped the error. */
function databaseCode(error: unknown): unknown {
  for (let current = error; current instanceof Error; current = current.cause) {
    if ('code' in current) return current.code;
  }
  return undefined;
}

export const conflict = (code: string, message: string) => new ApiError(409, code, message);
export const alreadyExists = (message: string) => conflict('already_exists', message);
export const inUse = (message: string) => conflict('in_use', message);

/**
 * Runs one change to the school's setup, staff accounts or who is in which class. Changes take
 * turns (the school's row is held until the end), so what was checked ("these dates don't overlap",
 * "this class is empty", "this admission number is free") still holds when the change is saved.
 */
export async function setupChange<T>(
  services: Services,
  user: AuthUser,
  work: (tx: Tx) => Promise<T>,
): Promise<T> {
  try {
    return await withActor(services.db, actorOf(user), async (tx) => {
      await tx
        .select({ id: schema.schools.id })
        .from(schema.schools)
        .where(eq(schema.schools.id, user.schoolId))
        // Not `for update`: that would hold up every other save that refers to the school.
        .for('no key update');
      return work(tx);
    });
  } catch (error) {
    if (databaseCode(error) === UNIQUE_VIOLATION) {
      throw alreadyExists('Something with this name already exists. Please choose another.');
    }
    throw error;
  }
}

/** Names and codes that differ only in capitals or spaces at the ends count as the same. */
export const sameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
