import { z } from 'zod';
import { staffRoleSchema } from '../enums';
import { photoUrlSchema } from './common';

const classRefSchema = z.object({ id: z.uuid(), name: z.string() });

/** Who is signed in: what the app needs to draw the right home screen and menus. */
export const meSchema = z.object({
  userId: z.uuid(),
  displayName: z.string(),
  /** Signed in with a temporary password: the API allows nothing else until it is changed. */
  mustChangePassword: z.boolean(),
  roles: z.array(staffRoleSchema),
  school: z.object({ name: z.string(), shortName: z.string() }),
  /** Null for a login with no staff record. */
  staffId: z.uuid().nullable(),
  jobTitle: z.string().nullable(),
  photoUrl: photoUrlSchema,
  academicYearName: z.string().nullable(),
  formClasses: z.array(classRefSchema),
  taughtClasses: z.array(classRefSchema),
});
export type Me = z.infer<typeof meSchema>;

/** bcrypt, which stores the password, reads no more than 72 characters. */
const PASSWORD_MAX = 72;
export const PASSWORD_MIN = 8;

/**
 * `POST /me/password`. The old (temporary) password is asked for again, so a session left open on
 * another device can't be used to take over a login that was just reset.
 */
export const passwordChangeSchema = z
  .strictObject({
    currentPassword: z.string().min(1, 'Please enter the temporary password.').max(PASSWORD_MAX),
    newPassword: z
      .string()
      .min(PASSWORD_MIN, `Use at least ${PASSWORD_MIN} characters.`)
      .max(PASSWORD_MAX, `Use ${PASSWORD_MAX} characters at most.`),
  })
  .refine((value) => value.currentPassword !== value.newPassword, {
    path: ['newPassword'],
    message: 'Please choose a password different from the temporary one.',
  });
export type PasswordChange = z.infer<typeof passwordChangeSchema>;
export const doneSchema = z.object({ ok: z.literal(true) });

/** This year's classes the caller can see students in. */
export const classListResponseSchema = z.object({
  items: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      studentCount: z.number().int(),
      formTeacherName: z.string().nullable(),
      isMyFormClass: z.boolean(),
    }),
  ),
});
export type ClassListResponse = z.infer<typeof classListResponseSchema>;

/** Real counts for the home screen, limited to what the caller can see. */
export const homeSummarySchema = z.object({
  /** Null when the caller can't see students at all. */
  studentCount: z.number().int().nullable(),
  classCount: z.number().int().nullable(),
  myClasses: z.array(z.object({ id: z.uuid(), name: z.string(), studentCount: z.number().int() })),
});
export type HomeSummary = z.infer<typeof homeSummarySchema>;
