// «الطاقم الثابت» projected onto a day nobody saved (docs/12-planning/atm-crew-board.md §22.6, SC-9,
// SC-11, SC-12) — PURE: no read, no write. The board's read (crew/crew.service.ts) reads every fact
// once and passes it in; this answers what the day shows.
//
//   · ST-alone «يظهر لوحده زي الحركة» — on a day the board never saved, the board opens with the
//     standing crew by itself, computed on each read and never written (Fleet's overlay,
//     fleet/roster/roster.service.ts);
//   · ST-off «تظهر بطاقمها» — a van with a standing crew that Fleet did not roster that day is brought
//     onto the day with its crew, unless the workshop holds it (save step 4's own rule);
//   · question 20's default — a roster van in the workshop keeps its row and loses its crew that day
//     (Fleet's rule: the workshop withdraws the crew and keeps the mission);
//   · ST-colour «يحفظ اللون كمان» — the row's colour comes with it, as stored (SC-3); no projected row
//     carries an id or a pair token (SC-2).
//
// Each standing row is asked the save's own checks AS A NEW ROW (crew/crew-plan-checks.ts, an empty
// `saved` map), in §22.6.2's order; what they would refuse is left off — the row, a seat or a field
// — and counted with its code, so «حفظ» of what is shown goes through as of the read (SC-12, SC-14).
// The plan schema's rule (`atmCrewPlanIssues`) runs last, again until it finds nothing.
import {
  ATM_STANDING_LEFT_OFF_WHAT,
  ATM_CREW_SLOT_FIELDS,
  atmCrewPlanIssues,
  atmVanSlotOf,
  type AtmCrewLeftOffDto,
  type AtmCrewProjectedRowDto,
  type AtmCrewShift,
  type AtmCrewSlotField,
  type AtmStandingLeftOffCode,
  type AtmStandingLeftOffWhat,
  type OperationsCrewAvailability,
  type OperationsCrewRowColourSetting,
  type SaveAtmCrewRow,
} from '@ecms/contracts';
import {
  catalogRefusals,
  newlyChosen,
  newlyPlacedPeople,
  newlyPlacedVans,
  personRefusals,
  takenElsewhere,
  vanRefusals,
  type AtmPersonCheckFacts,
  type AtmSavedRow,
  type AtmVanCheckFacts,
} from '../crew/crew-plan-checks';

/** A standing row, its direction already judged by the save's own resolver (§22.6.1). */
export interface StandingProjectionRow {
  vehicleId: string;
  shift: AtmCrewShift;
  sectorId: string | null;
  plannedTime: string | null;
  shiftTypeId: string | null;
  /** As read, through `canonicalCrewRowColour` (SC-3). */
  rowColour: OperationsCrewRowColourSetting | null;
  leaderEmployeeId: string | null;
  specialist1EmployeeId: string | null;
  specialist2EmployeeId: string | null;
  /** The text the save will take. */
  direction: string | null;
  /** Set → `direction` is null, and it is left off with this code. */
  directionRefused: 'TOO_SMALL' | 'TOO_BIG' | 'NOT_A_LINE' | 'NOT_ACTIVE' | null;
}

/** Every fact the projection asks, read once per request by the board's read. */
export interface StandingProjectionInput {
  /** The board's vans' standing rows: Fleet's code order, main before evening. */
  rows: readonly StandingProjectionRow[];
  /** `vanFacts` of those vans. */
  vans: ReadonlyMap<string, AtmVanCheckFacts>;
  atmOperationIds: ReadonlySet<string>;
  /** The board's branch. */
  branchId: string;
  /** The day's Fleet roster (`dutyRowsOn`). */
  onRoster: ReadonlySet<string>;
  /** That day (`vansInWorkshop`). */
  inWorkshop: ReadonlySet<string>;
  /** `atmCrewPeople` over the standing seats. */
  people: ReadonlyMap<string, AtmPersonCheckFacts>;
  /** That day (`atmCrewAvailabilityOn`). */
  away: ReadonlyMap<string, OperationsCrewAvailability>;
  activeSectors: ReadonlyMap<string, boolean>;
  activeTypes: ReadonlyMap<string, boolean>;
  /** Other branches' live rows of the date (`liveForDate` minus the board's own). */
  others: readonly AtmSavedRow[];
  vanCode: (vehicleId: string) => string;
}

export interface StandingProjection {
  rows: AtmCrewProjectedRowDto[];
  leftOff: AtmCrewLeftOffDto[];
}

