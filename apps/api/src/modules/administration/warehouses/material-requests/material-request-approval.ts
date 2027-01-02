// A material request on its approval chain (P6 plan §7.2). Its Unit is where it was filed, for good: the
// branch, and that branch's copy of its requester's department, as a purchase request's is. A decision, a
// return, the record, the sweep and senior management's page all read it here.
import { MR_APPROVAL_PENDING, type ApprovalTrailDto } from '@ecms/contracts';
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
import { pairA1Of } from '../../shared/separation-of-duties';
import type { AdministrationMaterialRequestDoc } from './material-request.model';

/** The type a submitted request is decided under. */
export const requestTypeOf = ({
  _id,
  approvalRequestType,
}: AdministrationMaterialRequestDoc): string => {
  if (approvalRequestType !== null) return approvalRequestType;
  throw new InternalError(new Error(`material request ${String(_id)} waits on no chain`));
};

/** The request as the engine decides it, or 422 `copyMoved` once its department left its branch. */
export const materialRequestSubject = async (
  doc: AdministrationMaterialRequestDoc,
): Promise<ReturnType<typeof approvalSubjectOf>> =>
  approvalSubjectOf(requestTypeOf(doc), await approvalUnitOf(doc), doc);

/**
 * The current round as this reader sees it, or null while the request holds no pin, as every draft: with
 * none the engine would read the chain as it is today and offer its holders a draft. One that no longer
 * waits offers nobody anything; one whose department left its branch opens with no trail.
 */
export const materialRequestTrail = async (
  doc: AdministrationMaterialRequestDoc,
  ctx: AuthContext,
): Promise<ApprovalTrailDto | null> => {
  if (doc.approvalWorkflowId === null) return null;
  const unit = await approvalUnitIfFiled(doc);
  if (unit === null) return null;
  const trail = await trailOnChain(approvalSubjectOf(requestTypeOf(doc), unit, doc), ctx);
  return MR_APPROVAL_PENDING[doc.status] ? trail : settledTrail(trail);
};

/**
 * Whom the request waits on now: its live rung's holders, less whoever asked for it and whoever decided in
 * this round. Nobody when no rung left can be decided; null once its department left its branch, when no act
 * on it is.
 */
export const materialRequestApprovers = async (
  doc: AdministrationMaterialRequestDoc,
): Promise<string[] | null> => {
  const unit = await approvalUnitIfFiled(doc);
  if (unit === null) return null;
  return eligibleApproversOf(approvalSubjectOf(requestTypeOf(doc), unit, doc), pairA1Of(doc));
};
