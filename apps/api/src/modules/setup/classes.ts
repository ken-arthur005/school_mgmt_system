import { schema, type Tx } from '@school-mgmt/db';
import type {
  ClassCreate,
  ClassEdit,
  LevelSubjects,
  SetupClassesResponse,
} from '@school-mgmt/shared';
import { and, eq, isNull } from 'drizzle-orm';
import type { AuthUser } from '../../access';
import { notFound } from '../../plugins/errors';
import type { Services } from '../../services';
import { alreadyExists, conflict, inUse, setupChange } from './change';
import { classNameFor } from './levels';
import * as repo from './repo';
import { syncTeacherRoles } from './teacher-roles';
import { currentYearOf, yearState } from './years';

const { classes, classSubjects } = schema;

const NO_CLASS = 'We could not find this class.';
const NO_YEAR = 'We could not find this academic year.';

/** A year with where it stands today. */
export async function findYear(
  db: Parameters<typeof repo.listYears>[0],
  user: AuthUser,
  id: string,
  today: string,
) {
  const years = await repo.listYears(db, user);
  const year = years.find((row) => row.id === id);
  if (year === undefined) throw notFound(NO_YEAR);
  return { id, name: year.name, state: yearState(year, currentYearOf(years, today)) };
}

/** History stays as it was: a finished year's classes and teachers can't be changed. */
async function yearToChange(tx: Tx, user: AuthUser, id: string, today: string) {
  const year = await findYear(tx, user, id, today);
  if (year.state === 'past') {
    throw conflict('past_year', `${year.name} is over, so its classes can’t be changed.`);
  }
  return year;
}

/** A class in a year that can still change. `removed` also finds classes that were taken away. */
export async function classToChange(
  tx: Tx,
  user: AuthUser,
  id: string,
  today: string,
  options: { removed: boolean } = { removed: false },
) {
  const [found] = await repo.listClasses(tx, user, eq(classes.id, id));
  if (found === undefined || (found.archivedAt !== null && !options.removed)) {
    throw notFound(NO_CLASS);
  }
  await yearToChange(tx, user, found.academicYearId, today);
  return found;
}

export async function listClasses(
  services: Services,
  user: AuthUser,
  yearId: string,
  today: string,
): Promise<SetupClassesResponse> {
  const { db } = services;
  const year = await findYear(db, user, yearId, today);
  const [levelRows, classRows] = await Promise.all([
    repo.listLevels(db, user),
    repo.listClasses(db, user, and(eq(classes.academicYearId, yearId), isNull(classes.archivedAt))),
  ]);
  const classIds = classRows.map((row) => row.id);
  const [studentCounts, taken, assignments, formTeachers] = await Promise.all([
    repo.countStudents(db, classIds),
    repo.listClassSubjects(db, classIds),
    repo.listAssignments(db, classIds),
    repo.listStaffNames(
      db,
      user,
      classRows.flatMap((row) => row.formTeacherStaffId ?? []),
    ),
  ]);
  const teachers = new Map(
    formTeachers.map((row) => [row.staffId, `${row.firstName} ${row.surname}`]),
  );
  const taught = new Set(assignments.map((row) => `${row.classId} ${row.subjectId}`));

  return {
    year,
    levels: levelRows.map((level) => {
      const own = classRows.filter((row) => row.levelId === level.id);
      const ownIds = new Set(own.map((row) => row.id));
      return {
        id: level.id,
        name: level.name,
        subjectIds: [
          ...new Set(taken.filter((row) => ownIds.has(row.classId)).map((row) => row.subjectId)),
        ],
        classes: own.map((row) => {
          const subjects = taken.filter((item) => item.classId === row.id);
          return {
            id: row.id,
            name: row.name,
            stream: row.stream,
            studentCount: studentCounts.get(row.id) ?? 0,
            formTeacherName:
              row.formTeacherStaffId === null
                ? null
                : (teachers.get(row.formTeacherStaffId) ?? null),
            subjectCount: subjects.length,
            subjectsWithoutTeacher: subjects.filter(
              (item) => !taught.has(`${row.id} ${item.subjectId}`),
            ).length,
          };
        }),
      };
    }),
  };
}

