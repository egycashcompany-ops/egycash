// The Administrative Affairs surface, checked as source (design §13.4, "Specs that hold the tree
// together"). Each guards a mistake no render test catches, because the broken version renders
// perfectly well:
//
// 1. **Every route is permission-gated** but the index — which renders only the tiles the reader's
//    grants allow and says so when there are none — and the 404. A page reachable without its key
//    is a screen of refusals, and a reviewer reading the routes cannot tell what is protected.
// 2. **Only the module's own keys** gate its routes, and literal segments come before `:id`.
// 3. **The header comment is the route → key table**, every route on it with its guard.
// 4. **Navigation never links to a route that does not exist**, each row asks the key its route
//    guard asks, and each row's label is the page's title, word for word, in both languages.
// 5. **The mount** sits inside `RequireAuth`, above the platform's `/` and the `/*` catch-all.
// 6. **The home's tiles** are served routes, on their guards, with a sidebar row each.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { translate } from '../../platform/localization/i18n';
import { resolveNavIcon } from '../../platform/navigation/app-icon';
import { ADMINISTRATION_SHORTCUTS } from './pages/AdministrationHomePage';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROUTES = readFileSync(resolve(HERE, 'routes.tsx'), 'utf8');
const APP = readFileSync(resolve(HERE, '../../platform/app/App.tsx'), 'utf8');
const SEED = readFileSync(resolve(HERE, '../../../../api/src/seed-navigation.ts'), 'utf8');

/** `path="x"` → the declared child paths of the subtree. */
const declaredPaths = (): string[] =>
  [...ROUTES.matchAll(/path="([^"*]+)"/g)].flatMap((m) => (m[1] === undefined ? [] : [m[1]]));

/** The keys guarding the route declared at `path`, as its block writes them. */
const guardOf = (path: string): string[] => {
  const at = ROUTES.indexOf(`path="${path}"`);
  expect(at, path).toBeGreaterThan(-1);
  const block = ROUTES.slice(at, ROUTES.indexOf('</RequirePermission>', at));
  return [
    // A guard's props may wrap onto lines of their own, as Prettier writes a long `anyOf`.
    ...block.matchAll(/<RequirePermission\s+(?:permission="([^"]+)"|anyOf=\{\[([^\]]+)\]\})\s*>/g),
  ].flatMap((m) =>
    m[1] !== undefined
      ? [m[1]]
      : [...(m[2] ?? '').matchAll(/'([^']+)'/g)].map((k) => k[1] as string),
  );
};

/** The Administrative Affairs block of the navigation catalog — from its category to the next. */
const catalogBlock = (): string => {
  const start = SEED.indexOf("en: 'Administrative Affairs',");
  const end = SEED.indexOf("en: 'Administration',", start);
  expect(start, 'the category').toBeGreaterThan(-1);
  expect(end, 'System Administration follows it').toBeGreaterThan(start);
  return SEED.slice(start, end);
};

interface NavRow {
  en: string;
  ar: string;
  route: string;
  icon: string;
  permission: string;
}
const NAV_ROWS: NavRow[] = [
  ...catalogBlock().matchAll(
    /\{\s*en: '([^']+)',\s*ar: '([^']+)',\s*route: '([^']+)',\s*icon: '([^']+)',\s*permission: '([^']+)',\s*\}/g,
  ),
].map((m) => ({
  en: m[1] as string,
  ar: m[2] as string,
  route: m[3] as string,
  icon: m[4] as string,
  permission: m[5] as string,
}));

