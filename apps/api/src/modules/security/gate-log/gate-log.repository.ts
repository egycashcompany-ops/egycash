// The two gate logs' reads (SEC-5, design §3.3, §3.4).
//
// Branch-scoped on the denormalized branch, as every register in this module is: a branch's gate
// book is read by whoever holds the key in that branch, and «من بالداخل الآن» means «inside the
// branches you can see».
import { type FilterQuery } from 'mongoose';
import { Types } from 'mongoose';
import { type Paginated } from '@ecms/contracts';
import { BaseRepository } from '../../../shared/base/base.repository';
import { type ScopeSelector } from '../../../shared/types';
import {
  SecurityEquipmentMovementModel,
  SecurityVisitorVisitModel,
  type SecurityEquipmentMovementDoc,
  type SecurityVisitorVisitDoc,
} from './gate-log.model';

const oid = (id: string): Types.ObjectId => new Types.ObjectId(id);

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
    const filter: FilterQuery<SecurityVisitorVisitDoc> = {
      ...(query.branchId === undefined ? {} : { branchId: oid(query.branchId) }),
      ...(query.departmentId === undefined ? {} : { departmentId: oid(query.departmentId) }),
      ...(window === undefined ? {} : { visitDate: window }),
      // `inside: false` is «everybody who HAS gone out», which is a real question on a day's
      // sheet — so the flag is read as a filter either way rather than only when true.
      ...(query.inside === undefined ? {} : { exitedAt: query.inside ? null : { $ne: null } }),
      ...(query.cardHeld === undefined ? {} : { cardHeld: query.cardHeld }),
      // Free text over the visitor's name only: a visitor has no code and no record of their own.
      ...(query.search === undefined || query.search === ''
        ? {}
        : { visitorName: { $regex: query.search, $options: 'i' } }),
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

  /** How many are inside right now, per branch — the dashboard's figure (§8). */
  async countInside(scope: ScopeSelector): Promise<number> {
    return this.model.countDocuments(this.baseFilter(scope, { exitedAt: null })).exec();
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
    const filter: FilterQuery<SecurityEquipmentMovementDoc> = {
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
      ...(query.search === undefined || query.search === ''
        ? {}
        : { equipmentName: { $regex: query.search, $options: 'i' } }),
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

  /** «تحت الإصلاح» as one number, for the dashboard (§8). */
  async countUnderRepair(scope: ScopeSelector): Promise<number> {
    return this.model
      .countDocuments(
        this.baseFilter(scope, { direction: 'out', returnedAt: null, exitReason: 'repair' }),
      )
      .exec();
  }
}

export const securityVisitorVisitRepository = new SecurityVisitorVisitRepository();
export const securityEquipmentMovementRepository = new SecurityEquipmentMovementRepository();