/** A level is either one class, or classes with letters. Never both, so names stay clear. */
function checkLetters(
  levelName: string,
  stream: string | null,
  others: readonly { name: string; stream: string | null }[],
) {
  if (others.some((other) => other.stream === stream)) {
    throw alreadyExists(`${classNameFor(levelName, stream)} already exists.`);
  }
  const single = others.find((other) => other.stream === null);
  if (single !== undefined) {
    throw conflict(
      'class_needs_letter',
      `${single.name} has no letter. Give it one first, for example ${levelName}A.`,
    );
  }
  if (stream === null && others.length > 0) {
    throw conflict(
      'class_needs_letter',
      `${levelName} already has classes with letters, so this one needs a letter too.`,
    );
  }
}

/** Live classes of one level in one year. */
const atLevel = (tx: Tx, user: AuthUser, place: { academicYearId: string; levelId: string }) =>
  repo.listClasses(
    tx,
    user,
    and(
      eq(classes.academicYearId, place.academicYearId),
      eq(classes.levelId, place.levelId),
      isNull(classes.archivedAt),
    ),
  );

async function liveLevel(tx: Tx, user: AuthUser, id: string) {
  const level = await repo.findAnyLevel(tx, { schoolId: user.schoolId, id });
  if (level === null || level.archivedAt !== null) {
    throw notFound('We could not find this level.');
  }
  return level;
}

/** Adds subjects to a class. One taken off earlier still has its row, which comes back. */
async function addSubjects(tx: Tx, user: AuthUser, classId: string, subjectIds: string[]) {
  if (subjectIds.length === 0) return;
  await tx
    .insert(classSubjects)
    .values(
      subjectIds.map((subjectId) => ({
        classId,
        subjectId,
        schoolId: user.schoolId,
        createdBy: user.userId,
      })),
    )
    .onConflictDoUpdate({
      target: [classSubjects.classId, classSubjects.subjectId],
      set: { archivedAt: null },
    });
}

/** What a new class should take: the same as its level this year, or the last time it ran. */
async function usualSubjects(
  tx: Tx,
  user: AuthUser,
  place: { academicYearId: string; levelId: string },
): Promise<string[]> {
  const rows = await repo.listClasses(
    tx,
    user,
    and(eq(classes.levelId, place.levelId), isNull(classes.archivedAt)),
  );
  const years = await repo.listYears(tx, user); // newest first
  const order = [
    place.academicYearId,
    ...years.map((year) => year.id).filter((id) => id !== place.academicYearId),
  ];
  const source = order
    .map((yearId) => rows.find((row) => row.academicYearId === yearId))
    .find((row) => row !== undefined);
  if (source === undefined) return [];
  const live = new Set((await repo.listSubjects(tx, user)).map((subject) => subject.id));
  return (await repo.listClassSubjects(tx, [source.id]))
    .map((row) => row.subjectId)
    .filter((id) => live.has(id));
}

/** Puts a removed class back with the teachers and subjects it had. */
async function bringBack(tx: Tx, user: AuthUser, row: repo.ClassRow, today: string) {
  const level = await liveLevel(tx, user, row.levelId);
  checkLetters(level.name, row.stream, await atLevel(tx, user, row));
  await tx
    .update(classes)
    .set({ archivedAt: null, name: classNameFor(level.name, row.stream) })
    .where(eq(classes.id, row.id));
  await syncTeacherRoles(tx, user, await teachersOf(tx, row), today);
}

/** The form teacher and everyone teaching a subject in the class. */
async function teachersOf(tx: Tx, row: repo.ClassRow): Promise<(string | null)[]> {
  const assignments = await repo.listAssignments(tx, [row.id]);
  return [row.formTeacherStaffId, ...assignments.map((item) => item.staffId)];
}

export async function createClass(
  services: Services,
  user: AuthUser,
  input: ClassCreate,
  today: string,
) {
  await setupChange(services, user, async (tx) => {
    const [sent] = await repo.listClasses(tx, user, eq(classes.id, input.id));
    if (sent !== undefined) return;
    await yearToChange(tx, user, input.academicYearId, today);
    const level = await liveLevel(tx, user, input.levelId);

    // The database keeps one row per year, level and letter, so a removed class is brought back.
    const removed = (
      await repo.listClasses(
        tx,
        user,
        and(eq(classes.academicYearId, input.academicYearId), eq(classes.levelId, input.levelId)),
      )
    ).find((row) => row.stream === input.stream && row.archivedAt !== null);
    if (removed !== undefined) {
      await bringBack(tx, user, removed, today);
      return;
    }

    checkLetters(level.name, input.stream, await atLevel(tx, user, input));
    const subjectIds = await usualSubjects(tx, user, input);
    await tx.insert(classes).values({
      ...input,
      name: classNameFor(level.name, input.stream),
      schoolId: user.schoolId,
      createdBy: user.userId,
    });
    await addSubjects(tx, user, input.id, subjectIds);
  });
}

