import type { ImportCheck, ImportJob } from '@school-mgmt/shared';
import { Link } from '@tanstack/react-router';
import { CircleCheck, Download } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/page-header';
import { Panel } from '@/components/panel';
import { Loaded } from '@/components/states';
import { Button, buttonVariants } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { FormError } from '@/components/ui/field';
import { download, errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { importCopy as copy } from '../copy';
import { useDiscardImport, useImportCheck, useImportDraft } from '../hooks';
import { ColumnsStep } from './columns-step';
import { FilePicker } from './file-picker';
import { FinishStep } from './finish-step';
import { FixStep } from './fix-step';
import { PeopleStep } from './people-step';

const STEPS = ['columns', 'fix', 'people', 'finish'] as const;
type Step = (typeof STEPS)[number];

/** What still has to be settled on each step before the next one opens. */
const settled: Record<Step, (check: ImportCheck) => boolean> = {
  columns: (check) => check.missingColumns.length === 0,
  fix: (check) => check.unknownClasses.length === 0 && check.problems.length === 0,
  people: (check) => check.students.every((question) => question.answer !== null),
  finish: (check) => check.ready,
};

function Start() {
  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
      <Panel title={copy.start.title}>
        <p>{copy.start.body}</p>
        <p className="mt-2 mb-4 text-muted-foreground">{copy.start.needs}</p>
        <FilePicker label={copy.start.file} onUploaded={() => undefined} />
      </Panel>
      <Panel>
        <p className="mb-3">{copy.start.templateHint}</p>
        <Button
          needsInternet
          variant="outline"
          onClick={() =>
            void download('/imports/template', 'student-list.xlsx').catch((error: unknown) =>
              toast.error(errorMessage(error)),
            )
          }
        >
          <Download aria-hidden />
          {copy.start.template}
        </Button>
      </Panel>
    </div>
  );
}

function Done({ job, onAnother }: { job: ImportJob; onAnother: () => void }) {
  const counts = job.counts ?? { added: 0, existing: 0, leftOut: 0 };
  return (
    <Panel>
      <div className="flex flex-col items-center gap-4 py-6 text-center" role="status">
        <CircleCheck className="size-14 text-primary" aria-hidden />
        <h2 className="text-xl font-bold">{copy.done.title}</h2>
        <div>
          <p className="text-lg font-semibold">{copy.done.added(counts.added)}</p>
          {counts.existing > 0 && <p>{copy.done.existing(counts.existing)}</p>}
          {counts.leftOut > 0 && <p>{copy.done.leftOut(counts.leftOut)}</p>}
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          <Link to="/classes" className={cn(buttonVariants())}>
            {copy.done.classes}
          </Link>
          <Button variant="outline" onClick={onAnother}>
            {copy.done.another}
          </Button>
        </div>
      </div>
    </Panel>
  );
}

function Discard({ jobId }: { jobId: string }) {
  const [asking, setAsking] = useState(false);
  const discard = useDiscardImport(jobId);
  const close = () => {
    setAsking(false);
  };
  return (
    <>
      <Button
        needsInternet
        variant="ghost"
        onClick={() => {
          setAsking(true);
        }}
      >
        {copy.discard.open}
      </Button>
      {asking && (
        <Dialog onClose={close} title={copy.discard.title} description={copy.discard.body}>
          <FormError message={discard.error === null ? undefined : errorMessage(discard.error)} />
          <div className="flex flex-wrap gap-2">
            <Button
              needsInternet
              variant="destructive"
              busy={discard.isPending}
              onClick={() => {
                discard.mutate(undefined, { onSuccess: () => toast(copy.discard.done) });
              }}
            >
              {copy.discard.confirm}
            </Button>
            <Button variant="outline" onClick={close}>
              {copy.discard.keep}
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}

function Draft({ job, onDone }: { job: ImportJob; onDone: (job: ImportJob) => void }) {
  const check = useImportCheck(job.id);
  const [wanted, setStep] = useState<Step>('columns');
  return (
    <Loaded query={check}>
      {(found) => {
        // A corrected file can bring new mistakes: go back to the first step that isn't settled.
        const blocked = STEPS.findIndex((item) => !settled[item](found));
        const index = Math.min(STEPS.indexOf(wanted), blocked === -1 ? STEPS.length - 1 : blocked);
        const step = STEPS[index] ?? 'columns';
        const go = (to: number) => {
          setStep(STEPS[to] ?? 'columns');
          window.scrollTo({ top: 0 });
        };
        return (
          <div className="flex flex-col gap-4">
            <div className="print:hidden">
              <p className="font-semibold" role="status">
                {copy.stepOf(index + 1, STEPS.length, copy.steps[step])}
              </p>
              <div className="mt-2 flex gap-1.5" aria-hidden>
                {STEPS.map((item, at) => (
                  <span
                    key={item}
                    className={cn(
                      'h-1.5 flex-1 rounded-full',
                      at <= index ? 'bg-primary' : 'bg-muted',
                    )}
                  />
                ))}
              </div>
            </div>
            {step === 'columns' && <ColumnsStep job={job} check={found} />}
            {step === 'fix' && <FixStep job={job} check={found} />}
            {step === 'people' && <PeopleStep job={job} check={found} />}
            {step === 'finish' && <FinishStep job={job} check={found} onDone={onDone} />}
            <div className="flex flex-wrap items-center gap-2 print:hidden">
              {index > 0 && (
                <Button
                  variant="outline"
                  size="lg"
                  onClick={() => {
                    go(index - 1);
                  }}
                >
                  {copy.back}
                </Button>
              )}
              {step !== 'finish' && (
                <Button
                  size="lg"
                  disabled={!settled[step](found) || check.isFetching}
                  onClick={() => {
                    go(index + 1);
                  }}
                >
                  {copy.next}
                </Button>
              )}
              <span className="flex-1" />
              <Discard jobId={job.id} />
            </div>
          </div>
        );
      }}
    </Loaded>
  );
}

export function ImportScreen() {
  const draft = useImportDraft();
  const [done, setDone] = useState<ImportJob>();
  const job = draft.data?.job ?? null;
  return (
    <>
      <PageHeader
        title={copy.title}
        subtitle={
          done === undefined && job !== null
            ? `${copy.rows(job.rowCount)} · ${job.yearName}`
            : undefined
        }
        back
        help={copy.help}
      />
      {done !== undefined ? (
        <Done
          job={done}
          onAnother={() => {
            setDone(undefined);
          }}
        />
      ) : (
        <Loaded query={draft}>
          {() => (job === null ? <Start /> : <Draft key={job.id} job={job} onDone={setDone} />)}
        </Loaded>
      )}
    </>
  );
}
