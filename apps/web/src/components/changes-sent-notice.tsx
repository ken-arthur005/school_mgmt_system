import { CloudCheck } from 'lucide-react';
import { useEffect } from 'react';
import { toast } from 'sonner';
import { onChangesDelivered } from '@/lib/sync/engine';
import { syncCopy } from '@/lib/sync/status';

/** A pop-up when changes saved without internet have reached the school server. */
export function ChangesSentNotice() {
  useEffect(
    () =>
      onChangesDelivered((count) => {
        toast.success(syncCopy.deliveredTitle, {
          description: syncCopy.delivered(count),
          // The cloud pops in just after the message slides down (still for reduced motion).
          icon: (
            <CloudCheck
              aria-hidden
              className="size-5 animate-in delay-150 duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)] zoom-in-0 fill-mode-backwards"
            />
          ),
        });
      }),
    [],
  );
  return null;
}
