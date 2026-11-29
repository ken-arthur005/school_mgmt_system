import { type GuardianDetail, guardianEditSchema } from '@school-mgmt/shared';
import { useMutation } from '@tanstack/react-query';
import type { z } from 'zod';
import { queueGuardianEdit } from '@/lib/sync/apply';
import { localDb } from '@/lib/sync/db';
import { requestSync } from '@/lib/sync/engine';
import { useLocal } from '@/lib/sync/use-local';
import { guardianDetail, searchGuardians } from '@/lib/sync/views';

export const useGuardian = (id: string) =>
  useLocal((db, photos) => guardianDetail(db, id, photos), [id], 'This parent or guardian');

export const useGuardianSearch = (q: string, enabled = true) =>
  useLocal(
    (db, photos) =>
      enabled && q !== '' ? searchGuardians(db, q, photos) : Promise.resolve(undefined),
    [q, enabled],
  );

/**
 * Contact edits work offline: saved on this device at once, then sent by sync. The server checks
 * them like any other change; one it keeps refusing is undone and listed as "didn't save".
 */
export const useEditGuardian = (guardian: Pick<GuardianDetail, 'id'>) =>
  useMutation({
    mutationFn: async (changes: z.input<typeof guardianEditSchema>) => {
      await queueGuardianEdit(localDb, guardian.id, guardianEditSchema.parse(changes));
      requestSync();
    },
    networkMode: 'always',
  });
