// The Administrative Affairs sidebar, checked against the code it describes (design §13.3–§13.4,
// §19.8) — the Operations nav spec's shape (`seed-navigation-operations.spec.ts`).
//
// Three files have to agree and nothing else makes them:
//
//   seed-navigation.ts                  which Administrative Affairs pages EXIST as sidebar rows
//   web/…/administration/routes.tsx     which routes exist and what guards them
//   administration.module.ts            which permissions the module actually declares
//
// All three are read as SOURCE (or as the declarations the seed exports) and compared. A routed
// screen with no row is invisible; a row for a page that does not exist is a 404 in the sidebar; a
// row keyed on another key than its route's guard is offered to a reader the router then refuses.
// Unlike Operations, a routed screen may go without a row — the item and supplier records, each
// opened from its register — but then it is NAMED below with the page that links to it, so a
// screen nothing links to still fails here.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { administrationPermissions } from './modules/administration/administration.module';
import { NAVIGATION_CATALOG } from './seed-navigation';

const HERE = dirname(fileURLToPath(import.meta.url));
const read = (file: string): string => readFileSync(resolve(HERE, file), 'utf8');
const WEB = '../../web/src/modules/administration';

const SEED = read('./seed-navigation.ts');
const ROUTES = read(`${WEB}/routes.tsx`);

const category = NAVIGATION_CATALOG.find((c) => c.en === 'Administrative Affairs');
const rows = category?.apps ?? [];

/**
 * Every guarded route the web subtree declares, as `/administration/<path>` → the key its outer
 * guard asks: its one key, the first of an `anyOf` (a purchase request's record, opened under
 * `.view` or `.approve`), and the read key an editor nests its write key inside (P2.W1).
 */
const FRONTEND_ROUTES = [
  ...ROUTES.matchAll(
    /path="([^"*]+)"\s*element=\{\s*<RequirePermission\s+(?:permission="([^"]+)"|anyOf=\{\[\s*'([^']+)')/gu,
  ),
].map((m) => ({
  route: `/administration/${m[1] as string}`,
  permission: (m[2] ?? m[3]) as string,
}));

