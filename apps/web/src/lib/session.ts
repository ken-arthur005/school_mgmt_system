import { signOut } from '@/lib/auth/supabase';
import { newDeviceId } from '@/lib/device';
import { localDb, readMeta, wipeLocalDb, writeMeta } from '@/lib/sync/db';
import { startSync, stopSync } from '@/lib/sync/engine';

/*
 * What happens to the copy on this device as people sign in and out (docs/notes.md, Sprint 4):
 * - the sign-out button wipes it (after warning about unsent changes);
 * - a login that simply ended keeps it, so the same person can sign in and carry on;
 * - signing in as someone else wipes it first;
 * - a device signed out remotely (a lost phone) is wiped and becomes a new device.
 */

/** Once we know who signed in: claim the local copy for them, then start syncing. */
export async function beginSession(userId: string): Promise<void> {
  const owner = await readMeta(localDb, 'userId');
  if (owner !== undefined && owner !== userId) {
    stopSync();
    await wipeLocalDb(localDb);
  }
  await writeMeta(localDb, 'userId', userId);
  startSync();
}

/** Changes saved on this device that the server hasn't accepted yet. */
export function unsentChanges(): Promise<number> {
  return localDb.outbox.count();
}

/** The sign-out button (after any warning): nothing of this person's stays on the device. */
export async function signOutAndWipe(): Promise<void> {
  stopSync();
  await wipeLocalDb(localDb);
  await signOut();
}

/** This device was signed out remotely: wipe it, and sign in again as a new device. */
export async function forgetThisDevice(): Promise<void> {
  stopSync();
  await wipeLocalDb(localDb);
  newDeviceId();
  await signOut();
}
