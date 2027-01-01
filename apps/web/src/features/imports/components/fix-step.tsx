import type { ImportCheck, ImportJob } from '@school-mgmt/shared';
import { Printer } from 'lucide-react';
import { toast } from 'sonner';
import { Panel } from '@/components/panel';
import { EmptyState } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Field, FormError, Select } from '@/components/ui/field';
import { useClasses } from '@/features/me/hooks';
import { studentCopy } from '@/features/students/copy';
import { errorMessage } from '@/lib/api';
import { importCopy } from '../copy';
import { useLeaveOut, useSetClassNames } from '../hooks';
import { FilePicker } from './file-picker';
import { Fold, LongList } from './parts';

const copy = importCopy.fix;

function ClassNames({ job, check }: { job: ImportJob; check: ImportCheck }) {
  const save = useSetClassNames(job.id);
  const classes = useClasses().data?.items ?? [];
  const choice = (name: string, rows: number, classId: string) => (
    <li key={name}>
      <Field label={`“${name}”`} hint={importCopy.students(rows)}>
        {(field) => (
          <Select
            {...field}
            value={
              save.isPending && save.variables.matches[0]?.name === name
                ? save.variables.matches[0].classId
                : classId
            }
            disabled={save.isPending}
            onChange={(event) => {
              if (event.target.value === '') return;
              save.mutate({ matches: [{ name, classId: event.target.value }] });
            }}
          >
            <option value="">{studentCopy.place.choose}</option>
            {classes.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </Select>
        )}
      </Field>
    </li>
  );
  return (
    <>
      <FormError message={save.error === null ? undefined : errorMessage(save.error)} />
      {check.unknownClasses.length > 0 && (
        <Panel title={copy.classesTitle} className="print:hidden">
          <p className="mb-4 text-muted-foreground">{copy.classesBody}</p>
          <ul className="grid gap-4 sm:grid-cols-2">
            {check.unknownClasses.map(({ name, rows }) => choice(name, rows, ''))}
          </ul>
        </Panel>
      )}
      {check.matchedClasses.length > 0 && (
        <Fold title={copy.chosenClasses}>
          <ul className="grid gap-4 sm:grid-cols-2">
            {check.matchedClasses.map(({ name, rows, classId }) => choice(name, rows, classId))}
          </ul>
        </Fold>
      )}
    </>
  );
}

/** What has to be put right in Excel, or left out, before anyone can be added. */
export function FixStep({ job, check }: { job: ImportJob; check: ImportCheck }) {
  const leaveOut = useLeaveOut(job.id);
  const set = (rowNumber: number, leftOut: boolean) => {
    leaveOut.mutate(
      { rowNumbers: [rowNumber], leftOut },
      { onError: (error) => toast.error(errorMessage(error)) },
    );
  };
  const { problems } = check;
  return (
    <div className="flex flex-col gap-4">
      <ClassNames job={job} check={check} />
      {problems.length === 0 ? (
        check.unknownClasses.length === 0 && (
          <Panel>
            <EmptyState title={copy.good}>
              <p className="text-muted-foreground">{copy.goodBody}</p>
            </EmptyState>
          </Panel>
        )
      ) : (
        <Panel
          title={copy.title(problems.length)}
          action={
            <Button
              variant="outline"
              className="print:hidden"
              onClick={() => {
                window.print();
              }}
            >
              <Printer aria-hidden />
              {copy.print}
            </Button>
          }
        >
          <p className="mb-2 text-muted-foreground">{copy.body}</p>
          <LongList
            items={problems}
            render={(row) => (
              <li
                key={row.rowNumber}
                className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 print:break-inside-avoid"
              >
                <div className="min-w-0 flex-1 basis-56">
                  <p className="font-semibold">
                    {importCopy.row(row.rowNumber)}: {row.name === '' ? copy.noName : row.name}
                  </p>
                  <ul className="list-disc pl-5">
                    {row.problems.map((problem) => (
                      <li key={problem}>{problem}</li>
                    ))}
                  </ul>
                </div>
                <Button
                  needsInternet
                  variant="outline"
                  className="print:hidden"
                  aria-label={copy.leaveOutName(row.name, row.rowNumber)}
                  disabled={leaveOut.isPending}
                  onClick={() => {
                    set(row.rowNumber, true);
                  }}
                >
                  {copy.leaveOut}
                </Button>
              </li>
            )}
          />
        </Panel>
      )}
      <Panel className="print:hidden">
        <FilePicker
          label={copy.upload}
          replaces={job.id}
          onUploaded={() => {
            toast.success(copy.uploaded);
          }}
        />
      </Panel>
      {check.leftOut.length > 0 && (
        <Fold title={copy.leftOut(check.leftOut.length)}>
          <LongList
            items={check.leftOut}
            render={(row) => (
              <li key={row.rowNumber} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0">
                  {importCopy.row(row.rowNumber)}: {row.name === '' ? copy.noName : row.name}
                </span>
                {!row.repeat && (
                  <Button
                    needsInternet
                    variant="ghost"
                    aria-label={copy.putBackName(row.name, row.rowNumber)}
                    disabled={leaveOut.isPending}
                    onClick={() => {
                      set(row.rowNumber, false);
                    }}
                  >
                    {copy.putBack}
                  </Button>
                )}
              </li>
            )}
          />
        </Fold>
      )}
    </div>
  );
}
