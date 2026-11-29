import { deviceCode, formatDate } from '@school-mgmt/shared';
import { Monitor, Smartphone } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/page-header';
import { Badge, Panel } from '@/components/panel';
import { EmptyState, ErrorState, ListSkeleton, Loaded } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { FormError } from '@/components/ui/field';
import { errorMessage } from '@/lib/api';
import { deviceId } from '@/lib/device';
import { useOnline } from '@/lib/use-online';
import { devicesCopy as copy } from '../copy';
import { useDevices, useSignOutDevice } from '../hooks';

const isPhone = (label: string) => /phone|iPad|tablet/i.test(label);

/** Remote sign-out for lost phones. Online only. */
export function DevicesScreen() {
  const online = useOnline();
  const devices = useDevices();
  const signOut = useSignOutDevice();
  const [confirming, setConfirming] = useState<string | null>(null);
  const mine = deviceId();

  return (
    <>
      <PageHeader title={copy.title} help={copy.help} />
      <Panel>
        {!online && devices.data === undefined ? (
          <ErrorState error={new Error(copy.offline)} />
        ) : (
          <Loaded query={devices} skeleton={<ListSkeleton rows={3} />}>
            {({ items }) =>
              items.length === 0 ? (
                <EmptyState title={copy.empty} />
              ) : (
                <ul className="flex flex-col divide-y">
                  {items.map((device) => (
                    <li key={device.id} className="flex flex-wrap items-center gap-3 py-3">
                      <span className="grid size-12 shrink-0 place-items-center rounded-full bg-secondary [&_svg]:size-6">
                        {isPhone(device.label) ? (
                          <Smartphone aria-hidden />
                        ) : (
                          <Monitor aria-hidden />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-center gap-2 font-semibold">
                          {deviceCode(device.code)} · {device.label}
                          {device.id === mine && <Badge tone="good">{copy.thisDevice}</Badge>}
                        </p>
                        <p className="text-sm text-muted-foreground">
                          {copy.lastUsed(
                            device.lastUserName,
                            formatDate(device.lastSeenAt.slice(0, 10)),
                          )}
                        </p>
                      </div>
                      {device.id !== mine && (
                        <Button
                          variant="outline"
                          disabled={!online}
                          onClick={() => {
                            setConfirming(device.id);
                          }}
                        >
                          {copy.signOut}
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              )
            }
          </Loaded>
        )}
      </Panel>
      <Dialog
        open={confirming !== null}
        onClose={() => {
          setConfirming(null);
        }}
        title={copy.confirmTitle}
        description={copy.confirm}
      >
        <FormError message={signOut.error === null ? undefined : errorMessage(signOut.error)} />
        <div className="flex flex-col gap-2">
          <Button
            size="lg"
            variant="destructive"
            busy={signOut.isPending}
            onClick={() => {
              if (confirming === null) return;
              signOut.mutate(confirming, {
                onSuccess: () => {
                  toast.success(copy.done);
                  setConfirming(null);
                },
              });
            }}
          >
            {copy.confirmButton}
          </Button>
          <Button
            size="lg"
            variant="ghost"
            onClick={() => {
              setConfirming(null);
            }}
          >
            {copy.cancel}
          </Button>
        </div>
      </Dialog>
    </>
  );
}
