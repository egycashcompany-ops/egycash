// Violations + grievances (fleet design §4.7, FR-9). One collection, two shapes, and the shape
// decides who computes the money: a vehicle statement row NEVER accepts an amount — the server
// derives count × unitValue on create and on every edit that touches either factor — while a
// driver event row records the amount as entered. The grievance is one figure per
// (vehicle, year), upserted in place under a unique index. §8 publishes `.recorded` and
// `.grievanceApplied` only: edits and deletes are audited facts, not announcements.
import {
  FLEET_UNKNOWN_DRIVER_NAME,
  FLEET_VIOLATION_DRIVER_OUTSIDE_BRANCH,
  FleetEvents,
  isUnknownFleetDriver,
  calendarDayBounds,
  parseFleetSort,
  ymdOf,
  type FleetDashboardNowViolationsDto,
  type FleetDashboardNowViolationsOpenDto,
  type FleetDashboardPeriodViolationRowDto,
  type FleetDashboardPeriodViolationsDto,
  type FleetViolationDriverChoiceDto,
  type FleetViolationKind,
  type FleetViolationRollupDto,
  type FleetViolationSide,
  type FleetViolationsListMeta,
  type ListFleetViolationsQuery,
  type MoveFleetViolations,
  type NameFleetViolationDriver,
  type Paginated,
  type RecordFleetDriverViolation,
  type RecordFleetDriverViolations,
  type RecordFleetVehicleViolation,
  type SetFleetGrievance,
  type SetFleetViolationCollected,
  type SetRollupCollected,
  type UpdateFleetViolation,
  type LocalizedString,
} from '@ecms/contracts';
import { Types, type QueryFilter } from 'mongoose';
import { NotFoundError, StaleDocumentError, ValidationError } from '../../../shared/errors';
import { auditService } from '../../../platform/audit';
import { emit } from '../../../platform/kernel/event-bus';
import { unitOfWork } from '../../../platform/kernel/unit-of-work';
import { diffChanges } from '../../../shared/utils/diff';
import {
  fleetVehicleRepository,
  intersectVehicleIds,
  vehicleSetPart,
  type VehicleFilterQuery,
} from '../vehicles/vehicle.repository';
import { resolveVehicleFilterIds } from '../vehicles/vehicle-set';
import { fleetCatalogItemRepository } from '../catalogs/catalog-item.repository';
import { drivingSeatEmployeeIds, drivingSeatRoster } from '../driver-profiles/driving-seat-roster';
import { fleetVehicleTypeRepository } from '../vehicle-types/vehicle-type.repository';
import { fleetGrievanceRepository, fleetViolationRepository } from './violation.repository';
import { assembleOpenDigest, assembleRollups, assembleYearDigest } from './violation-rollup';
import { isUnspecifiedViolationType } from './violation-unspecified';
import { type FleetGrievanceDoc, type FleetViolationDoc } from './violation.model';
import { vehicleIdOf } from '../fleet.mappers';
import { branchInReach, carBranches, carIdsInReach, type FleetBranches } from '../fleet-reach';
import {
  driverChoicesFor,
  nameableFineIds,
  namedDriverNames,
  placementCarOf,
} from './violation-naming';
import { signalViolationNaming } from './violation-signals';

const entityRef = (id: string) => ({ moduleId: 'fleet', entityType: 'violation', entityId: id });
const grievanceRef = (id: string) => ({
  moduleId: 'fleet',
  entityType: 'violationGrievance',
  entityId: id,
});

const invalid = (field: string, message: string): ValidationError =>
  new ValidationError([{ field: `body.${field}`, code: 'INVALID', message }]);

const snapshot = (doc: FleetViolationDoc) => ({
  kind: doc.kind,
  vehicleId: vehicleIdOf(doc),
  violationTypeId: String(doc.violationTypeId),
  amount: doc.amount,
  year: doc.year,
  count: doc.count,
  unitValue: doc.unitValue,
  date: doc.date,
  // Which statement this fine is being carried on, when that is not its own date's year. Moving
  // one is an administrative act on money somebody owes, so the trail has to hold it.
  filedYear: doc.filedYear,
  // And the car it is away FROM, so the trail shows both ends of a carry and of the way back.
  homeVehicleId: doc.homeVehicleId === null ? null : String(doc.homeVehicleId),
  driverEmployeeId: doc.driverEmployeeId === null ? null : String(doc.driverEmployeeId),
  driverName: doc.driverName,
  collected: doc.collected,
  // «حدد السائق» (B2): who named the driver of an «مجهول» fine, and when — so the trail shows it.
  driverNamedBy: doc.driverNamedBy == null ? null : String(doc.driverNamedBy),
  driverNamedAt: doc.driverNamedAt ?? null,
});

const recordedPayload = (doc: FleetViolationDoc) => ({
  violationId: String(doc._id),
  kind: doc.kind,
  vehicleId: vehicleIdOf(doc),
  driverEmployeeId: doc.driverEmployeeId === null ? null : String(doc.driverEmployeeId),
  year: doc.year,
  amount: doc.amount,
});

/**
 * Who a driver fine is filed against: an employee, or — `null` — «مجهول», stored with no employee
 * and the name the old book used for the same thing. Naming an employee leaves any book-written
 * name where it is; the screen reads the employee first.
 */
