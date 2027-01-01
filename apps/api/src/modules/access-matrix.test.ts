import type { StaffRole } from '@school-mgmt/shared';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { MATRIX_TEST_DATABASE } from '../test/constants';
import {
  bearer,
  lookup,
  SEED_PASSWORD,
  signToken,
  startTestApp,
  type TestContext,
} from '../test/helpers';

// Every endpoint × every role. The people are seed fixtures:
// - class_teacher: Kofi Darkwa, form teacher of Basic 4A
// - subject_teacher: Kwesi Anan, teaches Maths and Science in Basic 5–6 only
// - housemaster: sees boarders (JHS 3) only
// The target student is Kwame Asamoah (Basic 4A, not a boarder); the target guardian is his
// mother, Akosua Asamoah. Changes to links, families and notes are made to Nana Wiredu (Basic 3A)
// and Akua Dapaah, whom no other API test relies on. Every write here can be repeated: calls run
// in the order listed, once per role.

type Who = StaffRole;
const WHO: readonly Who[] = [
  'owner',
  'head',
  'admin',
  'bursar',
  'class_teacher',
  'subject_teacher',
  'housemaster',
  'system_admin',
];

let ctx: TestContext;
const tokens = new Map<Who, string>();
let kwameId: string;
let akosuaId: string;
let amaId: string;
let nanaId: string;
let akuaId: string;
let abenaKuffourId: string;
let kofiStaffId: string;
let asamoahFamilyId: string;
/** Someone with a login who isn't one of the eight callers. */
let otherStaffId: string;
let levelIds: string[];
let basic4aId: string;

const NEW_NOTE_ID = '0190a0a0-0000-7000-8000-00000000a001';
const NEW_LINK_ID = '0190a0a0-0000-7000-8000-00000000a002';
const NEW_FAMILY_ID = '0190a0a0-0000-7000-8000-00000000a003';
// Registered by every role in turn, then signed out remotely (so it comes after both).
const MATRIX_DEVICE_ID = '0190a0a0-0000-7000-8000-00000000a004';
// Setup changes are made to a year far ahead, so they touch nobody's classes.
const NEW_YEAR_ID = '0190a0a0-0000-7000-8000-00000000a006';
const NEW_LEVEL_ID = '0190a0a0-0000-7000-8000-00000000a007';
const NEW_SUBJECT_ID = '0190a0a0-0000-7000-8000-00000000a008';
const NEW_CLASS_ID = '0190a0a0-0000-7000-8000-00000000a009';
const NEW_YEAR = { name: '2040/2041', startsOn: '2040-09-03', endsOn: '2041-07-19' };
const NEW_TERM = {
  startsOn: '2040-09-03',
  endsOn: '2040-12-14',
  midTermBreakStartsOn: null,
  midTermBreakEndsOn: null,
};
const NEW_LEVEL = { code: 'SHS1', name: 'SHS 1', stage: 'jhs' };
const NEW_SUBJECT = { code: 'CHESS', name: 'Chess', electiveGroup: null };
const NEW_STAFF_ID = '0190a0a0-0000-7000-8000-00000000a00a';
const NEW_STAFF = {
  surname: 'Matrix',
  firstName: 'Test',
  otherNames: null,
  jobTitle: 'Teacher',
  employmentType: 'full_time',
  phone: null,
  email: null,
};
const NEW_STUDENT_ID = '0190a0a0-0000-7000-8000-00000000a00b';
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

