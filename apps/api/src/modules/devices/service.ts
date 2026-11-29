import { type Db } from '@school-mgmt/db';
import {
  can,
  type Device,
  type DeviceListResponse,
  type DeviceRegister,
} from '@school-mgmt/shared';
import type { AuthUser } from '../../access';
import {
  ApiError,
  deviceNotRegistered,
  deviceSignedOut,
  forbidden,
  notFound,
} from '../../plugins/errors';
import type { Services } from '../../services';
import * as repo from './repo';

/** How often a device's "last seen" time is refreshed while it is being used. */
const LAST_SEEN_EVERY_MS = 5 * 60 * 1000;

/**
 * Registers this browser as a device, or refreshes it after a new sign-in. The code is assigned
 * here, one after the school's highest, under a lock so two devices never share one.
 */
export async function registerDevice(
  services: Services,
  user: AuthUser,
  body: DeviceRegister,
  now: Date,
): Promise<Device> {
  return services.db.transaction(async (tx) => {
    await repo.lockSchool(tx, user.schoolId);
    const existing = await repo.findDevice(tx, body.id);
    if (existing !== null) {
      if (existing.schoolId !== user.schoolId) {
        throw new ApiError(409, 'device_id_in_use', 'This device needs to be set up again.');
      }
      if (existing.signedOutAt !== null) throw deviceSignedOut();
      await repo.touchDevice(tx, { id: body.id, userId: user.userId, label: body.label, at: now });
      return { id: existing.id, code: existing.code, label: body.label };
    }
    const code = await repo.nextCode(tx, user.schoolId);
    await repo.insertDevice(tx, {
      id: body.id,
      schoolId: user.schoolId,
      createdBy: user.userId,
      code,
      label: body.label,
      lastUserId: user.userId,
      lastSeenAt: now,
    });
    return { id: body.id, code, label: body.label };
  });
}

/**
 * Checks the device a request came from (called by the auth plugin on every signed-in request
 * except registration). Signed out → the app wipes itself; unknown → it registers again.
 */
export async function checkDevice(
  db: Db,
  params: { deviceId: string | null; schoolId: string; userId: string; now: Date },
): Promise<string> {
  if (params.deviceId === null) throw deviceNotRegistered();
  const device = await repo.findDevice(db, params.deviceId);
  if (device === null || device.schoolId !== params.schoolId) throw deviceNotRegistered();
  if (device.signedOutAt !== null) throw deviceSignedOut();
  await repo.touchDeviceIfStale(db, {
    id: device.id,
    userId: params.userId,
    at: params.now,
    everyMs: LAST_SEEN_EVERY_MS,
  });
  return device.id;
}

/** Everyone sees the devices they use; `devices.manage` sees the whole school's. */
export async function listDevices(services: Services, user: AuthUser): Promise<DeviceListResponse> {
  const rows = await repo.listDevices(services.db, {
    schoolId: user.schoolId,
    userId: can(user.roles, 'devices.manage') ? null : user.userId,
  });
  return {
    items: rows.map((row) => ({ ...row, lastSeenAt: row.lastSeenAt.toISOString() })),
  };
}

/** Remote sign-out (a lost phone). Signing out an already signed-out device changes nothing. */
export async function signOutDevice(
  services: Services,
  user: AuthUser,
  id: string,
  now: Date,
): Promise<void> {
  const device = await repo.findDevice(services.db, id);
  if (device === null || device.schoolId !== user.schoolId) {
    throw notFound('We could not find this device.');
  }
  if (!can(user.roles, 'devices.manage') && device.lastUserId !== user.userId) {
    throw forbidden('You can only sign out devices you use. Please ask the head teacher.');
  }
  await repo.signOutDevice(services.db, { id, by: user.userId, at: now });
}
