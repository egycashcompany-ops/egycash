// Folders shared with LOGINS become folders shared with EMPLOYEES (design §4.3).
//
// Until the people picker listed every employee, a folder held the user accounts it was shown to
// (`viewerUserIds`) and each opening of a file named only the login (`userId`). The owner then asked
// for every employee, account or none — so a folder names employees now, and an opening names the
// employee too. This moves what was saved before:
//
//   1. each folder's `viewerUserIds` becomes the employees those logins belong to, in
//      `viewerEmployeeIds`, and the old field is removed; the index on it goes with it;
//   2. each opening with no `employeeId` gets the employee its login belongs to — or `null` when
//      the login is nobody's, which the seen report then leaves out (the old picker offered only
//      employee logins, so that is an account unlinked since).
//
// Idempotent: a folder without the old field and an opening that already names its employee are
// not read again. It runs at every boot, before the grants are reconciled against the lists.
import { Types } from 'mongoose';
import { logger } from '../../../infrastructure/logging/logger';
import { ComplianceAccessModel } from '../access-log/access.model';
import { compliancePeopleService } from '../people/people.service';
import { ComplianceFolderModel } from './folder.model';

const OLD_INDEX = 'ix_viewer';

interface OldFolderRow {
  _id: Types.ObjectId;
  viewerUserIds?: unknown;
  viewerEmployeeIds?: unknown;
}

const idsIn = (value: unknown): string[] =>
  Array.isArray(value) ? value.map((id) => String(id).toLowerCase()) : [];

/** Step 1: the folders. Returns how many were moved. */
const moveFolders = async (): Promise<number> => {
  const rows = await ComplianceFolderModel.collection
    .find<OldFolderRow>(
      { viewerUserIds: { $exists: true } },
      { projection: { viewerUserIds: 1, viewerEmployeeIds: 1 } },
    )
    .toArray();
  if (rows.length === 0) return 0;
  const employees = await compliancePeopleService.employeesOfLogins(
    rows.flatMap((row) => idsIn(row.viewerUserIds)),
  );
  for (const row of rows) {
    const next = new Set(idsIn(row.viewerEmployeeIds));
    const dropped: string[] = [];
    for (const userId of idsIn(row.viewerUserIds)) {
      const employeeId = employees.get(userId);
      if (employeeId === undefined) dropped.push(userId);
      else next.add(employeeId);
    }
    if (dropped.length > 0) {
      logger.warn(
        { module: 'compliance', folderId: String(row._id), dropped },
        'a folder named logins that belong to no employee — they are no longer on its list',
      );
    }
    await ComplianceFolderModel.collection.updateOne(
      { _id: row._id },
      {
        $set: { viewerEmployeeIds: [...next].map((id) => new Types.ObjectId(id)) },
        $unset: { viewerUserIds: '' },
      },
    );
  }
  return rows.length;
};

/** The index on the old field, when it is still there. */
const dropOldIndex = async (): Promise<void> => {
  const indexes = await ComplianceFolderModel.collection.indexes().catch(() => []);
  const old = indexes.find((index) => index.name === OLD_INDEX);
  if (old === undefined || !('viewerUserIds' in (old.key as Record<string, unknown>))) return;
  await ComplianceFolderModel.collection.dropIndex(OLD_INDEX);
};

/** Step 2: the openings. Returns how many logins' rows were named. */
const nameOpenings = async (): Promise<number> => {
  const userIds = (
    await ComplianceAccessModel.collection.distinct('userId', { employeeId: { $exists: false } })
  ).map((id) => String(id).toLowerCase());
  if (userIds.length === 0) return 0;
  const employees = await compliancePeopleService.employeesOfLogins(userIds);
  for (const userId of userIds) {
    const employeeId = employees.get(userId);
    await ComplianceAccessModel.collection.updateMany(
      { userId: new Types.ObjectId(userId), employeeId: { $exists: false } },
      { $set: { employeeId: employeeId === undefined ? null : new Types.ObjectId(employeeId) } },
    );
  }
  return userIds.length;
};

/** Folders still naming logins — none once the move is complete. */
const foldersLeft = (): Promise<number> =>
  ComplianceFolderModel.collection.countDocuments({ viewerUserIds: { $exists: true } });

/**
 * Run both steps. Never throws: a step that failed is a line in the log and runs again next boot.
 *
 * Returns whether every folder names employees now. The seed reconciles the readers' grants only
 * then: a folder left naming logins is not seen by that reconcile, which would take the role from
 * everyone only it shares with (until a later boot moved it). A folder can be left by a step that
 * failed, or written by the previous deployment while this one boots.
 */
export const migrateViewersToEmployees = async (): Promise<boolean> => {
  let complete = false;
  try {
    const folders = await moveFolders();
    await dropOldIndex();
    if (folders > 0) {
      logger.warn({ module: 'compliance', folders }, 'folders now name employees, not logins');
    }
    const left = await foldersLeft();
    complete = left === 0;
    if (!complete) {
      logger.warn(
        { module: 'compliance', left },
        'some folders still name logins — the next boot moves them',
      );
    }
  } catch (err) {
    logger.warn({ module: 'compliance', err }, 'the folders were not moved to employees');
  }
  try {
    const logins = await nameOpenings();
    if (logins > 0) {
      logger.warn({ module: 'compliance', logins }, 'file openings now name their employee');
    }
  } catch (err) {
    logger.warn({ module: 'compliance', err }, 'the file openings were not given their employee');
  }
  return complete;
};
