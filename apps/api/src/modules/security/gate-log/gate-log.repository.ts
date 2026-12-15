// The two gate logs' reads (SEC-5, design §3.3, §3.4).
//
// Branch-scoped on the denormalized branch, as every register in this module is: a branch's gate
// book is read by whoever holds the key in that branch, and «من بالداخل الآن» means «inside the
// branches you can see».
import { type QueryFilter } from 'mongoose';
import { Types } from 'mongoose';
import { type Paginated } from '@ecms/contracts';
import { BaseRepository } from '../../../shared/base/base.repository';
import { type ScopeSelector } from '../../../shared/types';
import { registerSearchPattern } from '../../../shared/utils/register-search';
import {
  SecurityEquipmentMovementModel,
  SecurityVisitorVisitModel,
  type SecurityEquipmentMovementDoc,
  type SecurityVisitorVisitDoc,
} from './gate-log.model';

const oid = (id: string): Types.ObjectId => new Types.ObjectId(id);

/**
 * The dashboard's branch filter, ANDed with whatever the reader's scope already allows (SEC-6).
 *
 * It can only ever NARROW: `baseFilter` applies the scope beside it, so a reader asking for a
 * branch their key does not reach gets an empty intersection rather than somebody else's figures.
 */
const branchFilter = (branchId: string | undefined): Record<string, unknown> =>
  branchId === undefined ? {} : { branchId: oid(branchId) };

/** A Cairo-day window, inclusive at both ends — `visitDate` and `movementDate` are `YYYY-MM-DD`. */
const dayWindow = (from?: string, to?: string): Record<string, string> | undefined => {
  if (from === undefined && to === undefined) return undefined;
  return {
    ...(from === undefined ? {} : { $gte: from }),
    ...(to === undefined ? {} : { $lte: to }),
  };
};

class SecurityVisitorVisitRepository extends BaseRepository<SecurityVisitorVisitDoc> {
  constructor() {
    super(SecurityVisitorVisitModel, { branchField: 'branchId' });
  }

  async listPage(
    query: {
      page: number;
      pageSize: number;
      search?: string | undefined;
      branchId?: string | undefined;
      departmentId?: string | undefined;
      from?: string | undefined;
      to?: string | undefined;
      inside?: boolean | undefined;
      cardHeld?: boolean | undefined;
      sortBy?: string | undefined;
      sortDir?: 'asc' | 'desc' | undefined;
    },
    scope: ScopeSelector,
  ): Promise<Paginated<SecurityVisitorVisitDoc>> {
    const window = dayWindow(query.from, query.to);
    const pattern = query.search === undefined ? null : registerSearchPattern(query.search);
    const filter: QueryFilter<SecurityVisitorVisitDoc> = {
      ...(query.branchId === undefined ? {} : { branchId: oid(query.branchId) }),
      ...(query.departmentId === undefined ? {} : { departmentId: oid(query.departmentId) }),
      ...(window === undefined ? {} : { visitDate: window }),
      // `inside: false` is «everybody who HAS gone out», which is a real question on a day's
      // sheet — so the flag is read as a filter either way rather than only when true.
      ...(query.inside === undefined ? {} : { exitedAt: query.inside ? null : { $ne: null } }),
      ...(query.cardHeld === undefined ? {} : { cardHeld: query.cardHeld }),
      // Free text over the visitor's name only: a visitor has no code and no record of their own.
      // The register rule: literally, a digit in any set (DB review 2026-12).
      ...(pattern === null ? {} : { visitorName: pattern }),
    };
    return this.list({
      filter,
      page: query.page,
      pageSize: query.pageSize,
      scope,
      ...(query.sortBy === undefined ? {} : { sortBy: query.sortBy }),
      ...(query.sortDir === undefined ? {} : { sortDir: query.sortDir }),
      sortableFields: ['serial', 'enteredAt', 'visitorName', 'createdAt'],
    });
  }

  /** The sweep's read: open or closed, older than a day, across every branch (§9 Q7). */
  async idsEnteredBefore(cutoff: Date, limit: number): Promise<Types.ObjectId[]> {
    const rows = await this.model
      .find({ enteredAt: { $lt: cutoff }, isDeleted: false })
      .select({ _id: 1 })
      .limit(limit)
      .lean<{ _id: Types.ObjectId }[]>()
      .exec();
    return rows.map((row) => row._id);
  }

