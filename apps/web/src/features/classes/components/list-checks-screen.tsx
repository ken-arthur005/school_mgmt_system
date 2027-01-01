import { Link } from '@tanstack/react-router';
import { PageHeader } from '@/components/page-header';
import { Badge, type BadgeTone, Panel } from '@/components/panel';
import { EmptyState, ListSkeleton, Loaded } from '@/components/states';
import type { ClassListState } from '@/lib/sync/views';
import { classCopy } from '../copy';
import { useListProgress } from '../hooks';
import { LastCheck } from './list-check';

const copy = classCopy.progress;

const TONES: Record<ClassListState['status'], BadgeTone> = {
  problem: 'warning',
  changed: 'gold',
  waiting: 'plain',
  confirmed: 'good',
};
/** What the office has to act on comes first. */
const ORDER: ClassListState['status'][] = ['problem', 'changed', 'waiting', 'confirmed'];

/** For the office: which class teachers have checked their lists, and what they found. */
export function ListChecksScreen() {
  const progress = useListProgress();
  const lists = progress.data ?? [];
  const withStudents = lists.filter((row) => row.studentCount > 0);
  const confirmed = withStudents.filter((row) => row.state.status === 'confirmed').length;
  const sorted = [...lists].sort(
    (a, b) => ORDER.indexOf(a.state.status) - ORDER.indexOf(b.state.status),
  );
  return (
    <>
      <PageHeader
        title={copy.title}
        subtitle={
          progress.data === undefined ? undefined : copy.summary(confirmed, withStudents.length)
        }
        back
        help={copy.help}
      />
      <Panel>
        <Loaded query={progress} skeleton={<ListSkeleton />}>
          {() =>
            sorted.length === 0 ? (
              <EmptyState title={classCopy.empty} />
            ) : (
              <ul className="divide-y">
                {sorted.map((row) => (
                  <li key={row.id} className="py-3 print:break-inside-avoid">
                    <div className="flex flex-wrap items-center justify-between gap-x-3">
                      <Link
                        to="/classes/$classId"
                        params={{ classId: row.id }}
                        className="inline-flex min-h-11 items-center text-lg font-bold underline-offset-4 outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/60"
                      >
                        {row.name}
                      </Link>
                      {row.studentCount > 0 && (
                        <Badge tone={TONES[row.state.status]}>
                          {copy.status[row.state.status]}
                        </Badge>
                      )}
                    </div>
                    <p className="text-muted-foreground">
                      {[
                        row.formTeacherName ?? classCopy.noFormTeacher,
                        row.studentCount === 0
                          ? copy.noStudents
                          : classCopy.students(row.studentCount),
                      ].join(' · ')}
                    </p>
                    <LastCheck state={row.state} />
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
      </Panel>
    </>
  );
}
