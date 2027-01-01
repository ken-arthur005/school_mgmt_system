import {
  classEditSchema,
  type SetupClass,
  type SetupLevel,
  uuidv7,
  type Year,
} from '@school-mgmt/shared';
import { BookOpen, Plus } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { PageHeader } from '@/components/page-header';
import { Panel } from '@/components/panel';
import { EmptyState, Loaded } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Checkbox, Field, Input } from '@/components/ui/field';
import { payloadResolver } from '@/lib/form-resolver';
import { setupCopy } from '../copy';
import {
  useRemoveClass,
  useSaveClass,
  useSetLevelSubjects,
  useSetupClasses,
  useSubjects,
} from '../hooks';
import { EditButton, RemoveButton, SaveBar, SetupRow, WithYear } from './setup-parts';

const copy = setupCopy.classes;

/** The next free letter where classes have letters; empty where there is no class yet. */
export function nextLetter(classes: readonly Pick<SetupClass, 'stream'>[]): string {
  const used = new Set(classes.map((row) => row.stream));
  if (used.size === 0) return '';
  return Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ').find((letter) => !used.has(letter)) ?? '';
}

interface Values {
  stream: string;
}
const toClass = ({ stream }: Values) => ({ stream: stream.trim() === '' ? null : stream });

function ClassDialog({
  yearId,
  level,
  existing,
  onClose,
}: {
  yearId: string;
  level: SetupLevel;
  existing: SetupClass | undefined;
  onClose: () => void;
}) {
  const save = useSaveClass();
  const [newId] = useState(uuidv7);
  const { register, handleSubmit, formState } = useForm<Values>({
    defaultValues: {
      stream: existing === undefined ? nextLetter(level.classes) : (existing.stream ?? ''),
    },
    resolver: payloadResolver(classEditSchema, toClass),
  });
  const submit = handleSubmit((values) => {
    const value = toClass(values);
    save.mutate(
      existing === undefined
        ? {
            kind: 'add',
            value: { id: newId, academicYearId: yearId, levelId: level.id, ...value },
          }
        : { kind: 'edit', id: existing.id, value },
      {
        onSuccess: () => {
          toast.success(setupCopy.saved);
          onClose();
        },
      },
    );
  });
  return (
    <Dialog
      onClose={onClose}
      title={existing === undefined ? copy.addTitle(level.name) : copy.editTitle(existing.name)}
    >
      <form onSubmit={(event) => void submit(event)} noValidate className="flex flex-col gap-4">
        <Field label={copy.letter} hint={copy.letterHint} error={formState.errors.stream?.message}>
          {(field) => <Input {...field} {...register('stream')} maxLength={1} autoComplete="off" />}
        </Field>
        <SaveBar error={save.error} busy={save.isPending} />
      </form>
    </Dialog>
  );
}

function SubjectsDialog({
  yearId,
  level,
  onClose,
}: {
  yearId: string;
  level: SetupLevel;
  onClose: () => void;
}) {
  const subjects = useSubjects();
  const save = useSetLevelSubjects(level.id);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set(level.subjectIds));
  return (
    <Dialog
      onClose={onClose}
      title={copy.subjectsTitle(level.name)}
      description={copy.subjectsHint}
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate(
            { academicYearId: yearId, subjectIds: [...ticked] },
            {
              onSuccess: () => {
                toast.success(setupCopy.saved);
                onClose();
              },
            },
          );
        }}
      >
        <Loaded query={subjects}>
          {({ items }) => (
            <div>
              {items.map((subject) => (
                <Checkbox
                  key={subject.id}
                  label={subject.name}
                  checked={ticked.has(subject.id)}
                  onChange={(event) => {
                    const next = new Set(ticked);
                    if (event.target.checked) next.add(subject.id);
                    else next.delete(subject.id);
                    setTicked(next);
                  }}
                />
              ))}
            </div>
          )}
        </Loaded>
        <SaveBar error={save.error} busy={save.isPending} />
      </form>
    </Dialog>
  );
}

type Open =
  | { kind: 'class'; level: SetupLevel; existing?: SetupClass }
  | { kind: 'subjects'; level: SetupLevel };

function YearClasses({ year }: { year: Year }) {
  const list = useSetupClasses(year.id);
  const remove = useRemoveClass();
  const [open, setOpen] = useState<Open>();
  const close = () => {
    setOpen(undefined);
  };
  const mayChange = year.state !== 'past';
  return (
    <Loaded query={list}>
      {({ levels }) => (
        <>
          {levels.length === 0 && <EmptyState title={setupCopy.levels.empty} />}
          <div className="grid items-start gap-4 lg:grid-cols-2">
            {levels.map((level) => (
              <Panel key={level.id} title={level.name}>
                {level.classes.length === 0 ? (
                  <p className="text-muted-foreground">{copy.none}</p>
                ) : (
                  <ul className="divide-y">
                    {level.classes.map((row) => (
                      <SetupRow
                        key={row.id}
                        title={row.name}
                        detail={copy.students(row.studentCount)}
                      >
                        {mayChange && (
                          <>
                            <EditButton
                              name={row.name}
                              onClick={() => {
                                setOpen({ kind: 'class', level, existing: row });
                              }}
                            />
                            {row.studentCount === 0 && (
                              <RemoveButton id={row.id} name={row.name} change={remove} />
                            )}
                          </>
                        )}
                      </SetupRow>
                    ))}
                  </ul>
                )}
                <div className="mt-3 flex flex-wrap gap-2">
                  {mayChange && (
                    <Button
                      needsInternet
                      variant="secondary"
                      aria-label={copy.addTitle(level.name)}
                      onClick={() => {
                        setOpen({ kind: 'class', level });
                      }}
                    >
                      <Plus aria-hidden />
                      {copy.addClass}
                    </Button>
                  )}
                  {level.classes.length > 0 &&
                    (mayChange ? (
                      <Button
                        needsInternet
                        variant="outline"
                        aria-label={`${copy.subjectsTitle(level.name)}: ${copy.subjects(level.subjectIds.length)}`}
                        onClick={() => {
                          setOpen({ kind: 'subjects', level });
                        }}
                      >
                        <BookOpen aria-hidden />
                        {copy.subjects(level.subjectIds.length)}
                      </Button>
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        {copy.subjects(level.subjectIds.length)}
                      </p>
                    ))}
                </div>
              </Panel>
            ))}
          </div>
          {open?.kind === 'class' && (
            <ClassDialog
              yearId={year.id}
              level={open.level}
              existing={open.existing}
              onClose={close}
            />
          )}
          {open?.kind === 'subjects' && (
            <SubjectsDialog yearId={year.id} level={open.level} onClose={close} />
          )}
        </>
      )}
    </Loaded>
  );
}

export function ClassesSetupScreen(props: {
  yearId: string | undefined;
  onYear: (yearId: string) => void;
}) {
  return (
    <>
      <PageHeader title={copy.title} back help={copy.help} />
      <WithYear {...props}>{(year) => <YearClasses key={year.id} year={year} />}</WithYear>
    </>
  );
}