beforeAll(async () => {
  ctx = await startTestApp(MATRIX_TEST_DATABASE);
  const find = lookup(ctx.db);
  const userIds: Record<Who, string> = {
    owner: await find.userWithOnlyRole('owner'),
    head: await find.userWithOnlyRole('head'),
    admin: await find.userWithOnlyRole('admin'),
    bursar: await find.userWithOnlyRole('bursar'),
    class_teacher: await find.staffUser('Kofi', 'Darkwa'),
    subject_teacher: await find.staffUser('Kwesi', 'Anan'),
    housemaster: await find.userWithOnlyRole('housemaster'),
    system_admin: await find.userWithOnlyRole('system_admin'),
  };
  for (const who of WHO) {
    tokens.set(who, await signToken(userIds[who]));
  }
  kwameId = await find.student('Kwame', 'Asamoah');
  akosuaId = await find.guardian('Akosua', 'Asamoah');
  amaId = await find.student('Ama', 'Asamoah');
  nanaId = await find.student('Nana', 'Wiredu');
  akuaId = await find.student('Akua', 'Dapaah');
  abenaKuffourId = await find.guardian('Abena', 'Kuffour');
  kofiStaffId = await find.staff('Kofi', 'Darkwa');
  asamoahFamilyId = await find.family('Asamoah family');
  const callers = sql.join(
    Object.values(userIds).map((id) => sql`${id}::uuid`),
    sql`, `,
  );
  const others = await ctx.db.execute<{ id: string }>(
    sql`select id from staff where user_id is not null and user_id not in (${callers})
        order by id limit 1`,
  );
  otherStaffId = others[0]?.id ?? '';
  const levels = await ctx.db.execute<{ id: string }>(
    sql`select id from levels order by sort_order`,
  );
  levelIds = levels.map((row) => row.id);
  const basic4a = await ctx.db.execute<{ id: string }>(
    sql`select c.id from classes c join academic_years y on y.id = c.academic_year_id
        where y.name = '2026/2027' and c.name = 'Basic 4A'`,
  );
  basic4aId = basic4a[0]?.id ?? '';
});

afterAll(async () => {
  await ctx.close();
});

interface Endpoint {
  name: string;
  method: 'GET' | 'POST' | 'PATCH' | 'PUT';
  url: () => string;
  /** A function when it needs ids that are only known once the tests have started. */
  body?: Record<string, unknown> | (() => Record<string, unknown>);
  /** Sent as a JPEG file instead of JSON. */
  photo?: true;
  allowed: readonly Who[];
  /** What the allowed roles get, when it isn't 200. */
  answer?: number;
  /** Roles that pass the permission check but have nothing to act on. */
  notFound?: readonly Who[];
}

function payload(endpoint: Endpoint) {
  if (endpoint.photo) return { payload: JPEG, headers: { 'content-type': 'image/jpeg' } };
  const { body } = endpoint;
  if (body === undefined) return { headers: {} };
  return { payload: typeof body === 'function' ? body() : body, headers: {} };
}

const SCHOOL_WIDE_READERS: readonly Who[] = ['owner', 'head', 'admin', 'bursar', 'system_admin'];
const EDITORS: readonly Who[] = ['owner', 'head', 'admin', 'system_admin'];

const PHOTO_EDITORS: readonly Who[] = [...EDITORS, 'class_teacher'];
/** The system admin login has no staff record, so it has no photo of its own to change. */
const NO_STAFF_RECORD: readonly Who[] = ['system_admin'];

const MANAGERS: readonly Who[] = ['owner', 'head', 'system_admin'];