/** The routed screens that have no row, each with the page that links to it. */
const ROWLESS: Record<string, { page: string; link: RegExp }> = {
  // The item record, opened from its register's row.
  '/administration/items/:id': {
    page: 'pages/ItemsPage.tsx',
    link: /navigate\(`\/administration\/items\/\$\{item\.id\}`\)/u,
  },
  // The supplier record, opened from its register's row (P1b.W).
  '/administration/suppliers/:id': {
    page: 'pages/SuppliersPage.tsx',
    link: /navigate\(`\/administration\/suppliers\/\$\{supplier\.id\}`\)/u,
  },
  // What awaits a decision within the reader's reach, opened from the register's action and the
  // home's count (P2.W2); OD-62 A ships one row, the register's.
  '/administration/purchase-requests/awaiting-decision': {
    page: 'pages/PurchaseRequestsPage.tsx',
    link: /navigate\('\/administration\/purchase-requests\/awaiting-decision'\)/u,
  },
  // What is still to be bought, opened from the requests' register and the RFQs' (P3.W1).
  '/administration/purchase-requests/awaiting-sourcing': {
    page: 'pages/PurchaseRequestsPage.tsx',
    link: /navigate\('\/administration\/purchase-requests\/awaiting-sourcing'\)/u,
  },
  // A purchase request's editor for a new one, opened from the register's action (P2.W1).
  '/administration/purchase-requests/new': {
    page: 'pages/PurchaseRequestsPage.tsx',
    link: /navigate\('\/administration\/purchase-requests\/new'\)/u,
  },
  // A request's record, opened from its register's row — and from its notices (P2.W1).
  '/administration/purchase-requests/:id': {
    page: 'pages/PurchaseRequestsPage.tsx',
    link: /navigate\(`\/administration\/purchase-requests\/\$\{request\.id\}`\)/u,
  },
  // A draft's editor, opened from its record's edit act (P2.W1).
  '/administration/purchase-requests/:id/edit': {
    page: 'pages/PurchaseRequestDetailPage.tsx',
    link: /navigate\(`\/administration\/purchase-requests\/\$\{request\.id\}\/edit`\)/u,
  },
  // An RFQ's record, opened from its register's row (P3.W1).
  '/administration/rfqs/:id': {
    page: 'pages/RfqsPage.tsx',
    link: /navigate\(`\/administration\/rfqs\/\$\{rfq\.id\}`\)/u,
  },
  // An RFQ draft's editor, opened from its record's edit act (P3.W1).
  '/administration/rfqs/:id/edit': {
    page: 'pages/RfqDetailPage.tsx',
    link: /navigate\(`\/administration\/rfqs\/\$\{rfq\.id\}\/edit`\)/u,
  },
  // A new quotation's editor, opened from its RFQ's record (P3.W2).
  '/administration/rfqs/:id/quotations/new': {
    page: 'pages/RfqDetailPage.tsx',
    link: /navigate\(`\/administration\/rfqs\/\$\{rfq\.id\}\/quotations\/new`\)/u,
  },
  // A stored one's, opened from its row on that record (P3.W2).
  '/administration/rfqs/:id/quotations/:quotationId/edit': {
    page: 'components/QuotationsCard.tsx',
    link: /navigate\(`\/administration\/rfqs\/\$\{rfqId\}\/quotations\/\$\{quotation\.id\}\/edit`\)/u,
  },
  // A purchase order's record, opened from its register's row (P4.W1).
  '/administration/purchase-orders/:id': {
    page: 'pages/PurchaseOrdersPage.tsx',
    link: /navigate\(`\/administration\/purchase-orders\/\$\{order\.id\}`\)/u,
  },
  // The orders awaiting a decision within the reader's reach, opened from the register's action and
  // the home's count, as the requests' are (P4.W3).
  '/administration/purchase-orders/awaiting-decision': {
    page: 'pages/PurchaseOrdersPage.tsx',
    link: /navigate\('\/administration\/purchase-orders\/awaiting-decision'\)/u,
  },
  // A new order's editor, opened from its RFQ's record, on the supplier it is written to (P4.W2).
  '/administration/purchase-orders/new': {
    page: 'components/OrderCitations.tsx',
    link: /`\/administration\/purchase-orders\/new\?rfqId=\$\{rfqId\}&quotationId=\$\{quotationId\}`/u,
  },
  // A draft's, opened from its record's edit act (P4.W2).
  '/administration/purchase-orders/:id/edit': {
    page: 'pages/PurchaseOrderDetailPage.tsx',
    link: /navigate\(`\/administration\/purchase-orders\/\$\{order\.id\}\/edit`\)/u,
  },
  // The stock's movements, opened from the balances' header (P5.W1a).
  '/administration/stock/movements': {
    page: 'pages/StockPage.tsx',
    link: /navigate\('\/administration\/stock\/movements'\)/u,
  },
  // An item's card, opened from the item's record, and from its balance and the movements (P5.W6b).
  '/administration/stock/item-card': {
    page: 'pages/ItemDetailPage.tsx',
    link: /navigate\(`\/administration\/stock\/item-card\?item=\$\{item\.id\}`\)/u,
  },
  // A store's card, opened from its row in the register, and from the balances' header (P5.W6b).
  '/administration/stock/warehouse-card': {
    page: 'pages/WarehousesPage.tsx',
    link: /navigate\(`\/administration\/stock\/warehouse-card\?warehouse=\$\{row\.id\}`\)/u,
  },
  // The integrity report, opened from the balances' header by whoever reads the whole company's (P5.W6b).
  '/administration/reports/stock-integrity': {
    page: 'pages/StockPage.tsx',
    link: /navigate\('\/administration\/reports\/stock-integrity'\)/u,
  },
  // The opening balances, opened from the balances' header too (P5.W2).
  '/administration/stock/opening-balances': {
    page: 'pages/StockPage.tsx',
    link: /navigate\('\/administration\/stock\/opening-balances'\)/u,
  },
  // A new opening's editor, opened from the register's action (P5.W2).
  '/administration/stock/opening-balances/new': {
    page: 'pages/OpeningBalancesPage.tsx',
    link: /navigate\('\/administration\/stock\/opening-balances\/new'\)/u,
  },
  // An opening's record, opened from its register's row — and from a movement (P5.W2).
  '/administration/stock/opening-balances/:id': {
    page: 'pages/OpeningBalancesPage.tsx',
    link: /navigate\(`\/administration\/stock\/opening-balances\/\$\{opening\.id\}`\)/u,
  },
  // A draft's editor, opened from its record's edit act (P5.W2).
  '/administration/stock/opening-balances/:id/edit': {
    page: 'pages/OpeningBalanceDetailPage.tsx',
    link: /navigate\(`\/administration\/stock\/opening-balances\/\$\{opening\.id\}\/edit`\)/u,
  },
  // What is still to come to the reader's stores, opened from the receipts' register's action and the
  // home's count (P5.W3a).
  '/administration/goods-receipts/receivable': {
    page: 'pages/GoodsReceiptsPage.tsx',
    link: /navigate\('\/administration\/goods-receipts\/receivable'\)/u,
  },
  // A new receipt's form, opened from the lines due, on the order and the store it is of (P5.W3b).
  '/administration/goods-receipts/new': {
    page: 'pages/ReceivableLinesPage.tsx',
    link: /`\/administration\/goods-receipts\/new\?purchaseOrderId=\$\{group\.purchaseOrderId\}&warehouseId=\$\{group\.warehouse\.warehouseId\}`/u,
  },
  // A receipt's record, opened from its register's row — and from a movement (P5.W3a).
  '/administration/goods-receipts/:id': {
    page: 'pages/GoodsReceiptsPage.tsx',
    link: /navigate\(`\/administration\/goods-receipts\/\$\{receipt\.id\}`\)/u,
  },
  // A draft's form, opened from its record's edit act (P5.W3b).
  '/administration/goods-receipts/:id/edit': {
    page: 'pages/GoodsReceiptDetailPage.tsx',
    link: /navigate\(`\/administration\/goods-receipts\/\$\{receipt\.id\}\/edit`\)/u,
  },
  // A new return's editor, opened from the posted receipt whose goods go back (P5.W4b).
  '/administration/supplier-returns/new': {
    page: 'pages/GoodsReceiptDetailPage.tsx',
    link: /navigate\(`\/administration\/supplier-returns\/new\?goodsReceiptId=\$\{receipt\.id\}`\)/u,
  },
  // A return's record, opened from its register's row — and from its receipt and a movement (P5.W4a).
  '/administration/supplier-returns/:id': {
    page: 'pages/SupplierReturnsPage.tsx',
    link: /navigate\(`\/administration\/supplier-returns\/\$\{row\.id\}`\)/u,
  },
  // Its editor, opened from the record's own action (P5.W4b).
  '/administration/supplier-returns/:id/edit': {
    page: 'pages/SupplierReturnDetailPage.tsx',
    link: /navigate\(`\/administration\/supplier-returns\/\$\{supplierReturn\.id\}\/edit`\)/u,
  },
  // The adjustments awaiting a decision within the reader's reach, opened from the register's action
  // and the home's count, as the orders' are (P5.W1b).
  '/administration/stock-adjustments/awaiting-decision': {
    page: 'pages/StockAdjustmentsPage.tsx',
    link: /navigate\('\/administration\/stock-adjustments\/awaiting-decision'\)/u,
  },
  // A new adjustment's editor, opened from the register's action (P5.W1c).
  '/administration/stock-adjustments/new': {
    page: 'pages/StockAdjustmentsPage.tsx',
    link: /navigate\('\/administration\/stock-adjustments\/new'\)/u,
  },
  // An adjustment's record, opened from its register's row — and from a movement (P5.W1b).
  '/administration/stock-adjustments/:id': {
    page: 'pages/StockAdjustmentsPage.tsx',
    link: /navigate\(`\/administration\/stock-adjustments\/\$\{adjustment\.id\}`\)/u,
  },
  // A draft's editor, opened from its record's edit act (P5.W1c).
  '/administration/stock-adjustments/:id/edit': {
    page: 'pages/StockAdjustmentDetailPage.tsx',
    link: /navigate\(`\/administration\/stock-adjustments\/\$\{adjustment\.id\}\/edit`\)/u,
  },
  // The material requests awaiting a decision within the reader's reach, opened from the register's
  // action and the home's count, as the purchase requests' are (P6.W1a).
  '/administration/material-requests/awaiting-decision': {
    page: 'pages/MaterialRequestsPage.tsx',
    link: /navigate\('\/administration\/material-requests\/awaiting-decision'\)/u,
  },
  // A material request's record, opened from its register's row (P6.W1a).
  '/administration/material-requests/:id': {
    page: 'pages/MaterialRequestsPage.tsx',
    link: /navigate\(`\/administration\/material-requests\/\$\{request\.id\}`\)/u,
  },
  // A new request's editor, opened from the register's action (P6.W2).
  '/administration/material-requests/new': {
    page: 'pages/MaterialRequestsPage.tsx',
    link: /navigate\('\/administration\/material-requests\/new'\)/u,
  },
  // A draft's editor, opened from its record's edit act (P6.W2).
  '/administration/material-requests/:id/edit': {
    page: 'pages/MaterialRequestDetailPage.tsx',
    link: /navigate\(`\/administration\/material-requests\/\$\{request\.id\}\/edit`\)/u,
  },
  // A stock issue's record, opened from its register's row — and from its request's record, and from a
  // movement (P6.W3a).
  '/administration/stock-issues/:id': {
    page: 'pages/StockIssuesPage.tsx',
    link: /navigate\(`\/administration\/stock-issues\/\$\{issue\.id\}`\)/u,
  },
  // A new issue's form, opened from its request's record, which its address names (P6.W3b).
  '/administration/stock-issues/new': {
    page: 'pages/MaterialRequestDetailPage.tsx',
    link: /navigate\(`\/administration\/stock-issues\/new\?materialRequestId=\$\{request\.id\}`\)/u,
  },
  // A draft's editor, opened from its record's edit act (P6.W3b).
  '/administration/stock-issues/:id/edit': {
    page: 'pages/StockIssueDetailPage.tsx',
    link: /navigate\(`\/administration\/stock-issues\/\$\{issue\.id\}\/edit`\)/u,
  },
  // A stock return's record, opened from its register's row — and from its issue's record, and from a
  // movement (P6.W4a).
  '/administration/stock-returns/:id': {
    page: 'pages/StockReturnsPage.tsx',
    link: /navigate\(`\/administration\/stock-returns\/\$\{stockReturn\.id\}`\)/u,
  },
  // A new return's form, opened from its issue's record, which its address names (P6.W4b).
  '/administration/stock-returns/new': {
    page: 'pages/StockIssueDetailPage.tsx',
    link: /navigate\(`\/administration\/stock-returns\/new\?stockIssueId=\$\{issue\.id\}`\)/u,
  },
  // A draft's editor, opened from its record's edit act (P6.W4b).
  '/administration/stock-returns/:id/edit': {
    page: 'pages/StockReturnDetailPage.tsx',
    link: /navigate\(`\/administration\/stock-returns\/\$\{stockReturn\.id\}\/edit`\)/u,
  },
};

