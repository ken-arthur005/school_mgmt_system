import type { ComponentProps } from 'react';
import { Field, Select } from '@/components/ui/field';
import { useClasses } from '@/features/me/hooks';
import { studentCopy } from '../copy';

/** This year's classes, from the copy on this device. */
export function ClassSelect({
  error,
  ...props
}: ComponentProps<'select'> & { error?: string | undefined }) {
  const classes = useClasses();
  return (
    <Field label={studentCopy.place.class} error={error}>
      {(field) => (
        <Select {...field} {...props}>
          <option value="">{studentCopy.place.choose}</option>
          {classes.data?.items.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}