  /** «إجمالى عدد الزائرين» over a period — the sixth report (§8). */
  async countOverPeriod(
    from: string | undefined,
    to: string | undefined,
    scope: ScopeSelector,
    branchId?: string,
  ): Promise<number> {
    const when = dayWindow(from, to);
    return this.model
      .countDocuments(
        this.baseFilter(scope, {
          ...branchFilter(branchId),
          ...(when === undefined ? {} : { visitDate: when }),
        }),
      )
      .exec();
  }

  /** How many are inside right now, per branch — the dashboard's figure (§8). */
  async countInside(scope: ScopeSelector, branchId?: string): Promise<number> {
    return this.model
      .countDocuments(this.baseFilter(scope, { ...branchFilter(branchId), exitedAt: null }))
      .exec();
  }
}

class SecurityEquipmentMovementRepository extends BaseRepository<SecurityEquipmentMovementDoc> {
  constructor() {
    super(SecurityEquipmentMovementModel, { branchField: 'branchId' });
  }

  async listPage(
    query: {
      page: number;
      pageSize: number;
      search?: string | undefined;
      branchId?: string | undefined;
      departmentId?: string | undefined;
      from?: string | undefined;
      to?: string | undefined;
      direction?: 'in' | 'out' | undefined;
      exitReason?: 'repair' | 'transfer' | 'permanent' | undefined;
      out?: boolean | undefined;
      sortBy?: string | undefined;
      sortDir?: 'asc' | 'desc' | undefined;
    },
    scope: ScopeSelector,
  ): Promise<Paginated<SecurityEquipmentMovementDoc>> {
    const window = dayWindow(query.from, query.to);
    const pattern = query.search === undefined ? null : registerSearchPattern(query.search);
    const filter: QueryFilter<SecurityEquipmentMovementDoc> = {
      ...(query.branchId === undefined ? {} : { branchId: oid(query.branchId) }),
      ...(query.departmentId === undefined ? {} : { departmentId: oid(query.departmentId) }),
      ...(window === undefined ? {} : { movementDate: window }),
      ...(query.direction === undefined ? {} : { direction: query.direction }),
      ...(query.exitReason === undefined ? {} : { exitReason: query.exitReason }),
      // STILL OUT. With `exitReason: 'repair'` beside it this is «تحت الإصلاح» — the whole of §9
      // Q5's answer, as a filter over the two directions the sheet already has.
      ...(query.out === undefined
        ? {}
        : query.out
          ? { direction: 'out', returnedAt: null }
          : { returnedAt: { $ne: null } }),
      ...(pattern === null ? {} : { equipmentName: pattern }),
    };
    return this.list({
      filter,
      page: query.page,
      pageSize: query.pageSize,
      scope,
      ...(query.sortBy === undefined ? {} : { sortBy: query.sortBy }),
      ...(query.sortDir === undefined ? {} : { sortDir: query.sortDir }),
      sortableFields: ['serial', 'movedAt', 'equipmentName', 'createdAt'],
    });
  }

  /**
   * «دخول» and «خروج» over a period, in ONE aggregation — two thirds of the seventh report (§8).
   *
   * Counted by the direction the movement OPENED in, which is what the owner's sheet counts: a
   * machine that went out in March and came back in April is one exit in March, not an exit and an
   * arrival. Its coming back is the closing of that row, not a movement of its own.
   */
  async countByDirectionOverPeriod(
    from: string | undefined,
    to: string | undefined,
    scope: ScopeSelector,
    branchId?: string,
  ): Promise<Record<string, number>> {
    const when = dayWindow(from, to);
    const rows = await this.model
      .aggregate<{ _id: string; count: number }>([
        {
          $match: this.baseFilter(scope, {
            ...branchFilter(branchId),
            ...(when === undefined ? {} : { movementDate: when }),
          }),
        },
        { $group: { _id: '$direction', count: { $sum: 1 } } },
      ])
      .exec();
    return Object.fromEntries(rows.map((row) => [String(row._id), row.count]));
  }

  /** «تحت الإصلاح» as one number, for the dashboard (§8). */
  async countUnderRepair(scope: ScopeSelector, branchId?: string): Promise<number> {
    return this.model
      .countDocuments(
        this.baseFilter(scope, {
          ...branchFilter(branchId),
          direction: 'out',
          returnedAt: null,
          exitReason: 'repair',
        }),
      )
      .exec();
  }
}

export const securityVisitorVisitRepository = new SecurityVisitorVisitRepository();
export const securityEquipmentMovementRepository = new SecurityEquipmentMovementRepository();
