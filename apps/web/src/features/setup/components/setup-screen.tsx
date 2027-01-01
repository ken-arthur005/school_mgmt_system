import {
  BookOpen,
  CalendarDays,
  FileSpreadsheet,
  ListChecks,
  GraduationCap,
  Layers,
  School,
} from 'lucide-react';
import { PageHeader } from '@/components/page-header';
import { TaskLink } from '@/components/task-link';
import { useCan } from '@/features/me/hooks';
import { setupCopy as copy } from '../copy';

export function SetupScreen() {
  const mayManage = useCan('setup.manage');
  const mayImport = useCan('students.import');
  const { years, levels, subjects, classes, teachers, imports, checks } = copy.tiles;
  return (
    <>
      <PageHeader title={copy.title} help={copy.help} />
      <div className="grid gap-3 sm:grid-cols-2">
        {mayManage && (
          <>
            <TaskLink to="/setup/years" icon={CalendarDays} {...years} />
            <TaskLink to="/setup/levels" icon={Layers} {...levels} />
            <TaskLink to="/setup/subjects" icon={BookOpen} {...subjects} />
          </>
        )}
        <TaskLink to="/setup/classes" icon={School} {...classes} />
        <TaskLink to="/setup/teachers" icon={GraduationCap} {...teachers} />
        <TaskLink to="/classes/checks" icon={ListChecks} {...checks} />
        {mayImport && <TaskLink to="/imports" icon={FileSpreadsheet} {...imports} />}
      </div>
    </>
  );
}
