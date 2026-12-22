// «القطاعات والخطوط» — the page's own rules, apart from its drawing (docs/12-planning/atm-crew-lists.md
// §6.1): which sectors a branch's view shows, and what a pasted column holds.
import {
  ATM_CREW_LINES_PER_ADD,
  OPERATIONS_DIRECTION_MAX_LENGTH,
  atmLineKey,
  normalizeOperationsDirection,
  type AtmCrewListsDto,
  type AtmCrewListsSectorDto,
} from '@ecms/contracts';

/** One heading of the page and the sectors under it; no branch — the ones every branch is offered. */
export interface SectorGroup {
  branch: AtmCrewListsDto['branches'][number] | null;
  sectors: AtmCrewListsSectorDto[];
  /** May he change this group's sectors, and their lines? */
  canManage: boolean;
}

/**
 * The sectors by branch, in the branches' order. Those with no branch come first and under every
 * branch's view: every branch is offered them. A branch with none of its own has no heading.
 */
export const sectorGroups = (lists: AtmCrewListsDto, branchId: string | null): SectorGroup[] => {
  const loose = lists.sectors.filter((sector) => sector.branchId === null);
  return [
    ...(loose.length === 0
      ? []
      : [{ branch: null, sectors: loose, canManage: lists.canManageCompany }]),
    ...lists.branches
      .filter((branch) => branchId === null || branch.id === branchId)
      .map((branch) => ({
        branch,
        sectors: lists.sectors.filter((sector) => sector.branchId === branch.id),
        canManage: branch.canManage,
      }))
      .filter((group) => group.sectors.length > 0),
  ];
};

/** What the box holds, one line a row, and why it cannot be sent as it is. */
export interface PastedLines {
  names: string[];
  problem: 'columns' | 'tooMany' | 'tooLong' | null;
}

/**
 * A cell Excel puts in quotes on the clipboard — one with a line break or a quote inside it — as the
 * one text it is: the quotes off, the break a space.
 */
const QUOTED_CELL = /(^|[\t\n])"((?:[^"]|"")*)"(?=[\t\n]|$)/g;
const unquoted = (text: string): string =>
  text.replace(
    QUOTED_CELL,
    (_cell, before: string, inner: string) =>
      before + inner.replaceAll('""', '"').replaceAll('\n', ' '),
  );

/**
 * A column copied from a workbook: each row a line's name, tidied; a row naming nothing is dropped. Two
 * columns are not joined into one name (`columns`): which of them is the line is the reader's to say.
 */
export const pastedLines = (text: string): PastedLines => {
  const rows = unquoted(text.replaceAll('\r\n', '\n'))
    .split('\n')
    .map((row) =>
      row
        .split('\t')
        .map(normalizeOperationsDirection)
        .filter((cell) => atmLineKey(cell) !== ''),
    )
    .filter((cells) => cells.length > 0);
  const names = rows.map((cells) => cells.join(' '));
  return {
    names,
    problem: rows.some((cells) => cells.length > 1)
      ? 'columns'
      : names.length > ATM_CREW_LINES_PER_ADD
        ? 'tooMany'
        : names.some((name) => name.length > OPERATIONS_DIRECTION_MAX_LENGTH)
          ? 'tooLong'
          : null,
  };
};
