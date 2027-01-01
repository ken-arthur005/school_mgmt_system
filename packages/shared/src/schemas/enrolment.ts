import { z } from 'zod';
import { leavingReasonSchema, sexSchema, studentStatusSchema } from '../enums';
import { dateOnlySchema, optionalTextSchema, personNameSchema } from './common';
import { guardianLinkCreateSchema } from './links';

/** JHS 3 boards, unless the office says otherwise for a student. */
export const usuallyBoards = (className: string): boolean => /^JHS 3/.test(className);

/**
 * `POST /students`: a new student, their place in one of this year's classes and their first
 * guardian, saved together. The admission number comes from the server.
 */
export const studentCreateSchema = z
  .strictObject({
    /** From the device, so a retried save adds the student only once. */
    id: z.uuid(),
    surname: personNameSchema,
    firstName: personNameSchema,
    otherNames: optionalTextSchema(100),
    sex: sexSchema,
    /** Null when it isn't known yet. */
    dateOfBirth: dateOnlySchema.nullable(),
    admittedOn: dateOnlySchema.nullable(),
    classId: z.uuid(),
    isBoarder: z.boolean(),
    /** A student's first guardian is always the main contact. */
    guardian: guardianLinkCreateSchema.omit({ isMainContact: true }),
    /** Set after the user has seen that a student with this name is already on file. */
    confirmNew: z.boolean().default(false),
  })
  .refine(
    ({ dateOfBirth, admittedOn }) =>
      dateOfBirth === null || admittedOn === null || dateOfBirth < admittedOn,
    { path: ['dateOfBirth'], message: 'Must be before the admission date.' },
  );
export type StudentCreate = z.infer<typeof studentCreateSchema>;

/** `details` of a 409 `possible_duplicate_student`: who already has that name. */
export const sameNameStudentsSchema = z.object({
  matches: z.array(
    z.object({
      id: z.uuid(),
      admissionNumber: z.string(),
      surname: z.string(),
      firstName: z.string(),
      otherNames: z.string().nullable(),
      dateOfBirth: dateOnlySchema.nullable(),
      status: studentStatusSchema,
      className: z.string().nullable(),
    }),
  ),
});
export type SameNameStudent = z.infer<typeof sameNameStudentsSchema>['matches'][number];

/** `PUT /students/:id/class`: their class this year, and whether they board. */
export const classPlaceSchema = z.strictObject({ classId: z.uuid(), isBoarder: z.boolean() });
export type ClassPlace = z.infer<typeof classPlaceSchema>;

/** `POST /students/:id/left` */
export const studentLeftSchema = z.strictObject({
  reason: leavingReasonSchema,
  leftOn: dateOnlySchema,
});
export type StudentLeft = z.infer<typeof studentLeftSchema>;
