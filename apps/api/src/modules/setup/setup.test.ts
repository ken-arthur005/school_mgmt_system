import {
  type Level,
  type LevelListResponse,
  type Me,
  type SetupClassDetail,
  type SetupClassesResponse,
  type StaffRole,
  type Subject,
  type SubjectListResponse,
  uuidv7,
  type YearListResponse,
} from '@school-mgmt/shared';
import { withActor } from '@school-mgmt/db';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import type { AuthUser } from '../../access';
import { SETUP_TEST_DATABASE } from '../../test/constants';
import { bearer, lookup, signToken, startTestApp, type TestContext } from '../../test/helpers';
import { syncTeacherRoles, teacherRolesFor } from './teacher-roles';
import { currentYearOf, yearState } from './years';

// This file has a database to itself, so it may change years, classes and teachers freely. The
// tests build on each other, in order. "Today" is 15/10/2026, in 2026/2027.

let ctx: TestContext;
let find: ReturnType<typeof lookup>;
let head: string;
let thisYear: string;
let lastYear: string;
const nextYear = uuidv7();
const KWESI = ['Kwesi', 'Anan'] as const; // Maths and Science in Basic 5–6, form teacher of none
const KOFI = ['Kofi', 'Darkwa'] as const; // form teacher of Basic 4A

const one = async (query: ReturnType<typeof sql>): Promise<string> => {
  const [row] = await ctx.db.execute<{ id: string }>(query);
  if (row === undefined) throw new Error('Nothing found');
  return row.id;
};

beforeAll(async () => {
  ctx = await startTestApp(SETUP_TEST_DATABASE);
  find = lookup(ctx.db);
  head = await signToken(await find.userWithOnlyRole('head'));
  thisYear = await one(sql`select id from academic_years where name = '2026/2027'`);
  lastYear = await one(sql`select id from academic_years where name = '2025/2026'`);
});

afterAll(async () => {
  await ctx.close();
});

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT';
const send = (method: Method, url: string, payload?: Record<string, unknown>) =>
  ctx.app.inject({
    method,
    url,
    headers: bearer(head),
    ...(payload === undefined ? {} : { payload }),
  });

async function ok<T>(method: Method, url: string, payload?: Record<string, unknown>): Promise<T> {
  const res = await send(method, url, payload);
  expect(res.json()).not.toHaveProperty('error');
  expect(res.statusCode).toBe(200);
  return res.json();
}

async function refused(
  code: string,
  method: Method,
  url: string,
  payload?: Record<string, unknown>,
): Promise<string> {
  const res = await send(method, url, payload);
  const { error } = res.json<{ error: { code: string; message: string } }>();
  expect(error.code).toBe(code);
  return error.message;
}

const rolesOf = async (person: readonly [string, string]): Promise<StaffRole[]> => {
  const rows = await ctx.db.execute<{ role: StaffRole }>(
    sql`select role from user_roles where archived_at is null
        and user_id = ${await find.staffUser(...person)} order by role`,
  );
  return rows.map((row) => row.role);
};

const classesIn = (yearId: string) =>
  ok<SetupClassesResponse>('GET', `/setup/classes?yearId=${yearId}`);
const classNames = (list: SetupClassesResponse, level: string) =>
  list.levels.find((row) => row.name === level)?.classes.map((row) => row.name);
const classCalled = (list: SetupClassesResponse, name: string): string => {
  const found = list.levels.flatMap((level) => level.classes).find((row) => row.name === name);
  if (found === undefined) throw new Error(`No class called ${name}`);
  return found.id;
};
const levelCalled = async (name: string): Promise<Level> => {
  const { items } = await ok<LevelListResponse>('GET', '/setup/levels');
  const found = items.find((level) => level.name === name);
  if (found === undefined) throw new Error(`No level called ${name}`);
  return found;
};
const subjectCalled = async (name: string): Promise<Subject> => {
  const { items } = await ok<SubjectListResponse>('GET', '/setup/subjects');
  const found = items.find((subject) => subject.name === name);
  if (found === undefined) throw new Error(`No subject called ${name}`);
  return found;
};