/** In this order each change finds what the one before it made, for every role in turn. */
const SETUP_ENDPOINTS: readonly Endpoint[] = [
  { name: 'GET /setup/years', method: 'GET', url: () => '/setup/years', allowed: EDITORS },
  { name: 'GET /setup/levels', method: 'GET', url: () => '/setup/levels', allowed: EDITORS },
  { name: 'GET /setup/subjects', method: 'GET', url: () => '/setup/subjects', allowed: EDITORS },
  {
    name: 'POST /setup/years',
    method: 'POST',
    url: () => '/setup/years',
    body: { id: NEW_YEAR_ID, ...NEW_YEAR },
    allowed: MANAGERS,
  },
  {
    name: 'PATCH /setup/years/:id',
    method: 'PATCH',
    url: () => `/setup/years/${NEW_YEAR_ID}`,
    body: NEW_YEAR,
    allowed: MANAGERS,
  },
  {
    name: 'PUT /setup/years/:id/terms/:number',
    method: 'PUT',
    url: () => `/setup/years/${NEW_YEAR_ID}/terms/1`,
    body: NEW_TERM,
    allowed: MANAGERS,
  },
  {
    name: 'POST /setup/years/:id/terms/:number/archive',
    method: 'POST',
    url: () => `/setup/years/${NEW_YEAR_ID}/terms/1/archive`,
    allowed: MANAGERS,
  },
  {
    name: 'POST /setup/years/:id/archive',
    method: 'POST',
    url: () => `/setup/years/${NEW_YEAR_ID}/archive`,
    allowed: MANAGERS,
  },
  {
    name: 'POST /setup/years/:id/restore',
    method: 'POST',
    url: () => `/setup/years/${NEW_YEAR_ID}/restore`,
    allowed: MANAGERS,
  },
  {
    name: 'POST /setup/levels',
    method: 'POST',
    url: () => '/setup/levels',
    body: { id: NEW_LEVEL_ID, ...NEW_LEVEL },
    allowed: MANAGERS,
  },
  {
    name: 'PATCH /setup/levels/:id',
    method: 'PATCH',
    url: () => `/setup/levels/${NEW_LEVEL_ID}`,
    body: NEW_LEVEL,
    allowed: MANAGERS,
  },
  {
    name: 'PUT /setup/levels/order',
    method: 'PUT',
    url: () => '/setup/levels/order',
    body: () => ({ ids: [...levelIds, NEW_LEVEL_ID] }),
    allowed: MANAGERS,
  },
  {
    name: 'POST /setup/levels/:id/archive',
    method: 'POST',
    url: () => `/setup/levels/${NEW_LEVEL_ID}/archive`,
    allowed: MANAGERS,
  },
  {
    name: 'POST /setup/levels/:id/restore',
    method: 'POST',
    url: () => `/setup/levels/${NEW_LEVEL_ID}/restore`,
    allowed: MANAGERS,
  },
  {
    name: 'POST /setup/subjects',
    method: 'POST',
    url: () => '/setup/subjects',
    body: { id: NEW_SUBJECT_ID, ...NEW_SUBJECT },
    allowed: MANAGERS,
  },
  {
    name: 'PATCH /setup/subjects/:id',
    method: 'PATCH',
    url: () => `/setup/subjects/${NEW_SUBJECT_ID}`,
    body: NEW_SUBJECT,
    allowed: MANAGERS,
  },
  {
    name: 'POST /setup/subjects/:id/archive',
    method: 'POST',
    url: () => `/setup/subjects/${NEW_SUBJECT_ID}/archive`,
    allowed: MANAGERS,
  },
  {
    name: 'POST /setup/subjects/:id/restore',
    method: 'POST',
    url: () => `/setup/subjects/${NEW_SUBJECT_ID}/restore`,
    allowed: MANAGERS,
  },
  {
    name: 'GET /setup/classes',
    method: 'GET',
    url: () => `/setup/classes?yearId=${NEW_YEAR_ID}`,
    allowed: EDITORS,
  },
  {
    name: 'POST /setup/classes',
    method: 'POST',
    url: () => '/setup/classes',
    body: {
      id: NEW_CLASS_ID,
      academicYearId: NEW_YEAR_ID,
      levelId: NEW_LEVEL_ID,
      stream: null,
    },
    allowed: EDITORS,
  },
  {
    name: 'PATCH /setup/classes/:id',
    method: 'PATCH',
    url: () => `/setup/classes/${NEW_CLASS_ID}`,
    body: { stream: 'A' },
    allowed: EDITORS,
  },
  {
    name: 'POST /setup/classes/:id/archive',
    method: 'POST',
    url: () => `/setup/classes/${NEW_CLASS_ID}/archive`,
    allowed: EDITORS,
  },
  {
    name: 'POST /setup/classes/:id/restore',
    method: 'POST',
    url: () => `/setup/classes/${NEW_CLASS_ID}/restore`,
    allowed: EDITORS,
  },
  {
    name: 'PUT /setup/levels/:id/subjects',
    method: 'PUT',
    url: () => `/setup/levels/${NEW_LEVEL_ID}/subjects`,
    body: { academicYearId: NEW_YEAR_ID, subjectIds: [NEW_SUBJECT_ID] },
    allowed: EDITORS,
  },
  {
    name: 'GET /setup/classes/:id',
    method: 'GET',
    url: () => `/setup/classes/${NEW_CLASS_ID}`,
    allowed: EDITORS,
  },
  {
    name: 'PUT /setup/classes/:id/form-teacher',
    method: 'PUT',
    url: () => `/setup/classes/${NEW_CLASS_ID}/form-teacher`,
    body: { staffId: null },
    allowed: EDITORS,
  },
  {
    name: 'PUT /setup/classes/:id/teachers',
    method: 'PUT',
    url: () => `/setup/classes/${NEW_CLASS_ID}/teachers`,
    body: { subjects: [{ subjectId: NEW_SUBJECT_ID, staffIds: [] }] },
    allowed: EDITORS,
  },
];

