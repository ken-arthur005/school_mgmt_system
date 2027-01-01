import {
  formatDate,
  formatGhanaPhone,
  type GuardianSummary,
  type Relationship,
  RELATIONSHIPS,
  sameNameStudentsSchema,
  schoolToday,
  SEXES,
  studentCreateSchema,
  usuallyBoards,
  uuidv7,
} from '@school-mgmt/shared';
import { useRouter } from '@tanstack/react-router';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { PageHeader } from '@/components/page-header';
import { Panel } from '@/components/panel';
import { PersonLink } from '@/components/person';
import { Button } from '@/components/ui/button';
import { Checkbox, Field, FormError, Input, Select } from '@/components/ui/field';
import { guardianCopy } from '@/features/guardians/copy';
import {
  GuardianFinder,
  type GuardianKind,
  GuardianMatches,
  guardianMatches,
  GuardianTabs,
} from '@/features/guardians/components/guardian-choice';
import { useClasses } from '@/features/me/hooks';
import { ApiError, errorMessage } from '@/lib/api';
import { fullName, RELATIONSHIP_LABELS, SEX_LABELS, STATUS_LABELS } from '@/lib/labels';
import { studentArrived } from '@/lib/sync/arrived';
import { studentCopy } from '../copy';
import { useAddStudent } from '../hooks';
import { ClassSelect } from './class-select';

const copy = studentCopy.add;
const linkCopy = guardianCopy.link;

interface Values {
  firstName: string;
  otherNames: string;
  surname: string;
  sex: string;
  dateOfBirth: string;
  admittedOn: string;
  classId: string;
  isBoarder: boolean;
  relationship: Relationship;
  whatsappOptIn: boolean;
  guardianFirstName: string;
  guardianSurname: string;
  primaryPhone: string;
  whatsappPhone: string;
}

type TextBox = Exclude<
  keyof Values,
  'sex' | 'classId' | 'isBoarder' | 'relationship' | 'whatsappOptIn'
>;
const GUARDIAN_BOXES: readonly (keyof Values)[] = [
  'guardianFirstName',
  'guardianSurname',
  'primaryPhone',
  'whatsappPhone',
];

/** What the office has said "yes, a different person" to. */
interface Confirmed {
  student: boolean;
  guardian: boolean;
}
const NOTHING_CONFIRMED: Confirmed = { student: false, guardian: false };

interface Ids {
  studentId: string;
  linkId: string;
  guardianId: string;
}

const orNull = (text: string) => (text === '' ? null : text);

function studentRequest(
  values: Values,
  picked: GuardianSummary | undefined,
  ids: Ids,
  confirmed: Confirmed,
) {
  return {
    id: ids.studentId,
    surname: values.surname,
    firstName: values.firstName,
    otherNames: orNull(values.otherNames),
    sex: values.sex as (typeof SEXES)[number],
    dateOfBirth: orNull(values.dateOfBirth),
    admittedOn: orNull(values.admittedOn),
    classId: values.classId,
    isBoarder: values.isBoarder,
    confirmNew: confirmed.student,
    guardian: {
      linkId: ids.linkId,
      relationship: values.relationship,
      whatsappOptIn: values.whatsappOptIn,
      guardian:
        picked !== undefined
          ? { kind: 'existing' as const, guardianId: picked.id }
          : {
              kind: 'new' as const,
              guardianId: ids.guardianId,
              surname: values.guardianSurname,
              firstName: values.guardianFirstName,
              primaryPhone: values.primaryPhone,
              ...(values.whatsappPhone.trim() === ''
                ? {}
                : { whatsappPhone: values.whatsappPhone }),
              confirmNew: confirmed.guardian,
            },
    },
  };
}

/** Problems from the shared schema, put beside the boxes they belong to. */
export function formProblems(
  request: ReturnType<typeof studentRequest>,
): Partial<Record<keyof Values, string>> {
  const result = studentCreateSchema.safeParse(request);
  const problems: Partial<Record<keyof Values, string>> = {};
  for (const issue of result.error?.issues ?? []) {
    const last = String(issue.path.at(-1));
    const inGuardian = issue.path[0] === 'guardian';
    const field =
      inGuardian && last === 'firstName'
        ? 'guardianFirstName'
        : inGuardian && last === 'surname'
          ? 'guardianSurname'
          : (last as keyof Values);
    problems[field] ??=
      field === 'classId' ? copy.needClass : field === 'sex' ? copy.needSex : issue.message;
  }
  return problems;
}

