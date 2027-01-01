import type { Db } from '@school-mgmt/db';
import { connectTestDb } from '@school-mgmt/db/testing';
import { DEVICE_HEADER, type StaffRole, uuidv7 } from '@school-mgmt/shared';
import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { buildApp } from '../app';
import { loadEnv } from '../env';
import type { PhotoStorage } from '../modules/photos/storage';
import { emailTaken, type StaffAuth } from '../modules/staff/auth-accounts';
import { API_TEST_DATABASE, TEST_DEVICE_ID, TEST_NOW, TEST_SUPABASE_URL } from './constants';

/** The password every seeded login starts with. */
export const SEED_PASSWORD = 'seed-password';

const ISSUER = `${TEST_SUPABASE_URL}/auth/v1`;
const KEY_ID = 'test-key';

export const testEnv = loadEnv({
  APP_ENV: 'development',
  LOG_LEVEL: 'silent',
  CORS_ORIGINS: 'http://localhost:5173',
  DATABASE_URL: 'postgresql://unused@localhost:5432/unused',
  SUPABASE_URL: TEST_SUPABASE_URL,
  SUPABASE_SECRET_KEY: 'unused-in-tests',
});

/** Photo storage kept in memory: tests never call Supabase. */
export function memoryPhotoStorage() {
  const files = new Map<string, Buffer>();
  const storage: PhotoStorage = {
    upload: (path, bytes) => {
      files.set(path, bytes);
      return Promise.resolve();
    },
    signedUrls: (paths) =>
      Promise.resolve(new Map(paths.map((path) => [path, `https://photos.test/${path}`]))),
  };
  return { files, storage };
}

interface AuthAccount {
  email: string;
  password: string;
  on: boolean;
}

/** Sign-in accounts kept in memory: tests never call Supabase. */
export function memoryStaffAuth() {
  const accounts = new Map<string, AuthAccount>();
  const change = (id: string, values: Partial<AuthAccount>) => {
    const account = accounts.get(id);
    if (account === undefined) return Promise.reject(new Error('No such account'));
    accounts.set(id, { ...account, ...values });
    return Promise.resolve();
  };
  const taken = (email: string, exceptId?: string) =>
    [...accounts].some(([id, account]) => id !== exceptId && account.email === email);
  const staffAuth: StaffAuth = {
    create: (email, password) => {
      if (taken(email)) return Promise.reject(emailTaken());
      const id = uuidv7();
      accounts.set(id, { email, password, on: true });
      return Promise.resolve(id);
    },
    remove: (id) => {
      accounts.delete(id);
      return Promise.resolve();
    },
    setPassword: (id, password) => change(id, { password }),
    setEmail: (id, email) =>
      taken(email, id) ? Promise.reject(emailTaken()) : change(id, { email }),
    setSwitchedOn: (id, on) => change(id, { on }),
    passwordMatches: (id, password) => Promise.resolve(accounts.get(id)?.password === password),
  };
  return { accounts, staffAuth };
}

type SigningKey = Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];

const { publicKey, privateKey } = await generateKeyPair('ES256');
const publicJwk = { ...(await exportJWK(publicKey)), kid: KEY_ID, alg: 'ES256' };

/** A token like Supabase's. `sub` is the auth user id, which the test setup made equal to users.id. */
export async function signToken(
  sub: string,
  overrides: { issuer?: string; audience?: string; expiresAt?: Date; key?: SigningKey } = {},
): Promise<string> {
  const issuedAt = Math.floor(TEST_NOW.getTime() / 1000);
  const expiresAt = overrides.expiresAt ?? new Date(TEST_NOW.getTime() + 60 * 60 * 1000);
  return new SignJWT({ role: 'authenticated' })
    .setProtectedHeader({ alg: 'ES256', kid: KEY_ID })
    .setSubject(sub)
    .setIssuer(overrides.issuer ?? ISSUER)
    .setAudience(overrides.audience ?? 'authenticated')
    .setIssuedAt(issuedAt)
    .setExpirationTime(Math.floor(expiresAt.getTime() / 1000))
    .sign(overrides.key ?? privateKey);
}