const driverOf = (
  employeeId: string | null,
): Pick<FleetViolationDoc, 'driverEmployeeId'> & Partial<Pick<FleetViolationDoc, 'driverName'>> =>
  employeeId === null
    ? { driverEmployeeId: null, driverName: FLEET_UNKNOWN_DRIVER_NAME }
    : { driverEmployeeId: new Types.ObjectId(employeeId) };

/** A row's kind IS its ledger: a vehicle statement row is the company's, a driver row the driver's. */
const sideOf = (kind: FleetViolationKind): FleetViolationSide =>
  kind === 'vehicle' ? 'company' : 'driver';

/** To the piastre — `$sum` of pounds carries binary residue a card would print. */
const money = (value: number): number => {
  const rounded = Math.round(value * 100) / 100;
  return rounded === 0 ? 0 : rounded;
};

/**
 * The register's «من / إلى» as the repository takes them: WHOLE calendar days — the first instant
 * of `from`'s day and the last of `to`'s (`calendarDayBounds`). A fine is stored date-only, but an
 * old-book row may sit off midnight, and a bound at 00:00 would drop the last day's.
 */
const dayBounds = (query: {
  from?: Date | undefined;
  to?: Date | undefined;
}): { dateFrom?: Date; dateBefore?: Date } => ({
  ...(query.from === undefined
    ? {}
    : { dateFrom: calendarDayBounds(ymdOf(query.from), ymdOf(query.from)).from }),
  ...(query.to === undefined
    ? {}
    : { dateBefore: calendarDayBounds(ymdOf(query.to), ymdOf(query.to)).before }),
});

/** What the dashboard's period asks of the drivers' ledger: the days and the vehicle filter. */
export interface ViolationPeriodQuery extends VehicleFilterQuery {
  from: Date;
  to: Date;
}

class FleetViolationService {
  /**
   * The type exists, is live, and belongs to the ledger doing the filing.
   *
   * The side is the whole point of the two halves: «سرعة» is a driver's fine and «رسوم قضائية»
   * is the company's, and a screen that let either be filed on the other side would put money in
   * the wrong column of the rollup — where `vehicleAmount` and `driverAmount` are what the branch
   * is judged on. The forms only OFFER their own side; this is what makes that true of the data
   * rather than merely of the dropdown.
   */
  private async assertViolationType(id: string, side: FleetViolationSide): Promise<void> {
    const item = await fleetCatalogItemRepository.findActiveOfKind(id, 'violationType');
    if (item === null) {
      throw invalid('violationTypeId', 'violation type not found or inactive');
    }
    if (item.violationSide !== side) {
      throw invalid(
        'violationTypeId',
        `"${item.name.ar}" is a ${item.violationSide ?? 'unclassified'} violation type and cannot be filed as a ${side} one`,
      );
    }
  }

  /** FR-9 — the statement row: (vehicle, year, type, count, unitValue) in, amount DERIVED. */
  async recordVehicle(input: RecordFleetVehicleViolation, by: string): Promise<FleetViolationDoc> {
    await fleetVehicleRepository.getById(input.vehicleId);
    await this.assertViolationType(input.violationTypeId, 'company');
    const doc = await fleetViolationRepository.create(
      {
        kind: 'vehicle',
        vehicleId: new Types.ObjectId(input.vehicleId),
        violationTypeId: new Types.ObjectId(input.violationTypeId),
        amount: input.count * input.unitValue,
        year: input.year,
        count: input.count,
        unitValue: input.unitValue,
        date: null,
        driverEmployeeId: null,
      },
      { by },
    );
    await auditService.record({
      entityRef: entityRef(String(doc._id)),
      action: 'create',
      changes: diffChanges({}, snapshot(doc)),
    });
    await emit(FleetEvents.ViolationRecorded, recordedPayload(doc));
    return doc;
  }

  /**
   * Every one of these employees holds a driving seat — one read for however many are asked about.
   *
   * `fieldOf` names the request field for whichever id failed, so a batch can point at the row.
   */
  private async assertDrivers(
    employeeIds: readonly string[],
    fieldOf: (employeeId: string) => string,
  ): Promise<void> {
    const wanted = [...new Set(employeeIds)];
    if (wanted.length === 0) return;
    // A fine can be filed against a driver who has since LEFT: it is about what they did while
    // they drove. The violations screen offers them, so the server accepts them.
    const seats = new Set(await drivingSeatEmployeeIds({ includeExited: true }));
    for (const employeeId of wanted) {
      if (!seats.has(employeeId)) {
        throw invalid(fieldOf(employeeId), 'this employee does not hold a driving seat (FR-11)');
      }
    }
  }

  /**
   * The per-event driver row — the subject must BE a driver.
   *
   * Being a driver is holding a DRIVING SEAT, which is what the registry, both roster boards and
   * التمامات each mean by it. This used to demand a `fleet_driver_profile` instead, and that made
   * violations the one surface in Fleet with its own definition: a driver the roster could put on
   * a car all week could not be fined for anything they did in it, and the picker had to be
   * narrowed to the enrolled subset to stop offering people the server would refuse — which is
   * how that control inherited a 100-row cap. One definition ends both.
   *
   * A fine is HISTORY, so nothing here asks whether a profile is switched on: an old fine against
   * a driver since deactivated is still a fine that happened.
   */
  async recordDriver(input: RecordFleetDriverViolation, by: string): Promise<FleetViolationDoc> {
    await fleetVehicleRepository.getById(input.vehicleId);
    await this.assertViolationType(input.violationTypeId, 'driver');
    if (input.driverEmployeeId !== null) {
      await this.assertDrivers([input.driverEmployeeId], () => 'driverEmployeeId');
    }
    const doc = await fleetViolationRepository.create(
      {
        kind: 'driver',
        vehicleId: new Types.ObjectId(input.vehicleId),
        violationTypeId: new Types.ObjectId(input.violationTypeId),
        amount: input.amount,
        year: null,
        count: null,
        unitValue: null,
        date: input.date,
        ...driverOf(input.driverEmployeeId),
      },
      { by },
    );
    await auditService.record({
      entityRef: entityRef(String(doc._id)),
      action: 'create',
      changes: diffChanges({}, snapshot(doc)),
    });
    await emit(FleetEvents.ViolationRecorded, recordedPayload(doc));
    return doc;
  }

