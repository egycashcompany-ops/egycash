// «تحميل الطاقم الثابت» on «لوحة تشغيلة الصراف الآلي» — the standing crew laid over the draft, pure
// (docs/12-planning/atm-crew-board.md §24.2).
//
// THE OWNER, 2026-12-23: «عاوز زرار ادوس عليه يحمل الطاقم الثابت تلققائى فى اليومى». A day never saved
// shows the standing crew by itself (§22, SC-8); a day once saved speaks as saved, and had no way to
// it but by hand. The server answers the standing crew as that day allows it
// (`GET /atm/crew-board/standing`: the day's facts and the other branches' rows asked); what it cannot
// know is this draft, so the draft's own rules are asked here:
//   · a van a hand planned keeps what it holds — a load never writes over it, nor mixes with it;
//   · a van that holds the branch's OTHER standing crew, as the day or a load put it there, gives way
//     (§26, the owner, 2026-12-24: «تحميل طقم ثابت واحد او اتنين»): nobody's work is on it, and a day
//     never saved shows the first crew on every van, so the second could be laid on none;
//   · a person who already works that shift on another row is left off, and said (D6).
// Nothing is written: it is one operation of the draft, «تراجع» takes it back whole.
import {
  atmShiftsClash,
  type AtmCrewLeftOffDto,
  type AtmCrewProjectedRowDto,
  type AtmCrewShift,
  type AtmCrewStandingDto,
  type AtmStandingOrdinal,
} from '@ecms/contracts';
import { CREW_SLOTS, rowPeople } from '../../operations/lib/crew-plan';
import {
  atmIsBlank,
  atmMainKey,
  atmSameRow,
  emptied,
  toAtmRows,
  type AtmPlanRow,
} from './atm-crew-plan';

/** A person of a van's standing crew whom another row of the draft holds in that shift. */
export interface AtmSeatedElsewhere {
  vehicleId: string;
  shift: AtmCrewShift;
  employeeId: string;
}

/**
 * The rows a standing crew put on a van of the draft: the day by itself (the first, on a day never
 * saved) or a load. While the van holds exactly these, no hand has touched it — short of somebody the
 * load had to leave off, too, which the crew's own rows would not show.
 */
export interface StandingLaid {
  ordinal: AtmStandingOrdinal;
  rows: readonly AtmPlanRow[];
}
export type StandingLaidOn = ReadonlyMap<string, StandingLaid>;

