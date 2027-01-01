import { schema, type Tx } from '@school-mgmt/db';
import { and, eq, sql } from 'drizzle-orm';

const { students } = schema;

/**
 * The next free admission numbers for a year, e.g. `2026/0143`. Follows the highest number ever
 * used that year, archived students included, so a number is never given to a second person.
 * Call inside `setupChange()`, where changes take turns, or two students could get the same one.
 */
export async function nextAdmissionNumbers(
  tx: Tx,
  params: { schoolId: string; year: string; count: number },
): Promise<string[]> {
  const sequence = sql`substring(${students.admissionNumber} from '^[0-9]{4}/([0-9]{1,9})$')`;
  const [row] = await tx
    .select({ highest: sql<number>`coalesce(max(${sequence}::int), 0)` })
    .from(students)
    .where(
      and(
        eq(students.schoolId, params.schoolId),
        sql`left(${students.admissionNumber}, 5) = ${`${params.year}/`}`,
      ),
    );
  const highest = row?.highest ?? 0;
  return Array.from(
    { length: params.count },
    (_, index) => `${params.year}/${String(highest + index + 1).padStart(4, '0')}`,
  );
}
