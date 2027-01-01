import {
  type ClassCreate,
  type ClassEdit,
  type ClassTeachers,
  type LevelCreate,
  type LevelEdit,
  levelListResponseSchema,
  type LevelSubjects,
  setupClassDetailSchema,
  setupClassesResponseSchema,
  type SubjectCreate,
  type SubjectEdit,
  subjectListResponseSchema,
  type TermEdit,
  type YearCreate,
  type YearEdit,
  yearListResponseSchema,
} from '@school-mgmt/shared';
import { useQuery } from '@tanstack/react-query';
import type { z } from 'zod';
import { api } from '@/lib/api';
import { useSave } from '@/lib/use-save';

// Setup isn't kept on the device: these screens need the internet.

const YEARS = ['setup', 'years'];
const LEVELS = ['setup', 'levels'];
const SUBJECTS = ['setup', 'subjects'];
const classesOf = (yearId: string) => ['setup', 'classes', yearId];
const classKey = (id: string) => ['setup', 'class', id];

export const useYears = () =>
  useQuery({
    queryKey: YEARS,
    queryFn: ({ signal }) => api('/setup/years', yearListResponseSchema, { signal }),
  });

export const useLevels = () =>
  useQuery({
    queryKey: LEVELS,
    queryFn: ({ signal }) => api('/setup/levels', levelListResponseSchema, { signal }),
  });

export const useSubjects = () =>
  useQuery({
    queryKey: SUBJECTS,
    queryFn: ({ signal }) => api('/setup/subjects', subjectListResponseSchema, { signal }),
  });

export const useSetupClasses = (yearId: string) =>
  useQuery({
    queryKey: classesOf(yearId),
    queryFn: ({ signal }) =>
      api(`/setup/classes?yearId=${yearId}`, setupClassesResponseSchema, { signal }),
  });

export const useSetupClass = (id: string) =>
  useQuery({
    queryKey: classKey(id),
    queryFn: ({ signal }) => api(`/setup/classes/${id}`, setupClassDetailSchema, { signal }),
  });

interface Call {
  method: 'POST' | 'PATCH' | 'PUT';
  path: string;
  body?: unknown;
}

/** One kind of change. The API answers with the fresh list (or class), which goes on screen. */
function useSetupChange<Input, T extends z.ZodType>(
  schema: T,
  key: (result: z.output<T>) => readonly unknown[],
  call: (input: Input) => Call,
) {
  return useSave((input: Input) => {
    const { path, ...options } = call(input);
    return api(path, schema, options);
  }, key);
}

/** Taking something away, or putting it back ("Undo"). */
interface Removal {
  id: string;
  putBack?: boolean;
}
const removal =
  (list: string) =>
  (input: Removal): Call => ({
    method: 'POST',
    path: `/setup/${list}/${input.id}/${input.putBack === true ? 'restore' : 'archive'}`,
  });

/** Adding something new (its id is made here) or changing something that exists. */
type Saved<Create extends { id: string }, Edit> =
  { kind: 'add'; value: Create } | { kind: 'edit'; id: string; value: Edit };
const addOrEdit =
  (list: string) =>
  (input: Saved<{ id: string }, unknown>): Call =>
    input.kind === 'add'
      ? { method: 'POST', path: `/setup/${list}`, body: input.value }
      : { method: 'PATCH', path: `/setup/${list}/${input.id}`, body: input.value };

export const useSaveYear = () =>
  useSetupChange<Saved<YearCreate, YearEdit>, typeof yearListResponseSchema>(
    yearListResponseSchema,
    () => YEARS,
    addOrEdit('years'),
  );
export const useRemoveYear = () =>
  useSetupChange(yearListResponseSchema, () => YEARS, removal('years'));

export const useSetTerm = (yearId: string) =>
  useSetupChange(
    yearListResponseSchema,
    () => YEARS,
    (input: { number: number; term: TermEdit }) => ({
      method: 'PUT',
      path: `/setup/years/${yearId}/terms/${input.number}`,
      body: input.term,
    }),
  );

export const useSaveLevel = () =>
  useSetupChange<Saved<LevelCreate, LevelEdit>, typeof levelListResponseSchema>(
    levelListResponseSchema,
    () => LEVELS,
    addOrEdit('levels'),
  );
export const useRemoveLevel = () =>
  useSetupChange(levelListResponseSchema, () => LEVELS, removal('levels'));
export const useOrderLevels = () =>
  useSetupChange(
    levelListResponseSchema,
    () => LEVELS,
    (ids: string[]) => ({ method: 'PUT', path: '/setup/levels/order', body: { ids } }),
  );

export const useSaveSubject = () =>
  useSetupChange<Saved<SubjectCreate, SubjectEdit>, typeof subjectListResponseSchema>(
    subjectListResponseSchema,
    () => SUBJECTS,
    addOrEdit('subjects'),
  );
export const useRemoveSubject = () =>
  useSetupChange(subjectListResponseSchema, () => SUBJECTS, removal('subjects'));

export const useSaveClass = () =>
  useSetupChange<Saved<ClassCreate, ClassEdit>, typeof setupClassesResponseSchema>(
    setupClassesResponseSchema,
    (result) => classesOf(result.year.id),
    addOrEdit('classes'),
  );
export const useRemoveClass = () =>
  useSetupChange(
    setupClassesResponseSchema,
    (result) => classesOf(result.year.id),
    removal('classes'),
  );
export const useSetLevelSubjects = (levelId: string) =>
  useSetupChange(
    setupClassesResponseSchema,
    (result) => classesOf(result.year.id),
    (body: LevelSubjects) => ({ method: 'PUT', path: `/setup/levels/${levelId}/subjects`, body }),
  );

export const useSetFormTeacher = (classId: string) =>
  useSetupChange(
    setupClassDetailSchema,
    () => classKey(classId),
    (staffId: string | null) => ({
      method: 'PUT',
      path: `/setup/classes/${classId}/form-teacher`,
      body: { staffId },
    }),
  );
export const useSetTeachers = (classId: string) =>
  useSetupChange(
    setupClassDetailSchema,
    () => classKey(classId),
    (subjects: ClassTeachers['subjects']) => ({
      method: 'PUT',
      path: `/setup/classes/${classId}/teachers`,
      body: { subjects },
    }),
  );
