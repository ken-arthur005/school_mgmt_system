import { type AuthError, createClient } from '@supabase/supabase-js';
import { ApiError, badRequest } from '../../plugins/errors';

/**
 * Sign-in accounts. Supabase Auth holds the passwords; our database holds who the person is and
 * what they may do. Tests pass an in-memory one.
 */
export interface StaffAuth {
  /** Creates a confirmed account and returns its id. */
  create: (email: string, password: string) => Promise<string>;
  remove: (id: string) => Promise<void>;
  /** Also ends every session the person has open. */
  setPassword: (id: string, password: string) => Promise<void>;
  setEmail: (id: string, email: string) => Promise<void>;
  setSwitchedOn: (id: string, on: boolean) => Promise<void>;
  passwordMatches: (id: string, password: string) => Promise<boolean>;
}

export const emailTaken = () =>
  new ApiError(
    409,
    'email_taken',
    'Another login already uses this email address. Please use a different one.',
  );

/** Turns what Supabase says into something we can show, or a plain failure with its code only. */
function explain(error: AuthError, doing: string): Error {
  switch (error.code) {
    case 'email_exists':
      return emailTaken();
    case 'email_address_invalid':
      return badRequest('This email address can’t be used. Please check it.');
    case 'weak_password':
      return badRequest('This password is too easy to guess. Please choose another.');
    default:
      return new Error(`${doing} failed: ${error.code ?? 'no code'} (${error.status ?? 0})`);
  }
}

/** Supabase has no permanent ban, so: a hundred years. */
const SWITCHED_OFF = '876000h';

export function supabaseStaffAuth(url: string, secretKey: string): StaffAuth {
  const connect = () =>
    createClient(url, secretKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
  const { admin } = connect().auth;
  const update = async (
    id: string,
    change: Parameters<typeof admin.updateUserById>[1],
    doing: string,
  ) => {
    const { error } = await admin.updateUserById(id, change);
    if (error !== null) throw explain(error, doing);
  };
  return {
    create: async (email, password) => {
      const { data, error } = await admin.createUser({ email, password, email_confirm: true });
      if (error !== null) throw explain(error, 'Creating a login');
      return data.user.id;
    },
    remove: async (id) => {
      const { error } = await admin.deleteUser(id);
      if (error !== null) throw explain(error, 'Removing a login');
    },
    setPassword: (id, password) => update(id, { password }, 'Setting a password'),
    setEmail: (id, email) => update(id, { email, email_confirm: true }, 'Changing a login email'),
    setSwitchedOn: (id, on) =>
      update(id, { ban_duration: on ? 'none' : SWITCHED_OFF }, 'Switching a login on or off'),
    passwordMatches: async (id, password) => {
      const found = await admin.getUserById(id);
      if (found.error !== null) throw explain(found.error, 'Finding a login');
      const { email } = found.data.user;
      if (email === undefined) return false;
      // A connection of its own: signing in on the shared one would replace our secret key with
      // this person's session for every later call.
      const { error } = await connect().auth.signInWithPassword({ email, password });
      if (error === null) return true;
      if (error.code === 'invalid_credentials') return false;
      throw explain(error, 'Checking a password');
    },
  };
}
