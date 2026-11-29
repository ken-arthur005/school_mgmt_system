import { useQuery } from '@tanstack/react-query';
import { type Action, can, type Me, meSchema, reachFor } from '@school-mgmt/shared';
import { api, OfflineError } from '@/lib/api';
import { localDb, readMeta, writeMeta } from '@/lib/sync/db';
import { useLocal } from '@/lib/sync/use-local';
import { classList, homeSummary } from '@/lib/sync/views';

/**
 * Who is signed in. Asked of the API when online and kept on this device, so the app still opens
 * (with the right menus) without internet.
 */
export const meQuery = {
  queryKey: ['me'],
  queryFn: async ({ signal }: { signal: AbortSignal }): Promise<Me> => {
    try {
      const me = await api('/me', meSchema, { signal });
      await writeMeta(localDb, 'me', me);
      return me;
    } catch (error) {
      const saved = error instanceof OfflineError ? await readMeta(localDb, 'me') : undefined;
      if (saved === undefined) throw error;
      return saved;
    }
  },
  staleTime: 5 * 60_000,
};

export const useMe = () => useQuery(meQuery);

export function useHomeSummary() {
  const me = useMe().data;
  return useLocal(
    (db) => (me === undefined ? Promise.resolve(undefined) : homeSummary(db, me)),
    [me],
  );
}

export function useClasses() {
  const me = useMe().data;
  return useLocal(
    (db) => (me === undefined ? Promise.resolve(undefined) : classList(db, me)),
    [me],
  );
}

/** Whether to show a button. Cosmetic only: the API decides (Golden rule 4). */
export function useCan(action: Action): boolean {
  const me = useMe();
  return me.data !== undefined && can(me.data.roles, action);
}

/**
 * Whether the user's permission covers a student in this class: office roles cover everyone, a
 * class teacher only their own class.
 */
export function coversClass(me: Me, action: Action, className: string | null): boolean {
  const reaches = reachFor(me.roles, action);
  if (reaches.includes('school')) return true;
  return reaches.includes('form_classes') && me.formClasses.some((c) => c.name === className);
}
