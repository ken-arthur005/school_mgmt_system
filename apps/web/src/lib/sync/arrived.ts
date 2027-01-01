import { liveQuery } from 'dexie';
import { type LocalDb, localDb } from './db';

/** Long enough for a slow connection; after that the screen opens and fills in when it can. */
const PATIENCE_MS = 15_000;

/**
 * Waits for a student saved on the server to reach this device's copy, which the screens read.
 * Opening their page sooner would say "not on this device".
 */
export function studentArrived(
  id: string,
  db: LocalDb = localDb,
  patienceMs: number = PATIENCE_MS,
): Promise<void> {
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      subscription.unsubscribe();
      resolve();
    };
    const timer = setTimeout(finish, patienceMs);
    const subscription = liveQuery(() => db.students.get(id)).subscribe({
      next: (student) => {
        // Never at once, so `subscription` is set by the time it is used.
        if (student !== undefined) queueMicrotask(finish);
      },
      error: () => {
        queueMicrotask(finish);
      },
    });
  });
}
