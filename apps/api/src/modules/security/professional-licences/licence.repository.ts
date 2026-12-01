import { ymdToUtcDate } from '@ecms/contracts';
import { Types, type FilterQuery } from 'mongoose';
import { BaseRepository } from '../../../shared/base/base.repository';
import { type ScopeSelector } from '../../../shared/types';
import {
  SecurityProfessionalLicenceModel,
  type SecurityProfessionalLicenceDoc,
} from './licence.model';

const oid = (id: string): Types.ObjectId => new Types.ObjectId(id);

/**
 * The dashboard's branch filter, ANDed with whatever the reader's scope already allows (SEC-6).
 *
 * It can only ever NARROW: `baseFilter` applies the scope beside it, so a reader asking for a
 * branch their key does not reach gets an empty intersection rather than somebody else's figures.
 */
const branchFilter = (branchId: string | undefined): Record<string, unknown> =>
  branchId === undefined ? {} : { branchId: oid(branchId) };

class SecurityProfessionalLicenceRepository extends BaseRepository<SecurityProfessionalLicenceDoc> {
  constructor() {
    // Branch-scoped on the denormalized branch, as the weapon register is: a branch-scoped
    // `professionalLicence.view` reads the licences of the people HR places in its branches.
    super(SecurityProfessionalLicenceModel, { branchField: 'branchId' });
  }

  /** This person's cycles, newest first — «فين رخصة فلان؟» and the history behind it. */
  async listByEmployee(
    employeeId: string,
    scope?: ScopeSelector,
  ): Promise<SecurityProfessionalLicenceDoc[]> {
    return this.model
      .find(
        this.baseFilter(scope, {
          employeeId: oid(employeeId),
        } as FilterQuery<SecurityProfessionalLicenceDoc>),
      )
      .sort({ createdAt: -1 })
      .lean<SecurityProfessionalLicenceDoc[]>()
      .exec();
  }

  /**
   * The person's CURRENT cycle, or null — the newest row, whatever state it is in.
   *
   * Unscoped on purpose: the two callers both already know whose file they are in (the service has
   * just resolved the holder, or the hire hook is opening one), and a scope check here would be
   * the same check twice in the same request.
   */
  async currentForEmployee(employeeId: string): Promise<SecurityProfessionalLicenceDoc | null> {
    if (!Types.ObjectId.isValid(employeeId)) return null;
    return this.model
      .findOne({ employeeId: oid(employeeId), isDeleted: false })
      .sort({ createdAt: -1 })
      .lean<SecurityProfessionalLicenceDoc>()
      .exec();
  }

  /**
   * The cycles of MANY people at once — id → their cycles, newest first.
   *
   * One query per page instead of one per row, the posture every batch read in this codebase
   * takes. Unscoped on purpose: the one consumer is the platform seam, which answers a fact about
   * people the caller already named rather than opening a register (`licence.seam.ts` says why).
   */
  async listByEmployeesSystem(
    employeeIds: readonly string[],
  ): Promise<Map<string, SecurityProfessionalLicenceDoc[]>> {
    const valid = employeeIds.filter((id) => Types.ObjectId.isValid(id));
    if (valid.length === 0) return new Map();
    const rows = await this.model
      .find({ employeeId: { $in: valid.map(oid) }, isDeleted: false })
      .sort({ createdAt: -1 })
      .lean<SecurityProfessionalLicenceDoc[]>()
      .exec();
    const byEmployee = new Map<string, SecurityProfessionalLicenceDoc[]>();
    for (const row of rows) {
      const key = String(row.employeeId);
      byEmployee.set(key, [...(byEmployee.get(key) ?? []), row]);
    }
    return byEmployee;
  }

  /**
   * Link one of SEC-2a's letters to a cycle.
   *
   * `$addToSet` on the letter id would not help — the subdocument carries a timestamp, so two
   * pushes of the same letter are two different values. The service checks for the letter first;
   * this is the write, and it bumps no version because filing a paper against a cycle is not an
   * edit a clerk could collide with.
   */
  async pushDocument(
    id: string,
    document: SecurityProfessionalLicenceDoc['documents'][number],
  ): Promise<void> {
    await this.model.updateOne({ _id: oid(id) }, { $push: { documents: document } }).exec();
  }

  /** How many cycles sit in each stage — the dashboard's row, and SEC-6's. */
  async countByStage(scope?: ScopeSelector): Promise<Record<string, number>> {
    return this.countByStatus({}, scope);
  }

  /**
   * «رخص مزاولة المهنة المؤقتة / المؤمنة» — the two figures the owner's sheet counts (SEC-6, §8).
   *
   * ISSUED AND NOT LAPSED, which is the whole subtlety. A cycle at «مقدَّمة للقسم» holds no
   * licence, and one whose date has passed holds no licence either — so counting rows by `kind`
   * alone would report a packet at a police station and a licence that ran out last year as live
   * ones, which is the number the department would act on. The same rule the crew board's flags
   * use (`practising.ts`), asked of the whole register at once.
   */
  async countLiveByKind(
    today: string,
    scope?: ScopeSelector,
    branchId?: string,
  ): Promise<Record<string, number>> {
    const rows = await this.model
      .aggregate<{ _id: string | null; count: number }>([
        {
          $match: this.baseFilter(scope, {
            ...branchFilter(branchId),
            status: 'issued',
            $or: [{ expiresAt: null }, { expiresAt: { $gte: ymdToUtcDate(today) } }],
          }),
        },
        { $group: { _id: '$kind', count: { $sum: 1 } } },
      ])
      .exec();
    return Object.fromEntries(rows.map((row) => [String(row._id), row.count]));
  }

  /**
   * Issued licences already lapsed or inside the warning window — the renewal queue (§5.3).
   *
   * Only `issued` rows: a cycle still being extracted is not a licence that is expiring, it is a
   * licence that does not exist yet, and putting it in a renewal queue would tell a clerk to renew
   * something nobody has.
   */
  async countExpiring(cutoff: Date, scope?: ScopeSelector, branchId?: string): Promise<number> {
    return this.model
      .countDocuments(
        this.baseFilter(scope, {
          ...branchFilter(branchId),
          status: 'issued',
          expiresAt: { $ne: null, $lte: cutoff },
        }),
      )
      .exec();
  }

  /**
   * The expiry sweep's page — the same window as the count above, as rows (§5.3).
   *
   * UNSCOPED, and `System` says so, for the reason the weapon register's twin gives: a sweep reads
   * on nobody's behalf, so there is no branch to narrow to. `issued` for the reason the count
   * gives: a packet still at a police station is not a licence that is running out.
   */
  async findExpiringSystem(cutoff: Date, limit: number): Promise<SecurityProfessionalLicenceDoc[]> {
    return this.model
      .find({ isDeleted: false, status: 'issued', expiresAt: { $ne: null, $lte: cutoff } })
      .sort({ expiresAt: 1 })
      .limit(limit)
      .lean<SecurityProfessionalLicenceDoc[]>()
      .exec();
  }
}

export const securityProfessionalLicenceRepository = new SecurityProfessionalLicenceRepository();
