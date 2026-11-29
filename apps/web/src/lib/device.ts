import { uuidv7 } from '@school-mgmt/shared';

const KEY = 'device-id';
let memoryId: string | null = null;

/*
 * This browser's device id. It identifies the device to the API (remote sign-out, the audit trail,
 * later provisional receipt numbers) and is not personal data. Clearing the browser's data makes
 * it a new device, as agreed.
 */

function stored(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

function store(id: string): void {
  memoryId = id;
  try {
    localStorage.setItem(KEY, id);
  } catch {
    // Private windows can refuse storage; the id then lasts until the tab closes.
  }
}

export function deviceId(): string {
  const existing = memoryId ?? stored();
  if (existing !== null) {
    memoryId = existing;
    return existing;
  }
  const id = uuidv7();
  store(id);
  return id;
}

/** After a remote sign-out this browser starts again as a new device. */
export function newDeviceId(): string {
  const id = uuidv7();
  store(id);
  return id;
}

/** What kind of device this is, for the "Signed-in devices" list, e.g. "Android phone · Chrome". */
export function deviceLabel(userAgent: string = navigator.userAgent): string {
  const kind = /iPhone/.test(userAgent)
    ? 'iPhone'
    : /iPad/.test(userAgent)
      ? 'iPad'
      : /Android/.test(userAgent)
        ? /Mobile/.test(userAgent)
          ? 'Android phone'
          : 'Android tablet'
        : /Windows/.test(userAgent)
          ? 'Windows computer'
          : /Mac OS X/.test(userAgent)
            ? 'Mac'
            : /Linux/.test(userAgent)
              ? 'Linux computer'
              : 'Device';
  const browser = /Edg\//.test(userAgent)
    ? 'Edge'
    : /OPR\/|Opera/.test(userAgent)
      ? 'Opera'
      : /SamsungBrowser/.test(userAgent)
        ? 'Samsung Internet'
        : /Firefox\//.test(userAgent)
          ? 'Firefox'
          : /Chrome\//.test(userAgent)
            ? 'Chrome'
            : /Safari\//.test(userAgent)
              ? 'Safari'
              : null;
  return browser === null ? kind : `${kind} · ${browser}`;
}
