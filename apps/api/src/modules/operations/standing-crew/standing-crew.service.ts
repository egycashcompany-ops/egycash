// The standing crew (الطاقم الثابت) — the permanent answer to "who normally crews this vehicle".
//
// NEW CAPABILITY, no legacy counterpart to hold parity with: legacy's board started empty every
// day (contad_app.js:2305-2311). What this slice IS bound by is the daily board's own rules, and
// deliberately so — this row is the template a day is seeded from, so every rule the day enforces
// must already hold here or the seed could author a plan the day would refuse.
//
// THE RULES, and where each comes from:
//   · Slots are optional and there is no minimum crew — the daily rule (`row.spe1 || ""`, :2419).
//   · A slot holds up to CREW_SLOT_CAPACITY people — the same ceiling, for the reason above.
//   · Cross-slot and intra-slot uniqueness — the daily rules, restated in the payload schema.
//   · ONE PERSON, ONE VEHICLE across the whole standing crew — Q11's day-independent shadow.
//     Not decoration: a standing crew that puts someone on two vehicles produces a seed that
//     breaks Q11 the moment both vehicles are rostered the same day, so the descent could never be
//     trusted. Checked here against the END STATE of the whole standing crew, exactly as the daily
//     board checks Q11 against the end state of the whole day.
//   · Employees are validated to EXIST and not be exited, through the platform directory seam —
//     reference integrity for the normalized ids. NO attendance gate: this row has no day, and
//     absence is a fact about one day (the day's board leaves an away person off when it loads it).
//   · ROUND 23 — the day's SLOT rule, for the reason this whole list exists: «ممنوع ان اعين قائد
//     مكان اخصائى والعكس الا فى حالة انه قائد اخصائى». A person NEWLY put in a slot must fit it
//     (`OPERATIONS_CREW_MEMBER_WRONG_SLOT`, `crew/crew-roles.ts`) — or the standing crew would seed
//     a day with seats the day refuses. Somebody already in that slot of that vehicle's row stays.
//     The other requirement flags still gate nothing (approved decision 2).
//   · ROUND 28 — «الاتجاه» as the day stores it (`crew/crew-direction.ts`): «عاوز الاتجاه اقدر اكتبه
//     بايدى لو مش موجود فى الليست». A NEW or CHANGED direction naming active areas is stored in
//     their spelling, anything else as typed (tidied); the row's own stays while sent unchanged.
//     The same rule as the day's, and since Round 28b the day takes it: «تحميل الطاقم الثابت»
//     (`standing-load.ts` on the board) seeds a van it fills with this row's PEOPLE AND DIRECTION —
//     the direction only where the day's row has none, never one the day's save would refuse —
//     never its time.
//   · A vehicle must exist in the Fleet registry — but NOT be on a duty roster. Being rostered is
//     a per-DAY fact and this row has no day; demanding it would make the permanent crew of a
//     vehicle un-editable on any day Fleet had not yet rostered it.
//
// S8 — NOTHING OF ATM (docs/12-planning/atm-crew-board.md §16). The owner, 2026-12-01: «كشف الطاقم
// والطاقم الثابت متغيروش ليه ؟ انا اصلا عاوز ميبقاش ف اوبشن ان نقل اموال تظهرلها اى حاجة منatm». An
// ATM van (Fleet's «التشغيل» classified ATM, even when the cash setting names it) is never listed in
// the rows nor offered by «إضافة سيارة», and the save refuses one added (`OPERATIONS_CREW_VEHICLE_ATM`);
// somebody of ATM's staff list (the one the ATM board offers) is refused a seat
// (`OPERATIONS_CREW_MEMBER_ATM`), whatever «إدارات العمليات» ticks. «إضافة سيارة» is not made cash
// only: it offers what it offered, less the ATM vans.
//
// §18 — THE OWNER'S JOB TITLES (2026-12-06): «دى انواع القادة وانواع الاخصائيين اللى انا عاوزخم يظهر
// فى نقل الاموال». Nobody is NEWLY seated without «قائد طاقم» or a title starting with «أخصائي نقل
// أموال» (`OPERATIONS_CREW_MEMBER_JOB_TITLE`, after the ATM refusal), as the people picker offers;
// one already on that vehicle's row stays.
//
// Removal is EXPLICIT and separate from saving. An absent row means "unchanged", never "deleted":
// the board sends only changed rows, so inferring deletion from absence would empty the fleet the
// first time someone saved a single edit.
import {
  ErrorCodes,
  MAX_PAGE_SIZE,
  OperationsEvents,
  OperationsSettingKeys,
  type OperationsStandingCrewBoardDto,
  type OperationsStandingCrewRowDto,
  type OperationsUncodedVehicleDto,
  type SetOperationsStandingCrew,
  type SetOperationsStandingCrewRow,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { logger } from '../../../infrastructure/logging/logger';
import { AppError, ConflictError, NotFoundError, ValidationError } from '../../../shared/errors';
import { auditService } from '../../../platform/audit';
import { getDirectoryEmployee } from '../../../platform/directory';
import { emit } from '../../../platform/kernel/event-bus';
import { unitOfWork } from '../../../platform/kernel/unit-of-work';
import { diffChanges } from '../../../shared/utils/diff';
// §9.4 (frozen fleet design): Operations reads the Fleet registry and never writes it.
import { settingsService } from '../../../platform/settings';
import {
  fleetOperationIdsOfKind,
  fleetVehicleRepository,
  fleetVehicleTypeNames,
} from '../fleet-boundary';
import { isAtmVan } from '../crew/cash-vans';
import { atmStaffDepartmentIds, isAtmPerson } from '../crew/crew-departments';
import { citCrewTitled } from '../crew/crew-job-titles';
import { slotIds } from '../crew/crew-slots';
import { byCarForPicker, isUnidentified, uncodedOf } from '../crew/uncoded-vehicles';
import { CREW_SLOT_FIELD, crewRolesOf, refuseWrongSlots } from '../crew/crew-roles';
import { directionResolver } from '../crew/crew-direction';
import { operationsStandingCrewRepository } from './standing-crew.repository';
import { type OperationsStandingCrewDoc } from './standing-crew.model';

/** Organization scope: which vehicles carry cash is a fleet fact, not a per-user preference. */
const ORG_SUBJECT = { userId: null, branchId: null };

const entityRef = (id: string) => ({
  moduleId: 'operations',
  entityType: 'standingCrew',
  entityId: id,
});

/** The audited/compared surface — the crew facts, nothing derived. */
const snapshot = (doc: OperationsStandingCrewDoc) => ({
  captainEmployeeIds: slotIds(doc.captainEmployeeIds),
  specialist1EmployeeIds: slotIds(doc.specialist1EmployeeIds),
  specialist2EmployeeIds: slotIds(doc.specialist2EmployeeIds),
  direction: doc.direction,
  plannedTime: doc.plannedTime,
});

/** Everyone a payload row puts on the vehicle, across all three slots. */
const rowCrew = (row: SetOperationsStandingCrewRow): string[] => [
  ...(row.captainEmployeeIds ?? []),
  ...(row.specialist1EmployeeIds ?? []),
  ...(row.specialist2EmployeeIds ?? []),
];

/** Everyone a STORED row puts on the vehicle — the same flattening, from the other side. */
const storedCrew = (doc: OperationsStandingCrewDoc): string[] => [
  ...slotIds(doc.captainEmployeeIds),
  ...slotIds(doc.specialist1EmployeeIds),
  ...slotIds(doc.specialist2EmployeeIds),
];

const toDto = (
  doc: OperationsStandingCrewDoc,
  vehicleCode: string,
  uncoded: OperationsUncodedVehicleDto | null,
): OperationsStandingCrewRowDto => ({
  id: String(doc._id),
  vehicleId: String(doc.vehicleId),
  vehicleCode,
  uncoded,
  ...snapshot(doc),
  version: doc.__v,
  createdAt: doc.createdAt.toISOString(),
  updatedAt: doc.updatedAt.toISOString(),
});

/** What the standing crew reads of a Fleet car — Round 32: its plate and type too. */
interface RegistryVehicle {
  _id: unknown;
  code: string;
  plateNumber: string;
  typeId: Types.ObjectId;
  operationId: Types.ObjectId | null;
  status: string;
}

class OperationsStandingCrewService {
  /**
   * The WHOLE Fleet registry, paged.
   *
   * This used to be a single `list()` call at MAX_PAGE_SIZE, which was wrong in two ways at once
   * on any fleet past a hundred vehicles — and `list()` sorts newest-first, so the ones it dropped
   * were the oldest, exactly the vehicles most likely to be long-standing cash carriers. The
   * picker silently lost them, and, worse, this same page is the vehicle-CODE lookup: a standing
   * row whose vehicle fell off the page rendered with a raw ObjectId where its code should be.
   * A server-side warning was no help to the operator reading that screen.
   *
   * Unscoped, exactly as `crew.service.ts` reads the registry for the daily board: the crew surface
   * is organization-wide, and a branch-scoped read would hide half the fleet from the person
   * maintaining it.
   */
  private async allVehicles(): Promise<RegistryVehicle[]> {
    const vehicles: RegistryVehicle[] = [];
    // A hard ceiling so a runaway page count cannot hang a request. Ten pages is 1,000 vehicles —
    // an order of magnitude past any cash-transfer fleet, and the log says so if it is ever hit.
    const MAX_PAGES = 10;
    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const result = await fleetVehicleRepository.list({ page, pageSize: MAX_PAGE_SIZE });
      vehicles.push(...result.items);
      if (vehicles.length >= result.meta.totalItems) return vehicles;
      if (page === MAX_PAGES) {
        logger.warn(
          { totalItems: result.meta.totalItems, read: vehicles.length },
          'operations: the Fleet registry outgrew the standing-crew page ceiling',
        );
      }
    }
    return vehicles;
  }

  /** The standing crew, plus the Fleet vehicles that could still join it. */
  async board(): Promise<OperationsStandingCrewBoardDto> {
    const [all, vehicles, cashTransferOperationIds, typeNames, atmOperationIds] = await Promise.all(
      [
        operationsStandingCrewRepository.findAll(),
        this.allVehicles(),
        settingsService.resolve<string[]>(
          OperationsSettingKeys.CashTransferOperationIds,
          ORG_SUBJECT,
        ),
        fleetVehicleTypeNames(),
        // S8 — Fleet's own ATM operations: their vans are never listed nor offered here.
        fleetOperationIdsOfKind('atm'),
      ],
    );

    const byId = new Map(vehicles.map((vehicle) => [String(vehicle._id), vehicle]));
    const atmOperations = new Set(atmOperationIds);
    const isAtm = (vehicle: { operationId: Types.ObjectId | null } | undefined): boolean =>
      vehicle !== undefined &&
      isAtmVan(atmOperations, vehicle.operationId == null ? null : String(vehicle.operationId));
    // S8 — a standing crew on an ATM van is never listed (the owner: none has been entered).
    const stored = all.filter((row) => !isAtm(byId.get(String(row.vehicleId))));
    const inCrew = new Set(all.map((row) => String(row.vehicleId)));
    const cashOperations = new Set(cashTransferOperationIds);
    const named = (vehicle: RegistryVehicle) => ({
      vehicleCode: vehicle.code,
      plateNumber: vehicle.plateNumber,
      typeId: String(vehicle.typeId),
    });

    const rows = stored
      // A stored row whose vehicle no longer resolves keeps its id as its label rather than
      // vanishing: a crew nobody can see is a crew nobody can fix.
      // Round 32 critic — a van whose code names nothing is named by its plate (`uncoded`), as
      // «إضافة سيارة» named it when it joined.
      .map((row) => {
        const vehicle = byId.get(String(row.vehicleId));
        return vehicle === undefined
          ? toDto(row, String(row.vehicleId), null)
          : toDto(row, vehicle.code, uncodedOf(named(vehicle), typeNames));
      })
      // Vehicle code, not insertion order: it is the identifier operators actually say out loud,
      // and it keeps the board stable across saves without storing a hand-maintained order.
      // Round 32 — NATURALLY (61, 101, 150 …; it was text: «101» before «61»), a code that names
      // nothing last. Such a van stays on the board as it is — it is Operations' own row (two of
      // them by their plate, the Round 32 critic).
      .sort(byCarForPicker);

    // WHICH VEHICLES MAY JOIN — the Fleet designation, read from Fleet's own field.
    //
    // `operationId` (التشغيل) is where the Movement department says what a vehicle runs as; it is
    // the ECMS form of the legacy `cars.department`, which held "نقل اموال" on exactly these vans.
    // Which catalog item means that is CONFIGURATION, because the catalog is admin-named and
    // deliberately never seeded — matching the Arabic text would be legacy bug H5, recorded as
    // "never matches real data" and explicitly not carried.
    //
    // Unconfigured means UNFILTERED. A filter nobody set up must not quietly hide the fleet, so an
    // install that has not named its cash-transfer operation sees every vehicle and is told why.
    //
    // S8 — and never an ATM van, filtered or not: Fleet's ATM operation stays out even when the
    // setting names it. The list is NOT made cash-only — only the ATM vans leave it.
    const designated = (vehicle: { operationId: Types.ObjectId | null }): boolean =>
      (cashOperations.size === 0 || cashOperations.has(String(vehicle.operationId))) &&
      !isAtm(vehicle);

    // ...AND IT HAS TO BE A VEHICLE THAT STILL RUNS. `outOfService` and `disposed` are Fleet
    // saying this van cannot carry anything; offering it a permanent crew would be planning work
    // for a vehicle in the workshop or already sold. Unlike the designation filter this needs no
    // configuration — the statuses are a closed vocabulary, and only one of them means "in use".
    const running = (vehicle: { status: string }): boolean => vehicle.status === 'active';

    // Round 32 — «دى مشكلة بيظهر عربيات ايه الاصفار دى»: a car whose code names nothing («0», «00» …)
    // is offered LAST, named by its plate (`uncoded`); one whose plate names nothing either cannot be
    // told from the next — left out, and counted (`unidentifiedVehicles`). Codes naturally.
    const candidates = vehicles
      .filter((vehicle) => !inCrew.has(String(vehicle._id)))
      .filter(designated)
      .filter(running);
    const unidentified = candidates.filter((vehicle) => isUnidentified(named(vehicle)));
    const available = candidates
      .filter((vehicle) => !unidentified.includes(vehicle))
      .map((vehicle) => ({
        vehicleId: String(vehicle._id),
        vehicleCode: vehicle.code,
        uncoded: uncodedOf(named(vehicle), typeNames),
      }))
      // Round 32 critic — two uncoded cars by their PLATE (their zeros say nothing).
      .sort(byCarForPicker);

    // A vehicle ALREADY in the standing crew is never removed from `rows` by either filter — save
    // an ATM van's (S8, above), which is never a cash crew's. Fleet
    // re-classifying or retiring a van does not un-crew it behind Operations' back — the row is
    // Operations' own statement, and taking it out is Operations' own act. What it DOES mean is
    // that a van sold last week keeps showing its crew until somebody removes it, which is the
    // visible prompt to do so rather than a silent disappearance.
    return {
      rows,
      available,
      unidentifiedVehicles: unidentified.length,
      availableIsFiltered: cashOperations.size > 0,
    };
  }

  async save(input: SetOperationsStandingCrew, by: string): Promise<{ changedCount: number }> {
    // Vehicle reference integrity, resolved OUTSIDE the transaction: Fleet owns these rows.
    // EXISTENCE only — not "is on today's roster", which is a fact this dateless row cannot have.
    //
    // A row that ALREADY EXISTS is exempt. Fleet can retire a vehicle after Operations put it in
    // the standing crew, and refusing to accept its row would strand it: the end-state check below
    // demands that vehicle's row in the payload before its crew can be released, so a blanket
    // rejection made that crew permanently unmovable and the vehicle permanently unremovable. An
    // unknown vehicle is refused only when somebody is trying to ADD one.
    const storedRows = await operationsStandingCrewRepository.findAll();
    const known = new Set(storedRows.map((row) => String(row.vehicleId)));
    // S8 — a vehicle ADDED is never an ATM van (Fleet's «التشغيل»; one already held is not asked
    // again). Fleet's ATM operations are read once, only when the save adds a vehicle.
    let atmOperations: ReadonlySet<string> | null = null;
    for (const [index, row] of input.rows.entries()) {
      if (known.has(row.vehicleId)) continue;
      const vehicle = await fleetVehicleRepository.findById(row.vehicleId);
      if (vehicle === null) {
        throw new ValidationError([
          { field: 'body.rows', code: 'UNKNOWN', message: `vehicle ${row.vehicleId} not found` },
        ]);
      }
      atmOperations ??= new Set(await fleetOperationIdsOfKind('atm'));
      const operationId = vehicle.operationId == null ? null : String(vehicle.operationId);
      if (isAtmVan(atmOperations, operationId)) {
        throw new AppError(
          ErrorCodes.OPERATIONS_CREW_VEHICLE_ATM,
          422,
          `vehicle ${row.vehicleId} is an ATM vehicle (Fleet «التشغيل») — never in the standing crew`,
          {
            details: [
              { field: 'vehicleId', code: 'ATM_VEHICLE', message: row.vehicleId },
              { field: 'rows', code: 'ROW_INDEX', message: String(index) },
            ],
          },
        );
      }
    }

    // Employee reference integrity through the directory seam: existence and not-exited. No
    // attendance or other flag check; the role a slot takes is asked below (Round 23). The one
    // department asked is ATM's (S8): nobody of ATM's staff list is NEWLY seated on a vehicle — and
    // (§18) nobody without a cash-transfer crew job title; one already on that vehicle's standing
    // row stays, by the day's rule.
    const people = [...new Set(input.rows.flatMap(rowCrew))];
    const departmentOf = new Map<string, string | null>();
    const jobTitleOf = new Map<string, string | null>();
    for (const employeeId of people) {
      const employee = await getDirectoryEmployee(employeeId);
      if (employee === null) {
        throw new ValidationError([
          { field: 'body.rows', code: 'UNKNOWN', message: `employee ${employeeId} not found` },
        ]);
      }
      if (employee.status === 'exited') {
        throw new ConflictError(`employee ${employeeId} has exited and cannot be assigned`);
      }
      departmentOf.set(employeeId, employee.departmentId);
      jobTitleOf.set(employeeId, employee.jobTitleId ?? null);
    }
    if (people.length > 0) {
      const atmStaff = await atmStaffDepartmentIds();
      // §18 — the job titles, by name, in one read of the catalogue (`crew/crew-job-titles.ts`).
      const titled = await citCrewTitled(
        [...jobTitleOf.values()].map((jobTitleId) => ({ jobTitleId })),
      );
      const storedByVehicle = new Map(storedRows.map((row) => [String(row.vehicleId), row]));
      for (const [index, row] of input.rows.entries()) {
        const stored = storedByVehicle.get(row.vehicleId);
        const already = new Set(stored === undefined ? [] : storedCrew(stored));
        const placed = rowCrew(row).filter((employeeId) => !already.has(employeeId));
        const atm = placed.find((employeeId) =>
          isAtmPerson(atmStaff, departmentOf.get(employeeId)),
        );
        if (atm !== undefined) {
          throw new AppError(
            ErrorCodes.OPERATIONS_CREW_MEMBER_ATM,
            422,
            `employee ${atm} is of the ATM staff list and cannot be on a cash crew`,
            {
              details: [
                { field: 'employeeId', code: 'ATM_CREW', message: atm },
                { field: 'rows', code: 'ROW_INDEX', message: String(index) },
              ],
            },
          );
        }
        const untitled = placed.find((employeeId) => !titled(jobTitleOf.get(employeeId)));
        if (untitled === undefined) continue;
        throw new AppError(
          ErrorCodes.OPERATIONS_CREW_MEMBER_JOB_TITLE,
          422,
          `employee ${untitled} holds no cash-transfer crew job title and cannot be on a cash crew`,
          {
            details: [
              { field: 'employeeId', code: 'JOB_TITLE', message: untitled },
              { field: 'rows', code: 'ROW_INDEX', message: String(index) },
            ],
          },
        );
      }
    }

    // Round 23: what each of them IS — captain, specialist, or both — in ONE read of the
    // requirements for all of them.
    const roles = await crewRolesOf(people);

    const outcome = await unitOfWork(async (session) => {
      const existing = await operationsStandingCrewRepository.findAll(session);
      const byVehicle = new Map(existing.map((row) => [String(row.vehicleId), row]));

      // ROUND 23 — the day's slot rule: nobody NEWLY in a slot his role does not fit. Somebody
      // ALREADY in that SAME slot of that SAME vehicle's standing row passes unchecked — written
      // before this rule, or before «متطلبات الطاقم» changed his flags — so the row's other changes
      // still save; the day's board will not load him into that seat (it skips him and says so).
      refuseWrongSlots(input.rows, roles, (index, slot) => {
        const current = byVehicle.get(input.rows[index]?.vehicleId ?? '');
        return current === undefined ? [] : slotIds(current[CREW_SLOT_FIELD[slot]]);
      });

      // One person, one vehicle — checked against the END STATE of the whole standing crew (the
      // daily board's Q11 shape). A row outside the payload still holding a payload crew member
      // means the save forgot the releasing row; the client must send BOTH sides of a move, which
      // is exactly what a drag produces.
      const payloadVehicles = new Set(input.rows.map((row) => row.vehicleId));
      const payloadCrew = new Set(input.rows.flatMap(rowCrew));
      for (const row of existing) {
        if (payloadVehicles.has(String(row.vehicleId))) continue;
        for (const occupant of storedCrew(row)) {
          if (payloadCrew.has(occupant)) {
            throw new ConflictError(
              `employee ${occupant} already holds a standing crew place on vehicle ${String(row.vehicleId)}; include that vehicle's row to release them`,
            );
          }
        }
      }

      const changed: { id: string; vehicleId: string; next: ReturnType<typeof snapshot> }[] = [];
      const audits: {
        entityId: string;
        action: 'create' | 'update';
        changes: ReturnType<typeof diffChanges>;
      }[] = [];

      // «الاتجاه» — the day's rule (Round 28, `crew-direction.ts`): an area's name in the area's
      // spelling, anything else as typed, the row's own kept exactly while sent unchanged. One
      // rule so the two boxes behave alike — and (Round 28b) because the day reads it: «تحميل
      // الطاقم الثابت» copies the people and the direction, never the time (`standing-load.ts`).
      const directionOf = directionResolver();

      for (const [index, row] of input.rows.entries()) {
        const current = byVehicle.get(row.vehicleId);
        // An omitted slot CLEARS it, the same dialect the daily board speaks. The board sends
        // whole rows; `undefined` means "nobody", never "keep what is there".
        const next = {
          captainEmployeeIds: row.captainEmployeeIds ?? [],
          specialist1EmployeeIds: row.specialist1EmployeeIds ?? [],
          specialist2EmployeeIds: row.specialist2EmployeeIds ?? [],
          direction: await directionOf(row.direction, [current?.direction], index),
          plannedTime: row.plannedTime ?? null,
        };
        const set: Partial<OperationsStandingCrewDoc> = {
          captainEmployeeIds: next.captainEmployeeIds.map((id) => new Types.ObjectId(id)),
          specialist1EmployeeIds: next.specialist1EmployeeIds.map((id) => new Types.ObjectId(id)),
          specialist2EmployeeIds: next.specialist2EmployeeIds.map((id) => new Types.ObjectId(id)),
          direction: next.direction,
          plannedTime: next.plannedTime,
        };

        let doc: OperationsStandingCrewDoc;
        if (current === undefined) {
          // AN EMPTY ROW IS CREATED HERE, unlike on the daily board where it is skipped. There it
          // means "nothing happened"; here it means "this vehicle is in the cash-transfer fleet
          // and has no standing crew yet" — which is the fact the whole entity exists to record.
          doc = await operationsStandingCrewRepository.create(
            { vehicleId: new Types.ObjectId(row.vehicleId), ...set },
            { by, session },
          );
          audits.push({
            entityId: String(doc._id),
            action: 'create',
            changes: diffChanges({}, snapshot(doc)),
          });
        } else {
          const before = snapshot(current);
          if (JSON.stringify(before) === JSON.stringify(next)) continue;
          doc = await operationsStandingCrewRepository.updateById(String(current._id), set, {
            by,
            version: current.__v,
            session,
          });
          audits.push({
            entityId: String(doc._id),
            action: 'update',
            changes: diffChanges(before, snapshot(doc)),
          });
        }
        changed.push({ id: String(doc._id), vehicleId: row.vehicleId, next: snapshot(doc) });
      }
      return { changed, audits };
    });

    // Audit + events only after the transaction has committed (the roster convention).
    for (const audit of outcome.audits) {
      await auditService.record({
        entityRef: entityRef(audit.entityId),
        action: audit.action,
        changes: audit.changes,
      });
    }
    for (const row of outcome.changed) {
      await emit(OperationsEvents.StandingCrewChanged, {
        standingCrewId: row.id,
        vehicleId: row.vehicleId,
        removed: false,
        captainEmployeeIds: row.next.captainEmployeeIds,
        specialist1EmployeeIds: row.next.specialist1EmployeeIds,
        specialist2EmployeeIds: row.next.specialist2EmployeeIds,
      });
    }
    return { changedCount: outcome.changed.length };
  }

  /**
   * Take a vehicle out of the cash-transfer fleet.
   *
   * Soft delete, so the row stays as the record of who used to crew it — and so the partial unique
   * index lets the same vehicle be added back later without colliding with its own tombstone.
   *
   * This touches NO day. Crew already planned onto that vehicle for a day stands: those rows are
   * that day's record of who actually went out, and rewriting history because a vehicle left the
   * fleet in August would falsify March.
   */
  async remove(vehicleId: string, by: string): Promise<void> {
    const current = await operationsStandingCrewRepository.findByVehicle(vehicleId);
    if (current === null) throw new NotFoundError('standing crew not found for this vehicle');

    const before = snapshot(current);
    // No version lock: `softDeleteById` carries none anywhere in this codebase, and inventing one
    // here would be the only version-locked delete in the repository. The race it leaves — two
    // people removing the same vehicle at once — resolves to the same end state, and the second
    // caller gets a NotFoundError from the read above.
    await operationsStandingCrewRepository.softDeleteById(String(current._id), { by });
    await auditService.record({
      entityRef: entityRef(String(current._id)),
      action: 'delete',
      changes: diffChanges(before, {}),
    });
    await emit(OperationsEvents.StandingCrewChanged, {
      standingCrewId: String(current._id),
      vehicleId,
      removed: true,
      // The emptied slots, carried rather than omitted: a subscriber that only ever sees an empty
      // list cannot tell a cleared crew from a vehicle that is gone. `removed` says which.
      captainEmployeeIds: before.captainEmployeeIds,
      specialist1EmployeeIds: before.specialist1EmployeeIds,
      specialist2EmployeeIds: before.specialist2EmployeeIds,
    });
  }
}

export const operationsStandingCrewService = new OperationsStandingCrewService();
