// The module's query keys against what re-reads them (design §13.6 A, ADR-013): every key a screen
// reads sits under the prefix the realtime rows invalidate for its topic, so a write elsewhere
// reaches it; each write re-reads exactly the subtrees its row is shown in; and a save refused for
// a moved `version` re-reads them too, while any other refusal re-reads nothing. The realtime rows
// repeat the prefixes as literals (the registry imports no module), so this is what ties the two.
// The editor's re-read after a stale save is held over a real QueryClient to the signal that
// cancels the fetch it joined.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query';
import {
  ErrorCodes,
  type AdministrationGoodsReceiptDetailDto,
  type AdministrationOpeningBalanceDetailDto,
  type AdministrationProcurementPolicyDto,
  type AdministrationPurchaseOrderDetailDto,
  type AdministrationPurchaseRequestDetailDto,
  type AdministrationQuotationDto,
  type AdministrationRfqDetailDto,
  type AdministrationStockAdjustmentDetailDto,
  type AdministrationStockIssueDetailDto,
  type AdministrationStockReturnDetailDto,
  type AdministrationSupplierReturnDetailDto,
} from '@ecms/contracts';
import { ApiError, unansweredAs } from '../../../shared/lib/api-client';
import {
  INVALIDATION_REGISTRY,
  keysForTopic,
} from '../../../platform/realtime/invalidation-registry';
import { createRealtimeInvalidator } from '../../../platform/realtime/invalidator';
import { receiptDraft } from '../goods-receipt-fixtures';
import { orderDetail } from '../purchase-order-fixtures';
import { purchaseRequestDetail } from '../purchase-request-fixtures';
import { quotation, quotationFile, rfqDetail } from '../rfq-fixtures';
import { adjustmentDraft, openingDraft } from '../stock-fixtures';
import { issueDraft } from '../stock-issue-fixtures';
import { stockReturnDraft } from '../stock-return-fixtures';
import { returnDraft } from '../supplier-return-fixtures';
import {
  administrationKeys,
  awaitingDecisionKey,
  awaitingSourcingKey,
  catalogListKey,
  departmentNamesKey,
  departmentOptionsKey,
  goodsReceiptKey,
  goodsReceiptListKey,
  issuableLinesKey,
  issueReturnableLinesKey,
  itemCardKey,
  itemKey,
  itemListKey,
  materialRequestKey,
  materialRequestListKey,
  materialRequestsAwaitingDecisionKey,
  requestableWarehousesKey,
  openingBalanceKey,
  openingBalanceListKey,
  orderGoodsReceiptsKey,
  procurementPolicyKey,
  purchaseRequestKey,
  purchaseRequestListKey,
  purchaseRequestSummaryKey,
  rfqComparisonKey,
  rfqKey,
  purchaseOrderAwardKey,
  purchaseOrderKey,
  purchaseOrderListKey,
  purchaseOrdersAwaitingDecisionKey,
  receivableKey,
  requestStockIssuesKey,
  returnableLinesKey,
  rfqListKey,
  rfqQuotationsKey,
  stockAdjustmentKey,
  stockAdjustmentListKey,
  stockAdjustmentsAwaitingDecisionKey,
  stockBalanceListKey,
  stockIntegrityKey,
  stockIssueKey,
  stockIssueListKey,
  stockReturnKey,
  stockReturnListKey,
  stockMovementListKey,
  supplierListKey,
  supplierReturnKey,
  supplierReturnListKey,
  warehouseBranchOptionsKey,
  warehouseCardKey,
  warehouseKey,
  warehouseListKey,
  wholeCatalogKey,
  writableWarehousesKey,
} from './administration-keys';
import {
  CATALOG_SUBTREES,
  CATEGORY_SUBTREES,
  ITEM_SUBTREES,
  writeCallbacks,
  type WriteCallbacks,
} from './catalog-queries';
import { GOODS_RECEIPT_SUBTREES, rereadGoodsReceipt } from './goods-receipts-queries';
import * as receiptsApi from './goods-receipts-api';
import {
  MATERIAL_REQUEST_REMAINDER_SUBTREES,
  MATERIAL_REQUEST_SAVE_SUBTREES,
  MATERIAL_REQUEST_SUBTREES,
} from './material-requests-queries';
import { OPENING_BALANCE_SUBTREES, rereadOpeningBalance } from './opening-balances-queries';
import * as openingsApi from './opening-balances-api';
import {
  PURCHASE_ORDER_JUDGED_REREADS,
  PURCHASE_ORDER_SUBTREES,
  actPurchaseOrderCallbacks,
  cancelPurchaseOrderRemainderCallbacks,
  createPurchaseOrderCallbacks,
  endPurchaseOrderCallbacks,
  printPurchaseOrderCallbacks,
  purchaseOrderSignedCopyCallbacks,
  rereadPurchaseOrder,
  submitPurchaseOrderCallbacks,
} from './purchase-orders-queries';
import * as ordersApi from './purchase-orders-api';
import {
  PURCHASE_REQUEST_ACT_REREADS,
  PURCHASE_REQUEST_SUBTREES,
  cancelPurchaseRequestRemainderCallbacks,
  rereadPurchaseRequest,
} from './purchase-requests-queries';
import * as requestsApi from './purchase-requests-api';
import {
  PROCUREMENT_POLICY_SUBTREES,
  rereadProcurementPolicy,
  useProcurementPolicy,
} from './procurement-policy-queries';
import * as policyApi from './procurement-policy-api';
import {
  RFQ_ACT_REREADS,
  RFQ_JUDGED_REREADS,
  RFQ_SIGNED_COPY_REREADS,
  RFQ_SUBTREES,
  awardRfqCallbacks,
  createRfqCallbacks,
  recordQuotationCallbacks,
  rereadQuotation,
  rereadRfq,
  rfqSignedCopyCallbacks,
} from './rfqs-queries';
import * as rfqsApi from './rfqs-api';
import { STOCK_ADJUSTMENT_SUBTREES, rereadStockAdjustment } from './stock-adjustments-queries';
import * as adjustmentsApi from './stock-adjustments-api';
import { STOCK_ISSUE_SUBTREES, rereadStockIssue } from './stock-issues-queries';
import * as issuesApi from './stock-issues-api';
import { STOCK_RETURN_SUBTREES, rereadStockReturn } from './stock-returns-queries';
import * as takenBackApi from './stock-returns-api';
import { SUPPLIER_RETURN_SUBTREES, rereadSupplierReturn } from './supplier-returns-queries';
import * as returnsApi from './supplier-returns-api';
import { WAREHOUSE_SUBTREES } from './warehouses-queries';

vi.mock('./purchase-requests-api', async (importOriginal) => ({
  ...(await importOriginal<typeof requestsApi>()),
  getPurchaseRequest: vi.fn(),
}));

vi.mock('./procurement-policy-api', async (importOriginal) => ({
  ...(await importOriginal<typeof policyApi>()),
  getProcurementPolicy: vi.fn(),
}));

vi.mock('./purchase-orders-api', async (importOriginal) => ({
  ...(await importOriginal<typeof ordersApi>()),
  getPurchaseOrder: vi.fn(),
}));

vi.mock('./stock-adjustments-api', async (importOriginal) => ({
  ...(await importOriginal<typeof adjustmentsApi>()),
  getStockAdjustment: vi.fn(),
}));

vi.mock('./stock-issues-api', async (importOriginal) => ({
  ...(await importOriginal<typeof issuesApi>()),
  getStockIssue: vi.fn(),
}));

vi.mock('./stock-returns-api', async (importOriginal) => ({
  ...(await importOriginal<typeof takenBackApi>()),
  getStockReturn: vi.fn(),
}));

vi.mock('./opening-balances-api', async (importOriginal) => ({
  ...(await importOriginal<typeof openingsApi>()),
  getOpeningBalance: vi.fn(),
}));

vi.mock('./goods-receipts-api', async (importOriginal) => ({
  ...(await importOriginal<typeof receiptsApi>()),
  getGoodsReceipt: vi.fn(),
}));

vi.mock('./supplier-returns-api', async (importOriginal) => ({
  ...(await importOriginal<typeof returnsApi>()),
  getSupplierReturn: vi.fn(),
}));

vi.mock('./rfqs-api', async (importOriginal) => ({
  ...(await importOriginal<typeof rfqsApi>()),
  getRfq: vi.fn(),
  listQuotations: vi.fn(),
}));

const under = (key: readonly unknown[], prefix: readonly unknown[]): boolean =>
  prefix.every((part, index) => key[index] === part);

const reachedBy = (topic: string, key: readonly unknown[]): boolean =>
  keysForTopic(topic).some((prefix) => under(key, prefix));

