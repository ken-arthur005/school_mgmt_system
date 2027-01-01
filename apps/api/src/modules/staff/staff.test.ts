import { withActor } from '@school-mgmt/db';
import {
  type Device,
  type ErrorResponse,
  type Me,
  type StaffDetail,
  type StaffRole,
  type TemporaryPassword,
  uuidv7,
} from '@school-mgmt/shared';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { STAFF_TEST_DATABASE } from '../../test/constants';
import {
  bearer,
  lookup,
  SEED_PASSWORD,
  signToken,
  startTestApp,
  type TestContext,
} from '../../test/helpers';
import { temporaryPassword } from './passwords';

// This file has a database to itself, so it may change staff and logins freely.

let ctx: TestContext;
let find: ReturnType<typeof lookup>;
const tokens = { owner: '', head: '', admin: '', developer: '' };
type Caller = keyof typeof tokens;
const staffIds = { owner: '', head: '', admin: '', kofi: '' };

beforeAll(async () => {
  ctx = await startTestApp(STAFF_TEST_DATABASE);
  find = lookup(ctx.db);
  const staffOf = async (userId: string) => {
    const [row] = await ctx.db.execute<{ id: string }>(
      sql`select id from staff where user_id = ${userId}`,
    );
    return row?.id ?? '';
  };
  const owner = await find.userWithOnlyRole('owner');
  const headUser = await find.userWithOnlyRole('head');
  const admin = await find.userWithOnlyRole('admin');
  tokens.owner = await signToken(owner);
  tokens.head = await signToken(headUser);
  tokens.admin = await signToken(admin);
  tokens.developer = await signToken(await find.userWithOnlyRole('system_admin'));
  staffIds.owner = await staffOf(owner);
  staffIds.head = await staffOf(headUser);
  staffIds.admin = await staffOf(admin);
  staffIds.kofi = await find.staff('Kofi', 'Darkwa');
});

afterAll(async () => {
  await ctx.close();
});

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT';
const send = (caller: Caller, method: Method, url: string, payload?: Record<string, unknown>) =>
  ctx.app.inject({
    method,
    url,
    headers: bearer(tokens[caller]),
    ...(payload === undefined ? {} : { payload }),
  });

async function ok<T>(
  caller: Caller,
  method: Method,
  url: string,
  payload?: Record<string, unknown>,
): Promise<T> {
  const res = await send(caller, method, url, payload);
  expect(res.json()).not.toHaveProperty('error');
  expect(res.statusCode).toBe(200);
  return res.json();
}

async function refused(
  status: number,
  code: string,
  caller: Caller,
  method: Method,
  url: string,
  payload?: Record<string, unknown>,
): Promise<string> {
  const res = await send(caller, method, url, payload);
  const { error } = res.json<ErrorResponse>();
  expect([res.statusCode, error.code]).toEqual([status, code]);
  return error.message;
}

const PERSON = {
  surname: 'Quaye',
  firstName: 'Esi',
  otherNames: null,
  jobTitle: 'Teacher',
  employmentType: 'full_time',
  phone: '024 555 0101',
  email: null as string | null,
};

let people = 0;
/** A new member of staff, each with an email of their own. */
async function add(values: Partial<typeof PERSON> = {}): Promise<StaffDetail> {
  people += 1;
  return ok<StaffDetail>('head', 'POST', '/staff', {
    id: uuidv7(),
    ...PERSON,
    email: `person${people}@school.test`,
    ...values,
  });
}
const giveLogin = (id: string, roles: StaffRole[] = ['bursar'], caller: Caller = 'head') =>
  ok<TemporaryPassword>(caller, 'POST', `/staff/${id}/login`, { roles });

async function loginOf(staffId: string) {
  const [row] = await ctx.db.execute<{ user_id: string; auth_id: string }>(
    sql`select u.id as user_id, u.auth_user_id as auth_id from users u
        join staff s on s.user_id = u.id where s.id = ${staffId}`,
  );
  if (row === undefined) throw new Error('No login');
  return row;
}

