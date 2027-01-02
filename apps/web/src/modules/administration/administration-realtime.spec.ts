// The module's realtime rows, proven against its query keys (ADR-029, design §9.4): a signal must
// reach exactly what the module's own writes re-read, so a supplier or a category signal refetches
// the supplier screens — their rows and records name the categories each supplier supplies — and a
// unit signal does not, since no supplier names a unit (P1b.W). The category writes themselves say
// the same thing locally, so a reader with realtime down still sees a category's new name.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ErrorCodes } from '@ecms/contracts';
import { INVALIDATION_REGISTRY, keysForTopic } from '../../platform/realtime/invalidation-registry';
import {
  administrationKeys,
  awaitingDecisionKey,
  awaitingSourcingKey,
  goodsReceiptKey,
  goodsReceiptListKey,
  materialRequestKey,
  materialRequestListKey,
  materialRequestsAwaitingDecisionKey,
  openingBalanceKey,
  openingBalanceListKey,
  orderGoodsReceiptsKey,
  procurementPolicyKey,
  purchaseOrdersAwaitingDecisionKey,
  purchaseRequestKey,
  purchaseRequestListKey,
  purchaseRequestSummaryKey,
  receivableKey,
  requestStockIssuesKey,
  returnableLinesKey,
  rfqComparisonKey,
  rfqKey,
  rfqListKey,
  rfqQuotationsKey,
  stockAdjustmentKey,
  stockAdjustmentListKey,
  stockAdjustmentsAwaitingDecisionKey,
  stockIssueKey,
  stockIssueListKey,
  stockReturnKey,
  stockReturnListKey,
  supplierKey,
  supplierListKey,
  supplierReturnKey,
  supplierReturnListKey,
} from './api/administration-keys';
import { CATALOG_SUBTREES, ITEM_SUBTREES } from './api/catalog-queries';
import {
  GOODS_RECEIPT_ACT_REREADS,
  GOODS_RECEIPT_PRINT_REREADS,
  GOODS_RECEIPT_SIGNED_COPY_REREADS,
} from './api/goods-receipts-queries';
import { MATERIAL_REQUEST_SUBTREES } from './api/material-requests-queries';
import { PROCUREMENT_POLICY_SUBTREES } from './api/procurement-policy-queries';
import {
  PURCHASE_ORDER_ACT_REREADS,
  PURCHASE_ORDER_JUDGED_REREADS,
  PURCHASE_ORDER_PRINT_REREADS,
  PURCHASE_ORDER_SIGNED_COPY_REREADS,
  PURCHASE_ORDER_SUBTREES,
} from './api/purchase-orders-queries';
import {
  STOCK_ADJUSTMENT_ACT_REREADS,
  STOCK_ADJUSTMENT_SIGNED_COPY_REREADS,
} from './api/stock-adjustments-queries';
import { STOCK_ISSUE_SUBTREES } from './api/stock-issues-queries';
import { STOCK_RETURN_SUBTREES } from './api/stock-returns-queries';
import {
  SUPPLIER_RETURN_ACT_REREADS,
  SUPPLIER_RETURN_SIGNED_COPY_REREADS,
} from './api/supplier-returns-queries';
import { WAREHOUSE_SUBTREES } from './api/warehouses-queries';

const HERE = dirname(fileURLToPath(import.meta.url));
const CATALOG_QUERIES = readFileSync(join(HERE, 'api/catalog-queries.ts'), 'utf8');
const REQUEST_QUERIES = readFileSync(join(HERE, 'api/purchase-requests-queries.ts'), 'utf8');
const RFQ_QUERIES = readFileSync(join(HERE, 'api/rfqs-queries.ts'), 'utf8');
const POLICY_QUERIES = readFileSync(join(HERE, 'api/procurement-policy-queries.ts'), 'utf8');
const ORDER_QUERIES = readFileSync(join(HERE, 'api/purchase-orders-queries.ts'), 'utf8');
const ADJUSTMENT_QUERIES = readFileSync(join(HERE, 'api/stock-adjustments-queries.ts'), 'utf8');
const RECEIPT_QUERIES = readFileSync(join(HERE, 'api/goods-receipts-queries.ts'), 'utf8');
const MATERIAL_QUERIES = readFileSync(join(HERE, 'api/material-requests-queries.ts'), 'utf8');
const ISSUE_QUERIES = readFileSync(join(HERE, 'api/stock-issues-queries.ts'), 'utf8');
const RETURN_QUERIES = readFileSync(join(HERE, 'api/supplier-returns-queries.ts'), 'utf8');

/** The subtrees a write hook hands `useAdministrationWrite`, by the constant it names. */
const subtreesOf = (hook: string): string => {
  const at = CATALOG_QUERIES.indexOf(`export const ${hook} = () =>`);
  expect(at, hook).toBeGreaterThan(-1);
  const body = CATALOG_QUERIES.slice(at, CATALOG_QUERIES.indexOf(');\n', at));
  return /\b([A-Z_]+_SUBTREES)\b/u.exec(body)?.[1] ?? '';
};