describe('which year it is', () => {
  const years = [
    { startsOn: '2025-09-08' },
    { startsOn: '2026-09-07' },
    { startsOn: '2027-09-06' },
  ];
  test.each([
    ['2025-01-01', null, ['future', 'future', 'future']],
    ['2026-09-06', '2025-09-08', ['current', 'future', 'future']],
    ['2026-09-07', '2026-09-07', ['past', 'current', 'future']],
    ['2030-01-01', '2027-09-06', ['past', 'past', 'current']],
  ])('on %s the current year starts %s', (today, startsOn, states) => {
    const current = currentYearOf(years, today);
    expect(current?.startsOn ?? null).toBe(startsOn);
    expect(years.map((year) => yearState(year, current))).toEqual(states);
  });
});

describe('academic years', () => {
  const NEXT = { name: '2027/2028', startsOn: '2027-09-06', endsOn: '2028-07-21' };

  test('the list: newest first, with terms and where each year stands', async () => {
    const { items } = await ok<YearListResponse>('GET', '/setup/years');
    expect(
      items.map((year) => [year.name, year.state, year.classCount, year.terms.length]),
    ).toEqual([
      ['2026/2027', 'current', 24, 3],
      ['2025/2026', 'past', 24, 3],
    ]);
  });

  test('a year is added once, even when sent twice', async () => {
    await ok('POST', '/setup/years', { id: nextYear, ...NEXT });
    const { items } = await ok<YearListResponse>('POST', '/setup/years', { id: nextYear, ...NEXT });
    expect(items.map((year) => year.name)).toEqual(['2027/2028', '2026/2027', '2025/2026']);
    expect(items[0]?.state).toBe('future');
  });

  test('two years cannot share a name or a day', async () => {
    const id = uuidv7();
    await refused('already_exists', 'POST', '/setup/years', {
      id,
      name: '2027/2028',
      startsOn: '2029-09-06',
      endsOn: '2030-07-21',
    });
    const message = await refused('dates_overlap', 'POST', '/setup/years', {
      id,
      name: '2028/2029',
      startsOn: '2028-07-21',
      endsOn: '2029-07-21',
    });
    expect(message).toContain('2027/2028, which runs from 06/09/2027 to 21/07/2028');
  });

  test('a year that has begun cannot be moved into the future', async () => {
    await refused('year_started', 'PATCH', `/setup/years/${thisYear}`, {
      name: '2026/2027',
      startsOn: '2026-11-01',
      endsOn: '2027-07-23',
    });
  });

  test('a year cannot shrink past its terms', async () => {
    const message = await refused('term_outside_year', 'PATCH', `/setup/years/${thisYear}`, {
      name: '2026/2027',
      startsOn: '2026-09-07',
      endsOn: '2027-07-01',
    });
    expect(message).toContain('Term 3 runs from 26/04/2027 to 23/07/2027');
  });

  test('a year with classes stays; an empty one can go and come back with its terms', async () => {
    await refused('in_use', 'POST', `/setup/years/${thisYear}/archive`);
    const term = {
      startsOn: '2027-09-06',
      endsOn: '2027-12-16',
      midTermBreakStartsOn: '2027-10-21',
      midTermBreakEndsOn: '2027-10-25',
    };
    await ok('PUT', `/setup/years/${nextYear}/terms/1`, term);
    const gone = await ok<YearListResponse>('POST', `/setup/years/${nextYear}/archive`);
    expect(gone.items.map((year) => year.name)).toEqual(['2026/2027', '2025/2026']);
    await refused('not_found', 'PUT', `/setup/years/${nextYear}/terms/2`, term);
    const back = await ok<YearListResponse>('POST', `/setup/years/${nextYear}/restore`);
    expect(back.items[0]?.terms).toMatchObject([{ number: 1, ...term }]);
  });

  test.each([
    {
      name: 'outside the year',
      number: 2,
      dates: ['2028-05-01', '2028-08-01'],
      code: 'term_outside_year',
      says: 'inside 2027/2028: 06/09/2027 to 21/07/2028',
    },
    {
      name: 'over the term before it',
      number: 2,
      dates: ['2027-12-16', '2028-03-30'],
      code: 'dates_overlap',
      says: 'Term 2 must start after Term 1 ends (16/12/2027)',
    },
  ])('a term $name is refused', async ({ number, dates, code, says }) => {
    const message = await refused(code, 'PUT', `/setup/years/${nextYear}/terms/${number}`, {
      startsOn: dates[0],
      endsOn: dates[1],
      midTermBreakStartsOn: null,
      midTermBreakEndsOn: null,
    });
    expect(message).toContain(says);
  });

  test('terms keep their order, and a removed one can be set again', async () => {
    const break_ = { midTermBreakStartsOn: null, midTermBreakEndsOn: null };
    await ok('PUT', `/setup/years/${nextYear}/terms/2`, {
      startsOn: '2028-01-10',
      endsOn: '2028-03-30',
      ...break_,
    });
    const message = await refused('dates_overlap', 'PUT', `/setup/years/${nextYear}/terms/1`, {
      startsOn: '2027-09-06',
      endsOn: '2028-01-10',
      ...break_,
    });
    expect(message).toContain('Term 1 must end before Term 2 starts (10/01/2028)');
    const fewer = await ok<YearListResponse>('POST', `/setup/years/${nextYear}/terms/2/archive`);
    expect(fewer.items[0]?.terms.map((term) => term.number)).toEqual([1]);
    const again = await ok<YearListResponse>('PUT', `/setup/years/${nextYear}/terms/2`, {
      startsOn: '2028-01-11',
      endsOn: '2028-03-30',
      ...break_,
    });
    expect(again.items[0]?.terms.map((term) => term.startsOn)).toEqual([
      '2027-09-06',
      '2028-01-11',
    ]);
  });
});