describe('staff records', () => {
  test('a new member of staff has tidy details and no login; sending twice adds one', async () => {
    const id = uuidv7();
    const body = { id, ...PERSON, email: ' Esi.Quaye@School.test ' };
    const first = await ok<StaffDetail>('head', 'POST', '/staff', body);
    expect(first).toMatchObject({
      phone: '+233245550101',
      email: 'esi.quaye@school.test',
      login: { status: 'none', roles: [], block: null },
    });
    expect(await ok<StaffDetail>('head', 'POST', '/staff', body)).toEqual(first);
  });

  test('the office sees staff, but nothing about their logins', async () => {
    const seen = await ok<StaffDetail>('admin', 'GET', `/staff/${staffIds.kofi}`);
    expect(seen.login).toBeNull();
  });

  test('a new name also shows on the login and is sent again with their class', async () => {
    const before = await ctx.db.execute<{ updated_at: string }>(
      sql`select updated_at from classes where form_teacher_staff_id = ${staffIds.kofi}`,
    );
    const kofi = await ok<StaffDetail>('head', 'GET', `/staff/${staffIds.kofi}`);
    const edit = {
      surname: 'Darkwah',
      firstName: kofi.firstName,
      otherNames: kofi.otherNames,
      jobTitle: kofi.jobTitle,
      employmentType: kofi.employmentType,
      phone: kofi.phone,
      email: kofi.email,
    };
    await ok('head', 'PATCH', `/staff/${staffIds.kofi}`, edit);
    const [user] = await ctx.db.execute<{ display_name: string }>(
      sql`select display_name from users where id = ${(await loginOf(staffIds.kofi)).user_id}`,
    );
    expect(user?.display_name).toBe('Kofi Darkwah');
    const after = await ctx.db.execute<{ updated_at: string }>(
      sql`select updated_at from classes where form_teacher_staff_id = ${staffIds.kofi}`,
    );
    expect(after).not.toEqual(before);
    await ok('head', 'PATCH', `/staff/${staffIds.kofi}`, { ...edit, surname: 'Darkwa' });
  });

  test('an unknown person → 404', async () => {
    await refused(404, 'not_found', 'head', 'GET', `/staff/${uuidv7()}`);
  });
});

describe('giving a login', () => {
  test('needs an email address first, and only works once', async () => {
    const person = await add({ email: null });
    const url = `/staff/${person.id}/login`;
    expect(await refused(409, 'no_email', 'head', 'POST', url, { roles: [] })).toMatch(/email/);
    await ok('head', 'PATCH', `/staff/${person.id}`, { ...PERSON, email: 'late@school.test' });
    await giveLogin(person.id);
    await refused(409, 'has_login', 'head', 'POST', url, { roles: [] });
  });

  test('the password is returned once, kept nowhere and never cached', async () => {
    const person = await add();
    const res = await send('head', 'POST', `/staff/${person.id}/login`, { roles: ['bursar'] });
    expect(res.headers['cache-control']).toBe('no-store');
    const { temporaryPassword: password, staff } = res.json<TemporaryPassword>();
    expect(staff.login).toEqual({
      status: 'on',
      roles: ['bursar'],
      mustChangePassword: true,
      block: null,
    });
    const { auth_id, user_id } = await loginOf(person.id);
    expect(ctx.accounts.get(auth_id)).toEqual({ email: person.email, password, on: true });
    const [kept] = await ctx.db.execute<{ found: boolean }>(
      sql`select exists (select 1 from audit_log a
                         where to_jsonb(a)::text like ${`%${password}%`})
              or exists (select 1 from users u
                         where u.id = ${user_id} and to_jsonb(u)::text like ${`%${password}%`})
          as found`,
    );
    expect(kept?.found).toBe(false);
  });

  test('a form teacher gets the teacher role with their login', async () => {
    const person = await add();
    const classId = await ctx.db.execute<{ id: string }>(
      sql`select c.id from classes c join academic_years y on y.id = c.academic_year_id
          where y.name = '2026/2027' and c.name = 'Basic 6A'`,
    );
    await ok('head', 'PUT', `/setup/classes/${classId[0]?.id}/form-teacher`, {
      staffId: person.id,
    });
    const { staff } = await giveLogin(person.id, ['housemaster']);
    expect(staff.login?.roles).toEqual(['class_teacher', 'housemaster']);
    // Changing the given roles leaves the teacher role alone.
    const changed = await ok<StaffDetail>('head', 'PUT', `/staff/${person.id}/login/roles`, {
      roles: ['admin'],
    });
    expect(changed.login?.roles).toEqual(['admin', 'class_teacher']);
    // And it can't be given by hand.
    await refused(400, 'validation_error', 'head', 'PUT', `/staff/${person.id}/login/roles`, {
      roles: ['class_teacher'],
    });
  });

  test('needs a role or a class: refused without, and the last one can’t be taken', async () => {
    const person = await add();
    const login = `/staff/${person.id}/login`;
    const before = ctx.accounts.size;
    await refused(409, 'needs_role', 'head', 'POST', login, { roles: [] });
    expect(ctx.accounts.size).toBe(before);
    await giveLogin(person.id);
    await refused(409, 'needs_role', 'head', 'PUT', `${login}/roles`, { roles: [] });

    // A teacher whose classes were all given to someone else is told what is wrong.
    const { auth_id, user_id } = await loginOf(person.id);
    await withActor(ctx.db, { userId: user_id }, (tx) =>
      tx.execute(sql`update user_roles set archived_at = now() where user_id = ${user_id}`),
    );
    const res = await ctx.app.inject({ url: '/me', headers: bearer(await signToken(auth_id)) });
    expect(res.json<ErrorResponse>().error.code).toBe('no_role');
  });

  test('an email another login uses → 409', async () => {
    const first = await add();
    await giveLogin(first.id);
    const second = await add({ email: first.email });
    await refused(409, 'email_taken', 'head', 'POST', `/staff/${second.id}/login`, { roles: [] });
  });

  test('if saving fails, the sign-in account is removed again', async () => {
    const person = await add();
    const create = ctx.staffAuth.create.bind(ctx.staffAuth);
    let made = '';
    vi.spyOn(ctx.staffAuth, 'create').mockImplementationOnce(async (email, password) => {
      made = await create(email, password);
      // Someone changes the email while the account is being made.
      await ok('head', 'PATCH', `/staff/${person.id}`, { ...PERSON, email: 'changed@school.test' });
      return made;
    });
    await refused(409, 'email_changed', 'head', 'POST', `/staff/${person.id}/login`, { roles: [] });
    expect(made).not.toBe('');
    expect(ctx.accounts.has(made)).toBe(false);
    const after = await ok<StaffDetail>('head', 'GET', `/staff/${person.id}`);
    expect(after.login?.status).toBe('none');
  });
});