describe('the Administrative Affairs routes', () => {
  const paths = declaredPaths();

  it('declare the Phase 1 surface, the purchase requests’, the RFQs’, the quotations’, the policy’s, the purchase orders’, the stock’s, its two cards’, the opening balances’, the integrity report’s, the goods receipts’, the supplier returns’, the stock adjustments’, the material requests’ and the stock issues’ — no act as a route, and an editor route only for the ten documents', () => {
    expect([...paths].sort()).toEqual(
      [
        'catalogs',
        'items',
        'items/:id',
        'suppliers',
        'suppliers/:id',
        'warehouses',
        'purchase-requests',
        'purchase-requests/awaiting-decision',
        'purchase-requests/awaiting-sourcing',
        'purchase-requests/new',
        'purchase-requests/:id',
        'purchase-requests/:id/edit',
        'rfqs',
        'rfqs/:id',
        'rfqs/:id/edit',
        'rfqs/:id/quotations/new',
        'rfqs/:id/quotations/:quotationId/edit',
        'procurement-policy',
        'purchase-orders',
        'purchase-orders/awaiting-decision',
        'purchase-orders/new',
        'purchase-orders/:id',
        'purchase-orders/:id/edit',
        'stock',
        'stock/movements',
        'stock/item-card',
        'stock/warehouse-card',
        'stock/opening-balances',
        'stock/opening-balances/new',
        'stock/opening-balances/:id',
        'stock/opening-balances/:id/edit',
        'reports/stock-integrity',
        'goods-receipts',
        'goods-receipts/receivable',
        'goods-receipts/new',
        'goods-receipts/:id',
        'goods-receipts/:id/edit',
        'supplier-returns',
        'supplier-returns/new',
        'supplier-returns/:id',
        'supplier-returns/:id/edit',
        'stock-adjustments',
        'stock-adjustments/awaiting-decision',
        'stock-adjustments/new',
        'stock-adjustments/:id',
        'stock-adjustments/:id/edit',
        'material-requests',
        'material-requests/awaiting-decision',
        'material-requests/new',
        'material-requests/:id',
        'material-requests/:id/edit',
        'stock-issues',
        'stock-issues/new',
        'stock-issues/:id',
        'stock-issues/:id/edit',
        'stock-returns',
        'stock-returns/new',
        'stock-returns/:id',
        'stock-returns/:id/edit',
      ].sort(),
    );
    // A request of either kind, an RFQ, a quotation, an order, a stock adjustment, an opening balance, a goods
    // receipt, a supplier return or a stock issue of up to a hundred lines is edited on a page (design §13.4
    // rule 2, P2 plan §9.2, P3 plan §9.4, P4 plan §9.4, P5 plan §9.4, P6 plan §9.4); every other create and
    // edit is a dialog, and no act — submit, decide, return, cancel, issue, close the bidding, withdraw,
    // award, print, post — is ever a route. An
    // RFQ has no `new`: the queue's lines make it. A quotation has one, under its RFQ, and so have an order,
    // whose address names the award it is written from (P4.W2), a receipt, whose address names the order and
    // the store (P5.W3b), a return, whose address names its receipt (P5.W4b), and a stock issue, whose
    // address names its request (P6.W3b). The policy is one record, edited where it is read (P3.W3).
    for (const act of [
      'new',
      'edit',
      'create',
      'submit',
      'decide',
      'return',
      'cancel',
      'issue',
      'close-bidding',
      'withdraw',
      'award',
      'print',
      'post',
    ]) {
      expect(
        paths.filter((p) => p.split('/').includes(act)),
        act,
      ).toEqual(
        act === 'new'
          ? [
              'purchase-requests/new',
              'rfqs/:id/quotations/new',
              'purchase-orders/new',
              'stock/opening-balances/new',
              'goods-receipts/new',
              'supplier-returns/new',
              'stock-adjustments/new',
              'material-requests/new',
              'stock-issues/new',
              'stock-returns/new',
            ]
          : act === 'edit'
            ? [
                'purchase-requests/:id/edit',
                'rfqs/:id/edit',
                'rfqs/:id/quotations/:quotationId/edit',
                'purchase-orders/:id/edit',
                'stock/opening-balances/:id/edit',
                'goods-receipts/:id/edit',
                'supplier-returns/:id/edit',
                'stock-adjustments/:id/edit',
                'material-requests/:id/edit',
                'stock-issues/:id/edit',
                'stock-returns/:id/edit',
              ]
            : [],
      );
    }
  });

  it('gate every one of them, the index and the 404 excepted', () => {
    // An editor nests its write key inside the register's read key (design §13.4 rule 3): two
    // guards on each of a request's two routes, of either kind, of the quotation's, of the order's, of the
    // opening balance's, of the goods receipt's, of the supplier return's, of the stock adjustment's, of the
    // stock issue's and of the stock return's, and on the RFQ's one.
    const guarded = [...ROUTES.matchAll(/<RequirePermission\s+(?:permission|anyOf)=/g)].length;
    expect(guarded).toBe(paths.length + 21);
    expect(ROUTES).toContain('<Route index element={<AdministrationHomePage />} />');
    expect(ROUTES).toContain('<Route path="*" element={<NotFoundPage />} />');
    expect(ROUTES.indexOf('<Route element={<AppShell />}>')).toBeLessThan(
      ROUTES.indexOf('<Route index'),
    );
  });

  it('gate on the keys their endpoints take, and on this module’s keys only', () => {
    expect(guardOf('warehouses')).toEqual(['administrationWarehouse.view']);
    expect(guardOf('items')).toEqual(['administrationItem.view']);
    expect(guardOf('items/:id')).toEqual(['administrationItem.view']);
    expect(guardOf('catalogs')).toEqual(['administrationCatalog.manage']);
    expect(guardOf('suppliers')).toEqual(['administrationSupplier.view']);
    expect(guardOf('suppliers/:id')).toEqual(['administrationSupplier.view']);
    expect(guardOf('purchase-requests')).toEqual(['administrationPurchaseRequest.view']);
    // What awaits a decision is read under the approve key, the list's own (P2.W2).
    expect(guardOf('purchase-requests/awaiting-decision')).toEqual([
      'administrationPurchaseRequest.approve',
    ]);
    // What is still to be bought is read under the request's own key, the queue's (P3 plan §7.7).
    expect(guardOf('purchase-requests/awaiting-sourcing')).toEqual([
      'administrationPurchaseRequest.view',
    ]);
    expect(guardOf('purchase-requests/new')).toEqual([
      'administrationPurchaseRequest.view',
      'administrationPurchaseRequest.create',
    ]);
    // An approver who holds the approve key alone opens what they decide, from its notice.
    expect(guardOf('purchase-requests/:id')).toEqual([
      'administrationPurchaseRequest.view',
      'administrationPurchaseRequest.approve',
    ]);
    expect(guardOf('purchase-requests/:id/edit')).toEqual([
      'administrationPurchaseRequest.view',
      'administrationPurchaseRequest.edit',
    ]);
    expect(guardOf('rfqs')).toEqual(['administrationRfq.view']);
    expect(guardOf('rfqs/:id')).toEqual(['administrationRfq.view']);
    // A quotation is recorded and edited under the RFQ's own edit key (P3 plan §4.1).
    for (const editor of [
      'rfqs/:id/edit',
      'rfqs/:id/quotations/new',
      'rfqs/:id/quotations/:quotationId/edit',
    ]) {
      expect(guardOf(editor), editor).toEqual(['administrationRfq.view', 'administrationRfq.edit']);
    }
    expect(guardOf('purchase-orders')).toEqual(['administrationPurchaseOrder.view']);
    // What awaits a decision opens under the key its list takes (P4.W3).
    expect(guardOf('purchase-orders/awaiting-decision')).toEqual([
      'administrationPurchaseOrder.approve',
    ]);
    // An order's record opens for whoever approves orders too, as a request's does (P4.W1).
    expect(guardOf('purchase-orders/:id')).toEqual([
      'administrationPurchaseOrder.view',
      'administrationPurchaseOrder.approve',
    ]);
    expect(guardOf('purchase-orders/new')).toEqual([
      'administrationPurchaseOrder.view',
      'administrationPurchaseOrder.create',
    ]);
    expect(guardOf('purchase-orders/:id/edit')).toEqual([
      'administrationPurchaseOrder.view',
      'administrationPurchaseOrder.edit',
    ]);
    // The balances, the movements, the two cards and the integrity report are five reads under one key
    // (P5.W1a, P5.W6b). The report asks for it at the whole company's scope, which no guard knows: its page does.
    expect(guardOf('stock')).toEqual(['administrationStock.view']);
    expect(guardOf('stock/movements')).toEqual(['administrationStock.view']);
    expect(guardOf('stock/item-card')).toEqual(['administrationStock.view']);
    expect(guardOf('stock/warehouse-card')).toEqual(['administrationStock.view']);
    expect(guardOf('reports/stock-integrity')).toEqual(['administrationStock.view']);
    // The opening balances are read under it too, and written under a key of their own (P5.W2).
    expect(guardOf('stock/opening-balances')).toEqual(['administrationStock.view']);
    expect(guardOf('stock/opening-balances/:id')).toEqual(['administrationStock.view']);
    for (const editor of ['stock/opening-balances/new', 'stock/opening-balances/:id/edit']) {
      expect(guardOf(editor), editor).toEqual([
        'administrationStock.view',
        'administrationStock.openBalance',
      ]);
    }
    // The receipts are read under one key, and what is still to come under the key that receives it, for
    // it is a list of orders and holds no receipt's contents (P5.W3a).
    expect(guardOf('goods-receipts')).toEqual(['administrationGoodsReceipt.view']);
    expect(guardOf('goods-receipts/receivable')).toEqual(['administrationGoodsReceipt.create']);
    expect(guardOf('goods-receipts/:id')).toEqual(['administrationGoodsReceipt.view']);
    // One key writes a receipt and changes it (P5.W3b).
    for (const editor of ['goods-receipts/new', 'goods-receipts/:id/edit']) {
      expect(guardOf(editor), editor).toEqual([
        'administrationGoodsReceipt.view',
        'administrationGoodsReceipt.create',
      ]);
    }
    // One key reads the returns, the register's and the record's (P5.W4a).
    expect(guardOf('supplier-returns')).toEqual(['administrationSupplierReturn.view']);
    expect(guardOf('supplier-returns/:id')).toEqual(['administrationSupplierReturn.view']);
    // One key writes a return and changes it (P5.W4b).
    for (const editor of ['supplier-returns/new', 'supplier-returns/:id/edit']) {
      expect(guardOf(editor), editor).toEqual([
        'administrationSupplierReturn.view',
        'administrationSupplierReturn.create',
      ]);
    }
    // The adjustments' three, as the orders' are (P5.W1b).
    expect(guardOf('stock-adjustments')).toEqual(['administrationStockAdjustment.view']);
    expect(guardOf('stock-adjustments/awaiting-decision')).toEqual([
      'administrationStockAdjustment.approve',
    ]);
    expect(guardOf('stock-adjustments/:id')).toEqual([
      'administrationStockAdjustment.view',
      'administrationStockAdjustment.approve',
    ]);
    // One key writes an adjustment and changes it (P5.W1c).
    for (const editor of ['stock-adjustments/new', 'stock-adjustments/:id/edit']) {
      expect(guardOf(editor), editor).toEqual([
        'administrationStockAdjustment.view',
        'administrationStockAdjustment.create',
      ]);
    }
    // The material requests' three, as the purchase requests' are (P6.W1a).
    expect(guardOf('material-requests')).toEqual(['administrationMaterialRequest.view']);
    expect(guardOf('material-requests/awaiting-decision')).toEqual([
      'administrationMaterialRequest.approve',
    ]);
    expect(guardOf('material-requests/:id')).toEqual([
      'administrationMaterialRequest.view',
      'administrationMaterialRequest.approve',
    ]);
    // Its two editors take their own keys: to begin one, and to change one (P6.W2).
    expect(guardOf('material-requests/new')).toEqual([
      'administrationMaterialRequest.view',
      'administrationMaterialRequest.create',
    ]);
    expect(guardOf('material-requests/:id/edit')).toEqual([
      'administrationMaterialRequest.view',
      'administrationMaterialRequest.edit',
    ]);
    // One key reads the stock issues, the register's and the record's (P6.W3a).
    expect(guardOf('stock-issues')).toEqual(['administrationStockIssue.view']);
    expect(guardOf('stock-issues/:id')).toEqual(['administrationStockIssue.view']);
    // One key begins an issue and edits it, for the server lists the edit by it too (P6.W3b).
    for (const path of ['stock-issues/new', 'stock-issues/:id/edit']) {
      expect(guardOf(path), path).toEqual([
        'administrationStockIssue.view',
        'administrationStockIssue.create',
      ]);
    }
    // One key reads the stock returns, the register's and the record's (P6.W4a).
    expect(guardOf('stock-returns')).toEqual(['administrationStockReturn.view']);
    expect(guardOf('stock-returns/:id')).toEqual(['administrationStockReturn.view']);
    // One key begins a return and edits it, for the server lists the edit by it too (P6.W4b).
    for (const path of ['stock-returns/new', 'stock-returns/:id/edit']) {
      expect(guardOf(path), path).toEqual([
        'administrationStockReturn.view',
        'administrationStockReturn.create',
      ]);
    }
    // One key reads the policy and changes it (P3.W3).
    expect(guardOf('procurement-policy')).toEqual(['administrationProcurementPolicy.manage']);
    for (const path of paths) {
      for (const key of guardOf(path)) expect(key, path).toMatch(/^administration[A-Z]/u);
    }
  });

  it('declare every literal segment before an `:id` that would swallow it', () => {
    for (const path of paths.filter((p) => p.includes(':'))) {
      const parent = path.slice(0, path.indexOf('/:'));
      for (const literal of paths.filter((p) => p.startsWith(`${parent}/`) && !p.includes(':'))) {
        expect(ROUTES.indexOf(`path="${literal}"`), literal).toBeLessThan(
          ROUTES.indexOf(`path="${path}"`),
        );
      }
    }
  });

  it('name every route in the header table, with its guard', () => {
    expect(ROUTES).toMatch(/\/\/ {3}\/administration {2,}none/u);
    for (const path of paths) {
      const escaped = `/administration/${path}`.replaceAll('/', '\\/');
      const key = (guardOf(path)[0] ?? '').replace('.', '\\.');
      expect(ROUTES, path).toMatch(new RegExp(`// {3}${escaped} {2,}${key}`, 'u'));
    }
  });
});