describe('the module’s query keys', () => {
  it('sit under the prefixes the realtime rows invalidate for their topics', () => {
    const catalogReads = [
      catalogListKey({ kind: 'unit', page: 1 }),
      catalogListKey({ kind: 'category', page: 1 }),
      wholeCatalogKey('unit'),
      wholeCatalogKey('category'),
    ];
    for (const key of catalogReads) {
      expect(reachedBy('administration.catalogItem', key), JSON.stringify(key)).toBe(true);
      expect(reachedBy('administration.itemCategory', key), JSON.stringify(key)).toBe(true);
    }
    // A unit or a category is named on every item row and record, so their signals reach items.
    for (const key of [itemListKey({ page: 1 }), itemKey('i-1')]) {
      expect(reachedBy('administration.item', key), JSON.stringify(key)).toBe(true);
      expect(reachedBy('administration.catalogItem', key), JSON.stringify(key)).toBe(true);
      expect(reachedBy('administration.itemCategory', key), JSON.stringify(key)).toBe(true);
    }
    for (const key of [warehouseListKey({ page: 1 }), warehouseKey('w-1')]) {
      expect(reachedBy('administration.warehouse', key), JSON.stringify(key)).toBe(true);
    }
    // The item picker's search sits under `items`, so an item's signal refreshes what it offers.
    expect(reachedBy('administration.item', itemListKey({ picker: 'ورق', isActive: true }))).toBe(
      true,
    );
    // So do the searches of the stock's filters, over the retired too (P5.W1a). What each asks is in its
    // key, so one word typed in two boxes never shares an answer.
    const stocked = itemListKey({ picker: 'ورق', stockTracked: true });
    const everyStore = warehouseListKey({ picker: 'ورق', all: true });
    expect(reachedBy('administration.item', stocked)).toBe(true);
    expect(reachedBy('administration.warehouse', everyStore)).toBe(true);
    expect(stocked).not.toEqual(itemListKey({ picker: 'ورق', isActive: true }));
    expect(everyStore).not.toEqual(warehouseListKey({ picker: 'ورق', isActive: true }));
    // An opening's line is searched over the items that are both, a third answer (P5.W2).
    const countable = itemListKey({ picker: 'ورق', isActive: true, stockTracked: true });
    expect(reachedBy('administration.item', countable)).toBe(true);
    expect(countable).not.toEqual(stocked);
    expect(countable).not.toEqual(itemListKey({ picker: 'ورق', isActive: true }));
    // A register's filter is searched over every item, a fourth (P5.W3a).
    const everyItem = itemListKey({ picker: 'ورق', all: true });
    expect(reachedBy('administration.item', everyItem)).toBe(true);
    for (const other of [stocked, countable, itemListKey({ picker: 'ورق', isActive: true })]) {
      expect(everyItem).not.toEqual(other);
    }
    // The stores a document's writer may choose: one opened or retired changes them (P5.W1c). Each
    // document asks for its own (P5.W2).
    const writable = writableWarehousesKey('stockAdjustment');
    const openable = writableWarehousesKey('openingBalance');
    for (const key of [writable, openable]) {
      expect(reachedBy('administration.warehouse', key), JSON.stringify(key)).toBe(true);
      expect(key).not.toEqual(warehouseListKey({}));
    }
    expect(openable).not.toEqual(writable);
    // So do the stores a material request may ask: the branch's own, and those of each draft's (P6.W2).
    const requestable = [requestableWarehousesKey(), requestableWarehousesKey('mr-1')];
    for (const key of requestable) {
      expect(reachedBy('administration.warehouse', key), JSON.stringify(key)).toBe(true);
      for (const other of [writable, openable, warehouseListKey({})])
        expect(key).not.toEqual(other);
    }
    expect(requestable[0]).not.toEqual(requestable[1]);
    expect(requestable[1]).not.toEqual(requestableWarehousesKey('mr-2'));
    // A request's branch signal reaches its register and its record (P2.W1), the register's
    // counts and what awaits a decision (P2.W2), and what awaits sourcing (P3.W1), and no item,
    // unit or category write moves them: none changes a request's own snapshots.
    for (const key of [
      purchaseRequestListKey({ page: 1 }),
      purchaseRequestKey('pr-1'),
      purchaseRequestSummaryKey({ status: [] }),
      awaitingDecisionKey({ page: 1, pageSize: 25 }),
      awaitingSourcingKey({ page: 1, pageSize: 25 }),
    ]) {
      expect(reachedBy('administration.purchaseRequest', key), JSON.stringify(key)).toBe(true);
      for (const topic of [
        'administration.item',
        'administration.catalogItem',
        'administration.itemCategory',
      ]) {
        expect(reachedBy(topic, key), `${topic} ${JSON.stringify(key)}`).toBe(false);
      }
    }
    // An RFQ's signal reaches its register and its record, with its quotations and their comparison
    // (P3.W2), and the queue that shows which RFQs cite a line (P3.W1); a request's reaches no RFQ,
    // whose record keeps what it copied. The policy's reaches the comparison, which shows its bands.
    const reads = [rfqKey('rfq-1'), rfqQuotationsKey('rfq-1'), rfqComparisonKey('rfq-1')];
    expect(new Set(reads.map((key) => JSON.stringify(key))).size).toBe(3);
    for (const key of [rfqListKey({ page: 1 }), ...reads]) {
      for (const topic of [
        'administration.rfq',
        'administration.quotation',
        'administration.supplier',
        'administration.procurementPolicy',
      ]) {
        expect(reachedBy(topic, key), `${topic} ${JSON.stringify(key)}`).toBe(true);
      }
      expect(reachedBy('administration.purchaseRequest', key), JSON.stringify(key)).toBe(false);
    }
    expect(reachedBy('administration.rfq', awaitingSourcingKey({ page: 1 }))).toBe(true);
    // The queue's page is not the register's, nor what awaits a decision, under the same params.
    expect(awaitingSourcingKey({ page: 1 })).not.toEqual(purchaseRequestListKey({ page: 1 }));
    expect(awaitingSourcingKey({ page: 1 })).not.toEqual(awaitingDecisionKey({ page: 1 }));
    // An order's signal reaches its register, its record and what a draft may still take, and so does a
    // supplier's, whom an order names; a request's or an RFQ's reaches none of them (P4.W1).
    const ofOrders = [
      purchaseOrderListKey({ page: 1 }),
      purchaseOrderKey('po-1'),
      purchaseOrderAwardKey('rfq-1', 'po-1'),
      purchaseOrderAwardKey('rfq-1', 'po-2'),
      // Of a new order: every supplier the award chose (P4.W2).
      purchaseOrderAwardKey('rfq-1', null),
      // What awaits a decision, no page of the register, nor of the requests' own (P4.W3).
      purchaseOrdersAwaitingDecisionKey({ page: 1 }),
    ];
    expect(new Set(ofOrders.map((key) => JSON.stringify(key))).size).toBe(6);
    expect(purchaseOrdersAwaitingDecisionKey({ page: 1 })).not.toEqual(
      awaitingDecisionKey({ page: 1 }),
    );
    for (const key of ofOrders) {
      for (const topic of ['administration.purchaseOrder', 'administration.supplier']) {
        expect(reachedBy(topic, key), `${topic} ${JSON.stringify(key)}`).toBe(true);
      }
      for (const topic of ['administration.purchaseRequest', 'administration.rfq']) {
        expect(reachedBy(topic, key), `${topic} ${JSON.stringify(key)}`).toBe(false);
      }
    }
    // The stock's two lists and its two cards (P5.W6b) are read under one subtree, by the same page and
    // store, and never share an answer. A posting's signal reaches the four, as does what their rows name,
    // and an adjustment's own does not: what it moved is told on the stock's (P5.W1a).
    const page = { page: 1, warehouseId: 'w-1' };
    const ofStock = [stockBalanceListKey, stockMovementListKey, itemCardKey, warehouseCardKey].map(
      (key) => key(page),
    );
    expect(new Set(ofStock.map((key) => JSON.stringify(key))).size).toBe(4);
    for (const key of ofStock) {
      // Each names what it is of: one left bare would share with the next one left so.
      expect(key).not.toContainEqual(page);
      for (const topic of [
        'administration.stock',
        'administration.item',
        'administration.catalogItem',
        'administration.warehouse',
        'administration.purchaseOrder',
      ]) {
        expect(reachedBy(topic, key), `${topic} ${JSON.stringify(key)}`).toBe(true);
      }
      expect(reachedBy('administration.stockAdjustment', key), JSON.stringify(key)).toBe(false);
    }
    // An adjustment's signal reaches its register, its record and what awaits a decision, which is a page
    // of neither the register nor another document's; the stock's does not, for no list of adjustments
    // says what a store holds (P5.W1b).
    const ofAdjustments = [
      stockAdjustmentListKey({ page: 1 }),
      stockAdjustmentKey('adj-1'),
      stockAdjustmentsAwaitingDecisionKey({ page: 1 }),
    ];
    expect(new Set(ofAdjustments.map((key) => JSON.stringify(key))).size).toBe(3);
    for (const elsewhere of [awaitingDecisionKey, purchaseOrdersAwaitingDecisionKey]) {
      expect(stockAdjustmentsAwaitingDecisionKey({ page: 1 })).not.toEqual(elsewhere({ page: 1 }));
    }
    for (const key of ofAdjustments) {
      expect(reachedBy('administration.stockAdjustment', key), JSON.stringify(key)).toBe(true);
      expect(reachedBy('administration.stock', key), JSON.stringify(key)).toBe(false);
    }
    // A material request's signal reaches its register, its record and what awaits a decision, which is a
    // page of neither the register nor another document's; a purchase request's does not, nor the stock's
    // (P6.W1a).
    const ofMaterials = [
      materialRequestListKey({ page: 1 }),
      materialRequestKey('mr-1'),
      materialRequestsAwaitingDecisionKey({ page: 1 }),
    ];
    expect(new Set(ofMaterials.map((key) => JSON.stringify(key))).size).toBe(3);
    expect(materialRequestKey('mr-1')).not.toEqual(materialRequestKey('mr-2'));
    for (const elsewhere of [
      awaitingDecisionKey,
      purchaseOrdersAwaitingDecisionKey,
      stockAdjustmentsAwaitingDecisionKey,
    ]) {
      expect(materialRequestsAwaitingDecisionKey({ page: 1 })).not.toEqual(elsewhere({ page: 1 }));
    }
    for (const key of ofMaterials) {
      expect(reachedBy('administration.materialRequest', key), JSON.stringify(key)).toBe(true);
      for (const topic of ['administration.purchaseRequest', 'administration.stock']) {
        expect(reachedBy(topic, key), `${topic} ${JSON.stringify(key)}`).toBe(false);
      }
    }
    // A stock issue's signal reaches its register and its record; a return's does too, and a request's does
    // not (P6.W3a).
    const ofIssues = [stockIssueListKey({ page: 1 }), stockIssueKey('si-1')];
    expect(new Set(ofIssues.map((key) => JSON.stringify(key))).size).toBe(2);
    for (const key of ofIssues) {
      for (const topic of ['administration.stockIssue', 'administration.stockReturn']) {
        expect(reachedBy(topic, key), `${topic} ${JSON.stringify(key)}`).toBe(true);
      }
      for (const topic of ['administration.materialRequest', 'administration.stock']) {
        expect(reachedBy(topic, key), `${topic} ${JSON.stringify(key)}`).toBe(false);
      }
    }
    // A request's issues are reached by all three, for who asked may hear the request's signal alone. The
    // request's id names them, and neither its record nor a page of the register is taken for them.
    for (const topic of ['materialRequest', 'stockIssue', 'stockReturn']) {
      expect(reachedBy(`administration.${topic}`, requestStockIssuesKey('mr-1')), topic).toBe(true);
    }
    expect(reachedBy('administration.stock', requestStockIssuesKey('mr-1'))).toBe(false);
    // So is what is left of it to issue, by its id too, and its issues are not taken for it (P6.W3b).
    for (const topic of ['materialRequest', 'stockIssue', 'stockReturn']) {
      expect(reachedBy(`administration.${topic}`, issuableLinesKey('mr-1')), topic).toBe(true);
    }
    for (const other of [issuableLinesKey('mr-2'), requestStockIssuesKey('mr-1')]) {
      expect(issuableLinesKey('mr-1')).not.toEqual(other);
    }
    for (const other of [
      materialRequestKey('mr-1'),
      materialRequestListKey({ page: 1 }),
      requestStockIssuesKey('mr-2'),
    ]) {
      expect(requestStockIssuesKey('mr-1')).not.toEqual(other);
    }
    // What may still come back of an issue is the issue's, by its id: its own signal reaches it, and that of a
    // return, whose posting moves it; its request's does not (P6.W4b).
    for (const topic of ['stockIssue', 'stockReturn']) {
      expect(reachedBy(`administration.${topic}`, issueReturnableLinesKey('si-1')), topic).toBe(
        true,
      );
    }
    for (const topic of ['materialRequest', 'supplierReturn', 'stock']) {
      expect(reachedBy(`administration.${topic}`, issueReturnableLinesKey('si-1')), topic).toBe(
        false,
      );
    }
    for (const other of [
      issueReturnableLinesKey('si-2'),
      stockIssueKey('si-1'),
      stockIssueListKey({ page: 1 }),
      // A goods receipt's are another document's, and what is left to issue is a request's.
      returnableLinesKey('si-1'),
      issuableLinesKey('si-1'),
    ]) {
      expect(issueReturnableLinesKey('si-1')).not.toEqual(other);
    }
    // A stock return's signal reaches its register and its record, and no other document's does (P6.W4a).
    const takenBack = [stockReturnListKey({ page: 1 }), stockReturnKey('rt-1')];
    expect(takenBack[0]).not.toEqual(takenBack[1]);
    for (const key of takenBack) {
      expect(reachedBy('administration.stockReturn', key), JSON.stringify(key)).toBe(true);
      for (const topic of ['stockIssue', 'materialRequest', 'supplierReturn', 'stock']) {
        expect(reachedBy(`administration.${topic}`, key), `${topic} ${JSON.stringify(key)}`).toBe(
          false,
        );
      }
    }
    // An opening's signal reaches its register and its record, and neither the stock's nor an adjustment's
    // does (P5.W2).
    const ofOpenings = [openingBalanceListKey({ page: 1 }), openingBalanceKey('ob-1')];
    expect(ofOpenings[0]).not.toEqual(ofOpenings[1]);
    for (const key of ofOpenings) {
      expect(reachedBy('administration.openingBalance', key), JSON.stringify(key)).toBe(true);
      for (const topic of ['administration.stock', 'administration.stockAdjustment']) {
        expect(reachedBy(topic, key), `${topic} ${JSON.stringify(key)}`).toBe(false);
      }
    }
    // A receipt's signal reaches its register, its record, what is due and an order's receipts (P5.W5a),
    // none of them another's, and so does its order's; the stock's does not, nor an adjustment's (P5.W3a).
    const ofReceipts = [
      goodsReceiptListKey({ page: 1 }),
      receivableKey({ page: 1 }),
      goodsReceiptKey('gr-1'),
      orderGoodsReceiptsKey('po-1'),
      returnableLinesKey('gr-1'),
    ];
    expect(new Set(ofReceipts.map((key) => JSON.stringify(key))).size).toBe(5);
    // What is left to return is one receipt's, and a return's signal reaches it: it says what a posting would
    // do to the order, so the order's reaches it too, as below (P5.W4a).
    expect(returnableLinesKey('gr-1')).not.toEqual(returnableLinesKey('gr-2'));
    expect(reachedBy('administration.supplierReturn', returnableLinesKey('gr-1'))).toBe(true);
    // Two orders' receipts are two lists, and a return's signal reaches each: they name what went back.
    expect(orderGoodsReceiptsKey('po-1')).not.toEqual(orderGoodsReceiptsKey('po-2'));
    // Nor are they kept as what is due of it, which answers another shape.
    expect(orderGoodsReceiptsKey('po-1')).not.toContainEqual({ receivable: expect.anything() });
    expect(reachedBy('administration.supplierReturn', orderGoodsReceiptsKey('po-1'))).toBe(true);
    for (const key of ofReceipts) {
      for (const topic of ['administration.goodsReceipt', 'administration.purchaseOrder']) {
        expect(reachedBy(topic, key), `${topic} ${JSON.stringify(key)}`).toBe(true);
      }
      for (const topic of ['administration.stock', 'administration.stockAdjustment']) {
        expect(reachedBy(topic, key), `${topic} ${JSON.stringify(key)}`).toBe(false);
      }
    }
    // A return's signal reaches its register and its record, and so does its receipt's, for a draft says
    // what is left of it; an order's does not, nor the stock's (P5.W4a).
    const ofReturns = [supplierReturnListKey({ page: 1 }), supplierReturnKey('sr-1')];
    expect(ofReturns[0]).not.toEqual(ofReturns[1]);
    for (const key of ofReturns) {
      for (const topic of ['administration.supplierReturn', 'administration.goodsReceipt']) {
        expect(reachedBy(topic, key), `${topic} ${JSON.stringify(key)}`).toBe(true);
      }
      for (const topic of ['administration.purchaseOrder', 'administration.stock']) {
        expect(reachedBy(topic, key), `${topic} ${JSON.stringify(key)}`).toBe(false);
      }
    }
    // The policy's own signal reaches the one read both its cards draw (P3.W3).
    expect(reachedBy('administration.procurementPolicy', procurementPolicyKey())).toBe(true);
    // The supplier picker's search sits under `suppliers`, so a supplier's signal refreshes it.
    const search = supplierListKey({ picker: 'مورد', categoryId: '', isActive: true });
    expect(reachedBy('administration.supplier', search)).toBe(true);
  });

  it('keep the reads no write changes out of the written subtrees', () => {
    // What a key reaches per branch, and which departments exist, move with no warehouse write.
    for (const key of [warehouseBranchOptionsKey(), departmentOptionsKey(), departmentNamesKey()]) {
      expect(reachedBy('administration.warehouse', key), JSON.stringify(key)).toBe(false);
      for (const subtree of WAREHOUSE_SUBTREES) expect(under(key, subtree)).toBe(false);
    }
    // The retired departments' read refreshes with the active one's.
    expect(under(departmentNamesKey(), departmentOptionsKey())).toBe(true);
  });

  it('keep the integrity report out of every signal’s reach and every write’s: it reads the whole ledger (P5.W6b)', () => {
    const reports = [stockIntegrityKey(null), stockIntegrityKey('w-1'), stockIntegrityKey('w-2')];
    // Each store keeps an answer of its own, and so do all of them together.
    expect(new Set(reports.map((key) => JSON.stringify(key))).size).toBe(3);
    const topics = Object.keys(INVALIDATION_REGISTRY);
    expect(topics).toContain('administration.stock');
    for (const key of reports) {
      expect(topics.filter((topic) => reachedBy(topic, key))).toEqual([]);
      expect(Object.values(administrationKeys).filter((subtree) => under(key, subtree))).toEqual(
        [],
      );
    }
  });

  it('re-read, on each write, exactly the subtrees its row is shown in', () => {
    // The stock's rows name an item with its unit and its minimum, and the store (P5.2).
    expect(CATALOG_SUBTREES).toEqual([
      administrationKeys.catalogs,
      administrationKeys.items,
      administrationKeys.stock,
    ]);
    expect(CATEGORY_SUBTREES).toEqual([
      administrationKeys.catalogs,
      administrationKeys.items,
      administrationKeys.suppliers,
    ]);
    // A draft receipt says of its lines which of them a store keeps (P5.W4b).
    expect(ITEM_SUBTREES).toEqual([
      administrationKeys.items,
      administrationKeys.stock,
      administrationKeys.goodsReceipts,
    ]);
    expect(WAREHOUSE_SUBTREES).toEqual([administrationKeys.warehouses, administrationKeys.stock]);
    expect(PURCHASE_REQUEST_SUBTREES).toEqual([administrationKeys.purchaseRequests]);
    // An RFQ is shown beside the request lines it cites too, in what awaits sourcing (P3.W1).
    expect(RFQ_SUBTREES).toEqual([administrationKeys.rfqs, administrationKeys.purchaseRequests]);
    // The policy is shown on its page (P3.W3), and its bands in an RFQ's comparison (P3.W2).
    expect(PROCUREMENT_POLICY_SUBTREES).toEqual([
      administrationKeys.procurementPolicy,
      administrationKeys.rfqs,
    ]);
    // What settles an adjustment moves its stock, which the stock's lists show (P5.W1b).
    expect(STOCK_ADJUSTMENT_SUBTREES).toEqual([
      administrationKeys.stockAdjustments,
      administrationKeys.stock,
      ['executive', 'decisions'],
    ]);
    // A material request waits on senior management where its chain reaches them, and moves no stock (P6.W1a).
    expect(MATERIAL_REQUEST_SUBTREES).toEqual([
      administrationKeys.materialRequests,
      ['executive', 'decisions'],
    ]);
    // The cancel of what is left of it says what an issue in draft may still give (P6.W5a).
    expect(MATERIAL_REQUEST_REMAINDER_SUBTREES).toEqual([
      ...MATERIAL_REQUEST_SUBTREES,
      administrationKeys.stockIssues,
    ]);
    // Its save reads the items' names and units, and is refused for a store retired since (P6.W2).
    expect(MATERIAL_REQUEST_SAVE_SUBTREES).toEqual([
      ...MATERIAL_REQUEST_SUBTREES,
      administrationKeys.items,
      administrationKeys.warehouses,
    ]);
    // An issue's posting moves the stock and its request's quantities, and its returns say what may come back
    // (P6.W3a).
    expect(STOCK_ISSUE_SUBTREES).toEqual([
      administrationKeys.stockIssues,
      administrationKeys.materialRequests,
      administrationKeys.stockReturns,
      administrationKeys.stock,
    ]);
    // A return's posting puts its goods back on the stock, and says so on its issue and its request (P6.W4a).
    expect(STOCK_RETURN_SUBTREES).toEqual([
      administrationKeys.stockReturns,
      administrationKeys.stockIssues,
      administrationKeys.materialRequests,
      administrationKeys.stock,
    ]);
    // An opening's posting moves the stock, and nothing of one waits on senior management (P5.W2).
    expect(OPENING_BALANCE_SUBTREES).toEqual([
      administrationKeys.openingBalances,
      administrationKeys.stock,
    ]);
    // What a receipt posts moves the stock, its order, and the requests it buys for (P5.W3a); its returns
    // say what is left of it (P5.W4a).
    expect(GOODS_RECEIPT_SUBTREES).toEqual([
      administrationKeys.goodsReceipts,
      administrationKeys.stock,
      administrationKeys.purchaseOrders,
      administrationKeys.purchaseRequests,
      administrationKeys.supplierReturns,
    ]);
    // What a return posts moves the same five: its receipt says what went back, and its order or the
    // requests get the quantity again.
    expect(SUPPLIER_RETURN_SUBTREES).toEqual([
      administrationKeys.supplierReturns,
      administrationKeys.goodsReceipts,
      administrationKeys.stock,
      administrationKeys.purchaseOrders,
      administrationKeys.purchaseRequests,
    ]);
    expect(administrationKeys).toEqual({
      catalogs: ['administration', 'catalogs'],
      items: ['administration', 'items'],
      warehouses: ['administration', 'warehouses'],
      suppliers: ['administration', 'suppliers'],
      procurementPolicy: ['administration', 'procurementPolicy'],
      purchaseRequests: ['administration', 'purchaseRequests'],
      rfqs: ['administration', 'rfqs'],
      purchaseOrders: ['administration', 'purchaseOrders'],
      stock: ['administration', 'stock'],
      stockAdjustments: ['administration', 'stockAdjustments'],
      openingBalances: ['administration', 'openingBalances'],
      goodsReceipts: ['administration', 'goodsReceipts'],
      supplierReturns: ['administration', 'supplierReturns'],
      materialRequests: ['administration', 'materialRequests'],
      stockIssues: ['administration', 'stockIssues'],
      stockReturns: ['administration', 'stockReturns'],
    });
  });
});

