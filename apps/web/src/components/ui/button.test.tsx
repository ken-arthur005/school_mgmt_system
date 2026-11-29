import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { Button } from './button';

afterEach(() => {
  vi.restoreAllMocks();
});

const setOnline = (online: boolean) => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online);
};

describe('Button needsInternet', () => {
  test('online: works as usual', () => {
    setOnline(true);
    render(<Button needsInternet>Add a note</Button>);
    expect(screen.getByRole('button', { name: 'Add a note' })).toBeEnabled();
  });

  test('offline: switched off, and it says why', () => {
    setOnline(false);
    render(<Button needsInternet>Add a note</Button>);
    expect(screen.getByRole('button', { name: 'Add a note (Needs internet)' })).toBeDisabled();
  });

  test('offline, icon only: the reason is in its label', () => {
    setOnline(false);
    render(
      <Button needsInternet size="icon" aria-label="Remove note">
        x
      </Button>,
    );
    expect(screen.getByRole('button', { name: 'Remove note (Needs internet)' })).toBeDisabled();
  });

  test('buttons without it are unaffected offline', () => {
    setOnline(false);
    render(<Button>Save changes</Button>);
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  });
});
