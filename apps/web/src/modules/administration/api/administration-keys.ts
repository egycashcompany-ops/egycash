// The module's query keys (ADR-013), in one file because several `*-queries.ts` share them
// (administration-module-decisions-and-phases.md §19.8): `['administration', feature, kind, params]`,
// so a write invalidates exactly its own subtree. The realtime rows repeat the prefixes as literals
// (`platform/realtime/invalidation-registry.ts` imports nothing): `catalogs` and `items` for the two
// catalog topics, `items` for the item topic, `warehouses` for the warehouse topic, `suppliers` for
// the supplier topic and the item-category topic (a supplier row names its categories),
// `purchaseRequests` for the purchase-request topic (P2.W1), and `rfqs` for the RFQ topic and the
// supplier topic (P3.2) — the RFQ topic reaches `purchaseRequests` too, for the queue's hints. An
// RFQ's quotations and their comparison sit under `rfqs` (P3.W2), so the RFQ's, a quotation's and a
// supplier's signal each reach them. `procurementPolicy` is for the policy topic (P3.5), which reaches
// `rfqs` too: the comparison shows the policy's bands (P3.W2). `purchaseOrders` is for the order topic
// and the supplier topic (P4.4); the order topic reaches the requests an order buys for and its RFQ's
// record too, which name it. `stock` is for the stock topic, and for the item, unit and warehouse topics,
// whose names and minimums its lists show (P5.2); the item's card and the store's are read under it too, and
// the integrity report is not (P5.W6b). `stockAdjustments` is for the adjustment topic alone (P5.3a): each
// one keeps its store's names as its last save or its submission copied them, and its items' as its last
// save did. `openingBalances` is for the opening topic alone (P5.4), for the same reason.
// `goodsReceipts` is for the receipt topic and the order topic (P5.6): a draft's record says what is still
// to come of its order. The receipt topic reaches `purchaseOrders` in turn, where an order's record says
// what stands on it. `supplierReturns` is for the return topic and the receipt topic (P5.7): a draft's
// record says what is left to return of its receipt. The return topic reaches `goodsReceipts` in turn,
// where a receipt's record names what went back of it, and `purchaseOrders`, whose lines may bring it again.
// What a receipt has left to return sits under `goodsReceipts` (P5.W4): it says what a return would do to
// the order, and the order's topic does not reach `supplierReturns`. `materialRequests` is for the
// material-request topic, the stock-issue topic and the stock-return topic (P6.1, P6.3, P6.4a): each one keeps
// its store's names and its items' as its last save copied them, and its page names the issues on it and what
// came back of each. A request's own issues sit there too (P6.W3a), for a reader of the request who joins no
// issue's room. `stockIssues` is for the stock-issue topic and the stock-return topic, whose returns an
// issue's record names: nothing cancels a request while a draft issue stands on it, and what another issue
// takes of it arrives by that issue's own signal. `stockReturns` is for the stock-return topic alone: what
// another return brings back of an issue arrives by that return's own signal.
import {
  type AdministrationPeopleDocument,
  type AdministrationWritableWarehouseDocument,
} from '@ecms/contracts';
import { detailKey, featureKey, listKey } from '../../../shared/lib/query-keys';

export const ADMINISTRATION_MODULE = 'administration';

