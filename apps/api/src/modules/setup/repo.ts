import { type Db, schema, type Tx } from '@school-mgmt/db';
import { and, asc, count, desc, eq, gte, inArray, isNull, type SQL, sql } from 'drizzle-orm';

const {
  academicYears,
  classes,
  classSubjects,
  enrolments,
  levels,
  staff,
  staffAssignments,
  students,
  subjects,
  terms,
} = schema;

type Reader = Db | Tx;
interface InSchool {
  schoolId: string;
}
interface ById extends InSchool {
  id: string;
}

// --- Years and terms ---------------------------------------------------------------------------

export async function listYears(db: Reader, { schoolId }: InSchool) {
  return db
    .select({
      id: academicYears.id,
      name: academicYears.name,
      startsOn: academicYears.startsOn,
      endsOn: academicYears.endsOn,
    })
    .from(academicYears)
    .where(and(eq(academicYears.schoolId, schoolId), isNull(academicYears.archivedAt)))
    .orderBy(desc(academicYears.startsOn));
}
export type YearRow = Awaited<ReturnType<typeof listYears>>[number];

/** A year, even if it was removed. */
export async function findAnyYear(db: Reader, { schoolId, id }: ById) {
  const [row] = await db
    .select()
    .from(academicYears)
    .where(and(eq(academicYears.schoolId, schoolId), eq(academicYears.id, id)));
  return row ?? null;
}

export async function listTerms(db: Reader, { schoolId }: InSchool) {
  return db
    .select({
      id: terms.id,
      academicYearId: terms.academicYearId,
      number: terms.number,
      startsOn: terms.startsOn,
      endsOn: terms.endsOn,
      midTermBreakStartsOn: terms.midTermBreakStartsOn,
      midTermBreakEndsOn: terms.midTermBreakEndsOn,
    })
    .from(terms)
    .where(and(eq(terms.schoolId, schoolId), isNull(terms.archivedAt)))
    .orderBy(asc(terms.number));
}

/** The term with this number, including one that was removed (the newest, if there are several). */
export async function findAnyTerm(db: Reader, params: { yearId: string; number: number }) {
  const [row] = await db
    .select({ id: terms.id })
    .from(terms)
    .where(and(eq(terms.academicYearId, params.yearId), eq(terms.number, params.number)))
    .orderBy(sql`${terms.archivedAt} desc nulls first`)
    .limit(1);
  return row ?? null;
}

// --- Levels and subjects -----------------------------------------------------------------------

export async function listLevels(db: Reader, { schoolId }: InSchool) {
  return db
    .select({
      id: levels.id,
      code: levels.code,
      name: levels.name,
      stage: levels.stage,
      sortOrder: levels.sortOrder,
    })
    .from(levels)
    .where(and(eq(levels.schoolId, schoolId), isNull(levels.archivedAt)))
    .orderBy(asc(levels.sortOrder));
}

export async function findAnyLevel(db: Reader, { schoolId, id }: ById) {
  const [row] = await db
    .select()
    .from(levels)
    .where(and(eq(levels.schoolId, schoolId), eq(levels.id, id)));
  return row ?? null;
}

export async function listSubjects(db: Reader, { schoolId }: InSchool) {
  return db
    .select({
      id: subjects.id,
      code: subjects.code,
      name: subjects.name,
      electiveGroup: subjects.electiveGroup,
    })
    .from(subjects)
    .where(and(eq(subjects.schoolId, schoolId), isNull(subjects.archivedAt)))
    .orderBy(asc(subjects.name));
}

export async function findAnySubject(db: Reader, { schoolId, id }: ById) {
  const [row] = await db
    .select()
    .from(subjects)
    .where(and(eq(subjects.schoolId, schoolId), eq(subjects.id, id)));
  return row ?? null;
}

// --- Classes -----------------------------------------------------------------------------------

/** How many classes each level, or each year, has. */
export async function countClasses(
  db: Reader,
  { schoolId }: InSchool,
  by: 'levelId' | 'academicYearId',
): Promise<Map<string, number>> {
  const rows = await db
    .select({ id: classes[by], total: count() })
    .from(classes)
    .where(and(eq(classes.schoolId, schoolId), isNull(classes.archivedAt)))
    .groupBy(classes[by]);
  return new Map(rows.map((row) => [row.id, row.total]));
}

