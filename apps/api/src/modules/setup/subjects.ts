import { schema, type Tx } from '@school-mgmt/db';
import type { SubjectCreate, SubjectEdit, SubjectListResponse } from '@school-mgmt/shared';
import { eq } from 'drizzle-orm';
import type { AuthUser } from '../../access';
import { notFound } from '../../plugins/errors';
import type { Services } from '../../services';
import { alreadyExists, inUse, sameText, setupChange } from './change';
import * as repo from './repo';
import { currentYearStart } from './years';

const { subjects } = schema;

const NO_SUBJECT = 'We could not find this subject.';

export async function listSubjects(
  services: Services,
  user: AuthUser,
  today: string,
): Promise<SubjectListResponse> {
  const { db } = services;
  const from = await currentYearStart(db, user.schoolId, today);
  const [rows, classCounts] = await Promise.all([
    repo.listSubjects(db, user),
    repo.countSubjectClasses(db, { schoolId: user.schoolId, from }),
  ]);
  return { items: rows.map((row) => ({ ...row, classCount: classCounts.get(row.id) ?? 0 })) };
}

async function checkAgainstOthers(tx: Tx, user: AuthUser, subject: SubjectEdit & { id: string }) {
  for (const other of await repo.listSubjects(tx, user)) {
    if (other.id === subject.id) continue;
    if (sameText(other.name, subject.name)) throw alreadyExists(`${subject.name} already exists.`);
    if (sameText(other.code, subject.code)) {
      throw alreadyExists(`${other.name} already has the short name ${other.code}.`);
    }
  }
}

export async function createSubject(services: Services, user: AuthUser, input: SubjectCreate) {
  await setupChange(services, user, async (tx) => {
    if ((await repo.findAnySubject(tx, { schoolId: user.schoolId, id: input.id })) !== null) return;
    await checkAgainstOthers(tx, user, input);
    await tx.insert(subjects).values({ ...input, schoolId: user.schoolId, createdBy: user.userId });
  });
}

export async function editSubject(
  services: Services,
  user: AuthUser,
  id: string,
  edit: SubjectEdit,
) {
  await setupChange(services, user, async (tx) => {
    const subject = await repo.findAnySubject(tx, { schoolId: user.schoolId, id });
    if (subject === null || subject.archivedAt !== null) throw notFound(NO_SUBJECT);
    await checkAgainstOthers(tx, user, { id, ...edit });
    await tx.update(subjects).set(edit).where(eq(subjects.id, id));
  });
}

export async function archiveSubject(
  services: Services,
  user: AuthUser,
  id: string,
  today: string,
) {
  await setupChange(services, user, async (tx) => {
    const subject = await repo.findAnySubject(tx, { schoolId: user.schoolId, id });
    if (subject === null) throw notFound(NO_SUBJECT);
    if (subject.archivedAt !== null) return;
    const from = await currentYearStart(tx, user.schoolId, today);
    const inClasses = await repo.countSubjectClasses(tx, { schoolId: user.schoolId, from });
    if ((inClasses.get(id) ?? 0) > 0) {
      throw inUse(`Some classes still take ${subject.name}. Take it off those classes first.`);
    }
    await tx.update(subjects).set({ archivedAt: new Date() }).where(eq(subjects.id, id));
  });
}

export async function restoreSubject(services: Services, user: AuthUser, id: string) {
  await setupChange(services, user, async (tx) => {
    const subject = await repo.findAnySubject(tx, { schoolId: user.schoolId, id });
    if (subject === null) throw notFound(NO_SUBJECT);
    if (subject.archivedAt === null) return;
    await checkAgainstOthers(tx, user, subject);
    await tx.update(subjects).set({ archivedAt: null }).where(eq(subjects.id, id));
  });
}