/** The feature subtrees a write or a signal invalidates. */
export const administrationKeys = {
  /** Units and item categories: the catalogs screen's lists and the selects' whole lists. */
  catalogs: featureKey(ADMINISTRATION_MODULE, 'catalogs'),
  /** The item register and each item's record. */
  items: featureKey(ADMINISTRATION_MODULE, 'items'),
  /** The warehouse register. */
  warehouses: featureKey(ADMINISTRATION_MODULE, 'warehouses'),
  /** The supplier register and each supplier's record, its papers included (P1b.W). */
  suppliers: featureKey(ADMINISTRATION_MODULE, 'suppliers'),
  /** The procurement policy and who signs the papers, read whole by its page (P3.5, P3.W3). */
  procurementPolicy: featureKey(ADMINISTRATION_MODULE, 'procurementPolicy'),
  /**
   * The purchase-request register and each request's record (P2.W1); the awaiting-decision list
   * and the register's grouped counts (P2.W2).
   */
  purchaseRequests: featureKey(ADMINISTRATION_MODULE, 'purchaseRequests'),
  /** The RFQ register and each RFQ's record (P3.2, P3.W1), its quotations and comparison (P3.W2). */
  rfqs: featureKey(ADMINISTRATION_MODULE, 'rfqs'),
  /** The purchase orders' register, each one's record, and what its draft may take (P4.W1). */
  purchaseOrders: featureKey(ADMINISTRATION_MODULE, 'purchaseOrders'),
  /** What each store holds of each item, the movements that made it so (P5.2), and the cards of both. */
  stock: featureKey(ADMINISTRATION_MODULE, 'stock'),
  /** The stock adjustments' register and each one's record (P5.3a). */
  stockAdjustments: featureKey(ADMINISTRATION_MODULE, 'stockAdjustments'),
  /** The opening balances' register and each one's record (P5.4, P5.W2). */
  openingBalances: featureKey(ADMINISTRATION_MODULE, 'openingBalances'),
  /** The goods receipts' register, each one's record, and what is due and what may go back (P5.6, P5.W3). */
  goodsReceipts: featureKey(ADMINISTRATION_MODULE, 'goodsReceipts'),
  /** The supplier returns' register and each one's record (P5.7, P5.W4). */
  supplierReturns: featureKey(ADMINISTRATION_MODULE, 'supplierReturns'),
  /** The material requests' register, each one's record with its issues, and what awaits a decision (P6.1). */
  materialRequests: featureKey(ADMINISTRATION_MODULE, 'materialRequests'),
  /** The stock issues' register and each one's record: a request's issues are the request's (P6.3). */
  stockIssues: featureKey(ADMINISTRATION_MODULE, 'stockIssues'),
  /** The stock returns' register and each one's record (P6.4a). */
  stockReturns: featureKey(ADMINISTRATION_MODULE, 'stockReturns'),
} as const;

/** One page of a catalogs tab — `kind` keeps the two tabs apart. */
export const catalogListKey = (params: object): readonly unknown[] =>
  listKey(ADMINISTRATION_MODULE, 'catalogs', params);

/** A catalog read whole, for a select — under `catalogs`, so a unit or category write reaches it. */
export const wholeCatalogKey = (kind: 'unit' | 'category'): readonly unknown[] =>
  listKey(ADMINISTRATION_MODULE, 'catalogs', { whole: kind });

export const itemListKey = (params: object): readonly unknown[] =>
  listKey(ADMINISTRATION_MODULE, 'items', params);

export const itemKey = (id: string): readonly unknown[] =>
  detailKey(ADMINISTRATION_MODULE, 'items', id);

export const warehouseListKey = (params: object): readonly unknown[] =>
  listKey(ADMINISTRATION_MODULE, 'warehouses', params);

/** One warehouse, re-read after a stale save — under `warehouses`, so its writes reach it. */
export const warehouseKey = (id: string): readonly unknown[] =>
  detailKey(ADMINISTRATION_MODULE, 'warehouses', id);

/**
 * The stores a document's writer may pick (P5.W1c), one answer for each document: under `warehouses`,
 * unlike the branches below, since a store opened or retired changes them.
 */
export const writableWarehousesKey = (
  of: AdministrationWritableWarehouseDocument,
): readonly unknown[] => listKey(ADMINISTRATION_MODULE, 'warehouses', { writable: of });

/**
 * The stores a material request may ask (P6.W2): of the branch a new one would be filed in, or of a draft's.
 * Under `warehouses`, as the writer's stores are, for a store opened or retired changes them.
 */
export const requestableWarehousesKey = (materialRequestId?: string): readonly unknown[] =>
  listKey(ADMINISTRATION_MODULE, 'warehouses', { requestable: materialRequestId ?? null });

/**
 * What the reader may do per branch (`GET /administration/warehouses/branch-options`). Its own
 * subtree: no warehouse write changes a key's reach, so no warehouse signal refetches it.
 */