describe('protecting the top accounts', () => {
  const TOP = /Only the proprietress or the system administrator/;

  test.each(['owner', 'system_admin'] as const)('a head can’t give the %s role', async (role) => {
    const person = await add();
    const login = `/staff/${person.id}/login`;
    expect(await refused(403, 'forbidden', 'head', 'POST', login, { roles: [role] })).toMatch(TOP);
    await giveLogin(person.id);
    await refused(403, 'forbidden', 'head', 'PUT', `${login}/roles`, { roles: [role] });
  });

  test.each<Caller>(['owner', 'developer'])('%s may give top roles', async (caller) => {
    const person = await add();
    const { staff } = await giveLogin(person.id, ['owner', 'system_admin'], caller);
    expect(staff.login?.roles).toEqual(['owner', 'system_admin']);
  });

  test.each<[Method, string, Record<string, unknown> | undefined]>([
    ['POST', '/login/reset-password', undefined],
    ['POST', '/login/off', undefined],
    ['POST', '/login/on', undefined],
    ['PUT', '/login/roles', { roles: [] }],
    ['PATCH', '', { ...PERSON, email: 'takeover@school.test' }],
  ])('a head can’t %s %s the proprietress', async (method, path, body) => {
    const url = `/staff/${staffIds.owner}${path}`;
    expect(await refused(403, 'forbidden', 'head', method, url, body)).toMatch(TOP);
  });

  test.each<[Method, string, Record<string, unknown> | undefined]>([
    ['PUT', '/login/roles', { roles: [] }],
    ['POST', '/login/off', undefined],
    ['POST', '/login/reset-password', undefined],
  ])('nobody can %s %s on their own login', async (method, path, body) => {
    const url = `/staff/${staffIds.head}${path}`;
    expect(await refused(403, 'forbidden', 'head', method, url, body)).toMatch(/your own login/);
  });

  test('the block is sent with the details, so the buttons can be hidden', async () => {
    const blockOf = async (id: string) =>
      (await ok<StaffDetail>('head', 'GET', `/staff/${id}`)).login?.block;
    expect(await blockOf(staffIds.owner)).toBe('top_role');
    expect(await blockOf(staffIds.head)).toBe('self');
    expect(await blockOf(staffIds.admin)).toBeNull();
  });
});

describe('the sign-in email', () => {
  test('follows the staff record, and can’t be emptied or taken', async () => {
    const person = await add();
    await giveLogin(person.id);
    const url = `/staff/${person.id}`;
    const edit = { ...PERSON, email: 'moved@school.test' };
    await ok('head', 'PATCH', url, edit);
    const { auth_id } = await loginOf(person.id);
    expect(ctx.accounts.get(auth_id)?.email).toBe('moved@school.test');

    await refused(400, 'validation_error', 'head', 'PATCH', url, { ...edit, email: null });

    const other = await add();
    await giveLogin(other.id);
    const taken = { ...edit, surname: 'Notsaved', email: other.email };
    await refused(409, 'email_taken', 'head', 'PATCH', url, taken);
    // Refused by the sign-in service, so nothing was kept here either.
    expect(await ok<StaffDetail>('head', 'GET', url)).toMatchObject({
      surname: 'Quaye',
      email: 'moved@school.test',
    });
  });
});

