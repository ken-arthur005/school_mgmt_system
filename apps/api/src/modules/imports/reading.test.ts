import type { ImportField } from '@school-mgmt/shared';
import { describe, expect, test } from 'vitest';
import * as XLSX from 'xlsx';
import { classFinder, type ImportClass } from './class-names';
import { guessColumns } from './guess-columns';
import { missingColumns, parseDate, parsePhones, parseRow, splitName } from './parse-row';
import { readSheet } from './read-sheet';
import { nameKey, sameName, tidyName } from './text';

// Reading a spreadsheet: no database here.

const TODAY = '2026-10-15';

function book(
  sheets: Record<string, unknown[][]>,
  bookType: 'xlsx' | 'biff8' = 'xlsx',
  options: XLSX.AOA2SheetOpts = {},
): Buffer {
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows, options), name);
  }
  return XLSX.write(wb, { type: 'buffer', bookType }) as Buffer;
}
function rowsIn(file: Buffer, sheet?: number) {
  const result = readSheet(file, sheet);
  if (result.kind !== 'sheet') throw new Error('Asked which sheet');
  return result;
}

describe('reading a file', () => {
  const LIST = [
    ['Name', 'Sex', 'Date of birth', 'Phone'],
    ['Ama Mensah', 'F', new Date(Date.UTC(2015, 2, 5)), 244123456],
  ];

  test.each(['xlsx', 'biff8'] as const)('%s: real dates and numbers survive', (type) => {
    const sheet = rowsIn(book({ A: LIST }, type, { UTC: true }));
    expect(sheet.rows).toEqual([
      { rowNumber: 2, cells: ['Ama Mensah', 'F', '2015-03-05', '244123456'] },
    ]);
  });

  test('CSV text stays as typed: no lost zeros, no American dates', () => {
    const csv = 'Name,Sex,Date of birth,Phone\nAma Mensah,F,05/03/2015,0244123456\n';
    expect(rowsIn(Buffer.from(csv)).rows[0]?.cells).toEqual([
      'Ama Mensah',
      'F',
      '05/03/2015',
      '0244123456',
    ]);
  });

  test('accents in an older Windows CSV', () => {
    const csv = Buffer.from('Name,Sex\nAndré Mensah,M\n', 'latin1');
    expect(rowsIn(csv).rows[0]?.cells[0]).toBe('André Mensah');
  });

  test('titles, blank rows and repeated headings are skipped; row numbers match Excel', () => {
    const headings = ['Name', 'Sex', 'Class'];
    const sheet = rowsIn(
      book({
        A: [
          ['MY SCHOOL'],
          [],
          headings,
          ['Ama Mensah', 'F', 'KG 1'],
          [],
          headings,
          ['Kofi Osei', 'M', 'KG 1'],
        ],
      }),
    );
    expect(sheet.headings).toEqual(headings);
    expect(sheet.rows.map((row) => row.rowNumber)).toEqual([4, 7]);
  });

  test('a column without a heading gets its letter', () => {
    const sheet = rowsIn(
      book({
        A: [
          ['Name', '', 'Sex'],
          ['Ama Mensah', 'x', 'F'],
        ],
      }),
    );
    expect(sheet.headings).toEqual(['Name', 'Column B', 'Sex']);
  });

  test('several sheets: asks which, then reads that one', () => {
    const file = book({ Cover: [['Hello']], 'KG 1': LIST, 'KG 2': LIST });
    expect(readSheet(file)).toEqual({ kind: 'choose_sheet', sheets: ['Cover', 'KG 1', 'KG 2'] });
    expect(rowsIn(file, 2).rows).toHaveLength(1);
    // Only one sheet with anything in it: no need to ask.
    expect(rowsIn(book({ A: LIST, Empty: [] })).rows).toHaveLength(1);
  });

  test.each([
    ['a photo', Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x10])],
    ['nothing', Buffer.alloc(0)],
    ['a damaged workbook', Buffer.from([0x50, 0x4b, 0x03, 0x04, 1, 2, 3])],
    ['a web page', Buffer.from('<html><table><tr><td>Name</td></tr></table></html>')],
    ['headings only', book({ A: [['Name', 'Sex']] })],
    ['a sheet that isn’t there', book({ A: LIST })],
  ])('refuses %s in plain words', (name, file) => {
    const index = name.startsWith('a sheet') ? 5 : undefined;
    expect(() => readSheet(file, index)).toThrow(/file|sheet/);
  });

  test('refuses too many rows', () => {
    const rows = Array.from({ length: 5001 }, (_, index) => [`Ama ${String(index)}`, 'F']);
    expect(() => readSheet(book({ A: [['Name', 'Sex'], ...rows] }))).toThrow(/5,000/);
  });
});

