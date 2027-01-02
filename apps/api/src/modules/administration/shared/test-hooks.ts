// Interleaving points for the race tests (P2 plan §12.2; design §5.16 spec 15), written after
// ATM's (`modules/atm/settlements/shared/test-hooks.ts`): a test registers a callback at one named
// point, the service runs it ONCE when it gets there — after its checks and the engine's answer,
// before the conditional write that depends on them — and the callback lands another act in
// between, so each interleaving the suite asserts is deterministic. In production nothing is
// registered and every point does nothing.
//
// Each point sits outside any transaction, so the act the callback lands never waits on a lock the
// paused one holds: a request's decision and its return, a close of bidding, an order's issue and its
// print, a stock adjustment's return and its cancel, the cancel of a material request's draft, a goods
// receipt's or a stock issue's print, and a signed copy's link are one conditional write each, as is an
// adjustment's decision that posts nothing; and the cancel of what is left of a request, an order's
// submission, decision, return, cancel and short-close and the cancel of what is left of it, an RFQ's award
// and cancel, a quotation's recording and withdrawal and its file's replacement, an adjustment's submission
// and the decision that posts it, a material request's submission, its cancel once it was submitted and the
// cancel of what is left of it, and the posting of an opening balance, of a goods receipt, of a supplier
// return, of a stock issue and of a stock return stop before they open theirs (P3 plan §1.4 item 13).
// One point is before no write: the integrity report's stands between its two reads of the stock, where a
// posting that lands looks like a difference (P5 plan §7.15).
export type AdministrationHookPoint =
  | 'purchaseRequest.decide.beforeWrite'
  | 'purchaseRequest.return.beforeWrite'
  | 'purchaseRequest.cancelRemainder.beforeWrite'
  | 'purchaseOrder.submit.beforeWrite'
  | 'purchaseOrder.decide.beforeWrite'
  | 'purchaseOrder.return.beforeWrite'
  | 'purchaseOrder.issue.beforeWrite'
  | 'purchaseOrder.print.beforeWrite'
  | 'purchaseOrder.signedCopy.beforeWrite'
  | 'purchaseOrder.cancel.beforeWrite'
  | 'purchaseOrder.close.beforeWrite'
  | 'purchaseOrder.cancelRemainder.beforeWrite'
  | 'rfq.closeBidding.beforeWrite'
  | 'rfq.cancel.beforeWrite'
  | 'rfq.award.beforeWrite'
  | 'rfq.signedCopy.beforeWrite'
  | 'quotation.record.beforeWrite'
  | 'quotation.withdraw.beforeWrite'
  | 'quotation.replaceFile.beforeWrite'
  | 'stockAdjustment.submit.beforeWrite'
  | 'stockAdjustment.decide.beforeWrite'
  | 'stockAdjustment.return.beforeWrite'
  | 'stockAdjustment.signedCopy.beforeWrite'
  | 'stockAdjustment.cancel.beforeWrite'
  | 'materialRequest.submit.beforeWrite'
  | 'materialRequest.decide.beforeWrite'
  | 'materialRequest.return.beforeWrite'
  | 'materialRequest.cancel.beforeWrite'
  | 'materialRequest.cancelRemainder.beforeWrite'
  | 'openingBalance.post.beforeWrite'
  | 'goodsReceipt.post.beforeWrite'
  | 'goodsReceipt.print.beforeWrite'
  | 'goodsReceipt.signedCopy.beforeWrite'
  | 'supplierReturn.post.beforeWrite'
  | 'supplierReturn.signedCopy.beforeWrite'
  | 'stockIssue.post.beforeWrite'
  | 'stockIssue.print.beforeWrite'
  | 'stockIssue.signedCopy.beforeWrite'
  | 'stockReturn.post.beforeWrite'
  | 'stockReturn.signedCopy.beforeWrite'
  | 'stockIntegrity.balances.betweenReads';

const hooks = new Map<AdministrationHookPoint, () => Promise<void>>();

export const setAdministrationHookForTests = (
  point: AdministrationHookPoint,
  hook: (() => Promise<void>) | null,
): void => {
  if (hook === null) hooks.delete(point);
  else hooks.set(point, hook);
};

/** Runs the point's callback once, if any, and forgets it (a nested call never re-enters it). */
export const runAdministrationHook = async (point: AdministrationHookPoint): Promise<void> => {
  const hook = hooks.get(point);
  if (hook === undefined) return;
  hooks.delete(point);
  await hook();
};
