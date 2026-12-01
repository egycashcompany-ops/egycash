// The import's weapon-licence pass (SEC-3b, ADR-042).
//
// «رخصة السلاح» and «تاريخ انتهاء رخصة السلاح» are still two columns of the owner's workbook, and
// they still mean what they meant. What changed is where they land: `security_weapon_licenses`,
// the Security module's register, instead of `officer.weaponLicense` on the employee.
//
// ONE PASS AT THE END, not a write threaded through each person. Every row the file named is
// resolved to an employee in one read and planned in one call, which keeps the rule in one place:
// `planWeaponLicenceBackfill`, the same function the one-off backfill uses. That matters more than
// it looks — it means the import and the migration cannot disagree about what «motorcycle» is, or
// about whether a holder who already has a licence gets a second one.
//
// IDEMPOTENT, like everything else in this importer: the planner skips a (employee, ownership) the
// register already holds, so running the same workbook twice files nothing the second time.
import { Types } from 'mongoose';
import { employeeRepository } from '../modules/hr/employee-management/employees';
import { securityWeaponLicenseRepository } from '../modules/security/weapon-licenses';
import {
  heldKey,
  planWeaponLicenceBackfill,
  type HrWeaponLicenceRow,
} from '../weapon-licence-backfill/plan';
import { type SourceRow } from './plan';

export interface WeaponLicenceOutcome {
  /** Rows the workbook carried a licence on, whatever happened to them. */
  inFile: number;
  /** Filed in the register by this run. Zero on a preview. */
  filed: number;
  /** The register already held that holder's licence of that ownership — a re-run, or the backfill. */
  alreadyHeld: number;
  /** Named in the file but not resolvable to an employee: nothing was written for them. */
  unknownEmployees: string[];
  /** HR's third `type` value, which is a data-entry slip and has no half here (§9 Q8). */
  unmapped: { employeeCode: string; type: string }[];
}

export const EMPTY_WEAPON_LICENCE_OUTCOME: WeaponLicenceOutcome = {
  inFile: 0,
  filed: 0,
  alreadyHeld: 0,
  unknownEmployees: [],
  unmapped: [],
};

/**
 * File every weapon licence the workbook carries, for the people it names.
 *
 * `write` false is the preview: everything is read, resolved and planned, and nothing is written —
 * the same path, so a preview cannot be reassuring about something a run would do differently.
 */
export const fileWeaponLicences = async (
  rows: readonly SourceRow[],
  opts: { write: boolean; actorId: string | null },
): Promise<WeaponLicenceOutcome> => {
  // A row with no employee code names nobody we can file against. The plan has already rejected it
  // as a person; it is skipped here for the same reason rather than reported a second time.
  const carrying = rows.filter(
    (row): row is SourceRow & { code: string } =>
      row.officer.weaponLicenseType !== null && typeof row.code === 'string' && row.code !== '',
  );
  if (carrying.length === 0) return EMPTY_WEAPON_LICENCE_OUTCOME;

  // One read for the whole file, whatever its length.
  const employees = await employeeRepository.findPlacementByCodesSystem(
    carrying.map((row) => row.code),
  );
  const byCode = new Map(employees.map((employee) => [employee.code, employee]));

  const unknownEmployees: string[] = [];
  const planRows: HrWeaponLicenceRow[] = [];
  for (const row of carrying) {
    const employee = byCode.get(row.code);
    if (employee === undefined) {
      // The person was not written — a preview, a refused addition, a failed placement. Reported,
      // never guessed at: a licence filed against nobody is worse than a licence not filed.
      unknownEmployees.push(row.code);
      continue;
    }
    planRows.push({
      employeeId: String(employee._id),
      code: row.code,
      branchId: employee.branchId === null ? null : String(employee.branchId),
      type: row.officer.weaponLicenseType as string,
      expiry: row.officer.weaponLicenseExpiry,
    });
  }

  const existing = await securityWeaponLicenseRepository.listByEmployeesSystem(
    planRows.map((row) => row.employeeId),
  );
  const held = new Set<string>();
  for (const [employeeId, docs] of existing) {
    for (const doc of docs) held.add(heldKey(employeeId, doc.ownership));
  }

  const plan = planWeaponLicenceBackfill(planRows, held);
  const outcome: WeaponLicenceOutcome = {
    inFile: carrying.length,
    filed: 0,
    alreadyHeld: plan.alreadyHeld.length,
    unknownEmployees,
    unmapped: plan.unmapped,
  };
  if (!opts.write || plan.create.length === 0) return outcome;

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
    { by: opts.actorId },
  );
  return { ...outcome, filed: result.inserted.length };
};
