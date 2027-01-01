import 'fake-indexeddb/auto';
import { createHash } from 'node:crypto';
import {
  idFingerprintText,
  type SyncOperation,
  type SyncPullResponse,
  type SyncRows,
  type SyncTable,
  type SyncUploadResponse,
} from '@school-mgmt/shared';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { queueClassListCheck, queueGuardianEdit } from './apply';
import { createLocalDb, type LocalDb, readMeta } from './db';
import { type SyncClient, syncOnce } from './engine';
import { REFUSAL_GAP_MS } from './retry-policy';
import { studentArrived } from './arrived';
import { classListProgress, PhotoBook, searchStudents, studentDetail } from './views';

// The device side of sync against a pretend server: what is stored, what survives a pull, and
// how a refused change is undone.

const YEAR = '0190e0e0-0000-7000-8000-000000000001';
const CLASS_4A = '0190e0e0-0000-7000-8000-000000000002';
const KWAME = '0190e0e0-0000-7000-8000-000000000003';
const AKOSUA = '0190e0e0-0000-7000-8000-000000000004';
const LINK = '0190e0e0-0000-7000-8000-000000000005';
const ENROLMENT = '0190e0e0-0000-7000-8000-000000000006';
const LEVEL = '0190e0e0-0000-7000-8000-000000000007';
const NOTE = '0190e0e0-0000-7000-8000-000000000008';

const SERVER_TIME = '2026-10-15T09:00:00.000Z';

const fixtures = {
  academic_years: [
    {
      id: YEAR,
      name: '2026/2027',
      starts_on: '2026-09-07',
      ends_on: '2027-07-23',
      archived_at: null,
    },
  ],
  levels: [
    { id: LEVEL, code: 'B4', name: 'Basic 4', stage: 'primary', sort_order: 9, archived_at: null },
  ],
  classes: [
    {
      id: CLASS_4A,
      academic_year_id: YEAR,
      level_id: LEVEL,
      stream: 'A',
      name: 'Basic 4A',
      form_teacher_staff_id: null,
      form_teacher_name: 'Kofi Darkwa',
      archived_at: null,
    },
  ],
  families: [],
  students: [
    {
      id: KWAME,
      admission_number: '2024/0001',
      surname: 'Asamoah',
      first_name: 'Kwame',
      other_names: null,
      sex: 'male',
      date_of_birth: '2017-03-01',
      admitted_on: '2021-09-06',
      status: 'active',
      photo_path: null,
      ghana_card_number: null,
      nhis_number: null,
      religion: null,
      family_id: null,
      archived_at: null,
    },
  ],
  enrolments: [
    {
      id: ENROLMENT,
      student_id: KWAME,
      class_id: CLASS_4A,
      academic_year_id: YEAR,
      status: 'active',
      is_boarder: false,
      archived_at: null,
    },
  ],
  guardians: [
    {
      id: AKOSUA,
      surname: 'Asamoah',
      first_name: 'Akosua',
      other_names: null,
      primary_phone: '+233244000102',
      secondary_phone: null,
      whatsapp_phone: '+233244000102',
      email: null,
      occupation: 'Trader',
      address: null,
      digital_address: null,
      photo_path: null,
      archived_at: null,
    },
  ],
  student_guardians: [
    {
      id: LINK,
      student_id: KWAME,
      guardian_id: AKOSUA,
      relationship: 'mother',
      is_main_contact: true,
      whatsapp_opt_in: true,
      archived_at: null,
    },
  ],
  student_medical_notes: [
    {
      id: NOTE,
      student_id: KWAME,
      note: 'Asthma',
      created_at: '2026-09-10T08:00:00.000Z',
      archived_at: null,
    },
  ],
  class_list_checks: [],
} satisfies { [T in SyncTable]: SyncRows[T][] };

const ALL_TABLES = Object.keys(fixtures) as SyncTable[];

const hash = (ids: string[]) => createHash('sha256').update(idFingerprintText(ids)).digest('hex');

/**
 * A pretend server holding `server` rows. Each pull sends every row once (one page), then
 * nothing until rows change; fingerprints come from what it holds.
 */