describe('the pages that no guard tells apart', () => {
  const drawnAt = (path: string): string | undefined =>
    /<(\w+Page) \/>/u.exec(ROUTES.slice(ROUTES.indexOf(`path="${path}"`)))?.[1];

  it('are each drawn at their own address: the stock, its movements, its two cards, its opening balances and its integrity report, which one key guards, and the goods receipts and a receipt’s record, which another does, and the supplier returns and theirs, which a third does, and the stock issues and theirs, which a fourth does, and the stock returns and theirs, which a fifth does', () => {
    expect(
      [
        'stock',
        'stock/movements',
        'stock/item-card',
        'stock/warehouse-card',
        'stock/opening-balances',
        'stock/opening-balances/:id',
        'reports/stock-integrity',
        'goods-receipts',
        'goods-receipts/:id',
        'supplier-returns',
        'supplier-returns/:id',
        'stock-issues',
        'stock-issues/:id',
        'stock-issues/new',
        'stock-issues/:id/edit',
        'stock-returns',
        'stock-returns/:id',
        'stock-returns/new',
        'stock-returns/:id/edit',
      ].map(drawnAt),
    ).toEqual([
      'StockPage',
      'StockMovementsPage',
      'ItemCardPage',
      'WarehouseCardPage',
      'OpeningBalancesPage',
      'OpeningBalanceDetailPage',
      'StockIntegrityPage',
      'GoodsReceiptsPage',
      'GoodsReceiptDetailPage',
      'SupplierReturnsPage',
      'SupplierReturnDetailPage',
      'StockIssuesPage',
      'StockIssueDetailPage',
      'StockIssueEditorPage',
      'StockIssueEditorPage',
      'StockReturnsPage',
      'StockReturnDetailPage',
      'StockReturnEditorPage',
      'StockReturnEditorPage',
    ]);
  });

  it('are each document’s own editor, at its new and at its edit', () => {
    for (const [document, editor] of [
      ['purchase-requests', 'PurchaseRequestEditorPage'],
      ['purchase-orders', 'PurchaseOrderEditorPage'],
      ['stock/opening-balances', 'OpeningBalanceEditorPage'],
      ['goods-receipts', 'GoodsReceiptEditorPage'],
      ['supplier-returns', 'SupplierReturnEditorPage'],
      ['stock-adjustments', 'StockAdjustmentEditorPage'],
      ['material-requests', 'MaterialRequestEditorPage'],
    ] as const) {
      expect([drawnAt(`${document}/new`), drawnAt(`${document}/:id/edit`)], document).toEqual([
        editor,
        editor,
      ]);
    }
  });
});

