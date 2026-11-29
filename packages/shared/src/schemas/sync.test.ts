import { describe, expect, test } from 'vitest';
import { idFingerprintText, reachIncludes, type SyncReach } from './sync';

const YEAR = '019a0000-0000-7000-8000-000000000001';
const LAST_YEAR = '019a0000-0000-7000-8000-000000000002';
const CLASS_4A = '019a0000-0000-7000-8000-00000000004a';
const CLASS_5A = '019a0000-0000-7000-8000-00000000005a';

const enrolment = (overrides: Partial<Parameters<typeof reachIncludes>[2][number]> = {}) => ({
  class_id: CLASS_4A,
  academic_year_id: YEAR,
  status: 'active',
  is_boarder: false,
  archived_at: null,
  ...overrides,
});

const form4A: SyncReach = { kind: 'limited', classIds: [CLASS_4A], boarders: false };
const boarders: SyncReach = { kind: 'limited', classIds: [], boarders: true };

describe('reachIncludes', () => {
  test.each([
    {
      name: 'school-wide reach sees everyone',
      reach: { kind: 'all' } as const,
      rows: [],
      yes: true,
    },
    { name: 'no reach sees no one', reach: null, rows: [enrolment()], yes: false },
    { name: 'their class this year', reach: form4A, rows: [enrolment()], yes: true },
    {
      name: 'another class',
      reach: form4A,
      rows: [enrolment({ class_id: CLASS_5A })],
      yes: false,
    },
    {
      name: 'their class last year only',
      reach: form4A,
      rows: [enrolment({ academic_year_id: LAST_YEAR })],
      yes: false,
    },
    {
      name: 'a student who has left the class',
      reach: form4A,
      rows: [enrolment({ status: 'withdrawn' })],
      yes: false,
    },
    {
      name: 'an archived enrolment',
      reach: form4A,
      rows: [enrolment({ archived_at: '2026-10-01T00:00:00.000Z' })],
      yes: false,
    },
    {
      name: 'a boarder, for the housemaster',
      reach: boarders,
      rows: [enrolment({ class_id: CLASS_5A, is_boarder: true })],
      yes: true,
    },
    {
      name: 'a day student, for the housemaster',
      reach: boarders,
      rows: [enrolment({ class_id: CLASS_5A })],
      yes: false,
    },
  ])('$name → $yes', ({ reach, rows, yes }) => {
    expect(reachIncludes(reach, YEAR, rows)).toBe(yes);
  });

  test('limited reach sees no one before the first academic year starts', () => {
    expect(reachIncludes(form4A, null, [enrolment()])).toBe(false);
  });
});

describe('idFingerprintText', () => {
  test('order does not matter', () => {
    expect(idFingerprintText(['b', 'c', 'a'])).toBe('a\nb\nc');
    expect(idFingerprintText(new Set(['c', 'a', 'b']))).toBe(idFingerprintText(['a', 'b', 'c']));
  });
});
