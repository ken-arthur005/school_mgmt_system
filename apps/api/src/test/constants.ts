/** The API tests' own database on the TEST_DATABASE_URL server. */
export const API_TEST_DATABASE = 'school_mgmt_test_api';

/**
 * Databases of their own for test files that change what the others count on: the school's
 * classes, years, teachers, logins and number of students.
 */
export const SETUP_TEST_DATABASE = 'school_mgmt_test_api_setup';
export const STAFF_TEST_DATABASE = 'school_mgmt_test_api_staff';
export const ENROLMENT_TEST_DATABASE = 'school_mgmt_test_api_enrolment';
export const IMPORT_TEST_DATABASE = 'school_mgmt_test_api_import';
/** Seeded with nobody enrolled, to import a whole school into. */
export const EMPTY_TEST_DATABASE = 'school_mgmt_test_api_empty';
export const CLASS_LIST_TEST_DATABASE = 'school_mgmt_test_api_class_lists';
export const MATRIX_TEST_DATABASE = 'school_mgmt_test_api_matrix';

/** A fixed "now" inside the seed's current academic year (2026/2027), first term. */
export const TEST_NOW = new Date('2026-10-15T09:00:00Z');

export const TEST_SUPABASE_URL = 'https://test-project.supabase.co';

/**
 * A device registered for the whole test run (global-setup.ts), sent by `bearer()` so every
 * request comes from a registered device, as real ones do.
 */
export const TEST_DEVICE_ID = '019a0000-0000-7000-8000-00000000d001';
