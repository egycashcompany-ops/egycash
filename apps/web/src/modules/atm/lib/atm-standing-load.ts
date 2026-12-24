// «تحميل الطاقم الثابت» on «لوحة تشغيلة الصراف الآلي» — the standing crew laid over the draft, pure
// (docs/12-planning/atm-crew-board.md §24.2).
//
// THE OWNER, 2026-12-23: «عاوز زرار ادوس عليه يحمل الطاقم الثابت تلققائى فى اليومى». A day never saved
// shows the standing crew by itself (§22, SC-8); a day once saved speaks as saved, and had no way to
// it but by hand. The server answers the standing crew as that day allows it
// (`GET /atm/crew-board/standing`: the day's facts and the other branches' rows asked); what it cannot
// know is this draft, so the draft's own rules are asked here:
//   · a van a hand planned keeps what it holds — a load never writes over it, nor mixes with it;
//   · a van that holds exactly the branch's OTHER standing crew gives way (§26, the owner, 2026-12-24:
//     «تحميل طقم ثابت واحد او اتنين»): nobody's work is on it, and a day never saved shows the first
//     crew on every van, so the second could be laid on none;
//   · a person who already works that shift on another row is left off, and said (D6).
// Nothing is written: it is one operation of the draft, «تراجع» takes it back whole.
import {
  atmShiftsClash,
  type AtmCrewLeftOffDto,
  type AtmCrewProjectedRowDto,
  type AtmCrewShift,
  type AtmCrewStandingDto,
} from '@ecms/contracts';
import { CREW_SLOTS, rowPeople } from '../../operations/lib/crew-plan';
import { atmIsBlank, atmSameRow, emptied, toAtmRows, type AtmPlanRow } from './atm-crew-plan';

/** A person of a van's standing crew whom another row of the draft holds in that shift. */
export interface AtmSeatedElsewhere {
  vehicleId: string;
  shift: AtmCrewShift;
  employeeId: string;
}

/** What a load did to the draft. */
export interface AtmStandingLoad {
  /** The draft with it; the same array when it filled nothing. */
  rows: readonly AtmPlanRow[];
  /** The rows it filled or added, in the drawn order of their vans. */
  keys: readonly string[];
  /** Vans it put their standing crew on. */
  filled: number;
  /** Vans that held the other standing crew, on which this one has nobody: blank now, or off the day. */
  cleared: number;
  /** Vans that held something else: left as they are. */
  kept: number;
  /** Every van left as it is, those of `kept` and of `same`: what was said of one before stands. */
  settled: ReadonlySet<string>;
  /** Vans that already hold exactly their standing crew. */
  same: number;
  /** What the day refused, of the vans not left as they are — said in the mark's own words. */
  leftOff: readonly AtmCrewLeftOffDto[];
  /** People not seated: another row of the draft holds them in that shift. */
  seatedElsewhere: readonly AtmSeatedElsewhere[];
  /** How many `new:<n>` keys it took, from `sequence` + 1. */
  minted: number;
}

/** A row's own content on another row's van, key and saved id. */
const laidOn = (row: AtmPlanRow, content: AtmPlanRow): AtmPlanRow => ({
  ...row,
  slots: content.slots,
  direction: content.direction,
  plannedTime: content.plannedTime,
  shiftTypeId: content.shiftTypeId,
  rowColour: content.rowColour,
  sectorId: content.sectorId,
  shift: content.shift,
});

/** The same crew and fields, whichever rows hold them. */
const sameContent = (a: AtmPlanRow, b: AtmPlanRow): boolean => atmSameRow(laidOn(b, a), b);
/** What a van holds is exactly that crew of it. */
const holds = (held: readonly AtmPlanRow[], crew: readonly AtmPlanRow[]): boolean =>
  held.length === crew.length && crew.every((row) => held.some((other) => sameContent(row, other)));
/** The rows of `rows` that hold something. */
const planned = (rows: readonly AtmPlanRow[], vehicleId: string | null): AtmPlanRow[] =>
  rows.filter((row) => row.vehicleId === vehicleId && !atmIsBlank(row));

/**
 * The standing crew of `answer` over `draft`. First the vans that hold the other standing crew as it is
 * give it up. Then a van with nothing on it — a blank row, or none on the screen — takes its standing row or rows: the first onto the blank row, whose saved id it keeps; a
 * further one under the key and the saved id of the row the server has there (`server`: one this
 * draft took off), else as a row added here (`new:<sequence + 1>` …). A van the draft does not hold
 * joins after the last van, before the rows without one.
 */