/** A row as the board's save receives it from the web: a new row — no id, no pair token. */
const asNewRow = (row: StandingProjectionRow): SaveAtmCrewRow => ({
  vehicleId: row.vehicleId,
  shift: row.shift,
  sectorId: row.sectorId,
  direction: row.direction,
  plannedTime: row.plannedTime,
  shiftTypeId: row.shiftTypeId,
  rowColour: row.rowColour,
  leaderEmployeeId: row.leaderEmployeeId,
  specialist1EmployeeId: row.specialist1EmployeeId,
  specialist2EmployeeId: row.specialist2EmployeeId,
});

const toProjected = (row: SaveAtmCrewRow): AtmCrewProjectedRowDto => ({
  // A projected row always has its van: a standing row has one (SC-2).
  vehicleId: row.vehicleId ?? '',
  shift: row.shift,
  sectorId: row.sectorId,
  direction: row.direction,
  plannedTime: row.plannedTime,
  shiftTypeId: row.shiftTypeId,
  rowColour: row.rowColour,
  leaderEmployeeId: row.leaderEmployeeId,
  specialist1EmployeeId: row.specialist1EmployeeId,
  specialist2EmployeeId: row.specialist2EmployeeId,
});

/** The codes a left-off entry may carry, as the wire names them. */
const LEFT_OFF_CODES: ReadonlySet<string> = new Set<AtmStandingLeftOffCode>([
  'IN_WORKSHOP',
  'TAKEN',
  'NOT_ACTIVE',
  'NOT_CREW',
  'EXITED',
  'ABSENT',
  'ON_LEAVE',
  'NO_ROLE',
  'WRONG_SLOT',
  'RESERVE_SLOT',
  'TOO_SMALL',
  'TOO_BIG',
  'NOT_A_LINE',
  'SAME_PERSON_IN_ROW',
  'PERSON_SHIFT_TAKEN',
  'VAN_SHIFT_TAKEN',
]);
const leftOffCode = (code: string): AtmStandingLeftOffCode =>
  // Save step 4's NOT_ATM / OTHER_BRANCH cannot arise: the rows are the board's vans' (§22.6.2).
  // Were one to, the row is still left off — never shown for the save to refuse.
  LEFT_OFF_CODES.has(code) ? (code as AtmStandingLeftOffCode) : 'NOT_ACTIVE';

const isSlotField = (field: string): field is AtmCrewSlotField =>
  (ATM_CREW_SLOT_FIELDS as readonly string[]).includes(field);

/** A plan issue the guard acts on; a projected row has no id and no pair token (the other two). */
const GUARDED: ReadonlySet<string> = new Set([
  'SAME_PERSON_IN_ROW',
  'VAN_SHIFT_TAKEN',
  'PERSON_SHIFT_TAKEN',
]);

interface Working {
  /** The standing row's place in `input.rows` — what the left-off list is ordered by. */
  at: number;
  row: SaveAtmCrewRow;
  /** Left off as a whole (§22.6.2 rows 1, 2 and 8's `VAN_SHIFT_TAKEN`). */
  gone: boolean;
}

interface Entry {
  at: number;
  what: AtmStandingLeftOffWhat;
  code: AtmStandingLeftOffCode;
  employeeId: string | null;
}

const WHAT_ORDER = new Map<string, number>(ATM_STANDING_LEFT_OFF_WHAT.map((what, i) => [what, i]));

/**
 * §22.6.2 — the standing crew as the day allows it: each standing row asked the save's checks as a
 * new row, in order, and what they refuse left off and said.
 */