describe('the supplier screens’ realtime rows', () => {
  const suppliers = [...administrationKeys.suppliers];

  it('refetch on a supplier or a category signal, never on a unit signal', () => {
    expect(keysForTopic('administration.supplier')).toContainEqual(suppliers);
    expect(keysForTopic('administration.itemCategory')).toContainEqual(suppliers);
    expect(keysForTopic('administration.catalogItem')).not.toContainEqual(suppliers);
  });

  it('reach the register and every record — both keys sit under the suppliers prefix', () => {
    expect(supplierListKey({ page: 1 }).slice(0, 2)).toEqual(suppliers);
    expect(supplierKey('s-1').slice(0, 2)).toEqual(suppliers);
  });

  it('say what the category writes say: a category write re-reads the suppliers too, a unit write does not', () => {
    expect(CATALOG_QUERIES).toMatch(
      /const CATEGORY_SUBTREES = \[\s*administrationKeys\.catalogs,\s*administrationKeys\.items,\s*administrationKeys\.suppliers,?\s*\] as const;/u,
    );
    expect(subtreesOf('useCreateCategory')).toBe('CATEGORY_SUBTREES');
    expect(subtreesOf('useUpdateCategory')).toBe('CATEGORY_SUBTREES');
    expect(subtreesOf('useCreateUnit')).toBe('CATALOG_SUBTREES');
    expect(subtreesOf('useUpdateUnit')).toBe('CATALOG_SUBTREES');
    expect(CATALOG_QUERIES).toMatch(
      /const CATALOG_SUBTREES = \[\s*administrationKeys\.catalogs,\s*administrationKeys\.items,\s*administrationKeys\.stock,?\s*\] as const;/u,
    );
  });
});

// P3.5: the policy's topic moves its own page (P3 plan §10), P3.W3's; and from P3.W2 the RFQs, whose
// comparison shows how many quotations the policy's bands ask for.
describe('the procurement policy’s realtime row', () => {
  const policy = [...administrationKeys.procurementPolicy];

  it('refetches the policy and the RFQs on its own signal, and the policy on no other of the module’s', () => {
    expect(keysForTopic('administration.procurementPolicy')).toEqual([
      policy,
      [...administrationKeys.rfqs],
    ]);
    const others = Object.keys(INVALIDATION_REGISTRY).filter(
      (topic) =>
        topic.startsWith('administration.') && topic !== 'administration.procurementPolicy',
    );
    expect(others.length).toBeGreaterThan(5);
    for (const topic of others) expect(keysForTopic(topic), topic).not.toContainEqual(policy);
  });

  it('reaches the one read both cards of the page draw (P3.W3)', () => {
    expect(procurementPolicyKey().slice(0, 2)).toEqual(policy);
  });

  it('is moved by a chain set for a band too, and by the return to the tab where that signal is not sent (P4 plan §6.4)', () => {
    // The platform sends it to the holders of `approval.configure`, who are few.
    expect(keysForTopic('platform.approvalWorkflow')).toContainEqual(policy);
    const at = POLICY_QUERIES.indexOf('export const useProcurementPolicy = ');
    const read = POLICY_QUERIES.slice(at, POLICY_QUERIES.indexOf('});\n', at));
    expect(read).toContain('refetchOnWindowFocus: true');
  });

  it('says what the signal says: the bands’ save and the signatories’ re-read the policy and the RFQs (P3.W3, P3.W2)', () => {
    const hooks = [
      ...POLICY_QUERIES.matchAll(/export const (use[A-Za-z]+) = \(\) =>\n\s*useAdm/gu),
    ].map((m) => m[1] as string);
    expect(hooks).toEqual(['useUpdateProcurementPolicy', 'useSaveSignatories']);
    for (const hook of hooks) {
      const at = POLICY_QUERIES.indexOf(`export const ${hook} = () =>`);
      const body = POLICY_QUERIES.slice(at, POLICY_QUERIES.indexOf(');\n', at));
      expect(body, hook).toContain('PROCUREMENT_POLICY_SUBTREES');
      // The bands' stale refusal re-reads by the default; the signatories' save has no version.
      expect(body, hook).not.toContain('_REREADS');
    }
    expect(PROCUREMENT_POLICY_SUBTREES.map((key) => [...key])).toEqual(
      keysForTopic('administration.procurementPolicy'),
    );
  });
});

