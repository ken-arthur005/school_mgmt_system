import { type ErrorResponse, type StudentDetail, uuidv7 } from '@school-mgmt/shared';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { ENROLMENT_TEST_DATABASE } from '../../test/constants';
import { bearer, lookup, signToken, startTestApp, type TestContext } from '../../test/helpers';

// This file has a database to itself, so it may add, move and remove students freely. "Today" is
// 15/10/2026, in 2026/2027, which began on 07/09/2026 in the seed.

let ctx: TestContext;
let find: ReturnType<typeof lookup>;
let admin: string;
let kofi: string; // form teacher of Basic 4A

const one = async <T extends Record<string, unknown>>(query: ReturnType<typeof sql>) => {
  const [row] = await ctx.db.execute<T>(query);
  if (row === undefined) throw new Error('Nothing found');
  return row;
};
const classId = async (name: string, year = '2026/2027') =>
  (
    await one<{ id: string }>(
      sql`select c.id from classes c join academic_years y on y.id = c.academic_year_id
          where y.name = ${year} and c.name = ${name}`,
    )
  ).id;

beforeAll(async () => {
  ctx = await startTestApp(ENROLMENT_TEST_DATABASE);
  find = lookup(ctx.db);
  admin = await signToken(await find.userWithOnlyRole('admin'));
  kofi = await signToken(await find.staffUser('Kofi', 'Darkwa'));
});

afterAll(async () => {
  await ctx.close();
});

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH';
const send = (method: Method, url: string, payload?: Record<string, unknown>, token = admin) =>
  ctx.app.inject({
    method,
    url,
    headers: bearer(token),
    ...(payload === undefined ? {} : { payload }),
  });

async function ok(method: Method, url: string, payload?: Record<string, unknown>) {
  const res = await send(method, url, payload);
  expect(res.json()).not.toHaveProperty('error');
  return res.json<StudentDetail>();
}

async function refused(
  status: number,
  code: string,
  method: Method,
  url: string,
  payload?: Record<string, unknown>,
) {
  const res = await send(method, url, payload);
  const { error } = res.json<ErrorResponse>();
  expect([res.statusCode, error.code]).toEqual([status, code]);
  return error;
}

let people = 0;
/** A new student with a name, guardian and phone nobody else has. */
async function newStudent(className = 'Basic 4A', values: Record<string, unknown> = {}) {
  const mine = (people += 1);
  const letters = String.fromCharCode(65 + Math.floor(mine / 26), 65 + (mine % 26));
  return {
    id: uuidv7(),
    surname: `Newcomer${letters}`,
    firstName: 'Yaa',
    otherNames: null,
    sex: 'female',
    dateOfBirth: '2017-02-03',
    admittedOn: '2026-10-12',
    classId: await classId(className),
    isBoarder: false,
    guardian: {
      linkId: uuidv7(),
      relationship: 'mother',
      whatsappOptIn: true,
      guardian: {
        kind: 'new',
        guardianId: uuidv7(),
        surname: `Newcomer${letters}`,
        firstName: 'Adwoa',
        primaryPhone: `0245560${String(mine).padStart(3, '0')}`,
      },
    },
    ...values,
  };
}
const add = async (className?: string, values?: Record<string, unknown>) =>
  ok('POST', '/students', await newStudent(className, values));

const enrolmentOf = (studentId: string) =>
  one<{ status: string; enrolled_on: string; left_on: string | null; rows: number }>(
    sql`select e.status, e.enrolled_on::text, e.left_on::text,
               (count(*) over ())::int as rows
        from enrolments e join academic_years y on y.id = e.academic_year_id
        where e.student_id = ${studentId} and y.name = '2026/2027'`,
  );
const highestIn = async (year: string) =>
  (
    await one<{ highest: number }>(
      sql`select coalesce(max(substring(admission_number from 6)::int), 0) as highest
          from students where admission_number like ${`${year}/%`}`,
    )
  ).highest;
const numbered = (year: string, sequence: number) => `${year}/${String(sequence).padStart(4, '0')}`;

