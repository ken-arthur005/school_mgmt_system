import {
  formatDate,
  type ImportField,
  type ImportNeed,
  type Relationship,
  type Sex,
  tryNormalizeGhanaPhone,
  usuallyBoards,
} from '@school-mgmt/shared';
import type { ImportClass } from './class-names';
import { writtenClass } from './class-names';
import { personIn } from './guess-columns';
import { isBlank, squash, tidyName } from './text';

export interface ParsedGuardian {
  slot: 1 | 2;
  surname: string;
  firstName: string;
  otherNames: string | null;
  phone: string;
  otherPhone: string | null;
  whatsappPhone: string | null;
  relationship: Relationship;
}

export interface ParsedRow {
  rowNumber: number;
  admissionNumber: string | null;
  surname: string;
  firstName: string;
  otherNames: string | null;
  sex: Sex | null;
  dateOfBirth: string | null;
  admittedOn: string | null;
  /** As written in the sheet. */
  classText: string;
  class: ImportClass | null;
  isBoarder: boolean;
  /** What the sheet says about WhatsApp, if anything. */
  consent: boolean | null;
  guardians: ParsedGuardian[];
  /** Parents named without a phone number. */
  parentsWithoutPhone: number;
  /** In plain words; any problem stops the import until the row is fixed or left out. */
  problems: string[];
}

export interface RowRules {
  headings: readonly string[];
  columns: readonly (ImportField | null)[];
  /** Every row's class, when the sheet has no class column. */
  onlyClass: ImportClass | null;
  findClass: (text: string) => ImportClass | null;
  today: string;
}

/** What must still be matched before rows can be read. */
export function missingColumns(
  columns: readonly (ImportField | null)[],
  hasOneClass: boolean,
): ImportNeed[] {
  const has = (...fields: ImportField[]) => fields.some((field) => columns.includes(field));
  const missing: ImportNeed[] = [];
  const fullName = has('fullNameSurnameFirst', 'fullNameSurnameLast');
  if (!fullName && !(has('surname') && has('firstName', 'givenNames'))) missing.push('studentName');
  if (!has('sex')) missing.push('sex');
  if (!has('className') && !hasOneClass) missing.push('class');
  const names = [
    has('guardianNameSurnameFirst', 'guardianNameSurnameLast'),
    has('guardian2NameSurnameFirst', 'guardian2NameSurnameLast'),
  ];
  const phones = [has('guardianPhone'), has('guardian2Phone')];
  if (!names.includes(true)) missing.push('guardianName');
  if (!phones.includes(true)) missing.push('guardianPhone');
  return missing;
}

interface Name {
  surname: string;
  firstName: string;
  otherNames: string | null;
}

const words = (text: string) => text.split(/\s+/).filter((word) => word !== '');

/** One name written in full, in the order the office said. A comma always follows the surname. */
export function splitName(text: string, surnameFirst: boolean): Name | null {
  const [beforeComma = '', ...rest] = text.split(',');
  const afterComma = rest.join(' ');
  if (rest.length > 0 && beforeComma.trim() !== '' && afterComma.trim() !== '') {
    const [firstName = '', ...others] = words(afterComma);
    return named(beforeComma, firstName, others.join(' '));
  }
  const all = words(text.replaceAll(',', ' '));
  const surname = surnameFirst ? all.shift() : all.pop();
  const [firstName, ...others] = all;
  if (surname === undefined || firstName === undefined) return null;
  return named(surname, firstName, others.join(' '));
}

const named = (surname: string, firstName: string, others: string): Name => ({
  surname: tidyName(surname),
  firstName: tidyName(firstName),
  otherNames: others.trim() === '' ? null : tidyName(others),
});

const TITLES = /^(mr|mrs|ms|miss|madam|mad|mme|dr|rev|prof|sir|eng|ing)\b[.\s]*/i;
const withoutTitles = (text: string): string => {
  const shorter = text.trim().replace(TITLES, '');
  return shorter === text.trim() ? shorter : withoutTitles(shorter);
};

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function realDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day && year >= 1900
    ? date.toISOString().slice(0, 10)
    : null;
}