const ACCOUNT_ENDPOINTS: readonly Endpoint[] = [
  {
    name: 'POST /staff',
    method: 'POST',
    url: () => '/staff',
    body: { id: NEW_STAFF_ID, ...NEW_STAFF },
    allowed: MANAGERS,
  },
  {
    name: 'PATCH /staff/:id',
    method: 'PATCH',
    url: () => `/staff/${NEW_STAFF_ID}`,
    body: NEW_STAFF,
    allowed: MANAGERS,
  },
  {
    // A login can only be given once, so this asks for one they already have.
    name: 'POST /staff/:id/login (has one)',
    method: 'POST',
    url: () => `/staff/${otherStaffId}/login`,
    body: { roles: [] },
    allowed: MANAGERS,
    answer: 409,
  },
  {
    name: 'PUT /staff/:id/login/roles',
    method: 'PUT',
    url: () => `/staff/${otherStaffId}/login/roles`,
    body: { roles: ['housemaster'] },
    allowed: MANAGERS,
  },
  {
    name: 'POST /staff/:id/login/reset-password',
    method: 'POST',
    url: () => `/staff/${otherStaffId}/login/reset-password`,
    allowed: MANAGERS,
  },
  {
    name: 'POST /staff/:id/login/off',
    method: 'POST',
    url: () => `/staff/${otherStaffId}/login/off`,
    allowed: MANAGERS,
  },
  {
    name: 'POST /staff/:id/login/on',
    method: 'POST',
    url: () => `/staff/${otherStaffId}/login/on`,
    allowed: MANAGERS,
  },
  {
    name: 'POST /me/password',
    method: 'POST',
    url: () => '/me/password',
    body: { currentPassword: SEED_PASSWORD, newPassword: 'a-new-password' },
    allowed: WHO,
  },
];

/** Each finds the student the one before it added or changed. */
const ENROLMENT_ENDPOINTS: readonly Endpoint[] = [
  {
    name: 'POST /students',
    method: 'POST',
    url: () => '/students',
    body: () => ({
      id: NEW_STUDENT_ID,
      surname: 'Matrix',
      firstName: 'Student',
      otherNames: null,
      sex: 'female',
      dateOfBirth: null,
      admittedOn: null,
      classId: basic4aId,
      isBoarder: false,
      guardian: {
        linkId: '0190a0a0-0000-7000-8000-00000000a00c',
        relationship: 'aunt',
        guardian: { kind: 'existing', guardianId: abenaKuffourId },
      },
    }),
    allowed: EDITORS,
  },
  {
    name: 'PUT /students/:id/class',
    method: 'PUT',
    url: () => `/students/${NEW_STUDENT_ID}/class`,
    body: () => ({ classId: basic4aId, isBoarder: false }),
    allowed: EDITORS,
  },
  {
    name: 'POST /students/:id/left',
    method: 'POST',
    url: () => `/students/${NEW_STUDENT_ID}/left`,
    body: { reason: 'withdrawn', leftOn: '2026-10-01' },
    allowed: EDITORS,
  },
  {
    name: 'POST /students/:id/return',
    method: 'POST',
    url: () => `/students/${NEW_STUDENT_ID}/return`,
    allowed: EDITORS,
  },
];

