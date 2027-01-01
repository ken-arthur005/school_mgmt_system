import { createFileRoute } from '@tanstack/react-router';
import { SetupScreen } from '@/features/setup/components/setup-screen';

export const Route = createFileRoute('/_app/setup/')({ component: SetupScreen });
