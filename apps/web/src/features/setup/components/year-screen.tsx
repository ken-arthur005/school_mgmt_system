import {
  formatDate,
  type Term,
  TERM_NUMBERS,
  type TermEdit,
  termEditSchema,
  type Year,
} from '@school-mgmt/shared';
import { useNavigate } from '@tanstack/react-router';
import { Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { PageHeader } from '@/components/page-header';
import { Details, Panel } from '@/components/panel';
import { ErrorState, Loaded } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input } from '@/components/ui/field';
import { ApiError } from '@/lib/api';
import { payloadResolver } from '@/lib/form-resolver';
import { setupCopy } from '../copy';
import { useRemoveYear, useSetTerm, useYears } from '../hooks';
import { removeWithUndo, SaveBar, YearStateBadge } from './setup-parts';
import { YearDialog } from './years-screen';

const { years: copy, terms: termCopy } = setupCopy;

type Values = Record<keyof TermEdit, string>;

/** Empty break boxes mean "no break set". */
const toTerm = (values: Values): TermEdit => ({
  startsOn: values.startsOn,
  endsOn: values.endsOn,
  midTermBreakStartsOn: values.midTermBreakStartsOn || null,
  midTermBreakEndsOn: values.midTermBreakEndsOn || null,
});

export function TermDialog({
  yearId,
  number,
  term,
  onClose,
}: {
  yearId: string;
  number: number;
  term: Term | undefined;
  onClose: () => void;
}) {
  const save = useSetTerm(yearId);
  const { register, handleSubmit, formState } = useForm<Values>({
    defaultValues: {
      startsOn: term?.startsOn ?? '',
      endsOn: term?.endsOn ?? '',
      midTermBreakStartsOn: term?.midTermBreakStartsOn ?? '',
      midTermBreakEndsOn: term?.midTermBreakEndsOn ?? '',
    },
    resolver: payloadResolver(termEditSchema, toTerm),
  });
  const { errors } = formState;
  const submit = handleSubmit((values) => {
    save.mutate(
      { number, term: toTerm(values) },
      {
        onSuccess: () => {
          toast.success(setupCopy.saved);
          onClose();
        },
      },
    );
  });
  const date = (name: keyof Values, label: string, hint?: string) => (
    <Field label={label} hint={hint} error={errors[name]?.message}>
      {(field) => <Input {...field} {...register(name)} type="date" />}
    </Field>
  );
  return (
    <Dialog onClose={onClose} title={termCopy.name(number)}>
      <form onSubmit={(event) => void submit(event)} noValidate className="flex flex-col gap-4">
        {date('startsOn', copy.startsOn)}
        {date('endsOn', copy.endsOn)}
        {date('midTermBreakStartsOn', termCopy.breakStartsOn)}
        {date('midTermBreakEndsOn', termCopy.breakEndsOn, termCopy.breakHint)}
        <SaveBar error={save.error} busy={save.isPending} />
      </form>
    </Dialog>
  );
}

const range = (from: string, to: string) => `${formatDate(from)} to ${formatDate(to)}`;

function YearPage({ year }: { year: Year }) {
  const navigate = useNavigate();
  const remove = useRemoveYear();
  const [editing, setEditing] = useState<'year' | number>();
  const close = () => {
    setEditing(undefined);
  };
  const term = (number: number) => year.terms.find((item) => item.number === number);

  return (
    <>
      <PageHeader title={year.name} back help={copy.help} />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Panel
          title={copy.dates}
          action={
            <Button
              needsInternet
              variant="secondary"
              onClick={() => {
                setEditing('year');
              }}
            >
              <Pencil aria-hidden />
              {setupCopy.change}
            </Button>
          }
        >
          <div className="mb-3">
            <YearStateBadge state={year.state} />
          </div>
          <Details
            items={[
              [copy.startsOn, formatDate(year.startsOn)],
              [copy.endsOn, formatDate(year.endsOn)],
            ]}
          />
          {year.classCount === 0 ? (
            <Button
              needsInternet
              variant="outline"
              className="mt-4"
              busy={remove.isPending}
              onClick={() =>
                void removeWithUndo(remove, year.id, year.name).then((done) => {
                  if (done) void navigate({ to: '/setup/years', replace: true });
                })
              }
            >
              <Trash2 aria-hidden />
              {setupCopy.remove}
            </Button>
          ) : (
            <p className="mt-4 text-sm text-muted-foreground">
              {copy.classes(year.classCount)}. {copy.removeHint}
            </p>
          )}
        </Panel>
        {TERM_NUMBERS.map((number) => {
          const set = term(number);
          return (
            <Panel
              key={number}
              title={termCopy.name(number)}
              action={
                <Button
                  needsInternet
                  variant="secondary"
                  aria-label={`${set === undefined ? termCopy.set : setupCopy.change} ${termCopy.name(number)}`}
                  onClick={() => {
                    setEditing(number);
                  }}
                >
                  {set === undefined ? termCopy.set : setupCopy.change}
                </Button>
              }
            >
              {set === undefined ? (
                <p className="text-muted-foreground">{termCopy.notSet}</p>
              ) : (
                <Details
                  items={[
                    [copy.dates, range(set.startsOn, set.endsOn)],
                    [
                      termCopy.break,
                      set.midTermBreakStartsOn === null || set.midTermBreakEndsOn === null
                        ? null
                        : range(set.midTermBreakStartsOn, set.midTermBreakEndsOn),
                    ],
                  ]}
                />
              )}
            </Panel>
          );
        })}
      </div>
      {editing === 'year' && <YearDialog year={year} onClose={close} />}
      {typeof editing === 'number' && (
        <TermDialog yearId={year.id} number={editing} term={term(editing)} onClose={close} />
      )}
    </>
  );
}

export function YearScreen({ yearId }: { yearId: string }) {
  const years = useYears();
  return (
    <Loaded query={years}>
      {({ items }) => {
        const year = items.find((item) => item.id === yearId);
        return year === undefined ? (
          <ErrorState
            error={new ApiError(404, 'not_found', 'We could not find this academic year.')}
          />
        ) : (
          <YearPage year={year} />
        );
      }}
    </Loaded>
  );
}
