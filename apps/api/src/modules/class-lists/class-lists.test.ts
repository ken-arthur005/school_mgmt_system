import { type SyncPullResponse, SYNC_TABLES, uuidv7 } from '@school-mgmt/shared';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { CLASS_LIST_TEST_DATABASE } from '../../test/constants';
import { bearer, lookup, signToken, startTestApp, type TestContext } from '../../test/helpers';
import { idFingerprint } from '../sync/fingerprint';

// Class teachers say whether their class list is right, often offline. This file has a database
// to itself, so it may move students. Kofi Darkwa = form teacher of Basic 4A; Kwesi Anan teaches
// subjects but has no class.

let ctx: TestContext;
let find: ReturnType<typeof lookup>;
let basic4a: string;
let basic4b: string;
const tokens = new Map<string, string>();
const ROLES = ['owner', 'head', 'admin', 'bursar', 'housemaster', 'system_admin'] as const;

const rows = <T extends Record<string, unknown>>(query: ReturnType<typeof sql>) =>
  ctx.db.execute<T>(query);

async function classId(name: string) {
  const [row] = await rows<{ id: string }>(
    sql`select c.id from classes c join academic_years y on y.id = c.academic_year_id
        where y.name = '2026/2027' and c.name = ${name}`,
  );
  return row?.id ?? '';
}

beforeAll(async () => {
  ctx = await startTestApp(CLASS_LIST_TEST_DATABASE);
  find = lookup(ctx.db);
  tokens.set('kofi', await signToken(await find.staffUser('Kofi', 'Darkwa')));
  tokens.set('kwesi', await signToken(await find.staffUser('Kwesi', 'Anan')));
  for (const role of ROLES) tokens.set(role, await signToken(await find.userWithOnlyRole(role)));
  basic4a = await classId('Basic 4A');
  basic4b = await classId('Basic 4B');
});

afterAll(async () => {
  await ctx.close();
});

const as = (who: string) => bearer(tokens.get(who) ?? '');

async function post<T>(who: string, url: string, payload: Record<string, unknown>) {
  const res = await ctx.app.inject({ method: 'POST', url, headers: as(who), payload });
  expect(res.statusCode).toBe(200);
  return res.json<T>();
}

/** The fingerprint of the class as it is now: what an up-to-date phone would send. */
async function seen(id = basic4a) {
  const students = await rows<{ id: string }>(
    sql`select student_id as id from enrolments where class_id = ${id} and status = 'active'
          and archived_at is null`,
  );
  return idFingerprint(students.map((row) => row.id));
}

async function check(
  who: string,
  changes: Record<string, unknown>,
  { id = uuidv7(), rowId = basic4a } = {},
) {
  const { results } = await post<{
    results: { status: string; code?: string; message?: string }[];
  }>(who, '/sync/upload', { ops: [{ id, kind: 'class_list_check', rowId, changes }] });
  return results[0];
}

const saved = (id: string) =>
  rows(sql`select class_id, result, note from class_list_checks where id = ${id}`);

