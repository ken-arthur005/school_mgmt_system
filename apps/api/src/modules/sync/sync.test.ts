import { createHash } from 'node:crypto';
import { schema, withActor } from '@school-mgmt/db';
import {
  FIRST_SYNC_TABLES,
  idFingerprintText,
  SYNC_PAGE_SIZE,
  SYNC_TABLES,
  type SyncCursor,
  type SyncPullResponse,
  type SyncTable,
  type SyncUploadResponse,
} from '@school-mgmt/shared';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { TEST_DEVICE_ID } from '../../test/constants';
import { bearer, lookup, signToken, startTestApp, type TestContext } from '../../test/helpers';

// Offline sync: each person's device gets exactly the rows the API would show them, changes
// arrive once, and edits made offline go through the same rules as the online screens.
// Fixtures: Kofi Darkwa = form teacher of Basic 4A; Kwesi Anan = teaches Maths and Science in
// Basic 5–6; the housemaster sees JHS 3 boarders.

let ctx: TestContext;
const tokens: Record<'head' | 'kofi' | 'kwesi' | 'housemaster' | 'systemAdmin', string> = {
  head: '',
  kofi: '',
  kwesi: '',
  housemaster: '',
  systemAdmin: '',
};
let systemUserId: string;
let kwesiStaffId: string;
/** Two parents of Basic 4A students that no other test file changes. */
let parentA: string;
let parentB: string;

beforeAll(async () => {
  ctx = await startTestApp();
  const find = lookup(ctx.db);
  tokens.head = await signToken(await find.userWithOnlyRole('head'));
  tokens.kofi = await signToken(await find.staffUser('Kofi', 'Darkwa'));
  tokens.kwesi = await signToken(await find.staffUser('Kwesi', 'Anan'));
  tokens.housemaster = await signToken(await find.userWithOnlyRole('housemaster'));
  tokens.systemAdmin = await signToken(await find.userWithOnlyRole('system_admin'));
  kwesiStaffId = await find.staff('Kwesi', 'Anan');
  const system = await ctx.db.execute<{ id: string }>(sql`select id from users where is_system`);
  systemUserId = system[0]?.id ?? '';
  const parents = await ctx.db.execute<{ id: string }>(
    sql`select distinct g.id from guardians g
        join student_guardians sg on sg.guardian_id = g.id and sg.archived_at is null
        join enrolments e on e.student_id = sg.student_id and e.status = 'active'
        join classes c on c.id = e.class_id
        join academic_years y on y.id = e.academic_year_id
        where y.name = '2026/2027' and c.name = 'Basic 4A' and g.surname <> 'Asamoah'
          and g.archived_at is null
        order by g.id desc limit 2`,
  );
  parentA = parents[0]?.id ?? '';
  parentB = parents[1]?.id ?? '';
});

afterAll(async () => {
  await ctx.close();
});

type Held = Partial<Record<SyncTable, Map<string, Record<string, unknown>>>>;

interface Device {
  cursors: Partial<Record<SyncTable, SyncCursor>>;
  held: Held;
  last: SyncPullResponse | null;
}

const newDevice = (): Device => ({ cursors: {}, held: {}, last: null });

/** One pull request, applied to the device like the app does. */
async function pullOnce(token: string, device: Device): Promise<SyncPullResponse> {
  const res = await ctx.app.inject({
    method: 'POST',
    url: '/sync/pull',
    headers: bearer(token),
    payload: { cursors: device.cursors, tables: SYNC_TABLES },
  });
  expect(res.statusCode).toBe(200);
  const body = res.json<SyncPullResponse>();
  for (const [table, page] of Object.entries(body.tables) as [
    SyncTable,
    (typeof body.tables)[SyncTable],
  ][]) {
    if (page === undefined) continue;
    const held = (device.held[table] ??= new Map());
    for (const row of page.rows) held.set(String(row.id), row);
    device.cursors[table] = page.cursor;
  }
  device.last = body;
  return body;
}

