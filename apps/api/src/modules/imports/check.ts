import type {
  ImportCheck,
  ImportDecisionAnswer,
  ImportDecisionKind,
  ImportField,
  Sex,
  StudentStatus,
} from '@school-mgmt/shared';
import { createHash } from 'node:crypto';
import { classFinder, type ImportClass, writtenClass } from './class-names';
import { matchGuardians, type OnFileGuardian } from './match-guardians';
import { matchStudents } from './match-students';
import { missingColumns, type ParsedGuardian, type ParsedRow, parseRow } from './parse-row';
import { type FamilyChild, proposeFamilies } from './propose-families';
import { nameKey } from './text';

// Works out everything about an import from the sheet, the office's answers and who is on file.
// Nothing here is stored: it is worked out again each time, and once more inside the import
// itself, so the answer always fits the records as they are.

export interface OnFileStudent {
  id: string;
  admissionNumber: string;
  surname: string;
  firstName: string;
  otherNames: string | null;
  sex: Sex;
  dateOfBirth: string | null;
  admittedOn: string | null;
  status: StudentStatus;
  className: string | null;
  familyId: string | null;
}

export interface Decision {
  kind: ImportDecisionKind;
  key: string;
  answer: ImportDecisionAnswer;
}

export interface CheckInput {
  headings: readonly string[];
  columns: readonly (ImportField | null)[];
  rows: readonly { rowNumber: number; cells: readonly string[]; leftOut: boolean }[];
  classId: string | null;
  /** Class name as written (see `writtenClass`) → our class. */
  classMatches: Readonly<Record<string, string>>;
  consentConfirmed: boolean;
  decisions: readonly Decision[];
  classes: readonly ImportClass[];
  students: readonly OnFileStudent[];
  guardians: readonly OnFileGuardian[];
  links: readonly { studentId: string; guardianId: string }[];
  today: string;
}

/** A parent to add, or one on file (`id`), with the children in the sheet they belong to. */
export interface PlannedLink {
  rowNumber: number;
  guardian: { kind: 'onFile'; id: string } | { kind: 'new'; ref: string };
  relationship: ParsedGuardian['relationship'];
  whatsappOptIn: boolean;
}
export interface ImportPlan {
  students: (ParsedRow & { sex: Sex; class: ImportClass })[];
  guardians: (ParsedGuardian & { ref: string })[];
  links: PlannedLink[];
  /** Each joins one family: a new one, or one some of them already have. */
  families: {
    familyId: string | null;
    surname: string;
    rowNumbers: number[];
    studentIds: string[];
  }[];
  existing: { rowNumber: number; studentId: string }[];
}

export const fullNameOf = (person: {
  firstName: string;
  otherNames: string | null;
  surname: string;
}) =>
  [person.firstName, person.otherNames, person.surname]
    .filter((part) => part !== null && part !== '')
    .join(' ');

const PREVIEW_ROWS = 5;

