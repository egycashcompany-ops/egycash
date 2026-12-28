// Files that go on naming a manager who is gone, or whose people have moved, where no personnel action
// asked about them (P-ORG-4 §4.5): the uploaded roster, and «مسح نهائي». The personal line ends and the
// chart answers; so does the manager on the file, whose login may be closed or erased. Each person has
// the change in their own trail, because the file being uploaded, or erased, is about somebody else.
import { type Types, type mongo } from 'mongoose';
import { auditService } from '../../../../platform/audit';
import { EmployeeModel } from './employee.model';
import { employeeRepository } from './employee.repository';

type Source = 'workforce-import' | 'purge';

interface Named {
  _id: Types.ObjectId;
  employment: {
    personalManagerId?: Types.ObjectId | null;
    personalManagerFrom?: { placeId: Types.ObjectId; branchId: Types.ObjectId; at: Date } | null;
    managerId?: Types.ObjectId | null;
  };
}

const NAMED = {
  'employment.personalManagerId': 1,
  'employment.personalManagerFrom': 1,
  'employment.managerId': 1,
} as const;

const same = (
  a: Types.ObjectId | null | undefined,
  b: Types.ObjectId | null | undefined,
): boolean => a != null && b != null && String(a) === String(b);

const write = async (
  lines: readonly { row: Named; endsLine: boolean; endsFile: boolean; code: string | null }[],
  source: Source,
  by: string,
): Promise<void> => {
  if (lines.length === 0) return;
  await employeeRepository.setManagerLines(
    lines.map(({ row: { _id, employment }, endsLine, endsFile }) => ({
      employeeId: String(_id),
      personalManagerId:
        endsLine || employment.personalManagerId == null
          ? null
          : String(employment.personalManagerId),
      ...(endsLine ? {} : { from: employment.personalManagerFrom ?? null }),
      ...(endsFile ? { managerId: null } : {}),
    })),
    by,
  );
  await auditService.recordMany(
    lines.map(({ row, endsLine, endsFile, code }) => ({
      entityRef: { moduleId: 'hr', entityType: 'employee', entityId: String(row._id) },
      action: 'update' as const,
      actor: { userId: by, ip: null, userAgent: null },
      changes: [
        { field: 'source', old: null, new: source },
        ...(endsLine ? [{ field: 'employment.personalManagerId', old: code, new: null }] : []),
        ...(endsFile ? [{ field: 'employment.managerId', old: code, new: null }] : []),
      ],
    })),
  );
};

/**
 * End the personal lines of the employees matched, and the manager on the file where it is the same
 * person.
 */
export const endPersonalLinesOf = async (
  whose: mongo.Filter<mongo.BSON.Document>,
  by: string,
): Promise<void> => {
  const rows = await EmployeeModel.collection
    .find<Named>(
      { ...whose, 'employment.personalManagerId': { $type: 'objectId' } },
      { projection: NAMED },
    )
    .toArray();
  if (rows.length === 0) return;
  const managers = await EmployeeModel.collection
    .find<{ _id: Types.ObjectId; code: string; userId?: Types.ObjectId | null }>(
      { _id: { $in: rows.flatMap((row) => row.employment.personalManagerId ?? []) } },
      { projection: { code: 1, userId: 1 } },
    )
    .toArray();
  const managerById = new Map(managers.map((manager) => [String(manager._id), manager]));
  await write(
    rows.map((row) => {
      const { personalManagerId, managerId } = row.employment;
      const manager = managerById.get(String(personalManagerId));
      return {
        row,
        endsLine: true,
        endsFile: managerId != null && (manager === undefined || same(manager.userId, managerId)),
        code: manager?.code ?? null,
      };
    }),
    'workforce-import',
    by,
  );
};

/**
 * End every line and every file that names this manager. An erased one is named nowhere afterwards; one
 * who only left stays on the files of others who left too, as part of their history.
 */
export const forgetManager = async (
  manager: { id: Types.ObjectId; userId: Types.ObjectId | null; code: string | null },
  source: Source,
  by: string,
): Promise<void> => {
  const rows = await EmployeeModel.collection
    .find<Named>(
      {
        ...(source === 'purge' ? {} : { status: { $ne: 'exited' } }),
        $or: [
          { 'employment.personalManagerId': manager.id },
          ...(manager.userId === null ? [] : [{ 'employment.managerId': manager.userId }]),
        ],
      },
      { projection: NAMED },
    )
    .toArray();
  await write(
    rows.map((row) => ({
      row,
      endsLine: same(row.employment.personalManagerId, manager.id),
      endsFile: same(row.employment.managerId, manager.userId),
      code: manager.code,
    })),
    source,
    by,
  );
};