function fakeServer(visible: SyncTable[] = ALL_TABLES) {
  const server = structuredClone(fixtures) as { [T in SyncTable]: Record<string, unknown>[] };
  let sent = false;
  let changed = new Set<SyncTable>();
  const refuse = new Set<string>();
  let refusal = { code: 'forbidden', message: 'Not your class.' };
  const uploads: SyncOperation[][] = [];
  const client: SyncClient = {
    pull: () => {
      const tables: SyncPullResponse['tables'] = {};
      for (const table of visible) {
        const send = !sent || changed.has(table);
        tables[table] = {
          rows: send ? server[table] : [],
          cursor: { txid: '100', id: '00000000-0000-0000-0000-000000000000' },
          more: false,
        };
      }
      sent = true;
      changed = new Set();
      return Promise.resolve({
        access: {
          academicYearId: YEAR,
          students: { kind: 'limited', classIds: [CLASS_4A], boarders: false },
          guardians: { kind: 'limited', classIds: [CLASS_4A], boarders: false },
          medicalNotes: { kind: 'limited', classIds: [CLASS_4A], boarders: false },
        },
        visible,
        tables,
        fingerprints: Object.fromEntries(
          visible.map((table) => [table, hash(server[table].map((row) => String(row.id)))]),
        ),
      });
    },
    ids: (table) => Promise.resolve(server[table].map((row) => String(row.id))),
    rows: (table, ids) =>
      Promise.resolve(server[table].filter((row) => ids.includes(String(row.id)))),
    upload: (ops) => {
      uploads.push(ops);
      const results: SyncUploadResponse['results'] = ops.map((op) => {
        if (refuse.has(op.rowId)) {
          return { id: op.id, status: 'refused', ...refusal };
        }
        if (op.kind === 'class_list_check') {
          server.class_list_checks.push({
            id: op.id,
            class_id: op.rowId,
            result: op.changes.result,
            note: op.changes.note ?? null,
            students_fingerprint: op.changes.studentsFingerprint,
            checked_by: 'Kofi Darkwa',
            created_at: SERVER_TIME,
            archived_at: null,
          });
          changed.add('class_list_checks');
        }
        const guardian = server.guardians.find((row) => row.id === op.rowId);
        if (guardian !== undefined && typeof op.changes.occupation === 'string') {
          guardian.occupation = op.changes.occupation;
          changed.add('guardians');
        }
        return { id: op.id, status: 'ok' };
      });
      return Promise.resolve({ results });
    },
  };
  return {
    client: {
      pull: vi.fn(client.pull),
      ids: vi.fn(client.ids),
      rows: vi.fn(client.rows),
      upload: vi.fn(client.upload),
    },
    server,
    refuse,
    refuseWith: (next: typeof refusal) => {
      refusal = next;
    },
    uploads,
  };
}

let db: LocalDb;
let counter = 0;

beforeEach(async () => {
  counter += 1;
  db = createLocalDb(`test-${String(counter)}`);
  await db.open();
});

afterEach(async () => {
  await db.delete();
});

describe('downloading', () => {
  test('the first sync stores every row, the cursors and who may see what', async () => {
    const { client } = fakeServer();
    await syncOnce(db, client);
    expect(await db.students.toArray()).toEqual(fixtures.students);
    expect(await db.guardians.count()).toBe(1);
    expect(await readMeta(db, 'ready')).toBe(true);
    expect((await readMeta(db, 'cursors'))?.students).toEqual({
      txid: '100',
      id: '00000000-0000-0000-0000-000000000000',
    });
    // Fingerprints matched, so nothing was fetched by id.
    expect(client.ids).not.toHaveBeenCalled();
  });

  test('a table the person may no longer hold is emptied', async () => {
    const first = fakeServer();
    await syncOnce(db, first.client);
    const withoutParents = fakeServer(
      ALL_TABLES.filter((table) => table !== 'guardians' && table !== 'student_guardians'),
    );
    await syncOnce(db, withoutParents.client);
    expect(await db.guardians.count()).toBe(0);
    expect(await db.student_guardians.count()).toBe(0);
    expect(await db.students.count()).toBe(1);
  });

  test('rows that left or joined the set without changing are fixed from the fingerprints', async () => {
    const fake = fakeServer();
    await syncOnce(db, fake.client);
    const newcomer = { ...fixtures.students[0], id: '0190e0e0-0000-7000-8000-0000000000aa' };
    // The server's set changes without the row itself changing (e.g. a class move).
    fake.server.students = [newcomer];
    await syncOnce(db, fake.client);
    expect(fake.client.ids).toHaveBeenCalledWith('students');
    expect(fake.client.rows).toHaveBeenCalledWith('students', [newcomer.id]);
    expect((await db.students.toArray()).map((row) => row.id)).toEqual([newcomer.id]);
  });
});

