// The reader's Fleet reach in a component — `readerBranchesFor` over the signed-in account and the
// command bar's branch (`X-Active-Branch`). A switch reloads the page, so the branch is read here
// rather than subscribed to.
//
// `useFleetBranchFilter` is what a Fleet board's «الفرع» filter is built from: the branches it
// offers, whether it is drawn at all (not for one branch), and the picks it may send.
import { useMemo } from 'react';
import { useAppSelector } from '../../../store';
import { getActiveBranch } from '../../../shared/lib/api-client';
import {
  dashboardBranchesFor,
  dashboardPermits,
  holdsOrgWide,
  offersBranchFilter,
  pickedInReach,
  readerBranchesFor,
  readerBranchesForAny,
  type ReaderBranches,
} from './reader-branches';

/** Where `key` (or, given several, any of them the reader holds) lets this reader read. */
export const useReaderBranches = (key: string | readonly string[]): ReaderBranches => {
  const me = useAppSelector((state) => state.auth.me);
  const active = getActiveBranch();
  const keys = typeof key === 'string' ? [key] : key;
  const joined = keys.join(',');
  return useMemo(
    () =>
      keys.length === 1
        ? readerBranchesFor(me, keys[0] ?? '', active)
        : readerBranchesForAny(me, keys, active),
    [me, joined, active],
  );
};

/** The branches the dashboard's figures cover — the narrowest of the reader's dashboard keys. */
export const useDashboardBranches = (): ReaderBranches => {
  const me = useAppSelector((state) => state.auth.me);
  const active = getActiveBranch();
  return useMemo(() => dashboardBranchesFor(me, active), [me, active]);
};

/** `holdsOrgWide` for the signed-in reader — a company-wide tool's gate (A2). */
export const useCanOrgWide = (): ((key: string) => boolean) => {
  const me = useAppSelector((state) => state.auth.me);
  return (key: string) => holdsOrgWide(me, key);
};

/** The dashboard's `can` (`dashboardPermits`): the company-wide sections org-wide only. */
export const useDashboardCan = (): ((key: string) => boolean) => {
  const me = useAppSelector((state) => state.auth.me);
  return (key: string) => dashboardPermits(me, key);
};

export interface FleetBranchFilter {
  /** The branches the filter offers — `null` for every active branch. */
  offered: ReaderBranches;
  /** Drawn only when there is a choice: an organization-wide reader, or a reach of several. */
  visible: boolean;
  /** The address's «الفرع» kept to the reach — what the board sends and the filter shows. */
  branchIds: string[];
}

/**
 * A Fleet board's «الفرع» filter under `key` (the board's view key): `picked` is what the address
 * (or the filters remembered from an earlier visit) asks for — the board reads its own `branch`
 * parameter, as every census of its address expects, and hands it here.
 */
export const useFleetBranchFilter = (
  picked: readonly string[],
  key: string | readonly string[],
): FleetBranchFilter => {
  const offered = useReaderBranches(key);
  const asked = picked.join(',');
  return useMemo(
    () => ({
      offered,
      visible: offersBranchFilter(offered),
      branchIds: pickedInReach(picked, offered),
    }),
    [offered, asked],
  );
};
