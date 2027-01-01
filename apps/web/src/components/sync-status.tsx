import { useLiveQuery } from 'dexie-react-hooks';
import { CircleAlert, CloudCheck, CloudUpload, LoaderCircle, WifiOff } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { guardianCopy } from '@/features/guardians/copy';
import { localDb, type SyncProblem } from '@/lib/sync/db';
import { useSyncState } from '@/lib/sync/engine';
import { syncCopy, syncMessage } from '@/lib/sync/status';
import { useOnline } from '@/lib/use-online';
import { cn } from '@/lib/utils';

const fieldLabel = (field: string) =>
  (guardianCopy.labels as Record<string, string | undefined>)[field] ?? field;

const whoFor = ({ kind, who }: SyncProblem) => {
  if (who !== '') return who;
  return kind === 'class_list_check' ? syncCopy.someClass : syncCopy.someParent;
};
const whatChanged = ({ kind, fields }: SyncProblem) =>
  kind === 'class_list_check' ? syncCopy.classList : fields.map(fieldLabel).join(', ');

/** Changes the server refused, undone on this device, with its reasons. */
function ProblemsDialog({ onClose }: { onClose: () => void }) {
  const problems = useLiveQuery(() => localDb.problems.orderBy('at').reverse().toArray(), []);
  return (
    <Dialog onClose={onClose} title={syncCopy.problemsTitle} description={syncCopy.problemsIntro}>
      <ul className="flex flex-col gap-3">
        {(problems ?? []).map((problem) => (
          <li key={problem.id} className="rounded-lg border p-3">
            <p className="font-semibold">{whoFor(problem)}</p>
            <p className="text-sm text-muted-foreground">{whatChanged(problem)}</p>
            {problem.note !== undefined && (
              <p className="mt-1 break-words">{syncCopy.youWrote(problem.note)}</p>
            )}
            <p className="mt-1">{problem.message}</p>
            <Button
              variant="ghost"
              className="mt-1 px-0"
              onClick={() => void localDb.problems.delete(problem.id)}
            >
              {syncCopy.dismiss}
            </Button>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}

/** One line under the top bar on every screen: whether everything has reached the school server. */
export function SyncStatus() {
  const online = useOnline();
  const state = useSyncState();
  const unsent = useLiveQuery(() => localDb.outbox.count(), []) ?? 0;
  const problems = useLiveQuery(() => localDb.problems.count(), []) ?? 0;
  const [open, setOpen] = useState(false);
  const message = syncMessage({ online, unsent, problems, state });

  const icon = {
    saved: online ? <CloudCheck aria-hidden /> : <WifiOff aria-hidden />,
    waiting: <CloudUpload aria-hidden />,
    sending: <LoaderCircle aria-hidden className="animate-spin motion-reduce:animate-none" />,
    problems: <CircleAlert aria-hidden />,
  }[message];
  const text =
    message === 'saved' && !online
      ? `${syncCopy.saved}. ${syncCopy.offlineHint}`
      : syncCopy[message];
  const tone = cn(
    'flex min-h-9 w-full items-center gap-2 px-4 text-sm font-semibold md:px-8 print:hidden [&_svg]:size-4 [&_svg]:shrink-0',
    message === 'saved' && online && 'text-muted-foreground',
    (message === 'waiting' || (message === 'saved' && !online)) &&
      'bg-warning text-warning-foreground',
    message === 'problems' && 'bg-destructive text-destructive-foreground',
  );

  if (message === 'problems') {
    return (
      <>
        <button
          type="button"
          className={cn(tone, 'min-h-11 text-left')}
          onClick={() => {
            setOpen(true);
          }}
        >
          {icon}
          {text}
        </button>
        {open && (
          <ProblemsDialog
            onClose={() => {
              setOpen(false);
            }}
          />
        )}
      </>
    );
  }
  return (
    <p role="status" className={tone}>
      {icon}
      {text}
    </p>
  );
}