describe('changes made on the device', () => {
  test('an edit shows at once, survives a pull of old server data, and leaves once accepted', async () => {
    const fake = fakeServer();
    await syncOnce(db, fake.client);
    await queueGuardianEdit(db, AKOSUA, { occupation: 'Nurse' }, 0);
    expect((await db.guardians.get(AKOSUA))?.occupation).toBe('Nurse');

    // A server that refuses the edit once and sends the old row again: the edit stays on top.
    const stale = fakeServer();
    stale.refuse.add(AKOSUA);
    await syncOnce(db, stale.client, { now: () => 0 });
    expect(stale.client.pull).toHaveBeenCalled();
    expect((await db.guardians.get(AKOSUA))?.occupation).toBe('Nurse');
    expect(await db.outbox.count()).toBe(1);

    await syncOnce(db, fake.client, { now: () => REFUSAL_GAP_MS });
    expect(await db.outbox.count()).toBe(0);
    expect(fake.server.guardians[0]?.occupation).toBe('Nurse');
    expect((await db.guardians.get(AKOSUA))?.occupation).toBe('Nurse');
  });

  test('no connection: the edit waits on the device and nothing is lost', async () => {
    const fake = fakeServer();
    await syncOnce(db, fake.client);
    await queueGuardianEdit(db, AKOSUA, { occupation: 'Nurse' });
    fake.client.upload.mockRejectedValueOnce(new Error('offline'));
    await expect(syncOnce(db, fake.client)).rejects.toThrow('offline');
    expect(await db.outbox.count()).toBe(1);
    expect((await db.guardians.get(AKOSUA))?.occupation).toBe('Nurse');
  });

  test('the person is told once when changes that waited for the internet are sent', async () => {
    const fake = fakeServer();
    const onDelivered = vi.fn();
    await syncOnce(db, fake.client);
    await queueGuardianEdit(db, AKOSUA, { occupation: 'Nurse' });
    await queueGuardianEdit(db, AKOSUA, { occupation: 'Teacher' });
    fake.client.upload.mockRejectedValueOnce(new Error('offline'));
    await expect(syncOnce(db, fake.client, { onDelivered })).rejects.toThrow('offline');
    expect(onDelivered).not.toHaveBeenCalled();

    await syncOnce(db, fake.client, { onDelivered });
    await syncOnce(db, fake.client, { onDelivered });
    expect(onDelivered.mock.calls).toEqual([[2]]);
  });

  test('a change saved offline counts as waiting even if the first try to send it works', async () => {
    const fake = fakeServer();
    const onDelivered = vi.fn();
    await syncOnce(db, fake.client);
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await queueGuardianEdit(db, AKOSUA, { occupation: 'Nurse' });
    onLine.mockRestore();
    await syncOnce(db, fake.client, { onDelivered });
    expect(onDelivered.mock.calls).toEqual([[1]]);
  });

  test('no message for a change sent straight away, or one the server refuses', async () => {
    const fake = fakeServer();
    const onDelivered = vi.fn();
    await syncOnce(db, fake.client);
    await queueGuardianEdit(db, AKOSUA, { occupation: 'Nurse' });
    await syncOnce(db, fake.client, { onDelivered });

    await queueGuardianEdit(db, AKOSUA, { occupation: 'Teacher' });
    fake.client.upload.mockRejectedValueOnce(new Error('offline'));
    await expect(syncOnce(db, fake.client, { onDelivered })).rejects.toThrow('offline');
    fake.refuse.add(AKOSUA);
    await syncOnce(db, fake.client, { onDelivered });
    expect(onDelivered).not.toHaveBeenCalled();
  });

  test('a new WhatsApp number shows consent cleared straight away', async () => {
    await syncOnce(db, fakeServer().client);
    await queueGuardianEdit(db, AKOSUA, { whatsappPhone: '+233201112222' });
    expect((await db.student_guardians.get(LINK))?.whatsapp_opt_in).toBe(false);
  });

  test('a change refused three times over about a minute is undone and explained', async () => {
    const fake = fakeServer();
    await syncOnce(db, fake.client);
    fake.refuse.add(AKOSUA);
    await queueGuardianEdit(db, AKOSUA, { occupation: 'Nurse' }, 0);

    const times = [0, 5_000, REFUSAL_GAP_MS, 2 * REFUSAL_GAP_MS];
    for (const now of times) await syncOnce(db, fake.client, { now: () => now });

    // Sent three times (the try at 5 s waited for the gap), then given up.
    expect(fake.uploads).toHaveLength(3);
    expect(await db.outbox.count()).toBe(0);
    expect((await db.guardians.get(AKOSUA))?.occupation).toBe('Trader');
    expect(await db.problems.toArray()).toEqual([
      expect.objectContaining({
        who: 'Akosua Asamoah',
        fields: ['occupation'],
        message: 'Not your class.',
      }),
    ]);
  });
});

