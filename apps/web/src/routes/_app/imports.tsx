import { createFileRoute } from '@tanstack/react-router';
import { ImportScreen } from '@/features/imports/components/import-screen';

export const Route = createFileRoute('/_app/imports')({ component: ImportScreen });
