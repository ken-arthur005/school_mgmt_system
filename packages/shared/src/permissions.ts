import { z } from 'zod';
import type { StaffRole } from './enums';

/**
 * Everything the API can be asked to do, named `<domain>.<verb>`. The API enforces these;
 * the web app only uses them to hide buttons.
 */
export const ACTIONS = [
  // Using the app at all: your own name, roles, home screen and photo.
  'profile.use',
  'students.read',
  'students.edit',
  'guardians.read',
  // Every guardian field, including names.
  'guardians.edit',
  // Contact details only (phones, email, address, occupation). Class teachers have this.
  'guardians.edit_contact',
  'medical_notes.read',
  'medical_notes.edit',
  // Linking guardians to students, including the main contact and WhatsApp consent.
  'guardians.link',
  // Photos of students and guardians.
  'photos.edit',
  'families.read',
  'families.manage',
  'staff.read',
  // Photos of other members of staff (everyone may change their own).
  'staff.photo',
  // School setup: academic years, terms, levels and subjects.
  'setup.manage',
  // Staff records, logins, roles and passwords.
  'accounts.manage',
  // Classes, the subjects they take, form teachers and who teaches what.
  'classes.manage',
  // Adding a student, moving them to another class, marking them as left.
  'students.enrol',
  // Importing students from a spreadsheet.
  'students.import',
  // Saying whether a class list is right. Class teachers, for their own class.
  'class_lists.confirm',
  // Signing out any device (a lost phone). Everyone may sign out the devices they use.
  'devices.manage',
  // Money. Kept coarse until fees and payments are built (Sprints 6–7).
  'fees.read',
  'fees.manage',
  'payments.read',
  'payments.record',
  'payments.reverse',
] as const;
export const actionSchema = z.enum(ACTIONS);
export type Action = z.infer<typeof actionSchema>;

const MONEY: readonly Action[] = [
  'fees.read',
  'fees.manage',
  'payments.read',
  'payments.record',
  'payments.reverse',
];

const STUDENT_RECORDS: readonly Action[] = [
  'students.read',
  'students.edit',
  'guardians.read',
  'guardians.edit',
  'guardians.edit_contact',
  'medical_notes.read',
];

/** What the school office does on top of reading and editing records. */
const OFFICE: readonly Action[] = [
  ...STUDENT_RECORDS,
  'medical_notes.edit',
  'guardians.link',
  'photos.edit',
  'families.read',
  'families.manage',
  'staff.read',
  'staff.photo',
  'classes.manage',
  'students.enrol',
  'students.import',
];

/** School setup and staff accounts. */
const MANAGEMENT: readonly Action[] = ['setup.manage', 'accounts.manage', 'devices.manage'];

/** The one place roles get their powers. */
export const PERMISSIONS: Readonly<Record<StaffRole, readonly Action[]>> = {
  owner: ['profile.use', ...OFFICE, ...MONEY, ...MANAGEMENT],
  head: ['profile.use', ...OFFICE, ...MONEY, ...MANAGEMENT],
  admin: ['profile.use', ...OFFICE],
  bursar: ['profile.use', 'students.read', 'guardians.read', 'families.read', ...MONEY],
  class_teacher: [
    'profile.use',
    'students.read',
    'guardians.read',
    'guardians.edit_contact',
    'medical_notes.read',
    'photos.edit',
    'class_lists.confirm',
  ],
  subject_teacher: ['profile.use', 'students.read'],
  housemaster: ['profile.use', 'students.read', 'guardians.read', 'medical_notes.read'],
  // The developer: everything the office does, plus setup and accounts. No money.
  system_admin: ['profile.use', ...OFFICE, ...MANAGEMENT],
};

/**
 * Which students a role's permissions reach:
 * - `school`: every student in the school
 * - `form_classes`: classes this year where the user is form teacher
 * - `taught_classes`: classes this year where the user teaches a subject (`staff_assignments`)
 * - `boarders`: students boarding this year
 * A user with several roles gets the union, per action.
 */
export const ROLE_REACH = ['school', 'form_classes', 'taught_classes', 'boarders'] as const;
export type RoleReach = (typeof ROLE_REACH)[number];

export const REACH: Readonly<Record<StaffRole, RoleReach>> = {
  owner: 'school',
  head: 'school',
  admin: 'school',
  bursar: 'school',
  class_teacher: 'form_classes',
  subject_teacher: 'taught_classes',
  housemaster: 'boarders',
  system_admin: 'school',
};

/** True when at least one of the roles allows the action (ignoring which students it reaches). */
export function can(roles: readonly StaffRole[], action: Action): boolean {
  return roles.some((role) => PERMISSIONS[role].includes(action));
}

/** The distinct reaches that give these roles this action. Empty means "not allowed at all". */
export function reachFor(roles: readonly StaffRole[], action: Action): RoleReach[] {
  const reaches = roles
    .filter((role) => PERMISSIONS[role].includes(action))
    .map((role) => REACH[role]);
  return [...new Set(reaches)];
}

/** The most powerful roles. Only someone holding one may give, take or manage them. */
export const TOP_ROLES = ['owner', 'system_admin'] as const satisfies readonly StaffRole[];
export const holdsTopRole = (roles: readonly StaffRole[]): boolean =>
  roles.some((role) => TOP_ROLES.some((top) => top === role));

/** Why someone may not change a login, or null when they may. */
export type LoginBlock = 'self' | 'top_role' | null;

/**
 * Nobody changes their own roles or switches themselves off, and a head can't reach the top roles,
 * neither by giving them nor by taking over (resetting) the login of someone who holds one.
 */
export function loginBlock(
  caller: { userId: string; roles: readonly StaffRole[] },
  target: { userId: string | null; roles: readonly StaffRole[] },
): LoginBlock {
  if (target.userId !== null && target.userId === caller.userId) return 'self';
  return holdsTopRole(target.roles) && !holdsTopRole(caller.roles) ? 'top_role' : null;
}
