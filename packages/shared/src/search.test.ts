import { describe, expect, test } from 'vitest';
import { nameMatchesWords, searchTerms } from './search';

describe('searchTerms', () => {
  test.each([
    { text: '024 400 0102', phone: '+233244000102' },
    { text: '+233 24 400 0102', phone: '+233244000102' },
    { text: '233244000102', phone: '+233244000102' },
    { text: 'Ama Asamoah', phone: null },
    { text: '2026/0001', phone: null },
  ])('"$text" → phone $phone', ({ text, phone }) => {
    expect(searchTerms(text).phone).toBe(phone);
  });

  test('words are lower-case and blank-free', () => {
    expect(searchTerms('  Ama   ASAMOAH ')).toMatchObject({
      words: ['ama', 'asamoah'],
      exact: 'ama   asamoah',
    });
  });
});

describe('nameMatchesWords', () => {
  test.each([
    { words: ['ama'], names: ['Ama', null, 'Asamoah'], match: true },
    { words: ['ama', 'asam'], names: ['Ama', null, 'Asamoah'], match: true },
    { words: ['asamoah', 'ama'], names: ['Ama', 'Serwaa', 'Asamoah'], match: true },
    { words: ['serwaa'], names: ['Ama', 'Serwaa', 'Asamoah'], match: true },
    { words: ['kofi'], names: ['Ama', null, 'Asamoah'], match: false },
    { words: ['ama', 'kofi'], names: ['Ama', null, 'Asamoah'], match: false },
    { words: [], names: ['Ama', null, 'Asamoah'], match: false },
  ])('$words in $names → $match', ({ words, names, match }) => {
    expect(nameMatchesWords(words, ...names)).toBe(match);
  });
});
