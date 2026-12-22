import { type QueryFilter, type PipelineStage, type Types, type UpdateQuery } from 'mongoose';
import { type Paginated } from '@ecms/contracts';
import { BaseRepository, type ListParams } from '../../../shared/base/base.repository';
import { ConflictError } from '../../../shared/errors';
import { driverNameSorts } from '../fleet-sort-keys';
import { FleetDriverExtraModel, type FleetDriverExtraDoc } from './driver-extra.model';
import { type DriverExtraGroup } from './driver-extra-summary';

/**
 * The refusal `ux_driver_day` stands for, in words. The base repository's duplicate message names
 * the fields (`employeeId + date`), which is true and tells a clerk nothing about what to do.
 */
export const ONE_EXTRA_PER_DAY =
  'a driver has at most one extra shift a day — this driver already has one on this day';

const isDuplicateKey = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 11000;

class FleetDriverExtraRepository extends BaseRepository<FleetDriverExtraDoc> {
  constructor() {
    super(FleetDriverExtraModel, {});
  }

  /**
   * `create`, with the one-per-day refusal named. The collection has one unique index, so any
   * duplicate the base turns into a `ConflictError` is that rule.
   */
  async record(
    data: Partial<FleetDriverExtraDoc>,
    meta: { by: string },
  ): Promise<FleetDriverExtraDoc> {
    try {
      return await this.create(data, meta);
    } catch (error) {
      if (error instanceof ConflictError) throw new ConflictError(ONE_EXTRA_PER_DAY);
      throw error;
    }
  }

  /**
   * `updateById`, with the same refusal. Moving a record onto a day the driver already has is a
   * duplicate too, and `findOneAndUpdate` hands back the raw E11000, which `updateById` passes on.
   */
  async amend(
    id: string,
    set: UpdateQuery<FleetDriverExtraDoc>['$set'],
    meta: { by: string; version: number },
  ): Promise<FleetDriverExtraDoc> {
    try {
      return await this.updateById(id, set, meta);
    } catch (error) {
      if (isDuplicateKey(error)) throw new ConflictError(ONE_EXTRA_PER_DAY);
      throw error;
    }
  }

  /** Every employee a live row names — the candidates of the branch rule (`employeesInReach`). */
  async employeeIdsOnFile(): Promise<string[]> {
    const ids = await this.model.distinct('employeeId', { isDeleted: false }).exec();
    return ids.map((id) => String(id));
  }

  async listExtras(
    params: ListParams<FleetDriverExtraDoc>,
  ): Promise<Paginated<FleetDriverExtraDoc>> {
    // «اسم السائق» is HR's, joined through the directory seam; the key is not published at all
    // when no directory registered, so the arrow falls back to the day rather than sorting by
    // nothing.
    const derived = driverNameSorts([['driverName', 'employeeId']]);
    return this.list({
      ...params,
      sortableFields: ['date', 'createdAt', 'updatedAt', ...derived.map((entry) => entry.key)],
      sortDerived: derived,
    });
  }

  /**
   * Counts per (driver, «التمام») over every live row `filter` matches — in the database, never
   * over a page: no `$skip`, no `$limit`. The service folds them into one row per driver.
   */
  async summaryGroups(filter: QueryFilter<FleetDriverExtraDoc>): Promise<DriverExtraGroup[]> {
    const pipeline: PipelineStage[] = [
      { $match: this.baseFilter(undefined, filter) },
      {
        $group: {
          _id: { employeeId: '$employeeId', dutyId: '$dutyId' },
          count: { $sum: 1 },
        },
      },
    ];
    const rows = await this.model
      .aggregate<{
        _id: { employeeId: Types.ObjectId; dutyId: Types.ObjectId };
        count: number;
      }>(pipeline)
      .exec();
    return rows.map((row) => ({
      employeeId: String(row._id.employeeId),
      dutyId: String(row._id.dutyId),
      count: row.count,
    }));
  }
}

export const fleetDriverExtraRepository = new FleetDriverExtraRepository();
