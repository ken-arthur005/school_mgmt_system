import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { meQuery } from '@/features/me/hooks';
import { handleDeviceSignedOut, handlePasswordChangeNeeded } from '@/lib/api';
import { supabase } from '@/lib/auth/supabase';
import { createQueryClient } from '@/lib/query';
import { SearchProvider } from '@/lib/search-text';
import { forgetThisDevice } from '@/lib/session';
import { stopSync } from '@/lib/sync/engine';
import { createAppRouter } from './router';
import './index.css';

const queryClient = createQueryClient();
const router = createAppRouter(queryClient);

// A phone signed out remotely (lost or stolen) wipes itself the moment the server says so.
handleDeviceSignedOut(forgetThisDevice);

// Asking again who is signed in brings up the "Choose a new password" screen.
handlePasswordChangeNeeded(() => {
  void queryClient.invalidateQueries({ queryKey: meQuery.queryKey });
});

// Signed out (by the button, an expired login or another tab): stop syncing, forget what was
// loaded, then show the sign-in screen. Whether the device's copy is kept is decided in
// lib/session.ts.
supabase.auth.onAuthStateChange((event) => {
  if (event !== 'SIGNED_OUT') return;
  stopSync();
  queryClient.clear();
  void router.navigate({ to: '/sign-in', replace: true });
});

const root = document.getElementById('root');
if (!root) {
  throw new Error('Missing #root element in index.html');
}

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <SearchProvider>
        <RouterProvider router={router} />
      </SearchProvider>
    </QueryClientProvider>
  </StrictMode>,
);
