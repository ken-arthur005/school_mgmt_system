import { photoLinksResponseSchema } from '@school-mgmt/shared';
import { useQuery } from '@tanstack/react-query';
import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { useOnline } from '@/lib/use-online';
import { type LocalDb, localDb } from './db';
import { PhotoBook, type PhotoRef } from './views';

/** Signed photo links last 10 minutes on the server; refresh a little before. */
const LINKS_FRESH_MS = 9 * 60_000;
const LINKS_PER_CALL = 100;

const refsKey = (refs: readonly PhotoRef[]) =>
  [...new Set(refs.map((ref) => `${ref.kind}:${ref.id}`))].sort().join(',');

/** Photo links for these people, fetched when online. Faces show initials until then. */
function usePhotoLinks(key: string): ReadonlyMap<string, string> {
  const online = useOnline();
  const query = useQuery({
    queryKey: ['photo-links', key],
    queryFn: async ({ signal }) => {
      const items = key.split(',').map((entry) => {
        const [kind = 'student', id = ''] = entry.split(':');
        return { kind: kind as PhotoRef['kind'], id };
      });
      const links = new Map<string, string>();
      for (let start = 0; start < items.length; start += LINKS_PER_CALL) {
        const answer = await api('/photos/links', photoLinksResponseSchema, {
          method: 'POST',
          body: { items: items.slice(start, start + LINKS_PER_CALL) },
          signal,
        });
        for (const { id, url } of answer.links) links.set(id, url);
      }
      return links;
    },
    enabled: online && key !== '',
    staleTime: LINKS_FRESH_MS,
    refetchInterval: LINKS_FRESH_MS,
  });
  return query.data ?? EMPTY;
}

const EMPTY: ReadonlyMap<string, string> = new Map();

/** "Not on this device": out of reach, or not downloaded. Shown like the API's 404. */
export const notOnDevice = (what: string) =>
  new ApiError(
    404,
    'not_on_device',
    `${what} is not on this device. They may not be one of yours.`,
  );

export interface LocalResult<T> {
  data: T | undefined;
  error: unknown;
  refetch: () => void;
}

/**
 * Reads screen data from this device's copy and keeps it live: when sync stores new rows the
 * screen updates by itself. `load` returns null when the record isn't on this device, and
 * undefined while it can't run yet (e.g. waiting for who is signed in).
 */
export function useLocal<T>(
  load: (db: LocalDb, photos: PhotoBook) => Promise<T | null | undefined>,
  deps: readonly unknown[],
  /** Who or what the screen is about, for the "not on this device" message. */
  what = 'This',
): LocalResult<T> {
  const [wantedKey, setWantedKey] = useState('');
  const links = usePhotoLinks(wantedKey);
  const result = useLiveQuery(async () => {
    const photos = new PhotoBook(links);
    const value = await load(localDb, photos);
    return { value, wanted: refsKey(photos.wanted) };
  }, [...deps, links]);
  if (result !== undefined && result.wanted !== wantedKey) {
    // Which photos the screen shows is only known after building it; fetch those next.
    setWantedKey(result.wanted);
  }
  return useMemo(() => {
    const noop = () => undefined;
    if (result?.value === undefined) return { data: undefined, error: null, refetch: noop };
    if (result.value === null) return { data: undefined, error: notOnDevice(what), refetch: noop };
    return { data: result.value, error: null, refetch: noop };
  }, [result, what]);
}
