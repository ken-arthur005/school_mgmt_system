import { schema, type Tx } from '@school-mgmt/db';
import { and, eq, isNull } from 'drizzle-orm';

const { classListChecks, enrolments, students } = schema;

/** The students on a class's list: in school, with an active place in the class. */
export async function studentIdsIn(
  tx: Tx,
  params: { schoolId: string; classId: string },
): Promise<string[]> {
  const rows = await tx
    .select({ id: students.id })
    .from(enrolments)
    .innerJoin(students, eq(students.id, enrolments.studentId))
    .where(
      and(
        eq(enrolments.schoolId, params.schoolId),
        eq(enrolments.classId, params.classId),
        eq(enrolments.status, 'active'),
        isNull(enrolments.archivedAt),
        eq(students.status, 'active'),
        isNull(students.archivedAt),
      ),
    );
  return rows.map((row) => row.id);
}

export async function findCheck(tx: Tx, id: string) {
  const [row] = await tx
    .select({ classId: classListChecks.classId, createdBy: classListChecks.createdBy })
    .from(classListChecks)
    .where(eq(classListChecks.id, id));
  return row ?? null;
}

export async function insertCheck(tx: Tx, values: typeof classListChecks.$inferInsert) {
  await tx.insert(classListChecks).values(values);
}
