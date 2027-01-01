import { type Level, LEVEL_STAGES, levelEditSchema, uuidv7 } from '@school-mgmt/shared';
import { ArrowDown, ArrowUp, Plus } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import type { z } from 'zod';
import { PageHeader } from '@/components/page-header';
import { Panel } from '@/components/panel';
import { EmptyState, ListSkeleton, Loaded } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select } from '@/components/ui/field';
import { errorMessage } from '@/lib/api';
import { payloadResolver } from '@/lib/form-resolver';
import { STAGE_LABELS } from '@/lib/labels';
import { setupCopy } from '../copy';
import { useLevels, useOrderLevels, useRemoveLevel, useSaveLevel } from '../hooks';
import { EditButton, RemoveButton, SaveBar, SetupRow } from './setup-parts';

const copy = setupCopy.levels;

type Values = z.input<typeof levelEditSchema>;

function LevelDialog({ level, onClose }: { level: Level | undefined; onClose: () => void }) {
  const save = useSaveLevel();
  const [newId] = useState(uuidv7);
  const { register, handleSubmit, formState } = useForm<Values>({
    defaultValues: {
      name: level?.name ?? '',
      code: level?.code ?? '',
      stage: level?.stage ?? 'primary',
    },
    resolver: payloadResolver(levelEditSchema, (values: Values) => values),
  });
  const { errors } = formState;
  const submit = handleSubmit((value) => {
    save.mutate(
      level === undefined
        ? { kind: 'add', value: { id: newId, ...value } }
        : { kind: 'edit', id: level.id, value },
      {
        onSuccess: () => {
          toast.success(setupCopy.saved);
          onClose();
        },
      },
    );
  });
  return (
    <Dialog onClose={onClose} title={level === undefined ? copy.addTitle : copy.editTitle}>
      <form onSubmit={(event) => void submit(event)} noValidate className="flex flex-col gap-4">
        <Field label={copy.name} hint={copy.nameHint} error={errors.name?.message}>
          {(field) => <Input {...field} {...register('name')} autoComplete="off" />}
        </Field>
        <Field label={setupCopy.code} hint={copy.codeHint} error={errors.code?.message}>
          {(field) => <Input {...field} {...register('code')} autoComplete="off" />}
        </Field>
        <Field label={copy.stage} error={errors.stage?.message}>
          {(field) => (
            <Select {...field} {...register('stage')}>
              {LEVEL_STAGES.map((stage) => (
                <option key={stage} value={stage}>
                  {STAGE_LABELS[stage]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <SaveBar error={save.error} busy={save.isPending} />
      </form>
    </Dialog>
  );
}

/** The ids with the one at `index` moved one place up (-1) or down (1). */
export function moved(ids: readonly string[], index: number, by: -1 | 1): string[] {
  const next = [...ids];
  const [id] = next.splice(index, 1);
  if (id !== undefined) next.splice(index + by, 0, id);
  return next;
}

export function LevelsScreen() {
  const levels = useLevels();
  const order = useOrderLevels();
  const remove = useRemoveLevel();
  const [editing, setEditing] = useState<Level | 'new'>();

  return (
    <>
      <PageHeader
        title={copy.title}
        back
        help={copy.help}
        actions={
          <Button
            needsInternet
            onClick={() => {
              setEditing('new');
            }}
          >
            <Plus aria-hidden />
            {copy.addTitle}
          </Button>
        }
      />
      <Panel>
        <Loaded query={levels} skeleton={<ListSkeleton />}>
          {({ items }) => {
            const ids = items.map((level) => level.id);
            const move = (index: number, by: -1 | 1) => {
              order.mutate(moved(ids, index, by), {
                onError: (error) => toast.error(errorMessage(error)),
              });
            };
            return items.length === 0 ? (
              <EmptyState title={copy.empty} />
            ) : (
              <ol className="divide-y">
                {items.map((level, index) => (
                  <SetupRow
                    key={level.id}
                    title={level.name}
                    detail={`${level.code} · ${STAGE_LABELS[level.stage]}`}
                  >
                    <Button
                      needsInternet
                      variant="ghost"
                      size="icon"
                      aria-label={copy.up(level.name)}
                      disabled={index === 0 || order.isPending}
                      onClick={() => {
                        move(index, -1);
                      }}
                    >
                      <ArrowUp aria-hidden />
                    </Button>
                    <Button
                      needsInternet
                      variant="ghost"
                      size="icon"
                      aria-label={copy.down(level.name)}
                      disabled={index === items.length - 1 || order.isPending}
                      onClick={() => {
                        move(index, 1);
                      }}
                    >
                      <ArrowDown aria-hidden />
                    </Button>
                    <EditButton
                      name={level.name}
                      onClick={() => {
                        setEditing(level);
                      }}
                    />
                    {level.classCount === 0 && (
                      <RemoveButton id={level.id} name={level.name} change={remove} />
                    )}
                  </SetupRow>
                ))}
              </ol>
            );
          }}
        </Loaded>
      </Panel>
      {editing !== undefined && (
        <LevelDialog
          level={editing === 'new' ? undefined : editing}
          onClose={() => {
            setEditing(undefined);
          }}
        />
      )}
    </>
  );
}
