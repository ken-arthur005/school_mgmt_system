import { describe, expect, test } from 'vitest';
import { syncMessage } from './status';

const idle = { running: false, failure: null } as const;

describe('syncMessage', () => {
  test.each([
    { name: 'nothing waiting', online: true, unsent: 0, problems: 0, state: idle, shows: 'saved' },
    {
      name: 'nothing waiting, offline',
      online: false,
      unsent: 0,
      problems: 0,
      state: idle,
      shows: 'saved',
    },
    {
      name: 'a change, offline',
      online: false,
      unsent: 1,
      problems: 0,
      state: idle,
      shows: 'waiting',
    },
    {
      name: 'a change, server unreachable',
      online: true,
      unsent: 2,
      problems: 0,
      state: { running: false, failure: 'offline' as const },
      shows: 'waiting',
    },
    {
      name: 'a change, online',
      online: true,
      unsent: 1,
      problems: 0,
      state: { running: true, failure: null },
      shows: 'sending',
    },
    {
      name: 'a refused change beats everything',
      online: false,
      unsent: 3,
      problems: 1,
      state: idle,
      shows: 'problems',
    },
  ])('$name → $shows', ({ online, unsent, problems, state, shows }) => {
    expect(syncMessage({ online, unsent, problems, state })).toBe(shows);
  });
});
