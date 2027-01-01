import { createFileRoute } from '@tanstack/react-router';
import { AddStudentScreen } from '@/features/students/components/add-student-screen';

export const Route = createFileRoute('/_app/students/new')({ component: AddStudentScreen });
