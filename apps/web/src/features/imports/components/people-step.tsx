import {
  formatDate,
  formatGhanaPhone,
  type ImportCheck,
  type ImportDecisionAnswer,
  type ImportDecisionKind,
  type ImportGuardianQuestion,
  type ImportGuardianSide,
  type ImportJob,
  type ImportStudentSide,
} from '@school-mgmt/shared';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge, Panel } from '@/components/panel';
import { EmptyState } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/field';
import { errorMessage } from '@/lib/api';
import { SEX_LABELS, STATUS_LABELS } from '@/lib/labels';
import { importCopy } from '../copy';
import { useDecide } from '../hooks';
import { Fold, LongList } from './parts';

const copy = importCopy.people;
type Difference = ImportCheck['existing'][number]['differences'][number];

const place = (side: { rowNumber: number | null }) =>
  side.rowNumber === null ? copy.onFile : importCopy.row(side.rowNumber);

function StudentSide({ side }: { side: ImportStudentSide }) {
  return (
    <div className="rounded-lg bg-secondary p-3">
      <p className="text-sm text-muted-foreground">{place(side)}</p>
      <p className="font-semibold">{side.name}</p>
      <p className="text-sm">
        {[
          side.dateOfBirth === null ? copy.noBirthday : copy.born(formatDate(side.dateOfBirth)),
          side.className,
          side.admissionNumber,
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
    </div>
  );
}

function GuardianSide({ side }: { side: ImportGuardianSide }) {
  return (
    <div className="min-w-0">
      <p className="font-semibold">{side.name}</p>
      <p className="text-sm text-muted-foreground">
        {place(side)} · {formatGhanaPhone(side.phone)}
      </p>
      {side.children.length > 0 && (
        <p className="text-sm text-muted-foreground">{copy.childOf(side.children.join(', '))}</p>
      )}
    </div>
  );
}

const shown = (field: Difference['field'], value: string): string => {
  if (value === '') return copy.nothingOnFile;
  if (field === 'dateOfBirth' || field === 'admittedOn') return formatDate(value);
  if (field === 'phone') return formatGhanaPhone(value);
  if (field === 'sex') return SEX_LABELS[value as keyof typeof SEX_LABELS];
  if (field === 'status') return STATUS_LABELS[value as keyof typeof STATUS_LABELS];
  return value;
};

/** Who might be one person, who is family, and who is on file already. */
export function PeopleStep({ job, check }: { job: ImportJob; check: ImportCheck }) {
  const decide = useDecide(job.id);
  // Ticks answer at once; the server's own answer follows.
  const [ticked, setTicked] = useState<Readonly<Record<string, ImportDecisionAnswer>>>({});

  const answer = (kind: ImportDecisionKind, key: string, value: ImportDecisionAnswer) => {
    const id = `${kind} ${key}`;
    setTicked((before) => ({ ...before, [id]: value }));
    decide.mutate(
      { decisions: [{ kind, key, answer: value }] },
      {
        onError: (error) => {
          toast.error(errorMessage(error));
          setTicked((before) =>
            Object.fromEntries(Object.entries(before).filter(([other]) => other !== id)),
          );
        },
      },
    );
  };
  const answerOf = (
    kind: ImportDecisionKind,
    question: { key: string; answer: ImportDecisionAnswer | null },
  ) => ticked[`${kind} ${question.key}`] ?? question.answer;

  // By what the question is, not its answer, so a tick doesn't make it jump to another list.
  const unsure = check.guardians.filter((question) => !question.namesMatch);
  const matched = check.guardians.filter((question) => question.namesMatch);
  const different = check.existing.filter((row) => row.differences.length > 0);
  const nothing =
    check.students.length +
      check.guardians.length +
      check.families.length +
      check.existing.length ===
    0;

  const guardianRow = (question: ImportGuardianQuestion) => (
    <li key={question.key} className="grid gap-x-4 gap-y-2 py-3 sm:grid-cols-[1fr_1fr_auto]">
      <GuardianSide side={question.a} />
      <GuardianSide side={question.b} />
      <Checkbox
        label={copy.samePerson}
        checked={answerOf('guardian', question) === 'same'}
        onChange={(event) => {
          answer('guardian', question.key, event.target.checked ? 'same' : 'separate');
        }}
      />
    </li>
  );

  return (
    <div className="flex flex-col gap-4">
      {nothing && (
        <Panel>
          <EmptyState title={copy.nothing}>
            <p className="text-muted-foreground">{copy.nothingBody}</p>
          </EmptyState>
        </Panel>
      )}
      {check.students.length > 0 && (
        <Panel title={copy.students(check.students.length)}>
          <p className="mb-2 text-muted-foreground">{copy.studentsBody}</p>
          <LongList
            items={check.students}
            render={(question) => (
              <li key={question.key} className="flex flex-col gap-3 py-4">
                <div className="grid gap-2 sm:grid-cols-2">
                  <StudentSide side={question.a} />
                  <StudentSide side={question.b} />
                </div>
                <div className="flex flex-wrap gap-2">
                  {(['same', 'separate'] as const).map((value) => (
                    <Button
                      key={value}
                      needsInternet
                      variant={answerOf('student', question) === value ? 'default' : 'outline'}
                      aria-pressed={answerOf('student', question) === value}
                      onClick={() => {
                        answer('student', question.key, value);
                      }}
                    >
                      {copy[value]}
                    </Button>
                  ))}
                </div>
              </li>
            )}
          />
        </Panel>
      )}
      {unsure.length > 0 && (
        <Panel title={copy.unsure(unsure.length)}>
          <p className="mb-2 text-muted-foreground">{copy.unsureBody}</p>
          <LongList items={unsure} render={guardianRow} />
        </Panel>
      )}
      {matched.length > 0 && (
        <Fold title={copy.matched(matched.length)}>
          <p className="mb-2 text-muted-foreground">{copy.matchedBody}</p>
          <LongList items={matched} render={guardianRow} />
        </Fold>
      )}
      {check.families.length > 0 && (
        <Fold title={copy.families(check.families.length)}>
          <p className="mb-2 text-muted-foreground">{copy.familiesBody}</p>
          <LongList
            items={check.families}
            render={(family) => (
              <li
                key={family.key}
                className="flex flex-wrap items-start justify-between gap-x-4 py-3"
              >
                <div className="min-w-0 flex-1 basis-56">
                  <p className="font-semibold">{family.name}</p>
                  <ul>
                    {family.children.map((child, index) => (
                      <li key={index}>
                        {[child.name, child.className].filter(Boolean).join(' · ')}{' '}
                        {child.onFile && <Badge>{copy.onFile}</Badge>}
                      </li>
                    ))}
                  </ul>
                </div>
                <Checkbox
                  label={copy.oneFamily}
                  checked={answerOf('family', family) === 'same'}
                  onChange={(event) => {
                    answer('family', family.key, event.target.checked ? 'same' : 'separate');
                  }}
                />
              </li>
            )}
          />
        </Fold>
      )}
      {different.length > 0 && (
        <Fold title={copy.differences(different.length)}>
          <p className="mb-2 text-muted-foreground">{copy.differencesBody}</p>
          <LongList
            items={different}
            render={(row) => (
              <li key={row.rowNumber} className="py-3">
                <Link
                  to="/students/$studentId"
                  params={{ studentId: row.studentId }}
                  className="font-semibold text-primary underline underline-offset-4"
                >
                  {row.name}
                </Link>{' '}
                <span className="text-sm text-muted-foreground">
                  {importCopy.row(row.rowNumber)}
                </span>
                <ul>
                  {row.differences.map(({ field, inFile, onFile }, index) => (
                    <li key={index}>
                      {importCopy.differences[field]}: {copy.inFile.toLowerCase()}{' '}
                      {shown(field, inFile)}, {copy.onFile.toLowerCase()} {shown(field, onFile)}
                    </li>
                  ))}
                </ul>
              </li>
            )}
          />
        </Fold>
      )}
      {check.existing.length > 0 && (
        <Fold title={copy.existing(check.existing.length)}>
          <p className="mb-2 text-muted-foreground">{copy.existingBody}</p>
          <LongList
            items={check.existing}
            render={(row) => (
              <li key={row.rowNumber} className="py-2">
                {importCopy.row(row.rowNumber)}: {row.name}
              </li>
            )}
          />
        </Fold>
      )}
    </div>
  );
}