describe('checking a class list', () => {
  test('a class teacher confirms their list; sent twice, it is saved and audited once', async () => {
    const id = uuidv7();
    const changes = { result: 'confirmed', studentsFingerprint: await seen() };
    expect(await check('kofi', changes, { id })).toMatchObject({ status: 'ok' });
    expect(await check('kofi', changes, { id })).toMatchObject({ status: 'ok' });
    expect(await saved(id)).toEqual([{ class_id: basic4a, result: 'confirmed', note: null }]);
    expect(await rows(sql`select id from audit_log where row_id = ${id}`)).toHaveLength(1);
  });

  test('something is wrong: saved with the teacher’s note', async () => {
    const id = uuidv7();
    const note = ' Ama is not in my class. ';
    const changes = { result: 'problem', note, studentsFingerprint: await seen() };
    expect(await check('kofi', changes, { id })).toMatchObject({ status: 'ok' });
    expect(await saved(id)).toMatchObject([{ result: 'problem', note: note.trim() }]);
  });

  test.each<[string, Record<string, unknown>]>([
    ['a problem with no note', { result: 'problem', note: '  ' }],
    ['a note on a confirmed list', { result: 'confirmed', note: 'Hello' }],
    ['an unknown answer', { result: 'maybe' }],
    ['no fingerprint', { result: 'confirmed', studentsFingerprint: '' }],
  ])('%s is refused', async (_, changes) => {
    const sent = { studentsFingerprint: await seen(), ...changes };
    expect(await check('kofi', sent)).toMatchObject({
      status: 'refused',
      code: 'validation_error',
    });
  });

  test('a list that changed since the teacher looked is refused, and a new look is accepted', async () => {
    const student = await find.aStudentIn('Basic 4A');
    const before = await seen();
    const move = (to: string) =>
      ctx.app.inject({
        method: 'PUT',
        url: `/students/${student}/class`,
        headers: as('admin'),
        payload: { classId: to, isBoarder: false },
      });
    const earlier = uuidv7();
    const old = { result: 'confirmed', studentsFingerprint: before };
    expect(await check('kofi', old, { id: earlier })).toMatchObject({ status: 'ok' });

    expect((await move(basic4b)).statusCode).toBe(200);
    expect(await check('kofi', old)).toMatchObject({
      status: 'refused',
      code: 'class_list_changed',
      message: 'This list has changed. Please check it again.',
    });
    // One that was saved in time, resent because the answer got lost, is still fine.
    expect(await check('kofi', old, { id: earlier })).toMatchObject({ status: 'ok' });
    expect(
      await check('kofi', { result: 'confirmed', studentsFingerprint: await seen() }),
    ).toMatchObject({ status: 'ok' });
    expect((await move(basic4a)).statusCode).toBe(200);
  });

  test('another teacher’s class is refused', async () => {
    const changes = { result: 'confirmed', studentsFingerprint: await seen(basic4b) };
    expect(await check('kofi', changes, { rowId: basic4b })).toMatchObject({
      status: 'refused',
      code: 'forbidden',
    });
  });

  test.each([...ROLES, 'kwesi'])('%s can’t check a list', async (who) => {
    const changes = { result: 'confirmed', studentsFingerprint: await seen() };
    expect(await check(who, changes)).toMatchObject({ status: 'refused', code: 'forbidden' });
  });
});

describe('who sees the checks', () => {
  const pull = (who: string) =>
    post<SyncPullResponse>(who, '/sync/pull', { cursors: {}, tables: SYNC_TABLES });

  test('the class teacher sees their class’s, with who checked it', async () => {
    // A second class's check, which Kofi must not get.
    const [other] = await rows<{ user_id: string }>(
      sql`select s.user_id from classes c join staff s on s.id = c.form_teacher_staff_id
          where c.id = ${basic4b}`,
    );
    tokens.set('other', await signToken(other?.user_id ?? ''));
    const changes = { result: 'confirmed', studentsFingerprint: await seen(basic4b) };
    expect(await check('other', changes, { rowId: basic4b })).toMatchObject({ status: 'ok' });

    const mine = (await pull('kofi')).tables.class_list_checks?.rows ?? [];
    expect(mine.length).toBeGreaterThan(0);
    for (const row of mine) {
      expect(row).toMatchObject({ class_id: basic4a, checked_by: 'Kofi Darkwa' });
    }
    const office = (await pull('admin')).tables.class_list_checks?.rows ?? [];
    expect(new Set(office.map((row) => row.class_id))).toEqual(new Set([basic4a, basic4b]));
  });

  test.each(['owner', 'head', 'admin', 'system_admin'])('%s sees every class’s', async (who) => {
    expect((await pull(who)).visible).toContain('class_list_checks');
  });

  test.each(['bursar', 'housemaster', 'kwesi'])('%s gets none', async (who) => {
    expect((await pull(who)).visible).not.toContain('class_list_checks');
  });
});