describe('checking a class list', () => {
  const seen = hash([KWAME]);
  const confirmed = { result: 'confirmed', studentsFingerprint: seen } as const;
  const wrong = { result: 'problem', note: 'Ama is missing', studentsFingerprint: seen } as const;
  const state = async () => (await classListProgress(db))[0]?.state;

  test('not checked, then confirmed without internet, and still so after many syncs', async () => {
    const fake = fakeServer();
    await syncOnce(db, fake.client);
    expect(await state()).toMatchObject({ status: 'waiting', at: null });

    await queueClassListCheck(db, CLASS_4A, confirmed);
    fake.client.upload.mockRejectedValueOnce(new Error('offline'));
    await expect(syncOnce(db, fake.client)).rejects.toThrow('offline');
    expect(await state()).toMatchObject({ status: 'confirmed' });

    await syncOnce(db, fake.client);
    await syncOnce(db, fake.client);
    expect(await db.outbox.count()).toBe(0);
    expect(await db.class_list_checks.toArray()).toEqual(fake.server.class_list_checks);
    expect(await state()).toMatchObject({
      status: 'confirmed',
      by: 'Kofi Darkwa',
      at: SERVER_TIME,
    });
  });

  test('accepted, but the internet goes before the answer to the next pull: still confirmed', async () => {
    const fake = fakeServer();
    await syncOnce(db, fake.client);
    await db.class_list_checks.put({
      id: NOTE,
      class_id: CLASS_4A,
      result: 'problem',
      note: 'Ama is missing',
      students_fingerprint: seen,
      checked_by: null,
      created_at: SERVER_TIME,
      archived_at: null,
    });
    // This phone's clock is years slow; the newest check must still win.
    await queueClassListCheck(db, CLASS_4A, confirmed, 0);
    expect(await state()).toMatchObject({ status: 'confirmed' });
    fake.client.pull.mockRejectedValueOnce(new Error('offline'));
    await expect(syncOnce(db, fake.client)).rejects.toThrow('offline');
    expect(await db.outbox.count()).toBe(0);
    expect(await state()).toMatchObject({ status: 'confirmed', note: null });
  });

  test('changing your mind before it is sent: only the last word goes', async () => {
    const fake = fakeServer();
    await syncOnce(db, fake.client);
    await queueClassListCheck(db, CLASS_4A, confirmed, 1);
    await queueGuardianEdit(db, AKOSUA, { occupation: 'Nurse' }, 2);
    await queueClassListCheck(db, CLASS_4A, wrong, 3);
    expect(await state()).toMatchObject({ status: 'problem', note: 'Ama is missing' });
    await syncOnce(db, fake.client, { now: () => 4 });
    expect(fake.uploads.flat().map((op) => op.changes)).toEqual([{ occupation: 'Nurse' }, wrong]);
  });

  test('someone joins the class: the list needs checking again, and the old note still shows', async () => {
    await syncOnce(db, fakeServer().client);
    await queueClassListCheck(db, CLASS_4A, wrong);
    const [kwame] = fixtures.students;
    const [enrolment] = fixtures.enrolments;
    await db.students.put({ ...kwame, id: NOTE } as SyncRows['students']);
    await db.enrolments.put({
      ...enrolment,
      id: LINK,
      student_id: NOTE,
    } as SyncRows['enrolments']);
    expect(await state()).toMatchObject({ status: 'changed', note: 'Ama is missing' });
  });

  test('refused because the list changed: undone at once, with the reason', async () => {
    const fake = fakeServer();
    await syncOnce(db, fake.client);
    fake.refuse.add(CLASS_4A);
    fake.refuseWith({ code: 'class_list_changed', message: 'This list has changed.' });
    await queueClassListCheck(db, CLASS_4A, confirmed);
    await syncOnce(db, fake.client);
    expect(await db.outbox.count()).toBe(0);
    expect(await db.problems.toArray()).toEqual([
      expect.objectContaining({
        kind: 'class_list_check',
        who: 'Basic 4A',
        message: 'This list has changed.',
      }),
    ]);
    expect(await state()).toMatchObject({ status: 'waiting' });
  });

  test('one replaced while it was being sent: the server’s “no” to it is ignored', async () => {
    const fake = fakeServer();
    await syncOnce(db, fake.client);
    await queueClassListCheck(db, CLASS_4A, confirmed);
    fake.client.upload.mockImplementationOnce(async (ops) => {
      await queueClassListCheck(db, CLASS_4A, wrong);
      return {
        results: ops.map(({ id }) => ({ id, status: 'refused', code: 'forbidden', message: '' })),
      };
    });
    await syncOnce(db, fake.client);
    expect((await db.outbox.toArray()).map((entry) => entry.changes)).toEqual([wrong]);
    expect(await db.problems.count()).toBe(0);
  });
});

