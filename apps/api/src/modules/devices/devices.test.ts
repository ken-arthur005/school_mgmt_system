import type { Device, DeviceListResponse, ErrorResponse } from '@school-mgmt/shared';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { TEST_DEVICE_ID } from '../../test/constants';
import { bearer, lookup, signToken, startTestApp, type TestContext } from '../../test/helpers';

let ctx: TestContext;
let head: string;
let kofi: string;
let bursar: string;

// Device ids only this file uses.
const KOFI_PHONE = '0190c0c0-0000-7000-8000-000000000001';
const KOFI_OLD_PHONE = '0190c0c0-0000-7000-8000-000000000002';
const BURSAR_LAPTOP = '0190c0c0-0000-7000-8000-000000000003';
const NEVER_REGISTERED = '0190c0c0-0000-7000-8000-000000000004';

beforeAll(async () => {
  ctx = await startTestApp();
  const find = lookup(ctx.db);
  head = await signToken(await find.userWithOnlyRole('head'));
  kofi = await signToken(await find.staffUser('Kofi', 'Darkwa'));
  bursar = await signToken(await find.userWithOnlyRole('bursar'));
});

afterAll(async () => {
  await ctx.close();
});

const register = (token: string, id: string, label = 'Android phone · Chrome') =>
  ctx.app.inject({
    method: 'POST',
    url: '/devices',
    // Registration is the one call allowed without a registered device.
    headers: { authorization: `Bearer ${token}` },
    payload: { id, label },
  });

const signOut = (token: string, id: string) =>
  ctx.app.inject({ method: 'POST', url: `/devices/${id}/sign-out`, headers: bearer(token) });

const me = (token: string, deviceId: string) =>
  ctx.app.inject({ method: 'GET', url: '/me', headers: bearer(token, deviceId) });

describe('registering', () => {
  test('a new device gets the next code; registering again keeps it', async () => {
    const first = await register(kofi, KOFI_PHONE);
    expect(first.statusCode).toBe(200);
    const device = first.json<Device>();
    expect(device.code).toBeGreaterThan(1);

    const again = await register(kofi, KOFI_PHONE, 'Android phone · Chrome (new)');
    expect(again.json<Device>()).toEqual({
      id: KOFI_PHONE,
      code: device.code,
      label: 'Android phone · Chrome (new)',
    });

    const other = await register(bursar, BURSAR_LAPTOP, 'Windows computer · Edge');
    expect(other.json<Device>().code).toBeGreaterThan(device.code);
  });

  test('a bad id or blank label → 400', async () => {
    expect((await register(kofi, 'not-a-uuid')).statusCode).toBe(400);
    expect((await register(kofi, KOFI_PHONE, '  ')).statusCode).toBe(400);
  });
});

describe('every other call needs a registered device', () => {
  test('no device header → 401 device_not_registered', async () => {
    const res = await ctx.app.inject({
      method: 'GET',
      url: '/me',
      headers: { authorization: `Bearer ${kofi}` },
    });
    expect(res.statusCode).toBe(401);
    expect(res.json<ErrorResponse>().error.code).toBe('device_not_registered');
  });

  test('an unknown device → 401 device_not_registered', async () => {
    const res = await me(kofi, NEVER_REGISTERED);
    expect(res.statusCode).toBe(401);
    expect(res.json<ErrorResponse>().error.code).toBe('device_not_registered');
  });
});

describe('remote sign-out', () => {
  test('anyone can sign out a device they use; it is then refused everywhere', async () => {
    expect((await register(kofi, KOFI_OLD_PHONE)).statusCode).toBe(200);
    expect((await me(kofi, KOFI_OLD_PHONE)).statusCode).toBe(200);

    expect((await signOut(kofi, KOFI_OLD_PHONE)).statusCode).toBe(200);

    const refused = await me(kofi, KOFI_OLD_PHONE);
    expect(refused.statusCode).toBe(401);
    expect(refused.json<ErrorResponse>().error.code).toBe('device_signed_out');
    // Registering the same id again doesn't bring it back.
    const reRegister = await register(kofi, KOFI_OLD_PHONE);
    expect(reRegister.statusCode).toBe(401);
    expect(reRegister.json<ErrorResponse>().error.code).toBe('device_signed_out');
    // Signing it out again changes nothing.
    expect((await signOut(head, KOFI_OLD_PHONE)).statusCode).toBe(200);
  });

  test('only devices.manage may sign out someone else’s device', async () => {
    expect((await register(bursar, BURSAR_LAPTOP)).statusCode).toBe(200);
    const res = await signOut(kofi, BURSAR_LAPTOP);
    expect(res.statusCode).toBe(403);
    expect(res.json<ErrorResponse>().error.message).toMatch(/only sign out devices you use/);
  });

  test('an unknown device → 404', async () => {
    expect((await signOut(head, NEVER_REGISTERED)).statusCode).toBe(404);
  });
});

describe('listing', () => {
  test('a teacher sees their own devices; the head sees the school’s', async () => {
    expect((await register(kofi, KOFI_PHONE)).statusCode).toBe(200);
    const mine = await ctx.app.inject({ method: 'GET', url: '/devices', headers: bearer(kofi) });
    const myIds = mine.json<DeviceListResponse>().items.map((item) => item.id);
    expect(myIds).toContain(KOFI_PHONE);
    expect(myIds).not.toContain(KOFI_OLD_PHONE);
    expect(myIds).not.toContain(BURSAR_LAPTOP);

    const all = await ctx.app.inject({ method: 'GET', url: '/devices', headers: bearer(head) });
    const allIds = all.json<DeviceListResponse>().items.map((item) => item.id);
    expect(allIds).toEqual(expect.arrayContaining([KOFI_PHONE, TEST_DEVICE_ID]));
    expect(allIds).not.toContain(KOFI_OLD_PHONE);
  });
});