describe('classes', () => {
  test('a new class takes the subjects its level took last time', async () => {
    const level = await levelCalled('Basic 4');
    const list = await ok<SetupClassesResponse>('POST', '/setup/classes', {
      id: uuidv7(),
      academicYearId: nextYear,
      levelId: level.id,
      stream: 'a',
    });
    expect(classNames(list, 'Basic 4')).toEqual(['Basic 4A']);
    const row = list.levels.find((item) => item.id === level.id)?.classes[0];
    // Basic 4 takes 12 subjects (11 in primary, plus French), and nobody teaches them yet.
    expect(row).toMatchObject({ studentCount: 0, subjectCount: 12, subjectsWithoutTeacher: 12 });
  });

  test('this year’s list shows students and teachers', async () => {
    const list = await classesIn(thisYear);
    const row = list.levels.flatMap((level) => level.classes).find((c) => c.name === 'Basic 4A');
    expect(row).toMatchObject({
      studentCount: 35,
      formTeacherName: 'Kofi Darkwa',
      subjectsWithoutTeacher: 0,
    });
  });

  test('a level has one class, or classes with letters, never both', async () => {
    const jhs2 = await levelCalled('JHS 2');
    const add = (stream: string | null) => ({
      id: uuidv7(),
      academicYearId: nextYear,
      levelId: jhs2.id,
      stream,
    });
    const first = add(null);
    await ok('POST', '/setup/classes', first);
    await ok('POST', '/setup/classes', first); // sent twice
    await refused('already_exists', 'POST', '/setup/classes', add(null));
    const message = await refused('class_needs_letter', 'POST', '/setup/classes', add('B'));
    expect(message).toContain('for example JHS 2A');

    await ok('PATCH', `/setup/classes/${first.id}`, { stream: 'A' });
    const list = await ok<SetupClassesResponse>('POST', '/setup/classes', add('B'));
    expect(classNames(list, 'JHS 2')).toEqual(['JHS 2A', 'JHS 2B']);
    await refused('class_needs_letter', 'PATCH', `/setup/classes/${first.id}`, { stream: null });
    await refused('already_exists', 'PATCH', `/setup/classes/${first.id}`, { stream: 'B' });
  });

  test('a class with students stays', async () => {
    const id = classCalled(await classesIn(thisYear), 'Basic 4A');
    const message = await refused('in_use', 'POST', `/setup/classes/${id}/archive`);
    expect(message).toBe('Basic 4A has students, so it can’t be removed.');
  });

  test('a removed class keeps its name, and adding it again brings the same one back', async () => {
    const list = await classesIn(nextYear);
    const a = classCalled(list, 'JHS 2A');
    const b = classCalled(list, 'JHS 2B');
    const gone = await ok<SetupClassesResponse>('POST', `/setup/classes/${b}/archive`);
    expect(classNames(gone, 'JHS 2')).toEqual(['JHS 2A']);
    const message = await refused('removed_class', 'PATCH', `/setup/classes/${a}`, {
      stream: 'B',
    });
    expect(message).toContain('JHS 2B was removed earlier');

    const back = await ok<SetupClassesResponse>('POST', '/setup/classes', {
      id: uuidv7(),
      academicYearId: nextYear,
      levelId: (await levelCalled('JHS 2')).id,
      stream: 'B',
    });
    expect(classCalled(back, 'JHS 2B')).toBe(b);
  });

  test('a finished year stays as it was', async () => {
    const id = classCalled(await classesIn(lastYear), 'Basic 4A');
    await refused('past_year', 'PATCH', `/setup/classes/${id}`, { stream: 'C' });
    await refused('past_year', 'PUT', `/setup/classes/${id}/form-teacher`, { staffId: null });
    await refused('past_year', 'POST', '/setup/classes', {
      id: uuidv7(),
      academicYearId: lastYear,
      levelId: (await levelCalled('Basic 4')).id,
      stream: 'C',
    });
  });
});

