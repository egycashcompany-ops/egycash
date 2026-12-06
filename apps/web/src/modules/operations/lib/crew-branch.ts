// «الفرع» — which branch a one-branch crew page shows (docs/12-planning/atm-crew-board.md §10.1, D1,
// DC-2). The owner: «نقل الاموال و ATM كل فرع لوحده».
//
// THE SERVER DECIDES WHAT MAY BE READ. The page asks its context first — the branches the caller's
// grants reach, narrowed by the top bar, and where the page opens (`branchChoices` on the server) —
// and the address only picks inside that list. A branch in the address that the context does not
// offer (a stale bookmark, another desk's link, a grant taken away since) is never sent to the
// server: the page opens on the context's default instead, or asks the desk to choose. A branch
// the browser sends is never a security fact; the server checks every read and save again.
//
// Shared by the CIT board and the ATM pages (§10.3): it reads only the shape both contexts have.

/** What a crew page's context answers, as far as choosing the branch goes. */
export interface BoardBranchContext {
  branches: readonly { id: string }[];
  defaultBranchId: string | null;
}

/**
 * The branch the page shows: the address's when the context offers it, else the context's default,
 * else none (several offered and none chosen, none offered, or the context not answered yet).
 */
export const pickBoardBranch = (
  param: string | null,
  context: BoardBranchContext | undefined,
): string | null => {
  if (context === undefined) return null;
  if (param !== null && context.branches.some((branch) => branch.id === param)) return param;
  return context.defaultBranchId;
};
