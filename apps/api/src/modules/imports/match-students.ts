import {
  formatDate,
  type ImportCheck,
  type ImportDecisionAnswer,
  type ImportStudentQuestion,
  type ImportStudentSide,
} from '@school-mgmt/shared';
import { fullNameOf, type OnFileStudent } from './check';
import type { ParsedRow } from './parse-row';
import { nameKey, sameName } from './text';

type Student = OnFileStudent & { name: string; key: string };
type Difference = ImportCheck['existing'][number]['differences'][number];

interface Result {
  /** Row number → the student on file it is. */
  existing: Map<number, { student: Student; differences: Difference[] }>;
  /** Rows the office said are the same child as an earlier row. */
  repeats: Set<number>;
  questions: ImportStudentQuestion[];
  problems: Map<number, string[]>;
}

/** Lists by word, so each name is only compared with names that share a word. */
class NameIndex<T> {
  private readonly byWord = new Map<string, T[]>();
  add(key: string, item: T): void {
    for (const word of key.split(' ')) {
      const list = this.byWord.get(word);
      if (list === undefined) this.byWord.set(word, [item]);
      else list.push(item);
    }
  }
  near(key: string): Set<T> {
    return new Set(key.split(' ').flatMap((word) => this.byWord.get(word) ?? []));
  }
}

const numberKey = (admissionNumber: string) => admissionNumber.toLowerCase();

const sideOfRow = (row: ParsedRow): ImportStudentSide => ({
  rowNumber: row.rowNumber,
  studentId: null,
  name: fullNameOf(row),
  admissionNumber: row.admissionNumber,
  dateOfBirth: row.dateOfBirth,
  className: row.class?.name ?? null,
});
const sideOfStudent = (student: Student): ImportStudentSide => ({
  rowNumber: null,
  studentId: student.id,
  name: student.name,
  admissionNumber: student.admissionNumber,
  dateOfBirth: student.dateOfBirth,
  className: student.className,
});

/** What the sheet says differently. Only shown: an import never changes a student on file. */
function differencesOf(row: ParsedRow, student: Student, phones: Set<string>): Difference[] {
  const pairs: readonly (readonly [Difference['field'], string | null, string | null])[] = [
    ['admissionNumber', row.admissionNumber, student.admissionNumber],
    ['name', fullNameOf(row), student.name],
    ['sex', row.sex, student.sex],
    ['dateOfBirth', row.dateOfBirth, student.dateOfBirth],
    ['admittedOn', row.admittedOn, student.admittedOn],
    ['className', row.class?.name ?? null, student.className],
  ];
  const differences = pairs.flatMap(([field, inFile, onFile]): Difference[] => {
    if (inFile === null || inFile === '') return [];
    const same =
      field === 'name'
        ? nameKey(inFile) === student.key
        : inFile.toLowerCase() === onFile?.toLowerCase();
    return same ? [] : [{ field, inFile, onFile: onFile ?? '' }];
  });
  for (const { phone } of row.guardians) {
    if (!phones.has(phone)) differences.push({ field: 'phone', inFile: phone, onFile: '' });
  }
  if (student.status !== 'active') {
    differences.push({ field: 'status', inFile: 'active', onFile: student.status });
  }
  return differences;
}

/** The student on file this row certainly is. Undefined when it takes a person to say. */
function theOne(
  row: ParsedRow,
  key: string,
  alike: readonly Student[],
  phonesOf: ReadonlyMap<string, Set<string>>,
): Student | undefined {
  const only = (students: readonly Student[]) => (students.length === 1 ? students[0] : undefined);
  const sameBirthday = alike.filter((student) => student.dateOfBirth === row.dateOfBirth);
  if (row.dateOfBirth !== null && sameBirthday.length > 0) return only(sameBirthday);
  // A date of birth is missing. The very same name with the same parent's phone will do, so
  // uploading a list again doesn't ask about everyone it added the first time.
  const samePhone = alike.filter(
    (student) =>
      (row.dateOfBirth === null || student.dateOfBirth === null) &&
      student.key === key &&
      row.guardians.some(({ phone }) => phonesOf.get(student.id)?.has(phone)),
  );
  // Brothers or sisters with one name between them: the one whose date is missing here too.
  return only(samePhone) ?? only(samePhone.filter((student) => sameBirthday.includes(student)));
}

