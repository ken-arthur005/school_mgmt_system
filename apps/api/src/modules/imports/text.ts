// Comparing what people typed: accents, capitals, spaces and punctuation don't count.

const unaccented = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Letters and digits only: "Basic 4 A" and "BASIC-4A" are the same. */
export const squash = (text: string) => unaccented(text).replace(/[^\p{L}\p{N}]/gu, '');

/** The words of a name or heading, lower case: "Asante-Mensah, K." → asante, mensah, k. */
export const wordsOf = (text: string): string[] => unaccented(text).match(/[\p{L}\p{N}]+/gu) ?? [];

/** Blank, or one of the ways people write "nothing". */
export const isBlank = (text: string) =>
  /^(|[-–—.?*/]+|n\/?a|nil|none|null|not available|unknown)$/i.test(text.trim());

/** Whose name this is, whatever order it is written in. */
export const nameKey = (...names: (string | null)[]) =>
  [...new Set(names.flatMap((name) => wordsOf(name ?? '')))].sort().join(' ');

/**
 * Two names that could be one person: every word of the shorter name (two words at least) is in
 * the longer one, so "Ama Mensah" matches "Mensah Ama Serwaa".
 */
export function sameName(a: string, b: string): boolean {
  const [shorter, longer] = [a.split(' '), b.split(' ')].sort((x, y) => x.length - y.length);
  if (shorter === undefined || longer === undefined || shorter.length < 2) return a === b;
  const words = new Set(longer);
  return shorter.every((word) => words.has(word));
}

/** "MENSAH" or "mensah" → "Mensah". Names already in mixed case are left alone. */
export function tidyName(text: string): string {
  const name = text.trim().replace(/\s+/g, ' ');
  if (name !== name.toUpperCase() && name !== name.toLowerCase()) return name;
  return name.toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (match) => match.toUpperCase());
}
