import { z } from 'zod';

// Each list is exported as a tuple too, so the database schema (packages/db) builds its CHECK
// constraints from the same values. Change a list here and generate a migration.

/** Roles a staff login can hold. Guardians don't log in to the staff app, so they aren't here. */
export const STAFF_ROLES = [
  'owner',
  'head',
  'admin',
  'bursar',
  'class_teacher',
  'subject_teacher',
  'housemaster',
  'system_admin',
] as const;
export const staffRoleSchema = z.enum(STAFF_ROLES);
export type StaffRole = z.infer<typeof staffRoleSchema>;

/** Roles that follow from who teaches what (docs/decisions/0001-data-model.md). Never given by hand. */
export const TEACHER_ROLES = [
  'class_teacher',
  'subject_teacher',
] as const satisfies readonly StaffRole[];

/** Roles someone gives a member of staff. */
export const GIVEN_ROLES = [
  'owner',
  'head',
  'admin',
  'bursar',
  'housemaster',
  'system_admin',
] as const satisfies readonly StaffRole[];
export const givenRoleSchema = z.enum(GIVEN_ROLES);
export type GivenRole = z.infer<typeof givenRoleSchema>;

export const SEXES = ['male', 'female'] as const;
export const sexSchema = z.enum(SEXES);
export type Sex = z.infer<typeof sexSchema>;

export const STUDENT_STATUSES = ['active', 'withdrawn', 'graduated', 'transferred'] as const;
export const studentStatusSchema = z.enum(STUDENT_STATUSES);
export type StudentStatus = z.infer<typeof studentStatusSchema>;

/** Why a student left before finishing. (Finishing JHS 3 is `graduated`, set at the year's end.) */
export const LEAVING_REASONS = [
  'withdrawn',
  'transferred',
] as const satisfies readonly StudentStatus[];
export const leavingReasonSchema = z.enum(LEAVING_REASONS);
export type LeavingReason = z.infer<typeof leavingReasonSchema>;

/** One student's place in one class for one academic year. */
export const ENROLMENT_STATUSES = [
  'active',
  'completed',
  'withdrawn',
  'transferred',
  'graduated',
] as const;
export const enrolmentStatusSchema = z.enum(ENROLMENT_STATUSES);
export type EnrolmentStatus = z.infer<typeof enrolmentStatusSchema>;

export const RELIGIONS = [
  'christian',
  'muslim',
  'traditional',
  'other',
  'prefer_not_to_say',
] as const;
export const religionSchema = z.enum(RELIGIONS);
export type Religion = z.infer<typeof religionSchema>;

/** How a guardian is related to a student. */
export const RELATIONSHIPS = [
  'mother',
  'father',
  'grandmother',
  'grandfather',
  'aunt',
  'uncle',
  'sibling',
  'guardian',
  'other',
] as const;
export const relationshipSchema = z.enum(RELATIONSHIPS);
export type Relationship = z.infer<typeof relationshipSchema>;

export const EMPLOYMENT_TYPES = ['full_time', 'part_time'] as const;
export const employmentTypeSchema = z.enum(EMPLOYMENT_TYPES);
export type EmploymentType = z.infer<typeof employmentTypeSchema>;

export const LEVEL_STAGES = ['creche', 'nursery', 'kindergarten', 'primary', 'jhs'] as const;
export const levelStageSchema = z.enum(LEVEL_STAGES);
export type LevelStage = z.infer<typeof levelStageSchema>;

/** Groups subjects a student chooses one of, e.g. Twi or Dagaare. */
export const ELECTIVE_GROUPS = ['ghanaian_language'] as const;
export const electiveGroupSchema = z.enum(ELECTIVE_GROUPS);
export type ElectiveGroup = z.infer<typeof electiveGroupSchema>;

export const AUDIT_OPERATIONS = ['INSERT', 'UPDATE', 'DELETE'] as const;
export const auditOperationSchema = z.enum(AUDIT_OPERATIONS);
export type AuditOperation = z.infer<typeof auditOperationSchema>;

/** A spreadsheet of students being imported. One draft at a time. */
export const IMPORT_JOB_STATUSES = ['draft', 'imported', 'discarded'] as const;
export const importJobStatusSchema = z.enum(IMPORT_JOB_STATUSES);
export type ImportJobStatus = z.infer<typeof importJobStatusSchema>;

/** What happened to one row of an imported spreadsheet. */
export const IMPORT_ROW_OUTCOMES = ['added', 'existing', 'left_out'] as const;
export const importRowOutcomeSchema = z.enum(IMPORT_ROW_OUTCOMES);
export type ImportRowOutcome = z.infer<typeof importRowOutcomeSchema>;

/** The questions an import asks before it adds anyone. */
export const IMPORT_DECISION_KINDS = ['student', 'guardian', 'family'] as const;
export const importDecisionKindSchema = z.enum(IMPORT_DECISION_KINDS);
export type ImportDecisionKind = z.infer<typeof importDecisionKindSchema>;

/** `same`: one person, or one family. `separate`: they are not. */
export const IMPORT_DECISION_ANSWERS = ['same', 'separate'] as const;
export const importDecisionAnswerSchema = z.enum(IMPORT_DECISION_ANSWERS);
export type ImportDecisionAnswer = z.infer<typeof importDecisionAnswerSchema>;

/** What a class teacher said about their class list. */
export const CLASS_LIST_RESULTS = ['confirmed', 'problem'] as const;
export const classListResultSchema = z.enum(CLASS_LIST_RESULTS);
export type ClassListResult = z.infer<typeof classListResultSchema>;