export const warehouseBranchOptionsKey = (): readonly unknown[] =>
  listKey(ADMINISTRATION_MODULE, 'warehouseBranchOptions');

export const supplierListKey = (params: object): readonly unknown[] =>
  listKey(ADMINISTRATION_MODULE, 'suppliers', params);

export const supplierKey = (id: string): readonly unknown[] =>
  detailKey(ADMINISTRATION_MODULE, 'suppliers', id);

export const purchaseRequestListKey = (params: object): readonly unknown[] =>
  listKey(ADMINISTRATION_MODULE, 'purchaseRequests', params);

/** One request's record — under `purchaseRequests`, so the branch signal and its acts re-read it. */
export const purchaseRequestKey = (id: string): readonly unknown[] =>
  detailKey(ADMINISTRATION_MODULE, 'purchaseRequests', id);

/**
 * One page of the requests awaiting a decision within the reader's `.approve` reach (P2.W2) —
 * under `purchaseRequests`, so the branch signal and every act on a request re-read it.
 */
export const awaitingDecisionKey = (params: object): readonly unknown[] =>
  listKey(ADMINISTRATION_MODULE, 'purchaseRequests', { awaiting: params });

/** The register's grouped counts under its filters (P2.W2) — under `purchaseRequests` too. */
export const purchaseRequestSummaryKey = (params: object): readonly unknown[] =>
  listKey(ADMINISTRATION_MODULE, 'purchaseRequests', { summary: params });

/**
 * One page of what the reader may still source (P3.W1) — a purchase-request read, so it sits under
 * `purchaseRequests`: that document's signal and every RFQ write, which books or frees its lines,
 * re-read it.
 */
export const awaitingSourcingKey = (params: object): readonly unknown[] =>
  listKey(ADMINISTRATION_MODULE, 'purchaseRequests', { sourcing: params });

export const materialRequestListKey = (params: object): readonly unknown[] =>
  listKey(ADMINISTRATION_MODULE, 'materialRequests', params);

/** One material request's record (P6.W1a) — under `materialRequests`, so the branch signal re-reads it. */
export const materialRequestKey = (id: string): readonly unknown[] =>
  detailKey(ADMINISTRATION_MODULE, 'materialRequests', id);

/** One page of the material requests awaiting a decision within the reader's `.approve` reach (P6.W1a). */
export const materialRequestsAwaitingDecisionKey = (params: object): readonly unknown[] =>
  listKey(ADMINISTRATION_MODULE, 'materialRequests', { awaiting: params });

export const rfqListKey = (params: object): readonly unknown[] =>
  listKey(ADMINISTRATION_MODULE, 'rfqs', params);

/** One RFQ's record (P3.W1) — under `rfqs`, so the branch signal and its acts re-read it. */
export const rfqKey = (id: string): readonly unknown[] =>
  detailKey(ADMINISTRATION_MODULE, 'rfqs', id);

/** Every quotation of one RFQ (P3.W2) — under `rfqs`, so what re-reads the record re-reads them. */
export const rfqQuotationsKey = (rfqId: string): readonly unknown[] =>
  listKey(ADMINISTRATION_MODULE, 'rfqs', { quotations: rfqId });

/** One RFQ's offers side by side (P3.W2) — under `rfqs` too: every act on it can move them. */
export const rfqComparisonKey = (rfqId: string): readonly unknown[] =>
  listKey(ADMINISTRATION_MODULE, 'rfqs', { comparison: rfqId });

export const purchaseOrderListKey = (params: object): readonly unknown[] =>
  listKey(ADMINISTRATION_MODULE, 'purchaseOrders', params);

/**
 * One page of the orders awaiting a decision within the reader's `.approve` reach (P4.W3) — under
 * `purchaseOrders`, so the order's topic and every act on one re-read it.
 */
export const purchaseOrdersAwaitingDecisionKey = (params: object): readonly unknown[] =>
  listKey(ADMINISTRATION_MODULE, 'purchaseOrders', { awaiting: params });

/** One order's record (P4.W1) — under `purchaseOrders`, so its topic and its acts re-read it. */
export const purchaseOrderKey = (id: string): readonly unknown[] =>
  detailKey(ADMINISTRATION_MODULE, 'purchaseOrders', id);

