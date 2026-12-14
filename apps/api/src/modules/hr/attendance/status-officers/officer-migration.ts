// Groups whose officers were LOGINS become groups whose officers are EMPLOYEES (design §4.1).
//
// Until the officers picker listed every employee, a group held the logins of its officers
// (`officerUserIds`). The owner then asked for every employee, with or without an account — so a
// group names employees now. This moves each saved group: its logins become the employees they
// belong to (`user.employeeId`, ADR-017), the old field is removed, and the index on it goes.
//
// A login that is nobody's employee could never act as an officer (§0), so it leaves the group, with
// a line in the log. A group left with no officer stays as it is otherwise — HR sees it with none
// and names one; it grants nothing meanwhile.
//
// Idempotent: a group without the old field is not read again. It runs at every boot, from the HR
// seed, before the officers' grants are reconciled.
import { Types } from 'mongoose';
import { logger } from '../../../../infrastructure/logging/logger';
import { StatusOfficerGroupModel } from './group.model';
import { employeeOfLogin } from './people';

const OLD_INDEX = 'ix_officer_active';

interface OldGroupRow {
  _id: Types.ObjectId;
  officerUserIds?: unknown;
  officerEmployeeIds?: unknown;
}

const idsIn = (value: unknown): string[] =>
  Array.isArray(value) ? value.map((id) => String(id).toLowerCase()) : [];

/** Move every group still naming logins. Returns how many were moved. */
const moveGroups = async (): Promise<number> => {
  const rows = await StatusOfficerGroupModel.collection
    .find<OldGroupRow>(
      { officerUserIds: { $exists: true } },
      { projection: { officerUserIds: 1, officerEmployeeIds: 1 } },
    )
    .toArray();
  const employeeOf = new Map<string, string | null>();
  for (const row of rows) {
    const next = new Set(idsIn(row.officerEmployeeIds));
    const dropped: string[] = [];
    for (const userId of idsIn(row.officerUserIds)) {
      if (!employeeOf.has(userId)) employeeOf.set(userId, await employeeOfLogin(userId));
      const employeeId = employeeOf.get(userId) ?? null;
      if (employeeId === null) dropped.push(userId);
      else next.add(employeeId);
    }
    if (dropped.length > 0) {
      logger.warn(
        { module: 'hr', groupId: String(row._id), dropped },
        'attendance: a status-officer group named logins that belong to no employee — they are no longer its officers',
      );
    }
    await StatusOfficerGroupModel.collection.updateOne(
      { _id: row._id },
      {
        $set: { officerEmployeeIds: [...next].map((id) => new Types.ObjectId(id)) },
        $unset: { officerUserIds: '' },
      },
    );
  }
  return rows.length;
};

/** The index on the old field, when it is still there. */
const dropOldIndex = async (): Promise<void> => {
  const indexes = await StatusOfficerGroupModel.collection.indexes().catch(() => []);
  const old = indexes.find((index) => index.name === OLD_INDEX);
  if (old === undefined || !('officerUserIds' in (old.key as Record<string, unknown>))) return;
  await StatusOfficerGroupModel.collection.dropIndex(OLD_INDEX);
};

/** Groups still naming logins — none once the move is complete. */
const groupsLeft = (): Promise<number> =>
  StatusOfficerGroupModel.collection.countDocuments({ officerUserIds: { $exists: true } });

/**
 * Run the move. Never throws: a failure is a line in the log and runs again at the next boot.
 *
 * Returns whether every group names employees now. The seed reconciles the officers' grants only
 * then: a group left naming logins is not seen by that reconcile, which would take the key from
 * everyone only it names (until a later boot moved it). A group can be left by a step that failed,
 * or written by the previous deployment while this one boots.
 */
export const migrateStatusOfficersToEmployees = async (): Promise<boolean> => {
  try {
    const groups = await moveGroups();
    await dropOldIndex();
    if (groups > 0) {
      logger.warn({ module: 'hr', groups }, 'attendance: status-officer groups now name employees');
    }
    const left = await groupsLeft();
    if (left > 0) {
      logger.warn(
        { module: 'hr', left },
        'attendance: some status-officer groups still name logins — the next boot moves them',
      );
    }
    return left === 0;
  } catch (err) {
    logger.warn({ module: 'hr', err }, 'attendance: the status-officer groups were not moved');
    return false;
  }
};
