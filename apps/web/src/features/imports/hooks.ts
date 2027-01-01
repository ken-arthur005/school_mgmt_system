import {
  IMPORT_CONTENT_TYPE,
  importCheckSchema,
  type ImportClasses,
  type ImportColumns,
  type ImportDecisions,
  type ImportDraftResponse,
  importDraftResponseSchema,
  type ImportJob,
  importJobSchema,
  type ImportLeftOut,
  importUploadResponseSchema,
} from '@school-mgmt/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '@/lib/api';
import { useSave } from '@/lib/use-save';

// Importing needs the internet throughout: the checks run on the server.

const DRAFT = ['imports', 'draft'];
const checkKey = (id: string) => ['imports', 'check', id];

export const useImportDraft = () =>
  useQuery({
    queryKey: DRAFT,
    queryFn: ({ signal }) => api('/imports/draft', importDraftResponseSchema, { signal }),
  });

export const useImportCheck = (id: string) =>
  useQuery({
    queryKey: checkKey(id),
    queryFn: ({ signal }) => api(`/imports/${id}/check`, importCheckSchema, { signal }),
  });

/** Puts the import on screen and works out its check again. */
function useImportChange<Input, Result>(
  send: (input: Input) => Promise<Result>,
  jobOf: (result: Result) => ImportJob | undefined,
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: send,
    onSuccess: async (result) => {
      const job = jobOf(result);
      if (job === undefined) return;
      client.setQueryData<ImportDraftResponse>(DRAFT, {
        job: job.status === 'draft' ? job : null,
      });
      // Waited for, so a button stays busy until the screen shows its effect.
      await client.invalidateQueries({ queryKey: checkKey(job.id) });
    },
    onError: async (error) => {
      // Someone else finished it, or changed a record: show how things are now.
      if (error instanceof ApiError && (error.status === 409 || error.status === 404)) {
        await client.invalidateQueries({ queryKey: ['imports'] });
      }
    },
  });
}

interface Upload {
  file: File;
  sheet?: number;
  /** The unfinished import this corrects. */
  replaces?: string | undefined;
}

export const useUploadImport = () =>
  useImportChange(
    ({ file, sheet, replaces }: Upload) => {
      const query = new URLSearchParams({
        ...(sheet === undefined ? {} : { sheet: String(sheet) }),
        ...(replaces === undefined ? {} : { replaces }),
      });
      return api(`/imports?${query.toString()}`, importUploadResponseSchema, {
        method: 'POST',
        file: new Blob([file], { type: IMPORT_CONTENT_TYPE }),
      });
    },
    (answer) => (answer.kind === 'job' ? answer.job : undefined),
  );

const usePart = <Body>(id: string, part: string) =>
  useImportChange(
    (body: Body) => api(`/imports/${id}/${part}`, importJobSchema, { method: 'PUT', body }),
    (job) => job,
  );

export const useSetColumns = (id: string) => usePart<ImportColumns>(id, 'columns');
export const useSetClassNames = (id: string) => usePart<ImportClasses>(id, 'classes');
export const useLeaveOut = (id: string) => usePart<ImportLeftOut>(id, 'left-out');
export const useDecide = (id: string) => usePart<ImportDecisions>(id, 'decisions');
export const useSetConsent = (id: string) => usePart<{ confirmed: boolean }>(id, 'consent');

export const useDiscardImport = (id: string) =>
  useImportChange(
    () => api(`/imports/${id}/discard`, importJobSchema, { method: 'POST' }),
    (job) => job,
  );

/** Adds everyone. Afterwards every screen refreshes and the new students sync to this device. */
export const useRunImport = (id: string) => {
  const client = useQueryClient();
  const save = useSave((fingerprint: string) =>
    api(`/imports/${id}/run`, importJobSchema, { method: 'POST', body: { fingerprint } }),
  );
  return {
    ...save,
    refresh: () => client.invalidateQueries({ queryKey: checkKey(id) }),
  };
};
