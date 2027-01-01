import {
  type ClassListResponse,
  type ClassListResult,
  type FamilyChild,
  type FamilyDetail,
  type FamilyListResponse,
  type GuardianDetail,
  type GuardianListResponse,
  type HomeSummary,
  type Me,
  nameMatchesWords,
  reachIncludes,
  searchTerms,
  type StudentDetail,
  type StudentListResponse,
  type StudentSummary,
  type SyncAccess,
  type SyncRows,
} from '@school-mgmt/shared';
import { idFingerprint } from './apply';
import { type LocalDb, readMeta } from './db';

/*
 * The screens' data, built from the copy on this device in the same shapes the API returns, so
 * screens don't care where it came from. The rules mirror the API's queries (apps/api/src/
 * modules/*\/repo.ts): what this device holds is already limited to what the person may see.
 */

type Student = SyncRows['students'];
type Enrolment = SyncRows['enrolments'];
type Guardian = SyncRows['guardians'];

/** Where a person's photo is wanted: collected while building, then fetched online. */
export interface PhotoRef {
  kind: 'student' | 'guardian';
  id: string;
}

/** Hands out photo links already fetched, and notes which photos the screen would show. */
export class PhotoBook {
  readonly wanted: PhotoRef[] = [];
  constructor(private readonly links: ReadonlyMap<string, string> = new Map()) {}

  url(kind: PhotoRef['kind'], id: string, path: string | null): string | null {
    if (path === null) return null;
    this.wanted.push({ kind, id });
    return this.links.get(id) ?? null;
  }
}

const NO_ACCESS: SyncAccess = {
  academicYearId: null,
  students: null,
  guardians: null,
  medicalNotes: null,
};

async function accessOf(db: LocalDb): Promise<SyncAccess> {
  return (await readMeta(db, 'access')) ?? NO_ACCESS;
}

const byName = (a: { surname: string; first_name: string; id: string }, b: typeof a) =>
  a.surname.localeCompare(b.surname) ||
  a.first_name.localeCompare(b.first_name) ||
  a.id.localeCompare(b.id);

const byFirstName = (a: { surname: string; first_name: string }, b: typeof a) =>
  a.first_name.localeCompare(b.first_name) || a.surname.localeCompare(b.surname);

const current = (student: Student) => student.status === 'active' && student.archived_at === null;

/** Each student's enrolment this year (at most one), and its class name. */
async function thisYear(db: LocalDb, studentIds: readonly string[], yearId: string | null) {
  const result = new Map<string, { enrolment: Enrolment; className: string | null }>();
  if (yearId === null || studentIds.length === 0) return result;
  const enrolments = (
    await db.enrolments
      .where('student_id')
      .anyOf([...studentIds])
      .toArray()
  ).filter((row) => row.academic_year_id === yearId && row.archived_at === null);
  const classes = await db.classes.bulkGet([...new Set(enrolments.map((row) => row.class_id))]);
  const names = new Map(classes.flatMap((row) => (row === undefined ? [] : [[row.id, row.name]])));
  for (const enrolment of enrolments) {
    result.set(enrolment.student_id, {
      enrolment,
      className: names.get(enrolment.class_id) ?? null,
    });
  }
  return result;
}

async function summaries(
  db: LocalDb,
  students: Student[],
  yearId: string | null,
  photos: PhotoBook,
): Promise<StudentSummary[]> {
  const year = await thisYear(
    db,
    students.map((student) => student.id),
    yearId,
  );
  return students.map((student) => ({
    id: student.id,
    admissionNumber: student.admission_number,
    surname: student.surname,
    firstName: student.first_name,
    otherNames: student.other_names,
    sex: student.sex,
    status: student.status,
    className: year.get(student.id)?.className ?? null,
    isBoarder: year.get(student.id)?.enrolment.is_boarder ?? false,
    photoUrl: photos.url('student', student.id, student.photo_path),
  }));
}

const listOf = <T>(items: T[], total: number, pageSize: number) => ({
  items,
  total,
  page: 1,
  pageSize,
});

export const SEARCH_PAGE_SIZE = 25;

const phoneMatches = (guardian: Guardian, phone: string) =>
  guardian.primary_phone === phone ||
  guardian.whatsapp_phone === phone ||
  guardian.secondary_phone === phone;

/**
 * Students matching a name, an admission number or a guardian's phone. Those who have left come
 * after the others, and only when asked for.
 */
