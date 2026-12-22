// «الاتجاه» chosen from the lines of the row's «القطاع» — the boards' rules on their own draft
// (docs/12-planning/atm-crew-lists.md §6.2), beside the save's one rule (§5.4). A row holds the line's
// name as text; its sector's lines say what it may be given. A sector with no line, or a row with no
// sector on a branch with none, is as it was before there were lines: areas, or a text typed by hand.
import { atmLineKey, type AtmCrewLineDto, type AtmCrewSectorDto } from '@ecms/contracts';
import { foldIncludes } from '../../../shared/lib/fold';
import { type SwapModel } from '../../operations/lib/crew-swap';
import { ATM_SWAP_MODEL, type AtmPlanRow } from './atm-crew-plan';

type Sectors = readonly AtmCrewSectorDto[];
type Written = Pick<AtmPlanRow, 'sectorId' | 'direction'>;

const NO_LINES: readonly AtmCrewLineDto[] = [];

/** A sector's lines, stopped ones included; none for no sector, or one the board does not know. */
export const linesOfSector = (
  sectors: Sectors,
  sectorId: string | null,
): readonly AtmCrewLineDto[] => sectors.find((sector) => sector.id === sectorId)?.lines ?? NO_LINES;

/** The line a text names: by its name first, then by one it had before — as the save reads it. */
const lineNamed = (
  lines: readonly AtmCrewLineDto[],
  direction: string,
): AtmCrewLineDto | undefined => {
  const key = atmLineKey(direction);
  return (
    lines.find((line) => atmLineKey(line.name) === key) ??
    lines.find((line) => line.formerKeys.includes(key))
  );
};

/**
 * What a row's direction becomes when its sector does: the new sector's active line of that name, as
 * the line spells it; the same text when neither sector has lines; else none — a line of one sector is
 * no line of another.
 */
export const directionUnder = (
  sectors: Sectors,
  row: Written,
  sectorId: string | null,
): string | null => {
  if (row.direction === null) return null;
  const lines = linesOfSector(sectors, sectorId);
  if (lines.length === 0) {
    return linesOfSector(sectors, row.sectorId).length === 0 ? row.direction : null;
  }
  const line = lineNamed(lines, row.direction);
  return line?.isActive === true ? line.name : null;
};

/** The line a row holds, among those of its sector — what its list marks chosen. */
export const heldLineId = (sectors: Sectors, row: Written): string | null =>
  row.direction === null
    ? null
    : (lineNamed(linesOfSector(sectors, row.sectorId), row.direction)?.id ?? null);

/**
 * The sectors the board's answer gives, and any a draft row holds that this answer no longer does —
 * stopped, or given to another branch, since it was picked here: as last answered (`seen`), and not
 * offered. Without it the row would read «…», its line would become a text typed by hand, and the save
 * would refuse a sector the page cannot name. The answer itself while nothing is missing.
 */
export const withHeldSectors = (
  answered: Sectors,
  rows: readonly Pick<AtmPlanRow, 'sectorId'>[],
  seen: ReadonlyMap<string, AtmCrewSectorDto>,
): Sectors => {
  const known = new Set(answered.map((sector) => sector.id));
  const missing = new Set(
    rows.flatMap((row) => (row.sectorId === null || known.has(row.sectorId) ? [] : [row.sectorId])),
  );
  if (missing.size === 0) return answered;
  return [
    ...answered,
    ...[...missing].flatMap((id) => {
      const sector = seen.get(id);
      return sector === undefined ? [] : [{ ...sector, isActive: false }];
    }),
  ];
};

/** What a row's line list offers under one heading: a sector's active lines. */
export interface LineGroup {
  sector: AtmCrewSectorDto;
  lines: AtmCrewLineDto[];
}

/**
 * What «الاتجاه» offers a row as lines: its own sector's, or — with no sector chosen — those of every
 * sector the board offers. Null: no line decides, and the box is the areas' (CL-6).
 */
export const lineGroups = (sectors: Sectors, sectorId: string | null): LineGroup[] | null => {
  const from = sectors.filter((sector) =>
    sectorId === null ? sector.isActive : sector.id === sectorId,
  );
  if (!from.some((sector) => sector.lines.length > 0)) return null;
  return from
    .map((sector) => ({ sector, lines: sector.lines.filter((line) => line.isActive) }))
    .filter((group) => sectorId !== null || group.lines.length > 0);
};

/** The groups with only the lines a search names; a group left with none is not shown. */
export const searchLines = (groups: readonly LineGroup[], search: string): LineGroup[] =>
  search.trim() === ''
    ? [...groups]
    : groups
        .map((group) => ({
          ...group,
          lines: group.lines.filter((line) => foldIncludes(line.name, search)),
        }))
        .filter((group) => group.lines.length > 0);

/**
 * Does the row hold a direction its sector no longer offers — a line stopped since (`stopped`), or a
 * text that is none of its lines (`notALine`: written before the sector had any)? It stays on the row,
 * marked, until another is chosen. Null: nothing to say.
 */
export const keptDirection = (sectors: Sectors, row: Written): 'stopped' | 'notALine' | null => {
  const lines = linesOfSector(sectors, row.sectorId);
  if (row.direction === null || lines.length === 0) return null;
  const line = lineNamed(lines, row.direction);
  return line === undefined ? 'notALine' : line.isActive ? null : 'stopped';
};

/**
 * May a swap give this value of `from` to the row `saved` is the saved state of? «القطاع»: one the
 * board offers; «الاتجاه»: a line that is not stopped; or what the receiving row was saved with — the
 * save's own rule, so nothing the window moves is refused by «حفظ».
 */
export const pairFieldMayGo = (
  sectors: Sectors,
  field: 'sectorId' | 'direction',
  from: Written,
  saved: Written | undefined,
): boolean => {
  const sector = sectors.find((candidate) => candidate.id === from.sectorId);
  const sameSector = saved !== undefined && saved.sectorId === from.sectorId;
  if (field === 'sectorId') return sector?.isActive === true || sameSector;
  return (
    keptDirection(sectors, from) === null || (sameSector && saved.direction === from.direction)
  );
};

/**
 * The ATM swap: «القطاع» and «الاتجاه» cross as one once either row's sector has lines — or is one the
 * board does not know, whose lines it cannot tell.
 */
export const atmSwapModel = (sectors: Sectors): SwapModel<AtmPlanRow> => {
  const hasLines = ({ sectorId }: AtmPlanRow): boolean =>
    sectorId !== null && (sectors.find((sector) => sector.id === sectorId)?.lines.length ?? 1) > 0;
  return {
    ...ATM_SWAP_MODEL,
    bound: (a, b) => (hasLines(a) || hasLines(b) ? ['sectorId', 'direction'] : []),
  };
};
