import { Types, type FilterQuery } from 'mongoose';
import { BaseRepository } from '../../../shared/base/base.repository';
import { type ScopeSelector } from '../../../shared/types';
import { SecurityWeaponLicenseModel, type SecurityWeaponLicenseDoc } from './weapon-license.model';

const oid = (id: string): Types.ObjectId => new Types.ObjectId(id);

/**
 * The dashboard's branch filter, ANDed with whatever the reader's scope already allows (SEC-6).
 *
 * It can only ever NARROW: `baseFilter` applies the scope beside it, so a reader asking for a
 * branch their key does not reach gets an empty intersection rather than somebody else's figures.
 */
const branchFilter = (branchId: string | undefined): Record<string, unknown> =>
  branchId === undefined ? {} : { branchId: oid(branchId) };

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

  /**
   * «إجمالى عدد رخص السلاح» — company and personal in ONE aggregation (SEC-6, §8).
   *
   * One round trip for both figures rather than two counts: they are the same scan with a
   * different value of the same field, and a dashboard that asked twice would be asking the
   * database to read the register twice to tell a reader one thing.
   */
  async countByOwnership(
    scope?: ScopeSelector,
    branchId?: string,
  ): Promise<Record<string, number>> {
    const rows = await this.model
      .aggregate<{ _id: string; count: number }>([
        { $match: this.baseFilter(scope, branchFilter(branchId)) },
        { $group: { _id: '$ownership', count: { $sum: 1 } } },
      ])
      .exec();
    return Object.fromEntries(rows.map((row) => [String(row._id), row.count]));
  }

  /**
   * Licences already lapsed or inside the warning window — the renewal queue (§5.3).
   *
   * A licence with NO expiry on file is not counted: the register cannot say it is expiring, and a
   * renewal queue that listed every dateless personal licence for ever would be a queue nobody
   * reads. The weapon register's own screen shows the gap instead.
   */
  async countExpiring(cutoff: Date, scope?: ScopeSelector, branchId?: string): Promise<number> {
    return this.model
      .countDocuments(
        this.baseFilter(scope, {
          ...branchFilter(branchId),
          expiresAt: { $ne: null, $lte: cutoff },
        }),
      )
      .exec();
  }

  /**
   * The expiry sweep's page — the same window, as rows rather than a count (§5.3).
   *
   * UNSCOPED, and `System` says so: a sweep reads on nobody's behalf. There is no request, no
   * reader and no branch to narrow to, and a scoped sweep would announce a licence to the
   * department only when a branch manager happened to be logged in.
   *
   * Oldest expiry first, so the most urgent licence is announced on the first pass even if the
   * window ever holds more than one page. The bound is the sweep's own batch: the register is a
   * few hundred rows, and anything past the page is taken on the next tick.
   */
  async findExpiringSystem(cutoff: Date, limit: number): Promise<SecurityWeaponLicenseDoc[]> {
    return this.model
      .find({ isDeleted: false, expiresAt: { $ne: null, $lte: cutoff } })
      .sort({ expiresAt: 1 })
      .limit(limit)
      .lean<SecurityWeaponLicenseDoc[]>()
      .exec();
  }
}

export const securityWeaponLicenseRepository = new SecurityWeaponLicenseRepository();
