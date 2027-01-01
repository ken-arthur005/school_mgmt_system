import { createFileRoute } from '@tanstack/react-router';
import { LevelsScreen } from '@/features/setup/components/levels-screen';

export const Route = createFileRoute('/_app/setup/levels')({ component: LevelsScreen });
