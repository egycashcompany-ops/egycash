// The stock's realtime signal (P5 plan §10.1): one topic for the balances and the movements, which no
// audit row announces, since a movement is the record itself. Each posting sends it after its commit,
// once for each branch whose stock moved (`StockPosted.branches`).
import { publishAuditedChange } from '../../../../platform/realtime';

/** What a store holds has changed in `branchId`. It names no record, so the branch stands for one. */
export const signalStock = (branchId: string): void => {
  publishAuditedChange({
    // A LITERAL pair, so the realtime registry's scan can classify it.
    entityRef: { moduleId: 'administration', entityType: 'stock', entityId: branchId },
    action: 'update',
    at: new Date().toISOString(),
    branchId,
  });
};