describe('adding a student', () => {
  test('saves the student, their class and their guardian together', async () => {
    const before = await highestIn('2026');
    const body = await newStudent();
    const student = await ok('POST', '/students', body);
    expect(student).toMatchObject({
      admissionNumber: numbered('2026', before + 1),
      status: 'active',
      currentEnrolment: { className: 'Basic 4A', status: 'active', isBoarder: false },
      guardians: [{ firstName: 'Adwoa', isMainContact: true, whatsappOptIn: true }],
    });
    expect(await enrolmentOf(student.id)).toMatchObject({ enrolled_on: '2026-10-12' });
    // Their class teacher sees them at once.
    expect((await send('GET', `/students/${student.id}`, undefined, kofi)).statusCode).toBe(200);

    // Sent again over a bad connection: nothing new.
    expect(await ok('POST', '/students', body)).toEqual(student);
    expect(await highestIn('2026')).toBe(before + 1);
  });

  test.each([
    { admittedOn: null, year: '2026', enrolledOn: '2026-09-07' },
    { admittedOn: '2023-09-12', year: '2023', enrolledOn: '2026-09-07' },
  ])('admitted $admittedOn → numbered in $year', async ({ admittedOn, year, enrolledOn }) => {
    const before = await highestIn(year);
    const student = await add('Basic 4A', { admittedOn });
    expect(student.admissionNumber).toBe(numbered(year, before + 1));
    const started = await one<{ starts_on: string }>(
      sql`select starts_on::text from academic_years where name = '2026/2027'`,
    );
    expect(started.starts_on).toBe(enrolledOn);
    expect((await enrolmentOf(student.id)).enrolled_on).toBe(enrolledOn);
  });

  test('ten at once all get different numbers', async () => {
    const bodies = await Promise.all(Array.from({ length: 10 }, () => newStudent('Basic 5A')));
    const added = await Promise.all(bodies.map((body) => ok('POST', '/students', body)));
    expect(new Set(added.map((student) => student.admissionNumber)).size).toBe(10);
  });

  test('a name already on file is asked about, even if that student has left', async () => {
    const first = await add();
    await ok('POST', `/students/${first.id}/left`, { reason: 'transferred', leftOn: '2026-10-14' });
    const again = await newStudent('Basic 4B', {
      surname: ` ${first.surname.toUpperCase()} `,
      firstName: 'yaa',
    });
    const error = await refused(409, 'possible_duplicate_student', 'POST', '/students', again);
    expect(error.details).toMatchObject({ matches: [{ id: first.id, status: 'transferred' }] });
    const second = await ok('POST', '/students', { ...again, confirmNew: true });
    expect(second.id).not.toBe(first.id);
  });

  test('a phone already on file is asked about, and nothing is saved', async () => {
    const first = await add();
    const phone = first.guardians?.[0]?.primaryPhone;
    const body = await newStudent();
    const guardian = { ...body.guardian.guardian, primaryPhone: phone };
    const request = { ...body, guardian: { ...body.guardian, guardian } };
    await refused(409, 'possible_duplicate', 'POST', '/students', request);
    await refused(404, 'not_found', 'GET', `/students/${body.id}`);
    // Choosing the person on file instead.
    const existing = { kind: 'existing', guardianId: first.guardians?.[0]?.guardianId };
    const saved = await ok('POST', '/students', {
      ...body,
      guardian: { ...body.guardian, guardian: existing },
    });
    expect(saved.guardians?.[0]?.guardianId).toBe(existing.guardianId);
  });

  test.each([
    ['born after they were admitted', { dateOfBirth: '2026-10-13' }],
    ['admitted in the future', { admittedOn: '2026-10-16' }],
    ['no first name', { firstName: ' ' }],
    ['no guardian', { guardian: undefined }],
  ])('%s → 400', async (_, values) => {
    await refused(
      400,
      'validation_error',
      'POST',
      '/students',
      await newStudent('Basic 4A', values),
    );
  });

  test('last year’s class → refused', async () => {
    const old = await classId('Basic 4A', '2025/2026');
    await refused(
      409,
      'past_year',
      'POST',
      '/students',
      await newStudent('Basic 4A', { classId: old }),
    );
  });
});