  /**
   * One vehicle's driver fines in one act — the drivers' bar counts them, then names them.
   *
   * All or nothing, inside a single transaction: the bar is filled in one pass and a partial
   * write would leave the reader guessing which cards took. Every row is validated BEFORE any is
   * written, so a bad driver on card six refuses the whole batch instead of storing five.
   */
  async recordDriverBatch(
    input: RecordFleetDriverViolations,
    by: string,
  ): Promise<FleetViolationDoc[]> {
    await fleetVehicleRepository.getById(input.vehicleId);
    for (const row of input.rows) await this.assertViolationType(row.violationTypeId, 'driver');
    // One seat read for the whole batch, and the field path names the ROW that failed so the form
    // can point at the card the reader has to fix.
    await this.assertDrivers(
      input.rows.flatMap((row) => (row.driverEmployeeId === null ? [] : [row.driverEmployeeId])),
      (employeeId) =>
        `rows.${input.rows.findIndex((row) => row.driverEmployeeId === employeeId)}.driverEmployeeId`,
    );

    const docs = await unitOfWork(async (session) =>
      fleetViolationRepository.createMany(
        input.rows.map((row) => ({
          kind: 'driver' as const,
          vehicleId: new Types.ObjectId(input.vehicleId),
          violationTypeId: new Types.ObjectId(row.violationTypeId),
          amount: row.amount,
          year: null,
          count: null,
          unitValue: null,
          date: row.date,
          ...driverOf(row.driverEmployeeId),
          collected: false,
        })),
        { by, session },
      ),
    );

    for (const doc of docs) {
      await auditService.record({
        entityRef: entityRef(String(doc._id)),
        action: 'create',
        changes: diffChanges({}, snapshot(doc)),
      });
      await emit(FleetEvents.ViolationRecorded, recordedPayload(doc));
    }
    return docs;
  }

  /**
   * Mark the money in, or put it back. Its own write for its own reason (see the contract): the
   * person who collects is not the person who corrects, and the two acts must not share a form.
   */
  /**
   * Tick or untick a WHOLE (vehicle, year), which is what the board's own tick means.
   *
   * No optimistic version here, and that is deliberate rather than an omission: the caller is not
   * correcting one row it has read, it is asserting one fact about a group — «this car's 2026 is
   * settled». A version check would make the act fail because some other row in the group moved,
   * which is not a conflict with anything this caller said.
   */
  async setCollectedForYear(input: SetRollupCollected, _by: string): Promise<number> {
    const changed = await fleetViolationRepository.setCollectedForYear(
      input.vehicleId,
      input.year,
      input.collected,
    );
    if (changed > 0) {
      await auditService.record({
        entityRef: entityRef(`${input.vehicleId}:${input.year}`),
        action: 'update',
        changes: [
          {
            field: 'collected',
            old: !input.collected,
            new: input.collected,
          },
        ],
      });
    }
    return changed;
  }

