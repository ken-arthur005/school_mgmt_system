import { schema, type Tx } from '@school-mgmt/db';
import {
  formatDate,
  type TermEdit,
  type YearCreate,
  type YearEdit,
  type YearListResponse,
  type YearState,
} from '@school-mgmt/shared';
import { and, eq, isNull } from 'drizzle-orm';
import type { AuthUser } from '../../access';
import { notFound } from '../../plugins/errors';
import type { Services } from '../../services';
import { alreadyExists, conflict, inUse, sameText, setupChange } from './change';
import * as repo from './repo';

const { academicYears, terms } = schema;

const NO_YEAR = 'We could not find this academic year.';

/** The current year is the latest one that has started (as in `getCurrentAcademicYear`). */
export function currentYearOf<Y extends { startsOn: string }>(
  years: readonly Y[],
  today: string,
): Y | null {
  return years
    .filter((year) => year.startsOn <= today)
    .reduce<Y | null>(
      (latest, year) => (latest === null || year.startsOn > latest.startsOn ? year : latest),
      null,
    );
}

export function yearState(
  year: { startsOn: string },
  current: { startsOn: string } | null,
): YearState {
  if (current === null || year.startsOn > current.startsOn) return 'future';
  return year.startsOn === current.startsOn ? 'current' : 'past';
}

/** The first day of the current year, or today before any year has begun. */
export async function currentYearStart(
  tx: Parameters<typeof repo.listYears>[0],
  schoolId: string,
  today: string,
): Promise<string> {
  return currentYearOf(await repo.listYears(tx, { schoolId }), today)?.startsOn ?? today;
}

export async function listYears(
  services: Services,
  user: AuthUser,
  today: string,
): Promise<YearListResponse> {
  const { db } = services;
  const [years, allTerms, classCounts] = await Promise.all([
    repo.listYears(db, user),
    repo.listTerms(db, user),
    repo.countClasses(db, user, 'academicYearId'),
  ]);
  const current = currentYearOf(years, today);
  return {
    items: years.map((year) => ({
      ...year,
      state: yearState(year, current),
      classCount: classCounts.get(year.id) ?? 0,
      terms: allTerms.filter((term) => term.academicYearId === year.id),
    })),
  };
}

async function yearToChange(tx: Tx, user: AuthUser, id: string) {
  const year = await repo.findAnyYear(tx, { schoolId: user.schoolId, id });
  if (year === null || year.archivedAt !== null) throw notFound(NO_YEAR);
  return year;
}

/** No two years share a name or a day. */
async function checkAgainstOthers(tx: Tx, user: AuthUser, year: YearEdit & { id: string }) {
  for (const other of await repo.listYears(tx, user)) {
    if (other.id === year.id) continue;
    if (sameText(other.name, year.name)) throw alreadyExists(`${year.name} already exists.`);
    if (year.startsOn <= other.endsOn && year.endsOn >= other.startsOn) {
      throw conflict(
        'dates_overlap',
        `These dates overlap with ${other.name}, which runs from ${formatDate(other.startsOn)} to ${formatDate(other.endsOn)}.`,
      );
    }
  }
}

export async function createYear(services: Services, user: AuthUser, input: YearCreate) {
  await setupChange(services, user, async (tx) => {
    // Sent twice over a bad connection: it is already there.
    if ((await repo.findAnyYear(tx, { schoolId: user.schoolId, id: input.id })) !== null) return;
    await checkAgainstOthers(tx, user, input);
    await tx
      .insert(academicYears)
      .values({ ...input, schoolId: user.schoolId, createdBy: user.userId });
  });
}

