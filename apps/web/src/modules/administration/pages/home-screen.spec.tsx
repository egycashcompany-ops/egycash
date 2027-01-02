// The Administrative Affairs home, proven against what it renders (design §13.6 F): a tile per
// screen the reader's grants open, and nothing else; the registers' real counts, each asked only
// under the key its read takes, a failed one saying so and never reading 0; the no-access panel for
// a reader who holds none; and no placeholder anywhere — not the shared `ModuleHome`, whose activity
// card is one. From P2.W2 the purchase requests' tile and their two counts — awaiting approval
// under `.view`, awaiting a decision within reach under `.approve` — and an approver who holds the
// approve key alone finds that count rather than the no-access panel (P2 plan §9.2). From P4.W3 the
// same of the purchase orders' approver, and from P5.W1b of the stock adjustments'. From P5.W3a the goods
// receipts' tile under `.view`, and what is still to come under `.create`, neither with the other's key.
// From P6.W1a the material requests' tile under `.view` and their count under `.approve`. From P6.W3a the
// stock issues' tile under `.view`, and the requests awaiting issue for whoever issues and reads them. From
// P6.W5a the balances at or below their minimum, under the key that reads the stock.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import {
  awaitingDecisionKey,
  itemListKey,
  materialRequestListKey,
  materialRequestsAwaitingDecisionKey,
  purchaseOrdersAwaitingDecisionKey,
  purchaseRequestListKey,
  receivableKey,
  stockAdjustmentsAwaitingDecisionKey,
  stockBalanceListKey,
  supplierListKey,
  warehouseListKey,
} from '../api/administration-keys';
import { useAdministrationItems } from '../api/catalog-queries';
import { useReceivable } from '../api/goods-receipts-queries';
import {
  useMaterialRequests,
  useMaterialRequestsAwaitingDecision,
} from '../api/material-requests-queries';
import { usePurchaseOrdersAwaitingDecision } from '../api/purchase-orders-queries';
import {
  usePurchaseRequests,
  usePurchaseRequestsAwaitingDecision,
} from '../api/purchase-requests-queries';
import { useStockAdjustmentsAwaitingDecision } from '../api/stock-adjustments-queries';
import { useStockBalances } from '../api/stock-queries';
import { useAdministrationWarehouses } from '../api/warehouses-queries';
import { ar, item, pageOf, renderScreen, text, warehouse } from '../screen-fixtures';
import { receivableOrder } from '../goods-receipt-fixtures';
import { materialAwaiting, materialRow } from '../material-request-fixtures';
import { supplier } from '../supplier-fixtures';
import { orderAwaiting } from '../purchase-order-fixtures';
import { requestRow } from '../purchase-request-fixtures';
import { adjustmentAwaiting, balanceRow } from '../stock-fixtures';
import {
  ADMINISTRATION_SHORTCUTS,
  AWAITING_DECISION_PARAMS,
  AWAITING_ISSUE_PARAMS,
  AdministrationHomePage,
  COUNT_LINKS,
  LOW_STOCK_PARAMS,
  PENDING_REQUESTS_PARAMS,
  RECEIVABLE_PARAMS,
} from './AdministrationHomePage';
import { withReaderDigits } from '../../../shared/lib/reader-digits-fixture';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});
// The two count reads, watched: a server render runs no query, so what the home ASKS for is read
// off the hooks' arguments — the key and whether the read is enabled.
vi.mock('../api/catalog-queries', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('../api/catalog-queries');
  return {
    ...actual,
    useAdministrationItems: vi.fn(actual.useAdministrationItems as (...args: unknown[]) => unknown),
  };
});
vi.mock('../api/warehouses-queries', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('../api/warehouses-queries');
  return {
    ...actual,
    useAdministrationWarehouses: vi.fn(
      actual.useAdministrationWarehouses as (...args: unknown[]) => unknown,
    ),
  };
});
vi.mock('../api/purchase-requests-queries', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('../api/purchase-requests-queries');
  return {
    ...actual,
    usePurchaseRequests: vi.fn(actual.usePurchaseRequests as (...args: unknown[]) => unknown),
    usePurchaseRequestsAwaitingDecision: vi.fn(
      actual.usePurchaseRequestsAwaitingDecision as (...args: unknown[]) => unknown,
    ),
  };
});
vi.mock('../api/purchase-orders-queries', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('../api/purchase-orders-queries');
  return {
    ...actual,
    usePurchaseOrdersAwaitingDecision: vi.fn(
      actual.usePurchaseOrdersAwaitingDecision as (...args: unknown[]) => unknown,
    ),
  };
});
vi.mock('../api/stock-adjustments-queries', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('../api/stock-adjustments-queries');
  return {
    ...actual,
    useStockAdjustmentsAwaitingDecision: vi.fn(
      actual.useStockAdjustmentsAwaitingDecision as (...args: unknown[]) => unknown,
    ),
  };
});
vi.mock('../api/material-requests-queries', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('../api/material-requests-queries');
  return {
    ...actual,
    useMaterialRequests: vi.fn(actual.useMaterialRequests as (...args: unknown[]) => unknown),
    useMaterialRequestsAwaitingDecision: vi.fn(
      actual.useMaterialRequestsAwaitingDecision as (...args: unknown[]) => unknown,
    ),
  };
});
vi.mock('../api/goods-receipts-queries', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('../api/goods-receipts-queries');
  return {
    ...actual,
    useReceivable: vi.fn(actual.useReceivable as (...args: unknown[]) => unknown),
  };
});
vi.mock('../api/stock-queries', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('../api/stock-queries');
  return {
    ...actual,
    useStockBalances: vi.fn(actual.useStockBalances as (...args: unknown[]) => unknown),
  };
});
const itemRead = vi.mocked(useAdministrationItems);
const warehouseRead = vi.mocked(useAdministrationWarehouses);
const pendingRead = vi.mocked(usePurchaseRequests);
const awaitingRead = vi.mocked(usePurchaseRequestsAwaitingDecision);
const ordersAwaitingRead = vi.mocked(usePurchaseOrdersAwaitingDecision);
const adjustmentsAwaitingRead = vi.mocked(useStockAdjustmentsAwaitingDecision);
const materialsAwaitingRead = vi.mocked(useMaterialRequestsAwaitingDecision);
const awaitingIssueRead = vi.mocked(useMaterialRequests);
const receivableRead = vi.mocked(useReceivable);
const lowStockRead = vi.mocked(useStockBalances);

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'AdministrationHomePage.tsx'), 'utf8');