  async setCollected(
    id: string,
    input: SetFleetViolationCollected,
    by: string,
  ): Promise<FleetViolationDoc> {
    const before = await fleetViolationRepository.getById(id);
    // Clicking a tick that is already ticked is not a change. Returning the row as it stands
    // keeps the version — and the audit trail — free of entries that say nothing happened.
    if (before.collected === input.collected) return before;
    const updated = await fleetViolationRepository.updateById(
      id,
      { collected: input.collected },
      { by, version: input.version },
    );
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: diffChanges(snapshot(before), snapshot(updated)),
    });
    return updated;
  }

  /**
   * WHICH CARS a query asks about, as the repository's two narrowings take them.
   *
   * A violation stores its vehicle by id and never carries the code, so the picker's codes are
   * resolved against the registry first — the same two-step accidents and maintenance take —
   * and intersected with the vehicle set, «النوع / التشغيل / الفرع» (plan D10, deleted cars
   * included). `vehicleIds: undefined` when nothing narrows; `[]` when the codes or the set match
   * no car, which narrows to nothing rather than dropping the filter. The typed codes still reach
   * the old book's rows on a car the registry never had — until a set is asked: such a row has no
   * type, operation or branch to be of.
   */
  private async carsOf(
    query: VehicleFilterQuery,
    extra?: readonly string[],
  ): Promise<{ vehicleIds: string[] | undefined; vehicleCodes: readonly string[] | undefined }> {
    const [asked, bySet] = await Promise.all([
      query.vehicleCodes === undefined
        ? undefined
        : fleetVehicleRepository.idsByCodes(query.vehicleCodes),
      resolveVehicleFilterIds(vehicleSetPart(query)),
    ]);
    // The deprecated single id, folded in beside the codes (the rollup's old link).
    const byCode =
      extra === undefined || extra.length === 0
        ? asked
        : [...new Set([...(asked ?? []), ...extra])];
    return {
      vehicleIds: intersectVehicleIds(byCode, bySet),
      vehicleCodes: bySet === undefined ? query.vehicleCodes : undefined,
    };
  }

  /**
   * The register's filter for a list query — its cars as `carsOf` resolves them, its whole days,
   * and the reader's cars (A1): a fine by the car it was committed on (`homeVehicleId ??
   * vehicleId`), so a fine carried onto another branch's statement stays its own branch's.
   */
  private async listFilter(
    query: ListFleetViolationsQuery,
    reach: FleetBranches,
    narrowFor: string | undefined,
  ) {
    const [cars, placedOn] = await Promise.all([this.carsOf(query), carIdsInReach(reach)]);
    return fleetViolationRepository.violationFilter({
      ...query,
      ...(cars.vehicleIds === undefined ? {} : { vehicleIds: cars.vehicleIds }),
      ...(placedOn === undefined ? {} : { placedOn }),
      vehicleCodes: cars.vehicleCodes,
      // «من / إلى» — the fine's day, whole days (a statement row has none, so it never matches).
      ...dayBounds(query),
      // R3: a NARROW reader's rows, whatever the query asked — set here, never by the client.
      ...(narrowFor === undefined ? {} : { narrowFor }),
    });
  }

  /**
   * `narrowFor` — a NARROW reader's user id (owner, 2026-12-21, R2–R4): only the drivers' fines
   * still «مجهول» on his cars, and the ones he named. `undefined` for an organization-wide reader.
   */
  async list(
    query: ListFleetViolationsQuery,
    reach: FleetBranches = 'all',
    narrowFor: string | undefined = undefined,
  ): Promise<Paginated<FleetViolationDoc>> {
    return this.pageOf(query, await this.listFilter(query, reach, narrowFor));
  }

  /**
   * `GET /fleet/violations`: the page, and under it two sums over EVERY row the same filter finds
   * — `meta.totalAmount`, every listed fine's amount (the drivers' footer «إجمالي السائقين», rev
   * 1.35), and `meta.outstandingAmount`, the owed part of it (D03) — so the footer is the whole
   * filter's and not the hundred rows in hand. ONE filter for the page and both sums, built once.
   */
  async listWithAmounts(
    query: ListFleetViolationsQuery,
    reach: FleetBranches = 'all',
    narrowFor: string | undefined = undefined,
  ): Promise<{ items: FleetViolationDoc[]; meta: FleetViolationsListMeta }> {
    const filter = await this.listFilter(query, reach, narrowFor);
    const [page, amounts] = await Promise.all([
      this.pageOf(query, filter),
      fleetViolationRepository.listAmounts(filter),
    ]);
    return {
      items: page.items,
      meta: {
        ...page.meta,
        outstandingAmount: money(amounts.outstanding),
        totalAmount: money(amounts.total),
      },
    };
  }

  private pageOf(
    query: ListFleetViolationsQuery,
    filter: QueryFilter<FleetViolationDoc>,
  ): Promise<Paginated<FleetViolationDoc>> {
    return fleetViolationRepository.listViolations({
      filter,
      page: query.page,
      pageSize: query.pageSize,
      sortBy: query.sortBy,
      sortDir: query.sortDir,
      // …and the rest of the reader's order behind it. `sortBy` stays the first column
      // so nothing that only speaks the pagination contract is left sorting by nothing.
      sorts: parseFleetSort(query.sort),
    });
  }

  /**
   * Shape-guarded edit: the update schema carries both shapes' fields, so the SERVICE is where
   * a vehicle row refuses driver fields (and any client-sent amount — FR-9 recomputes it) and
   * a driver row refuses statement fields. Audited; publishes nothing (§8).
   */
  async update(id: string, input: UpdateFleetViolation, by: string): Promise<FleetViolationDoc> {
    const before = await fleetViolationRepository.getById(id);
    const set: Partial<FleetViolationDoc> = {};

    if (input.violationTypeId !== undefined) {
      await this.assertViolationType(input.violationTypeId, sideOf(before.kind));
      set.violationTypeId = new Types.ObjectId(input.violationTypeId);
    }

    // The car a fine is filed against, correctable on EITHER shape: a statement row and an event
    // row both name one, and both are keyed against the wrong plate often enough that deleting
    // and re-filing was the standing workaround. The registry is asked first, so a car that does
    // not exist is refused here rather than stored and discovered later by a board that cannot
    // name it.
    if (input.vehicleId !== undefined) {
      await fleetVehicleRepository.getById(input.vehicleId);
      set.vehicleId = new Types.ObjectId(input.vehicleId);
    }

    if (before.kind === 'vehicle') {
      if (input.date !== undefined || input.driverEmployeeId !== undefined) {
        throw invalid('date', 'a vehicle statement row carries a year, not an event date/driver');
      }
      // The year IS the statement row's period — H8's stored fact — so correcting it moves the
      // row between yearly totals, which is exactly what a mis-keyed statement needs.
      if (input.year !== undefined) set.year = input.year;
      if (input.amount !== undefined) {
        throw invalid('amount', 'the amount of a vehicle row is count × unitValue (FR-9)');
      }
      const count = input.count ?? before.count ?? 1;
      const unitValue = input.unitValue ?? before.unitValue ?? 0;
      if (input.count !== undefined) set.count = input.count;
      if (input.unitValue !== undefined) set.unitValue = input.unitValue;
      if (input.count !== undefined || input.unitValue !== undefined) {
        set.amount = count * unitValue;
      }
    } else {
      if (input.count !== undefined || input.unitValue !== undefined) {
        throw invalid('count', 'a driver event row has no count/unitValue — its amount is entered');
      }
      // A driver row's period is its DATE; its `year` is null and stays null, so accepting one
      // here would store a second, competing answer to «which year is this fine in?». Which
      // STATEMENT it is carried on is a different question — see `move`, which is where that is
      // answered, and which leaves `date` alone.
      if (input.year !== undefined) {
        throw invalid('year', 'a driver event row carries an event date, not a year');
      }
      if (input.date !== undefined) set.date = input.date;
      if (input.amount !== undefined) set.amount = input.amount;
      if (input.driverEmployeeId !== undefined) {
        if (input.driverEmployeeId !== null) {
          await this.assertDrivers([input.driverEmployeeId], () => 'driverEmployeeId');
        }
        Object.assign(set, driverOf(input.driverEmployeeId));
        // B2: «حددته أنت» is about the driver he chose. An edit that puts another driver (or
        // «مجهول») on the fine clears it; an edit that leaves the driver alone keeps it.
        const was = before.driverEmployeeId === null ? null : String(before.driverEmployeeId);
        if (input.driverEmployeeId !== was) {
          set.driverNamedBy = null;
          set.driverNamedAt = null;
        }
      }
    }

    const updated = await fleetViolationRepository.updateById(id, set, {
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

  /**
   * CARRY DRIVER FINES ONTO ONE CAR'S YEAR-BLOCK — «يتنقلوا بس مش هيحصل عليهم حاجه».
   *
   * What moves is which statement the fine is COUNTED on. What does not move is the fine: its
   * date, its driver, its amount and whether the money is in are all left exactly as they were,
   * and the drivers' board goes on listing it on the day it happened.
   *
   * ALL OF THEM OR NONE. The gesture is one act — a reader ticks four fines and drops them on a
   * group — so it is one transaction. A per-row loop could leave two fines carried over and two
   * not, with nothing on the screen to say which two.
   *
   * A STATEMENT ROW CANNOT BE MOVED THIS WAY, and the refusal is the shape's, not the caller's: a
   * `vehicle` row stores its own year, so a second answer beside it would be a contradiction
   * rather than an override. The repository's filter names `kind: 'driver'`, and the count it
   * returns is compared with what was asked, so a mixed selection fails loudly instead of moving
   * the half it liked.
   */
  async move(input: MoveFleetViolations, by: string): Promise<number> {
    if (input.vehicleId !== undefined) await fleetVehicleRepository.getById(input.vehicleId);
    const before = await fleetViolationRepository.findByIds(input.ids);
    if (before.length !== input.ids.length) {
      throw invalid('ids', 'one of these violations no longer exists');
    }
    const statement = before.find((row) => row.kind !== 'driver');
    if (statement !== undefined) {
      throw invalid(
        'ids',
        'a company statement row carries its own year and cannot be filed under another',
      );
    }

    // TWO DIRECTIONS, and only one of them takes a car. Carrying is told where to go; returning
    // reads it off each row, so that pressing «محمولة على» puts the fine back on the car it was
    // committed on — «لو رجعتها هتكون 150 زى ما كانت» — instead of leaving it stranded on 151
    // with nothing but the badge gone.
    const moved = await unitOfWork(async (session) =>
      input.filedYear === null || input.vehicleId === undefined
        ? fleetViolationRepository.fileBackHome(input.ids, { by, session })
        : fleetViolationRepository.fileUnder(input.ids, input.vehicleId, input.filedYear, {
            by,
            session,
          }),
    );

    // One entry per fine, because one fine is what a reader looks up when they ask why a 2025
    // fine is sitting on a 2026 statement. `diffChanges` over the same snapshot every other write
    // on this collection uses, so the trail reads alike whoever wrote it.
    const after = await fleetViolationRepository.findByIds(input.ids);
    const byId = new Map(after.map((row) => [String(row._id), row]));
    for (const row of before) {
      const now = byId.get(String(row._id));
      if (now === undefined) continue;
      await auditService.record({
        entityRef: entityRef(String(row._id)),
        action: 'update',
        changes: diffChanges(snapshot(row), snapshot(now)),
      });
    }
    return moved;
  }

  /**
   * A driver fine, and its car's branch, inside `reach` — the two «حدد السائق» routes' gate (B3).
   *
   * 404, with the body a missing id answers, when the fine is missing or deleted, is a company
   * (statement) row, sits on no car, or its car (`homeVehicleId ?? vehicleId`, A1) is outside the
   * reach. Even an organization-wide reach needs the car's branch: the driver must be one of it.
   */
  private async driverFineInReach(
    id: string,
    reach: FleetBranches,
  ): Promise<{ before: FleetViolationDoc; carBranch: string }> {
    const before = await fleetViolationRepository.findById(id);
    if (before === null || before.kind !== 'driver') throw new NotFoundError();
    const car = before.homeVehicleId ?? before.vehicleId;
    if (car === null || car === undefined) throw new NotFoundError();
    const carBranch = (await carBranches([String(car)])).get(String(car)) ?? null;
    if (carBranch === null || !branchInReach(reach, carBranch)) throw new NotFoundError();
    return { before, carBranch };
  }

  /**
   * «حدد السائق» (owner, 2026-12-14, B3): a «مجهول» driver fine gets a driver of its car's branch,
   * once. 404 outside `reach` (see `driverFineInReach`). 409 when the version sent is not the one
   * read, or when it is no longer unknown at this version — the database decides that at write
   * time. 400 `DRIVER_OUTSIDE_BRANCH` when the driver
   * is not one of the car's branch's drivers, current or departed. An old-book or a collected fine
   * can be named (B4). Audited; then the car's branch is told (`fleet.violationNaming`).
   */
  async nameDriver(
    id: string,
    input: NameFleetViolationDriver,
    reach: FleetBranches,
    by: string,
  ): Promise<FleetViolationDoc> {
    const { before, carBranch } = await this.driverFineInReach(id, reach);
    // The write must land on the fine whose car and branch were checked just now. Its filter asks
    // for the version the client sent, so that version must be the one read: a newer one could be
    // the same fine after an edit moved it to another branch's car.
    if (before.__v !== input.version) throw new StaleDocumentError();
    // The friendly early answer; the write's own filter is the real guard.
    if (!isUnknownFleetDriver(snapshot(before))) throw new StaleDocumentError();
    const drivers = driverChoicesFor(await drivingSeatRoster({ includeExited: true }), carBranch);
    if (!drivers.some((driver) => driver.employeeId === input.driverEmployeeId)) {
      throw new ValidationError([
        {
          field: 'body.driverEmployeeId',
          code: FLEET_VIOLATION_DRIVER_OUTSIDE_BRANCH,
          message: "the driver is not one of the drivers of the car's branch",
        },
      ]);
    }
    const named = await fleetViolationRepository.nameUnknownDriver(id, {
      driverEmployeeId: input.driverEmployeeId,
      version: input.version,
      by,
      at: new Date(),
    });
    if (named === null) throw new StaleDocumentError();
    // The audited write announces `fleet.violation` to the organization room, as every
    // violation write does; the branch signal tells the car's branch's namers.
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: diffChanges(snapshot(before), snapshot(named)),
    });
    await signalViolationNaming(carBranch, id);
    return named;
  }

  /**
   * The dialog's only list: the drivers of the fine's car's branch, current or departed (B3). 404
   * outside `reach`. It does not ask whether the fine is still «مجهول»: a row named a moment ago
   * still opens, and the naming answers 409.
   */
  async driverChoices(id: string, reach: FleetBranches): Promise<FleetViolationDriverChoiceDto[]> {
    const { carBranch } = await this.driverFineInReach(id, reach);
    return driverChoicesFor(await drivingSeatRoster({ includeExited: true }), carBranch);
  }

  /**
   * The fines on the page this reader may name, by id: «حدد السائق» on those rows only (B1, B5).
   * `reach` is his `fleetViolation.nameDriver` reach. One read of the page's cars' branches, and
   * none for a reader who names nobody or a page with no «مجهول» fine on a car.
   */
  async nameableOf(
    items: readonly FleetViolationDoc[],
    reach: FleetBranches,
  ): Promise<Set<string>> {
    if (reach !== 'all' && reach.length === 0) return new Set();
    const candidates = items.filter(
      (row) => row.kind === 'driver' && isUnknownFleetDriver(snapshot(row)),
    );
    const cars = [...new Set(candidates.flatMap((row) => placementCarOf(row) ?? []))];
    if (cars.length === 0) return new Set();
    return nameableFineIds(candidates, await carBranches(cars), reach);
  }

  /**
   * The names of the drivers THIS reader named on the page — the «حددته أنت» rows. A reader who
   * names drivers may not hold `fleetDriver.view`, so the row carries the name itself. One roster
   * read, and only when a row on the page is his.
   */
  async namedDriversOf(
    items: readonly FleetViolationDoc[],
    userId: string,
  ): Promise<Map<string, { fullNameAr: string; code: string }>> {
    const mine = items.filter(
      (row) => row.driverNamedBy != null && String(row.driverNamedBy) === userId,
    );
    if (mine.length === 0) return new Map();
    return namedDriverNames(mine, await drivingSeatRoster({ includeExited: true }));
  }

  /**
   * The car a fine belongs to for the branch rule (A1): where it was committed — `homeVehicleId`
   * when it was carried onto another car's statement, else `vehicleId`. 404 for a missing id.
   */
  async placementOf(id: string): Promise<string | null> {
    const row = await fleetViolationRepository.getById(id);
    const home = row.homeVehicleId ?? row.vehicleId;
    return home === null || home === undefined ? null : String(home);
  }

  /** The same for several fines — the ones that exist; a missing id is the service's to refuse. */
  async placementsOf(ids: readonly string[]): Promise<(string | null)[]> {
    const rows = await fleetViolationRepository.findByIds(ids);
    return rows.map((row) => {
      const home = row.homeVehicleId ?? row.vehicleId;
      return home === null || home === undefined ? null : String(home);
    });
  }

  async softDelete(id: string, by: string): Promise<void> {
    await fleetViolationRepository.getById(id);
    await fleetViolationRepository.softDeleteById(id, { by });
    await auditService.record({ entityRef: entityRef(id), action: 'delete' });
  }

  /** H9's fate — ONE figure per (vehicle, year), upserted in place, every set published. */
  async setGrievance(input: SetFleetGrievance, by: string): Promise<FleetGrievanceDoc> {
    await fleetVehicleRepository.getById(input.vehicleId);
    const existing = await fleetGrievanceRepository.findByVehicleAndYear(
      input.vehicleId,
      input.year,
    );
    let doc: FleetGrievanceDoc;
    if (existing === null) {
      doc = await fleetGrievanceRepository.create(
        {
          vehicleId: new Types.ObjectId(input.vehicleId),
          year: input.year,
          totalBeforeGrievance: input.totalBeforeGrievance,
        },
        { by },
      );
      await auditService.record({
        entityRef: grievanceRef(String(doc._id)),
        action: 'create',
        changes: [
          { field: 'totalBeforeGrievance', old: null, new: String(input.totalBeforeGrievance) },
        ],
      });
    } else {
      doc = await fleetGrievanceRepository.updateById(
        String(existing._id),
        { totalBeforeGrievance: input.totalBeforeGrievance },
        { by, version: existing.__v },
      );
      await auditService.record({
        entityRef: grievanceRef(String(doc._id)),
        action: 'update',
        changes: [
          {
            field: 'totalBeforeGrievance',
            old: String(existing.totalBeforeGrievance),
            new: String(input.totalBeforeGrievance),
          },
        ],
      });
    }
    await emit(FleetEvents.GrievanceApplied, {
      vehicleId: input.vehicleId,
      year: input.year,
      totalBeforeGrievance: input.totalBeforeGrievance,
    });
    return doc;
  }

  /** §2.9 — the annual rollup, fully derived at query time: sums + grievances + codes merged. */
  /** Omit `year` for the whole history — one row per (vehicle, year). */
  async rollup(
    years: readonly number[] | undefined,
    vehicleId?: string,
    vehicleCodes?: readonly string[],
    /** «النوع / التشغيل / الفرع» — the vehicle set (plan D10), intersected with the codes. */
    set: VehicleFilterQuery = {},
  ): Promise<FleetViolationRollupDto[]> {
    /*
     * WHICH CARS the board is asking about — several, and by CODE.
     *
     * The picker has always taken several codes; the rollup took one id, so the screen resolved a
     * lone code and sent NOTHING when two or more were picked. The chips said «١٥٠، ١٥١ +٢» while
     * the table answered for the whole fleet.
     *
     * The codes are resolved against the registry here, where it is reachable, and the repository
     * stays a query over its own documents. `[]` — codes that match no car — narrows to NOTHING
     * rather than being dropped: the codes themselves still reach the query, so a (code, year)
     * kept from the old book on a car the registry never had is found by the code the book wrote.
     *
     * The deprecated single `vehicleId` is folded in beside them, so a link saved before the
     * codes existed still narrows to the car it names.
     */
    // …and the vehicle set beside them, which a (code, year) of the old book cannot be in.
    const scope = await this.carsOf(
      { ...set, vehicleCodes },
      vehicleId === undefined ? undefined : [vehicleId],
    );
    const { vehicleIds } = scope;
    const [sums, grievances] = await Promise.all([
      fleetViolationRepository.yearSums(years, scope),
      fleetGrievanceRepository.forYears(years, vehicleIds),
    ]);
    // Cars the registry has; a (code, year) kept from the old book carries its code itself.
    const ids = [
      ...new Set([
        ...sums.flatMap((s) => (s.vehicleId === null ? [] : [s.vehicleId])),
        ...grievances.map((g) => String(g.vehicleId)),
      ]),
    ];
    const codes = new Map<string, string>();
    for (const id of ids) {
      const vehicle = await fleetVehicleRepository.findById(id);
      if (vehicle !== null) codes.set(id, vehicle.code);
    }
    return assembleRollups(
      sums,
      grievances.map((g) => ({
        vehicleId: String(g.vehicleId),
        year: g.year,
        totalBeforeGrievance: g.totalBeforeGrievance,
      })),
      codes,
    );
  }

  /**
   * R-24 / T5.11–T5.12 — the year's uncollected violations for the fleet dashboard: the company's
   * statements and the drivers' fines, the drivers' total split into attributed, «مجهول» and
   * «اسم غير مربوط» (amount and count each). The rollup's own sums over the rollup's own year rule
   * and vehicle narrowing — see `assembleYearDigest` — so the figure is the board's for that year.
   */
  async yearDigest(input: {
    year: number;
    filter: VehicleFilterQuery;
  }): Promise<FleetDashboardNowViolationsDto> {
    const scope = await this.carsOf(input.filter);
    const [sums, groups] = await Promise.all([
      fleetViolationRepository.yearSums([input.year], scope),
      fleetViolationRepository.driverFineGroups(input.year, scope),
    ]);
    return assembleYearDigest(input.year, sums, groups);
  }

  /**
   * «مخالفات قائمة» — every year's fines still owed, amount and count, for the fleet dashboard: the
   * rollup's own sums with NO year asked (`yearSums(undefined, …)` is every year) over the rollup's
   * own vehicle narrowing, so the figure is `/fleet/violations/rollup`'s footer for the whole
   * history — and beside it the drivers' owed fines by whom they are on, every year too, so the
   * split adds up to that footer («مجهول» = `unknownDriver=true&collected=false`). Two aggregates,
   * together. `bookOnly` asks for the old book's carless rows apart — the company view only.
   */
  async openDigest(input: {
    filter: VehicleFilterQuery;
    bookOnly: boolean;
  }): Promise<FleetDashboardNowViolationsOpenDto> {
    const scope = await this.carsOf(input.filter);
    const [sums, groups] = await Promise.all([
      fleetViolationRepository.yearSums(undefined, scope),
      fleetViolationRepository.driverFineGroups(undefined, scope),
    ]);
    return assembleOpenDigest(sums, groups, { bookOnly: input.bookOnly });
  }

  /** The drivers' ledger's filter for a period: its cars as `list` resolves them, its whole days. */
  private async periodFilter(query: ViolationPeriodQuery) {
    const cars = await this.carsOf(query);
    return fleetViolationRepository.violationFilter({
      kind: 'driver',
      ...(cars.vehicleIds === undefined ? {} : { vehicleIds: cars.vehicleIds }),
      vehicleCodes: cars.vehicleCodes,
      ...dayBounds(query),
    });
  }

  /**
   * «مخالفات السائقين في الفترة» — the DRIVERS' fines whose day is in the range (whole days on both
   * ends), over the register's own filter for `GET /fleet/violations?kind=driver&from&to` and the
   * same vehicle set (a set drops the old book's carless rows, as the list does), their states as
   * of now. A fine carried onto another year's statement counts by its own day on the car it sits on
   * now — where the drivers' board lists it.
   *
   * «حسب النوع»: only the types with a fine, named from the catalog (a type gone from it keeps its
   * id and a `null` name), count desc, then amount desc, then name; «غير محدد» always last.
   */
  async periodDigest(query: ViolationPeriodQuery): Promise<FleetDashboardPeriodViolationsDto> {
    const sums = await fleetViolationRepository.periodDigest(await this.periodFilter(query));
    const names = await fleetCatalogItemRepository.namesByIds(
      sums.byType.map((row) => row.violationTypeId),
    );
    const byType = sums.byType
      .map((row) => {
        const name = names.get(row.violationTypeId) ?? null;
        return {
          violationTypeId: row.violationTypeId,
          name,
          unspecified: isUnspecifiedViolationType(name),
          count: row.count,
          amount: money(row.amount),
        };
      })
      .sort(
        (a, b) =>
          Number(a.unspecified) - Number(b.unspecified) ||
          b.count - a.count ||
          b.amount - a.amount ||
          (a.name?.ar ?? '').localeCompare(b.name?.ar ?? '', 'ar') ||
          a.violationTypeId.localeCompare(b.violationTypeId),
      );
    return {
      count: sums.count,
      amount: money(sums.amount),
      owed: { count: sums.owed.count, amount: money(sums.owed.amount) },
      collected: { count: sums.collected.count, amount: money(sums.collected.amount) },
      byType,
    };
  }

  /**
   * The period's driver fines, owed and collected, as the register's FIRST PAGE lists them —
   * `GET /fleet/violations?kind=driver&from&to&sortBy=date&sortDir=desc` with the same vehicle set
   * (newest fine day first, then the newest recorded) — at most `limit`, every name resolved: the
   * car's code and make (a deleted car's too: its fines are history), the catalog type. `more` =
   * the fines left out.
   */
  async dashboardRows(
    query: ViolationPeriodQuery,
    limit: number,
  ): Promise<{ rows: FleetDashboardPeriodViolationRowDto[]; more: number }> {
    const copy = (ids: readonly string[] | undefined) => (ids === undefined ? undefined : [...ids]);
    const page = await this.list({
      from: query.from,
      to: query.to,
      vehicleCodes: copy(query.vehicleCodes),
      typeIds: copy(query.typeIds),
      operationIds: copy(query.operationIds),
      branchIds: copy(query.branchIds),
      kind: 'driver',
      page: 1,
      pageSize: limit,
      sortBy: 'date',
      sortDir: 'desc',
    });
    const carIds = [
      ...new Set(
        page.items.flatMap((doc) => (doc.vehicleId == null ? [] : [String(doc.vehicleId)])),
      ),
    ];
    const [cars, names] = await Promise.all([
      fleetVehicleRepository.findByIdsSystem(carIds),
      fleetCatalogItemRepository.namesByIds([
        ...new Set(page.items.map((doc) => String(doc.violationTypeId))),
      ]),
    ]);
    const carOf = new Map(cars.map((car) => [String(car._id), car]));
    const typeIds = [...new Set(cars.map((car) => String(car.typeId)))];
    const types =
      typeIds.length === 0 ? [] : await fleetVehicleTypeRepository.findByIdsSystem(typeIds);
    const makes = new Map(types.map((type) => [String(type._id), type.name as LocalizedString]));
    const rows = page.items.map((doc): FleetDashboardPeriodViolationRowDto => {
      const vehicleId = doc.vehicleId == null ? null : String(doc.vehicleId);
      const car = vehicleId === null ? undefined : carOf.get(vehicleId);
      const typeName = names.get(String(doc.violationTypeId)) ?? null;
      return {
        violationId: String(doc._id),
        vehicleId,
        code: car?.code ?? doc.vehicleCode ?? null,
        typeName: car?.typeId == null ? null : (makes.get(String(car.typeId)) ?? null),
        // A registry car the registry no longer lists — no record link (its fines stay).
        vehicleDeleted: vehicleId !== null && (car === undefined || car.isDeleted === true),
        // A bounded question lists dated rows only (`$gte` never matches null).
        date: doc.date === null ? ymdOf(query.from) : ymdOf(doc.date),
        driverEmployeeId: doc.driverEmployeeId == null ? null : String(doc.driverEmployeeId),
        driverName: doc.driverName ?? null,
        violationTypeId: String(doc.violationTypeId),
        violationType: typeName,
        unspecified: isUnspecifiedViolationType(typeName),
        amount: money(doc.amount),
        collected: doc.collected === true,
      };
    });
    return { rows, more: Math.max(0, page.meta.totalItems - rows.length) };
  }
}

export const fleetViolationService = new FleetViolationService();
