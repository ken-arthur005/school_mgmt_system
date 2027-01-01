import { DEVICE_HEADER, deviceSchema, errorResponseSchema } from '@school-mgmt/shared';
import type { z } from 'zod';
import { env } from '@/env';
import { accessToken, signOut } from '@/lib/auth/supabase';
import { deviceId, deviceLabel } from '@/lib/device';

/** A refusal from our API, with its plain-English message. */
export class ApiError extends Error {
  override readonly name = 'ApiError';
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

/** The request never got an answer: no internet, or the server can't be reached. */
export class OfflineError extends Error {
  override readonly name = 'OfflineError';
  constructor() {
    super('We can’t reach the school server. Check your internet and try again.');
  }
}

const UNKNOWN = 'Something went wrong. Please try again.';

interface Options {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT';
  /** Sent as JSON. */
  body?: unknown;
  /** Sent as it is, with its own content type (photos). */
  file?: Blob;
  signal?: AbortSignal;
}

let onDeviceSignedOut: () => Promise<void> = () => Promise.resolve();

/**
 * What to do when the server says this device was signed out remotely (a lost phone): wipe it.
 * Set once at start-up (main.tsx), which keeps this module free of the sync code.
 */
export function handleDeviceSignedOut(handler: () => Promise<void>): void {
  onDeviceSignedOut = handler;
}

let onPasswordChangeNeeded: () => void = () => undefined;

/** What to do when the office reset this person's password while the app was open. */
export function handlePasswordChangeNeeded(handler: () => void): void {
  onPasswordChangeNeeded = handler;
}

async function send(path: string, options: Options, withDevice: boolean): Promise<Response> {
  const token = await accessToken();
  const headers: Record<string, string> = {};
  if (token !== null) headers.authorization = `Bearer ${token}`;
  if (withDevice) headers[DEVICE_HEADER] = deviceId();
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  if (options.file !== undefined) headers['content-type'] = options.file.type;
  const body = options.file ?? (options.body === undefined ? null : JSON.stringify(options.body));
  try {
    return await fetch(new URL(path, env.VITE_API_URL), {
      method: options.method ?? 'GET',
      headers,
      body,
      signal: options.signal ?? null,
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new OfflineError();
  }
}

async function refusal(response: Response): Promise<ApiError> {
  const parsed = errorResponseSchema.safeParse(await response.json().catch(() => null));
  return parsed.success
    ? new ApiError(
        response.status,
        parsed.data.error.code,
        parsed.data.error.message,
        parsed.data.error.details,
      )
    : new ApiError(response.status, 'unknown', UNKNOWN);
}

/** Registers this browser with the API (after signing in, or when the API asks for it). */
export function registerThisDevice() {
  return request(
    '/devices',
    deviceSchema,
    {
      method: 'POST',
      body: { id: deviceId(), label: deviceLabel() },
    },
    false,
  );
}

/** Sends a request and deals with refusals; whoever asked reads the answer. */
async function answered(
  path: string,
  options: Options,
  withDevice: boolean,
  retried = false,
): Promise<Response> {
  const response = await send(path, options, withDevice);
  if (!response.ok) {
    const error = await refusal(response);
    if (response.status === 401) {
      if (error.code === 'device_not_registered' && withDevice && !retried) {
        // The server doesn't know this device (e.g. its data was reset): register and try again.
        await registerThisDevice();
        return answered(path, options, withDevice, true);
      }
      if (error.code === 'device_signed_out') {
        await onDeviceSignedOut();
      } else {
        // The login has ended; the app returns to the sign-in screen. What is saved on this
        // phone stays, ready for when the same person signs in again.
        await signOut();
      }
    }
    if (error.code === 'password_change_needed') onPasswordChangeNeeded();
    throw error;
  }
  return response;
}

async function request<T extends z.ZodType>(
  path: string,
  schema: T,
  options: Options,
  withDevice: boolean,
): Promise<z.output<T>> {
  const response = await answered(path, options, withDevice);
  return schema.parse(await response.json());
}

/**
 * One call to our API: adds the login token and this device's id, and checks the answer has the
 * shape the shared schema promises. Names and phone numbers go in the body, never in `path`.
 */
export function api<T extends z.ZodType>(
  path: string,
  schema: T,
  options: Options = {},
): Promise<z.output<T>> {
  return request(path, schema, options, true);
}

/** Fetches a file made by the API and hands it to the browser to save. */
export async function download(path: string, fileName: string): Promise<void> {
  const response = await answered(path, {}, true);
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  // Not at once: some browsers start the download a moment later.
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 60_000);
}

/** What to tell the user about a failed call. */
export function errorMessage(error: unknown): string {
  return error instanceof ApiError || error instanceof OfflineError ? error.message : UNKNOWN;
}
