import { generateSeedData } from '@school-mgmt/db/seed-data';
import { formatDate } from '@school-mgmt/shared';
import * as XLSX from 'xlsx';

// A made-up school list as untidy as a real one, for rehearsing the import. Nobody in it exists.

const HEADINGS = [
  'S/N',
  'Adm. No.',
  'Name of Student',
  'Gender',
  'D.O.B',
  'Date of Admission',
  'Class',
  'Parent/Guardian',
  'Contact',
  'Relationship',
  'Religion',
];
type Cell = string | number | Date | null;
const AT = Object.fromEntries(HEADINGS.map((heading, index) => [heading, index]));

/** Spelling a class the way different teachers would. */
const CLASS_SPELLINGS: readonly ((name: string) => string)[] = [
  (name) => name,
  (name) => name.toUpperCase(),
  (name) => name.replace('Basic ', 'B'),
  (name) => name.replace(/^Basic (\d)(\w)$/, 'P$1 $2'),
  (name) => name.replace(/(\d)(\w)$/, '$1 $2'),
];

const PHONE_SPELLINGS: readonly ((local: string) => Cell)[] = [
  (local) => local,
  // Typed as a number, so Excel dropped the 0.
  (local) => Number(local),
  (local) => `${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6)}`,
  (local) => `+233${local.slice(1)}`,
  (local) => `${local.slice(0, 3)}-${local.slice(3)}`,
];

const asDate = (iso: string) => new Date(`${iso}T00:00:00Z`);

export interface SampleMistake {
  rowNumber: number;
  what: string;
}

/**
 * About 917 students. With `mistakes`, a dozen rows need fixing in Excel first; without, the same
 * list as the office would upload it the second time.
 */
export function importSample({ mistakes }: { mistakes: boolean }): {
  rows: Cell[][];
  students: number;
  mistakes: SampleMistake[];
} {
  const data = generateSeedData();
  const year = data.academicYears.find((item) => item.name === '2026/2027');
  const classes = new Map(data.classes.map((item) => [item.id, item.name]));
  const students = new Map(data.students.map((item) => [item.id, item]));
  const guardians = new Map(data.guardians.map((item) => [item.id, item]));
  const links = new Map(data.studentGuardians.map((link) => [link.studentId, link]));
  // The main contact where there is one; the seed leaves it out for a couple of children.
  for (const link of data.studentGuardians) if (link.isMainContact) links.set(link.studentId, link);

  const list = data.enrolments
    .filter((item) => item.academicYearId === year?.id && (item.status ?? 'active') === 'active')
    .map((enrolment, index): Cell[] => {
      const student = students.get(enrolment.studentId);
      const link = links.get(enrolment.studentId);
      if (student === undefined) throw new Error('Seed bug: an enrolment without a student');
      // The seed has a child with no parent on purpose; this list gives them one.
      const guardian = guardians.get(link?.guardianId ?? '') ?? {
        firstName: 'Adwoa',
        surname: student.surname,
        primaryPhone: '+233245550000',
        secondaryPhone: null,
      };
      const relationship = link?.relationship ?? 'mother';
      const className = classes.get(enrolment.classId) ?? '';
      const local = `0${guardian.primaryPhone.slice(4)}`;
      const second =
        guardian.secondaryPhone == null ? '' : ` / 0${guardian.secondaryPhone.slice(4)}`;
      const born = student.dateOfBirth ?? null;
      const admitted = student.admittedOn ?? null;
      const given = [student.firstName, student.otherNames]
        .filter((part) => part != null)
        .join(' ');
      const phone = PHONE_SPELLINGS[index % PHONE_SPELLINGS.length]?.(local) ?? local;
      return [
        index + 1,
        // One in three has no number yet.
        index % 3 === 0 ? null : student.admissionNumber,
        index % 4 === 0
          ? `${student.surname}, ${given}`
          : `${student.surname.toUpperCase()} ${given}`,
        student.sex === 'male'
          ? index % 2 === 0
            ? 'M'
            : 'Male'
          : index % 2 === 0
            ? 'F'
            : 'female',
        born === null || index % 17 === 0
          ? null
          : index % 2 === 0
            ? asDate(born)
            : formatDate(born),
        admitted === null || index % 11 === 0 ? 'N/A' : formatDate(admitted),
        CLASS_SPELLINGS[index % CLASS_SPELLINGS.length]?.(className) ?? className,
        `${index % 6 === 0 ? (relationship === 'father' ? 'Mr. ' : 'Mrs ') : ''}${guardian.firstName} ${guardian.surname}`,
        second === '' ? phone : local + second,
        index % 9 === 0 ? null : relationship,
        'Christian',
      ];
    });

  const count = list.length;
  const made: SampleMistake[] = [];
  const FIRST_ROW = 5; // After the titles, a blank row and the headings.
  const set = (index: number, heading: string, value: Cell, what: string) => {
    const row = list[index];
    if (!mistakes || row === undefined) return;
    row[AT[heading] ?? 0] = value;
    made.push({ rowNumber: index + FIRST_ROW, what });
  };
  set(10, 'Contact', null, 'no phone number');
  set(25, 'Contact', '02441234', 'a phone number that is too short');
  set(61, 'D.O.B', '31/02/2016', 'a date that doesn’t exist');
  set(88, 'Gender', null, 'boy or girl missing');
  set(120, 'Parent/Guardian', 'Mrs Mensah', 'a parent with only a surname');
  set(200, 'D.O.B', '14/05/2062', 'born in the future');
  set(305, 'Class', null, 'class missing');
  set(410, 'Name of Student', 'Kwabena', 'only one name');
  set(523, 'Parent/Guardian', null, 'parent’s name missing');
  const repeated = list[700];
  if (mistakes && repeated !== undefined) {
    list.push([...repeated]);
    made.push({ rowNumber: list.length - 1 + FIRST_ROW, what: 'the same child written twice' });
  }
  // Not a mistake: a spelling the office matches to the class once, in the app.
  for (const row of list) {
    if (row[AT.Class ?? 0] === 'P4 A') row[AT.Class ?? 0] = 'Primary Four A';
  }
  return {
    rows: [['BEVERLY HILLS ACADEMY (MADE-UP LIST)'], ['STUDENTS 2026/2027'], [], HEADINGS, ...list],
    students: count,
    mistakes: made,
  };
}

export function sampleFile(rows: readonly Cell[][]): Buffer {
  // `UTC` keeps birthdays on the right day whatever this computer's time zone.
  const sheet = XLSX.utils.aoa_to_sheet([...rows], { dateNF: 'dd/mm/yyyy', UTC: true });
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'All students');
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}
