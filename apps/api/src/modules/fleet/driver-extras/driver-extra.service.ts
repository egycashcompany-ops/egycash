// «إضافي السائقين» — record, list, edit, soft-delete, and the period summary the export reads.
// Audited like every Fleet record. It publishes no event: nothing downstream acts on an extra
// shift, and the screen refreshes through the audit's realtime topic.
import {
  cairoCalendarDate,
  parseFleetSort,
  ymdOf,
  type CreateFleetDriverExtra,
  type FleetDriverExtraSummaryDto,
  type FleetDriverExtraSummaryQuery,
  type ListFleetDriverExtrasQuery,
  type Paginated,
  type UpdateFleetDriverExtra,
} from '@ecms/contracts';
import { Types, type QueryFilter } from 'mongoose';
import { auditService } from '../../../platform/audit';
import { ValidationError } from '../../../shared/errors';
import { diffChanges } from '../../../shared/utils/diff';
import { fleetCatalogItemRepository } from '../catalogs/catalog-item.repository';
import { drivingSeatEmployeeIds } from '../driver-profiles/driving-seat-roster';
import { foldDriverExtraGroups } from './driver-extra-summary';
import { fleetDriverExtraRepository } from './driver-extra.repository';
import { assertDriverInReach, employeesInReach, type FleetBranches } from '../fleet-reach';
import { type FleetDriverExtraDoc } from './driver-extra.model';

const entityRef = (id: string) => ({
  moduleId: 'fleet',
  entityType: 'driverExtra',
  entityId: id,
});

const snapshot = (doc: FleetDriverExtraDoc) => ({
  employeeId: String(doc.employeeId),
  date: ymdOf(doc.date),
  dutyId: String(doc.dutyId),
  notes: doc.notes,
});

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The CAIRO calendar day a value names, stored the date-only way (UTC midnight), so the
 * one-per-day index compares days and never two instants of the same day. The browser sends
 * `YYYY-MM-DD`, which arrives as UTC midnight — 02:00 or 03:00 that same day in Cairo — and is
 * kept as it is. An instant with a time is the day the clerk in Cairo was living: 21:30 UTC on
 * 6 October is 00:30 on the 7th there, and cutting it to its UTC day would book the 6th, refuse
 * a real extra shift on the 6th and let a second one through on the 7th.
 *
 * The contracts' `day` has already made this reduction, so the period's rules count the same Cairo
 * days; on its UTC midnight this is a no-op (Cairo is ahead of UTC, so UTC midnight is that same
 * day there). Kept here so the stored day never depends on a caller having gone through the schema.
 */
const cairoDay = (value: Date): Date => cairoCalendarDate(value);

/** The day after — a «to» filter counts its whole day. */
const dayAfter = (day: Date): Date => new Date(cairoDay(day).getTime() + DAY_MS);

/** The list's filters as one database filter — the table's and the summary's alike. */
const extraFilter = (query: {
  driverEmployeeIds?: readonly string[] | undefined;
  dutyIds?: readonly string[] | undefined;
  from?: Date | undefined;
  to?: Date | undefined;
}): QueryFilter<FleetDriverExtraDoc> => {
  const clauses: QueryFilter<FleetDriverExtraDoc>[] = [];
  if (query.driverEmployeeIds !== undefined) {
    clauses.push({
      employeeId: { $in: query.driverEmployeeIds.map((id) => new Types.ObjectId(id)) },
    });
  }
  if (query.dutyIds !== undefined) {
    clauses.push({ dutyId: { $in: query.dutyIds.map((id) => new Types.ObjectId(id)) } });
  }
  if (query.from !== undefined || query.to !== undefined) {
    clauses.push({
      date: {
        ...(query.from === undefined ? {} : { $gte: cairoDay(query.from) }),
        ...(query.to === undefined ? {} : { $lt: dayAfter(query.to) }),
      },
    });
  }
  if (clauses.length === 0) return {};
  return clauses.length === 1
    ? (clauses[0] as QueryFilter<FleetDriverExtraDoc>)
    : { $and: clauses };
};

/**
 * The driver must hold a driving seat — the same question the roster and «التمامات» ask, so the
 * picker's population and the server's agree. A fleet profile is not required.
 */
const assertDriver = async (employeeId: string): Promise<Types.ObjectId> => {
  const seats = new Set(await drivingSeatEmployeeIds());
  if (!seats.has(employeeId.toLowerCase())) {
    throw new ValidationError([
      {
        field: 'body.employeeId',
        code: 'UNKNOWN',
        message: 'this employee does not hold a driving seat',
      },
    ]);
  }
  return new Types.ObjectId(employeeId);
};

/** «التمام» must be a live, active item of its own catalog — never another kind's. */
const assertDuty = async (dutyId: string): Promise<Types.ObjectId> => {
  const item = await fleetCatalogItemRepository.findActiveOfKind(dutyId, 'extraShiftDuty');
  if (item === null) {
    throw new ValidationError([
      {
        field: 'body.dutyId',
        code: 'UNKNOWN',
        message: 'no active extra-shift duty with this id',
      },
    ]);
  }
  return item._id;
};