describe('the Administrative Affairs category', () => {
  it('is seeded under its own English name — never System Administration’s', () => {
    expect(category, 'the category').toBeDefined();
    expect(category?.ar).toBe('الشئون الإدارية');
    expect(NAVIGATION_CATALOG.filter((c) => c.en === 'Administration')).toHaveLength(1);
  });

  it('sits right after ATM in the catalog, ordered between ATM and System Administration', () => {
    const order = NAVIGATION_CATALOG.map((c) => c.en);
    expect(order.indexOf('Administrative Affairs')).toBe(order.indexOf('ATM') + 1);
    expect(order.indexOf('Administration')).toBe(order.indexOf('Administrative Affairs') + 1);
    const sortOf = (en: string): number =>
      NAVIGATION_CATALOG.find((c) => c.en === en)?.sortOrder ?? NaN;
    expect(category?.sortOrder).toBe(29);
    expect(sortOf('ATM')).toBeLessThan(29);
    expect(sortOf('Administration')).toBeGreaterThan(29);
    // Outside the spans the HR-sections and Operations specs read as text.
    const at = SEED.indexOf("en: 'Administrative Affairs',");
    expect(at).toBeGreaterThan(SEED.indexOf("en: 'ATM',"));
    expect(at).toBeGreaterThan(SEED.indexOf("en: 'Organization',"));
    expect(at).toBeGreaterThan(SEED.indexOf("en: 'Fleet',"));
  });

  it('keeps its icon line directly above its sortOrder — the launcher spec reads it there', () => {
    expect(SEED).toMatch(
      /en: 'Administrative Affairs',\n\s*ar: 'الشئون الإدارية',\n(?:\s*\/\/.*\n)*\s*icon: 'box',\n\s*sortOrder: 29,/u,
    );
  });

  it('ships no sections and no retirements yet (OD-62 A)', () => {
    expect(category?.retired).toBeUndefined();
    expect(category?.iconRevision).toBeUndefined();
  });
});