describe('levels', () => {
  const shs = { id: uuidv7(), code: 'shs1', name: 'SHS 1', stage: 'jhs' };

  test('a new level goes last, and names and codes are never shared', async () => {
    const { items } = await ok<LevelListResponse>('POST', '/setup/levels', shs);
    expect(items.at(-1)).toMatchObject({ code: 'SHS1', name: 'SHS 1', classCount: 0 });
    const other = { id: uuidv7(), code: 'X', name: 'X', stage: 'jhs' };
    await refused('already_exists', 'POST', '/setup/levels', { ...other, name: 'shs 1' });
    await refused('already_exists', 'POST', '/setup/levels', { ...other, code: 'b4' });
  });

  test('the order can be changed, as long as nothing is missing', async () => {
    const before = (await ok<LevelListResponse>('GET', '/setup/levels')).items.map((l) => l.id);
    const moved = [...before.slice(-1), ...before.slice(0, -1)];
    const after = await ok<LevelListResponse>('PUT', '/setup/levels/order', { ids: moved });
    expect(after.items.map((level) => level.id)).toEqual(moved);
    await refused('levels_changed', 'PUT', '/setup/levels/order', { ids: moved.slice(1) });
    await refused('levels_changed', 'PUT', '/setup/levels/order', {
      ids: [...moved.slice(1), moved[1]],
    });
    await ok('PUT', '/setup/levels/order', { ids: before });
  });

  test('renaming a level renames its classes from this year on', async () => {
    const level = await levelCalled('Basic 4');
    const body = { code: level.code, stage: level.stage };
    await ok('PATCH', `/setup/levels/${level.id}`, { ...body, name: 'Primary 4' });
    expect(classNames(await classesIn(thisYear), 'Primary 4')).toEqual([
      'Primary 4A',
      'Primary 4B',
    ]);
    expect(classNames(await classesIn(nextYear), 'Primary 4')).toEqual(['Primary 4A']);
    expect(classNames(await classesIn(lastYear), 'Primary 4')).toEqual(['Basic 4A', 'Basic 4B']);
    await ok('PATCH', `/setup/levels/${level.id}`, { ...body, name: 'Basic 4' });
  });

  test('only a level with no classes can go, and undo puts it back in its place', async () => {
    await refused('in_use', 'POST', `/setup/levels/${(await levelCalled('Basic 4')).id}/archive`);
    const before = await ok<LevelListResponse>('GET', '/setup/levels');
    const gone = await ok<LevelListResponse>('POST', `/setup/levels/${shs.id}/archive`);
    expect(gone.items).toHaveLength(before.items.length - 1);
    expect(await ok('POST', `/setup/levels/${shs.id}/restore`)).toEqual(before);
  });
});