/** Pulls until nothing more is waiting, returning every row received on the way. */
async function pullAll(token: string, device: Device) {
  const received: Partial<Record<SyncTable, string[]>> = {};
  for (let round = 0; round < 50; round += 1) {
    const body = await pullOnce(token, device);
    for (const [table, page] of Object.entries(body.tables) as [
      SyncTable,
      (typeof body.tables)[SyncTable],
    ][]) {
      (received[table] ??= []).push(...(page?.rows ?? []).map((row) => String(row.id)));
    }
    if (body.fingerprints !== null) return { body, received };
  }
  throw new Error('Pull never finished');
}

const idsOf = (device: Device, table: SyncTable) => new Set(device.held[table]?.keys() ?? []);

const fingerprint = (ids: Iterable<string>) =>
  createHash('sha256').update(idFingerprintText(ids)).digest('hex');

async function idsWhere(query: ReturnType<typeof sql>): Promise<Set<string>> {
  const rows = await ctx.db.execute<{ id: string }>(query);
  return new Set(rows.map((row) => row.id));
}

const CURRENT_YEAR = sql`(select id from academic_years where name = '2026/2027')`;

/** Guardians the API shows for Basic 4A: live links to live guardians of its current students. */
const PARENTS_OF_4A = sql`select distinct sg.guardian_id as id from student_guardians sg
  join guardians g on g.id = sg.guardian_id
  join students s on s.id = sg.student_id
  where sg.archived_at is null and g.archived_at is null and s.archived_at is null
    and sg.student_id in (select e.student_id from enrolments e join classes c on c.id = e.class_id
      where c.name = 'Basic 4A' and e.academic_year_id = ${CURRENT_YEAR}
        and e.status = 'active' and e.archived_at is null)`;

async function upload(token: string, ops: unknown[]) {
  const res = await ctx.app.inject({
    method: 'POST',
    url: '/sync/upload',
    headers: bearer(token),
    payload: { ops },
  });
  expect(res.statusCode).toBe(200);
  return res.json<SyncUploadResponse>().results;
}

let opCounter = 0;
const opId = () => {
  opCounter += 1;
  return `0190b0b0-0000-7000-8000-${String(opCounter).padStart(12, '0')}`;
};

