import { can, type HomeSummary, type Me } from '@school-mgmt/shared';
import { createLink } from '@tanstack/react-router';
import {
  ArrowRight,
  Briefcase,
  School,
  Search,
  Settings,
  UserPlus,
  UserSearch,
  UsersRound,
} from 'lucide-react';
import type { ComponentProps } from 'react';
import { PageHeader } from '@/components/page-header';
import { Panel } from '@/components/panel';
import { EmptyState, Loaded, Skeleton } from '@/components/states';
import { TaskLink, taskTile } from '@/components/task-link';
import { classCopy } from '@/features/classes/copy';
import { useListsToCheck } from '@/features/classes/hooks';
import { useHomeSummary, useMe } from '@/features/me/hooks';
import { cn } from '@/lib/utils';
import { homeCopy as copy } from '../copy';

export function greetingFor(hour: number): string {
  if (hour < 12) return copy.morning;
  return hour < 17 ? copy.afternoon : copy.evening;
}

/** The hour at the school, whatever the phone's clock zone says. */
const schoolHour = () =>
  Number(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Africa/Accra',
      hour: '2-digit',
      hourCycle: 'h23',
    }).format(new Date()),
  );

/** The deep green card for the class a teacher is responsible for. */
function ClassAnchor({
  name,
  count,
  toCheck,
  className,
  ...props
}: Omit<ComponentProps<'a'>, 'children'> & { name: string; count: number; toCheck: boolean }) {
  return (
    <a className={cn(taskTile, 'feature-surface min-h-36 sm:col-span-2', className)} {...props}>
      <span className="flex-1">
        <span className="block font-semibold opacity-85">{copy.myClass}</span>
        <span className="block text-3xl font-bold">{name}</span>
        <span className="mt-2 inline-block rounded-full bg-gold px-3 py-0.5 font-bold text-gold-foreground">
          {count} students
        </span>
        {toCheck && <span className="mt-2 block font-semibold">{classCopy.check.toCheck}</span>}
      </span>
      <ArrowRight
        className="size-7 shrink-0 transition-transform duration-200 group-hover:translate-x-1"
        aria-hidden
      />
    </a>
  );
}
const ClassLink = createLink(ClassAnchor);

function Counts({ summary }: { summary: HomeSummary }) {
  if (summary.studentCount === null || summary.classCount === null) return null;
  const counts = [
    [summary.studentCount, summary.studentCount === 1 ? 'student' : 'students'],
    [summary.classCount, summary.classCount === 1 ? 'class' : 'classes'],
  ] as const;
  return (
    <Panel>
      <dl className="flex divide-x">
        {counts.map(([value, label]) => (
          <div key={label} className="flex flex-1 flex-col-reverse items-center py-1">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="text-4xl font-bold tabular-nums">{value.toLocaleString('en-GB')}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}

export function HomeTasks({
  me,
  summary,
  toCheck = [],
}: {
  me: Me;
  summary: HomeSummary;
  /** Their own classes whose list needs checking. */
  toCheck?: readonly string[];
}) {
  if (!can(me.roles, 'students.read')) {
    return (
      <Panel>
        <EmptyState title={copy.nothingTitle}>
          <p className="text-muted-foreground">{copy.nothingBody}</p>
        </EmptyState>
      </Panel>
    );
  }
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {summary.myClasses.map((mine) => (
        <ClassLink
          key={mine.id}
          to="/classes/$classId"
          params={{ classId: mine.id }}
          name={mine.name}
          count={mine.studentCount}
          toCheck={toCheck.includes(mine.id)}
        />
      ))}
      <TaskLink to="/search" icon={Search} title={copy.findStudent} hint={copy.findStudentHint} />
      {can(me.roles, 'guardians.read') && (
        <TaskLink
          to="/search"
          icon={UserSearch}
          title={copy.findParent}
          hint={copy.findParentHint}
        />
      )}
      {can(me.roles, 'students.enrol') && (
        <TaskLink
          to="/students/new"
          icon={UserPlus}
          title={copy.addStudent}
          hint={copy.addStudentHint}
        />
      )}
      <TaskLink to="/classes" icon={School} title={copy.classes} hint={copy.classesHint} />
      {can(me.roles, 'families.read') && (
        <TaskLink to="/families" icon={UsersRound} title={copy.families} hint={copy.familiesHint} />
      )}
      {can(me.roles, 'staff.read') && (
        <TaskLink to="/staff" icon={Briefcase} title={copy.staff} hint={copy.staffHint} />
      )}
      {can(me.roles, 'classes.manage') && (
        <TaskLink to="/setup" icon={Settings} title={copy.setup} hint={copy.setupHint} />
      )}
    </div>
  );
}

export function HomeScreen() {
  const me = useMe();
  const summary = useHomeSummary();
  const toCheck = useListsToCheck();
  const firstName = me.data?.displayName.split(' ')[0] ?? '';
  return (
    <>
      <PageHeader
        title={`${greetingFor(schoolHour())}, ${firstName}`}
        subtitle={me.data?.academicYearName ?? undefined}
        help={copy.help}
      />
      <Loaded query={summary} skeleton={<Skeleton className="h-64 rounded-xl" />}>
        {(counts) =>
          me.data !== undefined && (
            <div className="flex flex-col gap-3">
              <HomeTasks me={me.data} summary={counts} toCheck={toCheck} />
              <Counts summary={counts} />
            </div>
          )
        }
      </Loaded>
    </>
  );
}
