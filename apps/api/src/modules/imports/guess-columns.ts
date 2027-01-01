import type { ImportField } from '@school-mgmt/shared';
import type { SheetRow } from './read-sheet';
import { wordsOf } from './text';

// A first guess at what each column holds, from its heading. The office checks it on the next
// screen, so an unsure guess is better left out.

type Person = 'father' | 'mother' | 'guardian';
type Kind = 'name' | 'phone' | 'whatsapp' | 'relationship';

const PHONE = /\b(phones?|tel|telephone|mobile|contacts?|cell|momo|call)\b/;
const NAME = /\bnames?\b/;

/** Whose column it is, when a heading mentions a parent. */
export function personIn(heading: string): Person | null {
  const text = wordsOf(heading).join(' ');
  if (/\b(father|fathers|dad|daddy)\b/.test(text)) return 'father';
  if (/\b(mother|mothers|mum|mummy|mom)\b/.test(text)) return 'mother';
  return /\b(parents?|guardians?|next of kin|emergency)\b/.test(text) ? 'guardian' : null;
}

function kindOf(text: string): Kind | null {
  if (/\brelation(ship)?\b/.test(text)) return 'relationship';
  if (/\bwhatsapp\b/.test(text)) return 'whatsapp';
  if (PHONE.test(text) || /\b(no|number|numbers)\b/.test(text)) return 'phone';
  if (/\b(occupation|job|work|address|email|e mail|religion|location|town|id|card)\b/.test(text)) {
    return null;
  }
  return 'name';
}

/** Headings about the student. The order matters: "date of admission" before "admission". */
const STUDENT_RULES: readonly (readonly [RegExp, ImportField])[] = [
  [/\b(consent|agree[ds]?|opt in)\b/, 'consent'],
  [/\b(birth|dob|d o b|birthday|birthdate)\b/, 'dateOfBirth'],
  [/\b(date|year|day)\b.*\b(admi\w*|enrol\w*|joined|entry)\b/, 'admittedOn'],
  [/\b(admission|enrol\w*|entry)\b.*\b(date|year)\b|\badmitted\b/, 'admittedOn'],
  [
    /\b(admission|adm|admin|reg|registration|index|student|pupil)\b.*\b(no|number|num|id)\b/,
    'admissionNumber',
  ],
  [/^(admission|student id|id)$/, 'admissionNumber'],
  [/^(sex|gender|m f)$/, 'sex'],
  [/\b(stream|section|arm)\b/, 'stream'],
  [/^(class|form|grade|level|current class|class name|year group|class 20\d\d.*)$/, 'className'],
  [/\b(boarding|boarder|boards|day boarding|residential)\b/, 'boarding'],
  [/\b(surname|last name|family name)\b.*\bfirst name\b/, 'fullNameSurnameFirst'],
  [/\bsurname first\b/, 'fullNameSurnameFirst'],
  [/\b(surname|last name|lastname|family name)\b/, 'surname'],
  [/\b(first name|firstname|forename|christian name)\b/, 'firstName'],
  [/\bgiven names?\b|\bforenames\b/, 'givenNames'],
  [/\b(other|middle)( names?| initials?)\b|\bothernames?\b/, 'otherNames'],
  [/\brelation(ship)?\b/, 'guardianRelationship'],
  [/\bwhatsapp\b/, 'guardianWhatsapp'],
  [PHONE, 'guardianPhone'],
  [NAME, 'fullNameSurnameFirst'],
  [/^(students?|pupils?|learners?)$/, 'fullNameSurnameFirst'],
];

/** What one heading looks like on its own. */
export function guessField(heading: string): ImportField | null {
  const text = wordsOf(heading).join(' ');
  if (text === '') return null;
  if (personIn(heading) !== null) {
    const kind = kindOf(text);
    return kind === null ? null : GUARDIAN_FIELDS[0][kind];
  }
  return STUDENT_RULES.find(([pattern]) => pattern.test(text))?.[1] ?? null;
}

const GUARDIAN_FIELDS = [
  {
    name: 'guardianNameSurnameLast',
    phone: 'guardianPhone',
    whatsapp: 'guardianWhatsapp',
    relationship: 'guardianRelationship',
  },
  {
    name: 'guardian2NameSurnameLast',
    phone: 'guardian2Phone',
    whatsapp: null,
    relationship: 'guardian2Relationship',
  },
] as const satisfies readonly Record<Kind, ImportField | null>[];

/** Counts whether the shared word (a family's surname) comes first or last in the names. */
function surnameComesFirst(
  rows: readonly SheetRow[],
  column: number,
  others: readonly number[],
  unsure: boolean,
): boolean {
  let first = 0;
  let last = 0;
  for (const { cells } of rows) {
    const words = wordsOf(cells[column] ?? '');
    const family = new Set(others.flatMap((index) => wordsOf(cells[index] ?? '')));
    const start = words[0];
    const end = words.at(-1);
    if (words.length < 2 || start === undefined || end === undefined) continue;
    if (family.has(start)) first += 1;
    if (family.has(end)) last += 1;
  }
  return first === last ? unsure : first > last;
}

export function guessColumns(
  headings: readonly string[],
  rows: readonly SheetRow[],
): (ImportField | null)[] {
  const used = new Set<ImportField>();
  const take = (field: ImportField | null): ImportField | null => {
    if (field === null || used.has(field)) return null;
    used.add(field);
    return field;
  };
  // The first parent mentioned is the first guardian, and another one the second.
  const people: Person[] = [];
  const columns = headings.map((heading) => {
    const person = personIn(heading);
    const text = wordsOf(heading).join(' ');
    if (person === null) {
      const field = guessField(heading);
      // "Phone 1" and "Phone 2".
      return field === 'guardianPhone' && used.has(field)
        ? take('guardianOtherPhone')
        : take(field);
    }
    if (!people.includes(person)) people.push(person);
    const slot = GUARDIAN_FIELDS[people.indexOf(person)];
    const kind = kindOf(text);
    if (slot === undefined || kind === null) return null;
    if (kind === 'phone' && slot.phone === 'guardianPhone' && used.has('guardianPhone')) {
      return take('guardianOtherPhone');
    }
    return take(slot[kind]);
  });

  // "Surname" and "Other names" with no first name: the first name is among the others.
  if (used.has('surname') && !used.has('firstName') && !used.has('givenNames')) {
    const index = columns.indexOf('otherNames');
    if (index !== -1) columns[index] = 'givenNames';
  }

  const at = (field: ImportField) => columns.indexOf(field);
  const parents = [at('guardianNameSurnameLast'), at('guardian2NameSurnameLast')].filter(
    (index) => index !== -1,
  );
  const full = at('fullNameSurnameFirst');
  const student = full === -1 ? at('surname') : full;
  const saysSurnameFirst = /surname/i.test(headings[full] ?? '');
  if (full !== -1 && !saysSurnameFirst && !surnameComesFirst(rows, full, parents, true)) {
    columns[full] = 'fullNameSurnameLast';
  }
  for (const index of parents) {
    if (student !== -1 && surnameComesFirst(rows, index, [student], false)) {
      columns[index] =
        columns[index] === 'guardianNameSurnameLast'
          ? 'guardianNameSurnameFirst'
          : 'guardian2NameSurnameFirst';
    }
  }
  return columns;
}
