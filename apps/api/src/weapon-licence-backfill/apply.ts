// The ADR-042 backfill, run: read HR's field, read what Security already holds, plan, and — only
// when asked — write.
//
// It lives OUTSIDE both modules, next to `org-catalog-migration/` and `workforce-import/`, because
// it copies HR's data into Security's collection and belongs to neither: the module boundaries
// (ADR-003) forbid either one reaching across, and a migration is exactly the thing that has to.
import { Types } from 'mongoose';
import { logger } from '../infrastructure/logging/logger';
// Through the feature BARRELS, never the model or repository files, as `org-catalog-migration`
// does: a migration is a consumer of the two modules, not a second copy of their internals.
import { employeeRepository, type EmployeeDoc } from '../modules/hr/employee-management/employees';
import { securityWeaponLicenseRepository } from '../modules/security/weapon-licenses';
import {
  droppedPersonalExpiries,
  heldKey,
  planWeaponLicenceBackfill,
  type HrWeaponLicenceRow,
  type WeaponLicenceBackfillPlan,
} from './plan';

export interface WeaponLicenceBackfillReport {
  plan: WeaponLicenceBackfillPlan;
  /** Employee records carrying a weapon licence at all — the population the plan was made from. */
  holders: number;
  /** HR expiry dates on a PERSONAL licence, which the new shape has no field for. */
  droppedExpiries: { employeeCode: string; expiry: string }[];
  /** Rows actually inserted. Zero on a dry run, by construction. */
  written: number;
}

/** HR's document → the plan's input. The only place this migration reads HR's field shape. */
const toRow = (employee: EmployeeDoc): HrWeaponLicenceRow | null => {
  const licence = employee.officer?.weaponLicense ?? null;
  if (licence === null) return null;
  return {
    employeeId: String(employee._id),
    code: employee.code,
    branchId: employee.branchId === null ? null : String(employee.branchId),
    type: licence.type,
    expiry: licence.expiry ?? null,
  };
};

/**
 * Plan it, and write it when `write` is true.
 *
 * NOT AUDITED ROW BY ROW, deliberately. Every inserted row records `createdBy` (the actor the CLI
 * resolved), which answers "who put this here"; five hundred audit entries from one migration would
 * bury the trail of the licences people actually file afterwards. The report file and the log are
 * this run's record, which is the posture `migrate:org-catalog` takes.
 */
export const runWeaponLicenceBackfill = async (options: {
  write: boolean;
  actorId: string | null;
}): Promise<WeaponLicenceBackfillReport> => {
  const employees = await employeeRepository.findWeaponLicenceHoldersSystem();
  const rows = employees.flatMap((employee) => {
    const row = toRow(employee);
    return row === null ? [] : [row];
  });

  // What the new collection already holds for these people — ONE read for all of them.
  const existing = await securityWeaponLicenseRepository.listByEmployeesSystem(
    rows.map((row) => row.employeeId),
  );
  const held = new Set<string>();
  for (const [employeeId, docs] of existing) {
    for (const doc of docs) held.add(heldKey(employeeId, doc.ownership));
  }

  const plan = planWeaponLicenceBackfill(rows, held);
  const report: WeaponLicenceBackfillReport = {
    plan,
    holders: rows.length,
    droppedExpiries: droppedPersonalExpiries(rows).map((dropped) => ({
      employeeCode: dropped.employeeCode,
      expiry: dropped.expiry.toISOString().slice(0, 10),
    })),
    written: 0,
  };
  if (!options.write || plan.create.length === 0) return report;

  const result = await securityWeaponLicenseRepository.createManyUnordered(
    plan.create.map((row) => ({
      employeeId: new Types.ObjectId(row.employeeId),
      employeeCode: row.employeeCode,
      branchId: row.branchId === null ? null : new Types.ObjectId(row.branchId),
      ownership: row.ownership,
      weaponRef: null,
      notes: null,
      kind: null,
      issuedAt: null,
      renewedAt: null,
      expiresAt: row.expiresAt,
      militaryExemption: null,
      renewed: null,
    })),
    { by: options.actorId },
  );
  report.written = result.inserted.length;
  if (result.duplicateIndexes.length > 0) {
    // There is no unique index on (employee, ownership) — a person may legitimately hold two
    // company licences over time — so this should be unreachable. Logged rather than swallowed,
    // because an unreachable branch that fires is the most interesting thing in the run.
    logger.warn(
      { rows: result.duplicateIndexes.length },
      'weapon licence backfill: rows an index refused — expected none',
    );
  }
  return report;
};