export const projectStandingCrew = (input: StandingProjectionInput): StandingProjection => {
  const none = new Map<string, AtmSavedRow>();
  const work: Working[] = input.rows.map((source, at) => ({
    at,
    row: asNewRow(source),
    gone: false,
  }));
  const entries: Entry[] = [];
  const all = (): SaveAtmCrewRow[] => work.map((w) => w.row);
  const leaveRow = (w: Working, code: AtmStandingLeftOffCode): void => {
    if (w.gone) return;
    w.gone = true;
    entries.push({ at: w.at, what: 'row', code, employeeId: null });
  };
  const emptySeat = (w: Working, field: AtmCrewSlotField, code: AtmStandingLeftOffCode): void => {
    const employeeId = w.row[field];
    if (w.gone || employeeId === null) return;
    w.row = { ...w.row, [field]: null };
    entries.push({ at: w.at, what: field, code, employeeId });
  };
  const emptyField = (
    w: Working,
    field: 'sectorId' | 'shiftTypeId',
    code: AtmStandingLeftOffCode,
  ): void => {
    if (w.gone || w.row[field] === null) return;
    w.row = { ...w.row, [field]: null };
    entries.push({ at: w.at, what: field, code, employeeId: null });
  };
  const at = (index: number): Working => {
    const found = work[index];
    if (found === undefined) throw new Error(`no standing row at ${index}`);
    return found;
  };

  // Row 1 — save step 4: off the day's roster, the van must not be in the workshop that day.
  for (const refusal of vanRefusals(newlyPlacedVans(all(), none), {
    vans: input.vans,
    atmOperationIds: input.atmOperationIds,
    branchId: input.branchId,
    onRoster: input.onRoster,
    inWorkshop: input.inWorkshop,
  })) {
    leaveRow(at(refusal.index), leftOffCode(refusal.code));
  }

  // Row 2 — save step 9's van half: no other branch's live row of the date holds the van in that
  // van slot (`ux_date_vehicle_slot`).
  for (const refusal of takenElsewhere(all(), input.others, input.vanCode).vans) {
    leaveRow(at(refusal.index), 'TAKEN');
  }

  // Row 3 — a roster van in the workshop keeps its row and fields, and loses its crew that day.
  for (const w of work) {
    const van = w.row.vehicleId;
    if (van === null || !input.onRoster.has(van) || !input.inWorkshop.has(van)) continue;
    for (const field of ATM_CREW_SLOT_FIELDS) emptySeat(w, field, 'IN_WORKSHOP');
  }

  // Row 4 — save step 5: each seat as a person newly placed, no held seat.
  for (const refusal of personRefusals(newlyPlacedPeople(all(), none), input.people, input.away)) {
    if (isSlotField(refusal.field))
      emptySeat(at(refusal.index), refusal.field, leftOffCode(refusal.code));
  }

  // Row 5 — save step 9's person half: no other branch's live row seats him in a clashing shift.
  for (const refusal of takenElsewhere(all(), input.others, input.vanCode).people) {
    if (isSlotField(refusal.field)) emptySeat(at(refusal.index), refusal.field, 'TAKEN');
  }

  // Row 6 — save step 6: the sector and the type, live and active.
  for (const refusal of catalogRefusals(
    newlyChosen(all(), none, 'sectorId'),
    input.activeSectors,
    'sectorId',
  )) {
    emptyField(at(refusal.index), 'sectorId', 'NOT_ACTIVE');
  }
  for (const refusal of catalogRefusals(
    newlyChosen(all(), none, 'shiftTypeId'),
    input.activeTypes,
    'shiftTypeId',
  )) {
    emptyField(at(refusal.index), 'shiftTypeId', 'NOT_ACTIVE');
  }

  // Row 7 — save step 7: a direction the store rule refuses (judged before this call).
  for (const w of work) {
    const refused = input.rows[w.at]?.directionRefused ?? null;
    if (w.gone || refused === null) continue;
    entries.push({ at: w.at, what: 'direction', code: refused, employeeId: null });
  }

  // Row 8 — the plan schema's rule over what is left, again until it finds nothing. A clash names
  // the LATER row or seat, so only the earliest row with an issue is settled each round: whatever it
  // loses can change the issues of the rows after it (a row left off by rows 1–2, a seat emptied by
  // rows 3–5, or by this guard itself).
  for (;;) {
    const live = work.filter((w) => !w.gone);
    const issues = atmCrewPlanIssues(live.map((w) => w.row)).filter((issue) =>
      GUARDED.has(issue.code),
    );
    if (issues.length === 0) break;
    const first = Math.min(...issues.map((issue) => issue.path[1]));
    const target = live[first];
    if (target === undefined) break;
    const here = issues.filter((issue) => issue.path[1] === first);
    const vanTaken = here.find((issue) => issue.code === 'VAN_SHIFT_TAKEN');
    if (vanTaken !== undefined) {
      leaveRow(target, 'VAN_SHIFT_TAKEN');
      continue;
    }
    for (const issue of here) {
      const field = issue.path[2];
      if (isSlotField(field)) emptySeat(target, field, leftOffCode(issue.code));
    }
  }

  return {
    rows: work.filter((w) => !w.gone).map((w) => toProjected(w.row)),
    leftOff: entries
      .sort((a, b) => a.at - b.at || (WHAT_ORDER.get(a.what) ?? 0) - (WHAT_ORDER.get(b.what) ?? 0))
      .map((entry) => {
        const source = input.rows[entry.at];
        const vehicleId = source?.vehicleId ?? '';
        const shift = source?.shift ?? 'morning';
        return {
          vehicleId,
          vehicleCode: input.vanCode(vehicleId),
          vanSlot: atmVanSlotOf(shift),
          shift,
          what: entry.what,
          code: entry.code,
          employeeId: entry.employeeId,
        };
      }),
  };
};
