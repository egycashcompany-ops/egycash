// «الطاقم الثابت» on «لوحة تشغيلة الصراف الآلي» — what the mark says was not carried onto the day
// (docs/12-planning/atm-crew-board.md §22.9.2, SC-12). The projection leaves off what the save would
// refuse — a row, a seat or a field — and names each one with its code (`AtmCrewLeftOffDto`); each is
// said here in the words the board already has for that refusal, so the desk reads one vocabulary:
//   · a row off the roster and in the workshop → `atm.crew.refusal.vehicle.IN_WORKSHOP`;
//   · a seat a roster van in the workshop withdrew → `atm.crew.standing.why.workshopSeat`;
//   · a seat's other codes → `atm.crew.refusal.person.<code>`;
//   · another branch's row → `atm.crew.error.ATM_CREW_VEHICLE_TAKEN` / `ATM_CREW_PERSON_TAKEN`;
//   · the direction's `TOO_SMALL` / `TOO_BIG` and the plan schema's codes → `atm.crew.refusal.plan.<code>`;
//   · an archived or deleted sector or type → `atm.crew.standing.why.sector` / `why.type`;
//   · a direction that is a stopped line, or no line of its sector → `why.line` / `why.notALine`.
// One line per entry, «{{van}} ({{shift}}) — {{why}}», the shift the standing row's.
import {
  ATM_CREW_SLOT_FIELDS,
  type AtmCrewLeftOffDto,
  type AtmStandingOrdinal,
} from '@ecms/contracts';
import { type Translate } from '../../operations/lib/crew-plan-export';

/** The plan schema's codes that name the person in the slot (as `atmPlanRefusal` words them). */
const NAMES_PERSON = new Set(['SAME_PERSON_IN_ROW', 'PERSON_SHIFT_TAKEN']);

/** Why one entry was not carried, in the board's words. */
const whyOf = (entry: AtmCrewLeftOffDto, van: string, name: string, t: Translate): string => {
  const seat = (ATM_CREW_SLOT_FIELDS as readonly string[]).includes(entry.what);
  switch (entry.code) {
    case 'IN_WORKSHOP':
      return seat
        ? t('atm.crew.standing.why.workshopSeat', { name })
        : t('atm.crew.refusal.vehicle.IN_WORKSHOP', { code: van });
    case 'TAKEN':
      return seat
        ? t('atm.crew.error.ATM_CREW_PERSON_TAKEN', { name })
        : t('atm.crew.error.ATM_CREW_VEHICLE_TAKEN', { code: van });
    case 'NOT_ACTIVE':
      return t(
        entry.what === 'shiftTypeId'
          ? 'atm.crew.standing.why.type'
          : entry.what === 'direction'
            ? 'atm.crew.standing.why.line'
            : 'atm.crew.standing.why.sector',
      );
    case 'NOT_A_LINE':
      return t('atm.crew.standing.why.notALine');
    case 'NOT_CREW':
    case 'EXITED':
    case 'ABSENT':
    case 'ON_LEAVE':
    case 'NO_ROLE':
    case 'WRONG_SLOT':
    case 'RESERVE_SLOT':
      return t(`atm.crew.refusal.person.${entry.code}`, { name });
    default:
      return NAMES_PERSON.has(entry.code)
        ? t(`atm.crew.refusal.plan.${entry.code}`, { name })
        : t(`atm.crew.refusal.plan.${entry.code}`);
  }
};

/**
 * The lines of the mark's description (§22.9.2): one per entry, in the projection's order. `nameOf`
 * names a person by id, `vanName` a van by its id — its code, or its plate when its code names
 * nothing (null: the code the entry carries).
 */
export const standingLeftOffLines = (
  leftOff: readonly AtmCrewLeftOffDto[],
  nameOf: (employeeId: string) => string,
  vanName: (vehicleId: string) => string | null,
  t: Translate,
): string[] =>
  leftOff.map((entry) => {
    const van = vanName(entry.vehicleId) ?? entry.vehicleCode;
    const name = entry.employeeId === null ? '' : nameOf(entry.employeeId);
    return t('atm.crew.standing.leftOffLine', {
      van,
      shift: t(`atm.crew.shift.${entry.shift}`),
      why: whyOf(entry, van, name, t),
    });
  });

/** One thing a standing crew did not carry onto the day, said of its van and its crew (§26). */
export interface StandingLine {
  vehicleId: string;
  ordinal: AtmStandingOrdinal;
  line: string;
}

/**
 * The list after a load. What was said of a van a hand keeps stands (`kept`), and of a van that holds the
 * crew loaded (the rest of `settled`), what was said of that crew; when the load changed nothing, so does
 * all that was said of the other. Then what is still true of the vans it left (`still`), and what it left
 * off itself. Each once.
 */
export const linesAfterLoad = (
  before: readonly StandingLine[],
  load: {
    ordinal: AtmStandingOrdinal;
    changed: boolean;
    settled: ReadonlySet<string>;
    kept: ReadonlySet<string>;
    still: readonly StandingLine[];
    left: readonly StandingLine[];
  },
): StandingLine[] => [
  ...new Map(
    [
      ...before.filter(
        (one) =>
          load.kept.has(one.vehicleId) ||
          (one.ordinal === load.ordinal ? load.settled.has(one.vehicleId) : !load.changed),
      ),
      ...load.still,
      ...load.left,
    ].map((one) => [`${one.ordinal}|${one.vehicleId}|${one.line}`, one]),
  ).values(),
];

/**
 * Which crew the board's mark names, and what it lists under it — or null: no mark. On a day not saved
 * it is the crew on the screen: the first, which shows by itself (`day` its lines), or the one loaded
 * over it, whose lines are the load's. On a saved day there is a mark only for what a load left off: it
 * names the crew loaded or, when no load changed the day, the crew its lines are of. A line of the
 * other crew keeps its crew, for the page to name.
 */
export const standingMarkOf = ({
  projected,
  loaded,
  day,
  loads,
}: {
  projected: boolean;
  loaded: AtmStandingOrdinal | null;
  day: readonly string[];
  loads: readonly Pick<StandingLine, 'ordinal' | 'line'>[];
}): { crew: AtmStandingOrdinal; own: string[]; other: string[] } | null => {
  const crew = loaded ?? (projected ? 'first' : loads[0]?.ordinal);
  if (crew === undefined || (!projected && loads.length === 0)) return null;
  const of = (mine: boolean): string[] =>
    loads.filter(({ ordinal }) => (ordinal === crew) === mine).map(({ line }) => line);
  return {
    crew,
    own: [...new Set([...(projected && crew === 'first' ? day : []), ...of(true)])],
    other: [...new Set(of(false))],
  };
};
