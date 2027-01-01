import type { Year } from '@school-mgmt/shared';
import { Link } from '@tanstack/react-router';
import { ChevronRight } from 'lucide-react';
import { PageHeader } from '@/components/page-header';
import { Badge, Panel } from '@/components/panel';
import { EmptyState, Loaded } from '@/components/states';
import { setupCopy } from '../copy';
import { useSetupClasses } from '../hooks';
import { WithYear } from './setup-parts';

const copy = setupCopy.teachers;

function YearTeachers({ year }: { year: Year }) {
  const list = useSetupClasses(year.id);
  return (
    <Loaded query={list}>
      {({ levels }) => {
        const classes = levels.flatMap((level) => level.classes);
        return (
          <Panel>
            {classes.length === 0 ? (
              <EmptyState title={copy.none} />
            ) : (
              <ul className="divide-y">
                {classes.map((row) => (
                  <li key={row.id}>
                    <Link
                      to="/setup/teachers/$classId"
                      params={{ classId: row.id }}
                      className="flex min-h-16 items-center gap-3 rounded-lg px-2 py-2 transition-colors outline-none hover:bg-secondary focus-visible:ring-[3px] focus-visible:ring-ring/60"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold">{row.name}</span>
                        <span className="block text-sm text-muted-foreground">
                          {row.formTeacherName ?? copy.noFormTeacher}
                        </span>
                        {row.subjectsWithoutTeacher > 0 && (
                          <span className="mt-1 block">
                            <Badge tone="warning">{copy.missing(row.subjectsWithoutTeacher)}</Badge>
                          </span>
                        )}
                      </span>
                      <ChevronRight className="size-5 text-muted-foreground" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        );
      }}
    </Loaded>
  );
}

export function TeachersScreen(props: {
  yearId: string | undefined;
  onYear: (yearId: string) => void;
}) {
  return (
    <>
      <PageHeader title={copy.title} back help={copy.help} />
      <WithYear {...props}>{(year) => <YearTeachers key={year.id} year={year} />}</WithYear>
    </>
  );
}
