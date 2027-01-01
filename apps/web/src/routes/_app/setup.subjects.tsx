import { createFileRoute } from '@tanstack/react-router';
import { SubjectsScreen } from '@/features/setup/components/subjects-screen';

export const Route = createFileRoute('/_app/setup/subjects')({ component: SubjectsScreen });
