import { act, render, screen } from '@testing-library/react';
import { Toaster } from 'sonner';
import { expect, test, vi } from 'vitest';
import { ChangesSentNotice } from './changes-sent-notice';

const delivered = vi.hoisted(() => ({
  notify: undefined as ((count: number) => void) | undefined,
}));
vi.mock('@/lib/sync/engine', () => ({
  onChangesDelivered: (listener: (count: number) => void) => {
    delivered.notify = listener;
    return () => undefined;
  },
}));

test.each([
  { count: 1, text: 'Your change has been sent to the school.' },
  { count: 3, text: 'Your 3 changes have been sent to the school.' },
])('$count sent → "$text"', async ({ count, text }) => {
  render(
    <>
      <Toaster />
      <ChangesSentNotice />
    </>,
  );
  act(() => {
    delivered.notify?.(count);
  });
  expect(await screen.findByText('You’re back online')).toBeInTheDocument();
  expect(await screen.findByText(text)).toBeInTheDocument();
});
