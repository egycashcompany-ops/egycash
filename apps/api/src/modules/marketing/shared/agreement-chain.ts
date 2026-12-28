// Where a contract or an annex stands on its approval chain (design §7.1): who it waits on, and what
// this reader may do about it.
//
// A document belongs to the whole company, so its Unit names no branch and no department: a chain that
// an administrator writes for one of them never applies to it.
import { type ApprovalTrailDto, type MarketingDecisionRefusal } from '@ecms/contracts';
import { Types } from 'mongoose';
import {
  approvalService,
  pinOf,
  type ApprovalSubject,
  type Unit,
} from '../../../platform/approvals';
import {
  approvalSubjectOf,
  eligibleAmong,
  settledTrail,
} from '../../../platform/approval-subjects';
import { type AuthContext } from '../../../shared/types';
import { type AgreementDoc } from './agreement';
import { chainMissingRefusal } from './refusals';

const WHOLE_COMPANY: Unit = { branchId: null, departmentCatalogId: null, departmentId: null };

export const subjectOf = (requestType: string, document: AgreementDoc): ApprovalSubject =>
  approvalSubjectOf(requestType, WHOLE_COMPANY, document);

/** Those the document's own rules keep from deciding it: whoever submitted it. */
const barredFrom = (document: Pick<AgreementDoc, 'submittedByUserId'>): string[] =>
  document.submittedByUserId === null ? [] : [String(document.submittedByUserId)];

/**
 * Why this person decides no step of the current round, or null. Two people approve a contract: whoever
 * submitted it is neither, and nobody is both, in another's place included.
 */
export const barredReason = (
  document: AgreementDoc,
  userId: string,
): MarketingDecisionRefusal | null => {
  if (barredFrom(document).includes(userId)) return 'ownSubmission';
  const decided = document.approvalSteps.some((entry) => String(entry.deciderUserId) === userId);
  return decided ? 'decidedAnotherStep' : null;
};

/** The trail as this reader sees it; null while the document waits on no chain and never settled one. */
export const agreementTrail = async (
  requestType: string,
  document: AgreementDoc,
  ctx: AuthContext,
): Promise<ApprovalTrailDto | null> => {
  if (document.approvalWorkflowId === null) return null;
  const trail = await approvalService.trailFor(subjectOf(requestType, document), ctx);
  if (document.status !== 'underApproval') return settledTrail(trail);
  return barredReason(document, ctx.userId) === null
    ? trail
    : {
        ...trail,
        viewerMayDecide: false,
        viewerStep: null,
        viewerCovers: [],
        viewerMayOverride: false,
      };
};

/** Who may decide the step the document waits on. */
export const awaitedApprovers = async (
  requestType: string,
  document: AgreementDoc,
): Promise<string[]> => {
  const subject = subjectOf(requestType, document);
  return eligibleAmong(
    await approvalService.currentApprovers(subject),
    subject.decisions,
    barredFrom(document),
  );
};

/**
 * What a submission pins. The engine steps over a step nobody stands on, and a contract would then pass
 * with one approval in place of two: so every step must have somebody, and the first somebody beside
 * whoever submits.
 */
export const chainForSubmission = async (
  requestType: string,
  submittedBy: string,
): Promise<Pick<AgreementDoc, 'approvalWorkflowId' | 'approvalChainShape'>> => {
  const chain = await approvalService.chainFor(requestType, WHOLE_COMPANY);
  const pin = pinOf(chain);
  if (pin === null) throw chainMissingRefusal(null, 'noChain');
  const empty = chain.steps.findIndex((step) => !step.staffed);
  if (empty >= 0) throw chainMissingRefusal(empty, 'emptyStep');
  const first = await approvalService.currentApprovers({
    ...approvalSubjectOf(requestType, WHOLE_COMPANY, { approvalSteps: [] }),
    pin,
  });
  if (first.every((id) => id === submittedBy)) throw chainMissingRefusal(0, 'onlySubmitter');
  return {
    approvalWorkflowId: new Types.ObjectId(pin.workflowId),
    approvalChainShape: [...pin.steps],
  };
};
