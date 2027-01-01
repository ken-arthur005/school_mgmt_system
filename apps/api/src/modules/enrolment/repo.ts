import { schema, type Tx } from '@school-mgmt/db';
import type { SameNameStudent } from '@school-mgmt/shared';
import { and, asc, eq, isNull, type SQL, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { thisYearsEnrolment } from '../students/repo';

const { classes, classSubjects, enrolments, students } = schema;

/** The student's place this year, if they have one. */
export async function findPlace(tx: Tx, params: { studentId: string; academicYearId: string }) {
  const [row] = await tx
    .select()
    .from(enrolments)
    .where(
      and(
        eq(enrolments.studentId, params.studentId),
        eq(enrolments.academicYearId, params.academicYearId),
        isNull(enrolments.archivedAt),
      ),
    );
  return row ?? null;
}

const sameWords = (column: AnyPgColumn, text: string): SQL =>
  sql`lower(btrim(${column})) = lower(btrim(${text}))`;

/** Everyone on file with this first name and surname, including students who have left. */
export async function listSameName(
  tx: Tx,
  params: { schoolId: string; academicYearId: string; firstName: string; surname: string },
): Promise<SameNameStudent[]> {
  return tx
    .select({
      id: students.id,
      admissionNumber: students.admissionNumber,
      surname: students.surname,
      firstName: students.firstName,
      otherNames: students.otherNames,
      dateOfBirth: students.dateOfBirth,
      status: students.status,
      className: classes.name,
    })
    .from(students)
    .leftJoin(enrolments, thisYearsEnrolment(params.academicYearId))
    .leftJoin(classes, eq(classes.id, enrolments.classId))
    .where(
      and(
        eq(students.schoolId, params.schoolId),
        isNull(students.archivedAt),
        sameWords(students.firstName, params.firstName),
        sameWords(students.surname, params.surname),
      ),
    )
    .orderBy(asc(students.admissionNumber))
    .limit(10);
}

export async function classTakesSubject(
  tx: Tx,
  params: { classId: string; subjectId: string },
): Promise<boolean> {
  const rows = await tx
    .select({ id: classSubjects.id })
    .from(classSubjects)
    .where(
      and(
        eq(classSubjects.classId, params.classId),
        eq(classSubjects.subjectId, params.subjectId),
        isNull(classSubjects.archivedAt),
      ),
    );
  return rows.length > 0;
}
