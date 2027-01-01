import {
  LEAVING_REASONS,
  type LeavingReason,
  schoolToday,
  type StudentDetail,
  usuallyBoards,
} from '@school-mgmt/shared';
import { useState } from 'react';
import { toast } from 'sonner';
import { Panel } from '@/components/panel';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Checkbox, Field, FormError, Input, Select } from '@/components/ui/field';
import { useClasses } from '@/features/me/hooks';
import { errorMessage } from '@/lib/api';
import { studentCopy } from '../copy';
import { useBringBack, useMarkAsLeft, useSetClass } from '../hooks';
import { ClassSelect } from './class-select';

const copy = studentCopy.place;

/** Does something again the other way round, from the "Undo" on a message. */
const undoWith = (undo: () => Promise<unknown>, done: string) => ({
  action: {
    label: studentCopy.undo,
    onClick: () =>
      void undo()
        .then(() => toast.success(done))
        .catch((error: unknown) => toast.error(errorMessage(error))),
  },
});

function ClassDialog({ student, onClose }: { student: StudentDetail; onClose: () => void }) {
  const before = student.currentEnrolment;
  const save = useSetClass(student.id);
  const classes = useClasses().data?.items;
  const [classId, setClassId] = useState(before?.classId ?? '');
  const [isBoarder, setIsBoarder] = useState(before?.isBoarder ?? false);
  const [missing, setMissing] = useState(false);
  return (
    <Dialog onClose={onClose} title={before === null ? copy.choose : copy.change}>
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (classId === '') {
            setMissing(true);
            return;
          }
          save.mutate(
            { classId, isBoarder },
            {
              onSuccess: (saved) => {
                onClose();
                const message = copy.moved(
                  student.firstName,
                  saved.currentEnrolment?.className ?? '',
                );
                if (before === null) {
                  toast.success(message);
                  return;
                }
                const back = { classId: before.classId, isBoarder: before.isBoarder };
                toast(
                  message,
                  undoWith(
                    () => save.mutateAsync(back),
                    copy.moved(student.firstName, before.className),
                  ),
                );
              },
            },
          );
        }}
      >
        <ClassSelect
          value={classId}
          error={missing ? studentCopy.add.needClass : undefined}
          onChange={(event) => {
            const chosen = classes?.find((item) => item.id === event.target.value);
            setClassId(event.target.value);
            setMissing(false);
            // Moving into or out of JHS 3 usually changes boarding too. Still shown, to correct.
            setIsBoarder(chosen !== undefined && usuallyBoards(chosen.name));
          }}
        />
        <Checkbox
          label={copy.boards}
          hint={copy.boardsHint}
          checked={isBoarder}
          onChange={(event) => {
            setIsBoarder(event.target.checked);
          }}
        />
        <FormError message={save.error === null ? undefined : errorMessage(save.error)} />
        <Button needsInternet type="submit" size="lg" busy={save.isPending}>
          {copy.save}
        </Button>
      </form>
    </Dialog>
  );
}

function LeftDialog({ student, onClose }: { student: StudentDetail; onClose: () => void }) {
  const save = useMarkAsLeft(student.id);
  const bringBack = useBringBack(student.id);
  const today = schoolToday(new Date());
  const [reason, setReason] = useState<LeavingReason>('withdrawn');
  const [leftOn, setLeftOn] = useState(today);
  return (
    <Dialog onClose={onClose} title={copy.left} description={copy.leftBody(student.firstName)}>
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate(
            { reason, leftOn },
            {
              onSuccess: () => {
                onClose();
                toast(
                  copy.markedLeft(student.firstName),
                  undoWith(
                    () => bringBack.mutateAsync(undefined),
                    copy.broughtBack(student.firstName),
                  ),
                );
              },
            },
          );
        }}
      >
        <Field label={copy.why}>
          {(field) => (
            <Select
              {...field}
              value={reason}
              onChange={(event) => {
                setReason(
                  LEAVING_REASONS.find((item) => item === event.target.value) ?? 'withdrawn',
                );
              }}
            >
              {LEAVING_REASONS.map((item) => (
                <option key={item} value={item}>
                  {copy.reasons[item]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={copy.leftOn}>
          {(field) => (
            <Input
              {...field}
              type="date"
              value={leftOn}
              max={today}
              onChange={(event) => {
                setLeftOn(event.target.value);
              }}
            />
          )}
        </Field>
        <FormError message={save.error === null ? undefined : errorMessage(save.error)} />
        <Button
          needsInternet
          type="submit"
          size="lg"
          disabled={leftOn === ''}
          busy={save.isPending}
        >
          {copy.left}
        </Button>
      </form>
    </Dialog>
  );
}

/** Which class a student is in, and whether they are still at the school. For the office. */
export function ClassPanel({ student }: { student: StudentDetail }) {
  const bringBack = useBringBack(student.id);
  const [open, setOpen] = useState<'class' | 'left'>();
  const place = student.currentEnrolment;
  const close = () => {
    setOpen(undefined);
  };
  const here = student.status === 'active';
  const mayReturn = LEAVING_REASONS.some((reason) => reason === student.status);
  return (
    <Panel title={copy.title} className="print:hidden">
      <p className="mb-3 font-medium">
        {here
          ? place === null
            ? copy.none
            : `${place.className}${place.isBoarder ? ` · ${studentCopy.boarder}` : ''}`
          : mayReturn
            ? copy.hasLeft
            : copy.completed}
      </p>
      <div className="flex flex-wrap gap-2">
        {here && (
          <>
            <Button
              needsInternet
              variant="outline"
              onClick={() => {
                setOpen('class');
              }}
            >
              {place === null ? copy.choose : copy.change}
            </Button>
            <Button
              needsInternet
              variant="outline"
              onClick={() => {
                setOpen('left');
              }}
            >
              {copy.left}
            </Button>
          </>
        )}
        {mayReturn && (
          <Button
            needsInternet
            busy={bringBack.isPending}
            onClick={() => {
              bringBack.mutate(undefined, {
                onSuccess: () => toast.success(copy.broughtBack(student.firstName)),
                onError: (error) => toast.error(errorMessage(error)),
              });
            }}
          >
            {copy.back}
          </Button>
        )}
      </div>
      {open === 'class' && <ClassDialog student={student} onClose={close} />}
      {open === 'left' && <LeftDialog student={student} onClose={close} />}
    </Panel>
  );
}
