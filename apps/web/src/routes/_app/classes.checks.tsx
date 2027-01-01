import { createFileRoute } from '@tanstack/react-router';
import { ListChecksScreen } from '@/features/classes/components/list-checks-screen';

export const Route = createFileRoute('/_app/classes/checks')({ component: ListChecksScreen });
