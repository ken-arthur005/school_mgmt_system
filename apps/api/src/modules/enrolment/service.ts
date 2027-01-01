import { schema, type Tx } from '@school-mgmt/db';
import {
  type ClassPlace,
  formatDate,
  LEAVING_REASONS,
  type StudentCreate,
  type StudentDetail,
  type StudentLeft,
} from '@school-mgmt/shared';
import { eq } from 'drizzle-orm';
import type { AuthUser } from '../../access';
import { ApiError, badRequest, notFound } from '../../plugins/errors';
import type { Services } from '../../services';
import { insertLink, lockStudent } from '../links/repo';
import { resolveGuardian } from '../links/service';
import { conflict, setupChange } from '../setup/change';
import { classToChange } from '../setup/classes';
import * as setup from '../setup/repo';
import { currentYearOf } from '../setup/years';
import { findStudent } from '../students/repo';
import { getStudent, studentToChange } from '../students/service';
import { nextAdmissionNumbers } from './admission-numbers';
import * as repo from './repo';

const { enrolments, students } = schema;

export async function currentYear(tx: Tx, user: AuthUser, today: string) {
  const year = currentYearOf(await setup.listYears(tx, user), today);
  if (year === null) {
    throw conflict('no_year', 'No academic year has started yet. Set one up first.');
  }
  return year;
}

/** One of this year's classes. Next year's are filled by promotion, not one student at a time. */
async function classThisYear(
  tx: Tx,
  user: AuthUser,
  classId: string,
  yearId: string,
  today: string,
) {
  const found = await classToChange(tx, user, classId, today);
  if (found.academicYearId !== yearId) {
    throw conflict('not_this_year', `${found.name} is not one of this year’s classes.`);
  }
  return found;
}

function checkNotFuture(date: string | null, today: string, path: string): void {
  if (date !== null && date > today) {
    throw badRequest('This date is in the future. Please check it.', [
      { path, message: 'This can’t be in the future.' },
    ]);
  }
}

export async function addStudent(
  services: Services,
  user: AuthUser,
  input: StudentCreate,
  now: Date,
  today: string,
): Promise<StudentDetail> {
  const { schoolId, userId: createdBy } = user;
  checkNotFuture(input.admittedOn, today, '/admittedOn');
  checkNotFuture(input.dateOfBirth, today, '/dateOfBirth');

  await setupChange(services, user, async (tx) => {
    // Sent twice over a bad connection: they are already there.
    if ((await findStudent(tx, { schoolId, id: input.id })) !== null) return;
    const year = await currentYear(tx, user, today);
    await classThisYear(tx, user, input.classId, year.id, today);

    if (!input.confirmNew) {
      const matches = await repo.listSameName(tx, {
        schoolId,
        academicYearId: year.id,
        firstName: input.firstName,
        surname: input.surname,
      });
      if (matches.length > 0) {
        throw new ApiError(
          409,
          'possible_duplicate_student',
          'A student with this name is already on file.',
          { matches },
        );
      }
    }
    const guardianId = await resolveGuardian(tx, user, input.guardian.guardian);

    const [admissionNumber] = await nextAdmissionNumbers(tx, {
      schoolId,
      year: (input.admittedOn ?? year.startsOn).slice(0, 4),
      count: 1,
    });
    if (admissionNumber === undefined) throw new Error('No admission number was made');
    await tx.insert(students).values({
      id: input.id,
      schoolId,
      createdBy,
      admissionNumber,
      surname: input.surname,
      firstName: input.firstName,
      otherNames: input.otherNames,
      sex: input.sex,
      dateOfBirth: input.dateOfBirth,
      admittedOn: input.admittedOn,
    });
    await tx.insert(enrolments).values({
      schoolId,
      createdBy,
      studentId: input.id,
      classId: input.classId,
      academicYearId: year.id,
      enrolledOn: startInYear(input.admittedOn, year.startsOn),
      isBoarder: input.isBoarder,
    });
    await insertLink(tx, {
      id: input.guardian.linkId,
      schoolId,
      createdBy,
      studentId: input.id,
      guardianId,
      relationship: input.guardian.relationship,
      isMainContact: true,
      whatsappOptIn: input.guardian.whatsappOptIn,
      whatsappOptInAt: input.guardian.whatsappOptIn ? now : null,
    });
  });
  return getStudent(services, user, input.id);
}

