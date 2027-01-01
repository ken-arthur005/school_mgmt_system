import type { Year } from '@school-mgmt/shared';
import { Pencil, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { toast } from 'sonner';
import { Badge, type BadgeTone } from '@/components/panel';
import { EmptyState, Loaded } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Field, FormError, Select } from '@/components/ui/field';
import { errorMessage } from '@/lib/api';
import { setupCopy as copy } from '../copy';
import { useYears } from '../hooks';

const STATE_TONES: Record<Year['state'], BadgeTone> = {
  past: 'plain',
  current: 'gold',
  future: 'good',
};
export function YearStateBadge({ state }: { state: Year['state'] }) {
  return <Badge tone={STATE_TONES[state]}>{copy.years.states[state]}</Badge>;
}

/** One line of a setup list, with its buttons. */
export function SetupRow({
  title,
  detail,
  children,
}: {
  title: ReactNode;
  detail?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <li className="flex min-h-16 items-center gap-1 py-2">
      <div className="min-w-0 flex-1">
        <p className="font-semibold break-words">{title}</p>
        {detail && <p className="text-sm text-muted-foreground">{detail}</p>}
      </div>
      {children}
    </li>
  );
}

export function EditButton({ name, onClick }: { name: string; onClick: () => void }) {
  return (
    <Button
      needsInternet
      variant="ghost"
      size="icon"
      aria-label={`${copy.change} ${name}`}
      onClick={onClick}
    >
      <Pencil aria-hidden />
    </Button>
  );
}

interface RemoveChange {
  isPending: boolean;
  mutateAsync: (input: { id: string; putBack?: boolean }) => Promise<unknown>;
}

/** Takes something away straight away, with "Undo" on the message. */
export async function removeWithUndo(change: RemoveChange, id: string, name: string) {
  const attempt = async (putBack: boolean) => {
    try {
      await change.mutateAsync({ id, putBack });
      return true;
    } catch (error) {
      toast.error(errorMessage(error));
      return false;
    }
  };
  if (!(await attempt(false))) return false;
  toast(copy.removed(name), {
    action: {
      label: copy.undo,
      onClick: () =>
        void attempt(true).then((done) => {
          if (done) toast.success(copy.restored);
        }),
    },
  });
  return true;
}

export function RemoveButton({
  id,
  name,
  change,
}: {
  id: string;
  name: string;
  change: RemoveChange;
}) {
  return (
    <Button
      needsInternet
      variant="ghost"
      size="icon"
      aria-label={`${copy.remove} ${name}`}
      disabled={change.isPending}
      onClick={() => void removeWithUndo(change, id, name)}
    >
      <Trash2 aria-hidden />
    </Button>
  );
}

/** The problem with a save, and its button. */
export function SaveBar({ error, busy }: { error: unknown; busy: boolean }) {
  return (
    <>
      <FormError message={error === null ? undefined : errorMessage(error)} />
      <Button needsInternet type="submit" size="lg" busy={busy}>
        {copy.save}
      </Button>
    </>
  );
}

/**
 * Lets someone choose a year, then shows that year. Starts on the current one, or the first to
 * come before any has begun.
 */
export function WithYear({
  yearId,
  onYear,
  children,
}: {
  yearId: string | undefined;
  onYear: (yearId: string) => void;
  children: (year: Year) => ReactNode;
}) {
  const years = useYears();
  return (
    <Loaded query={years}>
      {({ items }) => {
        const year =
          items.find((item) => item.id === yearId) ??
          items.find((item) => item.state === 'current') ??
          items.at(-1);
        if (year === undefined) return <EmptyState title={copy.noYears} />;
        return (
          <div className="flex flex-col gap-4">
            <div className="max-w-xs">
              <Field label={copy.year}>
                {(field) => (
                  <Select
                    {...field}
                    value={year.id}
                    onChange={(event) => {
                      onYear(event.target.value);
                    }}
                  >
                    {items.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name} ({copy.years.states[item.state]})
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </div>
            {year.state === 'past' && <p className="text-muted-foreground">{copy.pastYear}</p>}
            {children(year)}
          </div>
        );
      }}
    </Loaded>
  );
}
