import { IMPORT_MAX_BYTES } from '@school-mgmt/shared';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field, FormError, Input } from '@/components/ui/field';
import { errorMessage } from '@/lib/api';
import { useOnline } from '@/lib/use-online';
import { importCopy } from '../copy';
import { useUploadImport } from '../hooks';

const copy = importCopy.start;

/** Choosing a spreadsheet sends it straight away, and asks which sheet if it has several. */
export function FilePicker({
  label,
  replaces,
  onUploaded,
}: {
  label: string;
  replaces?: string;
  onUploaded: () => void;
}) {
  const upload = useUploadImport();
  const online = useOnline();
  const [file, setFile] = useState<File>();
  const [tooBig, setTooBig] = useState(false);
  const sheets = upload.data?.kind === 'choose_sheet' ? upload.data.sheets : undefined;

  const send = (chosen: File, sheet?: number) => {
    upload.mutate(
      { file: chosen, replaces, ...(sheet === undefined ? {} : { sheet }) },
      {
        onSuccess: (answer) => {
          if (answer.kind === 'job') onUploaded();
        },
      },
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <Field label={label}>
        {(field) => (
          <Input
            {...field}
            type="file"
            accept=".xlsx,.xls,.csv"
            disabled={upload.isPending || !online}
            className="h-auto py-2.5 file:mr-3 file:rounded-full file:bg-secondary file:px-4 file:py-1.5 file:font-semibold"
            onChange={(event) => {
              const chosen = event.target.files?.[0];
              if (chosen === undefined) return;
              const big = chosen.size > IMPORT_MAX_BYTES;
              setTooBig(big);
              setFile(chosen);
              upload.reset();
              if (!big) send(chosen);
              // So the same file can be chosen again after it is corrected.
              event.target.value = '';
            }}
          />
        )}
      </Field>
      {upload.isPending && <p role="status">{copy.reading}</p>}
      <FormError
        message={
          tooBig ? copy.tooBig : upload.error === null ? undefined : errorMessage(upload.error)
        }
      />
      {sheets !== undefined && file !== undefined && (
        <div className="flex flex-col gap-2">
          <p className="font-medium">{copy.sheets}</p>
          <div className="flex flex-wrap gap-2">
            {sheets.map((name, index) => (
              <Button
                key={name}
                needsInternet
                variant="outline"
                onClick={() => {
                  send(file, index);
                }}
              >
                {name}
              </Button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