describe('changing class', () => {
  test('moves the one enrolment, and the teacher’s access with it', async () => {
    const { id } = await add();
    const moved = await ok('PUT', `/students/${id}/class`, {
      classId: await classId('JHS 3'),
      isBoarder: true,
    });
    expect(moved.currentEnrolment).toMatchObject({ className: 'JHS 3', isBoarder: true });
    expect(await enrolmentOf(id)).toMatchObject({ rows: 1, enrolled_on: '2026-10-12' });
    expect((await send('GET', `/students/${id}`, undefined, kofi)).statusCode).toBe(403);
    const history = await one<{ changes: number }>(
      sql`select count(*)::int as changes from audit_log a join enrolments e on e.id = a.row_id
          where e.student_id = ${id} and a.table_name = 'enrolments'`,
    );
    expect(history.changes).toBe(2);
  });

  test('a language the new class doesn’t offer is cleared; one it does stays', async () => {
    const pupil = await one<{ id: string; language: string }>(
      sql`select e.student_id as id, e.ghanaian_language_subject_id as language
          from enrolments e join classes c on c.id = e.class_id
          join academic_years y on y.id = e.academic_year_id
          where y.name = '2026/2027' and c.name = 'Basic 5A' and e.status = 'active'
            and e.ghanaian_language_subject_id is not null
          order by e.student_id limit 1`,
    );
    const languageNow = async () =>
      (
        await one<{ language: string | null }>(
          sql`select e.ghanaian_language_subject_id as language from enrolments e
              join academic_years y on y.id = e.academic_year_id
              where e.student_id = ${pupil.id} and y.name = '2026/2027'`,
        )
      ).language;
    const move = async (name: string) =>
      ok('PUT', `/students/${pupil.id}/class`, { classId: await classId(name), isBoarder: false });
    await move('Basic 5B');
    expect(await languageNow()).toBe(pupil.language);
    await move('KG 1A');
    expect(await languageNow()).toBeNull();
  });

  test('not into a class from another year', async () => {
    const { id } = await add();
    await refused(409, 'past_year', 'PUT', `/students/${id}/class`, {
      classId: await classId('Basic 4A', '2025/2026'),
      isBoarder: false,
    });
  });

  test('a class can’t be removed while a student is being put in it', async () => {
    const id = uuidv7();
    const { level_id: levelId, academic_year_id: academicYearId } = await one<{
      level_id: string;
      academic_year_id: string;
    }>(sql`select level_id, academic_year_id from classes where id = ${await classId('Basic 4A')}`);
    await send('POST', '/setup/classes', { id, academicYearId, levelId, stream: 'C' });
    const student = await add();
    const [moved, removed] = await Promise.all([
      send('PUT', `/students/${student.id}/class`, { classId: id, isBoarder: false }),
      send('POST', `/setup/classes/${id}/archive`),
    ]);
    // Whichever came first wins; never both.
    expect([moved.statusCode, removed.statusCode].filter((code) => code === 200)).toHaveLength(1);
  });
});

describe('leaving and coming back', () => {
  test('left: off the class list, still on file; back: as before', async () => {
    const before = await add();
    const url = `/students/${before.id}`;
    const left = { reason: 'withdrawn', leftOn: '2026-10-14' };
    expect(await ok('POST', `${url}/left`, left)).toMatchObject({
      status: 'withdrawn',
      currentEnrolment: { className: 'Basic 4A', status: 'withdrawn' },
      guardians: [{ firstName: 'Adwoa' }],
    });
    expect(await enrolmentOf(before.id)).toMatchObject({ left_on: '2026-10-14' });
    expect((await send('GET', url, undefined, kofi)).statusCode).toBe(403);
    // Sent twice: fine. Another reason, or a move: bring them back first.
    await ok('POST', `${url}/left`, left);
    await refused(409, 'has_left', 'POST', `${url}/left`, { ...left, reason: 'transferred' });
    await refused(409, 'has_left', 'PUT', `${url}/class`, {
      classId: await classId('Basic 4B'),
      isBoarder: false,
    });

    expect(await ok('POST', `${url}/return`)).toEqual(before);
    expect(await enrolmentOf(before.id)).toMatchObject({ status: 'active', left_on: null });
    expect(await ok('POST', `${url}/return`)).toEqual(before);
  });

  test.each([
    ['before they joined', '2026-10-11'],
    ['in the future', '2026-10-16'],
  ])('a leaving date %s → 400', async (_, leftOn) => {
    const { id } = await add();
    await refused(400, 'validation_error', 'POST', `/students/${id}/left`, {
      reason: 'withdrawn',
      leftOn,
    });
  });

  test('someone who left last year comes back without a class, then gets one', async () => {
    const { id } = await one<{ id: string }>(
      sql`select s.id from students s where s.status in ('withdrawn', 'transferred')
            and not exists (select 1 from enrolments e join academic_years y
              on y.id = e.academic_year_id
              where e.student_id = s.id and y.name = '2026/2027')
          order by s.id limit 1`,
    );
    expect(await ok('POST', `/students/${id}/return`)).toMatchObject({
      status: 'active',
      currentEnrolment: null,
    });
    await ok('PUT', `/students/${id}/class`, {
      classId: await classId('Basic 6A'),
      isBoarder: false,
    });
    expect(await enrolmentOf(id)).toMatchObject({ status: 'active', enrolled_on: '2026-10-15' });
  });

  test('someone who completed school can’t be brought back', async () => {
    const { id } = await one<{ id: string }>(
      sql`select id from students where status = 'graduated' order by id limit 1`,
    );
    await refused(409, 'graduated', 'POST', `/students/${id}/return`);
  });
});
