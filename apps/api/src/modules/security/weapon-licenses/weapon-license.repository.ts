import { Types, type FilterQuery } from 'mongoose';
import { BaseRepository } from '../../../shared/base/base.repository';
import { type ScopeSelector } from '../../../shared/types';
import { SecurityWeaponLicenseModel, type SecurityWeaponLicenseDoc } from './weapon-license.model';

const oid = (id: string): Types.ObjectId => new Types.ObjectId(id);

class SecurityWeaponLicenseRepository extends BaseRepository<SecurityWeaponLicenseDoc> {
  constructor() {
    // Branch-scoped on the denormalized branch: a branch-scoped `weaponLicense.view` reads the
    // licences of the people HR places in its branches (model header on why it is denormalized).
    super(SecurityWeaponLicenseModel, { branchField: 'branchId' });
  }

  /** Every live licence of one person, newest expiry first — the security card's question. */
  async listByEmployee(
    employeeId: string,
    scope?: ScopeSelector,
  ): Promise<SecurityWeaponLicenseDoc[]> {
    return this.model
      .find(
        this.baseFilter(scope, {
          employeeId: oid(employeeId),
        } as FilterQuery<SecurityWeaponLicenseDoc>),
      )
      .sort({ expiresAt: -1 })
      .lean<SecurityWeaponLicenseDoc[]>()
      .exec();
  }

  /**
   * The licences of MANY people at once — id → their licences. One query per page instead of one
   * per row, the posture every batch read in this codebase takes.
   *
   * Unscoped on purpose: the caller has already bounded the population (it holds the ids), and
   * the one consumer is the platform seam, which answers a fact rather than opening a register.
   */
  async listByEmployeesSystem(
    employeeIds: readonly string[],
  ): Promise<Map<string, SecurityWeaponLicenseDoc[]>> {
    const valid = employeeIds.filter((id) => Types.ObjectId.isValid(id));
    if (valid.length === 0) return new Map();
    const rows = await this.model
      .find({ employeeId: { $in: valid.map(oid) }, isDeleted: false })
      .sort({ expiresAt: -1 })
      .lean<SecurityWeaponLicenseDoc[]>()
      .exec();
    const byEmployee = new Map<string, SecurityWeaponLicenseDoc[]>();
    for (const row of rows) {
      const key = String(row.employeeId);
      byEmployee.set(key, [...(byEmployee.get(key) ?? []), row]);
    }
    return byEmployee;
  }
}

export const securityWeaponLicenseRepository = new SecurityWeaponLicenseRepository();
