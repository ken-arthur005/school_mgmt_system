import { type FamilyDetail, familyDetailSchema } from '@school-mgmt/shared';
import { api } from '@/lib/api';
import { useLocal } from '@/lib/sync/use-local';
import { familyDetail, familyList } from '@/lib/sync/views';
import { useSave } from '@/lib/use-save';

export const FAMILY_PAGE_SIZE = 30;

/** All families a page at a time, or those matching a family or child name. */
export const useFamilies = (q: string, page: number) =>
  useLocal((db, photos) => familyList(db, q, page, FAMILY_PAGE_SIZE, photos), [q, page]);

export const useFamily = (id: string) =>
  useLocal((db, photos) => familyDetail(db, id, photos), [id], 'This family');

function useFamilyChange<Input>(
  path: (input: Input) => string,
  method: 'POST' | 'PATCH',
  body: (input: Input) => unknown,
) {
  return useSave(
    (input: Input) => api(path(input), familyDetailSchema, { method, body: body(input) }),
    (family: FamilyDetail) => ['family', family.id],
  );
}

export const useRenameFamily = (id: string) =>
  useFamilyChange<{ name: string }>(
    () => `/families/${id}`,
    'PATCH',
    (change) => change,
  );

export const useAddFamilyChild = (id: string) =>
  useFamilyChange<{ studentId: string; move: boolean }>(
    () => `/families/${id}/students`,
    'POST',
    (change) => change,
  );

export const useRemoveFamilyChild = (id: string) =>
  useFamilyChange<{ studentId: string }>(
    ({ studentId }) => `/families/${id}/students/${studentId}/remove`,
    'POST',
    () => undefined,
  );