/**
 * A1 — the filter, inside the reader's drivers: their HR branch in the reach. `'all'` adds nothing,
 * so an organization-wide reader's filter is exactly the one asked.
 */
const reachFilter = async (
  query: Parameters<typeof extraFilter>[0],
  reach: FleetBranches,
): Promise<QueryFilter<FleetDriverExtraDoc>> => {
  const own = extraFilter(query);
  const inReach = await employeesInReach(reach, () =>
    fleetDriverExtraRepository.employeeIdsOnFile(),
  );
  if (inReach === undefined) return own;
  const clause = { employeeId: { $in: inReach.map((id) => new Types.ObjectId(id)) } };
  return Object.keys(own).length === 0 ? clause : { $and: [own, clause] };
};

class FleetDriverExtraService {
  async create(
    input: CreateFleetDriverExtra,
    by: string,
    reach: FleetBranches,
  ): Promise<FleetDriverExtraDoc> {
    // A3 — another branch's driver is not this writer's to record: 404, asked FIRST so that to a
    // branch writer an id of another branch and an id nobody has answer alike.
    await assertDriverInReach(reach, input.employeeId);
    const employeeId = await assertDriver(input.employeeId);
    const dutyId = await assertDuty(input.dutyId);
    // One per driver per day is `ux_driver_day`'s to refuse (409), not a read before the write:
    // two clerks saving the same day at once would both pass a read.
    const doc = await fleetDriverExtraRepository.record(
      { employeeId, date: cairoDay(input.date), dutyId, notes: input.notes ?? null },
      { by },
    );
    await auditService.record({
      entityRef: entityRef(String(doc._id)),
      action: 'create',
      changes: diffChanges({}, snapshot(doc)),
    });
    return doc;
  }

  async list(
    query: ListFleetDriverExtrasQuery,
    reach: FleetBranches,
  ): Promise<Paginated<FleetDriverExtraDoc>> {
    return fleetDriverExtraRepository.listExtras({
      filter: await reachFilter(query, reach),
      page: query.page,
      pageSize: query.pageSize,
      // Newest day first unless the reader asked otherwise — `ix_list_date` serves exactly this.
      sortBy: query.sortBy ?? 'date',
      sortDir: query.sortDir,
      sorts: parseFleetSort(query.sort),
    });
  }

  /**
   * «تصدير»: every driver with an extra shift in the period, how many, and how many under each
   * «التمام» — over every row the filters match, never the page on screen. The period is the one
   * the schema capped, echoed as days so the sheet names the dates the server counted.
   */
  async summary(
    query: FleetDriverExtraSummaryQuery,
    reach: FleetBranches,
  ): Promise<FleetDriverExtraSummaryDto> {
    const groups = await fleetDriverExtraRepository.summaryGroups(await reachFilter(query, reach));
    return {
      from: ymdOf(cairoDay(query.from)),
      to: ymdOf(cairoDay(query.to)),
      ...foldDriverExtraGroups(groups),
    };
  }

  async update(
    id: string,
    input: UpdateFleetDriverExtra,
    by: string,
    reach: FleetBranches,
  ): Promise<FleetDriverExtraDoc> {
    const before = await fleetDriverExtraRepository.getById(id);
    await assertDriverInReach(reach, String(before.employeeId));
    const set: Partial<FleetDriverExtraDoc> = {};
    // Checked only when it CHANGES: a driver who has since left, or a duty since archived, must
    // not stop a clerk correcting the notes or the day of an old record. Ids compare in lower
    // case, the way `String(ObjectId)` spells them; the schema accepts either.
    const changed = (next: string | undefined, current: Types.ObjectId): next is string =>
      next !== undefined && next.toLowerCase() !== String(current);
    if (changed(input.employeeId, before.employeeId)) {
      // The row may only move to a driver this writer reaches too — asked first, as on a create.
      await assertDriverInReach(reach, input.employeeId);
      set.employeeId = await assertDriver(input.employeeId);
    }
    if (changed(input.dutyId, before.dutyId)) {
      set.dutyId = await assertDuty(input.dutyId);
    }
    if (input.date !== undefined) set.date = cairoDay(input.date);
    if (input.notes !== undefined) set.notes = input.notes ?? null;
    // A new driver or day may land on one already taken: the index refuses that too (409).
    const updated = await fleetDriverExtraRepository.amend(id, set, {
      by,
      version: input.version,
    });
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: diffChanges(snapshot(before), snapshot(updated)),
    });
    return updated;
  }

  /** Soft: the row stays for the audit trail, and its day is free again for that driver. */
  async remove(id: string, by: string, reach: FleetBranches): Promise<void> {
    const before = await fleetDriverExtraRepository.getById(id);
    await assertDriverInReach(reach, String(before.employeeId));
    await fleetDriverExtraRepository.softDeleteById(id, { by });
    await auditService.record({
      entityRef: entityRef(id),
      action: 'delete',
      changes: diffChanges(snapshot(before), {}),
    });
  }
}

export const fleetDriverExtraService = new FleetDriverExtraService();
