import type { ImportCheck, ImportJob } from '@school-mgmt/shared';
import { Details, Panel } from '@/components/panel';
import { Button } from '@/components/ui/button';
import { Checkbox, FormError } from '@/components/ui/field';
import { errorMessage } from '@/lib/api';
import { importCopy } from '../copy';
import { useRunImport, useSetConsent } from '../hooks';

const copy = importCopy.finish;

/** Everything that is about to happen, and the button that does it. */
export function FinishStep({
  job,
  check,
  onDone,
}: {
  job: ImportJob;
  check: ImportCheck;
  onDone: (job: ImportJob) => void;
}) {
  const run = useRunImport(job.id);
  const consent = useSetConsent(job.id);
  const { toAdd } = check;
  const counts: (readonly [string, number])[] = [
    [copy.students, toAdd.students],
    [copy.guardians, toAdd.guardians],
    [copy.existing, check.existing.length],
    [copy.leftOut, check.leftOut.length],
  ];
  const notes: (readonly [string, number])[] = [
    [copy.boarders, toAdd.boarders],
    [copy.noDateOfBirth, toAdd.noDateOfBirth],
    [copy.noAdmissionDate, toAdd.noAdmissionDate],
    [copy.parentsWithoutPhone, toAdd.parentsWithoutPhone],
  ];
  const text = (items: readonly (readonly [string, number])[]) =>
    items.map(([label, value]) => [label, value.toLocaleString('en-GB')] as const);

  return (
    <div className="flex flex-col gap-4">
      <Panel title={copy.title}>
        {toAdd.students === 0 && <p className="mb-3">{copy.nobody}</p>}
        <Details items={text([...counts, ...notes.filter(([, value]) => value > 0)])} />
        {toAdd.noDateOfBirth + toAdd.noAdmissionDate > 0 && (
          <p className="mt-3 text-sm text-muted-foreground">{copy.blanksHint}</p>
        )}
      </Panel>
      {toAdd.classes.length > 0 && (
        <Panel title={copy.classes}>
          <ul className="grid grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-4">
            {toAdd.classes.map((item) => (
              <li key={item.name} className="flex justify-between gap-2">
                <span>{item.name}</span>
                <span className="font-semibold tabular-nums">{item.students}</span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {toAdd.students > 0 && (
        <Panel title={copy.consentTitle}>
          {toAdd.whatsappYes + toAdd.whatsappNo > 0 && (
            <p>{copy.consentFile(toAdd.whatsappYes, toAdd.whatsappNo)}</p>
          )}
          {toAdd.whatsappUnsaid > 0 && (
            <Checkbox
              label={copy.consent}
              hint={copy.consentHint(toAdd.whatsappUnsaid)}
              checked={consent.isPending ? consent.variables.confirmed : job.consentConfirmed}
              disabled={consent.isPending || run.isPending}
              onChange={(event) => {
                consent.mutate({ confirmed: event.target.checked });
              }}
            />
          )}
          <FormError message={consent.error === null ? undefined : errorMessage(consent.error)} />
        </Panel>
      )}
      <FormError message={run.error === null ? undefined : errorMessage(run.error)} />
      {run.isPending && <p role="status">{copy.working}</p>}
      <Button
        needsInternet
        size="lg"
        busy={run.isPending}
        disabled={!check.ready || consent.isPending}
        onClick={() => {
          run.mutate(check.fingerprint, {
            onSuccess: onDone,
            // Refused because something changed: show how things are now.
            onError: () => void run.refresh(),
          });
        }}
      >
        {copy.submit(toAdd.students)}
      </Button>
    </div>
  );
}