/**
 * What may still be ordered of an award: of a draft's own quotation (P4.W1), or with no draft (null)
 * of every supplier the award chose, for a new order (P4.W2). Under `purchaseOrders`: another order's
 * submission is what takes it. A purchase request's cancel lowers it too, which shows at the next
 * read: the mark is a hint, and the submission judges again.
 */
export const purchaseOrderAwardKey = (
  rfqId: string,
  purchaseOrderId: string | null,
): readonly unknown[] =>
  listKey(ADMINISTRATION_MODULE, 'purchaseOrders', { award: rfqId, purchaseOrderId });

/**
 * One page of what each store holds (P5.W1a). The stock is two lists and two cards under one subtree, so
 * each key names its own: the same page and store asked of two would share an answer.
 */
export const stockBalanceListKey = (params: object): readonly unknown[] =>
  listKey(ADMINISTRATION_MODULE, 'stock', { balances: params });

/** One page of the movements (P5.W1a), and one item's totals with it. */
export const stockMovementListKey = (params: object): readonly unknown[] =>
  listKey(ADMINISTRATION_MODULE, 'stock', { movements: params });

/** One page of an item's card (P5.W6b), with its two balances. */
export const itemCardKey = (params: object): readonly unknown[] =>
  listKey(ADMINISTRATION_MODULE, 'stock', { itemCard: params });

/** One page of a store's card (P5.W6b). */
export const warehouseCardKey = (params: object): readonly unknown[] =>
  listKey(ADMINISTRATION_MODULE, 'stock', { warehouseCard: params });

/**
 * The integrity report, of one store or of all (P5.W6b). Under no subtree that a write or a signal reaches:
 * it reads the whole ledger, and is run by a press alone.
 */
export const stockIntegrityKey = (warehouseId: string | null): readonly unknown[] =>
  listKey(ADMINISTRATION_MODULE, 'stockIntegrity', { warehouseId });

export const stockAdjustmentListKey = (params: object): readonly unknown[] =>
  listKey(ADMINISTRATION_MODULE, 'stockAdjustments', params);

/**
 * One page of the adjustments awaiting a decision within the reader's `.approve` reach (P5.W1b) — under
 * `stockAdjustments`, so the adjustment's topic and every act on one re-read it.
 */
export const stockAdjustmentsAwaitingDecisionKey = (params: object): readonly unknown[] =>
  listKey(ADMINISTRATION_MODULE, 'stockAdjustments', { awaiting: params });

/** One adjustment's record (P5.W1b) — under `stockAdjustments`, so its topic and its acts re-read it. */
export const stockAdjustmentKey = (id: string): readonly unknown[] =>
  detailKey(ADMINISTRATION_MODULE, 'stockAdjustments', id);

export const openingBalanceListKey = (params: object): readonly unknown[] =>
  listKey(ADMINISTRATION_MODULE, 'openingBalances', params);

/** One opening balance's record (P5.W2) — under `openingBalances`, so its topic and its acts re-read it. */
export const openingBalanceKey = (id: string): readonly unknown[] =>
  detailKey(ADMINISTRATION_MODULE, 'openingBalances', id);

export const goodsReceiptListKey = (params: object): readonly unknown[] =>
  listKey(ADMINISTRATION_MODULE, 'goodsReceipts', params);

/**
 * What is due at the reader's stores (P5.W3) — under `goodsReceipts`, so a receipt's topic and an order's
 * re-read it, and never the register's own page of the same params.
 */
export const receivableKey = (params: object): readonly unknown[] =>
  listKey(ADMINISTRATION_MODULE, 'goodsReceipts', { receivable: params });

/**
 * An order's receipts, by the ORDER's id (P5.W5a) — under `goodsReceipts`, so the topic of the order, of a
 * receipt and of a return each re-read it.
 */
export const orderGoodsReceiptsKey = (id: string): readonly unknown[] =>
  listKey(ADMINISTRATION_MODULE, 'goodsReceipts', { ofOrder: id });

