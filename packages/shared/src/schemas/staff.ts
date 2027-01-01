import { z } from 'zod';
import { employmentTypeSchema, givenRoleSchema, staffRoleSchema } from '../enums';
import {
  ghanaPhoneInputSchema,
  optionalTextSchema,
  personNameSchema,
  photoUrlSchema,
} from './common';

export const staffSummarySchema = z.object({
  id: z.uuid(),
  surname: z.string(),
  firstName: z.string(),
  jobTitle: z.string(),
  photoUrl: photoUrlSchema,
});
export type StaffSummary = z.infer<typeof staffSummarySchema>;

/** A school has few staff (54), so the list comes in one piece. */
export const staffListResponseSchema = z.object({ items: z.array(staffSummarySchema) });
export type StaffListResponse = z.infer<typeof staffListResponseSchema>;

/** A staff member's login, for those who manage accounts. */
export const staffLoginSchema = z.object({
  status: z.enum(['none', 'on', 'off']),
  roles: z.array(staffRoleSchema),
  /** Still to sign in with the temporary password and choose their own. */
  mustChangePassword: z.boolean(),
  /** Why the caller may not change this login (see `loginBlock`), or null when they may. */
  block: z.enum(['self', 'top_role']).nullable(),
});
export type StaffLogin = z.infer<typeof staffLoginSchema>;

export const staffDetailSchema = staffSummarySchema.extend({
  otherNames: z.string().nullable(),
  employmentType: employmentTypeSchema,
  phone: z.string().nullable(),
  email: z.string().nullable(),
  /** Null for callers who don't manage accounts. */
  login: staffLoginSchema.nullable(),
});
export type StaffDetail = z.infer<typeof staffDetailSchema>;

const staffFields = {
  surname: personNameSchema,
  firstName: personNameSchema,
  otherNames: optionalTextSchema(100),
  jobTitle: personNameSchema,
  employmentType: employmentTypeSchema,
  phone: ghanaPhoneInputSchema.nullable(),
  /** Also what they sign in with, if they have a login. */
  email: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email('Please enter a valid email address.').max(254))
    .nullable(),
};
export const staffEditSchema = z.strictObject(staffFields);
export type StaffEdit = z.infer<typeof staffEditSchema>;
export const staffCreateSchema = z.strictObject({ id: z.uuid(), ...staffFields });
export type StaffCreate = z.infer<typeof staffCreateSchema>;

/** The roles given by hand. Teacher roles come from the classes, so they aren't listed here. */
export const staffRolesSchema = z.strictObject({
  roles: z.array(givenRoleSchema).max(6),
});
export type StaffRoles = z.infer<typeof staffRolesSchema>;

/** Shown once, to pass on to the person. Never stored or logged. */
export const temporaryPasswordSchema = z.object({
  staff: staffDetailSchema,
  temporaryPassword: z.string(),
});
export type TemporaryPassword = z.infer<typeof temporaryPasswordSchema>;
