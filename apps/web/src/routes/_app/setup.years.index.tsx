import { createFileRoute } from '@tanstack/react-router';
import { YearsScreen } from '@/features/setup/components/years-screen';

export const Route = createFileRoute('/_app/setup/years/')({ component: YearsScreen });
