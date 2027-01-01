import 'fake-indexeddb/auto';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test } from 'vitest';
import { localDb } from '@/lib/sync/db';
import { SyncStatus } from './sync-status';

afterEach(async () => {
  await localDb.problems.clear();
});

describe('changes that didn’t save', () => {
  test('tapping the bar lists them, newest first, with the reason; they can be dismissed', async () => {
    await localDb.problems.bulkPut([
      // Saved by an older version of the app, which didn't note the kind.
      {
        id: 'a',
        who: 'Akosua Asamoah',
        fields: ['occupation'],
        message: 'Not your class.',
        at: 1,
      },
      {
        id: 'b',
        kind: 'class_list_check',
        who: 'Basic 4A',
        fields: [],
        note: 'Ama is missing',
        message: 'This list has changed. Please check it again.',
        at: 2,
      },
    ]);
    const user = userEvent.setup();
    render(<SyncStatus />);
    await user.click(await screen.findByRole('button', { name: /didn’t save/ }));
    await waitFor(() => {
      expect(screen.getAllByRole('listitem')).toHaveLength(2);
    });
    const [first, second] = screen.getAllByRole('listitem');
    expect(first).toHaveTextContent(
      'Basic 4AClass listYou wrote: “Ama is missing”This list has changed.',
    );
    expect(second).toHaveTextContent('Akosua AsamoahOccupationNot your class.');
    await user.click(screen.getAllByRole('button', { name: 'Dismiss' })[0] as HTMLElement);
    await waitFor(() => {
      expect(screen.getAllByRole('listitem')).toHaveLength(1);
    });
  });
});