describe('screens built from the device', () => {
  test('a student profile shows guardians and notes only where the reach includes them', async () => {
    await syncOnce(db, fakeServer().client);
    const detail = await studentDetail(db, KWAME, new PhotoBook());
    expect(detail).toMatchObject({
      firstName: 'Kwame',
      currentEnrolment: { className: 'Basic 4A', academicYearName: '2026/2027' },
      guardians: [expect.objectContaining({ firstName: 'Akosua', isMainContact: true })],
      medicalNotes: [expect.objectContaining({ note: 'Asthma' })],
    });

    await db.meta.put({
      key: 'access',
      value: {
        academicYearId: YEAR,
        students: { kind: 'limited', classIds: [CLASS_4A], boarders: false },
        guardians: null,
        medicalNotes: null,
      },
    });
    const limited = await studentDetail(db, KWAME, new PhotoBook());
    expect(limited).not.toHaveProperty('guardians');
    expect(limited).not.toHaveProperty('medicalNotes');
  });

  test('students who have left are found only when asked for, after the others', async () => {
    const [kwame] = fixtures.students;
    if (kwame === undefined) throw new Error('No fixture');
    await db.students.bulkPut([
      { ...kwame, status: 'active' },
      { ...kwame, id: NOTE, first_name: 'Abena', status: 'withdrawn' },
    ] as SyncRows['students'][]);
    const names = async (includeLeft: boolean) =>
      (await searchStudents(db, 'asamoah', new PhotoBook(), { includeLeft })).items.map(
        (student) => student.firstName,
      );
    expect(await names(false)).toEqual(['Kwame']);
    expect(await names(true)).toEqual(['Kwame', 'Abena']);
  });

  test('waiting for a new student ends when they arrive, or when patience runs out', async () => {
    const [kwame] = fixtures.students;
    let here = false;
    const waiting = studentArrived(KWAME, db, 5_000).then(() => {
      here = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(here).toBe(false);
    await db.students.put(kwame as SyncRows['students']);
    await waiting;
    await studentArrived(NOTE, db, 20);
  });

  test('a student not on the device → null', async () => {
    await syncOnce(db, fakeServer().client);
    expect(await studentDetail(db, AKOSUA, new PhotoBook())).toBeNull();
  });
});