export async function searchStudents(
  db: LocalDb,
  q: string,
  photos: PhotoBook,
  options: { includeLeft: boolean } = { includeLeft: false },
): Promise<StudentListResponse> {
  const terms = searchTerms(q);
  let found: Student[];
  if (terms.phone !== null) {
    const phone = terms.phone;
    const guardianIds = (
      await db.guardians.filter((row) => phoneMatches(row, phone)).toArray()
    ).map((row) => row.id);
    const links = await db.student_guardians.where('guardian_id').anyOf(guardianIds).toArray();
    found = (await db.students.bulkGet([...new Set(links.map((link) => link.student_id))])).filter(
      (row) => row !== undefined,
    );
  } else {
    found = await db.students
      .filter(
        (row) =>
          nameMatchesWords(terms.words, row.first_name, row.other_names, row.surname) ||
          row.admission_number.toLowerCase() === terms.exact,
      )
      .toArray();
  }
  const matches = found
    .filter((row) => (options.includeLeft ? row.archived_at === null : current(row)))
    .sort((a, b) => Number(current(b)) - Number(current(a)) || byName(a, b));
  const access = await accessOf(db);
  return listOf(
    await summaries(db, matches.slice(0, SEARCH_PAGE_SIZE), access.academicYearId, photos),
    matches.length,
    SEARCH_PAGE_SIZE,
  );
}

/** A class list: current students with a place in the class. */
export async function classStudents(
  db: LocalDb,
  classId: string,
  photos: PhotoBook,
): Promise<StudentListResponse> {
  const enrolments = (await db.enrolments.where('class_id').equals(classId).toArray()).filter(
    (row) => row.status === 'active' && row.archived_at === null,
  );
  const students = (
    await db.students.bulkGet([...new Set(enrolments.map((row) => row.student_id))])
  )
    .filter((row) => row !== undefined)
    .filter(current)
    .sort(byName);
  const access = await accessOf(db);
  return listOf(await summaries(db, students, access.academicYearId, photos), students.length, 100);
}

/** A student's profile, or null if this device doesn't hold them. */
export async function studentDetail(
  db: LocalDb,
  id: string,
  photos: PhotoBook,
): Promise<StudentDetail | null> {
  const student = await db.students.get(id);
  if (student === undefined) return null;
  const access = await accessOf(db);
  const yearId = access.academicYearId;
  const enrolments = await db.enrolments.where('student_id').equals(id).toArray();
  const year = await thisYear(db, [id], yearId);
  const now = year.get(id);
  const yearRow = yearId === null ? undefined : await db.academic_years.get(yearId);
  const family = student.family_id === null ? undefined : await db.families.get(student.family_id);

  const brothersAndSisters =
    student.family_id === null
      ? []
      : (await db.students.where('family_id').equals(student.family_id).toArray())
          .filter((row) => row.id !== id && row.archived_at === null)
          .sort((a, b) => byFirstName(a, b) || a.id.localeCompare(b.id));
  const siblingYear = await thisYear(
    db,
    brothersAndSisters.map((row) => row.id),
    yearId,
  );

  const detail: StudentDetail = {
    id: student.id,
    admissionNumber: student.admission_number,
    surname: student.surname,
    firstName: student.first_name,
    otherNames: student.other_names,
    sex: student.sex,
    dateOfBirth: student.date_of_birth,
    admittedOn: student.admitted_on,
    status: student.status,
    religion: student.religion,
    ghanaCardNumber: student.ghana_card_number,
    nhisNumber: student.nhis_number,
    archivedAt: student.archived_at,
    photoUrl: photos.url('student', student.id, student.photo_path),
    family: family === undefined ? null : { id: family.id, name: family.name },
    siblings: brothersAndSisters.map((row) => ({
      studentId: row.id,
      admissionNumber: row.admission_number,
      surname: row.surname,
      firstName: row.first_name,
      status: row.status,
      className: siblingYear.get(row.id)?.className ?? null,
      photoUrl: photos.url('student', row.id, row.photo_path),
    })),
    currentEnrolment:
      now === undefined || now.className === null || yearRow === undefined
        ? null
        : {
            classId: now.enrolment.class_id,
            className: now.className,
            academicYearName: yearRow.name,
            status: now.enrolment.status,
            isBoarder: now.enrolment.is_boarder,
          },
  };

  if (reachIncludes(access.guardians, yearId, enrolments)) {
    const links = await db.student_guardians.where('student_id').equals(id).toArray();
    const guardians = await db.guardians.bulkGet(links.map((link) => link.guardian_id));
    detail.guardians = links
      .flatMap((link, index) => {
        const guardian = guardians[index];
        return guardian === undefined || guardian.archived_at !== null ? [] : [{ link, guardian }];
      })
      .sort(
        (a, b) =>
          Number(b.link.is_main_contact) - Number(a.link.is_main_contact) ||
          a.guardian.surname.localeCompare(b.guardian.surname) ||
          a.guardian.first_name.localeCompare(b.guardian.first_name),
      )
      .map(({ link, guardian }) => ({
        linkId: link.id,
        photoUrl: photos.url('guardian', guardian.id, guardian.photo_path),
        guardianId: guardian.id,
        surname: guardian.surname,
        firstName: guardian.first_name,
        otherNames: guardian.other_names,
        relationship: link.relationship,
        isMainContact: link.is_main_contact,
        primaryPhone: guardian.primary_phone,
        whatsappPhone: guardian.whatsapp_phone,
        whatsappOptIn: link.whatsapp_opt_in,
      }));
  }

  if (reachIncludes(access.medicalNotes, yearId, enrolments)) {
    detail.medicalNotes = (await db.student_medical_notes.where('student_id').equals(id).toArray())
      .filter((note) => note.archived_at === null)
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map((note) => ({ id: note.id, note: note.note, createdAt: note.created_at }));
  }
  return detail;
}

