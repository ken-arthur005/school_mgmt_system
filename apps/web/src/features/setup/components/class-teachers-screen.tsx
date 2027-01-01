import type { SetupClassDetail, StaffSummary } from '@school-mgmt/shared';
import { type ReactNode, useState } from 'react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/page-header';
import { Panel } from '@/components/panel';
import { PersonButton } from '@/components/person';
import { EmptyState, ListSkeleton, Loaded } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Checkbox, FormError, Input } from '@/components/ui/field';
import { useStaffList } from '@/features/staff/hooks';
import { errorMessage } from '@/lib/api';
import { fullName } from '@/lib/labels';
import { setupCopy } from '../copy';
import { useSetFormTeacher, useSetTeachers, useSetupClass } from '../hooks';
import { SaveBar, SetupRow } from './setup-parts';

const copy = setupCopy.teachers;

/** A box to search the staff list, with the matches drawn by the caller. */
function FindStaff({ children }: { children: (staff: StaffSummary[]) => ReactNode }) {
  const staff = useStaffList();
  const [text, setText] = useState('');
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  return (
    <>
      <Input
        type="search"
        aria-label={copy.search}
        placeholder={copy.search}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
        }}
      />
      <Loaded query={staff} skeleton={<ListSkeleton rows={4} />}>
        {({ items }) => {
          const shown = items.filter((person) => {
            const haystack = `${fullName(person)} ${person.jobTitle}`.toLowerCase();
            return words.every((word) => haystack.includes(word));
          });
          return shown.length === 0 ? <EmptyState title={copy.noMatch} /> : children(shown);
        }}
      </Loaded>
    </>
  );
}

function FormTeacherDialog({ detail, onClose }: { detail: SetupClassDetail; onClose: () => void }) {
  const save = useSetFormTeacher(detail.id);
  const choose = (staffId: string | null) => {
    save.mutate(staffId, {
      onSuccess: () => {
        toast.success(setupCopy.saved);
        onClose();
      },
    });
  };
  return (
    <Dialog onClose={onClose} title={copy.chooseFormTeacher} description={detail.name}>
      <FormError message={save.error === null ? undefined : errorMessage(save.error)} />
      {detail.formTeacher !== null && (
        <Button
          needsInternet
          variant="outline"
          disabled={save.isPending}
          onClick={() => {
            choose(null);
          }}
        >
          {copy.removeFormTeacher}
        </Button>
      )}
      <FindStaff>
        {(staff) => (
          <ul>
            {staff.map((person) => (
              <li key={person.id}>
                <PersonButton
                  firstName={person.firstName}
                  surname={person.surname}
                  photoUrl={person.photoUrl}
                  title={fullName(person)}
                  detail={person.jobTitle}
                  disabled={save.isPending}
                  onClick={() => {
                    choose(person.id);
                  }}
                />
              </li>
            ))}
          </ul>
        )}
      </FindStaff>
    </Dialog>
  );
}

type SubjectRow = SetupClassDetail['subjects'][number];

/** Usually one teacher, but a subject can be shared. */
function SubjectTeachersDialog({
  classId,
  subject,
  onClose,
}: {
  classId: string;
  subject: SubjectRow;
  onClose: () => void;
}) {
  const save = useSetTeachers(classId);
  const before = subject.teachers.map((teacher) => teacher.staffId);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set(before));
  return (
    <Dialog onClose={onClose} title={copy.whoTeaches(subject.name)}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate([{ subjectId: subject.subjectId, staffIds: [...ticked] }], {
            onSuccess: () => {
              toast.success(setupCopy.saved);
              onClose();
            },
          });
        }}
      >
        <FindStaff>
          {(staff) => (
            <div className="max-h-[45dvh] overflow-y-auto">
              {/* Today's teachers first, so they are easy to find and untick. */}
              {[...staff]
                .sort((a, b) => Number(before.includes(b.id)) - Number(before.includes(a.id)))
                .map((person) => (
                  <Checkbox
                    key={person.id}
                    label={fullName(person)}
                    hint={person.jobTitle}
                    checked={ticked.has(person.id)}
                    onChange={(event) => {
                      const next = new Set(ticked);
                      if (event.target.checked) next.add(person.id);
                      else next.delete(person.id);
                      setTicked(next);
                    }}
                  />
                ))}
            </div>
          )}
        </FindStaff>
        <SaveBar error={save.error} busy={save.isPending} />
      </form>
    </Dialog>
  );
}

