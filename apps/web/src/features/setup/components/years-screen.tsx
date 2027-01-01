import { formatDate, uuidv7, type Year, yearEditSchema } from '@school-mgmt/shared';
import { Link } from '@tanstack/react-router';
import { ChevronRight, Plus } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { PageHeader } from '@/components/page-header';
import { Panel } from '@/components/panel';
import { EmptyState, ListSkeleton, Loaded } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input } from '@/components/ui/field';
import { payloadResolver } from '@/lib/form-resolver';
import { setupCopy } from '../copy';
import { useSaveYear, useYears } from '../hooks';
import { SaveBar, YearStateBadge } from './setup-parts';

const copy = setupCopy.years;

interface Values {
  name: string;
  startsOn: string;
  endsOn: string;
}

/** The name after the newest year's: 2026/2027 → 2027/2028. */
export function nextYearName(years: readonly Pick<Year, 'name'>[]): string {
  const last = /^\d{4}\/(\d{4})$/.exec(years[0]?.name ?? '')?.[1];
  return last === undefined ? '' : `${last}/${Number(last) + 1}`;
}

/** Adds a year, or changes one. */
export function YearDialog({
  year,
  suggestedName = '',
  onClose,
}: {
  year?: Year;
  suggestedName?: string;
  onClose: () => void;
}) {
  const save = useSaveYear();
  // Made once, so pressing Save again after a lost connection can't add the year twice.
  const [newId] = useState(uuidv7);
  const { register, handleSubmit, formState } = useForm<Values>({
    defaultValues: {
      name: year?.name ?? suggestedName,
      startsOn: year?.startsOn ?? '',
      endsOn: year?.endsOn ?? '',
    },
    resolver: payloadResolver(yearEditSchema, (values: Values) => values),
  });
  const { errors } = formState;
  const submit = handleSubmit((value) => {
    save.mutate(
      year === undefined
        ? { kind: 'add', value: { id: newId, ...value } }
        : { kind: 'edit', id: year.id, value },
      {
        onSuccess: () => {
          toast.success(setupCopy.saved);
          onClose();
        },
      },
    );
  });
  return (
    <Dialog onClose={onClose} title={year === undefined ? copy.addTitle : copy.editTitle}>
      <form onSubmit={(event) => void submit(event)} noValidate className="flex flex-col gap-4">
        <Field label={copy.name} hint={copy.nameHint} error={errors.name?.message}>
          {(field) => <Input {...field} {...register('name')} autoComplete="off" />}
        </Field>
        <Field label={copy.startsOn} error={errors.startsOn?.message}>
          {(field) => <Input {...field} {...register('startsOn')} type="date" />}
        </Field>
        <Field label={copy.endsOn} error={errors.endsOn?.message}>
          {(field) => <Input {...field} {...register('endsOn')} type="date" />}
        </Field>
        <SaveBar error={save.error} busy={save.isPending} />
      </form>
    </Dialog>
  );
}

export function YearsScreen() {
  const years = useYears();
  const [adding, setAdding] = useState(false);
  return (
    <>
      <PageHeader
        title={copy.title}
        back
        help={copy.help}
        actions={
          years.data && (
            <Button
              needsInternet
              onClick={() => {
                setAdding(true);
              }}
            >
              <Plus aria-hidden />
              {copy.addTitle}
            </Button>
          )
        }
      />
      <Panel>
        <Loaded query={years} skeleton={<ListSkeleton rows={2} />}>
          {({ items }) =>
            items.length === 0 ? (
              <EmptyState title={copy.empty} />
            ) : (
              <ul className="divide-y">
                {items.map((year) => (
                  <li key={year.id}>
                    <Link
                      to="/setup/years/$yearId"
                      params={{ yearId: year.id }}
                      className="flex min-h-16 items-center gap-3 rounded-lg px-2 py-2 transition-colors outline-none hover:bg-secondary focus-visible:ring-[3px] focus-visible:ring-ring/60"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2 font-semibold">
                          {year.name}
                          <YearStateBadge state={year.state} />
                        </span>
                        <span className="block text-sm text-muted-foreground">
                          {formatDate(year.startsOn)} to {formatDate(year.endsOn)} ·{' '}
                          {copy.classes(year.classCount)}
                        </span>
                      </span>
                      <ChevronRight className="size-5 text-muted-foreground" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Panel>
      {adding && (
        <YearDialog
          suggestedName={nextYearName(years.data?.items ?? [])}
          onClose={() => {
            setAdding(false);
          }}
        />
      )}
    </>
  );
}