/** Guardians matching a name or phone number. */
export async function searchGuardians(
  db: LocalDb,
  q: string,
  photos: PhotoBook,
): Promise<GuardianListResponse> {
  const terms = searchTerms(q);
  const phone = terms.phone;
  const matches = (
    await db.guardians
      .filter(
        (row) =>
          row.archived_at === null &&
          (phone === null
            ? nameMatchesWords(terms.words, row.first_name, row.other_names, row.surname)
            : phoneMatches(row, phone)),
      )
      .toArray()
  ).sort(byName);
  return listOf(
    matches.slice(0, SEARCH_PAGE_SIZE).map((row) => ({
      id: row.id,
      surname: row.surname,
      firstName: row.first_name,
      otherNames: row.other_names,
      primaryPhone: row.primary_phone,
      whatsappPhone: row.whatsapp_phone,
      photoUrl: photos.url('guardian', row.id, row.photo_path),
    })),
    matches.length,
    SEARCH_PAGE_SIZE,
  );
}

/** A guardian's page, or null if this device doesn't hold them. */
export async function guardianDetail(
  db: LocalDb,
  id: string,
  photos: PhotoBook,
): Promise<GuardianDetail | null> {
  const guardian = await db.guardians.get(id);
  if (guardian === undefined || guardian.archived_at !== null) return null;
  const access = await accessOf(db);
  const links = await db.student_guardians.where('guardian_id').equals(id).toArray();
  const students = await db.students.bulkGet(links.map((link) => link.student_id));
  const children = links
    .flatMap((link, index) => {
      const student = students[index];
      return student === undefined || student.archived_at !== null ? [] : [{ link, student }];
    })
    .sort((a, b) => byFirstName(a.student, b.student));
  const year = await thisYear(
    db,
    children.map(({ student }) => student.id),
    access.academicYearId,
  );
  return {
    id: guardian.id,
    photoUrl: photos.url('guardian', guardian.id, guardian.photo_path),
    surname: guardian.surname,
    firstName: guardian.first_name,
    otherNames: guardian.other_names,
    primaryPhone: guardian.primary_phone,
    secondaryPhone: guardian.secondary_phone,
    whatsappPhone: guardian.whatsapp_phone,
    email: guardian.email,
    occupation: guardian.occupation,
    address: guardian.address,
    digitalAddress: guardian.digital_address,
    children: children.map(({ link, student }) => ({
      linkId: link.id,
      studentId: student.id,
      className: year.get(student.id)?.className ?? null,
      photoUrl: photos.url('student', student.id, student.photo_path),
      admissionNumber: student.admission_number,
      surname: student.surname,
      firstName: student.first_name,
      status: student.status,
      relationship: link.relationship,
      isMainContact: link.is_main_contact,
      whatsappOptIn: link.whatsapp_opt_in,
    })),
  };
}

/** Eldest first; a missing date of birth goes last, as it does in the API. */
function byBirth(a: Student, b: Student): number {
  if (a.date_of_birth === null || b.date_of_birth === null) {
    return Number(a.date_of_birth === null) - Number(b.date_of_birth === null);
  }
  return a.date_of_birth.localeCompare(b.date_of_birth);
}

/** The children of a family who aren't archived, eldest first. */
async function familyChildren(db: LocalDb, familyId: string): Promise<Student[]> {
  return (await db.students.where('family_id').equals(familyId).toArray())
    .filter((row) => row.archived_at === null)
    .sort((a, b) => byBirth(a, b) || a.id.localeCompare(b.id));
}