describe('guessing columns', () => {
  const guess = (headings: string[], rows: string[][] = []) =>
    guessColumns(
      headings,
      rows.map((cells, index) => ({ rowNumber: index + 2, cells })),
    );

  test.each<[string[], (ImportField | null)[]]>([
    [
      ['S/N', 'Adm. No.', 'Name of Student', 'Gender', 'D.O.B', 'Date of Admission', 'Class'],
      [
        null,
        'admissionNumber',
        'fullNameSurnameFirst',
        'sex',
        'dateOfBirth',
        'admittedOn',
        'className',
      ],
    ],
    [
      ['Parent/Guardian', 'Contact', 'Phone 2', 'Relationship', 'Religion', 'WhatsApp number'],
      [
        'guardianNameSurnameLast',
        'guardianPhone',
        'guardianOtherPhone',
        'guardianRelationship',
        null,
        'guardianWhatsapp',
      ],
    ],
    [
      ["Mother's Name", "Mother's Phone", 'Father', 'Father contact', "Father's occupation"],
      [
        'guardianNameSurnameLast',
        'guardianPhone',
        'guardian2NameSurnameLast',
        'guardian2Phone',
        null,
      ],
    ],
    // No first name column: it is the first of the "other names".
    [
      ['SURNAME', 'OTHER NAMES', 'SEX'],
      ['surname', 'givenNames', 'sex'],
    ],
    [
      ['Surname', 'First Name', 'Middle name', 'Stream', 'Boarding/Day'],
      ['surname', 'firstName', 'otherNames', 'stream', 'boarding'],
    ],
    [
      ['Name', 'Name'],
      ['fullNameSurnameFirst', null],
    ],
  ])('%j', (headings, expected) => {
    expect(guess(headings)).toEqual(expected);
  });

  test('which way round names are written comes from the shared surname', () => {
    const headings = ['Name', 'Parent'];
    expect(guess(headings, [['Ama Mensah', 'Akosua Mensah']])[0]).toBe('fullNameSurnameLast');
    expect(guess(headings, [['MENSAH AMA', 'Akosua Mensah']])).toEqual([
      'fullNameSurnameFirst',
      'guardianNameSurnameLast',
    ]);
    expect(guess(headings, [['MENSAH AMA', 'MENSAH AKOSUA']])[1]).toBe('guardianNameSurnameFirst');
  });

  test('what is still missing', () => {
    expect(missingColumns(['surname', 'sex'], false)).toEqual([
      'studentName',
      'class',
      'guardianName',
      'guardianPhone',
    ]);
    expect(
      missingColumns(
        ['fullNameSurnameLast', 'sex', 'guardianNameSurnameLast', 'guardianPhone'],
        true,
      ),
    ).toEqual([]);
  });
});

const makeClass = (
  levelName: string,
  levelCode: string,
  stage: ImportClass['stage'],
  stream: string | null = null,
): ImportClass => ({
  id: levelCode + (stream ?? ''),
  name: levelName + (stream ?? ''),
  levelName,
  levelCode,
  stage,
  stream,
});
const CLASSES = [
  makeClass('Creche', 'CR', 'creche'),
  makeClass('Nursery 1', 'N1', 'nursery', 'A'),
  makeClass('KG 2', 'KG2', 'kindergarten', 'B'),
  makeClass('Basic 4', 'B4', 'primary', 'A'),
  makeClass('Basic 4', 'B4', 'primary', 'B'),
  makeClass('JHS 2', 'JHS2', 'jhs'),
  makeClass('JHS 3', 'JHS3', 'jhs'),
];

