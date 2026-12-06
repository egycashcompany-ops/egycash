// The crew-picking screens per branch (docs/12-planning/atm-crew-board.md §17). The owner,
// 2026-12-02, asked «تلات شاشات في نقل الأموال بتختار من الطواقم («تعيين طاقم التسليم»، شاشة الشحنة،
// «توزيع المحصنات»). النهارده أي حد معاه صلاحية الطواقم بيشوف فيهم طواقم كل الفروع. تحبهم يتقسموا
// بالفرع زي اللوحة؟», and answered «يتقسموا بالفرع في نفس الشغل ده».
//
// Each of those screens now reads one branch's crews (the branched board and pool, §7.5, §7.11), and
// each save that takes a crew row from them asks HERE whether the caller's crew grant reaches it —
// «لا تعتمد على إدخال branchId من الـfrontend كحقيقة أمنية»: an id the browser sends is checked
// against the caller's grants, never trusted. The fact checked is the row's STORED branch, read on
// the server; the captain is one of that row's captains (each caller proves it first: `isCaptainOf`,
// `resolveCrew`), so the row's reach is his, as the board lists him as that row's crew. The reach is
// the board's own (`crewReadableBranches`, DC-3, the top bar narrowing an organization-wide grant),
// and a row filed under no branch is an organization-wide holder's only (`seesUnattributed`, DC-6)
// — so a screen never offers what its save refuses, nor the reverse.
//
// Asked only of what a save NEWLY takes — a row the shipment's leg does not already ride, or a
// captain it does not already have on that row (then the row is asked) — the rule every crew save
// keeps (S8-7). A caller who holds no `operationsCrew.view` is not asked (null reach): no grant of
// his names the crews' branches, and the screens offer him none to pick but «توزيع المحصنات»'s,
// which he reads as before (G-25).
import { ErrorCodes, type ApiErrorDetail } from '@ecms/contracts';
import { AppError } from '../../../shared/errors';
import { hasPermission, type AuthContext } from '../../../shared/types';
import { crewReadableBranches, seesUnattributed } from '../crew/crew-branch';

/** What a crew-picking save may take: the branches the crew grant reads, and a row filed under none. */
export interface CrewPickReach {
  branchIds: ReadonlySet<string>;
  /** An organization-wide holder of `operationsCrew.view` — he alone takes a row filed under none. */
  unattributed: boolean;
}

/** The caller's reach for a crew-picking save; null for a caller without the crew grant (G-25). */
export const crewPickReach = async (ctx: AuthContext): Promise<CrewPickReach | null> => {
  if (!hasPermission(ctx, 'operationsCrew.view')) return null;
  return {
    branchIds: new Set(await crewReadableBranches(ctx)),
    unattributed: seesUnattributed(ctx),
  };
};

/** Where a row or a person stands against the reach: inside it, or why not. */
const reachOf = (
  reach: CrewPickReach,
  branchId: string | null,
): 'OTHER_BRANCH' | 'NO_BRANCH' | null =>
  branchId === null
    ? reach.unattributed
      ? null
      : 'NO_BRANCH'
    : reach.branchIds.has(branchId)
      ? null
      : 'OTHER_BRANCH';

/** The fields a save names the row and the captain under (the shipment form's are its pickup's). */
export interface CrewPickFields {
  crewAssignmentId: string;
  captainEmployeeId: string;
}
export const CREW_PICK_FIELDS: CrewPickFields = {
  crewAssignmentId: 'crewAssignmentId',
  captainEmployeeId: 'captainEmployeeId',
};

/**
 * 422 `OPERATIONS_CREW_ROW_OUT_OF_REACH` for a crew row the reach does not take — filed under a branch
 * outside it, or under none for a caller who is not organization-wide. `lead` goes first (the
 * delivery leg's doors name the shipment, as every refusal of theirs does).
 */
export const assertCrewRowInReach = (
  reach: CrewPickReach | null,
  row: { _id: unknown; branchId?: unknown },
  lead: readonly ApiErrorDetail[] = [],
  fields: CrewPickFields = CREW_PICK_FIELDS,
): void => {
  if (reach === null) return;
  // `== null`: a `.lean()` row the boot back-fill has not reached has no field at all.
  const why = reachOf(reach, row.branchId == null ? null : String(row.branchId));
  if (why === null) return;
  const id = String(row._id);
  throw new AppError(
    ErrorCodes.OPERATIONS_CREW_ROW_OUT_OF_REACH,
    422,
    why === 'NO_BRANCH'
      ? `crew row ${id} is filed under no branch — only an organization-wide crew reader takes it`
      : `crew row ${id} is filed under a branch your crew grant does not read`,
    { details: [...lead, { field: fields.crewAssignmentId, code: why, message: id }] },
  );
};

/**
 * The delivery leg's two doors («تعيين طاقم التسليم», «توزيع المحصنات»): the row a placement newly
 * takes, or newly takes a captain on — not the row and captain the leg already has. The caller has
 * proved the captain is one of `crew`'s (`isCaptainOf`), so the row's stored branch is the check: a
 * captain whom HR places elsewhere, seated on an in-reach row, is that row's crew as the board says;
 * a captain switch on another branch's row the leg already rides is refused as that row.
 */
export const assertLegCrewInReach = (
  reach: CrewPickReach | null,
  shipmentId: string,
  crew: { _id: unknown; branchId?: unknown },
  captainEmployeeId: string,
  leg: { crewAssignmentId: unknown; captainEmployeeId: unknown } | null,
): void => {
  if (reach === null) return;
  const takesNew =
    leg === null ||
    String(leg.crewAssignmentId) !== String(crew._id) ||
    String(leg.captainEmployeeId) !== captainEmployeeId;
  if (!takesNew) return;
  const lead: ApiErrorDetail[] = [{ field: 'shipmentId', code: 'SHIPMENT', message: shipmentId }];
  assertCrewRowInReach(reach, crew, lead);
};
