// «لوحة تشغيلة الصراف الآلي» — the board, its context and its save (docs/12-planning/atm-crew-board.md
// §8.5–§8.7, D6–D8, D10, D11).
//
// «operations/crew-board — الشاشة دى عاوز زيها بس للATM بس مع بعض التغيرات». One branch, one day
// (Q-scope «نقل الاموال و ATM كل فرع لوحده»):
//   · A4 «العربيات اللى تظهر اللى هى متعينه ATM فقط والقادة والاخصائيين اللى متعينين من الhr انهم
//     ATM» — the branch's active ATM vans (Fleet's «التشغيل», fleet-boundary.ts) and the people of
//     the leader list's departments in the branch (crew-people.ts);
//   · A3 / Q-shifts — a van opens as its morning row; «+» adds its evening row; a row may work
//     «صباحي ومسائي»; the same person may work the morning and the evening (D6, atm-crew.ts);
//   · B1 / B2 — one person per slot; a specialist may lead, a leader never takes a specialist's slot
//     (the save refuses a NEW seat that does not fit; a seat held before a role change stays);
//   · A1 «القطاع» and «النوع» and «الاتجاه» from «البيانات المرجعية» (operations-boundary.ts); A2 — no
//     notes.
//
// «لا تعتمد على إدخال branchId من الـfrontend كحقيقة أمنية»: every branch a request names is resolved
// through ATM's links and checked against the caller's grants first (crew-branch.ts). ATM's links:
// the rows of every branch filed as the board's are its rows (`branchesFiledAs`, X-9); a save keeps
// a saved row filed where it is and files only a new row under the board's branch (re-run Z2), and
// refuses a draft read under other links (re-run Z1). One person per shift and one van per slot hold
// company-wide for the date (DA-18): the van half by `ux_date_vehicle_slot`, the person half by a
// best-effort read inside the save's transaction (G-20).
import {
  ErrorCodes,
  addDaysYmd,
  atmVanSlotOf,
  cairoYmd,
  isUnidentified,
  uncodedOf,
  ymdToUtcDate,
  type AtmCrewBoardDto,
  type AtmCrewBoardQuery,
  type AtmCrewContextDto,
  type AtmCrewFreeVanDto,
  type AtmCrewPlanResultDto,
  type AtmCrewVanDto,
  type SaveAtmCrewPlan,
  type SaveAtmCrewRow,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { AppError, ValidationError } from '../../../shared/errors';
import { branchChoices } from '../../../shared/base/branch-scope';
import { isDuplicateKeyError } from '../../../shared/base/index-sync';
import { diffChanges } from '../../../shared/utils/diff';
import { type AuthContext } from '../../../shared/types';
import { auditService } from '../../../platform/audit';
import { getDirectoryEmployees, type DirectoryEmployee } from '../../../platform/directory';
import { unitOfWork } from '../../../platform/kernel/unit-of-work';
import {
  atmOperationIds,
  atmVans,
  dutyRowsOn,
  vanFacts,
  vansInWorkshop,
  vehicleTypeNames,
  type FleetKindVehicle,
} from '../fleet-boundary';
import {
  activeAreaNames,
  directionResolver,
  sectorsByIds,
  sectorsInOrder,
  shiftTypesByIds,
  shiftTypesInOrder,
} from '../operations-boundary';
import { branchesFiledAs } from '../shared/atm-context';
import { type AtmCrewAssignmentDoc } from './crew-assignment.model';
import { atmCrewAssignmentRepository } from './crew-assignment.repository';
import { atmCrewAvailabilityOn } from './crew-availability';
import {
  atmCrewActiveBranches,
  atmCrewPlans,
  atmCrewReadableBranches,
  requireAtmCrewPlannable,
  requireAtmCrewReadable,
  type AtmCrewBranch,
} from './crew-branch';
import { atmCrewPeople } from './crew-people';
import {
  catalogRefusalDetails,
  newlyChosen,
  newlyPlacedPeople,
  newlyPlacedVans,
  personRefusalDetails,
  takenElsewhereDetails,
  unknownRowDetails,
  vanRefusalDetails,
  type AtmSavedRow,
} from './crew-plan-checks';
import { signalCrewBoard } from './crew-signals';
import {
  atmCrewRowFacts,
  atmCrewSnapshot,
  toAtmCrewRowDto,
  type AtmCrewRowFacts,
} from './crew-snapshot';

const entityRef = (id: string) => ({
  moduleId: 'atm',
  entityType: 'crewAssignment',
  entityId: id,
});

/** 409 — another desk saved this board since the draft was read, or a link changed (§8.7). */
const stale = (): AppError =>
  new AppError(
    ErrorCodes.ATM_CREW_PLAN_STALE,
    409,
    'the crew board of this branch changed since it was read — reload it and save again',
  );

const lower = (id: string | null): string | null => (id === null ? null : id.toLowerCase());

/** A row of the body with every id as the server spells ids — lowercased. */
const normalized = (row: SaveAtmCrewRow): SaveAtmCrewRow => ({
  ...row,
  ...(row.id === undefined ? {} : { id: row.id.toLowerCase() }),
  vehicleId: lower(row.vehicleId),
  sectorId: lower(row.sectorId),
  shiftTypeId: lower(row.shiftTypeId),
  leaderEmployeeId: lower(row.leaderEmployeeId),
  specialist1EmployeeId: lower(row.specialist1EmployeeId),
  specialist2EmployeeId: lower(row.specialist2EmployeeId),
});

const toSavedRow = (doc: AtmCrewAssignmentDoc): AtmSavedRow => {
  const facts = atmCrewRowFacts(doc);
  return {
    id: String(doc._id),
    vehicleId: facts.vehicleId,
    shift: facts.shift,
    sectorId: facts.sectorId,
    shiftTypeId: facts.shiftTypeId,
    leaderEmployeeId: facts.leaderEmployeeId,
    specialist1EmployeeId: facts.specialist1EmployeeId,
    specialist2EmployeeId: facts.specialist2EmployeeId,
  };
};

/** Everybody a saved row seats, in slot order. */
const seatsOf = (doc: AtmCrewAssignmentDoc): string[] =>
  [doc.leaderEmployeeId, doc.specialist1EmployeeId, doc.specialist2EmployeeId]
    .filter((id) => id != null)
    .map(String);

const oidOrNull = (id: string | null): Types.ObjectId | null =>
  id === null ? null : new Types.ObjectId(id);

/** A row's next state as the collection stores it — `vanSlot` derived (X-7), never `branchId`. */
const toStored = (next: AtmCrewRowFacts): Partial<AtmCrewAssignmentDoc> => ({
  vehicleId: oidOrNull(next.vehicleId),
  shift: next.shift,
  vanSlot: next.vehicleId === null ? null : atmVanSlotOf(next.shift),
  sectorId: oidOrNull(next.sectorId),
  direction: next.direction,
  plannedTime: next.plannedTime,
  shiftTypeId: oidOrNull(next.shiftTypeId),
  rowColour: next.rowColour,
  leaderEmployeeId: oidOrNull(next.leaderEmployeeId),
  specialist1EmployeeId: oidOrNull(next.specialist1EmployeeId),
  specialist2EmployeeId: oidOrNull(next.specialist2EmployeeId),
  pairToken: next.pairToken,
});

/**
 * A new row with no van, nobody, no field and no pair is nothing to save (§8.7). A pair's blank
 * «مسائي» row is something: it holds the pair (rev 5).
 */
const isNothing = (next: AtmCrewRowFacts): boolean =>
  next.vehicleId === null &&
  next.leaderEmployeeId === null &&
  next.specialist1EmployeeId === null &&
  next.specialist2EmployeeId === null &&
  next.sectorId === null &&
  next.direction === null &&
  next.plannedTime === null &&
  next.shiftTypeId === null &&
  next.rowColour === null &&
  next.pairToken === null;

interface PendingAudit {
  entityId: string;
  action: 'create' | 'update' | 'delete';
  changes: ReturnType<typeof diffChanges>;
}

const vanName = (car: FleetKindVehicle) => ({
  vehicleCode: car.code,
  plateNumber: car.plateNumber,
  typeId: car.typeId,
});

class AtmCrewService {
  /**
   * `GET /atm/crew-board/context` (§8.5): the branches the board and «القادة والأخصائيون» may be
   * read for, whether each is planned, and where the page opens (`branchChoices`: the top bar's
   * branch, else the caller's own, else the first listed — §19). The default is chosen among the
   * branches the answer names, in the order it names them, so it is always the select's own entry.
   */
  async context(ctx: AuthContext): Promise<AtmCrewContextDto> {
    const [readable, active] = await Promise.all([
      atmCrewReadableBranches(ctx),
      atmCrewActiveBranches(),
    ]);
    const names = new Map(active.map((branch) => [branch.id, branch.name]));
    const named = readable.filter((id) => names.has(id));
    const choices = branchChoices(ctx, named, (id) => atmCrewPlans(ctx, id));
    return {
      branches: choices.branches.flatMap((branch) => {
        const name = names.get(branch.id);
        return name === undefined ? [] : [{ id: branch.id, name, canPlan: branch.canPlan }];
      }),
      defaultBranchId: choices.defaultBranchId,
    };
  }

  /** `GET /atm/crew-board?date=&branchId=` (§8.6) — the branch checked against the reach first. */
  async board(
    query: AtmCrewBoardQuery,
    ctx: AuthContext,
    now: Date = new Date(),
  ): Promise<AtmCrewBoardDto> {
    const branch = await requireAtmCrewReadable(ctx, query.branchId, 'query.branchId');
    return this.read(branch, query.date ?? addDaysYmd(cairoYmd(now), 1), ctx, now);
  }

  /** The board of a branch already resolved and checked (§8.6 steps 2–9). */
  private async read(
    branch: AtmCrewBranch,
    date: string,
    ctx: AuthContext,
    now: Date,
  ): Promise<AtmCrewBoardDto> {
    const today = cairoYmd(now);
    const past = date < today;
    const day = ymdToUtcDate(date);
    const filedAs = branchesFiledAs(branch.links, branch.branchId);

    // Step 2 — the board branch's own head (a head filed under a linked source is ignored) FIRST,
    // then the rows of every branch filed as the board's, and the catalogs. The head before the
    // rows, as the zone set's read (map.service.ts `zones()`) and the CIT board read them: a save
    // committing between the two gives newer rows under the older version, so the next save is a
    // 409; the other order would label old rows with the new version and let that save overwrite
    // the other desk's work (§8.6 step 2). The save's answer is this read too.
    const version = await atmCrewAssignmentRepository.dayVersion(branch.branchId, date);
    const [rows, operationIds, sectors, shiftTypes, directions, typeNames, duty] =
      await Promise.all([
        atmCrewAssignmentRepository.liveForBranchDay(filedAs, date),
        atmOperationIds(),
        sectorsInOrder(),
        shiftTypesInOrder(),
        activeAreaNames(),
        vehicleTypeNames(),
        dutyRowsOn(day),
      ]);

    // Step 3 — the branch's active ATM vans (D8); the roster vans are those Fleet rosters that day.
    const vans = await atmVans(filedAs, operationIds);
    const vanById = new Map(vans.map((car) => [car.vehicleId, car]));
    const dutyById = new Map(duty.map((row) => [row.vehicleId, row]));
    const rosterVans = vans.filter((car) => dutyById.has(car.vehicleId));

    // Step 4 — every van a saved row holds that is not a roster van, in the order its first row was
    // created (the rows arrive in creation order).
    const vanRows = rows.filter((row) => row.vehicleId != null);
    const heldIds = [...new Set(vanRows.map((row) => String(row.vehicleId)))];
    const offRosterIds = heldIds.filter((id) => !(vanById.has(id) && dutyById.has(id)));
    const unknownIds = offRosterIds.filter((id) => !vanById.has(id));
    const offRosterFacts =
      unknownIds.length === 0 ? new Map<string, FleetKindVehicle>() : await vanFacts(unknownIds);
    const rowOf = (vehicleId: string, slot: 'main' | 'evening') => {
      const found = vanRows.find(
        (row) => String(row.vehicleId) === vehicleId && atmVanSlotOf(row.shift) === slot,
      );
      return found === undefined ? null : toAtmCrewRowDto(found);
    };

    // Fleet's drivers that day, by NAME only (as on the CIT board).
    const driverIds = [...new Set(duty.flatMap((row) => row.driverEmployeeIds))];
    const drivers =
      driverIds.length === 0
        ? new Map<string, DirectoryEmployee>()
        : await getDirectoryEmployees(driverIds);
    const driversOf = (vehicleId: string) =>
      (dutyById.get(vehicleId)?.driverEmployeeIds ?? []).map((employeeId) => ({
        employeeId,
        fullNameAr: drivers.get(employeeId)?.fullNameAr ?? null,
      }));

    const toVan = (vehicleId: string, car: FleetKindVehicle | undefined): AtmCrewVanDto => ({
      vehicleId,
      vehicleCode: car?.code ?? vehicleId,
      uncoded: car === undefined ? null : uncodedOf(vanName(car), typeNames),
      onRoster: dutyById.has(vehicleId),
      drivers: driversOf(vehicleId),
      isAtmVan: vanById.has(vehicleId),
      main: rowOf(vehicleId, 'main'),
      evening: rowOf(vehicleId, 'evening'),
    });
    const boardVans: AtmCrewVanDto[] = [
      ...rosterVans.map((car) => toVan(car.vehicleId, car)),
      ...offRosterIds.map((id) => toVan(id, vanById.get(id) ?? offRosterFacts.get(id))),
    ];

    // Step 6 — the branch's ATM vans neither on the roster nor held; one whose code and plate both
    // name nothing cannot be told from the next: left out, and counted (Round 32's rule).
    const held = new Set(heldIds);
    const uncrewed = vans.filter((car) => !dutyById.has(car.vehicleId) && !held.has(car.vehicleId));
    const unidentified = uncrewed.filter((car) => isUnidentified(vanName(car)));
    const free = uncrewed.filter((car) => !unidentified.includes(car));

    // Step 7 — the workshop, for every van the board shows or offers.
    const shownIds = [...boardVans.map((v) => v.vehicleId), ...free.map((car) => car.vehicleId)];
    const inWorkshop =
      shownIds.length === 0 ? new Set<string>() : await vansInWorkshop(shownIds, day);
    const freeVans: AtmCrewFreeVanDto[] = free.map((car) => ({
      vehicleId: car.vehicleId,
      vehicleCode: car.code,
      uncoded: uncodedOf(vanName(car), typeNames),
      inWorkshop: inWorkshop.has(car.vehicleId),
    }));

    // Step 8 — the people: the branch's ATM crew, and everybody the rows seat (DA-14), each with
    // the day's availability (DA-17).
    const seated = [...new Set(rows.flatMap(seatsOf))];
    const { people, source } = await atmCrewPeople(branch.branchId, seated, branch.links);
    const away = await atmCrewAvailabilityOn(
      people.map((person) => person.employeeId),
      day,
    );

    return {
      date,
      today: ymdToUtcDate(today).toISOString(),
      past,
      branch: { id: branch.branchId, name: branch.name },
      // Step 9 (DA-23) — the rule the save applies, so the screen never offers a plan it refuses.
      canPlan: !past && atmCrewPlans(ctx, branch.branchId),
      version,
      filedAs,
      vans: boardVans,
      vehiclelessRows: rows.filter((row) => row.vehicleId == null).map(toAtmCrewRowDto),
      freeVans,
      workshopVehicleIds: shownIds.filter((id) => inWorkshop.has(id)),
      unidentifiedVehicles: unidentified.length,
      people: people.map((person) => ({
        ...person,
        availability: away.get(person.employeeId) ?? null,
      })),
      peopleSource: source,
      sectors,
      directions,
      shiftTypes,
    };
  }

  /**
   * `POST /atm/crew-board` (§8.7) — the whole day of one branch. Every refusal writes nothing. The
   * facts Fleet and HR own are read before the transaction: hints for the refusal's wording.
   */
  async plan(
    input: SaveAtmCrewPlan,
    ctx: AuthContext,
    now: Date = new Date(),
  ): Promise<AtmCrewPlanResultDto> {
    // Step 1 — the write rule (400 / 403), then the board's `filedAs` as the board answered it.
    const branch = await requireAtmCrewPlannable(ctx, input.branchId);
    const filedAs = branchesFiledAs(branch.links, branch.branchId);
    const filed = new Set(filedAs);
    const sent = new Set(input.filedAs.map((id) => id.toLowerCase()));
    if (sent.size !== filed.size || [...sent].some((id) => !filed.has(id))) throw stale();

    // Step 2 — a past day is its record.
    const today = cairoYmd(now);
    if (input.date < today) {
      throw new AppError(
        ErrorCodes.ATM_CREW_DAY_IN_PAST,
        422,
        `the day ${input.date} is before today (${today}) — a past day's crew board is its record, view only`,
        { details: [{ field: 'body.date', code: 'MIN_DATE', message: today }] },
      );
    }
    const date = input.date;
    const day = ymdToUtcDate(date);
    const rows = input.rows.map(normalized);

    // Step 3 — every id names a live row of the board.
    const savedDocs = await atmCrewAssignmentRepository.liveForBranchDay(filedAs, date);
    const savedById = new Map(savedDocs.map((doc) => [String(doc._id), doc]));
    const saved = new Map(savedDocs.map((doc) => [String(doc._id), toSavedRow(doc)]));
    const unknown = unknownRowDetails(rows, saved);
    if (unknown.length > 0) throw new ValidationError(unknown);

    // Step 4 — the vans newly placed.
    const placedVans = newlyPlacedVans(rows, saved);
    if (placedVans.length > 0) {
      const ids = [...new Set(placedVans.map((van) => van.vehicleId))];
      const [facts, operations, duty] = await Promise.all([
        vanFacts(ids),
        atmOperationIds(),
        dutyRowsOn(day),
      ]);
      const onRoster = new Set(duty.map((row) => row.vehicleId));
      const offRoster = ids.filter((id) => !onRoster.has(id));
      const details = vanRefusalDetails(placedVans, {
        vans: new Map(
          [...facts.values()].map((car) => [
            car.vehicleId,
            {
              code: car.code,
              active: car.active,
              operationId: car.operationId,
              branchId: car.branchId,
            },
          ]),
        ),
        atmOperationIds: new Set(operations),
        filedAs: filed,
        onRoster,
        inWorkshop: offRoster.length === 0 ? new Set() : await vansInWorkshop(offRoster, day),
      });
      if (details.length > 0) {
        throw new AppError(
          ErrorCodes.ATM_CREW_VEHICLE_REFUSED,
          422,
          'a van newly placed is not an active ATM van of this branch free that day',
          { details },
        );
      }
    }

    // Step 5 — the people newly placed.
    const placedPeople = newlyPlacedPeople(rows, saved);
    if (placedPeople.length > 0) {
      const ids = [...new Set(placedPeople.map((person) => person.employeeId))];
      const [{ people }, away] = await Promise.all([
        atmCrewPeople(branch.branchId, ids, branch.links),
        atmCrewAvailabilityOn(ids, day),
      ]);
      const details = personRefusalDetails(
        placedPeople,
        new Map(people.map((person) => [person.employeeId, person])),
        away,
      );
      if (details.length > 0) {
        throw new AppError(
          ErrorCodes.ATM_CREW_PERSON_REFUSED,
          422,
          'a person newly placed may not take that slot on this board that day',
          { details },
        );
      }
    }

    // Step 6 — a sector or type newly chosen must be live and active; a kept archived one stays.
    const chosenSectors = newlyChosen(rows, saved, 'sectorId');
    if (chosenSectors.length > 0) {
      const live = await sectorsByIds([...new Set(chosenSectors.map((c) => c.id))]);
      const details = catalogRefusalDetails(
        chosenSectors,
        new Map(live.map((sector) => [sector.id, sector.isActive])),
        'sectorId',
      );
      if (details.length > 0) {
        throw new AppError(
          ErrorCodes.ATM_CREW_UNKNOWN_SECTOR,
          422,
          'a sector newly chosen is not an active sector of the list',
          { details },
        );
      }
    }
    const chosenTypes = newlyChosen(rows, saved, 'shiftTypeId');
    if (chosenTypes.length > 0) {
      const live = await shiftTypesByIds([...new Set(chosenTypes.map((c) => c.id))]);
      const details = catalogRefusalDetails(
        chosenTypes,
        new Map(live.map((type) => [type.id, type.isActive])),
        'shiftTypeId',
      );
      if (details.length > 0) {
        throw new AppError(
          ErrorCodes.ATM_CREW_UNKNOWN_SHIFT_TYPE,
          422,
          'a type newly chosen is not an active type of the list',
          { details },
        );
      }
    }

    // Step 7 — «الاتجاه» by the CIT rule, the saved row's text kept as written.
    const directionOf = directionResolver();
    const next: AtmCrewRowFacts[] = [];
    for (const [index, row] of rows.entries()) {
      const before = row.id === undefined ? undefined : savedById.get(row.id);
      next.push({
        vehicleId: row.vehicleId,
        shift: row.shift,
        sectorId: row.sectorId,
        direction: await directionOf(row.direction, [before?.direction], index),
        plannedTime: row.plannedTime,
        shiftTypeId: row.shiftTypeId,
        rowColour: row.rowColour,
        leaderEmployeeId: row.leaderEmployeeId,
        specialist1EmployeeId: row.specialist1EmployeeId,
        specialist2EmployeeId: row.specialist2EmployeeId,
        // Rev 5: a row with a van has no pair token — its van ties its rows. Absent (a tab from
        // before rev 5) → the saved row keeps its own, but only while its shift is unchanged: a pair
        // is a «صباحي» row and a «مسائي» row, and the pair check runs on the body only, so a kept
        // token on a row that tab switched could store two rows of one token that clash.
        pairToken:
          row.vehicleId !== null
            ? null
            : row.pairToken !== undefined
              ? row.pairToken
              : before !== undefined && before.shift === row.shift
                ? (before.pairToken ?? null)
                : null,
      });
    }
    const named = new Set(rows.flatMap((row) => (row.id === undefined ? [] : [row.id])));
    const removed = savedDocs.filter((doc) => !named.has(String(doc._id)));

    const by = ctx.userId;
    const vanTaken = (index: number, vehicleCode: string): AppError =>
      new AppError(
        ErrorCodes.ATM_CREW_VEHICLE_TAKEN,
        409,
        'another branch’s row holds this van in that shift',
        {
          details: [{ field: `body.rows.${index}.vehicleId`, code: 'TAKEN', message: vehicleCode }],
        },
      );
    const codesOf = async (ids: string[]): Promise<Map<string, string>> =>
      new Map([...(await vanFacts(ids)).values()].map((car) => [car.vehicleId, car.code]));

    // Steps 8–10 — one transaction.
    const audits = await unitOfWork(async (session) => {
      // Step 8 — the compare-and-set on the board branch's day head.
      const head = await atmCrewAssignmentRepository.moveDayHead(
        branch.branchId,
        date,
        input.version,
        by,
        session,
      );
      if (head === null) throw stale();

      // Step 9 — another branch's live rows of the date: the van in that slot, the person in that
      // shift (DA-18; the person half best-effort, G-20).
      const others = (await atmCrewAssignmentRepository.liveForDate(date, session))
        .filter((doc) => !filed.has(String(doc.branchId)))
        .map(toSavedRow);
      if (others.length > 0) {
        const taken = takenElsewhereDetails(rows, others, (id) => id);
        if (taken.vans.length > 0) {
          const codes = await codesOf(taken.vans.map((detail) => detail.message));
          throw new AppError(
            ErrorCodes.ATM_CREW_VEHICLE_TAKEN,
            409,
            'another branch’s row holds a van of this plan in that shift',
            {
              details: taken.vans.map((detail) => ({
                ...detail,
                message: codes.get(detail.message) ?? detail.message,
              })),
            },
          );
        }
        if (taken.people.length > 0) {
          throw new AppError(
            ErrorCodes.ATM_CREW_PERSON_TAKEN,
            409,
            'another branch’s row seats a person of this plan in that shift',
            { details: taken.people },
          );
        }
      }

      // Step 10 — deletes first, then updates, then creates: a van moving from a removed row to
      // another row of this board never meets its old row in `ux_date_vehicle_slot`. An E11000
      // left after that is a concurrent save of another branch.
      const pending: PendingAudit[] = [];
      for (const doc of removed) {
        await atmCrewAssignmentRepository.softDeleteRow(doc._id, by, session);
        pending.push({
          entityId: String(doc._id),
          action: 'delete',
          changes: diffChanges(atmCrewSnapshot(doc), {}),
        });
      }
      const writeOrRefuse = async <T>(index: number, write: () => Promise<T>): Promise<T> => {
        try {
          return await write();
        } catch (error) {
          if (!isDuplicateKeyError(error)) throw error;
          const vehicleId = next[index]?.vehicleId ?? null;
          const code =
            vehicleId === null ? '' : ((await codesOf([vehicleId])).get(vehicleId) ?? vehicleId);
          throw vanTaken(index, code);
        }
      };
      for (const [index, row] of rows.entries()) {
        const facts = next[index];
        if (row.id === undefined || facts === undefined) continue;
        const before = savedById.get(row.id);
        if (before === undefined) continue;
        if (JSON.stringify(atmCrewRowFacts(before)) === JSON.stringify(facts)) continue;
        // A kept row keeps its `branchId` (re-run Z2): an update never writes it.
        const after = await writeOrRefuse(index, () =>
          atmCrewAssignmentRepository.writeRow(before._id, toStored(facts), by, session),
        );
        pending.push({
          entityId: String(after._id),
          action: 'update',
          changes: diffChanges(atmCrewSnapshot(before), atmCrewSnapshot(after)),
        });
      }
      for (const [index, row] of rows.entries()) {
        const facts = next[index];
        if (row.id !== undefined || facts === undefined || isNothing(facts)) continue;
        // A new row is filed under the board's branch.
        const created = await writeOrRefuse(index, () =>
          atmCrewAssignmentRepository.insertRow(
            { branchId: new Types.ObjectId(branch.branchId), date, ...toStored(facts) },
            by,
            session,
          ),
        );
        pending.push({
          entityId: String(created._id),
          action: 'create',
          changes: diffChanges({}, atmCrewSnapshot(created)),
        });
      }
      return pending;
    });

    // After the commit: one audit row per created, updated or deleted crew row, then the branch's
    // signal (§11.3).
    if (audits.length > 0) {
      await auditService.recordMany(
        audits.map((audit) => ({
          entityRef: entityRef(audit.entityId),
          action: audit.action,
          changes: audit.changes,
        })),
      );
    }
    await signalCrewBoard(branch.branchId, date);
    return { ...(await this.read(branch, date, ctx, now)), changedCount: audits.length };
  }
}

export const atmCrewService = new AtmCrewService();