describe('the rows', () => {
  it('are the five Phase 1 screens, the three procurement registers, the stock, the goods receipts, the supplier returns, the stock adjustments, the material requests, the stock issues, the stock returns and the policy, in order (P2.W1, P3.W1, P4.W1, P5.W1a, P5.W3a, P5.W4a, P5.W1b, P6.W1a, P6.W3a, P6.W4a, P3.W3)', () => {
    expect(rows.map((row) => [row.en, row.ar, row.route])).toEqual([
      ['Administrative Affairs Home', 'الرئيسية', '/administration'],
      ['Warehouses', 'المخازن', '/administration/warehouses'],
      ['Items', 'الأصناف', '/administration/items'],
      ['Units and categories', 'وحدات القياس والتصنيفات', '/administration/catalogs'],
      ['Suppliers', 'الموردون', '/administration/suppliers'],
      ['Purchase requests', 'طلبات الشراء', '/administration/purchase-requests'],
      ['Requests for quotation', 'طلبات عروض الأسعار', '/administration/rfqs'],
      ['Purchase orders', 'أوامر الشراء', '/administration/purchase-orders'],
      ['Stock', 'المخزون', '/administration/stock'],
      ['Goods receipts', 'أذون الاستلام', '/administration/goods-receipts'],
      ['Supplier returns', 'مرتجعات المشتريات', '/administration/supplier-returns'],
      ['Stock adjustments', 'التسويات المخزنية', '/administration/stock-adjustments'],
      ['Material requests', 'طلبات الصرف', '/administration/material-requests'],
      ['Stock issues', 'أذون الصرف', '/administration/stock-issues'],
      ['Stock returns', 'مرتجعات الصرف', '/administration/stock-returns'],
      ['Procurement policy', 'سياسة المشتريات', '/administration/procurement-policy'],
    ]);
  });

  it('use keys the module actually declares — no parallel permission system', () => {
    const declared = new Set(administrationPermissions.map((p) => p.key));
    for (const row of rows) expect(declared.has(row.permission), row.route).toBe(true);
  });

  it('key the home on the items key — the index itself carries no guard', () => {
    expect(rows.find((row) => row.route === '/administration')?.permission).toBe(
      'administrationItem.view',
    );
    expect(ROUTES).toContain('<Route index element={<AdministrationHomePage />} />');
  });

  it('match the permission the client route guard checks, route by route', () => {
    expect(FRONTEND_ROUTES.length).toBeGreaterThan(0);
    const guardOf = new Map(FRONTEND_ROUTES.map((r) => [r.route, r.permission]));
    for (const row of rows) {
      if (row.route === '/administration') continue;
      expect(guardOf.get(row.route), `${row.route} guard`).toBe(row.permission);
    }
  });

  it('use only icon names the sidebar registry resolves, none twice', () => {
    // An unregistered name falls back silently to a neutral glyph, which looks like a choice.
    const registry = read('../../web/src/platform/navigation/app-icon.tsx');
    const known = new Set([...registry.matchAll(/^ {2}([a-z]+):/gmu)].map((m) => m[1] as string));
    expect(known.size).toBeGreaterThan(10);
    for (const row of rows)
      expect(known.has(row.icon), `${row.route} icon '${row.icon}'`).toBe(true);
    expect(known.has(category?.icon ?? ''), `category icon '${category?.icon ?? ''}'`).toBe(true);
    expect(rows.map((row) => row.icon)).toEqual([
      'home',
      'warehouse',
      'box',
      'tag',
      'company',
      'clipboard',
      'chat',
      'cart',
      'layers',
      'inbox',
      'undo',
      'edit',
      'file',
      'upload',
      'corner',
      'settings',
    ]);
    expect(new Set(rows.map((row) => row.icon)).size).toBe(rows.length);
  });
});

describe('no shipped screen is unreachable', () => {
  it('gives every guarded route a row, or names the page that links to it', () => {
    const catalogued = new Set(rows.map((row) => row.route));
    const unlinked = FRONTEND_ROUTES.filter((r) => !catalogued.has(r.route)).flatMap((r) => {
      const rowless = ROWLESS[r.route];
      if (rowless === undefined) return [r.route];
      return rowless.link.test(read(`${WEB}/${rowless.page}`)) ? [] : [`${r.route} (no link)`];
    });
    expect(unlinked, 'routed screens with neither a row nor a page linking to them').toEqual([]);
  });

  it('names no rowless screen that has a row, or that is not routed', () => {
    const routed = new Set(FRONTEND_ROUTES.map((r) => r.route));
    for (const route of Object.keys(ROWLESS)) {
      expect(routed.has(route), route).toBe(true);
      expect(rows.map((row) => row.route)).not.toContain(route);
    }
  });

  it('points every row at a route the frontend serves', () => {
    const served = new Set(['/administration', ...FRONTEND_ROUTES.map((r) => r.route)]);
    expect(rows.filter((row) => !served.has(row.route)).map((row) => row.route)).toEqual([]);
  });
});