/** How many classes take each subject in years starting on or after `from`. */
export async function countSubjectClasses(
  db: Reader,
  params: InSchool & { from: string },
): Promise<Map<string, number>> {
  const rows = await db
    .select({ id: classSubjects.subjectId, total: count() })
    .from(classSubjects)
    .innerJoin(classes, eq(classes.id, classSubjects.classId))
    .innerJoin(academicYears, eq(academicYears.id, classes.academicYearId))
    .where(
      and(
        eq(classSubjects.schoolId, params.schoolId),
        isNull(classSubjects.archivedAt),
        isNull(classes.archivedAt),
        gte(academicYears.startsOn, params.from),
      ),
    )
    .groupBy(classSubjects.subjectId);
  return new Map(rows.map((row) => [row.id, row.total]));
}

/** Classes matching `where`, in school order. Removed classes are included: say if you don't want them. */
export async function listClasses(db: Reader, { schoolId }: InSchool, where: SQL | undefined) {
  return db
    .select({
      id: classes.id,
      name: classes.name,
      stream: classes.stream,
      levelId: classes.levelId,
      academicYearId: classes.academicYearId,
      formTeacherStaffId: classes.formTeacherStaffId,
      archivedAt: classes.archivedAt,
    })
    .from(classes)
    .innerJoin(levels, eq(levels.id, classes.levelId))
    .where(and(eq(classes.schoolId, schoolId), where))
    .orderBy(asc(levels.sortOrder), asc(classes.stream));
}
export type ClassRow = Awaited<ReturnType<typeof listClasses>>[number];

/** Current students in each of these classes. */
export async function countStudents(db: Reader, classIds: string[]): Promise<Map<string, number>> {
  if (classIds.length === 0) return new Map();
  const rows = await db
    .select({ id: enrolments.classId, total: count() })
    .from(enrolments)
    .innerJoin(students, eq(students.id, enrolments.studentId))
    .where(
      and(
        inArray(enrolments.classId, classIds),
        eq(enrolments.status, 'active'),
        isNull(enrolments.archivedAt),
        eq(students.status, 'active'),
        isNull(students.archivedAt),
      ),
    )
    .groupBy(enrolments.classId);
  return new Map(rows.map((row) => [row.id, row.total]));
}

/** Whether anyone was ever in the class, including students who have since left. */
export async function hasEnrolments(db: Reader, classId: string): Promise<boolean> {
  const rows = await db
    .select({ id: enrolments.id })
    .from(enrolments)
    .where(and(eq(enrolments.classId, classId), isNull(enrolments.archivedAt)))
    .limit(1);
  return rows.length > 0;
}

/** The subjects these classes take. */
export async function listClassSubjects(db: Reader, classIds: string[]) {
  if (classIds.length === 0) return [];
  return db
    .select({
      classId: classSubjects.classId,
      subjectId: classSubjects.subjectId,
      name: subjects.name,
    })
    .from(classSubjects)
    .innerJoin(subjects, eq(subjects.id, classSubjects.subjectId))
    .where(and(inArray(classSubjects.classId, classIds), isNull(classSubjects.archivedAt)))
    .orderBy(asc(subjects.name));
}

/** Who teaches what in these classes. Someone who has left the staff no longer counts. */
export async function listAssignments(db: Reader, classIds: string[]) {
  if (classIds.length === 0) return [];
  return db
    .select({
      id: staffAssignments.id,
      classId: staffAssignments.classId,
      subjectId: staffAssignments.subjectId,
      staffId: staff.id,
      firstName: staff.firstName,
      surname: staff.surname,
    })
    .from(staffAssignments)
    .innerJoin(staff, eq(staff.id, staffAssignments.staffId))
    .where(
      and(
        inArray(staffAssignments.classId, classIds),
        isNull(staffAssignments.archivedAt),
        isNull(staff.archivedAt),
      ),
    )
    .orderBy(asc(staff.surname), asc(staff.firstName));
}

/** Languages students of these classes chose (Twi or Dagaare), which their class must keep. */
export async function listChosenLanguages(db: Reader, classIds: string[]) {
  if (classIds.length === 0) return [];
  return db
    .selectDistinct({
      classId: enrolments.classId,
      subjectId: enrolments.ghanaianLanguageSubjectId,
    })
    .from(enrolments)
    .where(and(inArray(enrolments.classId, classIds), isNull(enrolments.archivedAt)));
}

export async function listStaffNames(db: Reader, { schoolId }: InSchool, ids: string[]) {
  if (ids.length === 0) return [];
  return db
    .select({
      staffId: staff.id,
      firstName: staff.firstName,
      surname: staff.surname,
      userId: staff.userId,
    })
    .from(staff)
    .where(and(eq(staff.schoolId, schoolId), inArray(staff.id, ids), isNull(staff.archivedAt)));
}
