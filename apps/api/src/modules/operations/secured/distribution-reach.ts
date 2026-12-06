// «توزيع المحصنات» per branch, on the SERVER (docs/12-planning/atm-crew-board.md §17, CP-3, CP-5).
// The owner, 2026-12-02: «يتقسموا بالفرع في نفس الشغل ده» — and «لا تعتمد على إدخال branchId من
// الـfrontend كحقيقة أمنية»: the vans a branch desk reads are decided here, from his grants, never by
// a filter in the browser.
//
//   · `branchId` sent: the vans that branch's board answers (`onBranchBoard`, the board's own rule),
//     the branch checked against the caller's crew reach first (400 `OUT_OF_REACH`); a caller without
//     `operationsCrew.view` names no branch.
//   · none sent: as before (every van) for a reader of the vault — «تسليم المحصنات» —, an
//     organization-wide holder of the crew grant and a reader without it (G-25); for any other
//     holder of the crew grant, the vans of his readable branches, so leaving the branch out never
//     widens the read.
//   · narrowed either way, a van outside it that a listed shipment is SAVED on stays, after the
//     reader's own and marked `otherBranch`: nothing on it vanishes or reads as on no van (CP-5).
import { hasPermission, type AuthContext } from '../../../shared/types';
import { ValidationError } from '../../../shared/errors';
import {
  crewReadableBranches,
  onBranchBoard,
  requireCrewReadable,
  seesUnattributed,
} from '../crew/crew-branch';

/** Is a crew row, by its stored branch, one of the reader's own vans here? */
export type DistributionVanReach = (rowBranchId: string | null) => boolean;

/** The reader's own vans on this read; null — every van, none marked (the read as before). */
export const distributionVanReach = async (
  ctx: AuthContext,
  branchId: string | undefined,
): Promise<DistributionVanReach | null> => {
  const crewReader = hasPermission(ctx, 'operationsCrew.view');
  if (branchId !== undefined) {
    if (!crewReader) {
      throw new ValidationError([
        {
          field: 'query.branchId',
          code: 'OUT_OF_REACH',
          message: 'the branch is outside your reach',
        },
      ]);
    }
    await requireCrewReadable(ctx, branchId, 'query.branchId');
    const unattributed = seesUnattributed(ctx);
    return (rowBranchId) => onBranchBoard({ branchId: rowBranchId }, branchId, unattributed);
  }
  if (!crewReader || seesUnattributed(ctx) || hasPermission(ctx, 'operationsVault.view'))
    return null;
  const within = new Set(await crewReadableBranches(ctx));
  return (rowBranchId) => rowBranchId !== null && within.has(rowBranchId);
};

/**
 * The vans the read lists: with no reach, every van as read; else the reader's own in the read's
 * order, then — in that order too — the others a listed shipment is saved on (`carrying`), marked.
 */
export const vansInReach = <V extends { crewAssignmentId: string }>(
  vans: readonly V[],
  branchOf: ReadonlyMap<string, string | null>,
  carrying: ReadonlySet<string>,
  reach: DistributionVanReach | null,
): (V & { otherBranch?: true })[] => {
  if (reach === null) return [...vans];
  const own = (van: V): boolean => reach(branchOf.get(van.crewAssignmentId) ?? null);
  return [
    ...vans.filter(own),
    ...vans
      .filter((van) => !own(van) && carrying.has(van.crewAssignmentId))
      .map((van) => ({ ...van, otherBranch: true as const })),
  ];
};
