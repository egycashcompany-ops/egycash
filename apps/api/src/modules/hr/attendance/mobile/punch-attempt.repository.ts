// Refused-attempt data access (D13). Append-only: a create, two reads, and nothing else.
import { Types, type FilterQuery } from 'mongoose';
import {
  type ListRefusedPunchAttemptsQuery,
  type MobilePunchKind,
  type MobilePunchRefusal,
  type Paginated,
} from '@ecms/contracts';
import { BaseRepository } from '../../../../shared/base/base.repository';
import { type ScopeSelector } from '../../../../shared/types';
import { PunchAttemptModel, type PunchAttemptDoc } from './punch-attempt.model';

class PunchAttemptRepository extends BaseRepository<PunchAttemptDoc> {
  constructor() {
    // Evidence never soft-deletes (D9's rule, carried over); the TTL is the only removal. The
    // axis is the employee's branch, as on the punches beside it.
    super(PunchAttemptModel, { branchField: 'employeeBranchId', softDelete: false });
  }

  /**
   * Was this refusal already stored for the person since `since`? The phone reports what it found
   * on its own (no location, not a phone) every time the card is opened; one row per kind and
   * reason per window is the record, the rest is noise.
   */
  async storedSinceSystem(input: {
    employeeId: string;
    kind: MobilePunchKind;
    reason: MobilePunchRefusal;
    since: Date;
  }): Promise<boolean> {
    const found = await PunchAttemptModel.exists({
      employeeId: new Types.ObjectId(input.employeeId),
      kind: input.kind,
      reason: input.reason,
      at: { $gte: input.since },
    }).exec();
    return found !== null;
  }

  /** HR's review: newest first, narrowed by date range, reason or person — and by scope. */
  async listFiltered(
    query: ListRefusedPunchAttemptsQuery,
    scope: ScopeSelector,
  ): Promise<Paginated<PunchAttemptDoc>> {
    const filter: FilterQuery<PunchAttemptDoc> = {};
    if (query.employeeId !== undefined) filter.employeeId = new Types.ObjectId(query.employeeId);
    if (query.reason !== undefined) filter.reason = query.reason;
    if (query.from !== undefined || query.to !== undefined) {
      filter.at = {
        ...(query.from === undefined ? {} : { $gte: query.from }),
        ...(query.to === undefined ? {} : { $lte: query.to }),
      };
    }
    return this.list({
      filter,
      page: query.page,
      pageSize: query.pageSize,
      sortBy: 'at',
      sortDir: 'desc',
      sortableFields: ['at'],
      scope,
    });
  }
}

export const punchAttemptRepository = new PunchAttemptRepository();
