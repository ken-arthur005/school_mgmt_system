import { describe, expect, test } from 'vitest';
import { STAFF_ROLES, type StaffRole } from './enums';
import { ACTIONS, type Action, can, type LoginBlock, loginBlock, reachFor } from './permissions';

const MONEY_ACTIONS: readonly Action[] = [
  'fees.read',
  'fees.manage',
  'payments.read',
  'payments.record',
  'payments.reverse',
];

// The agreed matrix (docs/notes.md, Sprints 2, 3 and 5), written out in full so a change to the map has to
// change this table too.
const OFFICE_ACTIONS: readonly Action[] = [
  'profile.use',
  'students.read',
  'students.edit',
  'guardians.read',
  'guardians.edit',
  'guardians.edit_contact',
  'guardians.link',
  'medical_notes.read',
  'medical_notes.edit',
  'photos.edit',
  'families.read',
  'families.manage',
  'staff.read',
  'staff.photo',
  'classes.manage',
  'students.enrol',
  'students.import',
];
const MANAGEMENT_ACTIONS: readonly Action[] = ['setup.manage', 'accounts.manage', 'devices.manage'];

const ALLOWED: Readonly<Record<StaffRole, readonly Action[]>> = {
  owner: [...OFFICE_ACTIONS, ...MANAGEMENT_ACTIONS, ...MONEY_ACTIONS],
  head: [...OFFICE_ACTIONS, ...MANAGEMENT_ACTIONS, ...MONEY_ACTIONS],
  admin: OFFICE_ACTIONS,
  bursar: ['profile.use', 'students.read', 'guardians.read', 'families.read', ...MONEY_ACTIONS],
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
  system_admin: [...OFFICE_ACTIONS, ...MANAGEMENT_ACTIONS],
};

const cases = STAFF_ROLES.flatMap((role) =>
  ACTIONS.map((action) => ({ role, action, allowed: ALLOWED[role].includes(action) })),
);

describe('can', () => {
  test.each(cases)('$role → $action: $allowed', ({ role, action, allowed }) => {
    expect(can([role], action)).toBe(allowed);
  });

  test.each(MONEY_ACTIONS)('teachers, housemasters and the system admin can never %s', (action) => {
    const roles: StaffRole[] = ['class_teacher', 'subject_teacher', 'housemaster', 'system_admin'];
    expect(can(roles, action)).toBe(false);
  });

  test('several roles combine', () => {
    expect(can(['subject_teacher'], 'guardians.read')).toBe(false);
    expect(can(['subject_teacher', 'class_teacher'], 'guardians.read')).toBe(true);
  });

  test('no roles, no access', () => {
    expect(ACTIONS.some((action) => can([], action))).toBe(false);
  });
});

describe('reachFor', () => {
  test.each([
    { roles: ['head'], action: 'students.read', reach: ['school'] },
    { roles: ['class_teacher'], action: 'students.read', reach: ['form_classes'] },
    {
      roles: ['class_teacher', 'subject_teacher'],
      action: 'students.read',
      reach: ['form_classes', 'taught_classes'],
    },
    {
      roles: ['class_teacher', 'subject_teacher'],
      action: 'guardians.read',
      reach: ['form_classes'],
    },
    { roles: ['housemaster'], action: 'medical_notes.read', reach: ['boarders'] },
    { roles: ['subject_teacher'], action: 'medical_notes.read', reach: [] },
    {
      roles: ['admin', 'class_teacher'],
      action: 'students.read',
      reach: ['school', 'form_classes'],
    },
    { roles: ['class_teacher'], action: 'payments.record', reach: [] },
  ] satisfies { roles: StaffRole[]; action: Action; reach: string[] }[])(
    '$roles → $action reaches $reach',
    ({ roles, action, reach }) => {
      expect(reachFor(roles, action)).toEqual(reach);
    },
  );
});

describe('who may change whose login', () => {
  test.each<{ caller: StaffRole[]; target: StaffRole[]; same?: true; block: LoginBlock }>([
    { caller: ['head'], target: ['admin'], block: null },
    { caller: ['head'], target: ['head'], block: null },
    { caller: ['head'], target: ['owner'], block: 'top_role' },
    { caller: ['head'], target: ['bursar', 'system_admin'], block: 'top_role' },
    { caller: ['owner'], target: ['system_admin'], block: null },
    { caller: ['system_admin'], target: ['owner'], block: null },
    { caller: ['owner'], target: ['owner'], same: true, block: 'self' },
    { caller: ['head'], target: ['head'], same: true, block: 'self' },
  ])(
    '$caller changing $target (same person: $same) → $block',
    ({ caller, target, same, block }) => {
      expect(
        loginBlock(
          { userId: 'a', roles: caller },
          { userId: same === true ? 'a' : 'b', roles: target },
        ),
      ).toBe(block);
    },
  );
});
