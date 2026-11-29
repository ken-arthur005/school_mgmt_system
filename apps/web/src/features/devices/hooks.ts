import { deviceListResponseSchema } from '@school-mgmt/shared';
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from '@/lib/api';
import { useSave } from '@/lib/use-save';

/** Online only: the list lives on the server. */
export const useDevices = () =>
  useQuery({
    queryKey: ['devices'],
    queryFn: ({ signal }) => api('/devices', deviceListResponseSchema, { signal }),
  });

export const useSignOutDevice = () =>
  useSave((id: string) =>
    api(`/devices/${id}/sign-out`, z.object({ ok: z.literal(true) }), { method: 'POST' }),
  );