describe('each person gets exactly their records', () => {
  test('a class teacher: their class, its parents and medical notes, nothing else', async () => {
    const device = newDevice();
    const parentsBefore = await idsWhere(PARENTS_OF_4A);
    const { body } = await pullAll(tokens.kofi, device);

    const basic4A = await idsWhere(
      sql`select e.student_id as id from enrolments e join classes c on c.id = e.class_id
          where c.name = 'Basic 4A' and e.academic_year_id = ${CURRENT_YEAR}
            and e.status = 'active' and e.archived_at is null`,
    );
    expect(basic4A.size).toBe(35);
    expect(idsOf(device, 'students')).toEqual(basic4A);

    const parentsAfter = await idsWhere(PARENTS_OF_4A);
    // Other test files link and unlink parents while this runs, so compare with the class's
    // parents both before and after the download: the device holds every parent in both, and
    // none in neither.
    const held = idsOf(device, 'guardians');
    for (const id of parentsBefore) if (parentsAfter.has(id)) expect(held.has(id)).toBe(true);
    for (const id of held) expect(parentsBefore.has(id) || parentsAfter.has(id)).toBe(true);
    expect(held.size).toBeGreaterThan(30);

    for (const link of device.held.student_guardians?.values() ?? []) {
      expect(basic4A.has(String(link.student_id))).toBe(true);
    }
    for (const note of device.held.student_medical_notes?.values() ?? []) {
      expect(basic4A.has(String(note.student_id))).toBe(true);
    }
    for (const enrolment of device.held.enrolments?.values() ?? []) {
      expect(basic4A.has(String(enrolment.student_id))).toBe(true);
    }
    expect(body.access.students).toMatchObject({ kind: 'limited', boarders: false });
    expect(body.access.academicYearId).not.toBeNull();
  });

  test('a subject teacher: the classes they teach, but no parents or medical notes', async () => {
    const device = newDevice();
    const { body } = await pullAll(tokens.kwesi, device);
    expect(body.visible).not.toContain('guardians');
    expect(body.visible).not.toContain('student_guardians');
    expect(body.visible).not.toContain('student_medical_notes');
    expect(device.held.guardians).toBeUndefined();

    const taught = await idsWhere(
      sql`select e.student_id as id from enrolments e
          where e.academic_year_id = ${CURRENT_YEAR} and e.status = 'active' and e.archived_at is null
            and e.class_id in (select class_id from staff_assignments
                               where staff_id = ${kwesiStaffId} and archived_at is null)`,
    );
    expect(taught.size).toBeGreaterThan(0);
    expect(idsOf(device, 'students')).toEqual(taught);
  });

  test('the housemaster: this year’s boarders only', async () => {
    const device = newDevice();
    await pullAll(tokens.housemaster, device);
    const boarders = await idsWhere(
      sql`select student_id as id from enrolments
          where academic_year_id = ${CURRENT_YEAR} and status = 'active' and is_boarder
            and archived_at is null`,
    );
    expect(boarders.size).toBeGreaterThan(0);
    expect(idsOf(device, 'students')).toEqual(boarders);
  });

  test('the head: the whole school, in pages', async () => {
    const device = newDevice();
    const [start] = await ctx.db.execute<{ txid: string }>(
      sql`select pg_current_xact_id()::text as txid`,
    );
    const { received } = await pullAll(tokens.head, device);
    const everyone = await idsWhere(sql`select id from students`);
    expect(everyone.size).toBeGreaterThan(SYNC_PAGE_SIZE);
    expect(idsOf(device, 'students')).toEqual(everyone);
    // Paging never sends a row twice, unless it changed meanwhile (other test files edit students).
    const ids = received.students ?? [];
    const sentAgain = ids.filter((id, index) => ids.indexOf(id) !== index);
    const changed = await idsWhere(
      sql`select id from students where sync_txid >= ${start?.txid ?? ''}::xid8`,
    );
    expect(sentAgain.filter((id) => !changed.has(id))).toEqual([]);
    const families = await idsWhere(sql`select id from families`);
    expect(idsOf(device, 'families')).toEqual(families);
  });

  test('a big download is compressed for phones that accept it', async () => {
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/sync/pull',
      headers: { ...bearer(tokens.head), 'accept-encoding': 'gzip' },
      payload: { cursors: {} },
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-encoding']).toBe('gzip');
  });

  test('an app that doesn’t say what it can store gets only the tables it always had', async () => {
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/sync/pull',
      headers: bearer(tokens.head),
      payload: { cursors: {} },
    });
    const body = res.json<SyncPullResponse>();
    expect(new Set(body.visible)).toEqual(new Set(FIRST_SYNC_TABLES));
    expect(Object.keys(body.tables)).not.toContain('class_list_checks');
  });

  test('the system admin holds the same tables as the head', async () => {
    const body = await pullOnce(tokens.systemAdmin, newDevice());
    expect(body.visible).toEqual((await pullOnce(tokens.head, newDevice())).visible);
    expect(body.access).toMatchObject({
      students: { kind: 'all' },
      guardians: { kind: 'all' },
      medicalNotes: { kind: 'all' },
    });
  });
});