describe('a write’s answer', () => {
  const spied = (): { qc: QueryClient; reread: () => unknown[] } => {
    const qc = new QueryClient();
    const spy = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue(undefined);
    return { qc, reread: () => spy.mock.calls.map(([filters]) => filters?.queryKey) };
  };

  it('re-reads every subtree on a success', () => {
    const { qc, reread } = spied();
    writeCallbacks(qc, CATALOG_SUBTREES).onSuccess();
    expect(reread()).toEqual([...CATALOG_SUBTREES]);
  });

  it('re-reads them on a stale refusal, so the screen behind the form shows the row as it is', () => {
    const { qc, reread } = spied();
    writeCallbacks(qc, ITEM_SUBTREES).onError(
      new ApiError(ErrorCodes.STALE_DOCUMENT, 'moved', 409),
    );
    expect(reread()).toEqual([...ITEM_SUBTREES]);
  });

  it('re-reads nothing on any other refusal — nothing was written', () => {
    const { qc, reread } = spied();
    const callbacks = writeCallbacks(qc, WAREHOUSE_SUBTREES);
    callbacks.onError(new ApiError(ErrorCodes.ADMINISTRATION_DUPLICATE, 'taken', 409));
    callbacks.onError(new Error('offline'));
    expect(reread()).toEqual([]);
  });

  it('re-reads a request whose act was refused because its status moved on — a lost race too', () => {
    // Decide, return, submit and cancel name these: the words say to reload, and a reader outside
    // the branch room gets no signal that would.
    for (const code of [
      ErrorCodes.ADMINISTRATION_APPROVAL_NOT_PENDING,
      ErrorCodes.ADMINISTRATION_INVALID_TRANSITION,
      ErrorCodes.STALE_DOCUMENT,
    ]) {
      const { qc, reread } = spied();
      writeCallbacks(qc, PURCHASE_REQUEST_SUBTREES, PURCHASE_REQUEST_ACT_REREADS).onError(
        new ApiError(code, 'moved on', 422),
      );
      expect(reread(), code).toEqual([administrationKeys.purchaseRequests]);
    }
    // A refusal that changes nothing about where the request stands re-reads nothing.
    const { qc, reread } = spied();
    const callbacks = writeCallbacks(qc, PURCHASE_REQUEST_SUBTREES, PURCHASE_REQUEST_ACT_REREADS);
    callbacks.onError(new ApiError(ErrorCodes.ADMINISTRATION_REASON_REQUIRED, 'reason', 422));
    callbacks.onError(new ApiError(ErrorCodes.ADMINISTRATION_SEPARATION_OF_DUTIES, 'pair', 403));
    expect(reread()).toEqual([]);
    // A write that names none keeps re-reading on the stale refusal alone.
    const plain = spied();
    writeCallbacks(plain.qc, PURCHASE_REQUEST_SUBTREES).onError(
      new ApiError(ErrorCodes.ADMINISTRATION_APPROVAL_NOT_PENDING, 'moved on', 422),
    );
    expect(plain.reread()).toEqual([]);
  });
});