/** No import is under way, so the allowed roles get past the door and find nothing there. */
const importStep = (
  method: Endpoint['method'],
  step: string,
  body?: Record<string, unknown>,
): Endpoint => ({
  name: `${method} /imports/:id${step}`,
  method,
  url: () => `/imports/${NEW_STUDENT_ID}${step}`,
  ...(body === undefined ? {} : { body }),
  allowed: EDITORS,
  answer: 404,
});
const IMPORT_ENDPOINTS: readonly Endpoint[] = [
  {
    name: 'GET /imports/template',
    method: 'GET',
    url: () => '/imports/template',
    allowed: EDITORS,
  },
  { name: 'GET /imports/draft', method: 'GET', url: () => '/imports/draft', allowed: EDITORS },
  // Not a spreadsheet.
  {
    name: 'POST /imports',
    method: 'POST',
    url: () => '/imports',
    body: {},
    allowed: EDITORS,
    answer: 400,
  },
  importStep('GET', ''),
  importStep('GET', '/check'),
  importStep('PUT', '/columns', { columns: [], classId: null }),
  importStep('PUT', '/classes', { matches: [] }),
  importStep('PUT', '/left-out', { rowNumbers: [1], leftOut: true }),
  importStep('PUT', '/decisions', {
    decisions: [{ kind: 'student', key: 'x', answer: 'same' }],
  }),
  importStep('PUT', '/consent', { confirmed: true }),
  importStep('POST', '/run', { fingerprint: 'x' }),
  importStep('POST', '/discard'),
];

