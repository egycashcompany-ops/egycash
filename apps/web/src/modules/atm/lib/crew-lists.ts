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
  problem: 'tooMany' | 'tooLong' | null;
}

/** A column copied from a workbook: each row a line's name, tidied; a row naming nothing is dropped. */
export const pastedLines = (text: string): PastedLines => {
  const names = text
    .split(/\r?\n/)
    .map(normalizeOperationsDirection)
    .filter((name) => atmLineKey(name) !== '');
  return {
    names,
    problem:
      names.length > ATM_CREW_LINES_PER_ADD
        ? 'tooMany'
        : names.some((name) => name.length > OPERATIONS_DIRECTION_MAX_LENGTH)
          ? 'tooLong'
          : null,
  };
};
