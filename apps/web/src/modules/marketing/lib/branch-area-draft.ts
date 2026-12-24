// What a person chose on «تعيين المناطق» and has not saved (design §5.4): for each branch changed, the
// area they saw and the one they chose. It outlives a page of the bank and a filter, and belongs to
// one bank. Pure, so a spec proves each rule without a browser.
import {
  MARKETING_BRANCH_AREA_MAX_CHANGES,
  type MarketingBranchAreaDto,
  type SaveMarketingBranchAreas,
} from '@ecms/contracts';
import { type AreaRefusal } from './refusals';

interface Choice {
  seenAreaId: string | null;
  areaId: string | null;
}

export type AreaDraft = ReadonlyMap<string, Choice>;

export const EMPTY_DRAFT: AreaDraft = new Map();

type Seen = Pick<MarketingBranchAreaDto, 'branchId' | 'areaId'>;

/** The area a branch's box shows: the one chosen, else the one it has. */
export const areaShown = (draft: AreaDraft, row: Seen): string | null => {
  const choice = draft.get(row.branchId);
  return choice === undefined ? row.areaId : choice.areaId;
};

/** As many choices as one save takes: another branch waits for it, one already chosen does not. */
export const isFull = (draft: AreaDraft): boolean =>
  draft.size >= MARKETING_BRANCH_AREA_MAX_CHANGES;

/**
 * The draft with these branches given these areas, or null when they would be more than one save
 * takes, and then none is given. A branch put back to the area it has is no change.
 */
export const withAreas = (
  draft: AreaDraft,
  chosen: readonly { row: Seen; areaId: string | null }[],
): AreaDraft | null => {
  const next = new Map(draft);
  for (const { row, areaId } of chosen) {
    // What was seen first, «no area» included: the box has shown the choice since, not the branch.
    const { seenAreaId } = next.get(row.branchId) ?? { seenAreaId: row.areaId };
    if (areaId === seenAreaId) next.delete(row.branchId);
    else next.set(row.branchId, { seenAreaId, areaId });
  }
  return next.size > MARKETING_BRANCH_AREA_MAX_CHANGES ? null : next;
};

export const saveBody = (draft: AreaDraft): SaveMarketingBranchAreas => ({
  changes: [...draft].map(([branchId, choice]) => ({ branchId, ...choice })),
});

/** The draft without what a refused save names: those branches, or whoever was given that area. */
export const withoutRefused = (
  draft: AreaDraft,
  { why, ids }: { why: AreaRefusal; ids: readonly string[] },
): AreaDraft =>
  new Map(
    [...draft].filter(([branchId, { areaId }]) =>
      why === 'retired' ? areaId === null || !ids.includes(areaId) : !ids.includes(branchId),
    ),
  );