/** Someone admitted in an earlier year has been in this year's class since the year began. */
export function startInYear(admittedOn: string | null, yearStartsOn: string): string {
  return admittedOn !== null && admittedOn > yearStartsOn ? admittedOn : yearStartsOn;
}

/** Runs `change` with the student held, after checking the caller may move them. */
async function changeStudent(
  services: Services,
  user: AuthUser,
  id: string,
  change: (tx: Tx, student: NonNullable<Awaited<ReturnType<typeof findStudent>>>) => Promise<void>,
): Promise<StudentDetail> {
  await studentToChange(services, user, id, 'students.enrol');
  await setupChange(services, user, async (tx) => {
    await lockStudent(tx, id);
    // Read again now the student is held: they may have just changed.
    const student = await findStudent(tx, { schoolId: user.schoolId, id });
    if (student === null) throw notFound('We could not find this student.');
    await change(tx, student);
  });
  return getStudent(services, user, id);
}

/**
 * Puts a student in one of this year's classes, moving them if they already have one. The same
 * enrolment is changed rather than a second one added (there is one per year); the audit log keeps
 * the class they came from.
 */
export function setClass(
  services: Services,
  user: AuthUser,
  id: string,
  { classId, isBoarder }: ClassPlace,
  today: string,
): Promise<StudentDetail> {
  return changeStudent(services, user, id, async (tx, student) => {
    if (student.status !== 'active') {
      throw conflict('has_left', 'This student has left. Bring them back first.');
    }
    const year = await currentYear(tx, user, today);
    await classThisYear(tx, user, classId, year.id, today);
    const place = await repo.findPlace(tx, { studentId: id, academicYearId: year.id });
    if (place === null) {
      await tx.insert(enrolments).values({
        schoolId: user.schoolId,
        createdBy: user.userId,
        studentId: id,
        classId,
        academicYearId: year.id,
        enrolledOn: today,
        isBoarder,
      });
      return;
    }
    // Their Ghanaian language stays, unless the new class doesn't offer it.
    const language = place.ghanaianLanguageSubjectId;
    const keepsLanguage =
      language !== null && (await repo.classTakesSubject(tx, { classId, subjectId: language }));
    await tx
      .update(enrolments)
      .set({ classId, isBoarder, ghanaianLanguageSubjectId: keepsLanguage ? language : null })
      .where(eq(enrolments.id, place.id));
  });
}

/** Their record, class and guardians stay as they are, for history and for bringing them back. */
export function markAsLeft(
  services: Services,
  user: AuthUser,
  id: string,
  { reason, leftOn }: StudentLeft,
  today: string,
): Promise<StudentDetail> {
  checkNotFuture(leftOn, today, '/leftOn');
  return changeStudent(services, user, id, async (tx, student) => {
    if (student.status === reason) return; // Sent twice.
    if (student.status !== 'active') {
      throw conflict('has_left', 'This student has already left.');
    }
    const year = await currentYear(tx, user, today);
    const place = await repo.findPlace(tx, { studentId: id, academicYearId: year.id });
    if (place !== null) {
      if (leftOn < place.enrolledOn) {
        throw badRequest(
          `They joined their class on ${formatDate(place.enrolledOn)}, so they can’t have left before that.`,
          [{ path: '/leftOn', message: 'This is before they joined their class.' }],
        );
      }
      await tx
        .update(enrolments)
        .set({ status: reason, leftOn })
        .where(eq(enrolments.id, place.id));
    }
    await tx.update(students).set({ status: reason }).where(eq(students.id, id));
  });
}

/**
 * Undo for `markAsLeft`, and for a student who comes back. They return to this year's class if
 * they had one; otherwise the office chooses one next.
 */
export function bringBack(
  services: Services,
  user: AuthUser,
  id: string,
  today: string,
): Promise<StudentDetail> {
  return changeStudent(services, user, id, async (tx, student) => {
    if (student.status === 'active') return;
    if (!LEAVING_REASONS.some((reason) => reason === student.status)) {
      throw conflict('graduated', 'This student completed school, so they can’t be brought back.');
    }
    await tx.update(students).set({ status: 'active' }).where(eq(students.id, id));
    const year = await currentYear(tx, user, today);
    const place = await repo.findPlace(tx, { studentId: id, academicYearId: year.id });
    if (place !== null) {
      await tx
        .update(enrolments)
        .set({ status: 'active', leftOn: null })
        .where(eq(enrolments.id, place.id));
    }
  });
}
