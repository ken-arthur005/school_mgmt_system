import { CLASS_LIST_CHANGED, type ClassListCheck } from '@school-mgmt/shared';
import { type AuthUser, studentReach } from '../../access';
import { forbidden } from '../../plugins/errors';
import type { Services } from '../../services';
import { alreadyExists, conflict, setupChange } from '../setup/change';
import { idFingerprint } from '../sync/fingerprint';
import * as repo from './repo';

/**
 * Saves a class teacher's word on their own class's list (sent through `/sync/upload`, possibly
 * hours after they looked). Refused if the class no longer holds the students they saw. Waits its
 * turn with changes to who is in which class, so the list can't change while it is being saved.
 */
export async function saveClassListCheck(
  services: Services,
  user: AuthUser,
  { id, classId, check }: { id: string; classId: string; check: ClassListCheck },
): Promise<void> {
  const reach = studentReach(user, 'class_lists.confirm');
  if (reach === null || (reach.kind === 'limited' && !reach.classIds.includes(classId))) {
    throw forbidden('You are not the class teacher of this class.');
  }
  await setupChange(services, user, async (tx) => {
    const saved = await repo.findCheck(tx, id);
    if (saved !== null) {
      // Sent twice over a weak connection: it counted the first time.
      if (saved.classId === classId && saved.createdBy === user.userId) return;
      throw alreadyExists('This check could not be saved. Please check the list again.');
    }
    const now = await repo.studentIdsIn(tx, { schoolId: user.schoolId, classId });
    if (idFingerprint(now) !== check.studentsFingerprint) {
      throw conflict(CLASS_LIST_CHANGED, 'This list has changed. Please check it again.');
    }
    await repo.insertCheck(tx, {
      id,
      schoolId: user.schoolId,
      createdBy: user.userId,
      classId,
      result: check.result,
      note: check.result === 'problem' ? check.note : null,
      studentsFingerprint: check.studentsFingerprint,
    });
  });
}
