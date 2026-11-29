import { createFileRoute } from '@tanstack/react-router';
import { DevicesScreen } from '@/features/devices/components/devices-screen';

export const Route = createFileRoute('/_app/devices')({ component: DevicesScreen });
