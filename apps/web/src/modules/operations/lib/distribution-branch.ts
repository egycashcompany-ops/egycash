// The crew-picking screens per branch (docs/12-planning/atm-crew-board.md §17). The owner,
// 2026-12-02, asked «تلات شاشات في نقل الأموال بتختار من الطواقم («تعيين طاقم التسليم»، شاشة الشحنة،
// «توزيع المحصنات»). النهارده أي حد معاه صلاحية الطواقم بيشوف فيهم طواقم كل الفروع. تحبهم يتقسموا
// بالفرع زي اللوحة؟» and answered «يتقسموا بالفرع في نفس الشغل ده».
//
// Each screen picks ONE branch in «الفرع» exactly as «لوحة التشغيلة» does (`pickBoardBranch`, the
// server's context) and reads that branch's board and pool; the server checks every read and save
// again. These are the screens' pure parts: what a pick becomes when the branch changes, which crew
// rows a branch board answers, and which vans «توزيع المحصنات» lists for one branch.
import { type OperationsCrewBoardDto } from '@ecms/contracts';
import { type DistributionDraft } from './secured-distribution';

/**
 * «تعيين طاقم التسليم» and the shipment form: their «الفرع» changed. The crew picked was picked on
 * the branch left (or is the one saved before, of whichever branch) — it is cleared, and when there
 * was one the dialog says so (`cleared`) until the next pick.
 */
export const pickAfterBranchChange = (key: string): { key: string; cleared: boolean } => ({
  key: '',
  cleared: key !== '',
});

/**
 * The crew rows one branch's board answers (`GET /operations/crew-board?branchId=`, the server's
 * reach checked): its van rows' crews and its rows without a van. None while the board is not read.
 */
export const branchCrewIds = (
  board: Pick<OperationsCrewBoardDto, 'rows' | 'vehiclelessRows'> | undefined,
): ReadonlySet<string> | null =>
  board === undefined
    ? null
    : new Set([
        ...board.rows.flatMap((row) => (row.crew === null ? [] : [row.crew.id])),
        ...board.vehiclelessRows.map((row) => row.id),
      ]);

/**
 * «توزيع المحصنات»'s vans for one branch: the day's vans whose crew row the branch's board answers
 * (`branchIds`), in the read's order — and, after them in that order too, a van of another branch
 * (or filed under none) that a listed shipment is SAVED on: it stays, marked `otherBranch`, so
 * nothing on it vanishes or reads as on no van; it takes back only what is saved on it, as Round
 * 25's kept row does (`takesShipments`). Null `branchIds`: the screen is not split (a reader without
 * the crew grant, G-25) — every van, none marked.
 */
export const vansOfBranch = <V extends { crewAssignmentId: string }>(
  vans: readonly V[],
  rows: readonly { placedCrewAssignmentId: string | null }[],
  branchIds: ReadonlySet<string> | null,
): (V & { otherBranch?: true })[] => {
  if (branchIds === null) return [...vans];
  const carrying = new Set(rows.flatMap((row) => row.placedCrewAssignmentId ?? []));
  return [
    ...vans.filter((van) => branchIds.has(van.crewAssignmentId)),
    ...vans
      .filter((van) => !branchIds.has(van.crewAssignmentId) && carrying.has(van.crewAssignmentId))
      .map((van) => ({ ...van, otherBranch: true as const })),
  ];
};

/**
 * «توزيع المحصنات»'s «الفرع» changed: the unsaved placements onto vans it no longer lists — the
 * crews picked on the branch left — are taken back (each shipment returns to where it is saved);
 * every other move stays, a move off a van included. The same draft when nothing is dropped.
 */
export const keepPlacementsOn = (
  draft: DistributionDraft,
  listed: ReadonlySet<string>,
): DistributionDraft => {
  const kept = new Map(
    [...draft].filter(
      ([, placement]) =>
        placement.crewAssignmentId === null || listed.has(placement.crewAssignmentId),
    ),
  );
  return kept.size === draft.size ? draft : kept;
};
