import { z } from 'zod';
import {
  importDecisionAnswerSchema,
  importDecisionKindSchema,
  importJobStatusSchema,
} from '../enums';

// Importing students from a spreadsheet. Every check runs on the server; the app shows its answers.

export const IMPORT_MAX_BYTES = 5 * 1024 * 1024;
export const IMPORT_MAX_ROWS = 5000;
/** Spreadsheets are sent as plain bytes; the server works out which kind of file it is. */
export const IMPORT_CONTENT_TYPE = 'application/octet-stream';

/** What a column of the sheet can hold. Names come in either order, so each order is a choice. */
export const IMPORT_FIELDS = [
  'admissionNumber',
  'fullNameSurnameFirst',
  'fullNameSurnameLast',
  'surname',
  'firstName',
  'otherNames',
  'givenNames',
  'sex',
  'dateOfBirth',
  'admittedOn',
  'className',
  'stream',
  'boarding',
  'guardianNameSurnameFirst',
  'guardianNameSurnameLast',
  'guardianPhone',
  'guardianOtherPhone',
  'guardianWhatsapp',
  'guardianRelationship',
  'guardian2NameSurnameFirst',
  'guardian2NameSurnameLast',
  'guardian2Phone',
  'guardian2Relationship',
  'consent',
] as const;
export const importFieldSchema = z.enum(IMPORT_FIELDS);
export type ImportField = z.infer<typeof importFieldSchema>;

/** Columns that must be there before any row can be checked. */
export const IMPORT_NEEDS = [
  'studentName',
  'sex',
  'class',
  'guardianName',
  'guardianPhone',
] as const;
export const importNeedSchema = z.enum(IMPORT_NEEDS);
export type ImportNeed = z.infer<typeof importNeedSchema>;

/** `POST /imports?sheet=0&replaces=<job>`; the file is the body. */
export const importUploadQuerySchema = z.strictObject({
  /** Which sheet, counting from 0. Needed only when the file has several. */
  sheet: z.coerce.number().int().min(0).max(255).optional(),
  /** The unfinished import this file takes the place of (the same list, corrected in Excel). */
  replaces: z.uuid().optional(),
});
export type ImportUploadQuery = z.infer<typeof importUploadQuerySchema>;

const importCountsSchema = z.object({
  added: z.number().int(),
  existing: z.number().int(),
  leftOut: z.number().int(),
});

export const importJobSchema = z.object({
  id: z.uuid(),
  status: importJobStatusSchema,
  yearName: z.string(),
  rowCount: z.number().int(),
  headings: z.array(z.string()),
  /** The first few rows, so people can see what each column holds. */
  samples: z.array(z.array(z.string())),
  /** What each column holds, in the sheet's order. Null: not used. */
  columns: z.array(importFieldSchema.nullable()),
  /** Everyone's class, when the sheet has no class column. */
  classId: z.uuid().nullable(),
  consentConfirmed: z.boolean(),
  /** What happened, once the import is finished. */
  counts: importCountsSchema.nullable(),
});
export type ImportJob = z.infer<typeof importJobSchema>;

/** `GET /imports/draft` */
export const importDraftResponseSchema = z.object({ job: importJobSchema.nullable() });
export type ImportDraftResponse = z.infer<typeof importDraftResponseSchema>;

/** The file had several sheets: ask which one, then send it again with `?sheet=`. */
export const importUploadResponseSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('choose_sheet'), sheets: z.array(z.string()) }),
  z.object({ kind: z.literal('job'), job: importJobSchema }),
]);
export type ImportUploadResponse = z.infer<typeof importUploadResponseSchema>;

/** `PUT /imports/:id/columns` */
export const importColumnsSchema = z
  .strictObject({
    columns: z.array(importFieldSchema.nullable()).max(200),
    classId: z.uuid().nullable(),
  })
  .refine(
    ({ columns }) => {
      const used = columns.filter((field) => field !== null);
      return new Set(used).size === used.length;
    },
    { path: ['columns'], message: 'Two columns are set to the same thing. Please change one.' },
  );
export type ImportColumns = z.infer<typeof importColumnsSchema>;

/** `PUT /imports/:id/classes`: a class name as written in the sheet → one of our classes. */
export const importClassesSchema = z.strictObject({
  matches: z
    .array(z.strictObject({ name: z.string().min(1).max(500), classId: z.uuid() }))
    .max(500),
});
export type ImportClasses = z.infer<typeof importClassesSchema>;

/** `PUT /imports/:id/left-out` */
export const importLeftOutSchema = z.strictObject({
  rowNumbers: z.array(z.number().int().positive()).min(1).max(IMPORT_MAX_ROWS),
  leftOut: z.boolean(),
});
export type ImportLeftOut = z.infer<typeof importLeftOutSchema>;

/** `PUT /imports/:id/decisions` */
export const importDecisionsSchema = z.strictObject({
  decisions: z
    .array(
      z.strictObject({
        kind: importDecisionKindSchema,
        key: z.string().min(1).max(2000),
        answer: importDecisionAnswerSchema,
      }),
    )
    .min(1)
    .max(500),
});
export type ImportDecisions = z.infer<typeof importDecisionsSchema>;

