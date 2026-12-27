// Refused-attempt data access (D13). Append-only: a create, three reads, and nothing else.
import { Types, type QueryFilter } from 'mongoose';
import {
  type ListRefusedPunchAttemptsQuery,
  type MobilePunchKind,
  type MobilePunchRefusal,
  type Paginated,
  type RefusedAttemptsByAreaQuery,
} from '@ecms/contracts';
import { BaseRepository } from '../../../../shared/base/base.repository';
import { type ScopeSelector } from '../../../../shared/types';
import { PunchAttemptModel, type PunchAttemptDoc } from './punch-attempt.model';

/** One person's `outsideAreas` refusals nearest to one area, as the summary reads them. */
export interface AreaRefusalsOfPerson {
  /** Null when no area was active to measure against. */
  areaId: Types.ObjectId | null;
  /** The area's name as the last of these attempts stored it. */
  areaName: string | null;
  employeeId: Types.ObjectId;
  attempts: number;
  /** The first attempt of each Cairo day: when, how far, and how rough the phone said it was. */
  firsts: { at: Date; distanceMeters: number | null; accuracyMeters: number | null }[];
}

const between = (query: { from?: Date | undefined; to?: Date | undefined }) =>
  query.from === undefined && query.to === undefined
    ? {}
    : {
        at: {
          ...(query.from === undefined ? {} : { $gte: query.from }),
          ...(query.to === undefined ? {} : { $lte: query.to }),
        },
      };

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

  /** HR's review: newest first, narrowed by date range, reason, person or area — and by scope. */
  async listFiltered(
    query: ListRefusedPunchAttemptsQuery,
    scope: ScopeSelector,
  ): Promise<Paginated<PunchAttemptDoc>> {
    const filter: QueryFilter<PunchAttemptDoc> = { ...between(query) };
    if (query.employeeId !== undefined) filter.employeeId = new Types.ObjectId(query.employeeId);
    if (query.reason !== undefined) filter.reason = query.reason;
    if (query.areaId !== undefined) filter['nearestArea.id'] = new Types.ObjectId(query.areaId);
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

  /**
   * The period's `outsideAreas` refusals, one row for each person and nearest area. The database
   * gathers them — a period can hold tens of thousands of presses, and what comes back is bounded by
   * people and days. The days are Cairo's: a guard refused at 23:50 and at 00:10 was refused twice.
   */
  async outsideByAreaAndPerson(
    query: RefusedAttemptsByAreaQuery,
    scope: ScopeSelector,
  ): Promise<AreaRefusalsOfPerson[]> {
    const reason: MobilePunchRefusal = 'outsideAreas';
    return PunchAttemptModel.aggregate<AreaRefusalsOfPerson>([
      { $match: this.baseFilter(scope, { reason, ...between(query) }) },
      { $sort: { at: 1 } },
      {
        $group: {
          _id: {
            areaId: { $ifNull: ['$nearestArea.id', null] },
            employeeId: '$employeeId',
            day: { $dateToString: { date: '$at', format: '%Y-%m-%d', timezone: 'Africa/Cairo' } },
          },
          areaName: { $last: '$nearestArea.name' },
          attempts: { $sum: 1 },
          at: { $first: '$at' },
          distanceMeters: { $first: '$nearestArea.distanceMeters' },
          accuracyMeters: { $first: '$position.accuracyMeters' },
        },
      },
      { $sort: { '_id.day': 1 } },
      {
        $group: {
          _id: { areaId: '$_id.areaId', employeeId: '$_id.employeeId' },
          areaName: { $last: '$areaName' },
          attempts: { $sum: '$attempts' },
          firsts: {
            $push: {
              at: '$at',
              distanceMeters: { $ifNull: ['$distanceMeters', null] },
              accuracyMeters: { $ifNull: ['$accuracyMeters', null] },
            },
          },
        },
      },
      {
        $project: {
          _id: 0,
          areaId: '$_id.areaId',
          employeeId: '$_id.employeeId',
          areaName: { $ifNull: ['$areaName', null] },
          attempts: 1,
          firsts: 1,
        },
      },
    ]).exec();
  }
}

export const punchAttemptRepository = new PunchAttemptRepository();