/** A write that met no answer, as the api client hands it back: a create, for any of them. */
const unanswered = async (onLine: boolean): Promise<Error> => {
  vi.stubGlobal('navigator', { onLine });
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
  try {
    await rfqsApi.createRfq({ lines: [] });
  } catch (error) {
    if (error instanceof Error) return error;
  } finally {
    vi.unstubAllGlobals();
  }
  throw new Error('the create was answered');
};

describe('an RFQ write’s refusal', () => {
  const rereadAfter = (code: string, rereadOn?: readonly string[]): unknown[] => {
    const qc = new QueryClient();
    const spy = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue(undefined);
    writeCallbacks(qc, RFQ_SUBTREES, rereadOn).onError(new ApiError(code, 'refused', 422));
    return spy.mock.calls.map(([filters]) => filters?.queryKey);
  };
  const both = [administrationKeys.rfqs, administrationKeys.purchaseRequests];
  /** What a create — or another write by its own callbacks — re-reads once it lands, or was refused. */
  const rereadAfterCreate = (error?: Error, callbacks = createRfqCallbacks): unknown[] => {
    const qc = new QueryClient();
    const spy = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue(undefined);
    const { onSuccess, onError } = callbacks(qc);
    if (error === undefined) onSuccess();
    else onError(error);
    return spy.mock.calls.map(([filters]) => filters?.queryKey);
  };

  it('re-reads the queue once a create lands, or when it says the queue has moved, and on no other refusal', () => {
    expect(rereadAfterCreate()).toEqual(both);
    // A line no longer sourceable, a quantity over what is left, or a retired item.
    for (const code of [
      ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
      ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE,
    ]) {
      expect(rereadAfterCreate(new ApiError(code, 'refused', 422)), code).toEqual(both);
    }
    // A create carries no version, so it is never stale; a body refused says nothing moved.
    for (const code of [ErrorCodes.STALE_DOCUMENT, ErrorCodes.VALIDATION_FAILED]) {
      expect(rereadAfterCreate(new ApiError(code, 'refused', 422)), code).toEqual([]);
    }
  });

  /** What the server answers when it breaks, which it may do once the write is stored. */
  const broken = new ApiError(ErrorCodes.INTERNAL, 'server english', 500);

  it('re-reads the queue when a create’s answer was lost, or was the server’s own error: either may have saved its draft', async () => {
    const lost = await unanswered(true);
    expect(unansweredAs(lost)).toBe('outcomeUnknown');
    expect(rereadAfterCreate(lost)).toEqual(both);
    expect(rereadAfterCreate(broken)).toEqual(both);
    // One that never left the browser saved nothing.
    const kept = await unanswered(false);
    expect(unansweredAs(kept)).toBe('notSent');
    expect(rereadAfterCreate(kept)).toEqual([]);
  });

  it('re-reads the record when an act finds it moved, and keeps the dialog’s other refusals still', () => {
    for (const code of [ErrorCodes.STALE_DOCUMENT, ErrorCodes.ADMINISTRATION_INVALID_TRANSITION]) {
      expect(rereadAfter(code, RFQ_ACT_REREADS), code).toEqual(both);
    }
    // What the draft still lacks, or a missing reason, changed nothing.
    expect(rereadAfter(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, RFQ_ACT_REREADS)).toEqual([]);
    expect(rereadAfter(ErrorCodes.ADMINISTRATION_REASON_REQUIRED, RFQ_ACT_REREADS)).toEqual([]);
    // An edit names none, so its stale refusal alone re-reads, which the editor rebases on.
    expect(rereadAfter(ErrorCodes.STALE_DOCUMENT)).toEqual(both);
    expect(rereadAfter(ErrorCodes.ADMINISTRATION_INVALID_TRANSITION)).toEqual([]);
  });

  it('re-reads what a quotation or an award was judged by, and what says it may have been stored (P3.W2)', async () => {
    const lost = await unanswered(true);
    const kept = await unanswered(false);
    const moved = [
      ErrorCodes.ADMINISTRATION_INVALID_TRANSITION,
      ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
    ];
    for (const [name, callbacks, codes, still] of [
      // A recording holds no version, and a supplier or a file already taken says the list is behind.
      [
        'record',
        recordQuotationCallbacks,
        [...moved, ErrorCodes.ADMINISTRATION_DUPLICATE],
        ErrorCodes.STALE_DOCUMENT,
      ],
      // The award goes by a version, and can be refused without it having moved.
      [
        'award',
        awardRfqCallbacks,
        [...moved, ErrorCodes.STALE_DOCUMENT],
        ErrorCodes.ADMINISTRATION_REASON_REQUIRED,
      ],
      // The signed copy's: another reader may have taken it off already (P4.W4).
      [
        'signed copy',
        rfqSignedCopyCallbacks,
        RFQ_SIGNED_COPY_REREADS,
        ErrorCodes.FILE_TYPE_NOT_ALLOWED,
      ],
    ] as const) {
      expect(rereadAfterCreate(undefined, callbacks), name).toEqual(both);
      for (const code of codes) {
        expect(
          rereadAfterCreate(new ApiError(code, 'refused', 422), callbacks),
          `${name} ${code}`,
        ).toEqual(both);
      }
      if (name === 'award') {
        expect(rereadAfterCreate(new ApiError(still, 'refused', 422), callbacks), name).toEqual([]);
      }
      expect(rereadAfterCreate(lost, callbacks), name).toEqual(both);
      expect(rereadAfterCreate(broken, callbacks), name).toEqual(both);
      expect(rereadAfterCreate(kept, callbacks), name).toEqual([]);
    }
  });

  it('re-reads a file’s replacement on what can refuse it with no version moved, and a signed copy already taken off (P3.W2)', () => {
    const { ADMINISTRATION_TRANSITION_BLOCKED, NOT_FOUND } = ErrorCodes;
    expect(rereadAfter(ADMINISTRATION_TRANSITION_BLOCKED, RFQ_JUDGED_REREADS)).toEqual(both);
    expect(rereadAfter(NOT_FOUND, RFQ_JUDGED_REREADS)).toEqual([]);
    expect(rereadAfter(NOT_FOUND, RFQ_SIGNED_COPY_REREADS)).toEqual(both);
    expect(rereadAfter(ADMINISTRATION_TRANSITION_BLOCKED, RFQ_SIGNED_COPY_REREADS)).toEqual([]);
    for (const list of [RFQ_JUDGED_REREADS, RFQ_SIGNED_COPY_REREADS]) {
      expect(list).toEqual(expect.arrayContaining([...RFQ_ACT_REREADS]));
    }
  });
});

