import { createFileRoute } from '@tanstack/react-router';
import { YearScreen } from '@/features/setup/components/year-screen';

function Page() {
  const { yearId } = Route.useParams();
  return <YearScreen yearId={yearId} />;
}

export const Route = createFileRoute('/_app/setup/years/$yearId')({ component: Page });
