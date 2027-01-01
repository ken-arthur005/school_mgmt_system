import {
  type GuardianSummary,
  guardianLinkCreateSchema,
  type Relationship,
  RELATIONSHIPS,
  type StudentDetail,
  uuidv7,
} from '@school-mgmt/shared';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Checkbox, Field, FormError, Input, Select } from '@/components/ui/field';
import { useAddGuardianLink } from '@/features/students/hooks';
import { errorMessage } from '@/lib/api';
import { payloadResolver } from '@/lib/form-resolver';
import { fullName, RELATIONSHIP_LABELS } from '@/lib/labels';
import { guardianCopy } from '../copy';
import { GuardianFinder, GuardianMatches, guardianMatches, GuardianTabs } from './guardian-choice';

const copy = guardianCopy.link;

interface Values {
  relationship: Relationship;
  isMainContact: boolean;
  whatsappOptIn: boolean;
  surname: string;
  firstName: string;
  primaryPhone: string;
  whatsappPhone: string;
}

type Who = { kind: 'existing'; guardian: GuardianSummary } | { kind: 'new' };

interface Ids {
  linkId: string;
  guardianId: string;
}

function linkRequest(values: Values, who: Who, ids: Ids, confirmNew: boolean) {
  const { relationship, isMainContact, whatsappOptIn } = values;
  return {
    linkId: ids.linkId,
    relationship,
    isMainContact,
    whatsappOptIn,
    guardian:
      who.kind === 'existing'
        ? { kind: 'existing' as const, guardianId: who.guardian.id }
        : {
            kind: 'new' as const,
            guardianId: ids.guardianId,
            surname: values.surname,
            firstName: values.firstName,
            primaryPhone: values.primaryPhone,
            ...(values.whatsappPhone.trim() === '' ? {} : { whatsappPhone: values.whatsappPhone }),
            confirmNew,
          },
  };
}

export function AddGuardianDialog({
  student,
  onClose,
}: {
  student: StudentDetail;
  onClose: () => void;
}) {
  const save = useAddGuardianLink(student.id);
  const [tab, setTab] = useState<Who['kind']>('existing');
  const [picked, setPicked] = useState<GuardianSummary>();
  // Fixed while the form is open, so saving twice can't create the person twice.
  const [ids] = useState<Ids>(() => ({ linkId: uuidv7(), guardianId: uuidv7() }));
  const who: Who | undefined =
    tab === 'new'
      ? { kind: 'new' }
      : picked === undefined
        ? undefined
        : { kind: 'existing', guardian: picked };

  const { register, handleSubmit, formState } = useForm<Values>({
    defaultValues: {
      relationship: 'mother',
      isMainContact: false,
      whatsappOptIn: false,
      surname: '',
      firstName: '',
      primaryPhone: '',
      whatsappPhone: '',
    },
    resolver: payloadResolver(guardianLinkCreateSchema, (values: Values) =>
      linkRequest(values, who ?? { kind: 'new' }, ids, false),
    ),
  });
  const { errors } = formState;

  const send = (confirmNew: boolean, chosen: Who) =>
    handleSubmit((values) => {
      save.mutate(linkRequest(values, chosen, ids, confirmNew), {
        onSuccess: () => {
          toast.success(copy.saved);
          onClose();
        },
      });
    });

  const duplicate = guardianMatches(save.error);

  const text = (name: 'firstName' | 'surname' | 'primaryPhone' | 'whatsappPhone') => (
    <Field label={guardianCopy.labels[name]} error={errors[name]?.message}>
      {(field) => (
        <Input
          {...field}
          {...register(name)}
          type={name.endsWith('Phone') ? 'tel' : 'text'}
          autoComplete="off"
        />
      )}
    </Field>
  );

  const choose = (kind: Who['kind']) => {
    save.reset();
    setPicked(undefined);
    setTab(kind);
  };

  return (
    <Dialog onClose={onClose} title={copy.title}>
      <GuardianTabs value={tab} onChange={choose} />

      {who === undefined ? (
        <GuardianFinder
          exclude={(student.guardians ?? []).map((guardian) => guardian.guardianId)}
          onPick={setPicked}
        />
      ) : (
        <form
          onSubmit={(event) => void send(false, who)(event)}
          noValidate
          className="flex flex-col gap-4"
        >
          {who.kind === 'existing' ? (
            <div className="flex items-center justify-between gap-3 rounded-lg bg-secondary p-3">
              <p className="font-semibold">{fullName(who.guardian)}</p>
              <Button
                variant="ghost"
                onClick={() => {
                  setPicked(undefined);
                }}
              >
                Change
              </Button>
            </div>
          ) : (
            <>
              {text('firstName')}
              {text('surname')}
              {text('primaryPhone')}
              {text('whatsappPhone')}
            </>
          )}
          <Field label={copy.relationship}>
            {(field) => (
              <Select {...field} {...register('relationship')}>
                {RELATIONSHIPS.map((relationship) => (
                  <option key={relationship} value={relationship}>
                    {RELATIONSHIP_LABELS[relationship]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Checkbox label={copy.main} hint={copy.mainHint} {...register('isMainContact')} />
          <Checkbox label={copy.consent} hint={copy.consentHint} {...register('whatsappOptIn')} />

          <FormError
            message={
              save.error === null
                ? undefined
                : duplicate === undefined
                  ? errorMessage(save.error)
                  : `${errorMessage(save.error)} ${copy.duplicate}`
            }
          />
          {duplicate !== undefined ? (
            <>
              <GuardianMatches
                matches={duplicate}
                onPick={(match) => {
                  save.reset();
                  setPicked(match);
                  setTab('existing');
                }}
              />
              <Button
                needsInternet
                variant="outline"
                busy={save.isPending}
                onClick={() => void send(true, who)()}
              >
                {copy.addAnyway}
              </Button>
            </>
          ) : (
            <Button needsInternet type="submit" size="lg" busy={save.isPending}>
              {copy.submit}
            </Button>
          )}
        </form>
      )}
    </Dialog>
  );
}