export function matchStudents(
  rows: readonly ParsedRow[],
  onFile: { students: readonly Student[]; phonesOf: ReadonlyMap<string, Set<string>> },
  answerTo: (key: string) => ImportDecisionAnswer | null,
): Result {
  const byNumber = new Map(
    onFile.students.map((student) => [numberKey(student.admissionNumber), student]),
  );
  const byName = new NameIndex<Student>();
  for (const student of onFile.students) byName.add(student.key, student);

  const result: Result = {
    existing: new Map(),
    repeats: new Set(),
    questions: [],
    problems: new Map(),
  };
  const problem = (row: ParsedRow, text: string) => {
    result.problems.set(row.rowNumber, [...(result.problems.get(row.rowNumber) ?? []), text]);
  };
  const ask = (key: string, a: ImportStudentSide, b: ImportStudentSide) => {
    const answer = answerTo(key);
    result.questions.push({ key, a, b, answer });
    return answer;
  };

  const earlierByNumber = new Map<string, ParsedRow>();
  const earlierByName = new NameIndex<{ row: ParsedRow; key: string }>();
  const taken = new Map<string, number>();

  for (const row of rows) {
    const key = nameKey(row.surname, row.firstName, row.otherNames);
    if (key === '') continue;

    // --- On file already? ---
    const isStudent = (student: Student) => {
      const other = taken.get(student.id);
      if (other !== undefined) {
        problem(row, `This is the same student as row ${String(other)}. Leave one of them out.`);
      }
      taken.set(student.id, row.rowNumber);
      const phones = onFile.phonesOf.get(student.id) ?? new Set<string>();
      result.existing.set(row.rowNumber, {
        student,
        differences: differencesOf(row, student, phones),
      });
    };
    const numbered =
      row.admissionNumber === null ? undefined : byNumber.get(numberKey(row.admissionNumber));
    if (numbered !== undefined) {
      if (sameName(key, numbered.key)) {
        isStudent(numbered);
      } else {
        problem(
          row,
          `Admission number ${numbered.admissionNumber} already belongs to ${numbered.name}.`,
        );
      }
      continue;
    }
    const alike = [...byName.near(key)].filter((student) => sameName(key, student.key));
    const known = theOne(row, key, alike, onFile.phonesOf);
    if (known !== undefined) {
      isStudent(known);
      continue;
    }
    const chosen = alike.filter(
      (student) =>
        ask(`${String(row.rowNumber)}:${student.id}`, sideOfRow(row), sideOfStudent(student)) ===
        'same',
    );
    if (chosen.length > 1) {
      problem(row, 'You said this is two different students on file. Please choose one.');
    }
    if (chosen[0] !== undefined) {
      isStudent(chosen[0]);
      continue;
    }

    // --- In the sheet twice? ---
    const twins = [...earlierByName.near(key)].filter((other) => sameName(key, other.key));
    let repeated = false;
    for (const { row: other } of twins) {
      const [mine, theirs] = [row.dateOfBirth, other.dateOfBirth];
      if (mine !== null && theirs !== null && mine !== theirs) continue;
      const number = String(other.rowNumber);
      if (mine !== null && mine === theirs) {
        problem(
          row,
          `Row ${number} has the same name and date of birth (${formatDate(mine)}). Leave one of them out.`,
        );
        repeated = true;
      } else if (
        ask(`${String(row.rowNumber)}:r${number}`, sideOfRow(row), sideOfRow(other)) === 'same'
      ) {
        result.repeats.add(row.rowNumber);
        repeated = true;
      }
    }
    if (row.admissionNumber !== null && !repeated) {
      const other = earlierByNumber.get(numberKey(row.admissionNumber));
      if (other !== undefined) {
        problem(
          row,
          `Row ${String(other.rowNumber)} has the same admission number, ${row.admissionNumber}.`,
        );
      } else earlierByNumber.set(numberKey(row.admissionNumber), row);
    }
    if (!repeated) earlierByName.add(key, { row, key });
  }
  return result;
}
