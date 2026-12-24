// A purchase order on the chain of its band (P4 plan §7.6). The band's type is stamped by each
// submission with the chain it found, and the order is decided on those until it ends or is returned,
// whatever the policy or the chain becomes since. The engine is reached through `shared/approvals.ts`
// alone.
import { PO_APPROVAL_PENDING, type ApprovalTrailDto } from '@ecms/contracts';
import { InternalError } from '../../../../shared/errors';
import { type AuthContext } from '../../../../shared/types';
import {
  approvalSubjectOf,
  approvalUnitIfFiled,
  approvalUnitOf,
  eligibleApproversOf,
  settledTrail,
  trailOnChain,
} from '../../shared/approvals';
import { barredFrom } from '../../shared/separation-of-duties';
import type { AdministrationPurchaseOrderDoc } from './purchase-order.model';

/** The type a submitted order is decided under. */
const requestTypeOf = ({ _id, approvalRequestType }: AdministrationPurchaseOrderDoc): string => {
  if (approvalRequestType !== null) return approvalRequestType;
  throw new InternalError(new Error(`purchase order ${String(_id)} waits on no band's chain`));
};

/** The order as the engine decides it, or 422 `copyMoved` when its department left its branch. */
export const purchaseOrderSubject = async (
  doc: AdministrationPurchaseOrderDoc,
): Promise<ReturnType<typeof approvalSubjectOf>> =>
  approvalSubjectOf(requestTypeOf(doc), await approvalUnitOf(doc), doc);

/**
 * The current round as this reader sees it, or null while the order holds no pin, as every draft: with
 * none the engine would read the chain as it is today and offer its holders a draft. An order that no
 * longer waits offers nobody anything; one whose department left its branch opens with no trail.
 */
export const purchaseOrderTrail = async (
  doc: AdministrationPurchaseOrderDoc,
  ctx: AuthContext,
): Promise<ApprovalTrailDto | null> => {
  if (doc.approvalWorkflowId === null) return null;
  const unit = await approvalUnitIfFiled(doc);
  if (unit === null) return null;
  const trail = await trailOnChain(approvalSubjectOf(requestTypeOf(doc), unit, doc), ctx);
  return PO_APPROVAL_PENDING[doc.status] ? trail : settledTrail(trail);
};

/**
 * Whom the order waits on now: its live rung's holders, less those its pairs keep off a decision. Nobody
 * when no rung left can be decided; null once its department left its branch, when no act on it is.
 */
export const purchaseOrderApprovers = async (
  doc: AdministrationPurchaseOrderDoc,
): Promise<string[] | null> => {
  const unit = await approvalUnitIfFiled(doc);
  if (unit === null) return null;
  return eligibleApproversOf(
    approvalSubjectOf(requestTypeOf(doc), unit, doc),
    barredFrom(doc, 'decide'),
  );
};