export function AddStudentScreen() {
  const router = useRouter();
  const save = useAddStudent();
  const classes = useClasses().data?.items;
  // Fixed while the form is open, so saving twice can't add anyone twice.
  const [ids] = useState<Ids>(() => ({
    studentId: uuidv7(),
    linkId: uuidv7(),
    guardianId: uuidv7(),
  }));
  const [tab, setTab] = useState<GuardianKind>('new');
  const [picked, setPicked] = useState<GuardianSummary>();
  const [arriving, setArriving] = useState(false);
  const [needsGuardian, setNeedsGuardian] = useState(false);
  const [confirmed, setConfirmed] = useState(NOTHING_CONFIRMED);

  const form = useForm<Values>({
    defaultValues: {
      firstName: '',
      otherNames: '',
      surname: '',
      sex: '',
      dateOfBirth: '',
      admittedOn: schoolToday(new Date()),
      classId: '',
      isBoarder: false,
      relationship: 'mother',
      whatsappOptIn: false,
      guardianFirstName: '',
      guardianSurname: '',
      primaryPhone: '',
      whatsappPhone: '',
    },
  });
  const { register, handleSubmit, setError, setValue, formState } = form;
  const { errors } = formState;

  const send = (answers: Confirmed) =>
    handleSubmit((values) => {
      const guardian = tab === 'existing' ? picked : undefined;
      const request = studentRequest(values, guardian, ids, answers);
      const problems = Object.entries(formProblems(request)) as [keyof Values, string][];
      const noGuardian = tab === 'existing' && picked === undefined;
      setNeedsGuardian(noGuardian);
      // With nobody chosen, the boxes for a new guardian aren't on screen to have problems.
      const shown = noGuardian
        ? problems.filter(([field]) => !GUARDIAN_BOXES.includes(field))
        : problems;
      // Top of the screen first, so the cursor goes to the first box that needs filling.
      const order = Object.keys(values);
      shown.sort(([a], [b]) => order.indexOf(a) - order.indexOf(b));
      shown.forEach(([field, message], index) => {
        setError(field, { message }, { shouldFocus: index === 0 });
      });
      if (shown.length > 0 || noGuardian) return;
      save.mutate(request, {
        onSuccess: (student) => {
          toast.success(copy.added(student.firstName, student.admissionNumber));
          setArriving(true);
          void studentArrived(student.id).then(() =>
            router.navigate({
              to: '/students/$studentId',
              params: { studentId: student.id },
              replace: true,
            }),
          );
        },
      });
    });

  const again = (what: keyof Confirmed) => {
    const answers = { ...confirmed, [what]: true };
    setConfirmed(answers);
    void send(answers)();
  };
  const choose = (guardian: GuardianSummary | undefined, kind: GuardianKind) => {
    save.reset();
    setConfirmed({ ...confirmed, guardian: false });
    setNeedsGuardian(false);
    setPicked(guardian);
    setTab(kind);
  };

  const sameName =
    save.error instanceof ApiError && save.error.code === 'possible_duplicate_student'
      ? sameNameStudentsSchema.safeParse(save.error.details).data?.matches
      : undefined;
  const samePhone = guardianMatches(save.error);

  const text = (name: TextBox, label: string, options: { type?: string; hint?: string } = {}) => (
    <Field label={label} hint={options.hint} error={errors[name]?.message}>
      {(field) => (
        <Input {...field} {...register(name)} type={options.type ?? 'text'} autoComplete="off" />
      )}
    </Field>
  );
  const { labels } = studentCopy;

  return (
    <>
      <PageHeader title={copy.title} back help={copy.help} />
      <form
        onSubmit={(event) => void send(confirmed)(event)}
        noValidate
        className="flex flex-col gap-4"
        // Once something is changed after a warning, it is a new question.
        onChange={() => {
          if (save.error !== null) save.reset();
          setConfirmed(NOTHING_CONFIRMED);
        }}
      >
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <Panel title={copy.student}>
            <div className="flex flex-col gap-4">
              {text('firstName', labels.firstName)}
              {text('otherNames', labels.otherNames)}
              {text('surname', labels.surname)}
              <Field label={labels.sex} error={errors.sex?.message}>
                {(field) => (
                  <Select {...field} {...register('sex')}>
                    <option value="">{copy.chooseSex}</option>
                    {SEXES.map((sex) => (
                      <option key={sex} value={sex}>
                        {SEX_LABELS[sex]}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              {text('dateOfBirth', labels.dateOfBirth, { type: 'date', hint: copy.unknownDate })}
              {text('admittedOn', labels.admittedOn, { type: 'date', hint: copy.unknownDate })}
              <ClassSelect
                error={errors.classId?.message}
                {...register('classId', {
                  onChange: (event: { target: { value: string } }) => {
                    const chosen = classes?.find((item) => item.id === event.target.value);
                    setValue('isBoarder', chosen !== undefined && usuallyBoards(chosen.name));
                  },
                })}
              />
              <Checkbox
                label={studentCopy.place.boards}
                hint={studentCopy.place.boardsHint}
                {...register('isBoarder')}
              />
            </div>
          </Panel>

          <Panel title={copy.guardian}>
            <div className="flex flex-col gap-4">
              <p className="text-muted-foreground">{copy.guardianHint}</p>
              <GuardianTabs
                value={tab}
                onChange={(kind) => {
                  choose(undefined, kind);
                }}
              />
              {tab === 'new' ? (
                <>
                  {text('guardianFirstName', guardianCopy.labels.firstName)}
                  {text('guardianSurname', guardianCopy.labels.surname)}
                  {text('primaryPhone', guardianCopy.labels.primaryPhone, { type: 'tel' })}
                  {text('whatsappPhone', guardianCopy.labels.whatsappPhone, { type: 'tel' })}
                </>
              ) : picked === undefined ? (
                <GuardianFinder
                  exclude={[]}
                  onPick={(guardian) => {
                    choose(guardian, 'existing');
                  }}
                />
              ) : (
                <div className="flex items-center justify-between gap-3 rounded-lg bg-secondary p-3">
                  <div>
                    <p className="font-semibold">{fullName(picked)}</p>
                    <p className="text-sm">{formatGhanaPhone(picked.primaryPhone)}</p>
                  </div>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      choose(undefined, 'existing');
                    }}
                  >
                    Change
                  </Button>
                </div>
              )}
              <FormError message={needsGuardian ? copy.needGuardian : undefined} />
              <Field label={linkCopy.relationship}>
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
              <Checkbox
                label={linkCopy.consent}
                hint={linkCopy.consentHint}
                {...register('whatsappOptIn')}
              />
            </div>
          </Panel>
        </div>

        <FormError message={save.error === null ? undefined : errorMessage(save.error)} />
        {sameName !== undefined && (
          <Panel>
            <p className="mb-2">{copy.sameName}</p>
            <ul>
              {sameName.map((match) => (
                <li key={match.id}>
                  <PersonLink
                    to="/students/$studentId"
                    params={{ studentId: match.id }}
                    firstName={match.firstName}
                    surname={match.surname}
                    photoUrl={null}
                    title={fullName(match)}
                    detail={[
                      match.dateOfBirth && copy.born(formatDate(match.dateOfBirth)),
                      match.status === 'active' ? match.className : STATUS_LABELS[match.status],
                      match.admissionNumber,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  />
                </li>
              ))}
            </ul>
            <Button
              needsInternet
              variant="outline"
              className="mt-3"
              busy={save.isPending}
              onClick={() => {
                again('student');
              }}
            >
              {copy.addAnyway}
            </Button>
          </Panel>
        )}
        {samePhone !== undefined && (
          <Panel>
            <p className="mb-2">{linkCopy.duplicate}</p>
            <GuardianMatches
              matches={samePhone}
              onPick={(guardian) => {
                choose(guardian, 'existing');
              }}
            />
            <Button
              needsInternet
              variant="outline"
              className="mt-3"
              busy={save.isPending}
              onClick={() => {
                again('guardian');
              }}
            >
              {linkCopy.addAnyway}
            </Button>
          </Panel>
        )}
        {sameName === undefined && samePhone === undefined && (
          <Button needsInternet type="submit" size="lg" busy={save.isPending || arriving}>
            {copy.submit}
          </Button>
        )}
      </form>
    </>
  );
}
