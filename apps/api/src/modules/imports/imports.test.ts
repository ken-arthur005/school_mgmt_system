import type {
  ErrorResponse,
  ImportCheck,
  ImportJob,
  ImportUploadResponse,
} from '@school-mgmt/shared';
import { sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest';
import * as XLSX from 'xlsx';
import { importSample, sampleFile } from '../../scripts/import-sample';
import { EMPTY_TEST_DATABASE, IMPORT_TEST_DATABASE } from '../../test/constants';
import { bearer, lookup, signToken, startTestApp, type TestContext } from '../../test/helpers';

// "Today" is 15/10/2026. Each half has a database of its own: one with the usual seed, one with
// nobody enrolled.

function client(ctx: TestContext, token: string) {
  const call = async (method: 'GET' | 'POST' | 'PUT', url: string, payload?: object | Buffer) =>
    ctx.app.inject({
      method,
      url,
      headers: {
        ...bearer(token),
        ...(Buffer.isBuffer(payload) ? { 'content-type': 'application/octet-stream' } : {}),
      },
      ...(payload === undefined ? {} : { payload }),
    });
  const ok = async <T>(...args: Parameters<typeof call>) => {
    const res = await call(...args);
    expect(res.json()).not.toHaveProperty('error');
    return res.json<T>();
  };
  const refused = async (status: number, code: string, ...args: Parameters<typeof call>) => {
    const res = await call(...args);
    expect([res.statusCode, res.json<ErrorResponse>().error.code]).toEqual([status, code]);
  };
  const upload = async (file: Buffer, replaces?: string) => {
    const query = replaces === undefined ? '' : `?replaces=${replaces}`;
    const answer = await ok<ImportUploadResponse>('POST', `/imports${query}`, file);
    if (answer.kind !== 'job') throw new Error('Asked which sheet');
    return answer.job;
  };
  const check = (job: ImportJob) => ok<ImportCheck>('GET', `/imports/${job.id}/check`);
  const change = (job: ImportJob, what: string, body: object) =>
    ok<ImportJob>('PUT', `/imports/${job.id}/${what}`, body);
  const run = async (job: ImportJob) => {
    const { fingerprint } = await check(job);
    return ok<ImportJob>('POST', `/imports/${job.id}/run`, { fingerprint });
  };
  return { call, ok, refused, upload, check, change, run };
}
type Client = ReturnType<typeof client>;

const HEADINGS = [
  'Admission no',
  'Surname',
  'First name',
  'Sex',
  'DOB',
  'Class',
  'Guardian',
  'Phone',
];
type Row = (string | number | null)[];
function file(rows: Row[], headings: string[] = HEADINGS): Buffer {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([headings, ...rows]), 'Students');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

describe('importing into a school with students', () => {
  let ctx: TestContext;
  let api: Client;
  beforeAll(async () => {
    ctx = await startTestApp(IMPORT_TEST_DATABASE);
    api = client(ctx, await signToken(await lookup(ctx.db).userWithOnlyRole('admin')));
  });
  afterAll(async () => {
    await ctx.close();
  });
  afterEach(async () => {
    const { job } = await api.ok<{ job: ImportJob | null }>('GET', '/imports/draft');
    if (job !== null) await api.ok('POST', `/imports/${job.id}/discard`);
  });

  const one = async <T extends Record<string, unknown>>(query: ReturnType<typeof sql>) => {
    const [row] = await ctx.db.execute<T>(query);
    if (row === undefined) throw new Error('Nothing found');
    return row;
  };
  const totals = () =>
    one<Record<string, number>>(
      sql`select (select count(*)::int from students) as students,
                 (select count(*)::int from guardians) as guardians,
                 (select count(*)::int from enrolments) as enrolments,
                 (select count(*)::int from families) as families`,
    );
  /** A student in the seed with a full date of birth and a main contact. */
  const onFile = () =>
    one<{
      id: string;
      admission_number: string;
      surname: string;
      first_name: string;
      other_names: string | null;
      date_of_birth: string;
      class: string;
      guardian: string;
      guardian_id: string;
      phone: string;
      family_id: string | null;
    }>(
      sql`select s.id, s.admission_number, s.surname, s.first_name, s.other_names, s.family_id,
                 s.date_of_birth::text, c.name as class, g.id as guardian_id,
                 g.first_name || ' ' || g.surname as guardian,
                 '0' || substring(g.primary_phone from 5) as phone
          from students s
          join enrolments e on e.student_id = s.id and e.status = 'active'
          join classes c on c.id = e.class_id
          join academic_years y on y.id = e.academic_year_id and y.name = '2026/2027'
          join student_guardians sg on sg.student_id = s.id and sg.is_main_contact
          join guardians g on g.id = sg.guardian_id
          where s.first_name = 'Kwame' and s.surname = 'Asamoah'`,
    );
  let made = 0;
  const phone = () => `02455${String(50_000 + (made += 1))}`;

  test('problems stop it; fixing the file and sending it again carries on', async () => {
    const good: Row = [null, 'Zigah', 'Ato', 'M', '05/03/2016', 'Basic 4A', 'Efua Zigah', phone()];
    const bad: Row = [null, 'Zigah', 'Esi', null, '05/03/2018', 'Lower 9', 'Efua Zigah', '12'];
    const job = await api.upload(file([good, bad]));
    expect(job).toMatchObject({ status: 'draft', rowCount: 2, yearName: '2026/2027' });
    const check = await api.check(job);
    expect(check).toMatchObject({
      ready: false,
      missingColumns: [],
      unknownClasses: [{ name: 'Lower 9', rows: 1 }],
      problems: [{ rowNumber: 3, name: 'Esi Zigah' }],
    });
    expect(check.problems[0]?.problems).toHaveLength(2);
    const before = await totals();
    await api.refused(409, 'not_ready', 'POST', `/imports/${job.id}/run`, {
      fingerprint: check.fingerprint,
    });
    expect(await totals()).toEqual(before);

    // A second person can't start another import over this one.
    await api.refused(409, 'draft_exists', 'POST', '/imports', file([good]));

    const fixed: Row = [
      null,
      'Zigah',
      'Esi',
      'F',
      '05/03/2018',
      'KG 2B',
      'Efua Zigah',
      good[7] ?? '',
    ];
    const again = await api.upload(file([good, fixed]), job.id);
    expect(again.id).toBe(job.id);
    expect(await api.check(again)).toMatchObject({
      ready: true,
      guardians: [{ answer: 'same' }],
      families: [{ name: 'Zigah family', answer: 'same' }],
      toAdd: { students: 2, guardians: 1 },
    });
    await api.change(job, 'consent', { confirmed: true });
    expect(await api.run(job)).toMatchObject({
      status: 'imported',
      counts: { added: 2, existing: 0, leftOut: 0 },
      // Nothing of the file is kept.
      headings: [],
      samples: [],
    });
    const after = await totals();
    expect(after).toEqual({
      students: (before.students ?? 0) + 2,
      guardians: (before.guardians ?? 0) + 1,
      enrolments: (before.enrolments ?? 0) + 2,
      families: (before.families ?? 0) + 1,
    });
    const saved = await one(
      sql`select s.admission_number, s.admitted_on, e.enrolled_on::text, sg.is_main_contact,
                 sg.whatsapp_opt_in, sg.relationship, g.whatsapp_phone = g.primary_phone as whatsapp,
                 (select count(*)::int from audit_log a where a.row_id = s.id) as audited
          from students s join enrolments e on e.student_id = s.id
          join student_guardians sg on sg.student_id = s.id join guardians g on g.id = sg.guardian_id
          where s.first_name = 'Ato' and s.surname = 'Zigah'`,
    );
    expect(saved).toMatchObject({
      admission_number: expect.stringMatching(/^2026\/\d{4}$/) as string,
      admitted_on: null,
      enrolled_on: '2026-09-07',
      is_main_contact: true,
      whatsapp_opt_in: true,
      relationship: 'guardian',
      whatsapp: true,
      audited: 1,
    });
    const left = await one(
      sql`select count(*) filter (where cells is not null)::int as kept from import_rows
          where job_id = ${job.id}`,
    );
    expect(left.kept).toBe(0);

    // Pressed twice: the first answer again, and nobody new.
    expect(
      await api.ok<ImportJob>('POST', `/imports/${job.id}/run`, { fingerprint: 'anything' }),
    ).toMatchObject({ counts: { added: 2 } });
    // The same list another day: nobody new, though there are no admission numbers in it.
    const later = await api.upload(file([good, fixed]));
    expect(await api.check(later)).toMatchObject({ ready: true, toAdd: { students: 0 } });
    expect(await api.run(later)).toMatchObject({ counts: { added: 0, existing: 2 } });
    expect(await totals()).toEqual(after);
  });

  test('students on file are recognised; what differs is only listed', async () => {
    const kwame = await onFile();
    const names = [kwame.surname, `${kwame.first_name} ${kwame.other_names ?? ''}`.trim()];
    const before = await totals();
    const job = await api.upload(
      file([
        [kwame.admission_number, ...names, 'M', null, 'JHS 1', 'Efua Nobody', '0245559999'],
        // Someone else's number.
        [kwame.admission_number, 'Zigah', 'Papa', 'M', null, 'JHS 1', 'Efua Zigah', phone()],
      ]),
    );
    const check = await api.check(job);
    expect(check.existing).toEqual([
      {
        rowNumber: 2,
        name: expect.any(String) as string,
        studentId: kwame.id,
        differences: [
          { field: 'className', inFile: 'JHS 1', onFile: kwame.class },
          { field: 'phone', inFile: '+233245559999', onFile: '' },
        ],
      },
    ]);
    expect(check.problems).toMatchObject([{ rowNumber: 3 }]);
    await api.change(job, 'left-out', { rowNumbers: [3], leftOut: true });
    expect(await api.run(job)).toMatchObject({ counts: { added: 0, existing: 1, leftOut: 1 } });
    expect(await totals()).toEqual(before);
    expect(await onFile()).toEqual(kwame);
  });

  test('the same name with another date of birth is always asked', async () => {
    const kwame = await onFile();
    const names = [kwame.surname, `${kwame.first_name} ${kwame.other_names ?? ''}`.trim()];
    const job = await api.upload(
      file([[null, ...names, 'M', '01/02/2013', 'JHS 1', 'Efua Nobody', phone()]]),
    );
    const check = await api.check(job);
    expect(check).toMatchObject({ ready: false, problems: [] });
    expect(check.students).toMatchObject([
      { a: { rowNumber: 2 }, b: { studentId: kwame.id }, answer: null },
    ]);
    const answer = (value: string) =>
      api.change(job, 'decisions', {
        decisions: [{ kind: 'student', key: check.students[0]?.key, answer: value }],
      });
    await answer('same');
    expect(await api.check(job)).toMatchObject({
      ready: true,
      existing: [{ studentId: kwame.id }],
      toAdd: { students: 0 },
    });
    await answer('separate');
    expect(await api.check(job)).toMatchObject({ ready: true, toAdd: { students: 1 } });
  });

  test('a new child joins a parent and a family on file, without changing the parent', async () => {
    const kwame = await onFile();
    const before = await totals();
    const job = await api.upload(
      file([[null, kwame.surname, 'Papa', 'M', null, 'KG 1A', kwame.guardian, kwame.phone]]),
    );
    const check = await api.check(job);
    expect(check).toMatchObject({
      ready: true,
      guardians: [{ b: { rowNumber: null }, answer: 'same' }],
      toAdd: { students: 1, guardians: 0 },
    });
    expect(check.families).toHaveLength(1);
    await api.run(job);
    const after = await totals();
    expect([after.guardians, after.students]).toEqual([
      before.guardians,
      (before.students ?? 0) + 1,
    ]);
    const papa = await one(
      sql`select s.family_id, sg.guardian_id, sg.whatsapp_opt_in from students s
          join student_guardians sg on sg.student_id = s.id
          where s.first_name = 'Papa' and s.surname = ${kwame.surname}`,
    );
    expect(papa).toEqual({
      family_id: kwame.family_id,
      guardian_id: kwame.guardian_id,
      // Nobody ticked that the parents agreed.
      whatsapp_opt_in: false,
    });
  });

  test('a shared phone with another name stays two people unless the office says so', async () => {
    const shared = phone();
    const job = await api.upload(
      file([
        [null, 'Tagoe', 'Ato', 'M', null, 'KG 1A', 'Naa Tagoe', shared],
        [null, 'Tagoe', 'Esi', 'F', null, 'KG 1B', 'Nii Tagoe', shared],
      ]),
    );
    const check = await api.check(job);
    expect(check).toMatchObject({ guardians: [{ answer: 'separate' }], families: [] });
    expect(check.toAdd.guardians).toBe(2);
    await api.change(job, 'decisions', {
      decisions: [{ kind: 'guardian', key: check.guardians[0]?.key, answer: 'same' }],
    });
    expect(await api.check(job)).toMatchObject({ toAdd: { guardians: 1 }, families: [{}] });
  });

  test('the same child twice in the sheet, without dates: asked, then added once', async () => {
    const child = (parent: string): Row => [
      null,
      'Zormelo',
      'Ato',
      'M',
      null,
      'KG 1A',
      parent,
      phone(),
    ];
    const job = await api.upload(file([child('Naa Zormelo'), child('Nii Zormelo')]));
    const { students } = await api.check(job);
    expect(students).toMatchObject([{ a: { rowNumber: 3 }, b: { rowNumber: 2 }, answer: null }]);
    await api.change(job, 'decisions', {
      decisions: [{ kind: 'student', key: students[0]?.key, answer: 'same' }],
    });
    expect(await api.check(job)).toMatchObject({
      ready: true,
      leftOut: [{ rowNumber: 3, repeat: true }],
      toAdd: { students: 1, guardians: 1 },
    });
    expect(await api.run(job)).toMatchObject({ counts: { added: 1, leftOut: 1 } });
  });

  test('a record changed since the check → look again, and nothing is saved', async () => {
    const number = '2019/7777';
    const job = await api.upload(
      file([[number, 'Lartey', 'Ato', 'M', null, 'KG 1A', 'Naa Lartey', phone()]]),
    );
    const { fingerprint } = await api.check(job);
    const other = await api.ok<{ id: string }>('POST', '/students', {
      id: '0190a0a0-0000-7000-8000-00000000b001',
      surname: 'Lartey',
      firstName: 'Ato',
      otherNames: null,
      sex: 'male',
      dateOfBirth: null,
      admittedOn: null,
      classId: (
        await one<{ id: string }>(
          sql`select c.id from classes c join academic_years y on y.id = c.academic_year_id
              where y.name = '2026/2027' and c.name = 'KG 1A'`,
        )
      ).id,
      isBoarder: false,
      guardian: {
        linkId: '0190a0a0-0000-7000-8000-00000000b002',
        relationship: 'mother',
        guardian: {
          kind: 'new',
          guardianId: '0190a0a0-0000-7000-8000-00000000b003',
          surname: 'Lartey',
          firstName: 'Aba',
          primaryPhone: phone(),
        },
      },
    });
    const before = await totals();
    await api.refused(409, 'import_changed', 'POST', `/imports/${job.id}/run`, { fingerprint });
    expect(await totals()).toEqual(before);
    expect((await api.check(job)).students).toMatchObject([{ b: { studentId: other.id } }]);
  });

  test('two people press Import at once: everyone is added once', async () => {
    const before = await totals();
    const job = await api.upload(
      file([[null, 'Bekoe', 'Ato', 'M', null, 'KG 1A', 'Naa Bekoe', phone()]]),
    );
    const { fingerprint } = await api.check(job);
    const press = () => api.ok<ImportJob>('POST', `/imports/${job.id}/run`, { fingerprint });
    const results = await Promise.all([press(), press(), press()]);
    expect(results.map((result) => result.counts?.added)).toEqual([1, 1, 1]);
    expect((await totals()).students).toBe((before.students ?? 0) + 1);
  });

  test('left-out rows and answers survive a corrected file where the rows are unchanged', async () => {
    const kwame = await onFile();
    const twin: Row = [
      null,
      kwame.surname,
      `${kwame.first_name} ${kwame.other_names ?? ''}`.trim(),
      'M',
      '01/02/2013',
      'JHS 1',
      'Efua Nobody',
      phone(),
    ];
    const skip: Row = [null, 'Nobody', 'Here', null, null, null, null, null];
    const job = await api.upload(file([twin, skip]));
    const { students } = await api.check(job);
    await api.change(job, 'decisions', {
      decisions: [{ kind: 'student', key: students[0]?.key, answer: 'separate' }],
    });
    await api.change(job, 'left-out', { rowNumbers: [3], leftOut: true });
    const fresh: Row = [null, 'Ofori', 'Ato', 'M', null, 'KG 1A', 'Naa Ofori', phone()];
    await api.upload(file([twin, fresh, skip]), job.id);
    expect(await api.check(job)).toMatchObject({
      ready: true,
      leftOut: [{ rowNumber: 4 }],
      toAdd: { students: 2 },
    });
    // The answered row changes: it is asked again.
    await api.upload(file([[...twin.slice(0, 5), 'JHS 2', ...twin.slice(6)], fresh]), job.id);
    expect(await api.check(job)).toMatchObject({ ready: false, students: [{ answer: null }] });
  });

  test('one class for a sheet without a class column; only this school’s, this year’s classes', async () => {
    const headings = ['Name', 'Sex', 'Parent', 'Contact'];
    const job = await api.upload(file([['AMPONSAH ATO', 'M', 'Naa Amponsah', phone()]], headings));
    expect((await api.check(job)).missingColumns).toEqual(['class']);
    const classId = async (year: string) =>
      (
        await one<{ id: string }>(
          sql`select c.id from classes c join academic_years y on y.id = c.academic_year_id
              where y.name = ${year} and c.name = 'KG 1A'`,
        )
      ).id;
    const url = `/imports/${job.id}/columns`;
    const { columns } = job;
    await api.refused(404, 'not_found', 'PUT', url, {
      columns,
      classId: await classId('2025/2026'),
    });
    await api.refused(400, 'validation_error', 'PUT', url, {
      columns: ['sex', 'sex', null, null],
      classId: null,
    });
    await api.ok('PUT', url, { columns, classId: await classId('2026/2027') });
    expect(await api.check(job)).toMatchObject({
      ready: true,
      toAdd: { classes: [{ name: 'KG 1A', students: 1 }] },
    });
  });

  test('file problems → 400 or 413 in plain words; a finished import can’t be changed', async () => {
    await api.refused(400, 'validation_error', 'POST', '/imports', Buffer.from([1, 0, 2]));
    const big = await api.call('POST', '/imports', Buffer.alloc(5 * 1024 * 1024 + 1, 65));
    expect(big.statusCode).toBe(413);
    const job = await api.upload(file([[null, 'A', 'B', 'M', null, 'KG 1A', 'C D', phone()]]));
    await api.ok('POST', `/imports/${job.id}/discard`);
    await api.ok('POST', `/imports/${job.id}/discard`);
    await api.refused(409, 'import_finished', 'PUT', `/imports/${job.id}/consent`, {
      confirmed: true,
    });
    await api.refused(409, 'import_finished', 'GET', `/imports/${job.id}/check`);
  });

  test('our own template can be filled in and sent', async () => {
    const res = await api.call('GET', '/imports/template');
    expect(res.headers['content-type']).toContain('spreadsheetml');
    const job = await api.upload(res.rawPayload);
    expect(job.columns).not.toContain(null);
    expect(await api.check(job)).toMatchObject({
      ready: true,
      toAdd: { students: 2, guardians: 2, boarders: 1 },
      families: [{}],
    });
  });
});

describe('a whole school from an untidy list', () => {
  let ctx: TestContext;
  let api: Client;
  beforeAll(async () => {
    ctx = await startTestApp(EMPTY_TEST_DATABASE);
    api = client(ctx, await signToken(await lookup(ctx.db).userWithOnlyRole('admin')));
  });
  afterAll(async () => {
    await ctx.close();
  });

  test('917 students: fix, match, import, and a second upload adds nobody', async () => {
    const messy = importSample({ mistakes: true });
    const job = await api.upload(sampleFile(messy.rows));
    const first = await api.check(job);
    expect(first.missingColumns).toEqual([]);
    expect(first.unknownClasses.map((item) => item.name)).toEqual(['Primary Four A']);
    // Every mistake is found, and nothing else is called one.
    expect(first.problems.map((row) => row.rowNumber)).toEqual(
      messy.mistakes.map((mistake) => mistake.rowNumber),
    );

    const fixed = sampleFile(importSample({ mistakes: false }).rows);
    await api.upload(fixed, job.id);
    const [basic4a] = await ctx.db.execute<{ id: string }>(
      sql`select c.id from classes c join academic_years y on y.id = c.academic_year_id
          where y.name = '2026/2027' and c.name = 'Basic 4A'`,
    );
    const matches = [{ name: 'PRIMARY FOUR  A', classId: basic4a?.id }];
    await api.change(job, 'classes', { matches });
    const check = await api.check(job);
    expect([check.problems, check.unknownClasses]).toEqual([[], []]);
    if (check.students.length > 0) {
      await api.change(job, 'decisions', {
        decisions: check.students.map(({ key }) => ({ kind: 'student', key, answer: 'separate' })),
      });
    }
    const done = await api.run(job);
    expect(done.counts).toEqual({ added: messy.students, existing: 0, leftOut: 0 });

    const [totals] = await ctx.db.execute(
      sql`select (select count(*)::int from students) as students,
                 (select count(distinct admission_number)::int from students) as numbers,
                 (select count(*)::int from enrolments where is_boarder) as boarders,
                 (select count(*)::int from students s where exists (
                    select 1 from student_guardians sg join guardians g on g.id = sg.guardian_id
                    where sg.student_id = s.id and sg.is_main_contact)) as with_phone`,
    );
    expect(totals).toMatchObject({
      students: messy.students,
      numbers: messy.students,
      with_phone: messy.students,
    });
    expect(totals?.boarders).toBeGreaterThan(0);

    const again = await api.upload(fixed);
    await api.change(again, 'classes', { matches });
    const second = await api.check(again);
    expect(second).toMatchObject({ ready: true, students: [], toAdd: { students: 0 } });
    expect(second.existing.flatMap((row) => row.differences)).toEqual([]);
    expect((await api.run(again)).counts).toEqual({
      added: 0,
      existing: messy.students,
      leftOut: 0,
    });
  }, 60_000);
});