describe('fingerprints, ids and rows', () => {
  test('fingerprints match the rows the device holds, and ids lists the same set', async () => {
    const device = newDevice();
    const { body } = await pullAll(tokens.kofi, device);
    for (const table of body.visible) {
      expect(body.fingerprints?.[table], table).toBe(fingerprint(idsOf(device, table)));
    }
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/sync/ids',
      headers: bearer(tokens.kofi),
      payload: { table: 'students' },
    });
    expect(new Set(res.json<{ ids: string[] }>().ids)).toEqual(idsOf(device, 'students'));
  });

  test('rows returns only what the caller may hold', async () => {
    const find = lookup(ctx.db);
    const inClass = await find.aStudentIn('Basic 4A');
    const elsewhere = await find.aStudentIn('Basic 5A');
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/sync/rows',
      headers: bearer(tokens.kofi),
      payload: { table: 'students', ids: [inClass, elsewhere] },
    });
    expect(res.json<{ rows: { id: string }[] }>().rows.map((row) => row.id)).toEqual([inClass]);
  });

  test('a parent unlinked from the class drops out of the fingerprint and the ids', async () => {
    const device = newDevice();
    await pullAll(tokens.kofi, device);
    const [link] = await ctx.db.execute<{ id: string }>(
      sql`select id from student_guardians where guardian_id = ${parentB} and archived_at is null limit 1`,
    );
    const linkId = link?.id ?? '';
    const setArchived = (at: Date | null) =>
      withActor(ctx.db, { userId: systemUserId }, (tx) =>
        tx
          .update(schema.studentGuardians)
          .set({ archivedAt: at })
          .where(eq(schema.studentGuardians.id, linkId)),
      );
    await setArchived(new Date());
    try {
      const { body } = await pullAll(tokens.kofi, device);
      // The link's row changed but is no longer theirs, so it isn't sent; the fingerprint shows it.
      expect(body.fingerprints?.student_guardians).not.toBe(
        fingerprint(idsOf(device, 'student_guardians')),
      );
      const res = await ctx.app.inject({
        method: 'POST',
        url: '/sync/ids',
        headers: bearer(tokens.kofi),
        payload: { table: 'student_guardians' },
      });
      expect(res.json<{ ids: string[] }>().ids).not.toContain(linkId);
    } finally {
      await setArchived(null);
    }
  });
});