const ENDPOINTS: readonly Endpoint[] = [
  ...IMPORT_ENDPOINTS,
  ...ENROLMENT_ENDPOINTS,
  ...SETUP_ENDPOINTS,
  ...ACCOUNT_ENDPOINTS,
  { name: 'GET /me', method: 'GET', url: () => '/me', allowed: WHO },
  { name: 'GET /home/summary', method: 'GET', url: () => '/home/summary', allowed: WHO },
  {
    name: 'GET /classes',
    method: 'GET',
    url: () => '/classes',
    allowed: [...SCHOOL_WIDE_READERS, 'class_teacher', 'subject_teacher', 'housemaster'],
  },
  {
    name: 'POST /students/:id/medical-notes',
    method: 'POST',
    url: () => `/students/${nanaId}/medical-notes`,
    body: { id: NEW_NOTE_ID, note: 'Test note.' },
    allowed: EDITORS,
  },
  {
    name: 'POST /medical-notes/:id/archive',
    method: 'POST',
    url: () => `/medical-notes/${NEW_NOTE_ID}/archive`,
    allowed: EDITORS,
  },
  {
    name: 'POST /medical-notes/:id/restore',
    method: 'POST',
    url: () => `/medical-notes/${NEW_NOTE_ID}/restore`,
    allowed: EDITORS,
  },
  {
    name: 'POST /students/:id/guardians',
    method: 'POST',
    url: () => `/students/${nanaId}/guardians`,
    body: () => ({
      linkId: NEW_LINK_ID,
      relationship: 'aunt',
      guardian: { kind: 'existing', guardianId: abenaKuffourId },
    }),
    allowed: EDITORS,
  },
  {
    name: 'PATCH /student-guardians/:id',
    method: 'PATCH',
    url: () => `/student-guardians/${NEW_LINK_ID}`,
    body: { relationship: 'other' },
    allowed: EDITORS,
  },
  {
    name: 'POST /student-guardians/:id/restore',
    method: 'POST',
    url: () => `/student-guardians/${NEW_LINK_ID}/restore`,
    allowed: EDITORS,
  },
  {
    name: 'POST /student-guardians/:id/archive',
    method: 'POST',
    url: () => `/student-guardians/${NEW_LINK_ID}/archive`,
    allowed: EDITORS,
  },
  { name: 'GET /families', method: 'GET', url: () => '/families', allowed: SCHOOL_WIDE_READERS },
  {
    name: 'POST /families/search',
    method: 'POST',
    url: () => '/families/search',
    body: { q: 'Asamoah' },
    allowed: SCHOOL_WIDE_READERS,
  },
  {
    name: 'GET /families/:id',
    method: 'GET',
    url: () => `/families/${asamoahFamilyId}`,
    allowed: SCHOOL_WIDE_READERS,
  },
  {
    name: 'POST /families',
    method: 'POST',
    url: () => '/families',
    body: () => ({ id: NEW_FAMILY_ID, studentIds: [akuaId] }),
    allowed: EDITORS,
  },
  {
    name: 'PATCH /families/:id',
    method: 'PATCH',
    url: () => `/families/${asamoahFamilyId}`,
    body: { name: 'Asamoah family' },
    allowed: EDITORS,
  },
  {
    name: 'POST /families/:id/students',
    method: 'POST',
    url: () => `/families/${asamoahFamilyId}/students`,
    body: () => ({ studentId: kwameId }),
    allowed: EDITORS,
  },
  {
    name: 'POST /families/:id/students/:studentId/remove (not a member)',
    method: 'POST',
    url: () => `/families/${asamoahFamilyId}/students/${akuaId}/remove`,
    allowed: EDITORS,
  },
  {
    name: 'POST /students/:id/siblings',
    method: 'POST',
    url: () => `/students/${kwameId}/siblings`,
    body: () => ({ siblingId: amaId, newFamilyId: NEW_FAMILY_ID }),
    allowed: EDITORS,
  },
  { name: 'GET /staff', method: 'GET', url: () => '/staff', allowed: EDITORS },
  {
    name: 'GET /staff/:id',
    method: 'GET',
    url: () => `/staff/${kofiStaffId}`,
    allowed: EDITORS,
  },
  {
    name: 'PUT /students/:id/photo',
    method: 'PUT',
    url: () => `/students/${kwameId}/photo`,
    photo: true,
    allowed: PHOTO_EDITORS,
  },
  {
    name: 'POST /students/:id/photo/remove',
    method: 'POST',
    url: () => `/students/${kwameId}/photo/remove`,
    allowed: PHOTO_EDITORS,
  },
  {
    name: 'PUT /guardians/:id/photo',
    method: 'PUT',
    url: () => `/guardians/${akosuaId}/photo`,
    photo: true,
    allowed: PHOTO_EDITORS,
  },
  {
    name: 'POST /guardians/:id/photo/remove',
    method: 'POST',
    url: () => `/guardians/${akosuaId}/photo/remove`,
    allowed: PHOTO_EDITORS,
  },
  {
    name: 'PUT /staff/:id/photo',
    method: 'PUT',
    url: () => `/staff/${kofiStaffId}/photo`,
    photo: true,
    allowed: EDITORS,
  },
  {
    name: 'POST /staff/:id/photo/remove',
    method: 'POST',
    url: () => `/staff/${kofiStaffId}/photo/remove`,
    allowed: EDITORS,
  },
  {
    name: 'PUT /me/photo',
    method: 'PUT',
    url: () => '/me/photo',
    photo: true,
    allowed: WHO,
    notFound: NO_STAFF_RECORD,
  },
  {
    name: 'POST /me/photo/remove',
    method: 'POST',
    url: () => '/me/photo/remove',
    allowed: WHO,
    notFound: NO_STAFF_RECORD,
  },
  {
    name: 'GET /students',
    method: 'GET',
    url: () => '/students',
    allowed: [...SCHOOL_WIDE_READERS, 'class_teacher', 'subject_teacher', 'housemaster'],
  },
  {
    name: 'POST /students/search',
    method: 'POST',
    url: () => '/students/search',
    body: { q: 'Asamoah' },
    allowed: [...SCHOOL_WIDE_READERS, 'class_teacher', 'subject_teacher', 'housemaster'],
  },
  {
    name: 'GET /students/:id (Basic 4A)',
    method: 'GET',
    url: () => `/students/${kwameId}`,
    allowed: [...SCHOOL_WIDE_READERS, 'class_teacher'],
  },
  {
    name: 'PATCH /students/:id',
    method: 'PATCH',
    url: () => `/students/${kwameId}`,
    body: { religion: 'christian' },
    allowed: EDITORS,
  },
  {
    name: 'GET /guardians',
    method: 'GET',
    url: () => '/guardians',
    allowed: [...SCHOOL_WIDE_READERS, 'class_teacher', 'housemaster'],
  },
  {
    name: 'POST /guardians/search',
    method: 'POST',
    url: () => '/guardians/search',
    body: { q: 'Asamoah' },
    allowed: [...SCHOOL_WIDE_READERS, 'class_teacher', 'housemaster'],
  },
  {
    name: 'GET /guardians/:id (Basic 4A parent)',
    method: 'GET',
    url: () => `/guardians/${akosuaId}`,
    allowed: [...SCHOOL_WIDE_READERS, 'class_teacher'],
  },
  {
    name: 'PATCH /guardians/:id (contact detail)',
    method: 'PATCH',
    url: () => `/guardians/${akosuaId}`,
    body: { occupation: 'Trader' },
    allowed: [...EDITORS, 'class_teacher'],
  },
  {
    name: 'POST /devices',
    method: 'POST',
    url: () => '/devices',
    body: { id: MATRIX_DEVICE_ID, label: 'Matrix test device' },
    allowed: WHO,
  },
  { name: 'GET /devices', method: 'GET', url: () => '/devices', allowed: WHO },
  {
    // Last used by system_admin (the last role to register it), so others may not sign it out.
    name: 'POST /devices/:id/sign-out (someone else’s)',
    method: 'POST',
    url: () => `/devices/${MATRIX_DEVICE_ID}/sign-out`,
    allowed: ['owner', 'head', 'system_admin'],
  },
  // Sync answers every signed-in user; what it returns or accepts depends on their reach.
  {
    name: 'POST /sync/pull',
    method: 'POST',
    url: () => '/sync/pull',
    body: { cursors: {} },
    allowed: WHO,
  },
  {
    name: 'POST /sync/ids',
    method: 'POST',
    url: () => '/sync/ids',
    body: { table: 'students' },
    allowed: WHO,
  },
  {
    name: 'POST /sync/rows',
    method: 'POST',
    url: () => '/sync/rows',
    body: () => ({ table: 'students', ids: [kwameId] }),
    allowed: WHO,
  },
  {
    name: 'POST /sync/upload',
    method: 'POST',
    url: () => '/sync/upload',
    body: () => ({
      ops: [
        {
          id: '0190a0a0-0000-7000-8000-00000000a005',
          kind: 'guardian_edit',
          rowId: akosuaId,
          changes: { occupation: 'Trader' },
        },
      ],
    }),
    allowed: WHO,
  },
  {
    name: 'POST /photos/links',
    method: 'POST',
    url: () => '/photos/links',
    body: () => ({ items: [{ kind: 'student', id: kwameId }] }),
    allowed: WHO,
  },
];