describe('the temporary password', () => {
  const as = async (authId: string) => bearer(await signToken(authId));

  test('nothing works until it is changed; then everything does', async () => {
    const person = await add();
    const { temporaryPassword: password } = await giveLogin(person.id, ['admin']);
    const { auth_id } = await loginOf(person.id);
    const headers = await as(auth_id);
    const get = (url: string) => ctx.app.inject({ method: 'GET', url, headers });
    const change = (currentPassword: string, newPassword: string) =>
      ctx.app.inject({
        method: 'POST',
        url: '/me/password',
        headers,
        payload: { currentPassword, newPassword },
      });

    expect((await get('/me')).json<Me>().mustChangePassword).toBe(true);
    const device = await ctx.app.inject({
      method: 'POST',
      url: '/devices',
      headers: { authorization: headers.authorization },
      payload: { id: uuidv7(), label: 'New phone' },
    });
    expect(device.json<Device>().code).toBeGreaterThan(1);

    for (const url of ['/students', '/classes', '/devices', '/home/summary']) {
      const res = await get(url);
      expect([res.statusCode, res.json<ErrorResponse>().error.code]).toEqual([
        403,
        'password_change_needed',
      ]);
    }
    const pull = await ctx.app.inject({
      method: 'POST',
      url: '/sync/pull',
      headers,
      payload: { cursors: {} },
    });
    expect(pull.json<ErrorResponse>().error.code).toBe('password_change_needed');

    expect((await change('not-the-password', 'my own words')).statusCode).toBe(400);
    expect((await change(password, 'short')).statusCode).toBe(400);
    expect((await change(password, password)).statusCode).toBe(400);
    expect((await get('/students')).statusCode).toBe(403);

    expect((await change(password, 'my own words')).statusCode).toBe(200);
    expect(ctx.accounts.get(auth_id)?.password).toBe('my own words');
    expect((await get('/me')).json<Me>().mustChangePassword).toBe(false);
    expect((await get('/students')).statusCode).toBe(200);
  });

  test('resetting gives a new one and asks for a change again', async () => {
    const { auth_id } = await loginOf(staffIds.admin);
    expect(ctx.accounts.get(auth_id)?.password).toBe(SEED_PASSWORD);
    const reset = await ok<TemporaryPassword>(
      'head',
      'POST',
      `/staff/${staffIds.admin}/login/reset-password`,
    );
    expect(reset.staff.login?.mustChangePassword).toBe(true);
    expect(ctx.accounts.get(auth_id)?.password).toBe(reset.temporaryPassword);
    await refused(403, 'password_change_needed', 'admin', 'GET', '/students');
  });

  test('is easy to read out and never the same twice', () => {
    const made = Array.from({ length: 200 }, temporaryPassword);
    for (const password of made)
      expect(password).toMatch(/^[2-9a-hjkmnp-z]{4}(-[2-9a-hjkmnp-z]{4}){2}$/);
    expect(new Set(made).size).toBe(made.length);
  });
});

describe('switching a login off and on', () => {
  test('off: refused at once and their devices are signed out; on: they can sign in again', async () => {
    const person = await add();
    await giveLogin(person.id);
    const { auth_id } = await loginOf(person.id);
    const token = await signToken(auth_id);
    const phone = uuidv7();
    const register = (id: string) =>
      ctx.app.inject({
        method: 'POST',
        url: '/devices',
        headers: { authorization: `Bearer ${token}` },
        payload: { id, label: 'Phone' },
      });
    const me = async (device: string) => {
      const res = await ctx.app.inject({ url: '/me', headers: bearer(token, device) });
      return res.statusCode === 200 ? 'ok' : res.json<ErrorResponse>().error.code;
    };
    expect((await register(phone)).json()).toMatchObject({ id: phone });
    expect(await me(phone)).toBe('ok');

    const off = await ok<StaffDetail>('head', 'POST', `/staff/${person.id}/login/off`);
    expect(off.login?.status).toBe('off');
    expect(ctx.accounts.get(auth_id)?.on).toBe(false);
    // The phone hears it was signed out (so it wipes itself), not just "no".
    expect(await me(phone)).toBe('device_signed_out');
    const another = await register(uuidv7());
    expect(another.json<ErrorResponse>().error.code).toBe('login_off');
    const reset = `/staff/${person.id}/login/reset-password`;
    await refused(409, 'login_off', 'head', 'POST', reset);

    const on = await ok<StaffDetail>('head', 'POST', `/staff/${person.id}/login/on`);
    expect(on.login?.status).toBe('on');
    expect(ctx.accounts.get(auth_id)?.on).toBe(true);
    const newPhone = uuidv7();
    await register(newPhone);
    expect(await me(newPhone)).toBe('ok');
  });
});