// P3.2: the RFQ topic, and the two subtrees it moves (P3 plan §10): its own, the RFQ screens' (P3.W1),
// and the purchase requests', whose awaiting-sourcing queue shows the RFQs citing each line.
describe('the RFQ’s realtime row', () => {
  const rfqs = [...administrationKeys.rfqs];

  it('refetches the RFQs and the queue’s hints on the RFQ’s signal', () => {
    expect(keysForTopic('administration.rfq')).toEqual([
      rfqs,
      [...administrationKeys.purchaseRequests],
    ]);
  });

  // P3.4: a quotation is read under its RFQ, whose version its acts raise and whose cancel settles it.
  it('is what a quotation’s signal refetches too', () => {
    expect(keysForTopic('administration.quotation')).toEqual(keysForTopic('administration.rfq'));
  });

  it('is reached by a supplier’s signal, since an RFQ names whom it invites, by the policy’s, and by no topic but these', () => {
    expect(keysForTopic('administration.supplier')).toContainEqual(rfqs);
    expect(keysForTopic('administration.procurementPolicy')).toContainEqual(rfqs);
    for (const topic of [
      'administration.item',
      'administration.catalogItem',
      'administration.itemCategory',
      'administration.purchaseRequest',
    ]) {
      expect(keysForTopic(topic), topic).not.toContainEqual(rfqs);
    }
  });

  it('reaches the register, every record with its quotations, and the queue (P3.W1, P3.W2)', () => {
    expect(rfqListKey({ page: 1 }).slice(0, 2)).toEqual(rfqs);
    expect(rfqKey('rfq-1').slice(0, 2)).toEqual(rfqs);
    // Its quotations and their comparison (P3.W2): any act on it can move them.
    expect(rfqQuotationsKey('rfq-1').slice(0, 2)).toEqual(rfqs);
    expect(rfqComparisonKey('rfq-1').slice(0, 2)).toEqual(rfqs);
    expect(awaitingSourcingKey({ page: 1 }).slice(0, 2)).toEqual([
      ...administrationKeys.purchaseRequests,
    ]);
  });

  it('says what the signal says: every RFQ write re-reads both subtrees (P3.W1)', () => {
    const hooks = [...RFQ_QUERIES.matchAll(/export const (use[A-Za-z]+) = \(\) =>/gu)].map(
      (m) => m[1] as string,
    );
    expect(hooks).toEqual([
      'useCreateRfq',
      'useUpdateRfq',
      'useIssueRfq',
      'useCloseRfqBidding',
      'useCancelRfq',
      // The quotations, the award and its signed copy (P3.W2).
      'useUploadQuotationFile',
      'useRecordQuotation',
      'useUpdateQuotation',
      'useReplaceQuotationFile',
      'useWithdrawQuotation',
      'useAwardRfq',
      'useFileRfqSignedCopy',
      'useRemoveRfqSignedCopy',
    ]);
    const bodyOf = (hook: string): string => {
      const at = RFQ_QUERIES.indexOf(`export const ${hook} = () =>`);
      return RFQ_QUERIES.slice(at, RFQ_QUERIES.indexOf(');\n', at));
    };
    // Which failures re-read them too: a create's say the queue moved, or that it may have been
    // stored (`createRfqCallbacks`, run in administration-keys.spec.ts); an act's say the RFQ did;
    // and an edit's stale one is the default.
    expect(RFQ_QUERIES).toMatch(
      /export const useCreateRfq = \(\) => \{[^}]*\.\.\.createRfqCallbacks\(qc\),\s+\}\);/u,
    );
    // The recording's, the award's and the signed copy's have callbacks of their own too, run in the
    // same spec. An upload
    // writes nothing a screen shows: only its refusal by an RFQ that moved on re-reads anything.
    const wholeOf = (hook: string): string => {
      const at = RFQ_QUERIES.indexOf(`export const ${hook} = () =>`);
      return RFQ_QUERIES.slice(at, RFQ_QUERIES.indexOf('\n};\n', at));
    };
    for (const [hook, callbacks] of [
      ['useRecordQuotation', 'recordQuotationCallbacks'],
      ['useAwardRfq', 'awardRfqCallbacks'],
      ['useFileRfqSignedCopy', 'rfqSignedCopyCallbacks'],
      ['useRemoveRfqSignedCopy', 'rfqSignedCopyCallbacks'],
    ] as const) {
      expect(wholeOf(hook), hook).toContain(`...${callbacks}(qc)`);
    }
    expect(wholeOf('useUploadQuotationFile')).not.toContain('onSuccess');
    expect(wholeOf('useUploadQuotationFile')).toMatch(
      /onError: writeCallbacks\(qc, RFQ_SUBTREES, \[ErrorCodes\.ADMINISTRATION_INVALID_TRANSITION\]\)\s*\.onError/u,
    );
    const own = [
      'useCreateRfq',
      'useUploadQuotationFile',
      'useRecordQuotation',
      'useAwardRfq',
      'useFileRfqSignedCopy',
      'useRemoveRfqSignedCopy',
    ];
    for (const hook of hooks.filter((one) => !own.includes(one))) {
      expect(bodyOf(hook), hook).toContain('RFQ_SUBTREES');
    }
    expect(bodyOf('useUpdateRfq')).not.toContain('_REREADS');
    for (const [rereads, acting] of [
      [
        'RFQ_ACT_REREADS',
        [
          'useIssueRfq',
          'useCloseRfqBidding',
          'useCancelRfq',
          'useUpdateQuotation',
          'useWithdrawQuotation',
        ],
      ],
      ['RFQ_JUDGED_REREADS', ['useReplaceQuotationFile']],
    ] as const) {
      for (const hook of acting) expect(bodyOf(hook), hook).toContain(rereads);
    }
    expect(RFQ_QUERIES).toMatch(
      /const RFQ_SUBTREES = \[administrationKeys\.rfqs, administrationKeys\.purchaseRequests\] as const;/u,
    );
    // Nothing is written when the response time comes, so the open record asks by itself: then, or
    // on the reader's return to a tab that was hidden, which asks for nothing meanwhile. Nor is
    // anything when the signed copy's scan answers (P3.W2), so it asks on the scan's own wait first.
    const record = RFQ_QUERIES.slice(RFQ_QUERIES.indexOf('export const useRfq = '));
    expect(record).toContain(
      'return scanDelay(query, copy ? [copy] : [], now) || dueRecheckDelay(query.state.data, now);',
    );
    expect(record).toContain('refetchIntervalInBackground: false');
    expect(record).toMatch(/refetchOnWindowFocus: \(query\) => dueCameUnread\(/u);
  });
});