const COUNT = { page: 1, pageSize: 1, isActive: true };

const render = (
  keys: string[],
  seed: readonly (readonly [readonly unknown[], unknown])[] = [
    [warehouseListKey(COUNT), pageOf([warehouse()], 7)],
    [itemListKey(COUNT), pageOf([item()], 1250)],
    [supplierListKey(COUNT), pageOf([supplier()], 42)],
    [purchaseRequestListKey(PENDING_REQUESTS_PARAMS), pageOf([requestRow()], 9)],
    [awaitingDecisionKey(AWAITING_DECISION_PARAMS), pageOf([requestRow()], 4)],
    [purchaseOrdersAwaitingDecisionKey(AWAITING_DECISION_PARAMS), pageOf([orderAwaiting()], 3)],
    [
      stockAdjustmentsAwaitingDecisionKey(AWAITING_DECISION_PARAMS),
      pageOf([adjustmentAwaiting()], 6),
    ],
    [
      materialRequestsAwaitingDecisionKey(AWAITING_DECISION_PARAMS),
      pageOf([materialAwaiting()], 8),
    ],
    [materialRequestListKey(AWAITING_ISSUE_PARAMS), pageOf([materialRow()], 2)],
    [receivableKey(RECEIVABLE_PARAMS), pageOf([receivableOrder()], 5)],
    [stockBalanceListKey(LOW_STOCK_PARAMS), pageOf([balanceRow()], 11)],
  ],
  failing: readonly (readonly unknown[])[] = [],
): string =>
  renderScreen({
    element: <AdministrationHomePage />,
    route: '/administration',
    path: '/administration',
    keys,
    seed,
    failing,
  });

const PR_VIEW = 'administrationPurchaseRequest.view';
const PR_APPROVE = 'administrationPurchaseRequest.approve';
const RFQ_VIEW = 'administrationRfq.view';
const PO_VIEW = 'administrationPurchaseOrder.view';
const PO_APPROVE = 'administrationPurchaseOrder.approve';
const STOCK_VIEW = 'administrationStock.view';
const GR_VIEW = 'administrationGoodsReceipt.view';
const GR_CREATE = 'administrationGoodsReceipt.create';
const SR_VIEW = 'administrationSupplierReturn.view';
const ADJ_VIEW = 'administrationStockAdjustment.view';
const ADJ_APPROVE = 'administrationStockAdjustment.approve';
const MR_VIEW = 'administrationMaterialRequest.view';
const MR_APPROVE = 'administrationMaterialRequest.approve';
const ISS_VIEW = 'administrationStockIssue.view';
const ISS_CREATE = 'administrationStockIssue.create';
const RTN_VIEW = 'administrationStockReturn.view';
const RTN_CREATE = 'administrationStockReturn.create';
const POLICY_MANAGE = 'administrationProcurementPolicy.manage';

const ALL = [
  'administrationWarehouse.view',
  'administrationItem.view',
  'administrationCatalog.manage',
  'administrationSupplier.view',
  PR_VIEW,
  PR_APPROVE,
  RFQ_VIEW,
  PO_VIEW,
  PO_APPROVE,
  STOCK_VIEW,
  GR_VIEW,
  GR_CREATE,
  SR_VIEW,
  ADJ_VIEW,
  ADJ_APPROVE,
  MR_VIEW,
  MR_APPROVE,
  ISS_VIEW,
  ISS_CREATE,
  RTN_VIEW,
  POLICY_MANAGE,
];