export const loadStandingIntoAtm = (
  draft: readonly AtmPlanRow[],
  server: readonly AtmPlanRow[],
  answer: AtmCrewStandingDto,
  sequence: number,
): AtmStandingLoad => {
  const crewOf = (projected: readonly AtmCrewProjectedRowDto[]): AtmPlanRow[] =>
    toAtmRows({
      vans: answer.vans,
      vehiclelessRows: [],
      projection: { rows: [...projected], leftOff: [] },
    }).filter((row) => !atmIsBlank(row));
  const standing = crewOf(answer.projection?.rows ?? []);
  const others = crewOf(answer.other);
  /** The vans of the other crew, as it is: a van both crews man alike stays. */
  const givesWay = new Set(
    others.flatMap(({ vehicleId }) => {
      const held = planned(draft, vehicleId);
      const theirs = planned(others, vehicleId);
      return vehicleId === null || !holds(held, theirs) || holds(held, planned(standing, vehicleId))
        ? []
        : [vehicleId];
    }),
  );
  /** Each keeps its first row, blank, for the crew loaded: its place and its saved id. */
  const firsts = new Set<string>();
  let rows: AtmPlanRow[] = draft.flatMap((row) => {
    if (row.vehicleId === null || !givesWay.has(row.vehicleId)) return [row];
    if (firsts.has(row.vehicleId)) return [];
    firsts.add(row.vehicleId);
    return [emptied(row)];
  });
  const keys: string[] = [];
  const seatedElsewhere: AtmSeatedElsewhere[] = [];
  const settled = new Set<string>();
  let kept = 0;
  let same = 0;
  let filled = 0;
  let minted = 0;

  /** The standing row without whoever another row of the draft holds in a clashing shift. */
  const seatable = (row: AtmPlanRow, vehicleId: string): AtmPlanRow => {
    const taken = new Set(
      rowPeople(row).filter((employeeId) =>
        rows.some(
          (other) =>
            atmShiftsClash(other.shift, row.shift) && rowPeople(other).includes(employeeId),
        ),
      ),
    );
    if (taken.size === 0) return row;
    const slots = { ...row.slots };
    for (const slot of CREW_SLOTS) {
      for (const employeeId of row.slots[slot]) {
        if (taken.has(employeeId))
          seatedElsewhere.push({ vehicleId, shift: row.shift, employeeId });
      }
      slots[slot] = row.slots[slot].filter((employeeId) => !taken.has(employeeId));
    }
    return { ...row, slots };
  };
  /** A row the van did not have on screen: the server's own under that key, or a new one. */
  const added = (row: AtmPlanRow): AtmPlanRow => {
    const was = server.find((other) => other.key === row.key);
    const free =
      was !== undefined &&
      !rows.some(
        (other) => other.key === was.key || (was.crewId !== null && other.crewId === was.crewId),
      );
    if (free) return { ...row, crewId: was.crewId };
    minted += 1;
    return { ...row, key: `new:${sequence + minted}`, crewId: null };
  };

  // The vans the day refused whole, or left with nothing to lay, are asked too: one that holds
  // something is left as it is, and nothing is said of it.
  const refusals = answer.projection?.leftOff ?? [];
  for (const vehicleId of new Set([...standing, ...refusals].map((one) => one.vehicleId))) {
    if (vehicleId === null) continue;
    const theirs = planned(standing, vehicleId);
    const mine = rows.filter((row) => row.vehicleId === vehicleId);
    const held = planned(mine, vehicleId);
    if (held.length > 0) {
      settled.add(vehicleId);
      if (holds(held, theirs)) same += 1;
      else kept += 1;
      continue;
    }
    const [first, ...more] = theirs
      .map((row) => seatable(row, vehicleId))
      .filter((row) => !atmIsBlank(row));
    if (first === undefined) continue;
    filled += 1;
    const blank = mine[0];
    if (blank === undefined) {
      let at = rows.map((row) => row.vehicleId !== null).lastIndexOf(true) + 1;
      for (const row of [first, ...more]) {
        const placed = added(row);
        keys.push(placed.key);
        rows = [...rows.slice(0, at), placed, ...rows.slice(at)];
        at += 1;
      }
      continue;
    }
    keys.push(blank.key);
    rows = rows.map((row) => (row.key === blank.key ? laidOn(row, first) : row));
    for (const row of more) {
      const placed = added({ ...laidOn(blank, row), key: row.key });
      keys.push(placed.key);
      const at = rows.findIndex((other) => other.key === blank.key);
      rows = [...rows.slice(0, at + 1), placed, ...rows.slice(at + 1)];
    }
  }

  // A van the roster does not list was on the day for the other crew alone: with nobody on it now, it
  // leaves. One the roster lists stays, blank.
  const bare = rows.filter(
    (row) => row.vehicleId !== null && givesWay.has(row.vehicleId) && atmIsBlank(row),
  );
  const gone = new Set(bare.filter((row) => !row.onRoster).map((row) => row.key));
  return {
    rows: filled === 0 ? draft : rows.filter((row) => !gone.has(row.key)),
    keys,
    filled,
    cleared: filled === 0 ? 0 : bare.length,
    kept,
    settled,
    same,
    leftOff: refusals.filter((entry) => !settled.has(entry.vehicleId)),
    seatedElsewhere,
    minted,
  };
};