describe('a document’s register, its record and what awaits a decision on it', () => {
  it('are each drawn at their own address, and the list of the document that the address names', () => {
    const drawnAt = (path: string): string | undefined =>
      /<(\w+Page(?: of="\w+")?)\s*\/>/u.exec(ROUTES.slice(ROUTES.indexOf(`path="${path}"`)))?.[1];
    for (const [path, register, record, of] of [
      ['purchase-requests', 'PurchaseRequestsPage', 'PurchaseRequestDetailPage', 'request'],
      ['purchase-orders', 'PurchaseOrdersPage', 'PurchaseOrderDetailPage', 'order'],
      ['stock-adjustments', 'StockAdjustmentsPage', 'StockAdjustmentDetailPage', 'adjustment'],
      ['material-requests', 'MaterialRequestsPage', 'MaterialRequestDetailPage', 'material'],
    ] as const) {
      expect([path, `${path}/:id`, `${path}/awaiting-decision`].map(drawnAt), path).toEqual([
        register,
        record,
        `AwaitingDecisionPage of="${of}"`,
      ]);
    }
  });
});

describe('the mount', () => {
  it('is lazy, inside RequireAuth, above the platform’s `/` and the catch-all', () => {
    expect(APP).toContain(
      "const AdministrationRoutes = lazy(() => import('../../modules/administration/routes'));",
    );
    const at = APP.indexOf('path="/administration/*"');
    expect(at).toBeGreaterThan(-1);
    const block = APP.slice(at, APP.indexOf('/>\n', APP.indexOf('</RequireAuth>', at)));
    expect(block).toContain('<RequireAuth>');
    expect(block).toContain('<AdministrationRoutes />');
    expect(at).toBeLessThan(APP.indexOf('path="/"'));
    expect(at).toBeLessThan(APP.indexOf('path="/*"'));
  });
});

