import {
  formatGhanaPhone,
  IMPORT_FIELDS,
  type ImportCheck,
  type ImportField,
  type ImportJob,
} from '@school-mgmt/shared';
import { Panel } from '@/components/panel';
import { Field, FormError, Select } from '@/components/ui/field';
import { ClassSelect } from '@/features/students/components/class-select';
import { errorMessage } from '@/lib/api';
import { importCopy } from '../copy';
import { useSetColumns } from '../hooks';

const copy = importCopy.columns;

/** What each column of the sheet holds. Every choice is saved at once, and the preview follows. */
export function ColumnsStep({ job, check }: { job: ImportJob; check: ImportCheck }) {
  const save = useSetColumns(job.id);
  // What was just chosen shows while it is being saved.
  const { columns, classId } = save.isPending ? save.variables : job;

  const choose = (index: number, field: ImportField | null) => {
    save.mutate({
      // A column can only mean one thing, so choosing it here frees it elsewhere.
      columns: columns.map((current, at) =>
        at === index ? field : current === field ? null : current,
      ),
      classId: field === 'className' ? null : classId,
    });
  };

  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
      <Panel title={copy.title}>
        <p className="mb-4 text-muted-foreground">{copy.body}</p>
        <ul className="flex flex-col gap-5">
          {job.headings.map((heading, index) => {
            const samples = job.samples
              .map((row) => row[index] ?? '')
              .filter((text) => text !== '');
            return (
              <li key={index}>
                <Field
                  label={heading}
                  hint={samples.length === 0 ? copy.empty : copy.example(samples.join(' · '))}
                >
                  {(field) => (
                    <Select
                      {...field}
                      value={columns[index] ?? ''}
                      disabled={save.isPending}
                      onChange={(event) => {
                        choose(
                          index,
                          IMPORT_FIELDS.find((item) => item === event.target.value) ?? null,
                        );
                      }}
                    >
                      <option value="">{copy.notUsed}</option>
                      {IMPORT_FIELDS.map((item) => (
                        <option key={item} value={item}>
                          {importCopy.fields[item]}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
              </li>
            );
          })}
        </ul>
      </Panel>

      <div className="flex flex-col gap-4">
        {!columns.includes('className') && (
          <Panel>
            <p className="mb-3 font-medium">{copy.oneClass}</p>
            <ClassSelect
              value={classId ?? ''}
              disabled={save.isPending}
              onChange={(event) => {
                save.mutate({
                  columns: [...columns],
                  classId: event.target.value === '' ? null : event.target.value,
                });
              }}
            />
          </Panel>
        )}
        <FormError message={save.error === null ? undefined : errorMessage(save.error)} />
        {check.missingColumns.length > 0 && (
          <FormError
            message={`${copy.missing} ${check.missingColumns
              .map((need) => importCopy.needs[need])
              .join(', ')}.`}
          />
        )}
        {check.preview.length > 0 && (
          <Panel title={copy.preview}>
            <p className="mb-2 text-sm text-muted-foreground">{copy.previewHint}</p>
            <ul className="divide-y">
              {check.preview.map((row) => (
                <li key={row.rowNumber} className="py-3">
                  <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5">
                    <Pair
                      label={copy.firstName}
                      value={[row.firstName, row.otherNames].filter(Boolean).join(' ')}
                    />
                    <Pair label={copy.surname} value={row.surname} />
                    <Pair
                      label={copy.parent}
                      value={
                        row.guardian === null
                          ? ''
                          : `${row.guardian} · ${formatGhanaPhone(row.phone ?? '')}`
                      }
                    />
                  </dl>
                </li>
              ))}
            </ul>
          </Panel>
        )}
      </div>
    </div>
  );
}

function Pair({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="min-w-0 font-medium break-words">{value === '' ? '–' : value}</dd>
    </>
  );
}
