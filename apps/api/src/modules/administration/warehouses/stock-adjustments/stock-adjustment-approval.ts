// A stock adjustment on its approval chain (P5 plan §7.3). Its Unit is its store's: the branch, and the
// department that the last submission read off the store and stored. A decision, a return and the record
// read what is stored, so naming another department on the store moves nothing that already waits.
//
// A STORE MAY NAME NO DEPARTMENT. Such a Unit is given here and not asked of `shared/approvals.ts`, to
// which a document without a department is one that lost it. The steps of its branch and of the company
// have their holders still; those of a department have none.
import { ADJ_APPROVAL_PENDING, type ApprovalTrailDto } from '@ecms/contracts';
import { InternalError } from '../../../../shared/errors';
import { type AuthContext } from '../../../../shared/types';
import {
  approvalSubjectOf,
  approvalUnitIfFiled,
  approvalUnitOf,
  eligibleApproversOf,
  settledTrail,
  trailOnChain,
  type ApprovalUnit,
  type FiledOn,
} from '../../shared/approvals';
import { barredFrom } from '../../shared/separation-of-duties';
import type { AdministrationStockAdjustmentDoc } from './stock-adjustment.model';

const withoutDepartment = ({ branchId }: FiledOn): ApprovalUnit => ({
  branchId: String(branchId),
  departmentId: null,
  departmentCatalogId: null,
});

/** The Unit an act needs, or 422 `copyMoved` when the department named no longer lies in the branch. */
export const stockAdjustmentUnit = async (filed: FiledOn): Promise<ApprovalUnit> =>
  filed.departmentId === null ? withoutDepartment(filed) : approvalUnitOf(filed);

/** The Unit it stands in, or null when the department named no longer lies in the branch. */
const unitIfFiled = async (filed: FiledOn): Promise<ApprovalUnit | null> =>
  filed.departmentId === null ? withoutDepartment(filed) : approvalUnitIfFiled(filed);

/** The type a submitted adjustment is decided under. */
const requestTypeOf = ({ _id, approvalRequestType }: AdministrationStockAdjustmentDoc): string => {
  if (approvalRequestType !== null) return approvalRequestType;
  throw new InternalError(new Error(`stock adjustment ${String(_id)} waits on no chain`));
};

/** The adjustment as the engine decides it, or 422 `copyMoved`. */
export const stockAdjustmentSubject = async (
  doc: AdministrationStockAdjustmentDoc,
): Promise<ReturnType<typeof approvalSubjectOf>> =>
  approvalSubjectOf(requestTypeOf(doc), await stockAdjustmentUnit(doc), doc);

/**
 * The current round as this reader sees it, or null while the adjustment holds no pin, as every draft:
 * with none the engine would read the chain as it is today and offer its holders a draft. One that no
 * longer waits offers nobody anything; one whose department left its branch opens with no trail.
 */
export const stockAdjustmentTrail = async (
  doc: AdministrationStockAdjustmentDoc,
  ctx: AuthContext,
): Promise<ApprovalTrailDto | null> => {
  if (doc.approvalWorkflowId === null) return null;
  const unit = await unitIfFiled(doc);
  if (unit === null) return null;
  const trail = await trailOnChain(approvalSubjectOf(requestTypeOf(doc), unit, doc), ctx);
  return ADJ_APPROVAL_PENDING[doc.status] ? trail : settledTrail(trail);
};

/**
 * Whom the adjustment waits on now: its live rung's holders, less those its pairs keep off a decision.
 * Nobody when no rung left can be decided; null once its department left its branch, when no act on it is.
 */
export const stockAdjustmentApprovers = async (
  doc: AdministrationStockAdjustmentDoc,
): Promise<string[] | null> => {
  const unit = await unitIfFiled(doc);
  if (unit === null) return null;
  return eligibleApproversOf(
    approvalSubjectOf(requestTypeOf(doc), unit, doc),
    barredFrom(doc, 'decide'),
  );
};
