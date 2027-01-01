import {
  can,
  classListCheckSchema,
  FIRST_SYNC_TABLES,
  guardianEditSchema,
  SYNC_START,
  type SyncIdsResponse,
  type SyncOperation,
  type SyncOperationResult,
  type SyncPullRequest,
  type SyncPullResponse,
  type SyncReach,
  type SyncRowsRequest,
  type SyncTable,
  type SyncUploadResponse,
} from '@school-mgmt/shared';
import type { ZodError } from 'zod';
import { type AuthUser, type StudentReach, studentReach } from '../../access';
import { ApiError } from '../../plugins/errors';
import type { Services } from '../../services';
import { idFingerprint } from './fingerprint';
import { saveClassListCheck } from '../class-lists/service';
import { applyGuardianEdit } from '../guardians/service';
import * as repo from './repo';

/** The same reaches the API applies to each kind of record (access.ts). */
export function scopeOf(user: AuthUser): repo.SyncScope {
  return {
    schoolId: user.schoolId,
    students: studentReach(user, 'students.read'),
    guardians: studentReach(user, 'guardians.read'),
    medicalNotes: studentReach(user, 'medical_notes.read'),
    classLists: studentReach(user, 'classes.manage') ?? studentReach(user, 'class_lists.confirm'),
    allFamilies: studentReach(user, 'families.read')?.kind === 'all',
  };
}

const toSyncReach = (reach: StudentReach | null): SyncReach | null =>
  reach === null
    ? null
    : reach.kind === 'all'
      ? { kind: 'all' }
      : { kind: 'limited', classIds: reach.classIds, boarders: reach.boarders };

/**
 * Rows written since the device's cursors, for every table this person may hold. All tables are
 * read in one snapshot, so the device never sees half of a change. Once nothing is left to send,
 * the answer also carries id fingerprints so the device can tell if rows entered or left its set
 * without changing (a student moving class, a teacher given another class, a new school year).
 */
export async function pull(
  services: Services,
  user: AuthUser,
  body: SyncPullRequest,
): Promise<SyncPullResponse> {
  const scope = scopeOf(user);
  const known: readonly string[] = body.tables ?? FIRST_SYNC_TABLES;
  return services.db.transaction(
    async (tx) => {
      const safe = await repo.safeTxid(tx);
      const visible = repo.visibleTables(scope).filter(({ table }) => known.includes(table));
      const tables: SyncPullResponse['tables'] = {};
      for (const { table, where } of visible) {
        tables[table] = await repo.changedRows(tx, {
          table,
          where,
          cursor: body.cursors[table] ?? SYNC_START,
          safe,
        });
      }

      let fingerprints: SyncPullResponse['fingerprints'] = null;
      if (!Object.values(tables).some((page) => page.more)) {
        fingerprints = {};
        for (const { table, where } of visible) {
          fingerprints[table] = idFingerprint(await repo.idsInScope(tx, { table, where }));
        }
      }

      return {
        access: {
          academicYearId: user.academicYearId,
          students: toSyncReach(scope.students),
          guardians: toSyncReach(scope.guardians),
          medicalNotes: toSyncReach(scope.medicalNotes),
        },
        visible: visible.map(({ table }) => table),
        tables,
        fingerprints,
      };
    },
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  );
}

/** The condition for the rows this person may hold in a table, or null when none. */
export function whereFor(user: AuthUser, table: SyncTable) {
  return repo.visibleTables(scopeOf(user)).find((entry) => entry.table === table)?.where ?? null;
}

/** Every id the device should hold in one table (empty when the table isn't theirs at all). */
export async function ids(
  services: Services,
  user: AuthUser,
  table: SyncTable,
): Promise<SyncIdsResponse> {
  const where = whereFor(user, table);
  if (where === null) return { ids: [] };
  return { ids: await repo.idsInScope(services.db, { table, where }) };
}

/** The requested rows the person may hold. The device drops any it asked for and didn't get. */
export async function rows(services: Services, user: AuthUser, body: SyncRowsRequest) {
  const where = whereFor(user, body.table);
  if (where === null) return { rows: [] };
  return { rows: await repo.rowsByIds(services.db, { table: body.table, where, ids: body.ids }) };
}

const refused = (id: string, code: string, message: string): SyncOperationResult => ({
  id,
  status: 'refused',
  code,
  message,
});

const invalid = (id: string, error: ZodError): SyncOperationResult =>
  refused(id, 'validation_error', error.issues[0]?.message ?? 'Some of the details are not valid.');

async function apply(
  services: Services,
  user: AuthUser,
  op: SyncOperation,
): Promise<SyncOperationResult> {
  // Each kind of change has its own permission check and service call (the allow-list).
  switch (op.kind) {
    case 'guardian_edit': {
      if (!can(user.roles, 'guardians.edit') && !can(user.roles, 'guardians.edit_contact')) {
        return refused(op.id, 'forbidden', 'You do not have permission to change parent details.');
      }
      const parsed = guardianEditSchema.safeParse(op.changes);
      if (!parsed.success) return invalid(op.id, parsed.error);
      await applyGuardianEdit(services, user, op.rowId, parsed.data);
      break;
    }
    case 'class_list_check': {
      if (!can(user.roles, 'class_lists.confirm')) {
        return refused(op.id, 'forbidden', 'Only class teachers can check a class list.');
      }
      const parsed = classListCheckSchema.safeParse(op.changes);
      if (!parsed.success) return invalid(op.id, parsed.error);
      await saveClassListCheck(services, user, {
        id: op.id,
        classId: op.rowId,
        check: parsed.data,
      });
      break;
    }
  }
  return { id: op.id, status: 'ok' };
}

/**
 * Changes made on a device, possibly offline, applied one by one through the same services as
 * the online screens. A change the server refuses (not allowed, invalid, gone) comes back as
 * `refused` and never holds up the others; the device then undoes it. Anything unexpected fails
 * the whole request (500), and the device sends it again later: every change is safe to repeat.
 */
export async function upload(
  services: Services,
  user: AuthUser,
  ops: readonly SyncOperation[],
): Promise<SyncUploadResponse> {
  const results: SyncOperationResult[] = [];
  for (const op of ops) {
    try {
      results.push(await apply(services, user, op));
    } catch (error) {
      if (error instanceof ApiError && error.statusCode < 500) {
        results.push(refused(op.id, error.code, error.message));
      } else {
        throw error;
      }
    }
  }
  return { results };
}