function toChild(student: Student, className: string | null, photos: PhotoBook): FamilyChild {
  return {
    studentId: student.id,
    admissionNumber: student.admission_number,
    surname: student.surname,
    firstName: student.first_name,
    status: student.status,
    className,
    photoUrl: photos.url('student', student.id, student.photo_path),
  };
}

/** Families with at least one child, by name; a search matches the family's or a child's name. */
export async function familyList(
  db: LocalDb,
  q: string,
  page: number,
  pageSize: number,
  photos: PhotoBook,
): Promise<FamilyListResponse> {
  const terms = searchTerms(q);
  const families = (await db.families.toArray())
    .filter((row) => row.archived_at === null)
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const matches: { family: (typeof families)[number]; children: Student[] }[] = [];
  for (const family of families) {
    const children = await familyChildren(db, family.id);
    if (children.length === 0) continue;
    const wanted =
      q.trim() === '' ||
      family.name.toLowerCase().includes(terms.exact) ||
      children.some((child) =>
        nameMatchesWords(terms.words, child.first_name, child.other_names, child.surname),
      );
    if (wanted) matches.push({ family, children });
  }
  const shown = matches.slice((page - 1) * pageSize, page * pageSize);
  const access = await accessOf(db);
  const year = await thisYear(
    db,
    shown.flatMap(({ children }) => children.map((child) => child.id)),
    access.academicYearId,
  );
  return {
    items: shown.map(({ family, children }) => ({
      id: family.id,
      name: family.name,
      children: children.map((child) =>
        toChild(child, year.get(child.id)?.className ?? null, photos),
      ),
    })),
    total: matches.length,
    page,
    pageSize,
  };
}

/** A family's page, or null if this device doesn't hold it. */
export async function familyDetail(
  db: LocalDb,
  id: string,
  photos: PhotoBook,
): Promise<FamilyDetail | null> {
  const family = await db.families.get(id);
  if (family === undefined) return null;
  const children = await familyChildren(db, id);
  const access = await accessOf(db);
  const year = await thisYear(
    db,
    children.map((child) => child.id),
    access.academicYearId,
  );

  const rows: { guardian: Guardian; child: Student; link: SyncRows['student_guardians'] }[] = [];
  for (const child of children) {
    for (const link of await db.student_guardians.where('student_id').equals(child.id).toArray()) {
      const guardian = await db.guardians.get(link.guardian_id);
      if (guardian !== undefined && guardian.archived_at === null)
        rows.push({ guardian, child, link });
    }
  }
  rows.sort(
    (a, b) =>
      a.guardian.surname.localeCompare(b.guardian.surname) ||
      a.guardian.first_name.localeCompare(b.guardian.first_name) ||
      byBirth(a.child, b.child),
  );
  const guardians = new Map<string, FamilyDetail['guardians'][number]>();
  for (const { guardian, child, link } of rows) {
    const entry = guardians.get(guardian.id) ?? {
      guardianId: guardian.id,
      surname: guardian.surname,
      firstName: guardian.first_name,
      primaryPhone: guardian.primary_phone,
      photoUrl: photos.url('guardian', guardian.id, guardian.photo_path),
      children: [],
    };
    entry.children.push({
      studentId: child.id,
      firstName: child.first_name,
      relationship: link.relationship,
      isMainContact: link.is_main_contact,
    });
    guardians.set(guardian.id, entry);
  }

  return {
    id: family.id,
    name: family.name,
    children: children.map((child) =>
      toChild(child, year.get(child.id)?.className ?? null, photos),
    ),
    guardians: [...guardians.values()],
  };
}

/**
 * This year's classes with the current students the person can see in each. School-wide
 * readers see every class; others their own classes and classes with a student they can see.
 */