// P4.4: the order topic (P4 plan §10.1), read by the order's screens (P4.W1).
describe('the purchase order’s realtime row', () => {
  const orders = [...administrationKeys.purchaseOrders];

  it('refetches what an order’s own acts re-read, each of them again when the order moved on', () => {
    expect(PURCHASE_ORDER_SUBTREES).toEqual(keysForTopic('administration.purchaseOrder'));
    // A press refused because the order moved, or no longer allows it, shows where it stands.
    expect(PURCHASE_ORDER_ACT_REREADS).toEqual([
      ErrorCodes.STALE_DOCUMENT,
      // A decision somebody else settled first (P4.W3).
      ErrorCodes.ADMINISTRATION_APPROVAL_NOT_PENDING,
      ErrorCodes.ADMINISTRATION_INVALID_TRANSITION,
    ]);
    const hooks = ORDER_QUERIES.match(/export const use\w+ = \(\) =>\s*useAdministrationWrite\(/gu);
    expect(hooks).toHaveLength(1);
    expect(
      ORDER_QUERIES.match(/PURCHASE_ORDER_SUBTREES,\s*PURCHASE_ORDER_ACT_REREADS\)/gu),
    ).toHaveLength(1);
    // What is judged again at every save is refused with no version moved, too: what is left was taken,
    // or a warehouse, an item or the supplier retired. The edit goes by it, and so do the create and
    // the submission, whose own callbacks re-read when no answer came as well (P4.W2).
    expect(PURCHASE_ORDER_JUDGED_REREADS).toEqual([
      ...PURCHASE_ORDER_ACT_REREADS,
      ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
      ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE,
    ]);
    expect(
      ORDER_QUERIES.match(/PURCHASE_ORDER_SUBTREES,\s*PURCHASE_ORDER_JUDGED_REREADS/gu),
    ).toHaveLength(2);
    expect(ORDER_QUERIES).toContain('...createPurchaseOrderCallbacks(qc),');
    expect(ORDER_QUERIES).toContain('...submitPurchaseOrderCallbacks(qc),');
    // The decision and the return (P4.W3) and the issue (P4.W4); the cancel and the short-close, which a
    // receipt can refuse (P5.W5b); then the cancel of a part.
    expect(ORDER_QUERIES.match(/\.\.\.actPurchaseOrderCallbacks\(qc\),/gu)).toHaveLength(3);
    expect(ORDER_QUERIES.match(/\.\.\.endPurchaseOrderCallbacks\(qc\),/gu)).toHaveLength(2);
    expect(ORDER_QUERIES).toContain('...cancelPurchaseOrderRemainderCallbacks(qc),');
  });

  it('refetches the same after a signed copy filed or taken off, and after a print (P4.W4)', () => {
    // Another reader may have taken the copy off already.
    expect(PURCHASE_ORDER_SIGNED_COPY_REREADS).toEqual([
      ...PURCHASE_ORDER_ACT_REREADS,
      ErrorCodes.NOT_FOUND,
    ]);
    expect(ORDER_QUERIES.match(/\.\.\.purchaseOrderSignedCopyCallbacks\(qc\),/gu)).toHaveLength(2);
    // A print goes by no version: what refuses it says that the record is behind. A paper is counted,
    // and the count reaches no holder of `.approve` alone but by the print's own re-read.
    expect(PURCHASE_ORDER_PRINT_REREADS).toEqual([
      ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
      ErrorCodes.FORBIDDEN,
      ErrorCodes.NOT_FOUND,
    ]);
    expect(ORDER_QUERIES.match(/\.\.\.printPurchaseOrderCallbacks\(qc\),/gu)).toHaveLength(1);
    for (const rereads of ['SIGNED_COPY', 'PRINT']) {
      expect(ORDER_QUERIES, rereads).toContain(
        `orMaybeStored(writeCallbacks(qc, PURCHASE_ORDER_SUBTREES, PURCHASE_ORDER_${rereads}_REREADS))`,
      );
    }
  });

  it('is joined by no reader of `.approve` alone, so what they decide is read again on the return to the tab', () => {
    expect(purchaseOrdersAwaitingDecisionKey({ page: 1 }).slice(0, 2)).toEqual(orders);
    for (const read of ['usePurchaseOrdersAwaitingDecision', 'usePurchaseOrder']) {
      const at = ORDER_QUERIES.indexOf(`export const ${read} = (`);
      expect(at, read).toBeGreaterThan(-1);
      expect(ORDER_QUERIES.slice(at, ORDER_QUERIES.indexOf('\n  });', at)), read).toContain(
        'refetchOnWindowFocus: true',
      );
    }
  });

  it('refetches the orders, the requests they buy for, their RFQ’s record, what the stock says is on order, what a receipt says is still to come and what waits on senior management on the order’s signal', () => {
    expect(keysForTopic('administration.purchaseOrder')).toEqual([
      orders,
      [...administrationKeys.purchaseRequests],
      [...administrationKeys.rfqs],
      [...administrationKeys.stock],
      // A draft receipt's record says what its order still awaits (P5.6).
      [...administrationKeys.goodsReceipts],
      // The subtree `useExecutiveDecisions` reads under (P4.8).
      ['executive', 'decisions'],
    ]);
  });

  it('is reached by a supplier’s signal, since an order names its supplier, by a receipt’s, since its record says what stands on it, by a return’s, since its lines may bring again what went back, and by no other topic', () => {
    const reaching = Object.keys(INVALIDATION_REGISTRY).filter((topic) =>
      keysForTopic(topic).some((key) => JSON.stringify(key) === JSON.stringify(orders)),
    );
    expect(reaching.sort()).toEqual([
      'administration.goodsReceipt',
      'administration.purchaseOrder',
      'administration.supplier',
      'administration.supplierReturn',
    ]);
  });
});