export async function editYear(
  services: Services,
  user: AuthUser,
  id: string,
  edit: YearEdit,
  today: string,
) {
  await setupChange(services, user, async (tx) => {
    const year = await yearToChange(tx, user, id);
    await checkAgainstOthers(tx, user, { id, ...edit });
    const classCount = (await repo.countClasses(tx, user, 'academicYearId')).get(id) ?? 0;
    // A slip here would take every teacher's class off their phone.
    if (year.startsOn <= today && edit.startsOn > today && classCount > 0) {
      throw conflict(
        'year_started',
        `${year.name} has already started. Its first day can’t be in the future.`,
      );
    }
    for (const term of await repo.listTerms(tx, user)) {
      if (term.academicYearId !== id) continue;
      if (term.startsOn < edit.startsOn || term.endsOn > edit.endsOn) {
        throw conflict(
          'term_outside_year',
          `Term ${term.number} runs from ${formatDate(term.startsOn)} to ${formatDate(term.endsOn)}, outside these dates. Change the term first.`,
        );
      }
    }
    await tx.update(academicYears).set(edit).where(eq(academicYears.id, id));
  });
}

export async function archiveYear(services: Services, user: AuthUser, id: string) {
  await setupChange(services, user, async (tx) => {
    const year = await repo.findAnyYear(tx, { schoolId: user.schoolId, id });
    if (year === null) throw notFound(NO_YEAR);
    if (year.archivedAt !== null) return;
    if (((await repo.countClasses(tx, user, 'academicYearId')).get(id) ?? 0) > 0) {
      throw inUse(`${year.name} has classes, so it can’t be removed.`);
    }
    // Its terms stay with it, so putting the year back brings them back too.
    await tx.update(academicYears).set({ archivedAt: new Date() }).where(eq(academicYears.id, id));
  });
}

export async function restoreYear(services: Services, user: AuthUser, id: string) {
  await setupChange(services, user, async (tx) => {
    const year = await repo.findAnyYear(tx, { schoolId: user.schoolId, id });
    if (year === null) throw notFound(NO_YEAR);
    if (year.archivedAt === null) return;
    await checkAgainstOthers(tx, user, year);
    await tx.update(academicYears).set({ archivedAt: null }).where(eq(academicYears.id, id));
  });
}

/** Terms stay inside their year, in order, and never overlap. */
export async function setTerm(
  services: Services,
  user: AuthUser,
  params: { id: string; number: number },
  edit: TermEdit,
) {
  await setupChange(services, user, async (tx) => {
    const year = await yearToChange(tx, user, params.id);
    if (edit.startsOn < year.startsOn || edit.endsOn > year.endsOn) {
      throw conflict(
        'term_outside_year',
        `The term must be inside ${year.name}: ${formatDate(year.startsOn)} to ${formatDate(year.endsOn)}.`,
      );
    }
    for (const other of await repo.listTerms(tx, user)) {
      if (other.academicYearId !== year.id || other.number === params.number) continue;
      if (other.number < params.number && edit.startsOn <= other.endsOn) {
        throw conflict(
          'dates_overlap',
          `Term ${params.number} must start after Term ${other.number} ends (${formatDate(other.endsOn)}).`,
        );
      }
      if (other.number > params.number && edit.endsOn >= other.startsOn) {
        throw conflict(
          'dates_overlap',
          `Term ${params.number} must end before Term ${other.number} starts (${formatDate(other.startsOn)}).`,
        );
      }
    }
    const before = await repo.findAnyTerm(tx, { yearId: year.id, number: params.number });
    if (before === null) {
      await tx.insert(terms).values({
        ...edit,
        academicYearId: year.id,
        number: params.number,
        schoolId: user.schoolId,
        createdBy: user.userId,
      });
    } else {
      await tx
        .update(terms)
        .set({ ...edit, archivedAt: null })
        .where(eq(terms.id, before.id));
    }
  });
}

/** Removing a term that isn't there changes nothing. Setting it again brings it back. */
export async function removeTerm(
  services: Services,
  user: AuthUser,
  params: { id: string; number: number },
) {
  await setupChange(services, user, async (tx) => {
    const year = await yearToChange(tx, user, params.id);
    await tx
      .update(terms)
      .set({ archivedAt: new Date() })
      .where(
        and(
          eq(terms.academicYearId, year.id),
          eq(terms.number, params.number),
          isNull(terms.archivedAt),
        ),
      );
  });
}
