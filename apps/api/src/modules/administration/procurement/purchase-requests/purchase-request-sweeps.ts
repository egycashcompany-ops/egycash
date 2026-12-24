// The daily sweep of the requests waiting on their chains (P2 plan §11.2; OD-61 A; ADR-041
// decision 3): the module's scheduled task `administration.purchaseRequestApprovals`, declared in
// the manifest. For each request in `pendingApproval` it reads the live rung's eligible approvers
// — the engine's holders less pair A1 and the round's deciders, as a decision reads them (P2.4) —
// and either reminds them, once the wait has crossed a Cairo day, or, with none, reports the
// request stuck to the audience the rungs left choose, through the decision's own stuck notice.
//
// IT ONLY NOTIFIES. No request is written and no audit row is recorded: a sweep that only notifies
// writes nothing (design §10.1), so it needs no marks of its own either (design §18.1 note A10).
// What keeps it from telling anybody twice is each notice's idempotency key —
// `<template>:<request>:<first unsettled rung>:<Cairo date>` — so a rerun that day, a retry of a
// failed run, or the decision's stuck notice earlier that day on the same rung sends nothing
// again, while a request that moved on and stopped at another rung is reported again.
//
// IT ASKS `currentApprovers`, NEVER `statusFor` (P2 plan §1.2 item 17): one read per request
// answers both who to remind and whether nobody is left — none on an `unstaffed` chain, and the
// A1 set among the holders of a live rung `statusFor` would read as `pending`.
//
// IT ACTS FOR NOBODY. The read is unscoped and pages by `_id`, in the loop the module's sweeps share
// (`shared/daily-sweep.ts`, P3.8). One request the sweep cannot read the approvers of, or notify, is
// passed over, and the run fails once it has swept the rest, so the scheduler records it and
// retries (`retry` keeps its default), and the keys skip what the failed run already sent. So it
// sends through the notices that throw, never the swallowing ones an act's notice goes through: a
// send that failed fails the run too.
import { logger } from '../../../../infrastructure/logging/logger';
import { PENDING_APPROVAL_PAGE } from '../../shared/approval-host';
import { remindsOn, stuckAudienceOf } from '../../shared/approval-trail';
import {
  PURCHASE_REQUEST_APPROVAL_TYPE,
  approvalSubjectOf,
  approvalUnitIfFiled,
  eligibleApproversOf,
  firstUnsettledRung,
} from '../../shared/approvals';
import { cairoYmd } from '../../shared/cairo-day';
import { runDailySweep } from '../../shared/daily-sweep';
import { pairA1Of } from '../../shared/separation-of-duties';
import { sendReminder, sendStuck } from './purchase-request-notices';
import type { AdministrationPurchaseRequestDoc } from './purchase-request.model';
import { administrationPurchaseRequestRepository as repository } from './purchase-request.repository';

/** What one request's sweep did: whom it told, or why nobody. */
type Swept = 'reminded' | 'stuck' | 'notDue' | 'copyMoved';

class PurchaseRequestSweeps {
  /**
   * One run over every request waiting on its chain, at `now` — one instant, so every notice of a
   * run carries the same Cairo date, whenever its last page is read.
   */
  async run(now: Date = new Date()): Promise<void> {
    const today = cairoYmd(now);
    await runDailySweep<AdministrationPurchaseRequestDoc, Swept>({
      name: 'the purchase-request sweep',
      noun: 'request',
      idField: 'purchaseRequestId',
      counts: { reminded: 0, stuck: 0, notDue: 0, copyMoved: 0 },
      pageSize: PENDING_APPROVAL_PAGE,
      pageAfter: (lastId) => repository.pendingApprovalAfter(lastId),
      sweep: (doc) => this.sweep(doc, today),
    });
  }

  /** One request: its approvers reminded, or, with none, the stuck notice — or nothing. */
  private async sweep(doc: AdministrationPurchaseRequestDoc, today: string): Promise<Swept> {
    // A copy that left the request's branch gives no Unit to read the chain at, and every act on
    // the request is refused `copyMoved` until an operator's fix (design §7.6): nobody to tell.
    const unit = await approvalUnitIfFiled(doc);
    if (unit === null) {
      logger.warn(
        { module: 'administration', purchaseRequestId: String(doc._id) },
        'the department copy of a waiting purchase request no longer lies in its branch',
      );
      return 'copyMoved';
    }
    const approvers = await eligibleApproversOf(
      approvalSubjectOf(doc.approvalRequestType ?? PURCHASE_REQUEST_APPROVAL_TYPE, unit, doc),
      pairA1Of(doc),
    );
    const firstUnsettled = firstUnsettledRung(doc.approvalSteps);
    const stop = { firstUnsettled, cairoDay: today };
    if (approvers.length > 0) {
      if (!remindsOn(doc, today)) return 'notDue';
      await sendReminder(doc, approvers, stop);
      return 'reminded';
    }
    // The decision's stuck notice (P2.4), as it sends before its swallow: its audience chosen by the
    // rungs left, and its key the same, so a stop the decision reported today is not reported again.
    await sendStuck(
      doc,
      stuckAudienceOf({ branchId: doc.branchId, chain: doc.approvalChainShape, firstUnsettled }),
      stop,
    );
    return 'stuck';
  }
}

export const purchaseRequestSweeps = new PurchaseRequestSweeps();