describe('subjects', () => {
  const chess = { id: uuidv7(), code: 'CHESS', name: 'Chess', electiveGroup: null };

  test('added once, and never under a name already used', async () => {
    await ok('POST', '/setup/subjects', chess);
    await ok('POST', '/setup/subjects', chess);
    expect(await subjectCalled('Chess')).toMatchObject({ code: 'CHESS', classCount: 0 });
    await refused('already_exists', 'POST', '/setup/subjects', {
      ...chess,
      id: uuidv7(),
      name: 'chess ',
      code: 'CH',
    });
  });

  test('a level’s subjects reach every class at that level', async () => {
    const level = await levelCalled('Basic 4');
    const before = (await classesIn(thisYear)).levels.find((row) => row.id === level.id);
    const subjectIds = [...(before?.subjectIds ?? []), chess.id];
    const list = await ok<SetupClassesResponse>('PUT', `/setup/levels/${level.id}/subjects`, {
      academicYearId: thisYear,
      subjectIds,
    });
    const after = list.levels.find((row) => row.id === level.id);
    expect(after?.classes.map((row) => [row.subjectCount, row.subjectsWithoutTeacher])).toEqual([
      [13, 1],
      [13, 1],
    ]);
    expect(await subjectCalled('Chess')).toMatchObject({ classCount: 2 });
    await refused('in_use', 'POST', `/setup/subjects/${chess.id}/archive`);

    // Off again, then on again: the class's old row comes back.
    for (const ids of [before?.subjectIds, subjectIds, before?.subjectIds]) {
      await ok('PUT', `/setup/levels/${level.id}/subjects`, {
        academicYearId: thisYear,
        subjectIds: ids,
      });
    }
    await ok('POST', `/setup/subjects/${chess.id}/archive`);
    await ok('POST', `/setup/subjects/${chess.id}/restore`);
  });

  test('a subject someone teaches, or a language students chose, stays', async () => {
    const level = await levelCalled('Basic 5');
    const url = `/setup/levels/${level.id}/subjects`;
    const list = await classesIn(thisYear);
    const all = list.levels.find((row) => row.id === level.id)?.subjectIds ?? [];
    const without = async (name: string) => {
      const { id } = await subjectCalled(name);
      return { academicYearId: thisYear, subjectIds: all.filter((other) => other !== id) };
    };
    expect(await refused('in_use', 'PUT', url, await without('Mathematics'))).toBe(
      'Someone still teaches Mathematics in Basic 5A. Take them off it first.',
    );

    const twi = await subjectCalled('Ghanaian Language (Twi)');
    for (const name of ['Basic 5A', 'Basic 5B']) {
      await ok('PUT', `/setup/classes/${classCalled(list, name)}/teachers`, {
        subjects: [{ subjectId: twi.id, staffIds: [] }],
      });
    }
    expect(await refused('in_use', 'PUT', url, await without(twi.name))).toBe(
      `Some students in Basic 5A take ${twi.name}, so it can’t be taken off.`,
    );
  });

  test('a level with no classes that year has nowhere to put subjects', async () => {
    const level = await levelCalled('Creche');
    await refused('no_classes', 'PUT', `/setup/levels/${level.id}/subjects`, {
      academicYearId: nextYear,
      subjectIds: [],
    });
  });
});

