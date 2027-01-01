import type { Me } from '@school-mgmt/shared';
import { createFileRoute, Outlet, redirect } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { CloudDownload } from 'lucide-react';
import { useEffect } from 'react';
import { AppShell } from '@/components/app-shell';
import { ErrorState, PageSkeleton } from '@/components/states';
import { Button } from '@/components/ui/button';
import { ChoosePasswordScreen } from '@/features/auth/components/choose-password-screen';
import { useMe } from '@/features/me/hooks';
import { accessToken, signOut } from '@/lib/auth/supabase';
import { beginSession } from '@/lib/session';
import { localDb, readMeta } from '@/lib/sync/db';
import { useSyncState } from '@/lib/sync/engine';
import { syncCopy } from '@/lib/sync/status';
import { useOnline } from '@/lib/use-online';

/** The first sign-in on a device downloads the person's records before the app opens. */
function FirstDownload() {
  const online = useOnline();
  const { pages } = useSyncState();
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 px-4 text-center">
      <span className="grid size-16 place-items-center rounded-full bg-secondary [&_svg]:size-8">
        <CloudDownload aria-hidden className="motion-safe:animate-pulse" />
      </span>
      <h1 className="text-xl font-bold">{syncCopy.firstTime.title}</h1>
      <p role="status" className="text-muted-foreground">
        {online ? syncCopy.firstTime.body : syncCopy.firstTime.offline}
      </p>
      {online && pages > 0 && (
        <progress className="w-full accent-primary" aria-label={syncCopy.firstTime.title} />
      )}
    </main>
  );
}

function Session({ me }: { me: Me }) {
  useEffect(() => {
    void beginSession(me.userId);
  }, [me.userId]);
  const ready = useLiveQuery(async () => (await readMeta(localDb, 'ready')) ?? false, []);
  if (ready === undefined) return <PageSkeleton />;
  if (!ready) return <FirstDownload />;
  return (
    <AppShell me={me}>
      <Outlet />
    </AppShell>
  );
}

/** Everything behind sign-in. */
function SignedIn() {
  const me = useMe();
  // Before anything is downloaded: the API refuses everything else until then.
  if (me.data?.mustChangePassword === true) return <ChoosePasswordScreen />;
  if (me.data !== undefined) return <Session me={me.data} />;
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-3 px-4">
      {me.error === null ? (
        <PageSkeleton />
      ) : (
        <>
          <ErrorState error={me.error} retry={() => void me.refetch()} />
          <Button variant="ghost" onClick={() => void signOut()}>
            Sign out
          </Button>
        </>
      )}
    </main>
  );
}

export const Route = createFileRoute('/_app')({
  beforeLoad: async () => {
    if ((await accessToken()) === null) throw redirect({ to: '/sign-in', replace: true });
  },
  component: SignedIn,
});
