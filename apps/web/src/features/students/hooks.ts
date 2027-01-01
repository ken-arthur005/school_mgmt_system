import {
  type ClassPlace,
  type guardianLinkCreateSchema,
  type GuardianLinkEdit,
  type MedicalNoteCreate,
  type SiblingAdd,
  type studentCreateSchema,
  type StudentDetail,
  studentDetailSchema,
  type StudentEdit,
  type StudentLeft,
} from '@school-mgmt/shared';
import type { z } from 'zod';
import { api } from '@/lib/api';
import { useLocal } from '@/lib/sync/use-local';
import { classStudents, searchStudents, studentDetail } from '@/lib/sync/views';
import { useSave } from '@/lib/use-save';

// Reads come from the copy on this device, so they work without internet. Changes other than
// guardian contact details still go straight to the API and need a connection.

const NOT_LEFT = { includeLeft: false };

export const useStudent = (id: string) =>
  useLocal((db, photos) => studentDetail(db, id, photos), [id], 'This student');

/** Search by name, admission number or a guardian's phone. Waits for something to search for. */
export const useStudentSearch = (q: string, options: { includeLeft: boolean } = NOT_LEFT) =>
  useLocal(
    (db, photos) =>
      q === '' ? Promise.resolve(undefined) : searchStudents(db, q, photos, options),
    [q, options.includeLeft],
  );

/** A whole class list (the largest class has well under 100 students). */
export const useClassStudents = (classId: string) =>
  useLocal((db, photos) => classStudents(db, classId, photos), [classId]);

/** A change to one student that answers with their updated profile. */
function useStudentChange<Input>(
  path: (input: Input) => string,
  method: 'POST' | 'PATCH' | 'PUT',
  body: (input: Input) => unknown,
) {
  return useSave(
    (input: Input) => api(path(input), studentDetailSchema, { method, body: body(input) }),
    (student: StudentDetail) => ['student', student.id],
  );
}

export const useEditStudent = (id: string) =>
  useStudentChange<StudentEdit>(
    () => `/students/${id}`,
    'PATCH',
    (changes) => changes,
  );

export const useAddMedicalNote = (studentId: string) =>
  useStudentChange<MedicalNoteCreate>(
    () => `/students/${studentId}/medical-notes`,
    'POST',
    (note) => note,
  );

export const useArchiveMedicalNote = () =>
  useStudentChange<{ noteId: string; undo?: boolean }>(
    ({ noteId, undo }) => `/medical-notes/${noteId}/${undo ? 'restore' : 'archive'}`,
    'POST',
    () => undefined,
  );

export const useAddGuardianLink = (studentId: string) =>
  useStudentChange<z.input<typeof guardianLinkCreateSchema>>(
    () => `/students/${studentId}/guardians`,
    'POST',
    (link) => link,
  );

export const useEditGuardianLink = () =>
  useStudentChange<{ linkId: string; changes: GuardianLinkEdit }>(
    ({ linkId }) => `/student-guardians/${linkId}`,
    'PATCH',
    ({ changes }) => changes,
  );

export const useRemoveGuardianLink = () =>
  useStudentChange<{ linkId: string; undo?: boolean }>(
    ({ linkId, undo }) => `/student-guardians/${linkId}/${undo ? 'restore' : 'archive'}`,
    'POST',
    () => undefined,
  );

export const useAddSibling = (studentId: string) =>
  useStudentChange<SiblingAdd>(
    () => `/students/${studentId}/siblings`,
    'POST',
    (sibling) => sibling,
  );

/** A new student, their class and first guardian, in one save. */
export const useAddStudent = () =>
  useStudentChange<z.input<typeof studentCreateSchema>>(
    () => '/students',
    'POST',
    (student) => student,
  );

export const useSetClass = (studentId: string) =>
  useStudentChange<ClassPlace>(
    () => `/students/${studentId}/class`,
    'PUT',
    (place) => place,
  );

export const useMarkAsLeft = (studentId: string) =>
  useStudentChange<StudentLeft>(
    () => `/students/${studentId}/left`,
    'POST',
    (left) => left,
  );

export const useBringBack = (studentId: string) =>
  useStudentChange<undefined>(
    () => `/students/${studentId}/return`,
    'POST',
    () => undefined,
  );
