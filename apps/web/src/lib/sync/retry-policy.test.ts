import { describe, expect, test } from 'vitest';
import type { GuardianEditEntry, OutboxEntry } from './db';
import { afterRefusal, backoffMs, MAX_REFUSALS, readyToSend, REFUSAL_GAP_MS } from './retry-policy';

const entry = (overrides: Partial<GuardianEditEntry> = {}): OutboxEntry => ({
  id: '0190d0d0-0000-7000-8000-000000000001',
  kind: 'guardian_edit',
  rowId: '0190d0d0-0000-7000-8000-000000000002',
  changes: { occupation: 'Trader' },
  createdAt: 0,
  refusals: 0,
  lastRefusedAt: null,
  ...overrides,
});

describe('readyToSend', () => {
  test.each([
    { name: 'never refused', last: null, now: 0, ready: true },
    { name: 'refused just now', last: 1_000, now: 1_000, ready: false },
    { name: 'refused 10 s ago', last: 1_000, now: 11_000, ready: false },
    { name: 'refused a gap ago', last: 1_000, now: 1_000 + REFUSAL_GAP_MS, ready: true },
  ])('$name → $ready', ({ last, now, ready }) => {
    expect(readyToSend(entry({ lastRefusedAt: last, refusals: last === null ? 0 : 1 }), now)).toBe(
      ready,
    );
  });
});

describe('afterRefusal', () => {
  test('gives up on the third refusal, about a minute after the first', () => {
    let current = entry();
    const times = [0, REFUSAL_GAP_MS, 2 * REFUSAL_GAP_MS];
    const decisions = times.map((now) => {
      const result = afterRefusal(current, now, 'forbidden');
      current = result.entry;
      return result.giveUp;
    });
    expect(decisions).toEqual([false, false, true]);
    expect(current).toMatchObject({ refusals: MAX_REFUSALS, lastRefusedAt: 2 * REFUSAL_GAP_MS });
  });

  test('gives up at once when the class list changed: only a new look helps', () => {
    expect(afterRefusal(entry(), 0, 'class_list_changed').giveUp).toBe(true);
  });
});

describe('backoffMs', () => {
  test.each([
    { failures: 0, wait: 0 },
    { failures: 1, wait: 5_000 },
    { failures: 2, wait: 10_000 },
    { failures: 3, wait: 20_000 },
    { failures: 7, wait: 300_000 },
    { failures: 30, wait: 300_000 },
  ])('$failures failures → wait $wait ms', ({ failures, wait }) => {
    expect(backoffMs(failures)).toBe(wait);
  });
});
