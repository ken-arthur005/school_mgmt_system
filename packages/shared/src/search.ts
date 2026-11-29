import { tryNormalizeGhanaPhone } from './phone';

/**
 * What a search box text means, worked out the same way everywhere (the API in SQL, devices on
 * their offline copy): a phone number in any common Ghana format, or else name words and an
 * admission number.
 */
export interface SearchTerms {
  /** Lower-case words; every one must appear somewhere in the full name. */
  words: string[];
  /** Lower-case; an admission number must match it exactly (ignoring case). */
  exact: string;
  /** E.164 when the text is a Ghana phone number, else null. */
  phone: string | null;
}

export function searchTerms(text: string): SearchTerms {
  const trimmed = text.trim();
  return {
    words: trimmed
      .toLowerCase()
      .split(/\s+/)
      .filter((word) => word !== ''),
    exact: trimmed.toLowerCase(),
    phone: tryNormalizeGhanaPhone(trimmed),
  };
}

/** True when every search word appears in the full name (ignoring case). */
export function nameMatchesWords(
  words: readonly string[],
  ...names: readonly (string | null)[]
): boolean {
  if (words.length === 0) return false;
  const fullName = names
    .filter((name) => name !== null)
    .join(' ')
    .toLowerCase();
  return words.every((word) => fullName.includes(word));
}
