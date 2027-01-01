import {
  EMPLOYMENT_TYPES,
  type EmploymentType,
  formatGhanaPhone,
  type StaffDetail,
  type StaffEdit,
  staffEditSchema,
  uuidv7,
} from '@school-mgmt/shared';
import { useRouter } from '@tanstack/react-router';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, FormError, Input, Select } from '@/components/ui/field';
import { errorMessage } from '@/lib/api';
import { payloadResolver } from '@/lib/form-resolver';
import { EMPLOYMENT_LABELS } from '@/lib/labels';
import { staffCopy } from '../copy';
import { useSaveStaff } from '../hooks';

const copy = staffCopy.form;

interface Values {
  firstName: string;
  otherNames: string;
  surname: string;
  jobTitle: string;
  employmentType: EmploymentType;
  phone: string;
  email: string;
}
const orNull = (text: string) => (text.trim() === '' ? null : text);
const toStaff = (values: Values): StaffEdit => ({
  ...values,
  otherNames: orNull(values.otherNames),
  phone: orNull(values.phone),
  email: orNull(values.email),
});

/** Adds someone (then opens their page, where a login can be given) or changes their details. */
export function StaffDialog({ person, onClose }: { person?: StaffDetail; onClose: () => void }) {
  const router = useRouter();
  const save = useSaveStaff();
  const [newId] = useState(uuidv7);
  const hasLogin = person?.login != null && person.login.status !== 'none';
  const { register, handleSubmit, formState } = useForm<Values>({
    defaultValues: {
      firstName: person?.firstName ?? '',
      otherNames: person?.otherNames ?? '',
      surname: person?.surname ?? '',
      jobTitle: person?.jobTitle ?? '',
      employmentType: person?.employmentType ?? 'full_time',
      phone: person?.phone == null ? '' : formatGhanaPhone(person.phone),
      email: person?.email ?? '',
    },
    resolver: payloadResolver(staffEditSchema, toStaff),
  });
  const { errors } = formState;
  const submit = handleSubmit((values) => {
    const value = toStaff(values);
    save.mutate(
      person === undefined
        ? { kind: 'add', value: { id: newId, ...value } }
        : { kind: 'edit', id: person.id, value },
      {
        onSuccess: (saved) => {
          toast.success(staffCopy.saved);
          onClose();
          if (person === undefined) {
            void router.navigate({ to: '/staff/$staffId', params: { staffId: saved.id } });
          }
        },
      },
    );
  });
  return (
    <Dialog onClose={onClose} title={person === undefined ? copy.addTitle : copy.editTitle}>
      <form onSubmit={(event) => void submit(event)} noValidate className="flex flex-col gap-4">
        <Field label={copy.firstName} error={errors.firstName?.message}>
          {(field) => <Input {...field} {...register('firstName')} autoComplete="off" />}
        </Field>
        <Field label={copy.surname} error={errors.surname?.message}>
          {(field) => <Input {...field} {...register('surname')} autoComplete="off" />}
        </Field>
        <Field label={copy.otherNames} hint={copy.optional} error={errors.otherNames?.message}>
          {(field) => <Input {...field} {...register('otherNames')} autoComplete="off" />}
        </Field>
        <Field label={staffCopy.jobTitle} hint={copy.jobHint} error={errors.jobTitle?.message}>
          {(field) => <Input {...field} {...register('jobTitle')} autoComplete="off" />}
        </Field>
        <Field label={staffCopy.employment} error={errors.employmentType?.message}>
          {(field) => (
            <Select {...field} {...register('employmentType')}>
              {EMPLOYMENT_TYPES.map((type) => (
                <option key={type} value={type}>
                  {EMPLOYMENT_LABELS[type]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={staffCopy.phone} hint={copy.optional} error={errors.phone?.message}>
          {(field) => (
            <Input
              {...field}
              {...register('phone')}
              type="tel"
              inputMode="tel"
              autoComplete="off"
            />
          )}
        </Field>
        <Field
          label={staffCopy.email}
          hint={hasLogin ? copy.emailLoginHint : copy.emailHint}
          error={errors.email?.message}
        >
          {(field) => (
            <Input
              {...field}
              {...register('email')}
              type="email"
              inputMode="email"
              autoComplete="off"
            />
          )}
        </Field>
        <FormError message={save.error === null ? undefined : errorMessage(save.error)} />
        <Button needsInternet type="submit" size="lg" busy={save.isPending}>
          {staffCopy.save}
        </Button>
      </form>
    </Dialog>
  );
}
