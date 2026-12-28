// The daily sweep of the requests waiting on their chains (P2 plan §11.2; OD-61 A; ADR-041
// decision 3): the module's scheduled task `administration.purchaseRequestApprovals`, declared in
// the manifest. What it does with one of them, and that it only notifies, is the sweep every document
// on a chain shares (`shared/approval-sweep.ts`); here is what is the request's own.
//
// IT ASKS `currentApprovers`, NEVER `statusFor` (P2 plan §1.2 item 17): one read per request
// answers both who to remind and whether nobody is left — none on an `unstaffed` chain, and the
// A1 set among the holders of a live rung `statusFor` would read as `pending`.
//
// It sends through the notices that throw, never the swallowing ones an act's notice goes through: a
// send that failed fails the run, and the keys skip what the failed run already sent.
import { sweepApprovals } from '../../shared/approval-sweep';
import { stuckAudienceOf } from '../../shared/approval-trail';
import {
  PURCHASE_REQUEST_APPROVAL_TYPE,
  approvalSubjectOf,
  approvalUnitIfFiled,
  eligibleApproversOf,
} from '../../shared/approvals';
import { pairA1Of } from '../../shared/separation-of-duties';
import { sendReminder, sendStuck } from './purchase-request-notices';
import type { AdministrationPurchaseRequestDoc } from './purchase-request.model';
import { administrationPurchaseRequestRepository as repository } from './purchase-request.repository';

/**
 * The live rung's eligible approvers, as a decision reads them (P2.4): the engine's holders less pair A1
 * and the round's deciders. Null for a copy that left the request's branch, which gives no Unit to read
 * the chain at.
 */
const approversOf = async (doc: AdministrationPurchaseRequestDoc): Promise<string[] | null> => {
  const unit = await approvalUnitIfFiled(doc);
  if (unit === null) return null;
  return eligibleApproversOf(
    approvalSubjectOf(doc.approvalRequestType ?? PURCHASE_REQUEST_APPROVAL_TYPE, unit, doc),
    pairA1Of(doc),
  );
};

class PurchaseRequestSweeps {
  /** One run over every request waiting on its chain, at `now`: one instant, so one Cairo date. */
  async run(now: Date = new Date()): Promise<void> {
    await sweepApprovals<AdministrationPurchaseRequestDoc>(
      {
        name: 'the purchase-request sweep',
        noun: 'request',
        idField: 'purchaseRequestId',
        pageAfter: (lastId) => repository.pendingApprovalAfter(lastId),
        approversOf,
        movedMessage:
          'the department copy of a waiting purchase request no longer lies in its branch',
        remind: sendReminder,
        // The decision's stuck notice (P2.4), as it sends before its swallow: its audience chosen by the
        // rungs left, and its key the same, so a stop the decision reported today is not reported again.
        stuck: (doc, stop) =>
          sendStuck(
            doc,
            stuckAudienceOf({
              branchId: doc.branchId,
              chain: doc.approvalChainShape,
              firstUnsettled: stop.firstUnsettled,
            }),
            stop,
          ),
      },
      now,
    );
  }
}

export const purchaseRequestSweeps = new PurchaseRequestSweeps();
