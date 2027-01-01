import { withActor } from '@school-mgmt/db';
import { connectTestDb, ensureTestDatabase, rebuildTestDatabase } from '@school-mgmt/db/testing';
import { sql } from 'drizzle-orm';
import {
  API_TEST_DATABASE,
  CLASS_LIST_TEST_DATABASE,
  EMPTY_TEST_DATABASE,
  ENROLMENT_TEST_DATABASE,
  IMPORT_TEST_DATABASE,
  MATRIX_TEST_DATABASE,
  SETUP_TEST_DATABASE,
  STAFF_TEST_DATABASE,
  TEST_DEVICE_ID,
} from './constants';

/**
 * A fresh seeded database just for API tests (the db package's tests use their own, and both run
 * in parallel). Every login is linked to an auth id equal to its user
 * id, so tests can sign tokens without Supabase, and one device is registered for all of them.
 */
async function prepare(database: string): Promise<void> {
  await ensureTestDatabase(database);
  await rebuildTestDatabase(database, { students: database !== EMPTY_TEST_DATABASE });

  const { db, close } = connectTestDb(database);
  try {
    const rows = await db.execute<{ id: string }>(sql`select id from users where is_system`);
    const systemUserId = rows[0]?.id;
    if (systemUserId === undefined) throw new Error('The seed has no System user');
    await withActor(db, { userId: systemUserId }, (tx) =>
      tx.execute(sql`update users set auth_user_id = id where not is_system`),
    );
    await db.execute(
      sql`insert into devices (id, school_id, created_by, code, label, last_user_id)
          select ${TEST_DEVICE_ID}, school_id, id, 1, 'Test device', id from users where is_system`,
    );
  } finally {
    await close();
  }
}

/** Once per run. */
export default async function setup(): Promise<void> {
  for (const database of [
    API_TEST_DATABASE,
    SETUP_TEST_DATABASE,
    STAFF_TEST_DATABASE,
    ENROLMENT_TEST_DATABASE,
    IMPORT_TEST_DATABASE,
    EMPTY_TEST_DATABASE,
    CLASS_LIST_TEST_DATABASE,
    MATRIX_TEST_DATABASE,
  ]) {
    await prepare(database);
  }
}