/** `PUT /imports/:id/consent`: "These parents have agreed to get WhatsApp messages". */
export const importConsentSchema = z.strictObject({ confirmed: z.boolean() });
export type ImportConsent = z.infer<typeof importConsentSchema>;

/** `POST /imports/:id/run`: what the person had on screen, so nothing changes behind their back. */
export const importRunSchema = z.strictObject({ fingerprint: z.string().min(1).max(100) });
export type ImportRun = z.infer<typeof importRunSchema>;

const rowRefSchema = z.object({ rowNumber: z.number().int(), name: z.string() });

export const IMPORT_DIFFERENCES = [
  'admissionNumber',
  'name',
  'sex',
  'dateOfBirth',
  'admittedOn',
  'className',
  'phone',
  'status',
] as const;

/** A student in a "same student?" question: a row of the sheet, or someone on file. */
const studentSideSchema = z.object({
  rowNumber: z.number().int().nullable(),
  studentId: z.uuid().nullable(),
  name: z.string(),
  admissionNumber: z.string().nullable(),
  dateOfBirth: z.string().nullable(),
  className: z.string().nullable(),
});
export type ImportStudentSide = z.infer<typeof studentSideSchema>;

const guardianSideSchema = z.object({
  rowNumber: z.number().int().nullable(),
  name: z.string(),
  phone: z.string(),
  /** Whose parent they are. */
  children: z.array(z.string()),
});
export type ImportGuardianSide = z.infer<typeof guardianSideSchema>;

const studentQuestionSchema = z.object({
  key: z.string(),
  a: studentSideSchema,
  b: studentSideSchema,
  /** Null until the office answers: nothing is assumed about who a child is. */
  answer: importDecisionAnswerSchema.nullable(),
});
export type ImportStudentQuestion = z.infer<typeof studentQuestionSchema>;

const guardianQuestionSchema = z.object({
  key: z.string(),
  a: guardianSideSchema,
  b: guardianSideSchema,
  namesMatch: z.boolean(),
  /** To begin with: `same` when the names match as well as the phone, otherwise `separate`. */
  answer: importDecisionAnswerSchema,
});
export type ImportGuardianQuestion = z.infer<typeof guardianQuestionSchema>;

const familyQuestionSchema = z.object({
  key: z.string(),
  name: z.string(),
  children: z.array(
    z.object({ name: z.string(), className: z.string().nullable(), onFile: z.boolean() }),
  ),
  answer: importDecisionAnswerSchema,
});
export type ImportFamilyQuestion = z.infer<typeof familyQuestionSchema>;

/** `GET /imports/:id/check`: everything found in the sheet, worked out afresh each time. */
export const importCheckSchema = z.object({
  fingerprint: z.string(),
  /** Nothing is left to fix or answer. */
  ready: z.boolean(),
  missingColumns: z.array(importNeedSchema),
  /** Class names we don't know, as written. */
  unknownClasses: z.array(z.object({ name: z.string(), rows: z.number().int() })),
  /** Class names the office has matched, so a wrong choice can be changed. */
  matchedClasses: z.array(
    z.object({ name: z.string(), rows: z.number().int(), classId: z.uuid() }),
  ),
  /** How the first few rows were understood. */
  preview: z.array(
    z.object({
      rowNumber: z.number().int(),
      firstName: z.string(),
      otherNames: z.string().nullable(),
      surname: z.string(),
      className: z.string().nullable(),
      guardian: z.string().nullable(),
      phone: z.string().nullable(),
    }),
  ),
  problems: z.array(rowRefSchema.extend({ problems: z.array(z.string()) })),
  /** `repeat`: the office said it is the same child as another row. */
  leftOut: z.array(rowRefSchema.extend({ repeat: z.boolean() })),
  existing: z.array(
    rowRefSchema.extend({
      studentId: z.uuid(),
      differences: z.array(
        z.object({
          field: z.enum(IMPORT_DIFFERENCES),
          inFile: z.string(),
          onFile: z.string(),
        }),
      ),
    }),
  ),
  students: z.array(studentQuestionSchema),
  guardians: z.array(guardianQuestionSchema),
  families: z.array(familyQuestionSchema),
  /** What pressing "Import" would add. */
  toAdd: z.object({
    students: z.number().int(),
    guardians: z.number().int(),
    boarders: z.number().int(),
    noDateOfBirth: z.number().int(),
    noAdmissionDate: z.number().int(),
    /** Parents named in the sheet with no phone number: they can't be added. */
    parentsWithoutPhone: z.number().int(),
    whatsappYes: z.number().int(),
    whatsappNo: z.number().int(),
    /** Parents whose row says nothing about WhatsApp, so the tick below decides. */
    whatsappUnsaid: z.number().int(),
    classes: z.array(z.object({ name: z.string(), students: z.number().int() })),
  }),
});
export type ImportCheck = z.infer<typeof importCheckSchema>;