const cases = ENDPOINTS.flatMap((endpoint) =>
  WHO.map((who) => ({
    endpoint: endpoint.name,
    who,
    expected: endpoint.notFound?.includes(who)
      ? 404
      : endpoint.allowed.includes(who)
        ? (endpoint.answer ?? 200)
        : 403,
    run: endpoint,
  })),
);

describe('who can call what', () => {
  test.each(cases)('$endpoint as $who → $expected', async ({ who, expected, run }) => {
    const sent = payload(run);
    const res = await ctx.app.inject({
      method: run.method,
      url: run.url(),
      ...sent,
      headers: { ...sent.headers, ...bearer(tokens.get(who) ?? '') },
    });
    expect(res.statusCode).toBe(expected);
    if (expected === 403) {
      expect(res.json()).toMatchObject({ error: { code: 'forbidden' } });
    }
  });

  test.each(ENDPOINTS)('$name without a token → 401', async (endpoint) => {
    const res = await ctx.app.inject({
      method: endpoint.method,
      url: endpoint.url(),
      ...payload(endpoint),
    });
    expect(res.statusCode).toBe(401);
  });
});

describe('bad input → 400 with the standard error shape', () => {
  test.each([
    { name: 'page size too big', method: 'GET', url: () => '/students?pageSize=500' },
    { name: 'unknown status', method: 'GET', url: () => '/students?status=expelled' },
    { name: 'student id not a uuid', method: 'GET', url: () => '/students/abc' },
    { name: 'empty student edit', method: 'PATCH', url: () => `/students/${kwameId}`, body: {} },
    {
      name: 'admission number is not editable',
      method: 'PATCH',
      url: () => `/students/${kwameId}`,
      body: { admissionNumber: 'X' },
    },
    { name: 'guardian page 0', method: 'GET', url: () => '/guardians?page=0' },
    {
      name: 'blank student search',
      method: 'POST',
      url: () => '/students/search',
      body: { q: '  ' },
    },
    {
      name: 'student search page as text',
      method: 'POST',
      url: () => '/students/search',
      body: { q: 'Kofi', page: '2' },
    },
    {
      name: 'blank guardian search',
      method: 'POST',
      url: () => '/guardians/search',
      body: { q: '' },
    },
    { name: 'guardian id not a uuid', method: 'GET', url: () => '/guardians/abc' },
    {
      name: 'bad guardian phone',
      method: 'PATCH',
      url: () => `/guardians/${akosuaId}`,
      body: { primaryPhone: '12345' },
    },
    {
      name: 'blank medical note',
      method: 'POST',
      url: () => `/students/${nanaId}/medical-notes`,
      body: { id: NEW_NOTE_ID, note: '  ' },
    },
    {
      name: 'new guardian with a bad phone',
      method: 'POST',
      url: () => `/students/${nanaId}/guardians`,
      body: {
        linkId: NEW_LINK_ID,
        relationship: 'aunt',
        guardian: {
          kind: 'new',
          guardianId: NEW_FAMILY_ID,
          surname: 'A',
          firstName: 'B',
          primaryPhone: '12',
        },
      },
    },
    {
      name: 'a main contact cannot be switched off',
      method: 'PATCH',
      url: () => `/student-guardians/${NEW_LINK_ID}`,
      body: { isMainContact: false },
    },
    {
      name: 'family with no children',
      method: 'POST',
      url: () => '/families',
      body: { id: NEW_FAMILY_ID, studentIds: [] },
    },
    {
      name: 'blank family name',
      method: 'PATCH',
      url: () => `/families/${asamoahFamilyId}`,
      body: { name: ' ' },
    },
    {
      name: 'blank family search',
      method: 'POST',
      url: () => '/families/search',
      body: { q: '' },
    },
    {
      name: 'a photo that is not a JPEG',
      method: 'PUT',
      url: () => `/students/${kwameId}/photo`,
      body: { photo: 'x' },
    },
  ] as const)('$name', async ({ method, url, ...rest }) => {
    const res = await ctx.app.inject({
      method,
      url: url(),
      headers: bearer(tokens.get('head') ?? ''),
      ...('body' in rest ? { payload: rest.body } : {}),
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: { code: 'validation_error' } });
  });
});

describe('unknown ids → 404', () => {
  const missing = '0190a0a0-0000-7000-8000-000000000000';
  test.each([
    { method: 'GET', url: `/students/${missing}` },
    { method: 'PATCH', url: `/students/${missing}`, body: { religion: 'muslim' } },
    { method: 'GET', url: `/guardians/${missing}` },
    { method: 'PATCH', url: `/guardians/${missing}`, body: { occupation: 'x' } },
  ] as const)('$method $url', async ({ method, url, ...rest }) => {
    const res = await ctx.app.inject({
      method,
      url,
      headers: bearer(tokens.get('head') ?? ''),
      ...('body' in rest ? { payload: rest.body } : {}),
    });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ error: { code: 'not_found' } });
  });
});
