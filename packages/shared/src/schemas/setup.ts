import { z } from 'zod';
import { electiveGroupSchema, levelStageSchema } from '../enums';
import { dateOnlySchema, personNameSchema } from './common';

/* School setup: academic years, terms, levels, subjects, classes and who teaches what. */

const DATES_ORDER = 'The last day must come after the first day.';

/** A date chosen on a form. */
const dateInputSchema = z.iso.date('Please choose a date.');

/** A short code such as B4 or MATH. Typed in any case, stored in capitals. */
const codeSchema = z
  .string()
  .trim()
  .transform((value) => value.toUpperCase())
  .pipe(
    z
      .string()
      .min(1, 'Please fill this in.')
      .max(8, 'Use 8 letters or numbers at most.')
      .regex(/^[A-Z0-9]*$/, 'Use letters and numbers only, e.g. B4.'),
  );

// --- Years and terms ---------------------------------------------------------------------------

const yearFields = {
  name: z
    .string()
    .trim()
    .regex(/^\d{4}\/\d{4}$/, 'Write it like 2026/2027.'),
  startsOn: dateInputSchema,
  endsOn: dateInputSchema,
};
const inOrder = (value: { startsOn: string; endsOn: string }) => value.endsOn > value.startsOn;

/** The whole year each time: its dates only make sense together. */
export const yearEditSchema = z
  .strictObject(yearFields)
  .refine(inOrder, { path: ['endsOn'], message: DATES_ORDER });
export type YearEdit = z.infer<typeof yearEditSchema>;

export const yearCreateSchema = z
  .strictObject({ id: z.uuid(), ...yearFields })
  .refine(inOrder, { path: ['endsOn'], message: DATES_ORDER });
export type YearCreate = z.infer<typeof yearCreateSchema>;

export const TERM_NUMBERS = [1, 2, 3] as const;

export const termParamsSchema = z.object({
  id: z.uuid(),
  number: z.coerce.number().int().min(1).max(3),
});

/** Sets one term of a year, whether or not it was there before. */
export const termEditSchema = z
  .strictObject({
    startsOn: dateInputSchema,
    endsOn: dateInputSchema,
    midTermBreakStartsOn: dateInputSchema.nullable(),
    midTermBreakEndsOn: dateInputSchema.nullable(),
  })
  .superRefine((term, ctx) => {
    const problem = (path: string, message: string) => {
      ctx.addIssue({ code: 'custom', path: [path], message });
    };
    if (!inOrder(term)) problem('endsOn', DATES_ORDER);
    const { midTermBreakStartsOn: from, midTermBreakEndsOn: to } = term;
    if (from === null && to === null) return;
    if (from === null) problem('midTermBreakStartsOn', 'Please fill in both break dates.');
    else if (to === null) problem('midTermBreakEndsOn', 'Please fill in both break dates.');
    else if (to < from) {
      problem('midTermBreakEndsOn', 'The break must end on or after the day it starts.');
    } else if (from < term.startsOn || to > term.endsOn) {
      problem('midTermBreakStartsOn', 'The break must be inside the term.');
    }
  });
export type TermEdit = z.infer<typeof termEditSchema>;

const termSchema = z.object({
  id: z.uuid(),
  number: z.number().int(),
  startsOn: dateOnlySchema,
  endsOn: dateOnlySchema,
  midTermBreakStartsOn: dateOnlySchema.nullable(),
  midTermBreakEndsOn: dateOnlySchema.nullable(),
});
export type Term = z.infer<typeof termSchema>;

/** Where a year stands today: `past` years are kept as they were. */
export const YEAR_STATES = ['past', 'current', 'future'] as const;
export const yearStateSchema = z.enum(YEAR_STATES);
export type YearState = z.infer<typeof yearStateSchema>;

const yearSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  startsOn: dateOnlySchema,
  endsOn: dateOnlySchema,
  state: yearStateSchema,
  classCount: z.number().int(),
  terms: z.array(termSchema),
});
export type Year = z.infer<typeof yearSchema>;

/** Newest first. */
export const yearListResponseSchema = z.object({ items: z.array(yearSchema) });
export type YearListResponse = z.infer<typeof yearListResponseSchema>;

// --- Levels ------------------------------------------------------------------------------------

const levelFields = { code: codeSchema, name: personNameSchema, stage: levelStageSchema };
export const levelEditSchema = z.strictObject(levelFields);
export type LevelEdit = z.infer<typeof levelEditSchema>;
export const levelCreateSchema = z.strictObject({ id: z.uuid(), ...levelFields });
export type LevelCreate = z.infer<typeof levelCreateSchema>;