export function checkImport(input: CheckInput): { check: ImportCheck; plan: ImportPlan } {
  const classById = new Map(input.classes.map((item) => [item.id, item]));
  const findClass = classFinder(input.classes);
  const onlyClass = input.classId === null ? null : (classById.get(input.classId) ?? null);
  const missing = missingColumns(input.columns, onlyClass !== null);
  const answers = new Map(
    input.decisions.map(({ kind, key, answer }) => [`${kind} ${key}`, answer]),
  );
  const answerTo = (kind: ImportDecisionKind) => (key: string) =>
    answers.get(`${kind} ${key}`) ?? null;

  const parsed =
    missing.length > 0
      ? []
      : input.rows.map((row) => ({
          leftOut: row.leftOut,
          row: parseRow(row, {
            headings: input.headings,
            columns: input.columns,
            onlyClass,
            findClass: (text) => {
              const chosen = input.classMatches[writtenClass(text)];
              return findClass(text) ?? classById.get(chosen ?? '') ?? null;
            },
            today: input.today,
          }),
        }));
  const rows = parsed.filter((item) => !item.leftOut).map((item) => item.row);

  // --- Classes ---
  const unknown = new Map<string, { name: string; rows: number }>();
  const matched = new Map<string, { name: string; rows: number; classId: string }>();
  for (const row of rows) {
    const key = writtenClass(row.classText);
    if (key === '') continue;
    const classId = input.classMatches[key];
    if (row.class === null) {
      const entry = unknown.get(key) ?? { name: row.classText, rows: 0 };
      unknown.set(key, { ...entry, rows: entry.rows + 1 });
    } else if (classId !== undefined && findClass(row.classText) === null) {
      const entry = matched.get(key) ?? { name: row.classText, rows: 0, classId };
      matched.set(key, { ...entry, rows: entry.rows + 1 });
    }
  }

  // --- Who is new ---
  const onFile = {
    students: input.students.map((student) => ({
      ...student,
      name: fullNameOf(student),
      key: nameKey(student.surname, student.firstName, student.otherNames),
    })),
    phonesOf: phonesByStudent(input),
  };
  const matches = matchStudents(rows, onFile, answerTo('student'));
  const problems = rows
    .map((row) => ({
      rowNumber: row.rowNumber,
      name: fullNameOf(row),
      problems: [
        // Nothing is taken from the row of a student already on file, so it needn't be right.
        ...(matches.existing.has(row.rowNumber) ? [] : row.problems),
        ...(matches.problems.get(row.rowNumber) ?? []),
      ],
    }))
    .filter((row) => row.problems.length > 0);

  const badRows = new Set(problems.map((row) => row.rowNumber));
  const newRows = rows.filter(
    (row) => !matches.existing.has(row.rowNumber) && !matches.repeats.has(row.rowNumber),
  );
  const students = newRows.filter(
    (row): row is ImportPlan['students'][number] =>
      !badRows.has(row.rowNumber) && row.sex !== null && row.class !== null,
  );

  // --- Their parents and families ---
  const people = matchGuardians(newRows, input.guardians, onFile, answerTo('guardian'));
  const addedRows = new Set(students.map((row) => row.rowNumber));
  const links: PlannedLink[] = [];
  for (const row of students) {
    const have = new Set<string>();
    for (const guardian of row.guardians) {
      const person = people.resolve(row.rowNumber, guardian.slot);
      const id = person.kind === 'onFile' ? person.id : person.ref;
      // The same person given twice for one child.
      if (have.has(id)) continue;
      have.add(id);
      links.push({
        rowNumber: row.rowNumber,
        guardian: person,
        relationship: guardian.relationship,
        whatsappOptIn: row.consent ?? input.consentConfirmed,
      });
    }
  }
  const wanted = new Set(
    links.flatMap((link) => (link.guardian.kind === 'new' ? [link.guardian.ref] : [])),
  );
  const guardians = people.added.filter((guardian) => wanted.has(guardian.ref));

  const families = proposeFamilies(familyChildren(input, students, links), answerTo('family'));

  const unsaid = new Set(
    students.filter((row) => row.consent === null).map((row) => row.rowNumber),
  );
  /** Parents, each counted once however many of their children are in the sheet. */
  const peopleIn = (wantedLinks: (link: PlannedLink) => boolean) =>
    new Set(
      links
        .filter(wantedLinks)
        .map(({ guardian }) => (guardian.kind === 'onFile' ? guardian.id : guardian.ref)),
    ).size;
  const perClass = input.classes
    .map(({ id, name }) => ({
      name,
      students: students.filter((row) => row.class.id === id).length,
    }))
    .filter((item) => item.students > 0);

  const body = {
    missingColumns: missing,
    unknownClasses: [...unknown.values()],
    matchedClasses: [...matched.values()],
    preview: rows.slice(0, PREVIEW_ROWS).map((row) => ({
      rowNumber: row.rowNumber,
      firstName: row.firstName,
      otherNames: row.otherNames,
      surname: row.surname,
      className: row.class?.name ?? null,
      guardian: row.guardians[0] === undefined ? null : fullNameOf(row.guardians[0]),
      phone: row.guardians[0]?.phone ?? null,
    })),
    problems,
    leftOut: parsed
      .filter(({ leftOut, row }) => leftOut || matches.repeats.has(row.rowNumber))
      .map(({ leftOut, row }) => ({
        rowNumber: row.rowNumber,
        name: fullNameOf(row),
        repeat: !leftOut,
      })),
    existing: [...matches.existing].map(([rowNumber, { student, differences }]) => ({
      rowNumber,
      name: student.name,
      studentId: student.id,
      differences,
    })),
    students: matches.questions,
    guardians: people.questions
      .filter((question) => addedRows.has(question.rowNumber))
      .map(({ key, a, b, namesMatch, answer }) => ({ key, a, b, namesMatch, answer })),
    families: families.questions,
    toAdd: {
      students: students.length,
      guardians: guardians.length,
      boarders: students.filter((row) => row.isBoarder).length,
      noDateOfBirth: students.filter((row) => row.dateOfBirth === null).length,
      noAdmissionDate: students.filter((row) => row.admittedOn === null).length,
      parentsWithoutPhone: students.reduce((sum, row) => sum + row.parentsWithoutPhone, 0),
      whatsappYes: peopleIn((link) => !unsaid.has(link.rowNumber) && link.whatsappOptIn),
      whatsappNo: peopleIn((link) => !unsaid.has(link.rowNumber) && !link.whatsappOptIn),
      whatsappUnsaid: peopleIn((link) => unsaid.has(link.rowNumber)),
      classes: perClass,
    },
  };
  const plan: ImportPlan = {
    students,
    guardians,
    links,
    families: families.accepted,
    existing: [...matches.existing].map(([rowNumber, { student }]) => ({
      rowNumber,
      studentId: student.id,
    })),
  };
  return {
    check: {
      // Of everything that would be saved, not only what is on screen.
      fingerprint: createHash('sha256')
        .update(JSON.stringify([body, plan]))
        .digest('hex'),
      ready:
        missing.length === 0 &&
        unknown.size === 0 &&
        problems.length === 0 &&
        matches.questions.every((question) => question.answer !== null),
      ...body,
    },
    plan,
  };
}

