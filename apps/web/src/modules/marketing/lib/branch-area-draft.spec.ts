// The unsaved choices of «تعيين المناطق» (design §5.4): what a box shows, what counts as a change,
// the bound of one save, its body as the contract reads it, and what a refused save drops.
import { describe, expect, it } from 'vitest';
import { MARKETING_BRANCH_AREA_MAX_CHANGES, SaveMarketingBranchAreasSchema } from '@ecms/contracts';
import {
  EMPTY_DRAFT,
  areaShown,
  isFull,
  saveBody,
  withAreas,
  withoutRefused,
  type AreaDraft,
} from './branch-area-draft';

const id = (n: number): string => n.toString(16).padStart(24, '0');
const row = (n: number, areaId: string | null = null) => ({ branchId: id(n), areaId });
const drafted = (draft: AreaDraft | null): AreaDraft => {
  if (draft === null) throw new Error('the draft was refused');
  return draft;
};
const [CAIRO, ALEX] = [id(901), id(902)];

describe('a choice', () => {
  it('shows in the branch’s box, and leaves the others as they are', () => {
    const draft = drafted(withAreas(EMPTY_DRAFT, [{ row: row(1), areaId: CAIRO }]));
    expect(areaShown(draft, row(1))).toBe(CAIRO);
    expect(areaShown(draft, row(2, ALEX))).toBe(ALEX);
    expect(EMPTY_DRAFT.size).toBe(0);
  });

  it('of the area the branch already has is no change', () => {
    const once = drafted(withAreas(EMPTY_DRAFT, [{ row: row(1, CAIRO), areaId: ALEX }]));
    expect(once.size).toBe(1);
    expect(drafted(withAreas(once, [{ row: row(1, CAIRO), areaId: CAIRO }])).size).toBe(0);
  });

  it('keeps the area first seen, so a change someone made meanwhile is refused, not overwritten', () => {
    const once = drafted(withAreas(EMPTY_DRAFT, [{ row: row(1, null), areaId: CAIRO }]));
    // The page read again underneath: the branch has another area by now.
    const twice = drafted(withAreas(once, [{ row: row(1, id(903)), areaId: ALEX }]));
    expect(saveBody(twice).changes).toEqual([{ branchId: id(1), seenAreaId: null, areaId: ALEX }]);
  });
});

describe('one save', () => {
  const many = (count: number) =>
    Array.from({ length: count }, (_, n) => ({ row: row(n + 1), areaId: CAIRO }));

  it('takes as many branches as the contract does, and no more: past it none is given', () => {
    const full = drafted(withAreas(EMPTY_DRAFT, many(MARKETING_BRANCH_AREA_MAX_CHANGES)));
    expect(isFull(full)).toBe(true);
    expect(SaveMarketingBranchAreasSchema.safeParse(saveBody(full)).success).toBe(true);
    expect(withAreas(full, [{ row: row(500), areaId: CAIRO }])).toBeNull();
    // A branch already chosen can still be changed.
    expect(drafted(withAreas(full, [{ row: row(1), areaId: ALEX }])).size).toBe(full.size);
  });

  it('clears an area as well as setting one', () => {
    const draft = drafted(withAreas(EMPTY_DRAFT, [{ row: row(1, CAIRO), areaId: null }]));
    expect(SaveMarketingBranchAreasSchema.parse(saveBody(draft))).toEqual({
      changes: [{ branchId: id(1), seenAreaId: CAIRO, areaId: null }],
    });
  });
});

describe('a refused save', () => {
  const draft = drafted(
    withAreas(EMPTY_DRAFT, [
      { row: row(1), areaId: CAIRO },
      { row: row(2), areaId: ALEX },
      { row: row(3, CAIRO), areaId: null },
    ]),
  );
  const left = (why: 'moved' | 'gone' | 'retired', ids: string[]): string[] => [
    ...withoutRefused(draft, { why, ids }).keys(),
  ];

  it('drops the branches it names, and keeps the rest', () => {
    expect(left('moved', [id(1)])).toEqual([id(2), id(3)]);
    expect(left('gone', [id(2), id(3)])).toEqual([id(1)]);
  });

  it('drops whoever was given an area retired since, never a branch being cleared', () => {
    expect(left('retired', [CAIRO])).toEqual([id(2), id(3)]);
  });
});