describe('a purchase order write’s refusal (P4.W2)', () => {
  const all = [
    administrationKeys.purchaseOrders,
    administrationKeys.purchaseRequests,
    administrationKeys.rfqs,
    // What is on order, beside what the stores hold (P5.2).
    administrationKeys.stock,
    // What a draft receipt says is still to come of it (P5.6).
    administrationKeys.goodsReceipts,
    // What waits on senior management, whose page lists the company's rung (P4.8).
    ['executive', 'decisions'],
  ];
  const { INTERNAL, STALE_DOCUMENT, ADMINISTRATION_TRANSITION_BLOCKED } = ErrorCodes;
  const rereads = (callbacks: WriteCallbacks, qc: QueryClient, error?: Error): unknown[] => {
    const spy = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue(undefined);
    if (error === undefined) callbacks.onSuccess();
    else callbacks.onError(error);
    return spy.mock.calls.map(([filters]) => filters?.queryKey);
  };

  it('re-reads what it was judged by, and what says that it may have been stored', () => {
    for (const make of [
      createPurchaseOrderCallbacks,
      submitPurchaseOrderCallbacks,
      // What is left of a line may have been cancelled, or received, since (P4.W3).
      cancelPurchaseOrderRemainderCallbacks,
      // A store may have posted a receipt on the order, or drafted one, since (P5.W5b).
      endPurchaseOrderCallbacks,
    ]) {
      const after = (error?: Error): unknown[] => {
        const qc = new QueryClient();
        return rereads(make(qc), qc, error);
      };
      expect(after()).toEqual(all);
      for (const code of [
        STALE_DOCUMENT,
        ErrorCodes.ADMINISTRATION_INVALID_TRANSITION,
        ADMINISTRATION_TRANSITION_BLOCKED,
        ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE,
        // The server broke, which it may do once the write is stored.
        INTERNAL,
      ]) {
        expect(after(new ApiError(code, 'refused', code === INTERNAL ? 500 : 422)), code).toEqual(
          all,
        );
      }
      // A body refused, or a key not held, says nothing moved.
      for (const code of [ErrorCodes.VALIDATION_FAILED, ErrorCodes.FORBIDDEN]) {
        expect(after(new ApiError(code, 'refused', 422)), code).toEqual([]);
      }
    }
  });

  it('re-reads after an edit on what can refuse it, and on nothing lost: its next save is found stale', () => {
    const after = (code: string, status = 422): unknown[] => {
      const qc = new QueryClient();
      const callbacks = writeCallbacks(qc, PURCHASE_ORDER_SUBTREES, PURCHASE_ORDER_JUDGED_REREADS);
      return rereads(callbacks, qc, new ApiError(code, 'refused', status));
    };
    expect(after(STALE_DOCUMENT)).toEqual(all);
    expect(after(ADMINISTRATION_TRANSITION_BLOCKED)).toEqual(all);
    expect(after(INTERNAL, 500)).toEqual([]);
  });

  it('re-reads after a decision, a return or an issue on what says the order moved, and on what may have landed (P4.W3, P4.W4)', () => {
    const after = (error?: Error): unknown[] => {
      const qc = new QueryClient();
      return rereads(actPurchaseOrderCallbacks(qc), qc, error);
    };
    const refused = (code: string, status = 422): unknown[] =>
      after(new ApiError(code, 'refused', status));
    expect(after()).toEqual(all);
    for (const code of [
      STALE_DOCUMENT,
      ErrorCodes.ADMINISTRATION_INVALID_TRANSITION,
      // Somebody else settled the step first.
      ErrorCodes.ADMINISTRATION_APPROVAL_NOT_PENDING,
    ]) {
      expect(refused(code), code).toEqual(all);
    }
    expect(refused(INTERNAL, 500)).toEqual(all);
    // A reason missing, a department out of its branch, or a key not held: the order stands as it did.
    for (const code of [ADMINISTRATION_TRANSITION_BLOCKED, ErrorCodes.FORBIDDEN]) {
      expect(refused(code), code).toEqual([]);
    }
  });

  const { FORBIDDEN, NOT_FOUND, VALIDATION_FAILED, ADMINISTRATION_INVALID_TRANSITION } = ErrorCodes;
  it.each([
    {
      name: 'the signed copy filed or taken off',
      make: purchaseOrderSignedCopyCallbacks,
      // Taken off by another reader already, too.
      moved: [STALE_DOCUMENT, ADMINISTRATION_INVALID_TRANSITION, NOT_FOUND],
      // A file refused for itself, one of another's, or a key not held.
      still: [
        VALIDATION_FAILED,
        FORBIDDEN,
        ErrorCodes.FILE_TYPE_NOT_ALLOWED,
        ErrorCodes.FILE_TOO_LARGE,
        ErrorCodes.BUSINESS_RULE_VIOLATION,
        ADMINISTRATION_TRANSITION_BLOCKED,
      ],
    },
    {
      name: 'a print',
      make: printPurchaseOrderCallbacks,
      // No such paper now, or an order out of the key's reach.
      moved: [ADMINISTRATION_TRANSITION_BLOCKED, FORBIDDEN, NOT_FOUND],
      still: [VALIDATION_FAILED, STALE_DOCUMENT],
    },
  ])(
    're-reads after $name on what says the record is behind, and on what may have landed (P4.W4)',
    async ({ make, moved, still }) => {
      const after = (error?: Error): unknown[] => {
        const qc = new QueryClient();
        return rereads(make(qc), qc, error);
      };
      expect(after()).toEqual(all);
      for (const code of moved) {
        expect(after(new ApiError(code, 'refused', 422)), code).toEqual(all);
      }
      expect(after(new ApiError(INTERNAL, 'broken', 500))).toEqual(all);
      // One whose answer was lost may have landed; one that never left the browser did not.
      expect(after(await unanswered(true))).toEqual(all);
      expect(after(await unanswered(false))).toEqual([]);
      for (const code of still) {
        expect(after(new ApiError(code, 'refused', 422)), code).toEqual([]);
      }
    },
  );
});

