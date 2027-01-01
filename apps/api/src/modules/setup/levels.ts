import { schema, type Tx } from '@school-mgmt/db';
import type { LevelCreate, LevelEdit, LevelListResponse } from '@school-mgmt/shared';
import { and, eq, gte, inArray, isNull, sql } from 'drizzle-orm';
import type { AuthUser } from '../../access';
import { notFound } from '../../plugins/errors';
import type { Services } from '../../services';
import { alreadyExists, conflict, inUse, sameText, setupChange } from './change';
import * as repo from './repo';
import { currentYearStart } from './years';

const { academicYears, classes, levels } = schema;

const NO_LEVEL = 'We could not find this level.';

/** What a class is called: its level, then its letter if it has one. */
export const classNameFor = (levelName: string, stream: string | null) =>
  `${levelName}${stream ?? ''}`;

export async function listLevels(services: Services, user: AuthUser): Promise<LevelListResponse> {
  const [rows, classCounts] = await Promise.all([
    repo.listLevels(services.db, user),
    repo.countClasses(services.db, user, 'levelId'),
  ]);
  return {
    items: rows.map((level) => ({
      ...level,
      classCount: classCounts.get(level.id) ?? 0,
    })),
  };
}

async function checkAgainstOthers(tx: Tx, user: AuthUser, level: LevelEdit & { id: string }) {
  for (const other of await repo.listLevels(tx, user)) {
    if (other.id === level.id) continue;
    if (sameText(other.name, level.name)) throw alreadyExists(`${level.name} already exists.`);
    if (sameText(other.code, level.code)) {
      throw alreadyExists(`${other.name} already has the short name ${other.code}.`);
    }
  }
}

/** One after the last level. */
async function nextPlace(tx: Tx, user: AuthUser): Promise<number> {
  return ((await repo.listLevels(tx, user)).at(-1)?.sortOrder ?? -1) + 1;
}

export async function createLevel(services: Services, user: AuthUser, input: LevelCreate) {
  await setupChange(services, user, async (tx) => {
    if ((await repo.findAnyLevel(tx, { schoolId: user.schoolId, id: input.id })) !== null) return;
    await checkAgainstOthers(tx, user, input);
    await tx.insert(levels).values({
      ...input,
      sortOrder: await nextPlace(tx, user),
      schoolId: user.schoolId,
      createdBy: user.userId,
    });
  });
}

export async function editLevel(
  services: Services,
  user: AuthUser,
  id: string,
  edit: LevelEdit,
  today: string,
) {
  await setupChange(services, user, async (tx) => {
    const level = await repo.findAnyLevel(tx, { schoolId: user.schoolId, id });
    if (level === null || level.archivedAt !== null) throw notFound(NO_LEVEL);
    await checkAgainstOthers(tx, user, { id, ...edit });
    await tx.update(levels).set(edit).where(eq(levels.id, id));
    if (edit.name === level.name) return;
    // Classes are named after their level. Past years keep the names they had.
    const from = await currentYearStart(tx, user.schoolId, today);
    await tx
      .update(classes)
      .set({ name: sql`${edit.name}::text || coalesce(${classes.stream}, '')` })
      .where(
        and(
          eq(classes.levelId, id),
          inArray(
            classes.academicYearId,
            tx
              .select({ id: academicYears.id })
              .from(academicYears)
              .where(
                and(eq(academicYears.schoolId, user.schoolId), gte(academicYears.startsOn, from)),
              ),
          ),
        ),
      );
  });
}

export async function orderLevels(services: Services, user: AuthUser, ids: string[]) {
  await setupChange(services, user, async (tx) => {
    const current = await repo.listLevels(tx, user);
    const wanted = new Set(ids);
    if (
      wanted.size !== ids.length ||
      ids.length !== current.length ||
      !current.every((level) => wanted.has(level.id))
    ) {
      throw conflict('levels_changed', 'The levels have changed. Please try again.');
    }
    // Two levels can never share a place, even for a moment, so move them all out of the way.
    await tx
      .update(levels)
      .set({ sortOrder: sql`-${levels.sortOrder} - 1` })
      .where(and(eq(levels.schoolId, user.schoolId), isNull(levels.archivedAt)));
    for (const [place, id] of ids.entries()) {
      await tx.update(levels).set({ sortOrder: place }).where(eq(levels.id, id));
    }
  });
}

export async function archiveLevel(services: Services, user: AuthUser, id: string) {
  await setupChange(services, user, async (tx) => {
    const level = await repo.findAnyLevel(tx, { schoolId: user.schoolId, id });
    if (level === null) throw notFound(NO_LEVEL);
    if (level.archivedAt !== null) return;
    if (((await repo.countClasses(tx, user, 'levelId')).get(id) ?? 0) > 0) {
      throw inUse(`${level.name} has classes, so it can’t be removed.`);
    }
    await tx.update(levels).set({ archivedAt: new Date() }).where(eq(levels.id, id));
  });
}

export async function restoreLevel(services: Services, user: AuthUser, id: string) {
  await setupChange(services, user, async (tx) => {
    const level = await repo.findAnyLevel(tx, { schoolId: user.schoolId, id });
    if (level === null) throw notFound(NO_LEVEL);
    if (level.archivedAt === null) return;
    await checkAgainstOthers(tx, user, level);
    const taken = (await repo.listLevels(tx, user)).some(
      (other) => other.sortOrder === level.sortOrder,
    );
    await tx
      .update(levels)
      .set({
        archivedAt: null,
        sortOrder: taken ? await nextPlace(tx, user) : level.sortOrder,
      })
      .where(eq(levels.id, id));
  });
}