function phonesByStudent(input: CheckInput): Map<string, Set<string>> {
  const phonesOf = new Map(
    input.guardians.map((guardian) => [
      guardian.id,
      [guardian.primaryPhone, guardian.whatsappPhone, guardian.secondaryPhone],
    ]),
  );
  const byStudent = new Map<string, Set<string>>();
  for (const { studentId, guardianId } of input.links) {
    const phones = byStudent.get(studentId) ?? new Set();
    for (const phone of phonesOf.get(guardianId) ?? []) if (phone !== null) phones.add(phone);
    byStudent.set(studentId, phones);
  }
  return byStudent;
}

/** The children being added, and those already here who share a parent on file with them. */
function familyChildren(
  input: CheckInput,
  students: ImportPlan['students'],
  links: readonly PlannedLink[],
): FamilyChild[] {
  const parentsOf = new Map<number, string[]>();
  for (const { rowNumber, guardian } of links) {
    const id = guardian.kind === 'onFile' ? guardian.id : guardian.ref;
    parentsOf.set(rowNumber, [...(parentsOf.get(rowNumber) ?? []), id]);
  }
  const shared = new Set([...parentsOf.values()].flat());
  const here = new Map<string, string[]>();
  for (const { studentId, guardianId } of input.links) {
    if (shared.has(guardianId)) here.set(studentId, [...(here.get(studentId) ?? []), guardianId]);
  }
  return [
    ...input.students
      .filter((student) => here.has(student.id))
      .map((student) => ({
        rowNumber: null,
        studentId: student.id,
        familyId: student.familyId,
        name: fullNameOf(student),
        surname: student.surname,
        className: student.className,
        parents: here.get(student.id) ?? [],
      })),
    ...students.map((row) => ({
      rowNumber: row.rowNumber,
      studentId: null,
      familyId: null,
      name: fullNameOf(row),
      surname: row.surname,
      className: row.class.name,
      parents: parentsOf.get(row.rowNumber) ?? [],
    })),
  ];
}
