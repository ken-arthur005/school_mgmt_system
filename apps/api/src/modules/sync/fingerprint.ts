import { createHash } from 'node:crypto';
import { idFingerprintText } from '@school-mgmt/shared';

/** A short stand-in for a set of ids, worked out the same way on devices (lib/sync/apply.ts). */
export const idFingerprint = (ids: readonly string[]): string =>
  createHash('sha256').update(idFingerprintText(ids)).digest('hex');
