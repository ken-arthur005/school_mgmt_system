import { createFileRoute } from '@tanstack/react-router';
import { ClassTeachersScreen } from '@/features/setup/components/class-teachers-screen';

function Page() {
  const { classId } = Route.useParams();
  return <ClassTeachersScreen classId={classId} />;
}

export const Route = createFileRoute('/_app/setup/teachers/$classId')({ component: Page });