// P5.2: the stock topic (P5 plan §10.1), which each posting sends for the branch whose stock it moved.
// Both lists read under it: what each store holds, and the movements that made it so (P5.W1a). So do the
// item's card and the store's (P5.W6b). The integrity report does not: it reads the whole ledger, and only
// a press runs it.
describe('the stock’s realtime row', () => {
  const stock = [...administrationKeys.stock];

  it('refetches the stock alone on its own signal: a document’s own topic moves the document', () => {
    expect(keysForTopic('administration.stock')).toEqual([stock]);
  });

  it('is reached by what its rows name — the item, its unit, the store — by an order, for what is still to come, and by nothing else', () => {
    const reaching = Object.keys(INVALIDATION_REGISTRY).filter((topic) =>
      keysForTopic(topic).some((key) => JSON.stringify(key) === JSON.stringify(stock)),
    );
    expect(reaching.sort()).toEqual([
      'administration.catalogItem',
      'administration.item',
      'administration.purchaseOrder',
      'administration.stock',
      'administration.warehouse',
    ]);
    // Each says what its own writes re-read.
    for (const [topic, subtrees] of [
      ['administration.catalogItem', CATALOG_SUBTREES],
      ['administration.item', ITEM_SUBTREES],
      ['administration.purchaseOrder', PURCHASE_ORDER_SUBTREES],
      ['administration.warehouse', WAREHOUSE_SUBTREES],
    ] as const) {
      expect(keysForTopic(topic), topic).toEqual(subtrees.map((key) => [...key]));
    }
  });
});

// P5.3a: the adjustments' topic (P5 plan §10.1), read by their screens (P5.W1b) and by senior management's
// page (P5.11a). What an act re-reads locally is wider than its topic by the stock, for a posting tells
// every other reader of the stock on the stock's own.
describe('the stock adjustment’s realtime row', () => {
  const adjustments = [...administrationKeys.stockAdjustments];

  it('refetches the adjustments and what waits on senior management, and no other topic reaches them: a posting moves the stock on the stock’s own', () => {
    expect(keysForTopic('administration.stockAdjustment')).toEqual([
      adjustments,
      // The subtree `useExecutiveDecisions` reads under (P5.11a).
      ['executive', 'decisions'],
    ]);
    const reaching = Object.keys(INVALIDATION_REGISTRY).filter((topic) =>
      keysForTopic(topic).some((key) => JSON.stringify(key) === JSON.stringify(adjustments)),
    );
    expect(reaching).toEqual(['administration.stockAdjustment']);
  });

  it('reaches the register, what awaits a decision and every record', () => {
    for (const key of [
      stockAdjustmentListKey({ page: 1 }),
      stockAdjustmentsAwaitingDecisionKey({ page: 1 }),
      stockAdjustmentKey('adj-1'),
    ]) {
      expect(key.slice(0, 2)).toEqual(adjustments);
    }
  });

  it('is joined by no reader of `.approve` alone, so what they decide is read again on the return to the tab', () => {
    for (const read of ['useStockAdjustmentsAwaitingDecision', 'useStockAdjustment']) {
      const at = ADJUSTMENT_QUERIES.indexOf(`export const ${read} = (`);
      expect(at, read).toBeGreaterThan(-1);
      expect(
        ADJUSTMENT_QUERIES.slice(at, ADJUSTMENT_QUERIES.indexOf('\n  });', at)),
        read,
      ).toContain('refetchOnWindowFocus: true');
    }
  });
});

