import { type Db, schema, type Tx } from '@school-mgmt/db';
import { and, desc, eq, isNull, lt, max, ne, or } from 'drizzle-orm';

const { devices, schools, users } = schema;

export async function findDevice(db: Db | Tx, id: string) {
  const [row] = await db.select().from(devices).where(eq(devices.id, id));
  return row ?? null;
}

/** Locks the school row so two devices registering at once can't take the same code. */
export async function lockSchool(tx: Tx, schoolId: string): Promise<void> {
  await tx.select({ id: schools.id }).from(schools).where(eq(schools.id, schoolId)).for('update');
}

export async function nextCode(tx: Tx, schoolId: string): Promise<number> {
  const [row] = await tx
    .select({ highest: max(devices.code) })
    .from(devices)
    .where(eq(devices.schoolId, schoolId));
  return (row?.highest ?? 0) + 1;
}

export async function insertDevice(
  tx: Tx,
  values: {
    id: string;
    schoolId: string;
    createdBy: string;
    code: number;
    label: string;
    lastUserId: string;
    lastSeenAt: Date;
  },
): Promise<void> {
  await tx.insert(devices).values(values);
}

export async function touchDevice(
  db: Db | Tx,
  params: { id: string; userId: string; label?: string; at: Date },
): Promise<void> {
  await db
    .update(devices)
    .set({
      lastUserId: params.userId,
      lastSeenAt: params.at,
      ...(params.label === undefined ? {} : { label: params.label }),
    })
    .where(eq(devices.id, params.id));
}

/**
 * Records that the device was used, at most once per `every` ms (or when the user changes), so a
 * busy device doesn't write on every request.
 */
export async function touchDeviceIfStale(
  db: Db,
  params: { id: string; userId: string; at: Date; everyMs: number },
): Promise<void> {
  await db
    .update(devices)
    .set({ lastUserId: params.userId, lastSeenAt: params.at })
    .where(
      and(
        eq(devices.id, params.id),
        or(
          ne(devices.lastUserId, params.userId),
          lt(devices.lastSeenAt, new Date(params.at.getTime() - params.everyMs)),
        ),
      ),
    );
}

/** Devices still able to sign in, newest use first. Limited to one user's when `userId` is set. */
export async function listDevices(db: Db, params: { schoolId: string; userId: string | null }) {
  return db
    .select({
      id: devices.id,
      code: devices.code,
      label: devices.label,
      lastUserName: users.displayName,
      lastSeenAt: devices.lastSeenAt,
    })
    .from(devices)
    .innerJoin(users, eq(users.id, devices.lastUserId))
    .where(
      and(
        eq(devices.schoolId, params.schoolId),
        isNull(devices.signedOutAt),
        isNull(devices.archivedAt),
        params.userId === null ? undefined : eq(devices.lastUserId, params.userId),
      ),
    )
    .orderBy(desc(devices.lastSeenAt), devices.code);
}

export async function signOutDevice(
  db: Db,
  params: { id: string; by: string; at: Date },
): Promise<void> {
  await db
    .update(devices)
    .set({ signedOutAt: params.at, signedOutBy: params.by })
    .where(and(eq(devices.id, params.id), isNull(devices.signedOutAt)));
}

/** Signs out every device this person used last (their login was switched off). */
export async function signOutDevicesOf(
  tx: Tx,
  params: { userId: string; by: string; at: Date },
): Promise<void> {
  await tx
    .update(devices)
    .set({ signedOutAt: params.at, signedOutBy: params.by })
    .where(and(eq(devices.lastUserId, params.userId), isNull(devices.signedOutAt)));
}