/** What a load did to the draft. */
export interface AtmStandingLoad {
  /** The draft with it; the same array when it changed nothing. */
  rows: readonly AtmPlanRow[];
  /** The rows it filled or added, in the drawn order of their vans. */
  keys: readonly string[];
  /** Vans it put their standing crew on. */
  filled: number;
  /** Vans that held the other standing crew and took nobody of this one: blank now, or off the day. */
  cleared: number;
  /** Vans of either crew that held something else: left as they are. */
  kept: number;
  keptVans: ReadonlySet<string>;
  /** Every van left as it is, those of `kept` and of `same`: what was said of one before stands. */
  settled: ReadonlySet<string>;
  /** Vans that already hold exactly their standing crew. */
  same: number;
  /** What the day refused, of the vans not left as they are — said in the mark's own words. */
  leftOff: readonly AtmCrewLeftOffDto[];
  /** What the day refused of this crew on the vans of `same`: true of them, and no news of this load. */
  leftOffSame: readonly AtmCrewLeftOffDto[];
  /** People not seated: another row of the draft holds them in that shift. */
  seatedElsewhere: readonly AtmSeatedElsewhere[];
  /** How many `new:<n>` keys it took, from `sequence` + 1. */
  minted: number;
  /** Who put what on each van, with what this load put there. */
  laid: StandingLaidOn;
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
/** The rows of `rows` on that van that hold something. */
const planned = (rows: readonly AtmPlanRow[], vehicleId: string | null): AtmPlanRow[] =>
  rows.filter((row) => row.vehicleId === vehicleId && !atmIsBlank(row));
/** The vans of these rows, each once, in their order. */
const vansOf = (rows: readonly { vehicleId: string | null }[]): string[] => [
  ...new Set(rows.flatMap(({ vehicleId }) => (vehicleId === null ? [] : [vehicleId]))),
];

/** What a crew has put on each van of `rows` — the server's own, on a day it shows the first by itself. */
export const laidBy = (ordinal: AtmStandingOrdinal, rows: readonly AtmPlanRow[]): StandingLaidOn =>
  new Map(
    vansOf(rows.filter((row) => !atmIsBlank(row))).map((van) => [
      van,
      { ordinal, rows: planned(rows, van) },
    ]),
  );

/**
 * The server's rows of a day never saved as they would be with nothing standing: the roster's vans,
 * blank. What a draft that holds the SECOND crew is rebased between (§26): the first's rows are the
 * server's there, and one that changed meanwhile is nothing to bring into it.
 */
export const withoutStanding = (rows: readonly AtmPlanRow[]): AtmPlanRow[] => {
  const seen = new Set<string>();
  return rows.flatMap((row) => {
    if (row.vehicleId === null) return [row];
    if (!row.onRoster || seen.has(row.vehicleId)) return [];
    seen.add(row.vehicleId);
    return [{ ...emptied(row), key: atmMainKey(row.vehicleId) }];
  });
};

const NOBODY_LAID: StandingLaidOn = new Map();

/**
 * The standing crew of `answer` over `draft`. First the vans that hold the other standing crew, as
 * `laid` says it was put there or as the day allows it now, give it up. Then a van with nothing on it —
 * a blank row, or none on the screen — takes its standing row or rows: the first onto the blank row,
 * whose saved id it keeps; a further one under the key and the saved id of the row the server has there
 * (`server`: one this draft took off), else as a row added here (`new:<sequence + 1>` …). A van the
 * draft does not hold joins after the last van, before the rows without one.
 *
 * With nothing of the crew on the day after it — not set up, or refused whole — the draft stays as it
 * was: a load never empties a day.
 */
export const loadStandingIntoAtm = (
  draft: readonly AtmPlanRow[],
  server: readonly AtmPlanRow[],
  answer: AtmCrewStandingDto,
  sequence: number,
  laid: StandingLaidOn = NOBODY_LAID,
): AtmStandingLoad => {
  const rowsOf = (projected: readonly AtmCrewProjectedRowDto[]): AtmPlanRow[] =>
    toAtmRows({
      vans: answer.vans,
      vehiclelessRows: [],
      projection: { rows: [...projected], leftOff: [] },
    });
  const asked = answer.projection?.rows ?? [];
  const standing = rowsOf(asked).filter((row) => !atmIsBlank(row));
  const others = rowsOf(answer.other).filter((row) => !atmIsBlank(row));
  /** The vans of the other crew, as it was put there: a van both crews man alike stays. */
  const givesWay = new Set(
    vansOf(draft).filter((van) => {
      const held = planned(draft, van);
      if (held.length === 0 || holds(held, planned(standing, van))) return false;
      const put = laid.get(van);
      return (
        holds(held, planned(others, van)) ||
        (put !== undefined && put.ordinal !== answer.ordinal && holds(held, put.rows))
      );
    }),
  );
  /**
   * A van off the roster that the other crew alone brought to the day, where the day left it nobody and
   * nothing: a blank row, which would be saved as one. Only as the day itself shows it (the server's row,
   * with no saved id): one a desk saved or brought blank is that desk's.
   */
  const husks = new Set(
    vansOf(answer.other).filter((van) => {
      const mine = draft.filter((row) => row.vehicleId === van);
      return (
        mine.length > 0 &&
        mine.every(
          (row) =>
            !row.onRoster &&
            atmIsBlank(row) &&
            server.some((was) => was.key === row.key && was.crewId === null),
        ) &&
        planned(others, van).length === 0 &&
        !asked.some((row) => row.vehicleId === van)
      );
    }),
  );
  /** Each van that gives way keeps its first row, blank, for the crew loaded: its place, its saved id. */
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
  const keptVans = new Set<string>();
  const nowLaid = new Map(laid);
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
  const asks = vansOf([...standing, ...refusals]);
  for (const vehicleId of asks) {
    const theirs = planned(standing, vehicleId);
    const mine = rows.filter((row) => row.vehicleId === vehicleId);
    const held = planned(mine, vehicleId);
    if (held.length > 0) {
      settled.add(vehicleId);
      if (holds(held, theirs)) same += 1;
      else keptVans.add(vehicleId);
      continue;
    }
    const [first, ...more] = theirs
      .map((row) => seatable(row, vehicleId))
      .filter((row) => !atmIsBlank(row));
    if (first === undefined) continue;
    filled += 1;
    nowLaid.set(vehicleId, { ordinal: answer.ordinal, rows: [first, ...more] });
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

  // A van of the other crew alone that a hand changed stays as it is, and is counted with them.
  for (const vehicleId of new Set([...vansOf(others), ...laid.keys()])) {
    if (asks.includes(vehicleId) || givesWay.has(vehicleId)) continue;
    if (planned(draft, vehicleId).length === 0) continue;
    settled.add(vehicleId);
    keptVans.add(vehicleId);
  }
  // A van the roster does not list was on the day for the other crew alone: with nobody on it now, it
  // leaves. One the roster lists stays, blank.
  const bare = rows.filter(
    (row) => row.vehicleId !== null && givesWay.has(row.vehicleId) && atmIsBlank(row),
  );
  const leaves = (row: AtmPlanRow): boolean =>
    row.vehicleId !== null &&
    (husks.has(row.vehicleId) || (!row.onRoster && bare.some((other) => other.key === row.key)));
  const staying = rows.filter((row) => !leaves(row));
  // And such a van back, blank, with the crew that brought it: the day shows it so, for a desk to fill.
  const returns = server.filter(
    (was) =>
      !was.onRoster &&
      was.crewId === null &&
      atmIsBlank(was) &&
      asked.some((row) => row.vehicleId === was.vehicleId) &&
      !staying.some((row) => row.vehicleId === was.vehicleId),
  );
  const nothing = filled + same === 0 || filled + bare.length + husks.size + returns.length === 0;
  const lastVan = staying.map((row) => row.vehicleId !== null).lastIndexOf(true) + 1;
  return {
    rows: nothing ? draft : [...staying.slice(0, lastVan), ...returns, ...staying.slice(lastVan)],
    keys,
    filled,
    cleared: nothing ? 0 : bare.length,
    kept: keptVans.size,
    keptVans,
    settled,
    same,
    leftOff: refusals.filter((entry) => !settled.has(entry.vehicleId)),
    leftOffSame: refusals.filter(
      ({ vehicleId }) => settled.has(vehicleId) && !keptVans.has(vehicleId),
    ),
    seatedElsewhere,
    minted,
    laid: nothing ? laid : nowLaid,
  };
};