// P5.4: the openings' topic, read by their screens (P5.W2).
describe('the opening balance’s realtime row', () => {
  const openings = [...administrationKeys.openingBalances];

  it('refetches the openings alone, and no other topic reaches them: a posting moves the stock on the stock’s own', () => {
    expect(keysForTopic('administration.openingBalance')).toEqual([openings]);
    const reaching = Object.keys(INVALIDATION_REGISTRY).filter((topic) =>
      keysForTopic(topic).some((key) => JSON.stringify(key) === JSON.stringify(openings)),
    );
    expect(reaching).toEqual(['administration.openingBalance']);
  });

  it('reaches the register and every record', () => {
    for (const key of [openingBalanceListKey({ page: 1 }), openingBalanceKey('ob-1')]) {
      expect(key.slice(0, 2)).toEqual(openings);
    }
  });
});

// P5.6: the receipts' topic, read by their screens (P5.W3a).
describe('the goods receipt’s realtime row', () => {
  const receipts = [...administrationKeys.goodsReceipts];

  it('refetches the receipts, the orders they are written on, since an order says what stands on it, and the returns, since a draft of one says what is left of its receipt', () => {
    expect(keysForTopic('administration.goodsReceipt')).toEqual([
      receipts,
      [...administrationKeys.purchaseOrders],
      [...administrationKeys.supplierReturns],
    ]);
  });

  it('is reached by an order’s signal too, since a draft says what is still to come of it, by a return’s, since the record names what went back, by an item’s, since a draft says whether a store keeps it, and by no other topic', () => {
    const reaching = Object.keys(INVALIDATION_REGISTRY).filter((topic) =>
      keysForTopic(topic).some((key) => JSON.stringify(key) === JSON.stringify(receipts)),
    );
    expect(reaching.sort()).toEqual([
      'administration.goodsReceipt',
      'administration.item',
      'administration.purchaseOrder',
      'administration.supplierReturn',
    ]);
  });

  it('reaches the register, what is due at the stores, an order’s receipts, what is left to return of one and every record', () => {
    for (const key of [
      goodsReceiptListKey({ page: 1 }),
      receivableKey({ page: 1 }),
      orderGoodsReceiptsKey('po-1'),
      returnableLinesKey('gr-1'),
      goodsReceiptKey('gr-1'),
    ]) {
      expect(key.slice(0, 2)).toEqual(receipts);
    }
  });

  it('is reached again by a print of record, whose count no signal brings back (P5.W6a)', () => {
    // A print goes by no version: what refuses it says that the record is behind.
    expect(GOODS_RECEIPT_PRINT_REREADS).toEqual([
      ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
      ErrorCodes.FORBIDDEN,
      ErrorCodes.NOT_FOUND,
    ]);
    expect(RECEIPT_QUERIES).toMatch(
      /api\.printGoodsReceipt\(id\),\s*GOODS_RECEIPT_SUBTREES,\s*GOODS_RECEIPT_PRINT_REREADS,/u,
    );
  });

  it('is joined by no holder of `.create` alone, nor an order’s by one of its `.approve` alone, so what they read is read again on the return to the tab', () => {
    for (const read of [
      'useReceivable',
      'useGoodsReceipt',
      'useOrderGoodsReceipts',
      'useReturnableLines',
    ]) {
      const at = RECEIPT_QUERIES.indexOf(`export const ${read} = (`);
      expect(at, read).toBeGreaterThan(-1);
      expect(RECEIPT_QUERIES.slice(at, RECEIPT_QUERIES.indexOf('\n  });', at)), read).toContain(
        'refetchOnWindowFocus: true',
      );
    }
  });
});

// P5.7: the returns' topic, read by their screens (P5.W4a).
describe('the supplier return’s realtime row', () => {
  const returns = [...administrationKeys.supplierReturns];

  it('refetches the returns, the receipts they are written on and the orders those came for', () => {
    expect(keysForTopic('administration.supplierReturn')).toEqual([
      returns,
      [...administrationKeys.goodsReceipts],
      [...administrationKeys.purchaseOrders],
    ]);
  });

  it('is reached by a receipt’s signal too, and by no other topic', () => {
    const reaching = Object.keys(INVALIDATION_REGISTRY).filter((topic) =>
      keysForTopic(topic).some((key) => JSON.stringify(key) === JSON.stringify(returns)),
    );
    expect(reaching.sort()).toEqual([
      'administration.goodsReceipt',
      'administration.supplierReturn',
    ]);
  });

  it('reaches the register and every record', () => {
    for (const key of [supplierReturnListKey({ page: 1 }), supplierReturnKey('sr-1')]) {
      expect(key.slice(0, 2)).toEqual(returns);
    }
  });

  it('is joined by no holder of `.create` alone, so a return is read again on the return to the tab', () => {
    const at = RETURN_QUERIES.indexOf('export const useSupplierReturn = (');
    expect(at).toBeGreaterThan(-1);
    expect(RETURN_QUERIES.slice(at, RETURN_QUERIES.indexOf('\n  });', at))).toContain(
      'refetchOnWindowFocus: true',
    );
  });
});