/** Day first, as Ghana writes dates: 05/03/2015 is 5 March. */
export function parseDate(text: string, today: string): string | null {
  const trimmed = text.trim();
  const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ].*)?$/.exec(trimmed);
  if (iso !== null) return realDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  // A date in a cell Excel thinks is a plain number: days since 1900.
  if (/^\d{5}$/.test(trimmed)) {
    return new Date(Date.UTC(1899, 11, 30) + Number(trimmed) * 86_400_000)
      .toISOString()
      .slice(0, 10);
  }
  const parts = trimmed.toLowerCase().match(/\d+|[a-z]+/g) ?? [];
  const [day, month, year] = parts.filter((part) => !/^(st|nd|rd|th|of)$/.test(part));
  if (day === undefined || month === undefined || year === undefined) return null;
  if (!/^\d{1,2}$/.test(day) || !/^(\d{2}|\d{4})$/.test(year)) return null;
  const monthNumber = /^\d{1,2}$/.test(month)
    ? Number(month)
    : month.length >= 3
      ? MONTHS.indexOf(month.slice(0, 3)) + 1
      : 0;
  // "15" is 2015: these are children.
  const fullYear = year.length === 4 ? Number(year) : 2000 + Number(year);
  if (year.length === 2 && fullYear > Number(today.slice(0, 4))) return null;
  return monthNumber === 0 ? null : realDate(fullYear, monthNumber, Number(day));
}

function parsePhone(text: string): string | null {
  const digits = text.replace(/\D/g, '');
  // Excel drops the first 0 of a number: 244123456.
  return tryNormalizeGhanaPhone(/^[2-9]\d{8}$/.test(digits) ? `0${digits}` : text);
}

/** One or more numbers in a cell: "0244123456 / 0201234567". Null if any part isn't a number. */
export function parsePhones(text: string): string[] | null {
  const digits = text.replace(/\D/g, '');
  // More digits than one number has: split first, or the second number would be read as an
  // extension of the first and lost.
  if (digits.length <= 12) {
    const whole = parsePhone(text);
    if (whole !== null) return [whole];
  }
  const parts =
    /^0\d{9}0\d{9}$/.test(digits) && !/[/,;&\n]|\bor\b|\band\b/i.test(text)
      ? [digits.slice(0, 10), digits.slice(10)]
      : text.split(/[/,;&\n]|\bor\b|\band\b/i).filter((part) => !isBlank(part));
  const phones = parts.map(parsePhone);
  const valid = phones.filter((phone) => phone !== null);
  return valid.length === phones.length && valid.length > 0 ? [...new Set(valid)] : null;
}

const SEXES: Readonly<Record<string, Sex>> = {
  m: 'male',
  male: 'male',
  boy: 'male',
  b: 'male',
  f: 'female',
  female: 'female',
  girl: 'female',
  g: 'female',
};
const YES = new Set(['y', 'yes', 'true', '1', 'agreed', 'agree', 'ok', 'x', '✓', '✔', '√']);
const NO = new Set(['n', 'no', 'false', '0', 'disagree', 'refused']);

const RELATIONSHIPS: Readonly<Record<string, Relationship>> = {
  mother: 'mother',
  mum: 'mother',
  mummy: 'mother',
  mom: 'mother',
  mama: 'mother',
  father: 'father',
  dad: 'father',
  daddy: 'father',
  papa: 'father',
  grandmother: 'grandmother',
  grandma: 'grandmother',
  grandmum: 'grandmother',
  grandfather: 'grandfather',
  grandpa: 'grandfather',
  granddad: 'grandfather',
  aunt: 'aunt',
  auntie: 'aunt',
  aunty: 'aunt',
  uncle: 'uncle',
  sibling: 'sibling',
  brother: 'sibling',
  sister: 'sibling',
  guardian: 'guardian',
  parent: 'guardian',
  caretaker: 'guardian',
  other: 'other',
};

