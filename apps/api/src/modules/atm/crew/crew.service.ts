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
//   · A1 «القطاع», «الاتجاه» — a line of it — and «النوع» from ATM's own lists (crew-lists/,
//     atm-crew-lists.md); A2 — no notes.
//
// «لا تعتمد على إدخال branchId من الـfrontend كحقيقة أمنية»: every branch a request names is checked
// against the caller's grants first (crew-branch.ts). A board is one branch's, whatever ATM's branch
// links say (atm-crew-lists.md CL-1). One person per shift and one van per slot hold company-wide for
// the date (DA-18): the van half by `ux_date_vehicle_slot`, the person half by a best-effort read
// inside the save's transaction (G-20).
//
// §22 (ST-alone «يظهر لوحده زي الحركة»): on a day the board never saved, the read
// answers the standing crew «الطاقم الثابت» projected onto that day (`projection`, §22.6) — computed
// on each read by the save's own checks (standing-crew/standing-projection.ts), never written. A
// saved day speaks as stored, even emptied. The day's save never reads the standing crew (SC-9).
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
  type AtmCrewProjectionDto,
  type AtmCrewStandingDto,
  type AtmCrewStandingQuery,
  type AtmCrewVanDto,
  type OperationsCrewAvailability,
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
import { activeAreaNames, directionResolver } from '../operations-boundary';
import { judgeDirection } from '../crew-lists/crew-line';
import {
  activeTypes,
  boardSectors,
  boardTypes,
  offeredSectors,
  readAtmCrewLists,
  type AtmCrewLists,
} from '../crew-lists/crew-lists.reads';
import { directionsToStore } from '../crew-lists/directions-to-store';
import { type AtmStandingCrewDoc } from '../standing-crew/standing-crew.model';
import { atmStandingCrewRepository } from '../standing-crew/standing-crew.repository';
import { atmStandingRowFacts } from '../standing-crew/standing-crew-snapshot';
import {
  projectStandingCrew,
  type StandingProjectionRow,
} from '../standing-crew/standing-projection';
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
import { atmCrewPeople, type AtmCrewPersonFacts } from './crew-people';
import {
  AtmVanSlots,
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
import { atmCrewDayRelease, atmCrewReleaseService } from './crew-release.service';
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

/** 409 — another desk saved this board since the draft was read (§8.7). */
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

/** Everybody a saved row — a day's, or a standing one — seats, in slot order. */
const seatsOf = (
  doc: Pick<
    AtmCrewAssignmentDoc,
    'leaderEmployeeId' | 'specialist1EmployeeId' | 'specialist2EmployeeId'
  >,
): string[] =>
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

/** The code of a direction the store rule refuses, else null (the error is not that refusal). */
const directionRefusal = (error: unknown): 'TOO_SMALL' | 'TOO_BIG' | null => {
  if (!(error instanceof AppError) || error.code !== ErrorCodes.VALIDATION_FAILED) return null;
  const code = error.details?.[0]?.code;
  return code === 'TOO_SMALL' || code === 'TOO_BIG' ? code : null;
};

/**
 * §22.6.1 — a standing direction as the day's save would take it on a NEW row: the save's own
 * resolver (no kept text) respells it; the save judges the text it is SENT — the respelling, not the
 * standing text (Round 28b, operations/lib/standing-load.ts) — so the first of (the respelling, the
 * stored text) the resolver takes is projected, and a `TOO_SMALL` / `TOO_BIG` is left off.
 */
const judgeFreeDirection = async (
  resolve: ReturnType<typeof directionResolver>,
  stored: string | null,
  index: number,
): Promise<Pick<StandingProjectionRow, 'direction' | 'directionRefused'>> => {
  if (stored === null) return { direction: null, directionRefused: null };
  let refused: 'TOO_SMALL' | 'TOO_BIG' | null = null;
  let respelt: string | null = null;
  try {
    respelt = await resolve(stored, [], index);
  } catch (error) {
    refused = directionRefusal(error);
    if (refused === null) throw error;
    return { direction: null, directionRefused: refused };
  }
  for (const sent of respelt === null ? [stored] : [respelt, stored]) {
    try {
      await resolve(sent, [], index);
      return { direction: sent, directionRefused: null };
    } catch (error) {
      refused = directionRefusal(error);
      if (refused === null) throw error;
    }
  }
  return { direction: null, directionRefused: refused };
};

/** What the board's read already holds that the projection asks. */
interface ProjectionFacts {
  date: string;
  day: Date;
  branchId: string;
  operationIds: readonly string[];
  vans: readonly FleetKindVehicle[];
  onRoster: ReadonlySet<string>;
  people: readonly AtmCrewPersonFacts[];
  away: ReadonlyMap<string, OperationsCrewAvailability>;
  lists: AtmCrewLists;
}

/**
 * §22.6 — the standing rows of the board's vans projected onto the day: in Fleet's vehicle-code
 * order (`atmVans`' order), main before evening; the projection's own facts read here once (the
 * other branches' rows of the date, the standing vans' workshop, the directions — K-13).
 */
const projectionOf = async (
  standing: readonly AtmStandingCrewDoc[],
  facts: ProjectionFacts,
): Promise<AtmCrewProjectionDto> => {
  const order = new Map(facts.vans.map((car, i) => [car.vehicleId, i]));
  const slotOrder = { main: 0, evening: 1 } as const;
  const ordered = [...standing].sort(
    (a, b) =>
      (order.get(String(a.vehicleId)) ?? Number.MAX_SAFE_INTEGER) -
        (order.get(String(b.vehicleId)) ?? Number.MAX_SAFE_INTEGER) ||
      slotOrder[atmVanSlotOf(a.shift)] - slotOrder[atmVanSlotOf(b.shift)],
  );
  const vanIds = [...new Set(ordered.map((doc) => String(doc.vehicleId)))];
  const [dayRows, inWorkshop] = await Promise.all([
    atmCrewAssignmentRepository.liveForDate(facts.date),
    vansInWorkshop(vanIds, facts.day),
  ]);
  const resolve = directionResolver();
  const offered = offeredSectors(facts.lists, facts.branchId);
  const { linesOf } = facts.lists;
  /** The direction the day may show, by the sector it keeps (atm-crew-lists.md §5.5). */
  const directionOf = async (
    { sectorId, direction }: { sectorId: string | null; direction: string | null },
    index: number,
  ): Promise<Pick<StandingProjectionRow, 'direction' | 'directionRefused'>> => {
    const kept = sectorId !== null && offered.get(sectorId) === true ? sectorId : null;
    if (direction !== null && kept !== sectorId && linesOf.has(sectorId ?? '')) {
      return { direction: null, directionRefused: 'NOT_ACTIVE' };
    }
    const verdict = judgeDirection({ sectorId: kept, direction }, null, linesOf);
    if (verdict.kind === 'store') return { direction: verdict.direction, directionRefused: null };
    if (verdict.kind === 'refuse') return { direction: null, directionRefused: verdict.code };
    return judgeFreeDirection(resolve, direction, index);
  };
  const rows: StandingProjectionRow[] = [];
  for (const [index, doc] of ordered.entries()) {
    const row = atmStandingRowFacts(doc);
    rows.push({ ...row, ...(await directionOf(row, index)) });
  }
  const codes = new Map(facts.vans.map((car) => [car.vehicleId, car.code]));
  return projectStandingCrew({
    rows,
    vans: new Map(
      facts.vans.map((car) => [
        car.vehicleId,
        {
          code: car.code,
          active: car.active,
          operationId: car.operationId,
          branchId: car.branchId,
        },
      ]),
    ),
    atmOperationIds: new Set(facts.operationIds),
    branchId: facts.branchId,
    onRoster: facts.onRoster,
    inWorkshop,
    people: new Map(facts.people.map((person) => [person.employeeId, person])),
    away: facts.away,
    activeSectors: offered,
    activeTypes: activeTypes(facts.lists),
    others: dayRows.filter((doc) => String(doc.branchId) !== facts.branchId).map(toSavedRow),
    vanCode: (vehicleId) => codes.get(vehicleId) ?? vehicleId,
  });
};

/** Fleet's drivers on each van that day, by NAME only (as on the CIT board). */
const driversOn = async (
  duty: Awaited<ReturnType<typeof dutyRowsOn>>,
): Promise<(vehicleId: string) => AtmCrewVanDto['drivers']> => {
  const onVan = new Map(duty.map((row) => [row.vehicleId, row.driverEmployeeIds]));
  const ids = [...new Set(duty.flatMap((row) => row.driverEmployeeIds))];
  const names =
    ids.length === 0 ? new Map<string, DirectoryEmployee>() : await getDirectoryEmployees(ids);
  return (vehicleId) =>
    (onVan.get(vehicleId) ?? []).map((employeeId) => ({
      employeeId,
      fullNameAr: names.get(employeeId)?.fullNameAr ?? null,
    }));
};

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

  /**
   * `GET /atm/crew-board/standing?date=&branchId=&ordinal=` (§24.2) — «عاوز زرار ادوس عليه يحمل الطاقم
   * الثابت تلققائى فى اليومى», and since §26 «تحميل طقم ثابت واحد او اتنين»: the standing crew asked for,
   * projected onto the day whether or not it was saved. The board itself shows the first by itself on
   * an unsaved day only (SC-8); this is asked by the press of the button, and the desk lays it over its
   * draft. The projection asks the day's facts and the OTHER branches' rows; a clash with this board's
   * own rows is the draft's to tell, which alone holds them. The branch's other standing crew comes
   * with it, projected the same way: by it the desk tells a van that crew filled from one a hand did.
   */
  async standing(query: AtmCrewStandingQuery, ctx: AuthContext): Promise<AtmCrewStandingDto> {
    const branch = await requireAtmCrewReadable(ctx, query.branchId, 'query.branchId');
    const { date } = query;
    const day = ymdToUtcDate(date);
    const operationIds = await atmOperationIds();
    const vans = await atmVans([branch.branchId], operationIds);
    const vanIds = vans.map((car) => car.vehicleId);
    const { ordinal } = query;
    const [standing, othersRows] = await Promise.all([
      atmStandingCrewRepository.liveForVehicles(vanIds, ordinal),
      atmStandingCrewRepository.liveForVehicles(vanIds, ordinal === 'first' ? 'second' : 'first'),
    ]);
    // Nothing to load, so no van gives way either: the other crew is not asked.
    if (standing.length === 0) {
      return { date, ordinal, projection: null, other: [], vans: [], people: [] };
    }

    const seated = new Set(standing.flatMap(seatsOf));
    const everyone = [...new Set([...seated, ...othersRows.flatMap(seatsOf)])];
    const [lists, typeNames, duty, crew] = await Promise.all([
      readAtmCrewLists(),
      vehicleTypeNames(),
      dutyRowsOn(day),
      atmCrewPeople(branch.branchId, everyone),
    ]);
    const onRoster = new Set(duty.map((row) => row.vehicleId));
    const [away, driversOf] = await Promise.all([
      atmCrewAvailabilityOn(everyone, day),
      driversOn(duty),
    ]);
    const facts: ProjectionFacts = {
      date,
      day,
      branchId: branch.branchId,
      operationIds,
      vans,
      onRoster,
      people: crew.people,
      away,
      lists,
    };
    const [projection, other] = await Promise.all([
      projectionOf(standing, facts),
      othersRows.length === 0
        ? []
        : projectionOf(othersRows, facts).then((projected) => projected.rows),
    ]);
    const people = crew.people.filter((person) => seated.has(person.employeeId));
    const held = new Set([...projection.rows, ...other].map((row) => row.vehicleId));
    return {
      date,
      ordinal,
      projection,
      other,
      vans: vans
        .filter((car) => held.has(car.vehicleId))
        .map((car) => ({
          vehicleId: car.vehicleId,
          vehicleCode: car.code,
          uncoded: uncodedOf(vanName(car), typeNames),
          onRoster: onRoster.has(car.vehicleId),
          drivers: driversOf(car.vehicleId),
          isAtmVan: true,
          main: null,
          evening: null,
        })),
      people: people.map((person) => ({
        ...person,
        availability: away.get(person.employeeId) ?? null,
      })),
    };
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

    // Step 2 — the board's head FIRST, then its rows and the catalogs. The head before the rows, as the zone set's read (map.service.ts `zones()`) and the CIT board read them: a save
    // committing between the two gives newer rows under the older version, so the next save is a
    // 409; the other order would label old rows with the new version and let that save overwrite
    // the other desk's work (§8.6 step 2). The save's answer is this read too.
    const head = await atmCrewAssignmentRepository.dayHead(branch.branchId, date);
    const version = head?.version ?? 0;
    const [rows, operationIds, lists, directions, typeNames, duty, sendTime] = await Promise.all([
      atmCrewAssignmentRepository.liveForBranchDay(branch.branchId, date),
      atmOperationIds(),
      readAtmCrewLists(),
      activeAreaNames(),
      vehicleTypeNames(),
      dutyRowsOn(day),
      atmCrewReleaseService.settingOf(branch.branchId),
    ]);

    // Step 3 — the branch's active ATM vans (D8); the roster vans are those Fleet rosters that day.
    const vans = await atmVans([branch.branchId], operationIds);
    const vanById = new Map(vans.map((car) => [car.vehicleId, car]));
    const dutyById = new Map(duty.map((row) => [row.vehicleId, row]));
    const rosterVans = vans.filter((car) => dutyById.has(car.vehicleId));

    // §22.6.3 — a day the board never saved shows the FIRST standing crew (SC-8, §26): its rows on the
    // branch's vans, read only then. The second is loaded by hand (`standing`).
    const standing =
      version === 0 && rows.length === 0
        ? await atmStandingCrewRepository.liveForVehicles(
            vans.map((car) => car.vehicleId),
            'first',
          )
        : [];

    // Step 8, read here because the projection asks it — the people: the branch's ATM crew, and
    // everybody the rows seat (DA-14) or, on an unsaved day, the standing rows seat, so one left off
    // as `NOT_CREW` is named (§22.6.3); each with the day's availability (DA-17).
    const seated = [...new Set([...rows.flatMap(seatsOf), ...standing.flatMap(seatsOf)])];
    const { people, source, notInCrew } = await atmCrewPeople(branch.branchId, seated);
    const away = await atmCrewAvailabilityOn(
      people.map((person) => person.employeeId),
      day,
    );

    const projection =
      standing.length === 0
        ? null
        : await projectionOf(standing, {
            date,
            day,
            branchId: branch.branchId,
            operationIds,
            vans,
            onRoster: new Set(dutyById.keys()),
            people,
            away,
            lists,
          });
    // SC-11 (ST-off «تظهر بطاقمها») — a van a projected row holds that Fleet did not roster is
    // brought onto the day as an off-roster van, in Fleet's vehicle-code order.
    const projectedIds = new Set(projection?.rows.map((row) => row.vehicleId) ?? []);
    const projectedOffRoster = vans.filter(
      (car) => projectedIds.has(car.vehicleId) && !dutyById.has(car.vehicleId),
    );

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

    const driversOf = await driversOn(duty);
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
      ...projectedOffRoster.map((car) => toVan(car.vehicleId, car)),
    ];

    // Step 6 — the branch's ATM vans neither on the roster nor held (by a saved row or a projected
    // one); one whose code and plate both name nothing cannot be told from the next: left out, and
    // counted (Round 32's rule).
    const held = new Set([...heldIds, ...projectedIds]);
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

    return {
      date,
      today: ymdToUtcDate(today).toISOString(),
      past,
      branch: { id: branch.branchId, name: branch.name },
      // Step 9 (DA-23) — the rule the save applies, so the screen never offers a plan it refuses.
      canPlan: !past && atmCrewPlans(ctx, branch.branchId),
      version,
      filedAs: [branch.branchId],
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
      notInCrew,
      sectors: boardSectors(
        lists,
        branch.branchId,
        new Set(rows.flatMap((row) => (row.sectorId == null ? [] : [String(row.sectorId)]))),
      ),
      directions,
      shiftTypes: boardTypes(lists),
      projection,
      release: atmCrewDayRelease(sendTime, date, head),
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
    // Step 1 — the write rule (400 / 403), then the `filedAs` the board answered: its own branch.
    const branch = await requireAtmCrewPlannable(ctx, input.branchId);
    if (input.filedAs.some((id) => id.toLowerCase() !== branch.branchId)) throw stale();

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
    const savedDocs = await atmCrewAssignmentRepository.liveForBranchDay(branch.branchId, date);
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
        branchId: branch.branchId,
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
        atmCrewPeople(branch.branchId, ids),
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

    // Step 6 — a sector newly chosen must be offered on this board, a type active; a kept one stays.
    const lists = await readAtmCrewLists();
    const chosenSectors = newlyChosen(rows, saved, 'sectorId');
    if (chosenSectors.length > 0) {
      const details = catalogRefusalDetails(
        chosenSectors,
        offeredSectors(lists, branch.branchId),
        'sectorId',
      );
      if (details.length > 0) {
        throw new AppError(
          ErrorCodes.ATM_CREW_UNKNOWN_SECTOR,
          422,
          'a sector newly chosen is not an active sector of this branch',
          { details },
        );
      }
    }
    const chosenTypes = newlyChosen(rows, saved, 'shiftTypeId');
    if (chosenTypes.length > 0) {
      const details = catalogRefusalDetails(chosenTypes, activeTypes(lists), 'shiftTypeId');
      if (details.length > 0) {
        throw new AppError(
          ErrorCodes.ATM_CREW_UNKNOWN_SHIFT_TYPE,
          422,
          'a type newly chosen is not an active type of the list',
          { details },
        );
      }
    }

    // Step 7 — «الاتجاه»: a line of the row's sector, or where it has none, the CIT rule; the saved
    // row's text kept as written.
    const directions = await directionsToStore(
      rows,
      (row) => {
        const before = row.id === undefined ? undefined : savedById.get(row.id);
        return before === undefined ? null : atmCrewRowFacts(before);
      },
      lists.linesOf,
    );
    const next: AtmCrewRowFacts[] = [];
    for (const [index, row] of rows.entries()) {
      const before = row.id === undefined ? undefined : savedById.get(row.id);
      next.push({
        vehicleId: row.vehicleId,
        shift: row.shift,
        sectorId: row.sectorId,
        direction: directions[index] ?? null,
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
    const { audits, after, dayHead } = await unitOfWork(async (session) => {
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
        .filter((doc) => String(doc.branchId) !== branch.branchId)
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
      // another row of this board never meets its old row in `ux_date_vehicle_slot`, and a kept row
      // still in a slot another one takes is moved aside first (`AtmVanSlots`). An E11000 left after
      // that is a concurrent save of another branch.
      const pending: PendingAudit[] = [];
      /** The day as this save leaves it, for whoever its going out concerns (§25). */
      const left = new Map(savedDocs.map((doc) => [String(doc._id), doc]));
      for (const doc of removed) {
        await atmCrewAssignmentRepository.softDeleteRow(doc._id, by, session);
        left.delete(String(doc._id));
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
      const slots = new AtmVanSlots([...saved.values()].filter((one) => named.has(one.id)));
      for (const [index, row] of rows.entries()) {
        const facts = next[index];
        if (row.id === undefined || facts === undefined) continue;
        const before = savedById.get(row.id);
        if (before === undefined) continue;
        if (JSON.stringify(atmCrewRowFacts(before)) === JSON.stringify(facts)) continue;
        const inTheWay = slots.take(row.id, facts);
        if (inTheWay !== null) await atmCrewAssignmentRepository.leaveVanSlot(inTheWay, session);
        const after = await writeOrRefuse(index, () =>
          atmCrewAssignmentRepository.writeRow(before._id, toStored(facts), by, session),
        );
        left.set(String(after._id), after);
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
        left.set(String(created._id), created);
        pending.push({
          entityId: String(created._id),
          action: 'create',
          changes: diffChanges({}, atmCrewSnapshot(created)),
        });
      }
      return { audits: pending, after: [...left.values()], dayHead: head };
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
    // §25 — a day whose time has come goes out with its save, and one already out tells whoever's row
    // this save changed.
    await atmCrewReleaseService.afterSave(
      { branchId: branch.branchId, date, before: savedDocs, after, head: dayHead },
      now,
    );
    await signalCrewBoard(branch.branchId, date);
    return { ...(await this.read(branch, date, ctx, now)), changedCount: audits.length };
  }
}

export const atmCrewService = new AtmCrewService();