// P6.1: the material requests' topic (P6 plan §10.1), read by their screens (P6.W1a) and by senior
// management's page.
describe('the material request’s realtime row', () => {
  const requests = [...administrationKeys.materialRequests];

  it('refetches the requests, and what senior management decides', () => {
    expect(keysForTopic('administration.materialRequest')).toEqual([
      requests,
      ['executive', 'decisions'],
    ]);
  });

  it('is reached by no other topic but a stock issue’s, which a request’s page names, and a stock return’s, whose goods it says came back', () => {
    const reaching = Object.keys(INVALIDATION_REGISTRY).filter((topic) =>
      keysForTopic(topic).some((key) => JSON.stringify(key) === JSON.stringify(requests)),
    );
    expect(reaching).toEqual([
      'administration.materialRequest',
      'administration.stockIssue',
      'administration.stockReturn',
    ]);
  });

  it('says what its own writes re-read, and reaches the register, what awaits a decision and every record', () => {
    expect(keysForTopic('administration.materialRequest')).toEqual(
      MATERIAL_REQUEST_SUBTREES.map((key) => [...key]),
    );
    for (const key of [
      materialRequestListKey({ page: 1 }),
      materialRequestsAwaitingDecisionKey({ page: 1 }),
      materialRequestKey('mr-1'),
    ]) {
      expect(key.slice(0, 2)).toEqual(requests);
    }
  });

  it('is joined by no reader of `.approve` alone, so what they decide is read again on the return to the tab', () => {
    for (const read of ['useMaterialRequestsAwaitingDecision', 'useMaterialRequest']) {
      const at = MATERIAL_QUERIES.indexOf(`export const ${read} = (`);
      expect(at, read).toBeGreaterThan(-1);
      expect(MATERIAL_QUERIES.slice(at, MATERIAL_QUERIES.indexOf('\n  });', at)), read).toContain(
        'refetchOnWindowFocus: true',
      );
    }
  });
});

// P6.3: the stock issues' topic (P6 plan §10.1), read by their screens from P6.W3a.
describe('the stock issue’s realtime row', () => {
  const issues = [...administrationKeys.stockIssues];

  it('refetches the issues, and the requests, where each one is named', () => {
    expect(keysForTopic('administration.stockIssue')).toEqual([
      issues,
      [...administrationKeys.materialRequests],
    ]);
  });

  it('is the issues’ and the returns’, which an issue’s record names: nothing ends a request while a draft issue stands on it', () => {
    const reaching = Object.keys(INVALIDATION_REGISTRY).filter((topic) =>
      keysForTopic(topic).some((key) => JSON.stringify(key) === JSON.stringify(issues)),
    );
    expect(reaching).toEqual(['administration.stockIssue', 'administration.stockReturn']);
  });

  it('is re-read by its own writes with what a posting moves, and reaches the register and every record', () => {
    const written = STOCK_ISSUE_SUBTREES.map((key) => [...key]);
    for (const key of keysForTopic('administration.stockIssue'))
      expect(written).toContainEqual(key);
    for (const key of [stockIssueListKey({ page: 1 }), stockIssueKey('si-1')]) {
      expect(key.slice(0, 2)).toEqual(issues);
    }
  });

  it('leaves a request’s issues with the request, whose signal alone reaches a reader of no issue', () => {
    const [requests] = keysForTopic('administration.materialRequest');
    expect(requestStockIssuesKey('mr-1').slice(0, 2)).toEqual(requests);
    expect(STOCK_ISSUE_SUBTREES.map((key) => [...key])).toContainEqual(requests);
  });

  it('says nothing of what a store holds, so a record, a request’s issues and what is left of it are read again on the return to the tab', () => {
    for (const name of ['useStockIssue', 'useRequestStockIssues', 'useIssuableLines']) {
      const at = ISSUE_QUERIES.indexOf(`export const ${name} = (`);
      expect(at, name).toBeGreaterThan(-1);
      expect(ISSUE_QUERIES.slice(at, ISSUE_QUERIES.indexOf('\n  });', at)), name).toContain(
        'refetchOnWindowFocus: true',
      );
    }
  });
});

// P6.4a: the stock returns' topic (P6 plan §10.1), read by their screens from P6.W4a.
describe('the stock return’s realtime row', () => {
  const returns = [...administrationKeys.stockReturns];

  it('refetches the returns; the issues, whose record names them; and the requests, whose page says what came back', () => {
    expect(keysForTopic('administration.stockReturn')).toEqual([
      returns,
      [...administrationKeys.stockIssues],
      [...administrationKeys.materialRequests],
    ]);
  });

  it('is the returns’ alone: what another return brings back arrives by that return’s own signal', () => {
    const reaching = Object.keys(INVALIDATION_REGISTRY).filter((topic) =>
      keysForTopic(topic).some((key) => JSON.stringify(key) === JSON.stringify(returns)),
    );
    expect(reaching).toEqual(['administration.stockReturn']);
  });

  it('is re-read by its own writes with what a posting moves, and reaches the register and every record (P6.W4a)', () => {
    const written = STOCK_RETURN_SUBTREES.map((key) => [...key]);
    for (const key of keysForTopic('administration.stockReturn'))
      expect(written).toContainEqual(key);
    for (const key of [stockReturnListKey({ page: 1 }), stockReturnKey('rt-1')]) {
      expect(key.slice(0, 2)).toEqual(returns);
    }
  });
});

