import { zodResolver } from '@hookform/resolvers/zod';
import { classListNoteSchema, formatDate } from '@school-mgmt/shared';
import { Check, CircleAlert, CircleCheck } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { Panel } from '@/components/panel';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, FormError, Textarea } from '@/components/ui/field';
import { errorMessage } from '@/lib/api';
import { syncCopy } from '@/lib/sync/status';
import type { ClassListProgress, ClassListState } from '@/lib/sync/views';
import { classCopy } from '../copy';
import { useCheckList, useListProgress, useListRole } from '../hooks';

const copy = classCopy.check;
const noteForm = z.object({ note: classListNoteSchema });

const saidThanks = () => toast.success(navigator.onLine ? copy.saved : syncCopy.savedOnPhone);

function WrongDialog({ list, onClose }: { list: ClassListProgress; onClose: () => void }) {
  const save = useCheckList(list);
  const { register, handleSubmit, formState } = useForm<z.input<typeof noteForm>>({
    resolver: zodResolver(noteForm),
    defaultValues: { note: list.state.note ?? '' },
  });
  const submit = handleSubmit(({ note }) => {
    save.mutate(
      { result: 'problem', note },
      {
        onSuccess: () => {
          saidThanks();
          onClose();
        },
      },
    );
  });
  return (
    <Dialog onClose={onClose} title={copy.dialog.title}>
      <form onSubmit={(event) => void submit(event)} noValidate className="flex flex-col gap-4">
        <Field
          label={copy.dialog.label}
          hint={copy.dialog.hint}
          error={formState.errors.note?.message}
        >
          {(field) => <Textarea {...field} {...register('note')} maxLength={500} />}
        </Field>
        <FormError message={save.error === null ? undefined : errorMessage(save.error)} />
        <Button type="submit" size="lg" busy={save.isPending}>
          {copy.dialog.save}
        </Button>
      </form>
    </Dialog>
  );
}

/** The teacher's note, and who checked the list and when. */
export function LastCheck({ state }: { state: ClassListState }) {
  if (state.at === null) return null;
  return (
    <>
      {state.note !== null && (
        <p className="mt-2 rounded-lg bg-warning p-3 font-medium break-words text-warning-foreground">
          {state.note}
        </p>
      )}
      <p className="mt-2 text-sm text-muted-foreground">
        {copy.by(state.by, formatDate(state.at))}
      </p>
    </>
  );
}

function Actions({ list }: { list: ClassListProgress }) {
  const save = useCheckList(list);
  const [writing, setWriting] = useState(false);
  const { status } = list.state;
  return (
    <>
      <FormError message={save.error === null ? undefined : errorMessage(save.error)} />
      <div className="mt-4 flex flex-wrap gap-2">
        {/* An empty list can't be right, but the teacher can say who is missing. */}
        {status !== 'confirmed' && list.studentCount > 0 && (
          <Button
            busy={save.isPending}
            onClick={() => {
              save.mutate({ result: 'confirmed' }, { onSuccess: saidThanks });
            }}
          >
            <Check aria-hidden />
            {status === 'problem' ? copy.nowCorrect : copy.confirm}
          </Button>
        )}
        <Button
          variant="outline"
          disabled={save.isPending}
          onClick={() => {
            setWriting(true);
          }}
        >
          {status === 'problem' ? copy.changeNote : copy.wrong}
        </Button>
      </div>
      {writing && (
        <WrongDialog
          list={list}
          onClose={() => {
            setWriting(false);
          }}
        />
      )}
    </>
  );
}

/** Whether this class list is right: asked of its class teacher, shown to the office. */
export function ListCheck({ classId }: { classId: string }) {
  const role = useListRole(classId);
  const list = useListProgress().data?.find((row) => row.id === classId);
  if (role === null || list === undefined) return null;
  if (role === 'office' && list.studentCount === 0) return null;
  const { status } = list.state;
  const Icon = status === 'confirmed' ? CircleCheck : CircleAlert;
  return (
    <Panel className="mb-4 print:hidden">
      <h2 className="flex items-center gap-2 text-lg font-bold">
        <Icon aria-hidden className={status === 'confirmed' ? 'text-primary' : undefined} />
        {copy.title[status]}
      </h2>
      {(status === 'waiting' || status === 'changed') && (
        <p className="mt-1">{(role === 'teacher' ? copy.ask : copy.office)[status]}</p>
      )}
      <LastCheck state={list.state} />
      {status === 'problem' && role === 'teacher' && <p className="mt-2">{copy.officeSees}</p>}
      {role === 'teacher' && <Actions list={list} />}
    </Panel>
  );
}
