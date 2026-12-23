// The ATM crew screens on a phone and a tablet (docs/12-planning/atm-crew-board.md §23): what the
// cards and their lists say and offer, over the board's own rows and rules. The owner, 2026-12-23: «عايز
// ديزاين أحسن من ده … ينفع للموبايل والتابلت». It decides nothing the table does not: a pick is judged
// by `atmResolveDrop`, a list is `atmSlotPickList`'s, a line `lineGroups`'.
import { foldIncludes } from '../../../shared/lib/fold';
import { type CrewSlot } from '../../operations/lib/crew-plan';
import { type AtmCrewSectorDto } from '@ecms/contracts';
import { atmRowShortfall, freeAtm, placeAtm, type AtmPlanRow } from './atm-crew-plan';
import { type LineGroup } from './atm-crew-lines';

/**
 * The width the table begins at. Below it the pools stood above the table and the table scrolled
 * sideways; Fleet's boards change at the same width (`ROSTER_BREAKPOINTS.desktop`).
 */
export const ATM_CREW_TABLE_FROM = 1280;

/** One box searches everything a card shows: the van, the sector, the direction, the people. */
export const matchesTouchSearch = (texts: readonly (string | null)[], search: string): boolean =>
  foldIncludes(texts.filter((text) => text !== null).join(' '), search);

/** What a card is marked short of. */
export type AtmMissing = 'line' | 'leader' | 'specialist' | 'specialists';

/**
 * What a row holding anybody still lacks: the ⚠ of the table (`atmRowShortfall`, DA-16), and its line
 * where the row takes one (`takesLine`: its sector has lines). A row nobody is on yet lacks nothing,
 * as in the table.
 */
export const atmMissing = (row: AtmPlanRow, takesLine: boolean): AtmMissing[] => {
  const people = Object.values(row.slots).some((seat) => seat.length > 0);
  if (!people) return [];
  const short = atmRowShortfall(row);
  return [
    ...(takesLine && row.direction === null ? (['line'] as const) : []),
    ...(short?.leader === true ? (['leader'] as const) : []),
    ...(short === null || short.specialists === 0
      ? []
      : short.specialists === 1
        ? (['specialist'] as const)
        : (['specialists'] as const)),
  ];
};

/** The rows without whoever sits in this slot — what a pick that takes his place is judged on. */
export const withoutSeated = (
  rows: readonly AtmPlanRow[],
  key: string,
  slot: CrewSlot,
): readonly AtmPlanRow[] => {
  const seated = rows.find((row) => row.key === key)?.slots[slot][0];
  return seated === undefined ? rows : freeAtm(rows, seated, key);
};

/** A pick into a slot, in place of whoever sits there (the drop refuses a full slot, DA-5). */
export const seatAtm = (
  rows: readonly AtmPlanRow[],
  key: string,
  slot: CrewSlot,
  employeeId: string,
  /** The seat he was picked up from, which he leaves (DA-4). */
  from: { key: string; slot: CrewSlot } | null = null,
): readonly AtmPlanRow[] => placeAtm(withoutSeated(rows, key, slot), key, slot, employeeId, from);

/** The half hours of the day in the shifts' order: from 05:00 round to 04:30. */
export const TOUCH_TIMES: readonly string[] = Array.from({ length: 48 }, (_, at) => {
  const minutes = (300 + at * 30) % 1440;
  const two = (value: number): string => String(value).padStart(2, '0');
  return `${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`;
});

/**
 * What the line sheet lists: each sector the board offers — and the row's own, stopped or not — with
 * its active lines. The search names a line, or a sector to have all of its lines.
 */
export const touchLineGroups = (
  sectors: readonly AtmCrewSectorDto[],
  heldSectorId: string | null,
  search: string,
): LineGroup[] =>
  sectors
    .filter((sector) => sector.isActive || sector.id === heldSectorId)
    .flatMap((sector) => {
      const lines = sector.lines.filter((line) => line.isActive);
      if (foldIncludes(`${sector.name} ${sector.nameEn ?? ''}`, search)) return [{ sector, lines }];
      const found = lines.filter((line) => foldIncludes(line.name, search));
      return found.length === 0 ? [] : [{ sector, lines: found }];
    });