// P5.W6a: its document's topic says a copy filed or taken off, so its write re-reads what the document's
// other acts do, and a copy that is not there says that the record has moved on.
describe('the signed copy of a warehouse’s paper', () => {
  it.each([
    {
      of: 'GOODS_RECEIPT',
      act: GOODS_RECEIPT_ACT_REREADS,
      copy: GOODS_RECEIPT_SIGNED_COPY_REREADS,
      queries: RECEIPT_QUERIES,
    },
    {
      of: 'SUPPLIER_RETURN',
      act: SUPPLIER_RETURN_ACT_REREADS,
      copy: SUPPLIER_RETURN_SIGNED_COPY_REREADS,
      queries: RETURN_QUERIES,
    },
    {
      of: 'STOCK_ADJUSTMENT',
      act: STOCK_ADJUSTMENT_ACT_REREADS,
      copy: STOCK_ADJUSTMENT_SIGNED_COPY_REREADS,
      queries: ADJUSTMENT_QUERIES,
    },
  ])('$of: both writes re-read its document’s subtrees', ({ of, act, copy, queries }) => {
    expect(copy).toEqual([...act, ErrorCodes.NOT_FOUND]);
    expect(
      queries.match(new RegExp(`${of}_SUBTREES,\\s*${of}_SIGNED_COPY_REREADS,`, 'gu')),
    ).toHaveLength(2);
  });
});

// P2.W1: a request's register and record refresh on its branch signal (P2 plan §10.1), the topic the
// API signals after every audited act; the requester holds department-scope `.view`, so joins the
// branch room. Every act's own write re-reads the same subtree, so a reader with realtime down
// still sees what they did.
describe('the purchase-request screens’ realtime row', () => {
  const requests = [...administrationKeys.purchaseRequests];

  it('refetches the request screens on the request’s signal, and on no catalog signal', () => {
    expect(keysForTopic('administration.purchaseRequest')).toEqual([requests]);
    for (const topic of [
      'administration.item',
      'administration.catalogItem',
      'administration.itemCategory',
      'administration.supplier',
    ]) {
      expect(keysForTopic(topic), topic).not.toContainEqual(requests);
    }
  });

  it('reaches the register, its counts, what awaits a decision and every record — all under the purchaseRequests prefix', () => {
    expect(purchaseRequestListKey({ page: 1 }).slice(0, 2)).toEqual(requests);
    expect(purchaseRequestKey('pr-1').slice(0, 2)).toEqual(requests);
    // P2.W2: a decision anywhere moves a count and the awaiting list, so the signal reaches them.
    expect(purchaseRequestSummaryKey({ status: [] }).slice(0, 2)).toEqual(requests);
    expect(awaitingDecisionKey({ page: 1 }).slice(0, 2)).toEqual(requests);
    // Neither is the register's own page of rows under the same params.
    expect(awaitingDecisionKey({ page: 1 })).not.toEqual(purchaseRequestListKey({ page: 1 }));
    expect(purchaseRequestSummaryKey({ page: 1 })).not.toEqual(purchaseRequestListKey({ page: 1 }));
  });

  it('says what the signal says: every request write re-reads the request subtree', () => {
    const hooks = [...REQUEST_QUERIES.matchAll(/export const (use[A-Za-z]+) = \(\) =>/gu)].map(
      (m) => m[1] as string,
    );
    expect(hooks).toEqual([
      'useCreatePurchaseRequest',
      'useUpdatePurchaseRequest',
      'useSubmitPurchaseRequest',
      'useDecidePurchaseRequest',
      'useReturnPurchaseRequest',
      'useCancelPurchaseRequest',
      'useCancelPurchaseRequestRemainder',
      'useAddPurchaseRequestAttachment',
      'useRemovePurchaseRequestAttachment',
    ]);
    // The cancel of what is left re-reads by callbacks of its own, for one no answer came to may have
    // landed (P4.W3); what they re-read is the keys' spec's.
    const ofItsOwn = 'useCancelPurchaseRequestRemainder';
    expect(REQUEST_QUERIES).toContain('...cancelPurchaseRequestRemainderCallbacks(qc),');
    for (const hook of hooks.filter((one) => one !== ofItsOwn)) {
      const at = REQUEST_QUERIES.indexOf(`export const ${hook} = () =>`);
      const body = REQUEST_QUERIES.slice(at, REQUEST_QUERIES.indexOf(');\n', at));
      expect(body, hook).toContain('PURCHASE_REQUEST_SUBTREES');
      // An act on the record re-reads it on a status refusal too, as a file's link does (a draft
      // sent meanwhile); a draft's save re-reads on a stale one alone, which the editor rebases on.
      if (/Submit|Decide|Return|Cancel|Attachment/u.test(hook)) {
        expect(body, hook).toContain('PURCHASE_REQUEST_ACT_REREADS');
        // And on an answer that never came (`act-rereads.spec.ts`).
        expect(body, hook).toContain('useAdministrationAct(');
      } else {
        expect(body, hook).not.toContain('PURCHASE_REQUEST_ACT_REREADS');
      }
    }
    expect(REQUEST_QUERIES).toMatch(
      /const PURCHASE_REQUEST_SUBTREES = \[administrationKeys\.purchaseRequests\] as const;/u,
    );
  });
});