describe('class names', () => {
  test.each([
    ['Basic 4A', 'B4A'],
    ['basic 4 a', 'B4A'],
    ['B4B', 'B4B'],
    ['P4A', 'B4A'],
    ['Primary 4-B', 'B4B'],
    ['Class 4 A', 'B4A'],
    ['Crèche', 'CR'],
    ['KG2B', 'KG2B'],
    ['Nur. 1A', 'N1A'],
    ['JHS2', 'JHS2'],
    ['J.H.S. 2', 'JHS2'],
    ['JHS II', 'JHS2'],
    ['Basic 8', 'JHS2'],
    ['Form 3', 'JHS3'],
    // Two classes it could be, or none.
    ['Basic 4', undefined],
    ['Basic 12', undefined],
    ['', undefined],
  ])('%j → %s', (text, id) => {
    expect(classFinder(CLASSES)(text)?.id).toBe(id);
  });
});

describe('dates, day first', () => {
  test.each([
    ['05/03/2015', '2015-03-05'],
    ['5-3-2015', '2015-03-05'],
    ['5.3.15', '2015-03-05'],
    ['2015-03-05', '2015-03-05'],
    ['5th March, 2015', '2015-03-05'],
    ['05 MAR 2015', '2015-03-05'],
    ['42068', '2015-03-05'],
    ['31/02/2016', null],
    ['03/25/2015', null],
    ['5/3/62', null],
    ['2015', null],
    ['March 2015', null],
    ['soon', null],
  ])('%s → %s', (text, expected) => {
    expect(parseDate(text, TODAY)).toBe(expected);
  });
});

describe('phone numbers', () => {
  const [A, B] = ['+233244123456', '+233201234567'];
  test.each([
    ['0244123456', [A]],
    ['244123456', [A]],
    ['024 412 3456', [A]],
    ['+233 24 412 3456', [A]],
    ['233244123456', [A]],
    ['0244123456 / 0201234567', [A, B]],
    ['0244123456,201234567', [A, B]],
    ['0244123456 or 0201234567', [A, B]],
    ['0244123456 0201234567', [A, B]],
    ['0244123456 / 0244123456', [A]],
    ['02441234', null],
    ['0244123456 / 123', null],
  ])('%s', (text, expected) => {
    expect(parsePhones(text)).toEqual(expected);
  });
});

describe('names', () => {
  test.each([
    ['MENSAH AMA SERWAA', true, ['Mensah', 'Ama', 'Serwaa']],
    ['Ama Serwaa Mensah', false, ['Mensah', 'Ama', 'Serwaa']],
    ['Asante-Mensah, Kofi', false, ['Asante-Mensah', 'Kofi', null]],
    ['OWUSU ANSAH, KOFI', true, ['Owusu Ansah', 'Kofi', null]],
    ['McCarthy Ama', true, ['McCarthy', 'Ama', null]],
  ])('%s', (text, surnameFirst, [surname, firstName, otherNames]) => {
    expect(splitName(text, surnameFirst)).toEqual({ surname, firstName, otherNames });
  });
  test('one word isn’t enough', () => {
    expect(splitName('Mensah', true)).toBeNull();
  });
  test.each([
    ['Ama Mensah', 'MENSAH AMA', true],
    ['Ama Mensah', 'Ama Serwaa Mensah', true],
    ['Ama Mensah', 'Ama Osei', false],
    ['Mensah', 'Ama Mensah', false],
  ])('%s and %s', (a, b, expected) => {
    expect(sameName(nameKey(a), nameKey(b))).toBe(expected);
  });
  test('tidying capitals', () => {
    expect(['ASANTE-MENSAH', "n'dri  kofi", 'De Graft'].map(tidyName)).toEqual([
      'Asante-Mensah',
      "N'Dri Kofi",
      'De Graft',
    ]);
  });
});

