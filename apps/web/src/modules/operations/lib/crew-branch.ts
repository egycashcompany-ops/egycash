// «الفرع» — which branch a one-branch crew page shows (docs/12-planning/atm-crew-board.md §10.1, D1,
// DC-2). The owner: «نقل الاموال و ATM كل فرع لوحده».
//
// THE SERVER DECIDES WHAT MAY BE READ. The page asks its context first — the branches the caller's
// grants reach, narrowed by the top bar, and where the page opens (`branchChoices` on the server:
// the top bar's branch, else the caller's own, else the first listed) — and the address only picks
// inside that list. A branch in the address that the context does not offer (a stale bookmark,
// another desk's link, a grant taken away since) is never sent to the server: the page opens on the
// context's default instead. A branch the browser sends is never a security fact; the server checks
// every read and save again.
//
// §19 — the owner, 2026-12-06: «مش عاوز انا لما اختار الفرع يجيب الداتا انا عاوز يجيب على طول على
// حسب الفرع بتاعه … لو اكتر من فرع يقدر يفلتر». The page never waits for a choice while a branch is
// offered: it opens with data at once, and «الفرع» stays to switch. The branches are drawn in the
// context's order, unsorted, so the server's "first" is the select's first entry; an answer that
// names no default while it offers branches (none should) opens on that first entry too.
//
// Shared by the CIT board and the ATM pages (§10.3): it reads only the shape both contexts have.

/** What a crew page's context answers, as far as choosing the branch goes. */
export interface BoardBranchContext {
  branches: readonly { id: string }[];
  defaultBranchId: string | null;
}

/**
 * The branch the page shows: the address's when the context offers it, else the context's default,
 * else the first offered (§19) — none only when nothing is offered or the context has not answered.
 */
export const pickBoardBranch = (
  param: string | null,
  context: BoardBranchContext | undefined,
): string | null => {
  if (context === undefined) return null;
  if (param !== null && context.branches.some((branch) => branch.id === param)) return param;
  return context.defaultBranchId ?? context.branches[0]?.id ?? null;
};