describe('teacher roles', () => {
  test.each([
    { form: [], taught: [], roles: [] },
    { form: ['a'], taught: [], roles: ['class_teacher'] },
    { form: ['a'], taught: ['a'], roles: ['class_teacher'] },
    { form: ['a'], taught: ['a', 'b'], roles: ['class_teacher', 'subject_teacher'] },
    { form: [], taught: ['b'], roles: ['subject_teacher'] },
  ])('form teacher of $form, teaching $taught → $roles', ({ form, taught, roles }) => {
    expect(teacherRolesFor(new Set(form), taught)).toEqual(roles);
  });

  test('the rule agrees with every teacher in the seed school', async () => {
    const roles = () =>
      ctx.db.execute(sql`select id, user_id, role, archived_at from user_roles order by id`);
    const before = await roles();
    const userId = await find.userWithOnlyRole('head');
    const schoolId = await one(sql`select id from schools`);
    // Twi in Basic 5 lost its teacher above, which may change only that teacher's roles.
    const staff = await ctx.db.execute<{ id: string }>(
      sql`select id from staff where surname <> 'Sakyi'`,
    );
    await withActor(ctx.db, { userId }, (tx) =>
      syncTeacherRoles(
        tx,
        { userId, schoolId } as AuthUser,
        staff.map((row) => row.id),
        '2026-10-15',
      ),
    );
    expect(await roles()).toEqual(before);
  });

  test('becoming form teacher makes a class teacher, and stepping down undoes it', async () => {
    const list = await classesIn(thisYear);
    const basic4a = classCalled(list, 'Basic 4A');
    const url = `/setup/classes/${basic4a}/form-teacher`;
    const [kwesi, kofi] = [await find.staff(...KWESI), await find.staff(...KOFI)];
    expect([await rolesOf(KWESI), await rolesOf(KOFI)]).toEqual([
      ['subject_teacher'],
      ['class_teacher'],
    ]);

    const changed = await ok<SetupClassDetail>('PUT', url, { staffId: kwesi });
    expect(changed.formTeacher).toMatchObject({ firstName: 'Kwesi', surname: 'Anan' });
    // Kofi still teaches in Basic 4A, which is no longer his own form class.
    expect([await rolesOf(KWESI), await rolesOf(KOFI)]).toEqual([
      ['class_teacher', 'subject_teacher'],
      ['subject_teacher'],
    ]);
    const me = await ctx.app.inject({
      method: 'GET',
      url: '/me',
      headers: bearer(await signToken(await find.staffUser(...KWESI))),
    });
    expect(me.json<Me>().formClasses.map((row) => row.name)).toEqual(['Basic 4A']);

    await ok('PUT', url, { staffId: kofi });
    expect([await rolesOf(KWESI), await rolesOf(KOFI)]).toEqual([
      ['subject_teacher'],
      ['class_teacher'],
    ]);
  });

  test('next year’s class counts already, and not once it is removed', async () => {
    const id = classCalled(await classesIn(nextYear), 'JHS 2A');
    await ok('PUT', `/setup/classes/${id}/form-teacher`, { staffId: await find.staff(...KWESI) });
    expect(await rolesOf(KWESI)).toEqual(['class_teacher', 'subject_teacher']);
    await ok('POST', `/setup/classes/${id}/archive`);
    expect(await rolesOf(KWESI)).toEqual(['subject_teacher']);
    await ok('POST', `/setup/classes/${id}/restore`);
    expect(await rolesOf(KWESI)).toEqual(['class_teacher', 'subject_teacher']);
    await ok('PUT', `/setup/classes/${id}/form-teacher`, { staffId: null });
  });

  test('setting who teaches some subjects leaves the others alone', async () => {
    const list = await classesIn(thisYear);
    const id = classCalled(list, 'Basic 4A');
    const kwesi = await find.staff(...KWESI);
    const french = await subjectCalled('French');
    const before = await ok<SetupClassDetail>('GET', `/setup/classes/${id}`);
    const frenchBefore = before.subjects.find((row) => row.subjectId === french.id);
    const body = {
      subjects: [{ subjectId: french.id, staffIds: [kwesi] }],
    };
    await ok('PUT', `/setup/classes/${id}/teachers`, body);
    const after = await ok<SetupClassDetail>('PUT', `/setup/classes/${id}/teachers`, body);
    expect(after.subjects.find((row) => row.subjectId === french.id)?.teachers).toEqual([
      { staffId: kwesi, firstName: 'Kwesi', surname: 'Anan' },
    ]);
    const others = (detail: SetupClassDetail) =>
      detail.subjects.filter((row) => row.subjectId !== french.id);
    expect(others(after)).toEqual(others(before));

    await ok('PUT', `/setup/classes/${id}/teachers`, {
      subjects: [
        {
          subjectId: french.id,
          staffIds: frenchBefore?.teachers.map((teacher) => teacher.staffId) ?? [],
        },
      ],
    });
    expect(await ok('GET', `/setup/classes/${id}`)).toEqual(before);
  });

  test('only subjects the class takes, and only real staff', async () => {
    const id = classCalled(await classesIn(thisYear), 'Basic 4A');
    const url = `/setup/classes/${id}/teachers`;
    const literacy = await subjectCalled('Literacy');
    const french = await subjectCalled('French');
    await refused('not_found', 'PUT', url, {
      subjects: [{ subjectId: literacy.id, staffIds: [] }],
    });
    await refused('not_found', 'PUT', url, {
      subjects: [{ subjectId: french.id, staffIds: [uuidv7()] }],
    });
    await refused('not_found', 'PUT', `/setup/classes/${id}/form-teacher`, { staffId: uuidv7() });
  });

  test('role and teacher changes are in the audit log under the person who made them', async () => {
    const [row] = await ctx.db.execute<{ tables: string[] }>(
      sql`select array_agg(distinct table_name order by table_name) as tables from audit_log
          where actor_user_id = ${await find.userWithOnlyRole('head')}`,
    );
    expect(row?.tables).toEqual(['classes', 'staff_assignments', 'user_roles']);
  });
});

test('two people adding the same class at once make one class', async () => {
  const levelId = (await levelCalled('Basic 6')).id;
  const add = () =>
    send('POST', '/setup/classes', {
      id: uuidv7(),
      academicYearId: nextYear,
      levelId,
      stream: 'A',
    });
  const results = await Promise.all([add(), add(), add()]);
  expect(results.map((res) => res.statusCode).sort()).toEqual([200, 409, 409]);
  expect(classNames(await classesIn(nextYear), 'Basic 6')).toEqual(['Basic 6A']);
});