describe('the sidebar rows match the routes that exist', () => {
  it('finds the module’s sixteen rows — the procurement policy last (P3.W3)', () => {
    expect(NAV_ROWS.map((row) => row.route)).toEqual([
      '/administration',
      '/administration/warehouses',
      '/administration/items',
      '/administration/catalogs',
      '/administration/suppliers',
      '/administration/purchase-requests',
      '/administration/rfqs',
      '/administration/purchase-orders',
      '/administration/stock',
      '/administration/goods-receipts',
      '/administration/supplier-returns',
      '/administration/stock-adjustments',
      '/administration/material-requests',
      '/administration/stock-issues',
      '/administration/stock-returns',
      '/administration/procurement-policy',
    ]);
  });

  it('points every row at a declared route', () => {
    const declared = new Set([
      '/administration',
      ...declaredPaths().map((p) => `/administration/${p}`),
    ]);
    expect(NAV_ROWS.filter((row) => !declared.has(row.route)).map((row) => row.route)).toEqual([]);
  });

  it('keys every row on its route’s guard — the home on the items key, as the design fixes it', () => {
    for (const row of NAV_ROWS) {
      if (row.route === '/administration') {
        expect(row.permission).toBe('administrationItem.view');
        continue;
      }
      expect(guardOf(row.route.replace('/administration/', '')), row.route).toEqual([
        row.permission,
      ]);
    }
  });

  it('gives each row the page’s own title, word for word, in both languages', () => {
    const KEYS: Record<string, string> = {
      '/administration': 'administration.nav.home',
      '/administration/warehouses': 'administration.nav.warehouses',
      '/administration/items': 'administration.nav.items',
      '/administration/catalogs': 'administration.nav.catalogs',
      '/administration/suppliers': 'administration.nav.suppliers',
      '/administration/purchase-requests': 'administration.nav.purchaseRequests',
      '/administration/rfqs': 'administration.nav.rfqs',
      '/administration/purchase-orders': 'administration.nav.purchaseOrders',
      '/administration/stock': 'administration.nav.stock',
      '/administration/goods-receipts': 'administration.nav.goodsReceipts',
      '/administration/supplier-returns': 'administration.nav.supplierReturns',
      '/administration/stock-adjustments': 'administration.nav.stockAdjustments',
      '/administration/material-requests': 'administration.nav.materialRequests',
      '/administration/stock-issues': 'administration.nav.stockIssues',
      '/administration/stock-returns': 'administration.nav.stockReturns',
      '/administration/procurement-policy': 'administration.nav.procurementPolicy',
    };
    for (const row of NAV_ROWS) {
      const key = KEYS[row.route] as string;
      expect(translate('en', key), row.route).toBe(row.en);
      expect(translate('ar', key), row.route).toBe(row.ar);
    }
  });

  it('names the category «الشئون الإدارية», never the System Administration’s English name', () => {
    expect(catalogBlock()).toContain("ar: 'الشئون الإدارية',");
    expect(translate('en', 'administration.module.title')).toBe('Administrative Affairs');
    expect(translate('ar', 'administration.module.title')).toBe('الشئون الإدارية');
  });
});