describe('one row', () => {
  const GOOD: Partial<Record<ImportField, string>> = {
    fullNameSurnameFirst: 'MENSAH AMA',
    sex: 'F',
    dateOfBirth: '05/03/2015',
    admittedOn: '',
    className: 'Basic 4A',
    guardianNameSurnameLast: 'Mrs. Akosua Mensah',
    guardianPhone: '244123456',
  };
  const parse = (
    values: Partial<Record<ImportField, string>>,
    headings: Record<string, string> = {},
  ) => {
    const columns = Object.keys(values) as ImportField[];
    return parseRow(
      { rowNumber: 2, cells: Object.values(values) },
      {
        columns,
        headings: columns.map((field) => headings[field] ?? field),
        onlyClass: null,
        findClass: classFinder(CLASSES),
        today: TODAY,
      },
    );
  };

  test('a good row', () => {
    expect(parse(GOOD)).toMatchObject({
      surname: 'Mensah',
      firstName: 'Ama',
      sex: 'female',
      dateOfBirth: '2015-03-05',
      admittedOn: null,
      class: { id: 'B4A' },
      isBoarder: false,
      consent: null,
      guardians: [
        {
          surname: 'Mensah',
          firstName: 'Akosua',
          phone: '+233244123456',
          relationship: 'guardian',
        },
      ],
      problems: [],
    });
  });

  test.each<[string, Partial<Record<ImportField, string>>, RegExp]>([
    ['no name', { fullNameSurnameFirst: '' }, /student’s name is missing/],
    ['one name', { fullNameSurnameFirst: 'Ama' }, /first name and surname/],
    ['no sex', { sex: '-' }, /Boy or girl/],
    ['odd sex', { sex: 'Q' }, /isn’t M or F/],
    ['impossible date', { dateOfBirth: '31/02/2015' }, /isn’t a date/],
    ['future date', { dateOfBirth: '01/01/2030' }, /in the future/],
    ['too old', { dateOfBirth: '05/03/1980' }, /about 46/],
    ['admitted before birth', { admittedOn: '01/01/2015' }, /before the date of birth/],
    ['no class', { className: '' }, /class is missing/],
    ['bad phone', { guardianPhone: '12345' }, /Phone number “12345”/],
    ['no phone', { guardianPhone: 'N/A' }, /no parent with a phone/],
    ['no parent name', { guardianNameSurnameLast: '' }, /parent’s name is missing/],
    ['parent with one name', { guardianNameSurnameLast: 'Mrs Mensah' }, /not just “Mrs Mensah”/],
    ['odd consent', { consent: 'maybe' }, /isn’t Yes or No/],
  ])('%s → exactly one problem', (_, values, problem) => {
    const { problems } = parse({ ...GOOD, ...values });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(problem);
  });

  test('boarding: JHS 3 without a column; only what it says with one', () => {
    expect(parse({ ...GOOD, className: 'JHS 3' }).isBoarder).toBe(true);
    expect(parse({ ...GOOD, className: 'JHS 3', boarding: '' }).isBoarder).toBe(false);
    expect(parse({ ...GOOD, boarding: 'Boarder' }).isBoarder).toBe(true);
    expect(parse({ ...GOOD, boarding: 'Day' }).isBoarder).toBe(false);
  });

  test('two parents: relationships from the headings; one without a phone is counted', () => {
    const headings = {
      guardianNameSurnameLast: 'Mother',
      guardian2NameSurnameLast: 'Father’s name',
    };
    const both = { ...GOOD, guardian2NameSurnameLast: 'Yaw Mensah', guardian2Phone: '0201234567' };
    expect(parse(both, headings).guardians.map((item) => item.relationship)).toEqual([
      'mother',
      'father',
    ]);
    const one = parse({ ...both, guardian2Phone: '' }, headings);
    expect([one.guardians.length, one.parentsWithoutPhone, one.problems]).toEqual([1, 1, []]);
    // The mother has no number, but the father does: he becomes the contact.
    const father = parse({ ...both, guardianPhone: '' }, headings);
    expect([father.guardians[0]?.relationship, father.problems]).toEqual(['father', []]);
  });

  test('consent: yes, no, and “No” under WhatsApp', () => {
    expect(parse({ ...GOOD, consent: 'Yes' }).consent).toBe(true);
    expect(parse({ ...GOOD, consent: 'no' }).consent).toBe(false);
    expect(parse({ ...GOOD, guardianWhatsapp: 'No' })).toMatchObject({
      consent: false,
      problems: [],
    });
    expect(parse({ ...GOOD, guardianWhatsapp: 'Yes' })).toMatchObject({
      consent: null,
      problems: [],
    });
  });
});