function ClassTeachers({ detail }: { detail: SetupClassDetail }) {
  const [open, setOpen] = useState<'form' | SubjectRow>();
  const giveRest = useSetTeachers(detail.id);
  const close = () => {
    setOpen(undefined);
  };
  const { formTeacher, subjects } = detail;
  const mayChange = detail.year.state !== 'past';
  const untaught = subjects.filter((subject) => subject.teachers.length === 0);

  return (
    <>
      <PageHeader title={detail.name} subtitle={detail.year.name} back help={copy.help} />
      <div className="flex flex-col gap-4">
        {!mayChange && <p className="text-muted-foreground">{setupCopy.pastYear}</p>}
        <Panel
          title={copy.formTeacher}
          action={
            mayChange && (
              <Button
                needsInternet
                variant="secondary"
                aria-label={copy.chooseFormTeacher}
                onClick={() => {
                  setOpen('form');
                }}
              >
                {setupCopy.change}
              </Button>
            )
          }
        >
          <p className={formTeacher === null ? 'text-muted-foreground' : 'text-lg font-semibold'}>
            {formTeacher === null ? copy.noFormTeacher : fullName(formTeacher)}
          </p>
        </Panel>
        <Panel title={copy.subjects}>
          {subjects.length === 0 ? (
            <p className="text-muted-foreground">{copy.noSubjects}</p>
          ) : (
            <>
              <p className="text-muted-foreground">
                {untaught.length === 0 ? copy.allTaught : copy.missing(untaught.length)}
              </p>
              {/* In the lower classes one teacher often takes everything. */}
              {mayChange && formTeacher !== null && untaught.length > 0 && (
                <Button
                  needsInternet
                  variant="secondary"
                  className="my-3 h-auto min-h-11 w-full py-2 whitespace-normal sm:w-auto"
                  busy={giveRest.isPending}
                  onClick={() => {
                    giveRest.mutate(
                      untaught.map(({ subjectId }) => ({
                        subjectId,
                        staffIds: [formTeacher.staffId],
                      })),
                      {
                        onSuccess: () => toast.success(setupCopy.saved),
                        onError: (error) => toast.error(errorMessage(error)),
                      },
                    );
                  }}
                >
                  {copy.giveRest(fullName(formTeacher), untaught.length)}
                </Button>
              )}
              <ul className="divide-y">
                {subjects.map((subject) => (
                  <SetupRow
                    key={subject.subjectId}
                    title={subject.name}
                    detail={subject.teachers.map(fullName).join(', ') || copy.nobody}
                  >
                    {mayChange && (
                      <Button
                        needsInternet
                        variant="ghost"
                        aria-label={copy.changeSubject(subject.name)}
                        onClick={() => {
                          setOpen(subject);
                        }}
                      >
                        {setupCopy.change}
                      </Button>
                    )}
                  </SetupRow>
                ))}
              </ul>
            </>
          )}
        </Panel>
      </div>
      {open === 'form' && <FormTeacherDialog detail={detail} onClose={close} />}
      {typeof open === 'object' && (
        <SubjectTeachersDialog classId={detail.id} subject={open} onClose={close} />
      )}
    </>
  );
}

export function ClassTeachersScreen({ classId }: { classId: string }) {
  const detail = useSetupClass(classId);
  return <Loaded query={detail}>{(data) => <ClassTeachers key={data.id} detail={data} />}</Loaded>;
}