const answer = (text: string): boolean | null => {
  const key = text.trim().toLowerCase().replace(/[.\s]/g, '');
  return YES.has(key) ? true : NO.has(key) ? false : null;
};

export function parseRow(
  { rowNumber, cells }: { rowNumber: number; cells: readonly string[] },
  rules: RowRules,
): ParsedRow {
  const problems: string[] = [];
  const headingOf = (field: ImportField) => rules.headings[rules.columns.indexOf(field)] ?? '';
  const has = (field: ImportField) => rules.columns.includes(field);
  const get = (field: ImportField) => {
    const index = rules.columns.indexOf(field);
    const text = index === -1 ? '' : (cells[index] ?? '').trim();
    return isBlank(text) ? '' : text;
  };
  const date = (field: ImportField, what: string) => {
    const text = get(field);
    if (text === '') return null;
    const value = parseDate(text, rules.today);
    if (value === null) problems.push(`${what} “${text}” isn’t a date. Write it like 05/03/2015.`);
    else if (value > rules.today) problems.push(`${what} ${formatDate(value)} is in the future.`);
    return value;
  };
  const fullName = (first: ImportField, last: ImportField) =>
    has(first)
      ? { text: get(first), surnameFirst: true }
      : { text: get(last), surnameFirst: false };

  // --- The student ---
  let name: Name;
  if (has('fullNameSurnameFirst') || has('fullNameSurnameLast')) {
    const { text, surnameFirst } = fullName('fullNameSurnameFirst', 'fullNameSurnameLast');
    const split = splitName(text, surnameFirst);
    if (text === '') problems.push('The student’s name is missing.');
    else if (split === null) problems.push('Write the student’s first name and surname.');
    name = split ?? named('', text, '');
  } else {
    const [first = '', ...rest] = has('firstName')
      ? [get('firstName'), get('otherNames')]
      : words(get('givenNames'));
    name = named(get('surname'), first, rest.join(' '));
    if (name.surname === '') problems.push('The student’s surname is missing.');
    if (name.firstName === '') problems.push('The student’s first name is missing.');
  }
  if (/\d/.test(`${name.surname}${name.firstName}${name.otherNames ?? ''}`)) {
    problems.push('The student’s name has a number in it.');
  }
  if ([name.surname, name.firstName, name.otherNames ?? ''].some((part) => part.length > 100)) {
    problems.push('The student’s name is too long.');
  }

  const sexText = get('sex');
  const sex = SEXES[squash(sexText)] ?? null;
  if (sexText === '') problems.push('Boy or girl is missing. Write M or F.');
  else if (sex === null) problems.push(`“${sexText}” isn’t M or F.`);

  const dateOfBirth = date('dateOfBirth', 'The date of birth');
  const admittedOn = date('admittedOn', 'The admission date');
  if (dateOfBirth !== null && dateOfBirth <= rules.today) {
    const age = Number(rules.today.slice(0, 4)) - Number(dateOfBirth.slice(0, 4));
    if (age > 25) {
      problems.push(`Born ${formatDate(dateOfBirth)} would make them about ${String(age)}.`);
    }
    if (admittedOn !== null && dateOfBirth >= admittedOn) {
      problems.push('The admission date is before the date of birth.');
    }
  }

  const admissionNumber = get('admissionNumber').replace(/\s+/g, ' ') || null;
  if (admissionNumber !== null && admissionNumber.length > 30) {
    problems.push('The admission number is too long.');
  }

  const classText = has('className')
    ? get('className') === ''
      ? ''
      : [get('className'), get('stream')].filter((part) => part !== '').join(' ')
    : '';
  const found = has('className')
    ? classText === ''
      ? null
      : rules.findClass(classText)
    : rules.onlyClass;
  if (has('className') && writtenClass(classText) === '') problems.push('The class is missing.');

  const boardingText = get('boarding');
  const boards = /^(b|boarder|boarding|board|hostel|resident(ial)?)$/i.test(boardingText)
    ? true
    : /^(d|day|day student|day pupil|non[- ]?boarder)$/i.test(boardingText)
      ? false
      : answer(boardingText);
  if (boardingText !== '' && boards === null) {
    problems.push(`Boarding “${boardingText}” isn’t Yes or No.`);
  }

  const consentText = get('consent');
  // "No" under a WhatsApp heading is a no too. "Yes" there only says they have it.
  const consent = answer(consentText) ?? (answer(get('guardianWhatsapp')) === false ? false : null);
  if (consentText !== '' && consent === null) {
    problems.push(`WhatsApp consent “${consentText}” isn’t Yes or No.`);
  }

  // --- Their parents ---
  const guardians: ParsedGuardian[] = [];
  let parentsWithoutPhone = 0;
  const slots = [
    {
      slot: 1,
      names: ['guardianNameSurnameFirst', 'guardianNameSurnameLast'],
      phone: 'guardianPhone',
      relationship: 'guardianRelationship',
    },
    {
      slot: 2,
      names: ['guardian2NameSurnameFirst', 'guardian2NameSurnameLast'],
      phone: 'guardian2Phone',
      relationship: 'guardian2Relationship',
    },
  ] as const;
  let phoneProblem = false;
  for (const { slot, names, phone, relationship } of slots) {
    const { text, surnameFirst } = fullName(names[0], names[1]);
    const phoneTexts = [get(phone), slot === 1 ? get('guardianOtherPhone') : ''];
    const nameText = withoutTitles(text);
    const phones: string[] = [];
    for (const phoneText of phoneTexts.filter((part) => part !== '')) {
      const parsed = parsePhones(phoneText);
      if (parsed === null) {
        problems.push(`Phone number “${phoneText}” isn’t right. Write it like 0244123456.`);
        phoneProblem = true;
      } else phones.push(...parsed);
    }
    const [main, second = null, ...extra] = [...new Set(phones)];
    if (extra.length > 0) problems.push('A parent can have two phone numbers at most.');
    if (main === undefined) {
      if (nameText !== '' && !phoneTexts.some((part) => part !== '')) parentsWithoutPhone += 1;
      continue;
    }
    const split = splitName(nameText, surnameFirst);
    if (split === null) {
      problems.push(
        nameText === ''
          ? 'The parent’s name is missing.'
          : `Write the parent’s first name and surname (not just “${text}”).`,
      );
      continue;
    }
    const whatsappText = slot === 1 ? get('guardianWhatsapp') : '';
    const whatsapp = whatsappText === '' ? null : parsePhone(whatsappText);
    // Some sheets have Yes or No under "WhatsApp": yes means the same number.
    if (whatsappText !== '' && whatsapp === null && answer(whatsappText) === null) {
      problems.push(`WhatsApp number “${whatsappText}” isn’t right. Write it like 0244123456.`);
    }
    const relationshipText = get(relationship);
    const named = names.map(headingOf).concat(headingOf(phone)).map(personIn);
    const fromHeading = named.find((person) => person === 'father' || person === 'mother');
    guardians.push({
      slot,
      ...split,
      phone: main,
      otherPhone: second,
      whatsappPhone: whatsapp,
      relationship:
        relationshipText !== ''
          ? (RELATIONSHIPS[squash(relationshipText)] ?? 'other')
          : (fromHeading ?? 'guardian'),
    });
  }
  if (guardians.length === 0 && !phoneProblem && !problems.some((text) => /parent’s/.test(text))) {
    problems.push('There is no parent with a phone number.');
  }

  return {
    rowNumber,
    admissionNumber,
    ...name,
    sex,
    dateOfBirth,
    admittedOn,
    classText,
    class: found,
    // With no boarding column JHS 3 boards. With one, a blank means they don't.
    isBoarder: has('boarding') ? boards === true : found !== null && usuallyBoards(found.name),
    consent,
    guardians,
    parentsWithoutPhone,
    problems,
  };
}
