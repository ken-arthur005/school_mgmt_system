import { can, type ClassListResult } from '@school-mgmt/shared';
import { useMutation } from '@tanstack/react-query';
import { useMe } from '@/features/me/hooks';
import { idFingerprint, queueClassListCheck } from '@/lib/sync/apply';
import { localDb } from '@/lib/sync/db';
import { requestSync } from '@/lib/sync/engine';
import { useLocal } from '@/lib/sync/use-local';
import { type ClassListProgress, classListProgress } from '@/lib/sync/views';

/** Where every class list this person can see stands. */
export const useListProgress = () => useLocal(classListProgress, []);

/** Whether someone checks this list themselves, only sees how it stands, or neither. */
export function useListRole(classId: string): 'teacher' | 'office' | null {
  const me = useMe().data;
  if (me === undefined) return null;
  if (can(me.roles, 'class_lists.confirm') && me.formClasses.some((row) => row.id === classId)) {
    return 'teacher';
  }
  return can(me.roles, 'classes.manage') ? 'office' : null;
}

/** The signed-in teacher's own classes whose list they haven't checked as it is now. */
export function useListsToCheck(): string[] {
  const me = useMe().data;
  const progress = useListProgress().data;
  if (me === undefined || progress === undefined || !can(me.roles, 'class_lists.confirm')) {
    return [];
  }
  return progress
    .filter(
      (row) =>
        row.studentCount > 0 &&
        (row.state.status === 'waiting' || row.state.status === 'changed') &&
        me.formClasses.some((mine) => mine.id === row.id),
    )
    .map((row) => row.id);
}

/**
 * The teacher's word on the students on their screen. Works offline: saved on this device at
 * once, then sent by sync. The server refuses it if the class has changed meanwhile.
 */
export const useCheckList = (list: Pick<ClassListProgress, 'id' | 'studentIds'>) =>
  useMutation({
    mutationFn: async (
      word:
        | { result: Extract<ClassListResult, 'confirmed'> }
        | { result: Extract<ClassListResult, 'problem'>; note: string },
    ) => {
      const studentsFingerprint = await idFingerprint(list.studentIds);
      await queueClassListCheck(localDb, list.id, { ...word, studentsFingerprint });
      requestSync();
    },
    networkMode: 'always',
  });
