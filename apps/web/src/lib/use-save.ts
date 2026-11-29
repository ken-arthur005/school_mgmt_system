import { useMutation, useQueryClient } from '@tanstack/react-query';
import { requestSync } from '@/lib/sync/engine';

/**
 * A change sent straight to the API (it needs a connection). Afterwards every loaded screen
 * refreshes, and sync fetches the change into this device's copy, which most screens read.
 */
export function useSave<Input, Result>(
  send: (input: Input) => Promise<Result>,
  /** Where the answer belongs, so the screen updates at once. */
  cacheAs?: (result: Result) => readonly unknown[],
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: send,
    onSuccess: (result) => {
      if (cacheAs !== undefined) queryClient.setQueryData(cacheAs(result), result);
      void queryClient.invalidateQueries();
      requestSync();
    },
  });
}