/** Changes a class's letter, e.g. when a second class opens and JHS 2 becomes JHS 2A. */
export async function editClass(
  services: Services,
  user: AuthUser,
  id: string,
  edit: ClassEdit,
  today: string,
): Promise<string> {
  return setupChange(services, user, async (tx) => {
    const row = await classToChange(tx, user, id, today);
    if (row.stream === edit.stream) return row.academicYearId;
    const level = await liveLevel(tx, user, row.levelId);
    const others = (await atLevel(tx, user, row)).filter((other) => other.id !== id);
    checkLetters(level.name, edit.stream, others);
    const [removed] = (
      await repo.listClasses(
        tx,
        user,
        and(eq(classes.academicYearId, row.academicYearId), eq(classes.levelId, row.levelId)),
      )
    ).filter((other) => other.stream === edit.stream && other.archivedAt !== null);
    if (removed !== undefined) {
      throw conflict(
        'removed_class',
        `${removed.name} was removed earlier and keeps that name. Choose another letter, or add ${removed.name} back instead.`,
      );
    }
    await tx
      .update(classes)
      .set({ stream: edit.stream, name: classNameFor(level.name, edit.stream) })
      .where(eq(classes.id, id));
    return row.academicYearId;
  });
}

/** Removes a class nobody was ever in. Its teachers and subjects come back if it does. */
export async function archiveClass(
  services: Services,
  user: AuthUser,
  id: string,
  today: string,
): Promise<string> {
  return setupChange(services, user, async (tx) => {
    const row = await classToChange(tx, user, id, today, { removed: true });
    if (row.archivedAt !== null) return row.academicYearId;
    if (await repo.hasEnrolments(tx, id)) {
      throw inUse(`${row.name} has students, so it can’t be removed.`);
    }
    await tx.update(classes).set({ archivedAt: new Date() }).where(eq(classes.id, id));
    await syncTeacherRoles(tx, user, await teachersOf(tx, row), today);
    return row.academicYearId;
  });
}

export async function restoreClass(
  services: Services,
  user: AuthUser,
  id: string,
  today: string,
): Promise<string> {
  return setupChange(services, user, async (tx) => {
    const row = await classToChange(tx, user, id, today, { removed: true });
    if (row.archivedAt !== null) await bringBack(tx, user, row, today);
    return row.academicYearId;
  });
}

/** Sets the subjects for every class at a level. One still being taught can't be taken off. */
export async function setLevelSubjects(
  services: Services,
  user: AuthUser,
  levelId: string,
  input: LevelSubjects,
  today: string,
) {
  await setupChange(services, user, async (tx) => {
    await yearToChange(tx, user, input.academicYearId, today);
    const level = await liveLevel(tx, user, levelId);
    const rows = await atLevel(tx, user, { academicYearId: input.academicYearId, levelId });
    if (rows.length === 0) {
      throw conflict('no_classes', `${level.name} has no classes this year. Add a class first.`);
    }
    const names = new Map((await repo.listSubjects(tx, user)).map((row) => [row.id, row.name]));
    if (!input.subjectIds.every((id) => names.has(id))) {
      throw notFound('We could not find one of these subjects.');
    }

    const wanted = new Set(input.subjectIds);
    const classIds = rows.map((row) => row.id);
    const [taken, assignments, languages] = await Promise.all([
      repo.listClassSubjects(tx, classIds),
      repo.listAssignments(tx, classIds),
      repo.listChosenLanguages(tx, classIds),
    ]);
    for (const row of rows) {
      const own = taken.filter((item) => item.classId === row.id);
      for (const { subjectId, name } of own) {
        if (wanted.has(subjectId)) continue;
        const matches = (item: { classId: string; subjectId: string | null }) =>
          item.classId === row.id && item.subjectId === subjectId;
        if (assignments.some(matches)) {
          throw inUse(`Someone still teaches ${name} in ${row.name}. Take them off it first.`);
        }
        if (languages.some(matches)) {
          throw inUse(`Some students in ${row.name} take ${name}, so it can’t be taken off.`);
        }
        await tx
          .update(classSubjects)
          .set({ archivedAt: new Date() })
          .where(and(eq(classSubjects.classId, row.id), eq(classSubjects.subjectId, subjectId)));
      }
      const has = new Set(own.map((item) => item.subjectId));
      await addSubjects(
        tx,
        user,
        row.id,
        [...wanted].filter((id) => !has.has(id)),
      );
    }
  });
}
