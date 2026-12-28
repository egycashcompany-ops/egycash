// The module's branch scope (design §3.5, §7.2): the one data read the shared fail-closed rule
// leaves to its callers.
//
// The rule itself — `branchScopeMatch`, `branchScopeBranches`, `narrowToBranch`,
// `writableBranches`, `resolveWorkBranch` — is imported from the shared
// `apps/api/src/shared/base/branch-scope.ts` (PC-12), never copied, so a warehouse is read as ATM
// reads its branch records. `shared/` may import only `shared/`, so the list of the company's
// branches, which lives in `platform/organization`, is read here and handed to it. Beside it is the
// rule over another field than `branchId`, for an order's lines, each delivered to a branch of its own
// (P5.6b). The module's two-branch helper, `twoBranchScopeMatch`, joins this file with the document that
// needs it, P7's.
import { branchService } from '../../../platform/organization';
import {
  branchScopeBranches,
  branchScopeMatch,
  type ActiveBranchIds,
} from '../../../shared/base/branch-scope';
import {
  hasPermission,
  keyReachesBranch,
  scopeSelector,
  type AuthContext,
  type ScopeSelector,
} from '../../../shared/types';

/**
 * The company's active branches, in the order the top bar's branch switcher lists them — its own
 * `/platform/branches/options` read, by code, every page of it. The candidates a write may name
 * (a warehouse is created only in one of them) and the branch-options list.
 */
export const activeBranchIds: ActiveBranchIds = async () =>
  (await branchService.options()).map((branch) => branch.id);

/** A filter over `branchId`, asked of `field`: each alternative of a reach too, and no other key of it. */
const askedOf = (match: Record<string, unknown>, field: string): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(match).map(([key, value]): [string, unknown] => {
      if (key === 'branchId') return [field, value];
      if (key !== '$or') return [key, value];
      return [key, (value as Record<string, unknown>[]).map((clause) => askedOf(clause, field))];
    }),
  );

/**
 * The shared fail-closed rule for a branch that a document names by another field (design §7.10): an
 * order's line by where it is delivered, whoever bought it. A reach that covers nothing is refused on the
 * document's own id, and still is.
 */
export const branchScopeMatchOn = (
  selector: ScopeSelector,
  field: string,
): Record<string, unknown> => askedOf(branchScopeMatch(selector), field);

/**
 * Whether `key`, as the reader holds it now, finds a record of a branch: what the record's own route
 * loads it by. Every list that names a record to a reader asks it.
 */
export const findsBranchOf = (
  reader: AuthContext,
  key: string,
): ((branchId: unknown) => boolean) => {
  if (!hasPermission(reader, key)) return () => false;
  const branches = branchScopeBranches(scopeSelector(reader, key));
  return (branchId) => branches === 'all' || branches.includes(String(branchId));
};

/**
 * What a reader's keys do on a document of `branchId`, which its record offers its acts by. A key
 * reaches it when its write would find the document and be let through: the key covers the branch,
 * and its selector, which the top bar narrows (ADR-028), loads the row — the warehouse's `canEdit`.
 */
export const grantsOver = (
  ctx: AuthContext,
  branchId: string,
): { holds: (key: string) => boolean; reaches: (key: string) => boolean } => ({
  holds: (key) => hasPermission(ctx, key),
  reaches: (key) => {
    const loadable = branchScopeBranches(scopeSelector(ctx, key));
    return (
      keyReachesBranch(ctx, key, branchId) && (loadable === 'all' || loadable.includes(branchId))
    );
  },
});
