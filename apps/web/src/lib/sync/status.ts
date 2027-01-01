import type { SyncState } from './engine';

export const syncCopy = {
  saved: 'All saved',
  waiting: 'Saved on this phone. Will send when the internet is back.',
  sending: 'Sending…',
  problems: 'Some changes didn’t save. Tap to see.',
  firstTime: {
    title: 'Getting your records ready…',
    body: 'This only happens the first time you sign in on this device.',
    offline:
      'This device needs the internet the first time you sign in. Connect, then this screen will carry on.',
  },
  problemsTitle: 'Changes that didn’t save',
  problemsIntro:
    'The school server refused these changes, so they were undone on this device. The reason is under each one.',
  someParent: 'A parent or guardian',
  someClass: 'One of your classes',
  classList: 'Class list',
  youWrote: (note: string) => `You wrote: “${note}”`,
  dismiss: 'Dismiss',
  offlineHint: 'No internet. You can still look things up.',
  needsInternet: 'Needs internet',
  savedOnPhone: 'Saved on this phone. Will send when the internet is back.',
  deliveredTitle: 'You’re back online',
  delivered: (count: number) =>
    count === 1
      ? 'Your change has been sent to the school.'
      : `Your ${String(count)} changes have been sent to the school.`,
  unsentWarning: (count: number) =>
    count === 1
      ? '1 change hasn’t been sent yet. If you sign out now it will be lost.'
      : `${count} changes haven’t been sent yet. If you sign out now they will be lost.`,
  signOutAnyway: 'Sign out anyway',
  stay: 'Stay signed in',
};

export type SyncMessage = 'saved' | 'waiting' | 'sending' | 'problems';

/** Which of the four messages the top bar shows. */
export function syncMessage(input: {
  online: boolean;
  unsent: number;
  problems: number;
  state: Pick<SyncState, 'running' | 'failure'>;
}): SyncMessage {
  if (input.problems > 0) return 'problems';
  if (input.unsent === 0) return 'saved';
  if (!input.online || input.state.failure !== null) return 'waiting';
  return 'sending';
}
