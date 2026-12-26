// The module's branch scope (design §3.5, §7.2): the one data read the shared fail-closed rule
// leaves to its callers.
//
// The rule itself — `branchScopeMatch`, `branchScopeBranches`, `narrowToBranch`,
// `writableBranches`, `resolveWorkBranch` — is imported from the shared
// `apps/api/src/shared/base/branch-scope.ts` (PC-12), never copied, so a warehouse is read as ATM
// reads its branch records. `shared/` may import only `shared/`, so the list of the company's
// branches, which lives in `platform/organization`, is read here and handed to it. The module's
// own two-branch helpers (`branchScopeMatchOn`, `twoBranchScopeMatch` and the `isNeverMatch` they
// use) join this file with the documents that need them, P5 and P7.
import { branchService } from '../../../platform/organization';
import { branchScopeBranches, type ActiveBranchIds } from '../../../shared/base/branch-scope';
import {
  hasPermission,
  keyReachesBranch,
  scopeSelector,
  type AuthContext,
} from '../../../shared/types';

/**
 * The company's active branches, in the order the top bar's branch switcher lists them — its own
 * `/platform/branches/options` read, by code, every page of it. The candidates a write may name
 * (a warehouse is created only in one of them) and the branch-options list.
 */
export const activeBranchIds: ActiveBranchIds = async () =>
  (await branchService.options()).map((branch) => branch.id);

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
