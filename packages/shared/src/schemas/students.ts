import { z } from 'zod';
import {
  enrolmentStatusSchema,
  relationshipSchema,
  religionSchema,
  sexSchema,
  STUDENT_STATUSES,
  studentStatusSchema,
} from '../enums';
import {
  dateOnlySchema,
  optionalTextSchema,
  photoUrlSchema,
  paginationBodySchema,
  paginationQuerySchema,
  personNameSchema,
  searchTextSchema,
  timestampSchema,
} from './common';

/** Defaults to current students; `any` includes former ones. */
const statusFilterSchema = z.enum([...STUDENT_STATUSES, 'any']).default('active');
/** Only students in this class (a class belongs to one academic year). */
const classFilterSchema = z.uuid().optional();

/** `GET /students`: filters are ids and fixed values only, safe in a URL. */
export const studentListQuerySchema = paginationQuerySchema.extend({
  status: statusFilterSchema,
  includeArchived: z.stringbool().default(false),
  classId: classFilterSchema,
});
export type StudentListQuery = z.infer<typeof studentListQuerySchema>;

/** `POST /students/search`: the same filters plus the search text, in the body. */
export const studentSearchSchema = paginationBodySchema.extend({
  /** Name (every word must match), admission number, or a guardian's phone in any format. */
  q: searchTextSchema,
  status: statusFilterSchema,
  includeArchived: z.boolean().default(false),
  classId: classFilterSchema,
});
export type StudentSearch = z.infer<typeof studentSearchSchema>;

export const studentSummarySchema = z.object({
  id: z.uuid(),
  admissionNumber: z.string(),
  surname: z.string(),
  firstName: z.string(),
  otherNames: z.string().nullable(),
  sex: sexSchema,
  status: studentStatusSchema,
  /** This year's class, or null when the student isn't enrolled this year. */
  className: z.string().nullable(),
  isBoarder: z.boolean(),
  photoUrl: photoUrlSchema,
});
export type StudentSummary = z.infer<typeof studentSummarySchema>;

export const studentListResponseSchema = z.object({
  items: z.array(studentSummarySchema),
  page: z.number().int(),
  pageSize: z.number().int(),
  total: z.number().int(),
});
export type StudentListResponse = z.infer<typeof studentListResponseSchema>;

export const studentGuardianLinkSchema = z.object({
  linkId: z.uuid(),
  photoUrl: photoUrlSchema,
  guardianId: z.uuid(),
  surname: z.string(),
  firstName: z.string(),
  otherNames: z.string().nullable(),
  relationship: relationshipSchema,
  isMainContact: z.boolean(),
  primaryPhone: z.string(),
  whatsappPhone: z.string(),
  whatsappOptIn: z.boolean(),
});
export type StudentGuardianLink = z.infer<typeof studentGuardianLinkSchema>;

export const medicalNoteSchema = z.object({
  id: z.uuid(),
  note: z.string(),
  createdAt: timestampSchema,
});
export type MedicalNote = z.infer<typeof medicalNoteSchema>;

/** Another child in the same family. */
export const siblingSchema = z.object({
  studentId: z.uuid(),
  admissionNumber: z.string(),
  surname: z.string(),
  firstName: z.string(),
  status: studentStatusSchema,
  className: z.string().nullable(),
  photoUrl: photoUrlSchema,
});
export type Sibling = z.infer<typeof siblingSchema>;

export const studentDetailSchema = z.object({
  id: z.uuid(),
  admissionNumber: z.string(),
  surname: z.string(),
  firstName: z.string(),
  otherNames: z.string().nullable(),
  sex: sexSchema,
  /** Null when the school doesn't have it yet (paper records have gaps). */
  dateOfBirth: dateOnlySchema.nullable(),
  admittedOn: dateOnlySchema.nullable(),
  status: studentStatusSchema,
  religion: religionSchema.nullable(),
  ghanaCardNumber: z.string().nullable(),
  nhisNumber: z.string().nullable(),
  archivedAt: timestampSchema.nullable(),
  photoUrl: photoUrlSchema,
  family: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  /** Only the brothers and sisters the caller is allowed to see. */
  siblings: z.array(siblingSchema),
  currentEnrolment: z
    .object({
      classId: z.uuid(),
      className: z.string(),
      academicYearName: z.string(),
      status: enrolmentStatusSchema,
      isBoarder: z.boolean(),
    })
    .nullable(),
  /** Left out when the caller may not see guardians. */
  guardians: z.array(studentGuardianLinkSchema).optional(),
  /** Left out when the caller may not see medical notes. */
  medicalNotes: z.array(medicalNoteSchema).optional(),
});
export type StudentDetail = z.infer<typeof studentDetailSchema>;

/**
 * Fields the office can correct. The two dates can be filled in or changed, but not blanked.
 * Admission number (server-assigned), status (changes with
 * enrolment) and photo (its own endpoint) are not edited here.
 */
export const studentEditSchema = z
  .strictObject({
    surname: personNameSchema,
    firstName: personNameSchema,
    otherNames: optionalTextSchema(100),
    sex: sexSchema,
    dateOfBirth: dateOnlySchema,
    admittedOn: dateOnlySchema,
    religion: religionSchema.nullable(),
    ghanaCardNumber: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^GHA-\d{9}-\d$/, 'A Ghana Card number looks like GHA-123456789-0.')
      .nullable(),
    nhisNumber: optionalTextSchema(30),
  })
  .partial()
  .refine((body) => Object.keys(body).length > 0, { message: 'Nothing to change.' });
export type StudentEdit = z.infer<typeof studentEditSchema>;

/** A new medical note. The id comes from the device, so a retried save adds it only once. */
export const medicalNoteCreateSchema = z.strictObject({
  id: z.uuid(),
  note: z.string().trim().min(1, 'Please write the note.').max(1000, 'This is too long.'),
});
export type MedicalNoteCreate = z.infer<typeof medicalNoteCreateSchema>;
