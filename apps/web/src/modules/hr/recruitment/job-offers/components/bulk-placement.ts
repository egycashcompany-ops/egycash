// Pure rules of «قبول المحدد»: what each candidate's record lacks, and where they go once it is picked.
import { type OrgUnitOptionDto } from '@ecms/contracts';
import { type OfferPlacementIds } from './OfferPlacement';

/** What was picked for one candidate; an empty string is a list set back to nothing. */
export interface Picks {
  branchId?: string;
  departmentId?: string;
  jobTitleId?: string;
}

export interface Asks {
  job: boolean;
  branch: boolean;
  department: boolean;
}

/** A department belongs to one branch, so a known department answers for the branch too. */
export const missingOf = (known: OfferPlacementIds): Asks => ({
  job: known.jobTitleId === null,
  branch: known.branchId === null && known.departmentId === null,
  department: known.departmentId === null,
});

const picked = (value: string | undefined): string | null => (value === undefined || value === '' ? null : value);

/** Where the candidate goes: what their record says, else what was picked. */
export const placementOf = (
  known: OfferPlacementIds,
  picks: Picks,
  departments: readonly OrgUnitOptionDto[],
): OfferPlacementIds => ({
  jobTitleId: known.jobTitleId ?? picked(picks.jobTitleId),
  departmentId: known.departmentId ?? picked(picks.departmentId),
  branchId:
    known.branchId ??
    departments.find((d) => d.id === known.departmentId)?.parentId ??
    picked(picks.branchId),
});

/** Does a department picked for everyone suit this candidate — one they lack, in their own branch? */
export const suitsDepartment = (
  asks: Asks,
  branchId: string | null,
  departmentId: string,
  departments: readonly OrgUnitOptionDto[],
): boolean =>
  asks.department && departments.find((d) => d.id === departmentId)?.parentId === branchId;
