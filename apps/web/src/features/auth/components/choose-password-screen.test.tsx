import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import * as apiModule from '@/lib/api';
import * as auth from '@/lib/auth/supabase';
import { ChoosePasswordScreen } from './choose-password-screen';

const watchApi = () => vi.spyOn(apiModule, 'api');
const watchSignIn = () => vi.spyOn(auth, 'signInAgain').mockResolvedValue(true);
const watchSignOut = () => vi.spyOn(auth, 'signOut').mockResolvedValue();
let api: ReturnType<typeof watchApi>;
let signInAgain: ReturnType<typeof watchSignIn>;
let signOut: ReturnType<typeof watchSignOut>;

beforeEach(() => {
  api = watchApi().mockResolvedValue({ ok: true });
  signInAgain = watchSignIn();
  signOut = watchSignOut();
});
afterEach(() => {
  vi.restoreAllMocks();
});

async function fill(current: string, next: string, repeat: string) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ChoosePasswordScreen />
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  await user.type(screen.getByLabelText('Temporary password'), current);
  await user.type(screen.getByLabelText('New password'), next);
  await user.type(screen.getByLabelText('New password again'), repeat);
  await user.click(screen.getByRole('button', { name: 'Save and continue' }));
}

test('saves the new password, then signs in with it', async () => {
  await fill('h7km-3wpq-x9rt', 'four words of mine', 'four words of mine');
  await waitFor(() => {
    expect(signInAgain).toHaveBeenCalledWith('four words of mine');
  });
  expect(api).toHaveBeenCalledWith('/me/password', expect.anything(), {
    method: 'POST',
    body: { currentPassword: 'h7km-3wpq-x9rt', newPassword: 'four words of mine' },
  });
  expect(signOut).not.toHaveBeenCalled();
});

test('if signing in again fails, it goes back to the sign-in screen', async () => {
  signInAgain.mockResolvedValue(false);
  await fill('h7km-3wpq-x9rt', 'four words of mine', 'four words of mine');
  await waitFor(() => {
    expect(signOut).toHaveBeenCalled();
  });
});

test.each([
  ['different repeats', 'temp-pass', 'four words of mine', 'four words', /are not the same/],
  ['a short password', 'temp-pass', 'short', 'short', /at least 8 characters/i],
  ['the temporary one again', 'temp-pass', 'temp-pass', 'temp-pass', /different from the temp/],
])('refuses %s without asking the server', async (_, current, next, repeat, message) => {
  await fill(current, next, repeat);
  expect(await screen.findByRole('alert')).toHaveTextContent(message);
  expect(api).not.toHaveBeenCalled();
});

test('shows the server’s refusal', async () => {
  api.mockRejectedValue(new apiModule.ApiError(400, 'validation_error', 'Not correct.'));
  await fill('wrong-one', 'four words of mine', 'four words of mine');
  expect(await screen.findByText('Not correct.')).toBeInTheDocument();
  expect(signInAgain).not.toHaveBeenCalled();
});
