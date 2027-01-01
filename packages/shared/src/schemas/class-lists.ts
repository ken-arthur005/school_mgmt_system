import { z } from 'zod';
import { classListResultSchema } from '../enums';

/** What a class teacher says is wrong with their class list. */
export const classListNoteSchema = z
  .string()
  .trim()
  .min(1, 'Please say what is wrong.')
  .max(500, 'This is too long.');

/** The students the teacher saw: a SHA-256 of `idFingerprintText`, as 64 hex characters. */
const studentsFingerprintSchema = z.string().regex(/^[0-9a-f]{64}$/);

/**
 * A class teacher's word on their class list (the `class_list_check` change in `/sync/upload`).
 * The server refuses it if the class no longer holds the students they saw.
 */
export const classListCheckSchema = z.discriminatedUnion('result', [
  z.strictObject({
    result: z.literal(classListResultSchema.enum.confirmed),
    studentsFingerprint: studentsFingerprintSchema,
  }),
  z.strictObject({
    result: z.literal(classListResultSchema.enum.problem),
    note: classListNoteSchema,
    studentsFingerprint: studentsFingerprintSchema,
  }),
]);
export type ClassListCheck = z.infer<typeof classListCheckSchema>;

/** The server's refusal when the list changed after the teacher looked at it. */
export const CLASS_LIST_CHANGED = 'class_list_changed';
