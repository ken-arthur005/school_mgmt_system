import { type Subject, type SubjectEdit, subjectEditSchema, uuidv7 } from '@school-mgmt/shared';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { PageHeader } from '@/components/page-header';
import { Panel } from '@/components/panel';
import { EmptyState, ListSkeleton, Loaded } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Checkbox, Field, Input } from '@/components/ui/field';
import { payloadResolver } from '@/lib/form-resolver';
import { setupCopy } from '../copy';
import { useRemoveSubject, useSaveSubject, useSubjects } from '../hooks';
import { EditButton, RemoveButton, SaveBar, SetupRow } from './setup-parts';

const copy = setupCopy.subjects;

interface Values {
  name: string;
  code: string;
  isLanguage: boolean;
}
const toSubject = ({ name, code, isLanguage }: Values): SubjectEdit => ({
  name,
  code,
  electiveGroup: isLanguage ? 'ghanaian_language' : null,
});

function SubjectDialog({
  subject,
  onClose,
}: {
  subject: Subject | undefined;
  onClose: () => void;
}) {
  const save = useSaveSubject();
  const [newId] = useState(uuidv7);
  const { register, handleSubmit, formState } = useForm<Values>({
    defaultValues: {
      name: subject?.name ?? '',
      code: subject?.code ?? '',
      isLanguage: subject?.electiveGroup === 'ghanaian_language',
    },
    resolver: payloadResolver(subjectEditSchema, toSubject),
  });
  const { errors } = formState;
  const submit = handleSubmit((values) => {
    const value = toSubject(values);
    save.mutate(
      subject === undefined
        ? { kind: 'add', value: { id: newId, ...value } }
        : { kind: 'edit', id: subject.id, value },
      {
        onSuccess: () => {
          toast.success(setupCopy.saved);
          onClose();
        },
      },
    );
  });
  return (
    <Dialog onClose={onClose} title={subject === undefined ? copy.addTitle : copy.editTitle}>
      <form onSubmit={(event) => void submit(event)} noValidate className="flex flex-col gap-4">
        <Field label={copy.name} hint={copy.nameHint} error={errors.name?.message}>
          {(field) => <Input {...field} {...register('name')} autoComplete="off" />}
        </Field>
        <Field label={setupCopy.code} hint={copy.codeHint} error={errors.code?.message}>
          {(field) => <Input {...field} {...register('code')} autoComplete="off" />}
        </Field>
        <Checkbox label={copy.language} hint={copy.languageHint} {...register('isLanguage')} />
        <SaveBar error={save.error} busy={save.isPending} />
      </form>
    </Dialog>
  );
}

export function SubjectsScreen() {
  const subjects = useSubjects();
  const remove = useRemoveSubject();
  const [editing, setEditing] = useState<Subject | 'new'>();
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
        <Loaded query={subjects} skeleton={<ListSkeleton />}>
          {({ items }) =>
            items.length === 0 ? (
              <EmptyState title={copy.empty} />
            ) : (
              <ul className="divide-y">
                {items.map((subject) => (
                  <SetupRow
                    key={subject.id}
                    title={subject.name}
                    detail={`${subject.code} · ${copy.classes(subject.classCount)}`}
                  >
                    <EditButton
                      name={subject.name}
                      onClick={() => {
                        setEditing(subject);
                      }}
                    />
                    {subject.classCount === 0 && (
                      <RemoveButton id={subject.id} name={subject.name} change={remove} />
                    )}
                  </SetupRow>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Panel>
      {editing !== undefined && (
        <SubjectDialog
          subject={editing === 'new' ? undefined : editing}
          onClose={() => {
            setEditing(undefined);
          }}
        />
      )}
    </>
  );
}