export interface TestContext {
  app: FastifyInstance;
  db: Db;
  /** The files "uploaded" so far, by path. */
  photoFiles: Map<string, Buffer>;
  /** Sign-in accounts by auth id, and the calls that change them. */
  accounts: Map<string, AuthAccount>;
  staffAuth: StaffAuth;
  close: () => Promise<void>;
}

export async function startTestApp(database: string = API_TEST_DATABASE): Promise<TestContext> {
  const connection = connectTestDb(database);
  const photos = memoryPhotoStorage();
  const auth = memoryStaffAuth();
  const logins = await connection.db.execute<{ id: string }>(
    sql`select id from users where not is_system`,
  );
  for (const { id } of logins) {
    auth.accounts.set(id, { email: `${id}@logins.test`, password: SEED_PASSWORD, on: true });
  }
  const app = await buildApp(testEnv, {
    db: connection.db,
    photos: photos.storage,
    staffAuth: auth.staffAuth,
    jwks: createLocalJWKSet({ keys: [publicJwk] }),
    now: () => TEST_NOW,
  });
  return {
    app,
    db: connection.db,
    photoFiles: photos.files,
    ...auth,
    close: async () => {
      await app.close();
      await connection.close();
    },
  };
}

/** Looks people up by the names the seed fixtures give them. */
export function lookup(db: Db) {
  const one = async (query: ReturnType<typeof sql>, what: string): Promise<string> => {
    const rows = await db.execute<{ id: string }>(query);
    if (rows.length !== 1 || rows[0] === undefined) {
      throw new Error(`Expected exactly one ${what}, found ${rows.length}`);
    }
    return rows[0].id;
  };
  return {
    /** The first (by name) login holding exactly this one role. */
    userWithOnlyRole: (role: StaffRole) =>
      one(
        sql`select u.id from users u
            where (select array_agg(r.role) from user_roles r
                   where r.user_id = u.id and r.archived_at is null) = array[${role}]::text[]
            order by u.display_name, u.id limit 1`,
        `user with only ${role}`,
      ),
    staffUser: (firstName: string, surname: string) =>
      one(
        sql`select user_id as id from staff where first_name = ${firstName} and surname = ${surname}`,
        `${firstName} ${surname}`,
      ),
    staff: (firstName: string, surname: string) =>
      one(
        sql`select id from staff where first_name = ${firstName} and surname = ${surname}`,
        `${firstName} ${surname}`,
      ),
    family: (name: string) =>
      one(sql`select id from families where name = ${name}`, `family called ${name}`),
    student: (firstName: string, surname: string) =>
      one(
        sql`select id from students where first_name = ${firstName} and surname = ${surname}`,
        `${firstName} ${surname}`,
      ),
    guardian: (firstName: string, surname: string) =>
      one(
        sql`select id from guardians where first_name = ${firstName} and surname = ${surname}`,
        `${firstName} ${surname}`,
      ),
    /** Any student boarding in the current (2026/2027) year. */
    aBoarder: () =>
      one(
        sql`select e.student_id as id from enrolments e
            join academic_years y on y.id = e.academic_year_id
            where y.name = '2026/2027' and e.is_boarder and e.status = 'active'
            order by e.student_id limit 1`,
        'boarder',
      ),
    /** Any active student in a class this year, by class name. */
    aStudentIn: (className: string) =>
      one(
        sql`select e.student_id as id from enrolments e
            join classes c on c.id = e.class_id
            join academic_years y on y.id = e.academic_year_id
            where y.name = '2026/2027' and c.name = ${className} and e.status = 'active'
            order by e.student_id limit 1`,
        `student in ${className}`,
      ),
  };
}

/** A signed-in request from the test run's registered device (or another device). */
export const bearer = (token: string, deviceId: string = TEST_DEVICE_ID) => ({
  authorization: `Bearer ${token}`,
  [DEVICE_HEADER]: deviceId,
});