async function visibleClasses(db: LocalDb) {
  const access = await accessOf(db);
  const yearId = access.academicYearId;
  const reach = access.students;
  if (reach === null || yearId === null) return [];
  const classes = (await db.classes.where('academic_year_id').equals(yearId).toArray()).filter(
    (row) => row.archived_at === null,
  );
  const levels = new Map((await db.levels.toArray()).map((level) => [level.id, level.sort_order]));
  const students = new Map((await db.students.toArray()).map((row) => [row.id, row]));
  const members = new Map<string, Set<string>>();
  for (const enrolment of await db.enrolments.toArray()) {
    const student = students.get(enrolment.student_id);
    if (
      enrolment.academic_year_id !== yearId ||
      enrolment.status !== 'active' ||
      enrolment.archived_at !== null ||
      student === undefined ||
      !current(student)
    ) {
      continue;
    }
    const seen = members.get(enrolment.class_id) ?? new Set<string>();
    seen.add(student.id);
    members.set(enrolment.class_id, seen);
  }
  return classes
    .map((row) => {
      const studentIds = [...(members.get(row.id) ?? [])];
      return { row, studentIds, studentCount: studentIds.length };
    })
    .filter(
      ({ row, studentCount }) =>
        reach.kind === 'all' || studentCount > 0 || reach.classIds.includes(row.id),
    )
    .sort(
      (a, b) =>
        (levels.get(a.row.level_id) ?? 0) - (levels.get(b.row.level_id) ?? 0) ||
        (a.row.stream ?? '￿').localeCompare(b.row.stream ?? '￿'),
    );
}

const isMine = (me: Me, classId: string) => me.formClasses.some((row) => row.id === classId);

export async function classList(db: LocalDb, me: Me): Promise<ClassListResponse> {
  return {
    items: (await visibleClasses(db)).map(({ row, studentCount }) => ({
      id: row.id,
      name: row.name,
      studentCount,
      formTeacherName: row.form_teacher_name,
      isMyFormClass: isMine(me, row.id),
    })),
  };
}

export async function homeSummary(db: LocalDb, me: Me): Promise<HomeSummary> {
  if ((await accessOf(db)).students === null) {
    return { studentCount: null, classCount: null, myClasses: [] };
  }
  const rows = await visibleClasses(db);
  return {
    studentCount: rows.reduce((sum, { studentCount }) => sum + studentCount, 0),
    classCount: rows.length,
    myClasses: rows
      .filter(({ row }) => isMine(me, row.id))
      .map(({ row, studentCount }) => ({ id: row.id, name: row.name, studentCount })),
  };
}

/**
 * Where a class list stands:
 * - `waiting`: nobody has checked it
 * - `changed`: somebody did, but different students are in the class now
 * - `confirmed` / `problem`: the class teacher's word on the list as it is
 */
export interface ClassListState {
  status: 'waiting' | 'changed' | ClassListResult;
  /** What the teacher said was wrong, the last time they checked. */
  note: string | null;
  /** Who checked it and when; null while it hasn't been checked. */
  by: string | null;
  at: string | null;
}

export interface ClassListProgress {
  id: string;
  name: string;
  studentCount: number;
  formTeacherName: string | null;
  /** The students in the class now, for the teacher's own word on them. */
  studentIds: string[];
  state: ClassListState;
}

type LastWord = Omit<ClassListState, 'status'> & { result: ClassListResult; seen: string };

/** The latest word on each class. One still waiting on this device beats any already sent. */
async function lastWords(db: LocalDb): Promise<Map<string, LastWord>> {
  const words = new Map<string, LastWord>();
  const sent = (await db.class_list_checks.toArray())
    .filter((row) => row.archived_at === null)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  for (const row of sent) {
    words.set(row.class_id, {
      result: row.result,
      note: row.note,
      seen: row.students_fingerprint,
      by: row.checked_by,
      at: row.created_at,
    });
  }
  const me = await readMeta(db, 'me');
  for (const entry of await db.outbox.orderBy('createdAt').toArray()) {
    if (entry.kind !== 'class_list_check') continue;
    words.set(entry.rowId, {
      result: entry.changes.result,
      note: entry.changes.result === 'problem' ? entry.changes.note : null,
      seen: entry.changes.studentsFingerprint,
      by: me?.displayName ?? null,
      at: new Date(entry.createdAt).toISOString(),
    });
  }
  return words;
}

async function stateOf(
  word: LastWord | undefined,
  studentIds: readonly string[],
): Promise<ClassListState> {
  if (word === undefined) return { status: 'waiting', note: null, by: null, at: null };
  const { result, seen, ...rest } = word;
  return { ...rest, status: (await idFingerprint(studentIds)) === seen ? result : 'changed' };
}

/** Every class this person may see, and where its list stands. */
export async function classListProgress(db: LocalDb): Promise<ClassListProgress[]> {
  const classes = await visibleClasses(db);
  const words = await lastWords(db);
  // Nothing is read after this: working out fingerprints leaves Dexie, which would then stop
  // noticing changes for the screen.
  return Promise.all(
    classes.map(async ({ row, studentIds, studentCount }) => ({
      id: row.id,
      name: row.name,
      studentCount,
      formTeacherName: row.form_teacher_name,
      studentIds,
      state: await stateOf(words.get(row.id), studentIds),
    })),
  );
}