describe('a cancel of what is left of a purchase request (P4.W3)', () => {
  it('re-reads the requests on what an order may have taken since, and on what may have landed', () => {
    const after = (error?: Error): unknown[] => {
      const qc = new QueryClient();
      const spy = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue(undefined);
      const callbacks = cancelPurchaseRequestRemainderCallbacks(qc);
      if (error === undefined) callbacks.onSuccess();
      else callbacks.onError(error);
      return spy.mock.calls.map(([filters]) => filters?.queryKey);
    };
    const requests = [administrationKeys.purchaseRequests];
    expect(after()).toEqual(requests);
    for (const [code, status] of [
      [ErrorCodes.STALE_DOCUMENT, 409],
      [ErrorCodes.ADMINISTRATION_INVALID_TRANSITION, 422],
      [ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 422],
      [ErrorCodes.INTERNAL, 500],
    ] as const) {
      expect(after(new ApiError(code, 'refused', status)), code).toEqual(requests);
    }
    expect(after(new ApiError(ErrorCodes.FORBIDDEN, 'refused', 403))).toEqual([]);
  });
});

describe('the editor’s re-read after a stale save', () => {
  /** Each read of the record, answered when the case says. */
  const reads = (): ((dto: AdministrationPurchaseRequestDetailDto) => void)[] => {
    const answers: ((dto: AdministrationPurchaseRequestDetailDto) => void)[] = [];
    vi.mocked(requestsApi.getPurchaseRequest)
      .mockReset()
      .mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    return answers;
  };

  it('waits for the branch signal’s read that cancels the one it joined, rather than call the request unread', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    const key = purchaseRequestKey('pr-1');
    qc.setQueryData(key, purchaseRequestDetail({ version: 1 }));
    // The editor holds the record open, as `usePurchaseRequest` does.
    const open = new QueryObserver(qc, {
      queryKey: key,
      queryFn: () => requestsApi.getPurchaseRequest('pr-1'),
      staleTime: Infinity,
    });
    const unsubscribe = open.subscribe(() => undefined);
    const answers = reads();
    // The save's 409 re-reads the subtree (the write hook), and the editor's re-read joins it.
    writeCallbacks(qc, PURCHASE_REQUEST_SUBTREES).onError(
      new ApiError(ErrorCodes.STALE_DOCUMENT, 'moved', 409),
    );
    const reading = rereadPurchaseRequest(qc, 'pr-1').then(
      (dto) => dto.version,
      (error: unknown) => error,
    );
    expect(answers).toHaveLength(1);
    // Another request in the branch changes meanwhile: its signal's sweep cancels that read for
    // its own (`cancelRefetch`).
    createRealtimeInvalidator(qc, {
      isHidden: () => false,
      throttled: [],
      isStaleOnly: () => false,
    }).invalidate(keysForTopic('administration.purchaseRequest'));
    expect(answers).toHaveLength(2);
    // The cancelled read is let go before either answers: the re-read joins the signal's, and
    // asks the server nothing more.
    await new Promise((settled) => setTimeout(settled, 0));
    expect(answers).toHaveLength(2);
    answers[0]?.(purchaseRequestDetail({ version: 2 }));
    answers[1]?.(purchaseRequestDetail({ version: 3 }));
    // Answered by the read that is still running, never a cancellation: the editor rebases on it.
    await expect(reading).resolves.toBe(3);
    unsubscribe();
  });

  it('does the same for an RFQ, whose editor rebases as the request’s does (P3.W1)', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    const key = rfqKey('rfq-1');
    qc.setQueryData(key, rfqDetail({ version: 1 }));
    const open = new QueryObserver(qc, {
      queryKey: key,
      queryFn: () => rfqsApi.getRfq('rfq-1'),
      staleTime: Infinity,
    });
    const unsubscribe = open.subscribe(() => undefined);
    const answers: ((dto: AdministrationRfqDetailDto) => void)[] = [];
    vi.mocked(rfqsApi.getRfq)
      .mockReset()
      .mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    writeCallbacks(qc, RFQ_SUBTREES).onError(new ApiError(ErrorCodes.STALE_DOCUMENT, 'moved', 409));
    const reading = rereadRfq(qc, 'rfq-1').then(
      (dto) => dto.version,
      (error: unknown) => error,
    );
    expect(answers).toHaveLength(1);
    createRealtimeInvalidator(qc, {
      isHidden: () => false,
      throttled: [],
      isStaleOnly: () => false,
    }).invalidate(keysForTopic('administration.rfq'));
    expect(answers).toHaveLength(2);
    await new Promise((settled) => setTimeout(settled, 0));
    expect(answers).toHaveLength(2);
    answers[0]?.(rfqDetail({ version: 2 }));
    answers[1]?.(rfqDetail({ version: 3 }));
    await expect(reading).resolves.toBe(3);
    unsubscribe();
    // And a read that failed is still a failure.
    vi.mocked(rfqsApi.getRfq)
      .mockReset()
      .mockRejectedValue(new ApiError(ErrorCodes.NOT_FOUND, 'gone', 404));
    await expect(rereadRfq(new QueryClient(), 'rfq-1')).rejects.toBeInstanceOf(ApiError);
  });

  it('asks for the RFQ again when the read it joined was let go with none in its place', async () => {
    // The installed TanStack Query hands a cancelled read's caller the one that replaced it, so the
    // case above passes without the catch; a read dropped with its query has none to be handed.
    const qc = new QueryClient();
    const answers: ((dto: AdministrationRfqDetailDto) => void)[] = [];
    vi.mocked(rfqsApi.getRfq)
      .mockReset()
      .mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    const reading = rereadRfq(qc, 'rfq-1').then(
      (dto) => dto.version,
      (error: unknown) => error,
    );
    expect(answers).toHaveLength(1);
    qc.removeQueries({ queryKey: rfqKey('rfq-1') });
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    answers[1]?.(rfqDetail({ version: 3 }));
    await expect(reading).resolves.toBe(3);
  });

  it('does the same for a purchase order, whose editor merges over it (P4.W2)', async () => {
    const qc = new QueryClient();
    const answers: ((dto: AdministrationPurchaseOrderDetailDto) => void)[] = [];
    vi.mocked(ordersApi.getPurchaseOrder)
      .mockReset()
      .mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    const reading = rereadPurchaseOrder(qc, 'po-1').then(
      (dto) => dto.version,
      (error: unknown) => error,
    );
    expect(answers).toHaveLength(1);
    qc.removeQueries({ queryKey: purchaseOrderKey('po-1') });
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    answers[1]?.(orderDetail({ version: 3 }));
    await expect(reading).resolves.toBe(3);
    // One that failed rejects: the editor merges nothing over an order it did not read.
    vi.mocked(ordersApi.getPurchaseOrder)
      .mockReset()
      .mockRejectedValue(new ApiError(ErrorCodes.INTERNAL, 'x', 500));
    await expect(rereadPurchaseOrder(new QueryClient(), 'po-1')).rejects.toBeInstanceOf(ApiError);
  });

  it('does the same for a stock adjustment, whose editor merges over it (P5.W1c)', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    const answers: ((dto: AdministrationStockAdjustmentDetailDto) => void)[] = [];
    vi.mocked(adjustmentsApi.getStockAdjustment)
      .mockReset()
      .mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    const reading = rereadStockAdjustment(qc, 'adj-1').then(
      (dto) => dto.version,
      (error: unknown) => error,
    );
    expect(answers).toHaveLength(1);
    qc.removeQueries({ queryKey: stockAdjustmentKey('adj-1') });
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    answers[1]?.(adjustmentDraft({ version: 3 }));
    await expect(reading).resolves.toBe(3);
    // Held fresh, it is asked for all the same: what is held is what was refused as stale.
    qc.setQueryDefaults(stockAdjustmentKey('adj-1'), { staleTime: Infinity });
    vi.mocked(adjustmentsApi.getStockAdjustment).mockResolvedValue(adjustmentDraft({ version: 4 }));
    await expect(rereadStockAdjustment(qc, 'adj-1')).resolves.toMatchObject({ version: 4 });
    vi.mocked(adjustmentsApi.getStockAdjustment)
      .mockReset()
      .mockRejectedValue(new ApiError(ErrorCodes.INTERNAL, 'x', 500));
    await expect(rereadStockAdjustment(new QueryClient(), 'adj-1')).rejects.toBeInstanceOf(
      ApiError,
    );
  });

  it('does the same for an opening balance, whose editor merges over it (P5.W2)', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    const answers: ((dto: AdministrationOpeningBalanceDetailDto) => void)[] = [];
    vi.mocked(openingsApi.getOpeningBalance)
      .mockReset()
      .mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    const reading = rereadOpeningBalance(qc, 'ob-1').then(
      (dto) => dto.version,
      (error: unknown) => error,
    );
    expect(answers).toHaveLength(1);
    qc.removeQueries({ queryKey: openingBalanceKey('ob-1') });
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    answers[1]?.(openingDraft({ version: 3 }));
    await expect(reading).resolves.toBe(3);
    // Held fresh, it is asked for all the same: what is held is what was refused as stale.
    qc.setQueryDefaults(openingBalanceKey('ob-1'), { staleTime: Infinity });
    vi.mocked(openingsApi.getOpeningBalance).mockResolvedValue(openingDraft({ version: 4 }));
    await expect(rereadOpeningBalance(qc, 'ob-1')).resolves.toMatchObject({ version: 4 });
    vi.mocked(openingsApi.getOpeningBalance)
      .mockReset()
      .mockRejectedValue(new ApiError(ErrorCodes.INTERNAL, 'x', 500));
    await expect(rereadOpeningBalance(new QueryClient(), 'ob-1')).rejects.toBeInstanceOf(ApiError);
  });

  it('does the same for a goods receipt, whose editor merges over it (P5.W3b)', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    const answers: ((dto: AdministrationGoodsReceiptDetailDto) => void)[] = [];
    vi.mocked(receiptsApi.getGoodsReceipt)
      .mockReset()
      .mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    const reading = rereadGoodsReceipt(qc, 'gr-1').then(
      (dto) => dto.version,
      (error: unknown) => error,
    );
    expect(answers).toHaveLength(1);
    qc.removeQueries({ queryKey: goodsReceiptKey('gr-1') });
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    answers[1]?.(receiptDraft({ version: 3 }));
    await expect(reading).resolves.toBe(3);
    // Held fresh, it is asked for all the same: what is held is what was refused as stale.
    qc.setQueryDefaults(goodsReceiptKey('gr-1'), { staleTime: Infinity });
    vi.mocked(receiptsApi.getGoodsReceipt).mockResolvedValue(receiptDraft({ version: 4 }));
    await expect(rereadGoodsReceipt(qc, 'gr-1')).resolves.toMatchObject({ version: 4 });
    vi.mocked(receiptsApi.getGoodsReceipt)
      .mockReset()
      .mockRejectedValue(new ApiError(ErrorCodes.INTERNAL, 'x', 500));
    await expect(rereadGoodsReceipt(new QueryClient(), 'gr-1')).rejects.toBeInstanceOf(ApiError);
  });

  it('does the same for a supplier return, whose editor merges over it (P5.W4b)', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    const answers: ((dto: AdministrationSupplierReturnDetailDto) => void)[] = [];
    vi.mocked(returnsApi.getSupplierReturn)
      .mockReset()
      .mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    const reading = rereadSupplierReturn(qc, 'sr-1').then(
      (dto) => dto.version,
      (error: unknown) => error,
    );
    expect(answers).toHaveLength(1);
    qc.removeQueries({ queryKey: supplierReturnKey('sr-1') });
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    answers[1]?.(returnDraft({ version: 3 }));
    await expect(reading).resolves.toBe(3);
    // Held fresh, it is asked for all the same: what is held is what was refused as stale.
    qc.setQueryDefaults(supplierReturnKey('sr-1'), { staleTime: Infinity });
    vi.mocked(returnsApi.getSupplierReturn).mockResolvedValue(returnDraft({ version: 4 }));
    await expect(rereadSupplierReturn(qc, 'sr-1')).resolves.toMatchObject({ version: 4 });
    vi.mocked(returnsApi.getSupplierReturn)
      .mockReset()
      .mockRejectedValue(new ApiError(ErrorCodes.INTERNAL, 'x', 500));
    await expect(rereadSupplierReturn(new QueryClient(), 'sr-1')).rejects.toBeInstanceOf(ApiError);
  });

  it('does the same for a stock issue, whose editor merges over it (P6.W3b)', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    const answers: ((dto: AdministrationStockIssueDetailDto) => void)[] = [];
    vi.mocked(issuesApi.getStockIssue)
      .mockReset()
      .mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    const reading = rereadStockIssue(qc, 'si-1').then(
      (dto) => dto.version,
      (error: unknown) => error,
    );
    expect(answers).toHaveLength(1);
    qc.removeQueries({ queryKey: stockIssueKey('si-1') });
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    answers[1]?.(issueDraft({ version: 3 }));
    await expect(reading).resolves.toBe(3);
    // Held fresh, it is asked for all the same: what is held is what was refused as stale.
    qc.setQueryDefaults(stockIssueKey('si-1'), { staleTime: Infinity });
    vi.mocked(issuesApi.getStockIssue).mockResolvedValue(issueDraft({ version: 4 }));
    await expect(rereadStockIssue(qc, 'si-1')).resolves.toMatchObject({ version: 4 });
    vi.mocked(issuesApi.getStockIssue)
      .mockReset()
      .mockRejectedValue(new ApiError(ErrorCodes.INTERNAL, 'x', 500));
    await expect(rereadStockIssue(new QueryClient(), 'si-1')).rejects.toBeInstanceOf(ApiError);
  });

  it('does the same for a stock return, whose editor merges over it (P6.W4b)', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    const answers: ((dto: AdministrationStockReturnDetailDto) => void)[] = [];
    vi.mocked(takenBackApi.getStockReturn)
      .mockReset()
      .mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    const reading = rereadStockReturn(qc, 'rt-1').then(
      (dto) => dto.version,
      (error: unknown) => error,
    );
    expect(answers).toHaveLength(1);
    qc.removeQueries({ queryKey: stockReturnKey('rt-1') });
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    answers[1]?.(stockReturnDraft({ version: 3 }));
    await expect(reading).resolves.toBe(3);
    // Held fresh, it is asked for all the same: what is held is what was refused as stale.
    qc.setQueryDefaults(stockReturnKey('rt-1'), { staleTime: Infinity });
    vi.mocked(takenBackApi.getStockReturn).mockResolvedValue(stockReturnDraft({ version: 4 }));
    await expect(rereadStockReturn(qc, 'rt-1')).resolves.toMatchObject({ version: 4 });
    vi.mocked(takenBackApi.getStockReturn)
      .mockReset()
      .mockRejectedValue(new ApiError(ErrorCodes.INTERNAL, 'x', 500));
    await expect(rereadStockReturn(new QueryClient(), 'rt-1')).rejects.toBeInstanceOf(ApiError);
  });

  it('finds a quotation in its RFQ’s list, the read that has it, and rejects one no longer there (P3.W2)', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    const answers: ((list: AdministrationQuotationDto[]) => void)[] = [];
    const list = vi
      .mocked(rfqsApi.listQuotations)
      .mockReset()
      .mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    const reading = rereadQuotation(qc, 'rfq-1', 'q-2').then(
      (dto) => dto.version,
      (error: unknown) => error,
    );
    expect(answers).toHaveLength(1);
    // Let go with none in its place, as the RFQ's own read above: it is asked for again.
    qc.removeQueries({ queryKey: rfqQuotationsKey('rfq-1') });
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    answers[1]?.([quotation(), quotation({ id: 'q-2', version: 9 })]);
    await expect(reading).resolves.toBe(9);
    list.mockResolvedValue([quotation()]);
    await expect(rereadQuotation(qc, 'rfq-1', 'q-2')).rejects.toBeInstanceOf(ApiError);
    list.mockRejectedValue(new ApiError(ErrorCodes.NOT_FOUND, 'gone', 404));
    await expect(rereadQuotation(qc, 'rfq-1', 'q-2')).rejects.toBeInstanceOf(ApiError);
  });

  it('asks for the comparison again when a file’s scan answers, which nothing signals (P3.W2)', async () => {
    const qc = new QueryClient();
    const spy = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue(undefined);
    const list = vi.mocked(rfqsApi.listQuotations).mockReset();
    const pending = quotation({ quotationFile: quotationFile({ scanStatus: 'pending' }) });
    list.mockResolvedValue([pending]);
    await rereadQuotation(qc, 'rfq-1', pending.id);
    await rereadQuotation(qc, 'rfq-1', pending.id);
    expect(spy).not.toHaveBeenCalled();
    list.mockResolvedValue([quotation()]);
    await rereadQuotation(qc, 'rfq-1', pending.id);
    expect(spy.mock.calls.map(([filters]) => filters?.queryKey)).toEqual([
      rfqComparisonKey('rfq-1'),
    ]);
  });

  it('still rejects a read that failed, so the editor says it could not read it again', async () => {
    vi.mocked(requestsApi.getPurchaseRequest)
      .mockReset()
      .mockRejectedValue(new ApiError(ErrorCodes.NOT_FOUND, 'gone', 404));
    await expect(rereadPurchaseRequest(new QueryClient(), 'pr-1')).rejects.toBeInstanceOf(ApiError);
  });

  it('does the same for the policy, which both its cards read again (P3.W3)', async () => {
    const policy = (version: number): AdministrationProcurementPolicyDto => ({
      version,
      quotationBands: [{ upTo: null, minimumQuotations: 3, approvalBand: 1, chains: [] }],
      signatories: [],
    });
    const qc = new QueryClient();
    const answers: ((dto: AdministrationProcurementPolicyDto) => void)[] = [];
    vi.mocked(policyApi.getProcurementPolicy)
      .mockReset()
      .mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    const reading = rereadProcurementPolicy(qc).then(
      (dto) => dto.version,
      (error: unknown) => error,
    );
    expect(answers).toHaveLength(1);
    // Let go with none in its place: asked again, never called unread.
    qc.removeQueries({ queryKey: procurementPolicyKey() });
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    answers[1]?.(policy(4));
    await expect(reading).resolves.toBe(4);
    // Held, it is still read again; and a read that failed is a failure.
    vi.mocked(policyApi.getProcurementPolicy).mockReset().mockResolvedValue(policy(5));
    await expect(rereadProcurementPolicy(qc)).resolves.toMatchObject({ version: 5 });
    vi.mocked(policyApi.getProcurementPolicy)
      .mockReset()
      .mockRejectedValue(new ApiError(ErrorCodes.FORBIDDEN, 'refused', 403));
    await expect(rereadProcurementPolicy(new QueryClient())).rejects.toBeInstanceOf(ApiError);
  });

  it('asks the server for the policy even where the app would call the one it holds fresh', async () => {
    // The app's own `staleTime` (`shared/lib/query-client.ts`): a bare client calls nothing fresh.
    const qc = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } });
    const policy = (version: number): AdministrationProcurementPolicyDto => ({
      version,
      quotationBands: [{ upTo: null, minimumQuotations: 3, approvalBand: 1, chains: [] }],
      signatories: [],
    });
    qc.setQueryData(procurementPolicyKey(), policy(1));
    vi.mocked(policyApi.getProcurementPolicy).mockReset().mockResolvedValue(policy(2));
    await expect(rereadProcurementPolicy(qc)).resolves.toMatchObject({ version: 2 });
    expect(policyApi.getProcurementPolicy).toHaveBeenCalledTimes(1);
  });

  it('asks once for the policy’s page, whose error has a retry of its own', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: 3 } } });
    const Page = (): null => {
      useProcurementPolicy();
      return null;
    };
    renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, createElement(Page)));
    const query = qc.getQueryCache().find({ queryKey: procurementPolicyKey() });
    expect(query?.options).toMatchObject({ retry: false });
  });
});
