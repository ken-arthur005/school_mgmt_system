import { describe, expect, test } from 'vitest';
import { classEditSchema, levelEditSchema, termEditSchema, yearEditSchema } from './setup';

const messages = (result: { error?: { issues: { path: PropertyKey[]; message: string }[] } }) =>
  result.error?.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`) ?? [];

describe('academic years', () => {
  const year = { name: '2027/2028', startsOn: '2027-09-06', endsOn: '2028-07-21' };
  test('a normal year', () => {
    expect(yearEditSchema.safeParse(year).success).toBe(true);
  });
  test.each([
    [{ name: '2027' }, 'name: Write it like 2026/2027.'],
    [{ startsOn: '' }, 'startsOn: Please choose a date.'],
    [{ endsOn: '2027-09-06' }, 'endsOn: The last day must come after the first day.'],
  ])('%j is refused', (change, message) => {
    expect(messages(yearEditSchema.safeParse({ ...year, ...change }))).toEqual([message]);
  });
});

describe('terms', () => {
  const term = {
    startsOn: '2027-09-06',
    endsOn: '2027-12-16',
    midTermBreakStartsOn: null,
    midTermBreakEndsOn: null,
  };
  test.each([
    [{}, []],
    [{ midTermBreakStartsOn: '2027-10-21', midTermBreakEndsOn: '2027-10-25' }, []],
    [{ midTermBreakStartsOn: '2027-10-21', midTermBreakEndsOn: '2027-10-21' }, []],
    [
      { midTermBreakStartsOn: '2027-10-21' },
      ['midTermBreakEndsOn: Please fill in both break dates.'],
    ],
    [
      { midTermBreakEndsOn: '2027-10-21' },
      ['midTermBreakStartsOn: Please fill in both break dates.'],
    ],
    [
      { midTermBreakStartsOn: '2027-10-21', midTermBreakEndsOn: '2027-10-20' },
      ['midTermBreakEndsOn: The break must end on or after the day it starts.'],
    ],
    [
      { midTermBreakStartsOn: '2027-12-15', midTermBreakEndsOn: '2027-12-20' },
      ['midTermBreakStartsOn: The break must be inside the term.'],
    ],
    [{ endsOn: '2027-01-01' }, ['endsOn: The last day must come after the first day.']],
  ])('%j → %j', (change, expected) => {
    expect(messages(termEditSchema.safeParse({ ...term, ...change }))).toEqual(expected);
  });
});

describe('short codes and class letters', () => {
  test.each([
    [' b4 ', 'B4'],
    ['math', 'MATH'],
  ])('code %j is stored as %j', (code, stored) => {
    expect(levelEditSchema.parse({ code, name: 'X', stage: 'primary' }).code).toBe(stored);
  });
  test.each(['', 'B 4', 'TOOLONGCODE', 'B-4'])('code %j is refused', (code) => {
    expect(levelEditSchema.safeParse({ code, name: 'X', stage: 'primary' }).success).toBe(false);
  });
  test.each([
    ['a', 'A'],
    [null, null],
  ])('letter %j is stored as %j', (stream, stored) => {
    expect(classEditSchema.parse({ stream }).stream).toBe(stored);
  });
  test.each(['', 'AB', '1'])('letter %j is refused', (stream) => {
    expect(classEditSchema.safeParse({ stream }).success).toBe(false);
  });
});