/** Every current level, in the order children move up through the school. */
export const levelOrderSchema = z.strictObject({ ids: z.array(z.uuid()).min(1).max(100) });
export type LevelOrder = z.infer<typeof levelOrderSchema>;

const levelSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  stage: levelStageSchema,
  /** Classes at this level, in any year. */
  classCount: z.number().int(),
});
export type Level = z.infer<typeof levelSchema>;
export const levelListResponseSchema = z.object({ items: z.array(levelSchema) });
export type LevelListResponse = z.infer<typeof levelListResponseSchema>;

// --- Subjects ----------------------------------------------------------------------------------

const subjectFields = {
  code: codeSchema,
  name: personNameSchema,
  /** Subjects in the same group are alternatives: each student takes one of them. */
  electiveGroup: electiveGroupSchema.nullable(),
};
export const subjectEditSchema = z.strictObject(subjectFields);
export type SubjectEdit = z.infer<typeof subjectEditSchema>;
export const subjectCreateSchema = z.strictObject({ id: z.uuid(), ...subjectFields });
export type SubjectCreate = z.infer<typeof subjectCreateSchema>;

const subjectSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  electiveGroup: electiveGroupSchema.nullable(),
  /** Classes taking it this year or later. */
  classCount: z.number().int(),
});
export type Subject = z.infer<typeof subjectSchema>;
export const subjectListResponseSchema = z.object({ items: z.array(subjectSchema) });
export type SubjectListResponse = z.infer<typeof subjectListResponseSchema>;

// --- Classes -----------------------------------------------------------------------------------

export const classYearQuerySchema = z.object({ yearId: z.uuid() });

/** A class's letter, or null where the level has a single class. */
const streamSchema = z
  .string()
  .trim()
  .transform((value) => value.toUpperCase())
  .pipe(z.string().regex(/^[A-Z]$/, 'Use one letter, e.g. A.'))
  .nullable();

export const classCreateSchema = z.strictObject({
  id: z.uuid(),
  academicYearId: z.uuid(),
  levelId: z.uuid(),
  stream: streamSchema,
});
export type ClassCreate = z.infer<typeof classCreateSchema>;

export const classEditSchema = z.strictObject({ stream: streamSchema });
export type ClassEdit = z.infer<typeof classEditSchema>;

/** The subjects every class at one level takes in one year. */
export const levelSubjectsSchema = z.strictObject({
  academicYearId: z.uuid(),
  subjectIds: z.array(z.uuid()).max(100),
});
export type LevelSubjects = z.infer<typeof levelSubjectsSchema>;

const setupClassSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  stream: z.string().nullable(),
  studentCount: z.number().int(),
  formTeacherName: z.string().nullable(),
  subjectCount: z.number().int(),
  /** Subjects nobody has been given yet. */
  subjectsWithoutTeacher: z.number().int(),
});
export type SetupClass = z.infer<typeof setupClassSchema>;

const setupYearSchema = z.object({ id: z.uuid(), name: z.string(), state: yearStateSchema });

/** One year's classes, under every level (including levels with no class yet). */
export const setupClassesResponseSchema = z.object({
  year: setupYearSchema,
  levels: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      subjectIds: z.array(z.uuid()),
      classes: z.array(setupClassSchema),
    }),
  ),
});
export type SetupClassesResponse = z.infer<typeof setupClassesResponseSchema>;
export type SetupLevel = SetupClassesResponse['levels'][number];

// --- Who teaches what --------------------------------------------------------------------------

export const formTeacherSchema = z.strictObject({ staffId: z.uuid().nullable() });
export type FormTeacher = z.infer<typeof formTeacherSchema>;

/** Who teaches these subjects in the class. Subjects left out stay as they are. */
export const classTeachersSchema = z.strictObject({
  subjects: z
    .array(z.strictObject({ subjectId: z.uuid(), staffIds: z.array(z.uuid()).max(10) }))
    .min(1)
    .max(100)
    .refine((items) => new Set(items.map((item) => item.subjectId)).size === items.length, {
      message: 'Each subject can only be listed once.',
    }),
});
export type ClassTeachers = z.infer<typeof classTeachersSchema>;

const teacherSchema = z.object({ staffId: z.uuid(), firstName: z.string(), surname: z.string() });
export type Teacher = z.infer<typeof teacherSchema>;

export const setupClassDetailSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  year: setupYearSchema,
  formTeacher: teacherSchema.nullable(),
  subjects: z.array(
    z.object({ subjectId: z.uuid(), name: z.string(), teachers: z.array(teacherSchema) }),
  ),
});
export type SetupClassDetail = z.infer<typeof setupClassDetailSchema>;
