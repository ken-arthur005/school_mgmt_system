import {
  type StaffCreate,
  type StaffDetail,
  staffDetailSchema,
  type StaffEdit,
  staffListResponseSchema,
  type StaffRoles,
  temporaryPasswordSchema,
} from '@school-mgmt/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useSave } from '@/lib/use-save';

const staffKey = (id: string) => ['staff', id];
const keyOf = (person: StaffDetail) => staffKey(person.id);

export const useStaffList = () =>
  useQuery({
    queryKey: ['staff'],
    queryFn: ({ signal }) => api('/staff', staffListResponseSchema, { signal }),
  });

export const useStaffMember = (id: string) =>
  useQuery({
    queryKey: staffKey(id),
    queryFn: ({ signal }) => api(`/staff/${id}`, staffDetailSchema, { signal }),
  });

export const useSaveStaff = () =>
  useSave(
    (
      input: { kind: 'add'; value: StaffCreate } | { kind: 'edit'; id: string; value: StaffEdit },
    ) =>
      input.kind === 'add'
        ? api('/staff', staffDetailSchema, { method: 'POST', body: input.value })
        : api(`/staff/${input.id}`, staffDetailSchema, { method: 'PATCH', body: input.value }),
    keyOf,
  );

export const useSetRoles = (id: string) =>
  useSave(
    (body: StaffRoles) =>
      api(`/staff/${id}/login/roles`, staffDetailSchema, { method: 'PUT', body }),
    keyOf,
  );

export const useSwitchLogin = (id: string) =>
  useSave(
    (on: boolean) =>
      api(`/staff/${id}/login/${on ? 'on' : 'off'}`, staffDetailSchema, { method: 'POST' }),
    keyOf,
  );

// These two answer with a temporary password, so the answer goes only to the screen that shows it
// and isn't kept with the other loaded data.
export const useGiveLogin = (id: string) =>
  useSave((body: StaffRoles) =>
    api(`/staff/${id}/login`, temporaryPasswordSchema, { method: 'POST', body }),
  );

export const useResetPassword = (id: string) =>
  useSave(() =>
    api(`/staff/${id}/login/reset-password`, temporaryPasswordSchema, { method: 'POST' }),
  );