/** One goods receipt's record (P5.W3) — under `goodsReceipts`, so its topic and its acts re-read it. */
export const goodsReceiptKey = (id: string): readonly unknown[] =>
  detailKey(ADMINISTRATION_MODULE, 'goodsReceipts', id);

/** The stock issues' register page (P6.W3a). */
export const stockIssueListKey = (params: object): readonly unknown[] =>
  listKey(ADMINISTRATION_MODULE, 'stockIssues', params);

/** One stock issue's record (P6.W3a) — under `stockIssues`, so its topic and its acts re-read it. */
export const stockIssueKey = (id: string): readonly unknown[] =>
  detailKey(ADMINISTRATION_MODULE, 'stockIssues', id);

/**
 * A material request's issues, by the REQUEST's id (P6.W3a) — under `materialRequests`, so the topic of the
 * request, of an issue and of a return each re-read it. Its first reader is who asked for the materials, who
 * may hold no permission on the issues and then hears the request's signal alone.
 */
export const requestStockIssuesKey = (id: string): readonly unknown[] =>
  listKey(ADMINISTRATION_MODULE, 'materialRequests', { issuesOf: id });

/**
 * What is left to issue of a request, by the REQUEST's id (P6.W3b) — under `materialRequests` too: it follows
 * what the request says of its lines, and names the request's drafts, which the request's signal tells of.
 */
export const issuableLinesKey = (id: string): readonly unknown[] =>
  listKey(ADMINISTRATION_MODULE, 'materialRequests', { issuable: id });

/**
 * What may still come back of an issue, by the ISSUE's id (P6.W4b) — under `stockIssues`: each return that is
 * posted moves it, and the topics of both re-read that subtree.
 */
export const issueReturnableLinesKey = (id: string): readonly unknown[] =>
  listKey(ADMINISTRATION_MODULE, 'stockIssues', { returnable: id });

/**
 * What is left to return of a receipt, by the RECEIPT's id (P5.W4) — under `goodsReceipts`: what would
 * become of the quantity follows the order, whose topic does not reach `supplierReturns`.
 */
export const returnableLinesKey = (id: string): readonly unknown[] =>
  listKey(ADMINISTRATION_MODULE, 'goodsReceipts', { returnable: id });

export const supplierReturnListKey = (params: object): readonly unknown[] =>
  listKey(ADMINISTRATION_MODULE, 'supplierReturns', params);

/** One supplier return's record (P5.W4) — under `supplierReturns`, so its topic and its acts re-read it. */
export const supplierReturnKey = (id: string): readonly unknown[] =>
  detailKey(ADMINISTRATION_MODULE, 'supplierReturns', id);

/** The procurement policy (P3.W3): one, so no id — under its prefix, which its signal re-reads. */
export const procurementPolicyKey = (): readonly unknown[] =>
  listKey(ADMINISTRATION_MODULE, 'procurementPolicy');

/** The platform's department options, which name a warehouse's department (§19.8). */
export const departmentOptionsKey = (): readonly unknown[] =>
  listKey(ADMINISTRATION_MODULE, 'departmentOptions');

/**
 * The same options with the retired departments too — for NAMING the one a warehouse already
 * points at, never for choosing (`/platform/departments/options?includeInactive=true`).
 */
export const departmentNamesKey = (): readonly unknown[] =>
  listKey(ADMINISTRATION_MODULE, 'departmentOptions', { includeInactive: true });

/** The people's search: the document whose form asks, whose own keys bound the answer, and what was typed. */
export const peopleSearchKey = (
  of: AdministrationPeopleDocument,
  search: string,
): readonly unknown[] => listKey(ADMINISTRATION_MODULE, 'people', { for: of, search });

/** The stock returns' register page (P6.W4a). */
export const stockReturnListKey = (params: object): readonly unknown[] =>
  listKey(ADMINISTRATION_MODULE, 'stockReturns', params);

/** One stock return's record (P6.W4a) — under `stockReturns`, so its topic and its acts re-read it. */
export const stockReturnKey = (id: string): readonly unknown[] =>
  detailKey(ADMINISTRATION_MODULE, 'stockReturns', id);