describe('changes arrive once, and never get lost', () => {
  test('nothing new → no rows; one edit → just that row', async () => {
    const device = newDevice();
    await pullAll(tokens.kofi, device);
    const quiet = await pullOnce(tokens.kofi, device);
    expect(quiet.tables.guardians?.rows ?? []).toEqual([]);

    const results = await upload(tokens.kofi, [
      { id: opId(), kind: 'guardian_edit', rowId: parentA, changes: { occupation: 'Carpenter' } },
    ]);
    expect(results).toEqual([expect.objectContaining({ status: 'ok' })]);
    const after = await pullOnce(tokens.kofi, device);
    expect(after.tables.guardians?.rows).toEqual([
      expect.objectContaining({ id: parentA, occupation: 'Carpenter' }),
    ]);
  });

  test('a slow save is held back until it finishes, then delivered (never skipped)', async () => {
    const device = newDevice();
    await pullAll(tokens.kofi, device);

    let finishSlowSave: () => void = () => undefined;
    let slowSaveWrote: () => void = () => undefined;
    const wrote = new Promise<void>((resolve) => {
      slowSaveWrote = resolve;
    });
    // A: writes parent A, then stays open.
    const slowSave = withActor(ctx.db, { userId: systemUserId }, async (tx) => {
      await tx
        .update(schema.guardians)
        .set({ occupation: 'Slow save' })
        .where(eq(schema.guardians.id, parentA));
      slowSaveWrote();
      await new Promise<void>((resolve) => {
        finishSlowSave = resolve;
      });
    });
    await wrote;

    // B: a quick save of parent B, committed while A is still open.
    const results = await upload(tokens.kofi, [
      { id: opId(), kind: 'guardian_edit', rowId: parentB, changes: { occupation: 'Quick save' } },
    ]);
    expect(results[0]?.status).toBe('ok');

    // While A is open neither is sent: B started after A, so the cursor must not move past A.
    const during = await pullOnce(tokens.kofi, device);
    const duringIds = (during.tables.guardians?.rows ?? []).map((row) => row.id);
    expect(duringIds).not.toContain(parentA);
    expect(duringIds).not.toContain(parentB);

    finishSlowSave();
    await slowSave;

    // Other test files' short transactions can hold the safe point back for a moment.
    const arrived = new Set<unknown>();
    for (let attempt = 0; attempt < 20 && arrived.size < 2; attempt += 1) {
      const body = await pullOnce(tokens.kofi, device);
      for (const row of body.tables.guardians?.rows ?? []) {
        if (row.id === parentA || row.id === parentB) arrived.add(row.id);
      }
      if (arrived.size < 2) await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(arrived).toEqual(new Set([parentA, parentB]));
    expect(device.held.guardians?.get(parentA)).toMatchObject({ occupation: 'Slow save' });
    expect(device.held.guardians?.get(parentB)).toMatchObject({ occupation: 'Quick save' });
  });
});

describe('changes made offline', () => {
  test('a class teacher’s contact edit is saved, audited with the device, and safe to resend', async () => {
    const op = {
      id: opId(),
      kind: 'guardian_edit',
      rowId: parentB,
      changes: { address: 'Plot 7, Osu' },
    };
    expect(await upload(tokens.kofi, [op])).toEqual([{ id: op.id, status: 'ok' }]);
    // The same change again (a retry over a weak connection) changes nothing.
    expect(await upload(tokens.kofi, [op])).toEqual([{ id: op.id, status: 'ok' }]);

    const entries = await ctx.db.execute<{ device: string; address: string }>(
      sql`select device_id as device, new_data->>'address' as address from audit_log
          where row_id = ${parentB} and new_data->>'address' = 'Plot 7, Osu'`,
    );
    expect(entries).toEqual([{ device: TEST_DEVICE_ID, address: 'Plot 7, Osu' }]);
  });

  test.each([
    {
      name: 'a name change by a class teacher',
      who: 'kofi' as const,
      changes: { surname: 'Changed' },
      code: 'forbidden',
    },
    {
      name: 'a bad phone number',
      who: 'kofi' as const,
      changes: { primaryPhone: '12345' },
      code: 'validation_error',
    },
    {
      name: 'a subject teacher (may not change parents at all)',
      who: 'kwesi' as const,
      changes: { occupation: 'Teacher' },
      code: 'forbidden',
    },
  ])('$name is refused, not failed', async ({ who, changes, code }) => {
    const op = { id: opId(), kind: 'guardian_edit', rowId: parentA, changes };
    const [result] = await upload(tokens[who], [op]);
    expect(result).toMatchObject({ id: op.id, status: 'refused', code });
  });

  test('a parent outside the class is refused, and the next change still goes through', async () => {
    const outsider = await ctx.db.execute<{ id: string }>(
      sql`select sg.guardian_id as id from student_guardians sg
          join enrolments e on e.student_id = sg.student_id and e.status = 'active'
          join classes c on c.id = e.class_id
          where c.name = 'JHS 2' and e.academic_year_id = ${CURRENT_YEAR}
            and sg.guardian_id not in (select sg2.guardian_id from student_guardians sg2
              join enrolments e2 on e2.student_id = sg2.student_id
              join classes c2 on c2.id = e2.class_id where c2.name = 'Basic 4A')
          limit 1`,
    );
    const refusedOp = {
      id: opId(),
      kind: 'guardian_edit',
      rowId: outsider[0]?.id ?? '',
      changes: { occupation: 'Driver' },
    };
    const okOp = {
      id: opId(),
      kind: 'guardian_edit',
      rowId: parentA,
      changes: { occupation: 'Tailor' },
    };
    const results = await upload(tokens.kofi, [refusedOp, okOp]);
    expect(results).toEqual([
      expect.objectContaining({ id: refusedOp.id, status: 'refused', code: 'forbidden' }),
      { id: okOp.id, status: 'ok' },
    ]);
  });

  test('an unknown kind of change is rejected as bad input', async () => {
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/sync/upload',
      headers: bearer(tokens.head),
      payload: { ops: [{ id: opId(), kind: 'student_delete', rowId: parentA, changes: {} }] },
    });
    expect(res.statusCode).toBe(400);
  });
});
