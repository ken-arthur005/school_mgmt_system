import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';
import { ClassesSetupScreen } from '@/features/setup/components/classes-setup-screen';

function Page() {
  const { year } = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <ClassesSetupScreen
      yearId={year}
      onYear={(next) => void navigate({ search: { year: next }, replace: true })}
    />
  );
}

export const Route = createFileRoute('/_app/setup/classes')({
  // The chosen year stays in the address, so "Back" returns to it.
  validateSearch: z.object({ year: z.uuid().optional().catch(undefined) }),
  component: Page,
});
