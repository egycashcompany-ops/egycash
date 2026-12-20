// التمامات — the operational overlay (fleet design §2.4, owner decision Q1). Events fire only
// after the write has committed: `.recorded` on create, `.ended` on cancellation. A date
// correction (update) is audited but publishes nothing — it adjusts a fact, it is not a new one.
import {
  FleetEvents,
  parseFleetSort,
  type CreateFleetUnavailability,
  type ListFleetUnavailabilityQuery,
  type Paginated,
  type UpdateFleetUnavailability,
} from '@ecms/contracts';
import { Types, type QueryFilter } from 'mongoose';
import { ValidationError } from '../../../shared/errors';
import { auditService } from '../../../platform/audit';
import { emit } from '../../../platform/kernel/event-bus';
import { diffChanges } from '../../../shared/utils/diff';
import { drivingSeatEmployeeIds } from '../driver-profiles/driving-seat-roster';
import { assertDriverInReach, employeesInReach, type FleetBranches } from '../fleet-reach';
import { fleetUnavailabilityRepository } from './unavailability.repository';
import { type FleetUnavailabilityDoc } from './unavailability.model';

const entityRef = (id: string) => ({
  moduleId: 'fleet',
  entityType: 'driverUnavailability',
  entityId: id,
});

const snapshot = (doc: FleetUnavailabilityDoc) => ({
  employeeId: String(doc.employeeId),
  from: doc.from,
  to: doc.to,
  reason: doc.reason,
  notes: doc.notes,
});

const eventPayload = (doc: FleetUnavailabilityDoc) => ({
  employeeId: String(doc.employeeId),
  from: doc.from,
  to: doc.to,
  reason: doc.reason,
});

class FleetUnavailabilityService {
  async create(
    input: CreateFleetUnavailability,
    by: string,
    reach: FleetBranches,
  ): Promise<FleetUnavailabilityDoc> {
    // §2.4: the subject must be a DRIVER — التمامات is about the driver pool, and it has to be
    // about the same pool the roster draws from.
    //
    // It used to demand a `fleet_driver_profile`, which was the same rule the boards pooled by.
    // Now that they pool from the driving-seat registry, that rule would have quietly excluded
    // every driver nobody has enrolled: they would appear on the roster as available and there
    // would be NO WAY to mark them unavailable — the overlay would be dead for exactly the
    // population the roster fix just added. Same question as the pool, so the two agree.
    //
    // A3 — another branch's driver is not this writer's to record: 404, asked FIRST so that to a
    // branch writer an id of another branch and an id nobody has answer alike.
    await assertDriverInReach(reach, input.employeeId);
    const seats = new Set(await drivingSeatEmployeeIds());
    if (!seats.has(input.employeeId)) {
      throw new ValidationError([
        {
          field: 'body.employeeId',
          code: 'UNKNOWN',
          message: 'this employee does not hold a driving seat',
        },
      ]);
    }
    const doc = await fleetUnavailabilityRepository.create(
      {
        employeeId: new Types.ObjectId(input.employeeId),
        from: input.from,
        to: input.to,
        reason: input.reason,
        notes: input.notes ?? null,
      },
      { by },
    );
    await auditService.record({
      entityRef: entityRef(String(doc._id)),
      action: 'create',
      changes: diffChanges({}, snapshot(doc)),
    });
    await emit(FleetEvents.UnavailabilityRecorded, eventPayload(doc));
    return doc;
  }

  async list(
    query: ListFleetUnavailabilityQuery,
    reach: FleetBranches,
  ): Promise<Paginated<FleetUnavailabilityDoc>> {
    const clauses: QueryFilter<FleetUnavailabilityDoc>[] = [];
    // A1 — the reader's drivers only: their HR branch inside the reach.
    const inReach = await employeesInReach(reach, () =>
      fleetUnavailabilityRepository.employeeIdsOnFile(),
    );
    if (inReach !== undefined) {
      clauses.push({ employeeId: { $in: inReach.map((id) => new Types.ObjectId(id)) } });
    }
    if (query.employeeId !== undefined) {
      clauses.push({ employeeId: new Types.ObjectId(query.employeeId) });
    }
    if (query.coversDate !== undefined) {
      clauses.push(fleetUnavailabilityRepository.coversDateFilter(query.coversDate));
    }
    return fleetUnavailabilityRepository.listSpans({
      filter: clauses.length === 0 ? {} : { $and: clauses },
      page: query.page,
      pageSize: query.pageSize,
      sortBy: query.sortBy,
      sortDir: query.sortDir,
      // …and the rest of the reader's order behind it. `sortBy` stays the first column
      // so nothing that only speaks the pagination contract is left sorting by nothing.
      sorts: parseFleetSort(query.sort),
    });
  }

  async update(
    id: string,
    input: UpdateFleetUnavailability,
    by: string,
    reach: FleetBranches,
  ): Promise<FleetUnavailabilityDoc> {
    const before = await fleetUnavailabilityRepository.getById(id);
    await assertDriverInReach(reach, String(before.employeeId));
    const set: Partial<FleetUnavailabilityDoc> = {};
    if (input.from !== undefined) set.from = input.from;
    if (input.to !== undefined) set.to = input.to;
    if (input.reason !== undefined) set.reason = input.reason;
    if (input.notes !== undefined) set.notes = input.notes ?? null;

    const from = set.from ?? before.from;
    const to = set.to ?? before.to;
    if (to < from) {
      throw new ValidationError([
        {
          field: 'body.to',
          code: 'INVALID',
          message: 'unavailability cannot end before it starts',
        },
      ]);
    }
    const updated = await fleetUnavailabilityRepository.updateById(id, set, {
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

  /** Cancellation — the unavailability ends as a fact, so `.ended` is published (post-commit). */
  async cancel(id: string, by: string, reach: FleetBranches): Promise<void> {
    const doc = await fleetUnavailabilityRepository.getById(id);
    await assertDriverInReach(reach, String(doc.employeeId));
    await fleetUnavailabilityRepository.softDeleteById(id, { by });
    await auditService.record({ entityRef: entityRef(id), action: 'delete' });
    await emit(FleetEvents.UnavailabilityEnded, eventPayload(doc));
  }
}

export const fleetUnavailabilityService = new FleetUnavailabilityService();