describe('the Administrative Affairs home', () => {
  it('is titled as the module, with no breadcrumb and no filter', () => {
    const html = render(ALL);
    expect(html).toMatch(new RegExp(`<h1[^>]*>${ar('administration.home.title')}</h1>`, 'u'));
    expect(html).not.toContain('aria-label="breadcrumb"');
    expect(SOURCE).not.toContain('FilterBar');
  });

  it('draws a tile for each screen the grants open, and none for the others', () => {
    const all = render(ALL);
    for (const card of ADMINISTRATION_SHORTCUTS) {
      expect(all).toContain(`href="${card.to}"`);
      expect(all).toContain(ar(card.descKey));
    }
    const catalogsOnly = render(['administrationCatalog.manage']);
    expect(catalogsOnly).toContain('href="/administration/catalogs"');
    expect(catalogsOnly).not.toContain('href="/administration/items"');
    expect(catalogsOnly).not.toContain('href="/administration/warehouses"');
    // The catalogs' key reads no register, so no count is asked for or drawn.
    expect(catalogsOnly).not.toContain('data-administration-counts');
  });

  it('counts the live rows of each register the reader may read, in the reader’s digits', () => {
    const html = render(ALL);
    expect(text(html)).toContain(ar('administration.home.activeWarehouses'));
    expect(text(html)).toContain(`${ar('administration.home.activeWarehouses')}7`);
    expect(text(html)).toContain(ar('administration.home.activeItems'));
    expect(text(html)).toContain('1,250');
    // «الأرقام»: Arabic-Indic for a reader who chose them.
    const arabic = withReaderDigits('arab', () => render(ALL));
    expect(text(arabic)).toContain('٧');
    expect(text(arabic)).toContain('١٬٢٥٠');
    const itemsOnly = render(['administrationItem.view']);
    expect(itemsOnly).toContain(ar('administration.home.activeItems'));
    expect(itemsOnly).not.toContain(ar('administration.home.activeWarehouses'));
    expect(itemsOnly).not.toContain(ar('administration.home.activeSuppliers'));
  });

  it('gives the supplier register its tile and its live count, under its own key (P1b.W)', () => {
    const html = render(['administrationSupplier.view']);
    expect(html).toContain('href="/administration/suppliers"');
    expect(html).toContain(ar('administration.home.cards.suppliers'));
    expect(text(html)).toContain(ar('administration.home.activeSuppliers'));
    expect(text(html)).toContain('42');
    expect(html).not.toContain('href="/administration/items"');
    expect(html).not.toContain(ar('administration.home.activeItems'));
  });

  it('asks each count only under the key its read takes — never a read the server refuses', () => {
    itemRead.mockClear();
    warehouseRead.mockClear();
    render(['administrationItem.view']);
    expect(itemRead).toHaveBeenCalledWith(COUNT, true);
    expect(warehouseRead).toHaveBeenCalledWith(COUNT, false);
    expect(warehouseRead).not.toHaveBeenCalledWith(COUNT, true);
    itemRead.mockClear();
    warehouseRead.mockClear();
    render(['administrationWarehouse.view']);
    expect(warehouseRead).toHaveBeenCalledWith(COUNT, true);
    expect(itemRead).not.toHaveBeenCalledWith(COUNT, true);
  });

  it('opens each count on the view it counts, never on the reader’s remembered filters', () => {
    const html = render(ALL);
    expect(COUNT_LINKS).toEqual({
      warehouses: '/administration/warehouses?active=true',
      items: '/administration/items?active=true',
      suppliers: '/administration/suppliers?active=true',
      purchaseRequests: '/administration/purchase-requests?status=pendingApproval',
      awaitingDecision: '/administration/purchase-requests/awaiting-decision',
      ordersAwaitingDecision: '/administration/purchase-orders/awaiting-decision',
      adjustmentsAwaitingDecision: '/administration/stock-adjustments/awaiting-decision',
      materialRequestsAwaitingDecision: '/administration/material-requests/awaiting-decision',
      // The register as its own button opens it: approved, with something left to issue.
      awaitingIssue:
        '/administration/material-requests?status=approved&issue=notIssued%2CpartiallyIssued',
      // Its list remembers filters and takes none that says «all»: the page alone keeps the address
      // from being bare, and a store looked at yesterday from narrowing what was counted.
      receivable: '/administration/goods-receipts/receivable?page=1',
      // The balances under the filter that says it: what has run out is among them.
      lowStock: '/administration/stock?level=low',
    });
    expect(html).toContain('href="/administration/warehouses?active=true"');
    expect(html).toContain('href="/administration/items?active=true"');
    expect(html).toContain('href="/administration/suppliers?active=true"');
    expect(html).toContain('href="/administration/purchase-requests?status=pendingApproval"');
    expect(html).toContain('href="/administration/purchase-requests/awaiting-decision"');
    expect(html).toContain('href="/administration/purchase-orders/awaiting-decision"');
    expect(html).toContain('href="/administration/stock-adjustments/awaiting-decision"');
    expect(html).toContain('href="/administration/material-requests/awaiting-decision"');
    expect(html).toContain(
      'href="/administration/material-requests?status=approved&amp;issue=notIssued%2CpartiallyIssued"',
    );
    expect(html).toContain('href="/administration/goods-receipts/receivable?page=1"');
    expect(html).toContain('href="/administration/stock?level=low"');
  });

  it('gives the purchase requests their tile and the count awaiting approval, under the read key (P2.W2)', () => {
    const html = render([PR_VIEW]);
    expect(html).toContain('href="/administration/purchase-requests"');
    expect(html).toContain(ar('administration.home.cards.purchaseRequests'));
    expect(text(html)).toContain(`${ar('administration.home.pendingPurchaseRequests')}9`);
    // The approve key's count is not the read key's.
    expect(html).not.toContain(ar('administration.home.awaitingDecision'));
    expect(html).not.toContain('href="/administration/purchase-requests/awaiting-decision"');
  });

  it('gives the requests for quotation their tile and no count (P3.W1)', () => {
    const html = render([RFQ_VIEW]);
    expect(html).toContain('href="/administration/rfqs"');
    expect(html).toContain(ar('administration.home.cards.rfqs'));
    expect(html).not.toContain('data-administration-counts');
    expect(html).not.toContain(ar('administration.home.noAccessTitle'));
    // What is still to be bought is opened from the two registers, never from here.
    expect(render(ALL)).not.toContain('awaiting-sourcing');
  });

  it('gives the purchase orders their tile, after the requests for quotation, and no count under the read key (P4.W1)', () => {
    const html = render([PO_VIEW]);
    expect(html).toContain('href="/administration/purchase-orders"');
    expect(html).toContain(ar('administration.home.cards.purchaseOrders'));
    expect(html).not.toContain('data-administration-counts');
    expect(html).not.toContain(ar('administration.home.noAccessTitle'));
    const tiles = ADMINISTRATION_SHORTCUTS.map((card) => card.to);
    expect(tiles.indexOf('/administration/purchase-orders')).toBe(
      tiles.indexOf('/administration/rfqs') + 1,
    );
  });

  it('counts the orders awaiting a decision within the reader’s reach, under the approve key alone (P4.W3)', () => {
    const html = render([PO_APPROVE]);
    expect(text(html)).toContain(`${ar('administration.home.ordersAwaitingDecision')}3`);
    expect(html).toContain('href="/administration/purchase-orders/awaiting-decision"');
    // Whoever approves orders and does not read them has no register to open, and has this count.
    expect(html).not.toContain('href="/administration/purchase-orders"');
    expect(html).not.toContain(ar('administration.home.noAccessTitle'));
    expect(html).not.toContain(ar('administration.home.awaitingDecision'));
    // After the requests', as their tiles stand.
    const all = render(ALL);
    expect(all.indexOf(ar('administration.home.ordersAwaitingDecision'))).toBeGreaterThan(
      all.indexOf(ar('administration.home.awaitingDecision')),
    );
  });

  it('gives the stock its tile, after the purchase orders (P5.W1a)', () => {
    const html = render([STOCK_VIEW]);
    expect(html).toContain('href="/administration/stock"');
    expect(html).toContain(ar('administration.nav.stock'));
    expect(html).toContain(ar('administration.home.cards.stock'));
    expect(html).not.toContain(ar('administration.home.noAccessTitle'));
    const tiles = ADMINISTRATION_SHORTCUTS.map((card) => card.to);
    expect(tiles.indexOf('/administration/stock')).toBe(
      tiles.indexOf('/administration/purchase-orders') + 1,
    );
    // And it is no other key's; the movements open from the balances, never from here.
    expect(render(ALL.filter((key) => key !== STOCK_VIEW))).not.toContain(
      'href="/administration/stock"',
    );
    expect(render(ALL)).not.toContain('/administration/stock/movements');
  });

  it('gives the goods receipts their tile, after the stock, and no count under the read key (P5.W3a)', () => {
    const html = render([GR_VIEW]);
    expect(html).toContain('href="/administration/goods-receipts"');
    expect(html).toContain(ar('administration.nav.goodsReceipts'));
    expect(html).toContain(ar('administration.home.cards.goodsReceipts'));
    expect(html).not.toContain('data-administration-counts');
    expect(html).not.toContain(ar('administration.home.noAccessTitle'));
    const tiles = ADMINISTRATION_SHORTCUTS.map((card) => card.to);
    expect(tiles.indexOf('/administration/goods-receipts')).toBe(
      tiles.indexOf('/administration/stock') + 1,
    );
    // Whoever reads the balances does not read the receipts by that.
    expect(render([STOCK_VIEW])).not.toContain('goods-receipts');
  });

  it('counts what is still to come to the reader’s stores, under the key that receives it alone (P5.W3a)', () => {
    const html = render([GR_CREATE]);
    expect(text(html)).toContain(`${ar('administration.home.dueDeliveries')}5`);
    expect(html).toContain('href="/administration/goods-receipts/receivable?page=1"');
    // Whoever receives and does not read the receipts has no register to open, and has this count.
    expect(html).not.toContain('href="/administration/goods-receipts"');
    expect(html).not.toContain(ar('administration.home.noAccessTitle'));
    expect(html).not.toContain(ar('administration.home.adjustmentsAwaitingDecision'));
    const all = render(ALL);
    expect(all.indexOf(ar('administration.home.dueDeliveries'))).toBeGreaterThan(
      all.indexOf(ar('administration.home.materialRequestsAwaitingIssue')),
    );
  });

  it('counts the balances at or below their minimum, under the key that reads the stock alone (P6.W5a)', () => {
    const named = ar('administration.home.lowStock');
    const html = render([STOCK_VIEW]);
    expect(text(html)).toContain(`${named}11`);
    expect(html).toContain('href="/administration/stock?level=low"');
    // The one count of a reader of the stock, and nobody else's.
    expect(html.match(/<a [^>]*href="[^"]*\?[^"]*"/gu)).toHaveLength(1);
    expect(render(ALL.filter((key) => key !== STOCK_VIEW))).not.toContain(named);
    // The last of the counts.
    const all = render(ALL);
    expect(all.indexOf(named)).toBeGreaterThan(
      all.indexOf(ar('administration.home.dueDeliveries')),
    );
  });

  it('gives the supplier returns their tile, after the goods receipts, and no count (P5.W4a)', () => {
    const html = render([SR_VIEW]);
    expect(html).toContain('href="/administration/supplier-returns"');
    expect(html).toContain(ar('administration.nav.supplierReturns'));
    expect(html).toContain(ar('administration.home.cards.supplierReturns'));
    expect(html).not.toContain('data-administration-counts');
    expect(html).not.toContain(ar('administration.home.noAccessTitle'));
    const tiles = ADMINISTRATION_SHORTCUTS.map((card) => card.to);
    expect(tiles.indexOf('/administration/supplier-returns')).toBe(
      tiles.indexOf('/administration/goods-receipts') + 1,
    );
    // Its arrow turns with the reading direction, to point back in both languages, and is as large as the
    // others.
    expect(html).toMatch(/<svg[^>]*class="h-6 w-6 rtl:-scale-x-100"[^>]*><path d="M9 14 4 9l5-5"/u);
    // Whoever reads the receipts does not read the returns by that, nor whoever writes them.
    for (const other of [GR_VIEW, 'administrationSupplierReturn.create'])
      expect(render([other]), other).not.toContain('supplier-returns');
  });

  it('gives the stock adjustments their tile, after the supplier returns, and no count under the read key (P5.W1b)', () => {
    const html = render([ADJ_VIEW]);
    expect(html).toContain('href="/administration/stock-adjustments"');
    expect(html).toContain(ar('administration.nav.stockAdjustments'));
    expect(html).toContain(ar('administration.home.cards.stockAdjustments'));
    expect(html).not.toContain('data-administration-counts');
    expect(html).not.toContain(ar('administration.home.noAccessTitle'));
    const tiles = ADMINISTRATION_SHORTCUTS.map((card) => card.to);
    expect(tiles.indexOf('/administration/stock-adjustments')).toBe(
      tiles.indexOf('/administration/supplier-returns') + 1,
    );
    // Whoever reads the balances does not read the adjustments by that.
    expect(render([STOCK_VIEW])).not.toContain('stock-adjustments');
  });

  it('counts the adjustments awaiting a decision within the reader’s reach, under the approve key alone (P5.W1b)', () => {
    const html = render([ADJ_APPROVE]);
    expect(text(html)).toContain(`${ar('administration.home.adjustmentsAwaitingDecision')}6`);
    expect(html).toContain('href="/administration/stock-adjustments/awaiting-decision"');
    // Whoever approves adjustments and does not read them has no register to open, and has this count.
    expect(html).not.toContain('href="/administration/stock-adjustments"');
    expect(html).not.toContain(ar('administration.home.noAccessTitle'));
    expect(html).not.toContain(ar('administration.home.ordersAwaitingDecision'));
    // After the orders', as their tiles stand.
    const all = render(ALL);
    expect(all.indexOf(ar('administration.home.adjustmentsAwaitingDecision'))).toBeGreaterThan(
      all.indexOf(ar('administration.home.ordersAwaitingDecision')),
    );
  });

  it('gives the material requests their tile, after the stock adjustments, and no count under the read key (P6.W1a)', () => {
    const html = render([MR_VIEW]);
    expect(html).toContain('href="/administration/material-requests"');
    expect(html).toContain(ar('administration.nav.materialRequests'));
    expect(html).toContain(ar('administration.home.cards.materialRequests'));
    expect(html).not.toContain('data-administration-counts');
    expect(html).not.toContain(ar('administration.home.noAccessTitle'));
    const tiles = ADMINISTRATION_SHORTCUTS.map((card) => card.to);
    expect(tiles.indexOf('/administration/material-requests')).toBe(
      tiles.indexOf('/administration/stock-adjustments') + 1,
    );
    // Whoever reads the purchase requests does not read these by that, nor whoever writes them.
    for (const other of [PR_VIEW, 'administrationMaterialRequest.create'])
      expect(render([other]), other).not.toContain('material-requests');
  });

  it('counts the material requests awaiting a decision within the reader’s reach, under the approve key alone (P6.W1a)', () => {
    const html = render([MR_APPROVE]);
    const name = ar('administration.home.materialRequestsAwaitingDecision');
    expect(text(html)).toContain(`${name}8`);
    expect(html).toContain('href="/administration/material-requests/awaiting-decision"');
    // A manager who approves requests and does not read the register has no tile, and has this count.
    expect(html).not.toContain('href="/administration/material-requests"');
    expect(html).not.toContain(ar('administration.home.noAccessTitle'));
    // The purchase requests' count says it is theirs, now that two documents are called a request.
    const purchases = ar('administration.home.awaitingDecision');
    expect(purchases).toContain('شراء');
    expect(name).not.toBe(purchases);
    expect(html).not.toContain(purchases);
    expect(html).not.toContain(ar('administration.home.adjustmentsAwaitingDecision'));
    // After the adjustments', as their tiles stand.
    const all = render(ALL);
    expect(all.indexOf(name)).toBeGreaterThan(
      all.indexOf(ar('administration.home.adjustmentsAwaitingDecision')),
    );
  });

  it('gives the stock issues their tile, after the material requests, and no count under the read key (P6.W3a)', () => {
    const html = render([ISS_VIEW]);
    expect(html).toContain('href="/administration/stock-issues"');
    expect(html).toContain(ar('administration.nav.stockIssues'));
    expect(html).toContain(ar('administration.home.cards.stockIssues'));
    expect(html).not.toContain('data-administration-counts');
    expect(html).not.toContain(ar('administration.home.noAccessTitle'));
    const tiles = ADMINISTRATION_SHORTCUTS.map((card) => card.to);
    expect(tiles.indexOf('/administration/stock-issues')).toBe(
      tiles.indexOf('/administration/material-requests') + 1,
    );
    // Whoever reads the requests does not read the issues by that, nor whoever writes them.
    for (const other of [MR_VIEW, ISS_CREATE])
      expect(render([other]), other).not.toContain('stock-issues');
  });

  it('gives the stock returns their tile, after the stock issues, and no count under any key (P6.W4a)', () => {
    const html = render([RTN_VIEW]);
    expect(html).toContain('href="/administration/stock-returns"');
    expect(html).toContain(ar('administration.nav.stockReturns'));
    expect(html).toContain(ar('administration.home.cards.stockReturns'));
    expect(html).not.toContain('data-administration-counts');
    expect(html).not.toContain(ar('administration.home.noAccessTitle'));
    const tiles = ADMINISTRATION_SHORTCUTS.map((card) => card.to);
    expect(tiles.indexOf('/administration/stock-returns')).toBe(
      tiles.indexOf('/administration/stock-issues') + 1,
    );
    // Whoever reads the issues, or what goes back to suppliers, does not read these by that.
    for (const other of [ISS_VIEW, 'administrationSupplierReturn.view', RTN_CREATE])
      expect(render([other]), other).not.toContain('stock-returns');
  });

  it('counts the requests awaiting issue for whoever issues and reads them, and for neither alone (P6.W3a)', () => {
    const html = render([MR_VIEW, ISS_CREATE]);
    const name = ar('administration.home.materialRequestsAwaitingIssue');
    expect(text(html)).toContain(`${name}2`);
    expect(html).toContain(
      'href="/administration/material-requests?status=approved&amp;issue=notIssued%2CpartiallyIssued"',
    );
    for (const alone of [[MR_VIEW], [ISS_CREATE], [MR_VIEW, ISS_VIEW]])
      expect(render(alone), String(alone)).not.toContain(name);
    // After those awaiting a decision, which come first.
    const all = render(ALL);
    expect(all.indexOf(name)).toBeGreaterThan(
      all.indexOf(ar('administration.home.materialRequestsAwaitingDecision')),
    );
  });

  it('gives the procurement policy its tile, the last, and no count: it is one record (P3.W3)', () => {
    // Under its own key alone there is a tile, so no panel says there is nothing here.
    const html = render([POLICY_MANAGE]);
    expect(html).toContain('href="/administration/procurement-policy"');
    expect(html).toContain(ar('administration.nav.procurementPolicy'));
    expect(html).toContain(ar('administration.home.cards.procurementPolicy'));
    expect(html).not.toContain('data-administration-counts');
    expect(html).not.toContain(ar('administration.home.noAccessTitle'));
    expect(ADMINISTRATION_SHORTCUTS.at(-1)?.to).toBe('/administration/procurement-policy');
    // And it is no other key's.
    expect(render(ALL.filter((key) => key !== POLICY_MANAGE))).not.toContain('procurement-policy');
  });

  it('counts what awaits a decision within the reader’s reach, under the approve key alone', () => {
    const html = render([PR_APPROVE]);
    expect(text(html)).toContain(`${ar('administration.home.awaitingDecision')}4`);
    expect(html).toContain('href="/administration/purchase-requests/awaiting-decision"');
    // No tile: the register opens under `.view` — and no no-access panel either, since the home
    // has a count for this reader (P2 plan §9.2).
    expect(html).not.toContain('href="/administration/purchase-requests"');
    expect(html).not.toContain(ar('administration.home.noAccessTitle'));
    expect(html).not.toContain(ar('administration.home.pendingPurchaseRequests'));
  });

  it('asks the documents’ counts with their own params, each only under the key its read takes', () => {
    // Not `COUNT_PARAMS`: the request list refuses `isActive`; the awaiting list takes a page only.
    expect(PENDING_REQUESTS_PARAMS).toEqual({ page: 1, pageSize: 1, status: 'pendingApproval' });
    expect(AWAITING_DECISION_PARAMS).toEqual({ page: 1, pageSize: 1 });
    pendingRead.mockClear();
    awaitingRead.mockClear();
    render([PR_VIEW]);
    expect(pendingRead).toHaveBeenCalledWith(PENDING_REQUESTS_PARAMS, true);
    expect(awaitingRead).not.toHaveBeenCalledWith(AWAITING_DECISION_PARAMS, true);
    pendingRead.mockClear();
    awaitingRead.mockClear();
    ordersAwaitingRead.mockClear();
    render([PR_APPROVE]);
    expect(awaitingRead).toHaveBeenCalledWith(AWAITING_DECISION_PARAMS, true);
    expect(pendingRead).not.toHaveBeenCalledWith(PENDING_REQUESTS_PARAMS, true);
    expect(ordersAwaitingRead).toHaveBeenCalledWith(AWAITING_DECISION_PARAMS, false);
    expect(ordersAwaitingRead).not.toHaveBeenCalledWith(AWAITING_DECISION_PARAMS, true);
    // The orders' own, under theirs (P4.W3).
    awaitingRead.mockClear();
    render([PO_APPROVE]);
    expect(ordersAwaitingRead).toHaveBeenCalledWith(AWAITING_DECISION_PARAMS, true);
    expect(awaitingRead).not.toHaveBeenCalledWith(AWAITING_DECISION_PARAMS, true);
    // The adjustments', never under the key that reads their register (P5.W1b).
    adjustmentsAwaitingRead.mockClear();
    render([PO_APPROVE, ADJ_VIEW]);
    expect(adjustmentsAwaitingRead).toHaveBeenCalledWith(AWAITING_DECISION_PARAMS, false);
    expect(adjustmentsAwaitingRead).not.toHaveBeenCalledWith(AWAITING_DECISION_PARAMS, true);
    ordersAwaitingRead.mockClear();
    render([ADJ_APPROVE]);
    expect(adjustmentsAwaitingRead).toHaveBeenCalledWith(AWAITING_DECISION_PARAMS, true);
    expect(ordersAwaitingRead).not.toHaveBeenCalledWith(AWAITING_DECISION_PARAMS, true);
    // The material requests', never under the key that reads their register, nor the purchase requests'
    // approver's (P6.W1a).
    materialsAwaitingRead.mockClear();
    render([PR_APPROVE, MR_VIEW]);
    expect(materialsAwaitingRead).toHaveBeenCalledWith(AWAITING_DECISION_PARAMS, false);
    expect(materialsAwaitingRead).not.toHaveBeenCalledWith(AWAITING_DECISION_PARAMS, true);
    awaitingRead.mockClear();
    render([MR_APPROVE]);
    expect(materialsAwaitingRead).toHaveBeenCalledWith(AWAITING_DECISION_PARAMS, true);
    expect(awaitingRead).not.toHaveBeenCalledWith(AWAITING_DECISION_PARAMS, true);
    // Those awaiting issue: the register's own read, as its button asks it, and not before whoever issues may
    // read the register too (P6.W3a).
    expect(AWAITING_ISSUE_PARAMS).toEqual({
      page: 1,
      pageSize: 1,
      status: 'approved',
      issueStatus: 'notIssued,partiallyIssued',
    });
    awaitingIssueRead.mockClear();
    render([MR_VIEW, MR_APPROVE]);
    render([ISS_CREATE]);
    expect(awaitingIssueRead).toHaveBeenCalledWith(AWAITING_ISSUE_PARAMS, false);
    expect(awaitingIssueRead).not.toHaveBeenCalledWith(AWAITING_ISSUE_PARAMS, true);
    render([MR_VIEW, ISS_CREATE]);
    expect(awaitingIssueRead).toHaveBeenCalledWith(AWAITING_ISSUE_PARAMS, true);
    // What is still to come, never under the key that reads the receipts (P5.W3a).
    expect(RECEIVABLE_PARAMS).toEqual({ page: 1, pageSize: 1 });
    receivableRead.mockClear();
    render([ADJ_APPROVE, GR_VIEW]);
    expect(receivableRead).toHaveBeenCalledWith(RECEIVABLE_PARAMS, false);
    expect(receivableRead).not.toHaveBeenCalledWith(RECEIVABLE_PARAMS, true);
    adjustmentsAwaitingRead.mockClear();
    render([GR_CREATE]);
    expect(receivableRead).toHaveBeenCalledWith(RECEIVABLE_PARAMS, true);
    expect(adjustmentsAwaitingRead).not.toHaveBeenCalledWith(AWAITING_DECISION_PARAMS, true);
    // The balances at or below their minimum, under the stock's own key (P6.W5a).
    expect(LOW_STOCK_PARAMS).toEqual({ page: 1, pageSize: 1, level: 'low' });
    lowStockRead.mockClear();
    render([GR_CREATE, ADJ_VIEW]);
    expect(lowStockRead).toHaveBeenCalledWith(LOW_STOCK_PARAMS, false);
    expect(lowStockRead).not.toHaveBeenCalledWith(LOW_STOCK_PARAMS, true);
    receivableRead.mockClear();
    render([STOCK_VIEW]);
    expect(lowStockRead).toHaveBeenCalledWith(LOW_STOCK_PARAMS, true);
    expect(receivableRead).not.toHaveBeenCalledWith(RECEIVABLE_PARAMS, true);
  });

  it('lays the counts two a row and three from xl wherever a document’s count is drawn, three from lg otherwise, so no name is cut', () => {
    const grid = (html: string): string =>
      /<div class="([^"]*)" data-administration-counts="">/u.exec(html)?.[1] ?? '';
    const REQUEST_GRID = 'grid gap-4 sm:grid-cols-2 xl:grid-cols-3';
    // However many counts stand beside it: eleven; ten (one approval not held); one or two (the
    // requester, the approve-only reader, whoever receives alone).
    expect(grid(render(ALL))).toBe(REQUEST_GRID);
    expect(grid(render(ALL.filter((key) => key !== PR_APPROVE)))).toBe(REQUEST_GRID);
    expect(grid(render(ALL.filter((key) => key !== PR_VIEW)))).toBe(REQUEST_GRID);
    expect(grid(render([PR_VIEW, 'administrationItem.view']))).toBe(REQUEST_GRID);
    expect(grid(render([PR_VIEW]))).toBe(REQUEST_GRID);
    expect(grid(render([PR_APPROVE]))).toBe(REQUEST_GRID);
    expect(grid(render([PO_APPROVE]))).toBe(REQUEST_GRID);
    expect(grid(render([ADJ_APPROVE]))).toBe(REQUEST_GRID);
    expect(grid(render([MR_APPROVE]))).toBe(REQUEST_GRID);
    expect(grid(render([MR_VIEW, ISS_CREATE]))).toBe(REQUEST_GRID);
    expect(grid(render([GR_CREATE]))).toBe(REQUEST_GRID);
    expect(grid(render([STOCK_VIEW]))).toBe(REQUEST_GRID);
    // The registers' counts alone, three at most, sit three a row: a fourth column would stand
    // empty and cut the English «Active warehouses» at 1024 px (measured live).
    const REGISTERS_GRID = 'grid gap-4 sm:grid-cols-2 lg:grid-cols-3';
    expect(
      grid(
        render([
          'administrationWarehouse.view',
          'administrationItem.view',
          'administrationSupplier.view',
        ]),
      ),
    ).toBe(REGISTERS_GRID);
    expect(grid(render(['administrationWarehouse.view']))).toBe(REGISTERS_GRID);
    expect(SOURCE).not.toContain('lg:grid-cols-4');
  });

  it('says a count could not be read rather than showing 0', () => {
    const html = render(
      ALL,
      [[itemListKey(COUNT), pageOf([item()], 3)]],
      [warehouseListKey(COUNT)],
    );
    expect(html).toContain(ar('administration.home.countUnavailable'));
    expect(text(html)).toContain(`${ar('administration.home.activeItems')}3`);
    const orders = purchaseOrdersAwaitingDecisionKey(AWAITING_DECISION_PARAMS);
    expect(render([PO_APPROVE], [], [orders])).toContain(
      ar('administration.home.countUnavailable'),
    );
    const adjustments = stockAdjustmentsAwaitingDecisionKey(AWAITING_DECISION_PARAMS);
    expect(render([ADJ_APPROVE], [], [adjustments])).toContain(
      ar('administration.home.countUnavailable'),
    );
    const materials = materialRequestsAwaitingDecisionKey(AWAITING_DECISION_PARAMS);
    expect(render([MR_APPROVE], [], [materials])).toContain(
      ar('administration.home.countUnavailable'),
    );
    const issuable = materialRequestListKey(AWAITING_ISSUE_PARAMS);
    expect(render([MR_VIEW, ISS_CREATE], [], [issuable])).toContain(
      ar('administration.home.countUnavailable'),
    );
    const receivable = render([GR_CREATE], [], [receivableKey(RECEIVABLE_PARAMS)]);
    expect(receivable).toContain(ar('administration.home.countUnavailable'));
    const low = render([STOCK_VIEW], [], [stockBalanceListKey(LOW_STOCK_PARAMS)]);
    expect(low).toContain(ar('administration.home.countUnavailable'));
  });

  it('tells a reader who holds none of the screens so', () => {
    const html = render(['itAsset.view']);
    expect(html).toContain(ar('administration.home.noAccessTitle'));
    expect(html).toContain(ar('administration.home.noAccessBody'));
    expect(html).not.toContain('href="/administration/');
  });

  it('draws no placeholder — not the shared ModuleHome, whose activity card is one', () => {
    expect(SOURCE).not.toMatch(/import[^;]*\bModuleHome\b/u);
    expect(SOURCE).not.toContain('<ModuleHome');
    expect(SOURCE).not.toContain('RecentActivityCard');
    expect(SOURCE).toContain('<ShortcutCard');
    expect(SOURCE).toContain('<StatCard');
  });
});