describe('the home’s tiles, the routes, the guards and the rows', () => {
  it('points every tile at a route this module serves', () => {
    const served = new Set([
      '/administration',
      ...declaredPaths().map((p) => `/administration/${p}`),
    ]);
    expect(ADMINISTRATION_SHORTCUTS.map((card) => card.to).filter((to) => !served.has(to))).toEqual(
      [],
    );
  });

  it.each(ADMINISTRATION_SHORTCUTS.map((card) => ({ card })))(
    'shows the $card.to tile on the key its route guard asks, under a sidebar row on that key and in its glyph',
    ({ card }) => {
      expect(guardOf(card.to.replace('/administration/', ''))).toEqual([card.permission]);
      const row = NAV_ROWS.find(({ route }) => route === card.to);
      expect(row?.permission).toBe(card.permission);
      // A name that nothing registers draws the neutral glyph, and says nothing.
      expect(resolveNavIcon(row?.icon, () => null)).toBe(card.icon);
      expect(card.titleKey).toMatch(/^administration\.nav\./u);
    },
  );

  it('offers every routed screen a tile but the records, the editors, the six work lists, the movements, the two cards, the opening balances and the integrity report, which their registers open', () => {
    const tiled = new Set(ADMINISTRATION_SHORTCUTS.map((card) => card.to));
    const untiled = declaredPaths()
      .map((p) => `/administration/${p}`)
      .filter((route) => !tiled.has(route));
    // The purchase-request register has its tile from P2.W2. What awaits a decision has none
    // (OD-62 A ships one row): the register's action and the home's count open it, and so the
    // orders' (P4.W3), the stock adjustments' (P5.W1b) and the material requests' (P6.W1a). What is
    // still to be bought has none either: the requests' register and the RFQs' open it (P3.W1). What is still to come has none: the
    // receipts' register and the home's count open it (P5.W3a). The stock's movements open from the
    // balances' header (P5.W1a), and so do the opening balances (P5.W2). An item's card opens from its
    // balance, from its record and from the movements, and says nothing until one names it; a store's from its
    // row and from the balances' header, and so does the integrity report, for the few who may ask for it
    // (P5.W6b).
    expect(untiled).toEqual([
      '/administration/items/:id',
      '/administration/suppliers/:id',
      '/administration/purchase-requests/awaiting-decision',
      '/administration/purchase-requests/awaiting-sourcing',
      '/administration/purchase-requests/new',
      '/administration/purchase-requests/:id',
      '/administration/purchase-requests/:id/edit',
      '/administration/rfqs/:id',
      '/administration/rfqs/:id/edit',
      '/administration/rfqs/:id/quotations/new',
      '/administration/rfqs/:id/quotations/:quotationId/edit',
      '/administration/purchase-orders/awaiting-decision',
      '/administration/purchase-orders/new',
      '/administration/purchase-orders/:id',
      '/administration/purchase-orders/:id/edit',
      '/administration/stock/movements',
      '/administration/stock/item-card',
      '/administration/stock/warehouse-card',
      '/administration/stock/opening-balances',
      '/administration/stock/opening-balances/new',
      '/administration/stock/opening-balances/:id',
      '/administration/stock/opening-balances/:id/edit',
      '/administration/reports/stock-integrity',
      '/administration/goods-receipts/receivable',
      '/administration/goods-receipts/new',
      '/administration/goods-receipts/:id',
      '/administration/goods-receipts/:id/edit',
      '/administration/supplier-returns/new',
      '/administration/supplier-returns/:id',
      '/administration/supplier-returns/:id/edit',
      '/administration/stock-adjustments/awaiting-decision',
      '/administration/stock-adjustments/new',
      '/administration/stock-adjustments/:id',
      '/administration/stock-adjustments/:id/edit',
      '/administration/material-requests/awaiting-decision',
      '/administration/material-requests/new',
      '/administration/material-requests/:id',
      '/administration/material-requests/:id/edit',
      '/administration/stock-issues/new',
      '/administration/stock-issues/:id',
      '/administration/stock-issues/:id/edit',
      '/administration/stock-returns/new',
      '/administration/stock-returns/:id',
      '/administration/stock-returns/:id/edit',
    ]);
  });
});
