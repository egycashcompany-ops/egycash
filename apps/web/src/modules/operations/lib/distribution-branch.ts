// The crew-picking screens per branch (docs/12-planning/atm-crew-board.md §17). The owner,
// 2026-12-02, asked «تلات شاشات في نقل الأموال بتختار من الطواقم («تعيين طاقم التسليم»، شاشة الشحنة،
// «توزيع المحصنات»). النهارده أي حد معاه صلاحية الطواقم بيشوف فيهم طواقم كل الفروع. تحبهم يتقسموا
// بالفرع زي اللوحة؟» and answered «يتقسموا بالفرع في نفس الشغل ده».
//
// Each screen picks ONE branch in «الفرع» exactly as «لوحة التشغيلة» does (`pickBoardBranch`, the
// server's context) and reads that branch's crews — the dialogs its board and pool, «توزيع
// المحصنات» its own read for the branch (CP-3: the server answers the branch's vans, and marks
// another branch's a saved محصنة rides); the server checks every read and save again. These are
// the screens' pure parts: what a pick becomes when the branch changes, and what «توزيع المحصنات»
// takes back.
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
