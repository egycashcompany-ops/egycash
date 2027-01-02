// Administrative Affairs module manifest — «الشئون الإدارية»: warehouses and procurement
// (docs/12-planning/administration-module-design.md and its three companion files).
//
// The one manifest of the module, grown slice by slice exactly as IT's and ATM's were, never a
// second one. P1a.1 shipped the catalog's first two lists — units of measure and item categories —
// on one key and one page; P1a.2 added the items, their three keys and their page; P1a.3 added the
// warehouses, their three keys and their page, and the people the keeper is picked from; P1b.1
// added the suppliers, their three keys, their page and their papers' authorizer (§19.1); P2.2
// adds the purchase requests, their four keys and their page (P2 plan §9.1), P2.3 their
// submission to the platform's approval engine, under a request type of the module's own, P2.6
// their files' authorizer (P2 plan §4.3), P2.4 their decisions and returns on that engine, and P2.5
// their cancel, its key and its route, within the router P2.2 mounted. A key ships with its
// operation and a page with its keys: a key whose page is missing fails boot, and so does a page
// with no key. The procurement policy, its key and its page joined in P3.5 (P3 plan §6.3, §9.1).
// P2.7 adds their daily sweep, the module's first scheduled task (P2 plan §11.2), and the
// register's summary on the same router. P3.2 adds the requests for quotation, their three keys and
// their page (P3 plan §9.1), and P3.3 their issue, the close of their bidding and their paper within
// that router, with the module's six settings: who signs its papers. P3.4 adds the quotations their
// suppliers answer with, nested under the same router and its keys, and their files' authorizer.
// P3.6 adds their comparison and their award, its key and the signed award sheet, there too. P3.8
// adds their own daily sweep, the second scheduled task (P3 plan §11). P4.4 adds the purchase orders,
// four keys beside the approval key P4.2 declared for the bands' chains, and their router (P4 plan
// §9.1): drafts written from an RFQ's award, changed and cancelled. P5.2 adds the stock's two lists,
// their key and their page (P5 plan §9.1), over the ledger of P5.1. P5.3a adds the stock adjustments,
// as drafts: two of their three keys, their page, their router and their evidence's authorizer; and
// P5.3b their decision, with the third key, the type its chains are written for, and the first posting.
// P5.4 adds the opening balances: the stock's second key, their router and their evidence's authorizer.
// P5.6a adds the goods receipts, as drafts: their first two keys, their page, their router and their
// files' authorizer, and what they answer to the orders they are written on; and P5.6b what is due at the
// stores of whoever writes them. P5.7a adds the supplier returns, as drafts: their two keys, their page,
// their router and their evidence's authorizer, and what they answer to the receipts they are written on;
// and P5.7b their posting. P5.8a adds the posting of the receipts. P5.11a adds what the adjustments tell:
// the fourth scheduled task, and their desk on senior management's page. P5.10b adds the reports' router,
// under the stock's own keys: the cards of an item and of a store, and their files. P6.1 adds the material
// requests, as drafts: four of their five keys, their page, their router and their files' authorizer, and
// what they answer to an item's unit and to a store's retirement (P6 plan §9.1). P6.2 adds their submission
// and their decision, with the fifth key and the type its chains are written for, and what they tell: the
// sixth scheduled task, and their desk on senior management's page. P6.3 adds the stock issues, as drafts:
// their first two keys, their page and their router, and what they answer to the request they are written on
// and to a store's retirement. P6.4a adds the stock returns, as drafts: their two keys, their page, their
// router and their files' authorizer, and what they answer to the issue they bring goods back of and to a
// store's retirement; and P6.4b their posting. P6.5a adds the posting of the issues, and what it does to the
// request that they answer; and P6.5b the cancel of what is left of a request, under its department's key or
// its store's. P6.6 adds their papers: the issue's, with the key that prints it, and its files' authorizer,
// and the return's. P6.7 adds what a leaver leaves behind: the seventh scheduled task, which ends their drafts,
// and the module's first subscription, to HR's exit.
import {
  declarePermissions,
  HrEmployeeEvents,
  type PageDef,
  type PermissionDef,
} from '@ecms/contracts';
import { type ModuleManifest } from '../../platform/kernel/module-registry';
import { seedAdministration } from './administration.seed';
import { registerAdministrationSettings } from './administration.settings';
import { registerAdministrationCompanyFigures } from './company-figures';
import { buildAdministrationCatalogItemsRouter } from './catalog/catalog-items';
import { buildAdministrationItemCategoriesRouter } from './catalog/item-categories';
import { buildAdministrationItemsRouter } from './catalog/items';
import { administrationPeopleService, buildAdministrationPeopleRouter } from './people/index';
import { buildAdministrationProcurementPolicyRouter } from './procurement/procurement-policy/index';
import {
  buildAdministrationPurchaseOrdersRouter,
  lateDeliverySweeps,
  purchaseOrderFileAuthorizer,
  purchaseOrderSweeps,
  registerPurchaseOrderDesk,
} from './procurement/purchase-orders/index';
import {
  buildAdministrationPurchaseRequestsRouter,
  purchaseRequestFileAuthorizer,
  purchaseRequestLeaverDrafts,
  purchaseRequestSweeps,
  registerPurchaseRequestDesk,
} from './procurement/purchase-requests/index';
import {
  buildAdministrationRfqsRouter,
  rfqFileAuthorizer,
  rfqSweeps,
} from './procurement/rfqs/index';
import {
  buildAdministrationSuppliersRouter,
  supplierFileAuthorizer,
} from './procurement/suppliers';
import { buildAdministrationReportsRouter } from './reports/index';
import {
  buildAdministrationGoodsReceiptsRouter,
  goodsReceiptFileAuthorizer,
} from './warehouses/goods-receipts/index';
import {
  buildAdministrationMaterialRequestsRouter,
  materialRequestFileAuthorizer,
  materialRequestLeaverDrafts,
  materialRequestSweeps,
  registerMaterialRequestDesk,
} from './warehouses/material-requests/index';
import {
  buildAdministrationOpeningBalancesRouter,
  openingBalanceFileAuthorizer,
} from './warehouses/opening-balances/index';
import {
  buildAdministrationStockBalancesRouter,
  buildAdministrationStockMovementsRouter,
} from './warehouses/stock/index';
import {
  buildAdministrationStockAdjustmentsRouter,
  registerStockAdjustmentDesk,
  stockAdjustmentFileAuthorizer,
  stockAdjustmentSweeps,
} from './warehouses/stock-adjustments/index';
import {
  buildAdministrationStockIssuesRouter,
  stockIssueFileAuthorizer,
} from './warehouses/stock-issues/index';
import {
  buildAdministrationStockReturnsRouter,
  stockReturnFileAuthorizer,
} from './warehouses/stock-returns/index';
import {
  buildAdministrationSupplierReturnsRouter,
  supplierReturnFileAuthorizer,
} from './warehouses/supplier-returns/index';
import {
  buildAdministrationWarehousesRouter,
  recordKeeperExit,
} from './warehouses/warehouses/index';
// The module's approval request types register as the manifest loads, beside its permissions
// (design §6.4): a chain can name only a type the engine knows, and a key the type offers.
import './shared/approvals';
import { cancelLeaversDrafts, LEAVER_DRAFTS_TASK } from './shared/leaver-drafts';

registerAdministrationSettings();
// The module's own numbers on the company-wide screens (docs/12-planning/executive-module-design.md §4).
registerAdministrationCompanyFigures();
// The requests of both kinds, the orders and the adjustments that wait on management, on its own page (§5
// of the same design).
registerPurchaseRequestDesk();
registerPurchaseOrderDesk();
registerStockAdjustmentDesk();
registerMaterialRequestDesk();

// One grant over every catalog kind, as `itCatalog.manage` is (§6.2): units and item categories
// are configuration the same people keep. Held at ORGANIZATION scope by its services (OD-04 A).
const catalogPermissions = declarePermissions(
  'administration',
  'administrationCatalog',
  { en: 'Units and item categories', ar: 'وحدات القياس وتصنيفات الأصناف' },
  [],
  [
    {
      action: 'manage',
      name: {
        en: 'Manage units and item categories',
        ar: 'إدارة وحدات القياس وتصنيفات الأصناف',
      },
    },
  ],
  'administration.catalogs',
);

// The stores of each branch (§6.2): `view` reads the warehouses its scope reaches, fail-closed
// (§7.2), and `create`, `edit` write — deactivation included — in a branch the key reaches. Not
// held to organization scope: a warehouse is a branch record, not organization-wide master data.
const warehousePermissions = declarePermissions(
  'administration',
  'administrationWarehouse',
  { en: 'Warehouses', ar: 'المخازن' },
  ['view', 'create', 'edit'],
  [],
  'administration.warehouses',
);

// The item master (§6.2): `view` reads the register organization-wide — master data is read whole
// (§7.1) — and `create`, `edit` write it, deactivation included, at organization scope (OD-04 A).
const itemPermissions = declarePermissions(
  'administration',
  'administrationItem',
  { en: 'Items', ar: 'الأصناف' },
  ['view', 'create', 'edit'],
  [],
  'administration.items',
);

// The supplier register (§6.2; OD-01 C, ADR-040): `view` reads it organization-wide, papers
// included — master data is read whole (§7.1) — and `create`, `edit` write it, deactivation and
// papers included, at organization scope (OD-04 A). The Arabic resource name follows the verbal
// noun of each label, so it is genitive — «عرض الموردين», as Fleet's «عرض السائقين» — while the
// page keeps the nominative «الموردون».
const supplierPermissions = declarePermissions(
  'administration',
  'administrationSupplier',
  { en: 'Suppliers', ar: 'الموردين' },
  ['view', 'create', 'edit'],
  [],
  'administration.suppliers',
);

// Purchase requests (P2 plan §9.1; design §6.2): `view` reads the register and a record within its
// scope; `create` raises a draft and submits it (P2.3), on the holder's own department copy (OD-16
// A); `edit` edits a draft, the requester's own; `approve` decides a rung, and opens the record of
// what it decides, at each rung's own scope (OD-69 (i)) — declared now so the chains of P2.3 can
// name it (ADR-041 decision 9); `cancel` (P2.5) ends a request while nothing on it is ordered, and
// what is left of one once something is (P4.3), within the Unit it covers (OD-28 A) — the
// procurement manager's key. A requester's own withdrawal
// needs no key of its own: it rides `.view` (OD-28.4 (i); P2 plan §7.4).
const purchaseRequestPermissions = declarePermissions(
  'administration',
  'administrationPurchaseRequest',
  { en: 'Purchase requests', ar: 'طلبات الشراء' },
  ['view', 'create', 'edit', 'approve'],
  [
    {
      action: 'cancel',
      name: {
        en: 'Cancel purchase requests, or what is left of them',
        ar: 'إلغاء طلبات الشراء أو المتبقي منها',
      },
    },
  ],
  'administration.purchase-requests',
);

// Requests for quotation (P3 plan §9.1; design §6.2): `view` reads the register and a record, and
// prints its papers, fail-closed by branch (§7.2); `create` drafts one on the holder's own branch
// (OD-22 A, §7.5) and issues it; `edit` changes a draft, closes the bidding and cancels. Writes
// ask the key's reach over the branch, as a warehouse's do. The suppliers' quotations have no key of
// their own (P3.4): `view` reads them, prices and files included (P3Q-6), and `edit` records,
// corrects and withdraws them. `award` (P3.6) chooses their offers and files the signed award sheet:
// the procurement manager's key, never beside the policy's below (OD-21). `export` (P3.7) takes the
// comparison of those offers away as a file: the internal auditor's key (OD-60 A).
const rfqPermissions = declarePermissions(
  'administration',
  'administrationRfq',
  { en: 'Requests for quotation', ar: 'طلبات عروض الأسعار' },
  ['view', 'create', 'edit', 'export'],
  [
    {
      action: 'award',
      name: { en: 'Award requests for quotation', ar: 'ترسية طلبات عروض الأسعار' },
    },
  ],
  'administration.rfqs',
);

// Purchase orders (P4 plan §9.1; design §6.2): `view` reads the register and a record, fail-closed by
// branch (§7.2); `create` drafts one from an RFQ's award on the holder's own branch (OD-22 A), and
// submits it (P4.5); `edit` changes a draft; `approve` decides a rung of an order's chain at the
// rung's own scope (OD-69 (i)), and opens the record of what it decides; `print` prints its paper, and
// `issue` sends it to its supplier and files the copy that comes back signed (P4.6); `close` ends an
// order, whole or in part, and cancels a draft (OD-28 A): the procurement manager's key, which the
// officer lacks; `export` takes the register away as a file (OD-60 A; P4.7).
// The labels are worded for what each key does, so the read and the edit say of which orders.
const purchaseOrderPermissions = declarePermissions(
  'administration',
  'administrationPurchaseOrder',
  { en: 'Purchase orders', ar: 'أوامر الشراء' },
  [],
  [
    { action: 'view', name: { en: 'View purchase orders', ar: 'عرض أوامر الشراء' } },
    {
      action: 'create',
      name: { en: 'Create and submit purchase orders', ar: 'إنشاء أوامر الشراء وتقديمها' },
    },
    {
      action: 'edit',
      name: { en: 'Edit draft purchase orders', ar: 'تعديل مسودات أوامر الشراء' },
    },
    { action: 'approve', name: { en: 'Approve purchase orders', ar: 'اعتماد أوامر الشراء' } },
    { action: 'print', name: { en: 'Print purchase orders', ar: 'طباعة أوامر الشراء' } },
    {
      action: 'issue',
      name: {
        en: 'Issue purchase orders to suppliers',
        ar: 'إصدار أوامر الشراء للموردين',
      },
    },
    {
      action: 'close',
      name: {
        en: 'Close, short-close and cancel purchase orders',
        ar: 'إغلاق أوامر الشراء كليًا أو جزئيًا وإلغاؤها',
      },
    },
    { action: 'export', name: { en: 'Export purchase orders', ar: 'تصدير أوامر الشراء' } },
  ],
  'administration.purchase-orders',
);

// The stock (P5 plan §9.1; design §6.2): `view` reads what each store holds, the movements that made it
// so and the openings it began with, fail-closed by the store's branch (§7.2), and is worded for what it
// reads, since the page is named «المخزون» and the stores «المخازن»; `openBalance` writes an opening,
// posts one that somebody else prepared and cancels one, and counts at the company's level alone (OD-69 A);
// `export` takes the balances and the movements away as files, within its own reach, and is worded for the
// cards too, whose files join them (P5.10b). Every other document that moves stock is posted under a key of
// its own.
const stockPermissions = declarePermissions(
  'administration',
  'administrationStock',
  { en: 'Stock', ar: 'المخزون' },
  [],
  [
    {
      action: 'view',
      name: { en: 'View stock balances and movements', ar: 'عرض أرصدة المخزون وحركته' },
    },
    {
      action: 'openBalance',
      name: {
        en: 'Record and post opening balances',
        ar: 'تسجيل الأرصدة الافتتاحية وترحيلها',
      },
    },
    {
      action: 'export',
      name: {
        en: 'Export stock balances, movements and cards',
        ar: 'تصدير أرصدة المخزون وحركته وكروته',
      },
    },
  ],
  'administration.stock',
);

// Stock adjustments (P5 plan §9.1; design §6.2): `view` reads the register, a record and its files,
// fail-closed by the store's branch (§7.2); `create` writes a draft on a store of its reach, and
// changes, submits and cancels one, whoever began it (OD-10 A), files the copy that was signed, and
// picks its items and its store without the keys of the masters; `approve` is the one its chain's rungs
// name, held at the rung's level, and reads the record it decides. The last approval moves the stock.
const stockAdjustmentPermissions = declarePermissions(
  'administration',
  'administrationStockAdjustment',
  { en: 'Stock adjustments', ar: 'التسويات المخزنية' },
  [],
  [
    { action: 'view', name: { en: 'View stock adjustments', ar: 'عرض التسويات المخزنية' } },
    {
      action: 'create',
      name: {
        en: 'Create, submit and cancel stock adjustments',
        ar: 'إنشاء التسويات المخزنية وتقديمها وإلغاؤها',
      },
    },
    {
      action: 'approve',
      name: { en: 'Approve stock adjustments', ar: 'اعتماد التسويات المخزنية' },
    },
  ],
  'administration.stock-adjustments',
);

// Goods receipts (P5 plan §9.1; design §6.2): `view` reads the register, a record and its files,
// fail-closed by the store's branch (§7.2), and says no price: what a posted one cost is for whoever also
// reads its order (§9.3); `create` writes a draft on an order that delivers to a store of its reach, and
// changes, posts and cancels one, whoever began it (OD-10 A), and files the copy that was signed, without
// the keys of the orders. Whoever approved an order posts none of its receipts, whatever they hold (A2).
// `print` previews a draft's paper and prints a posted one's, counted; the forms of a return and of an
// adjustment are their readers'. `export` takes the register away as a file, within its own reach, and says
// a price only to whoever reads the order.
const goodsReceiptPermissions = declarePermissions(
  'administration',
  'administrationGoodsReceipt',
  { en: 'Goods receipts', ar: 'أذون الاستلام' },
  [],
  [
    { action: 'view', name: { en: 'View goods receipts', ar: 'عرض أذون الاستلام' } },
    {
      action: 'create',
      name: { en: 'Record and post goods receipts', ar: 'تسجيل أذون الاستلام وترحيلها' },
    },
    { action: 'export', name: { en: 'Export goods receipts', ar: 'تصدير أذون الاستلام' } },
    { action: 'print', name: { en: 'Print goods receipts', ar: 'طباعة أذون الاستلام' } },
  ],
  'administration.goods-receipts',
);

// Supplier returns (P5 plan §9.1; design §6.2): `view` reads the register, a record and its files,
// fail-closed by the store's branch (§7.2); `create` writes a draft on a posted receipt of a store of its
// reach, and changes, posts and cancels one, whoever began it (OD-10 A), and files the copy that was signed,
// without the key of the receipts.
const supplierReturnPermissions = declarePermissions(
  'administration',
  'administrationSupplierReturn',
  { en: 'Supplier returns', ar: 'مرتجعات المشتريات' },
  [],
  [
    { action: 'view', name: { en: 'View supplier returns', ar: 'عرض مرتجعات المشتريات' } },
    {
      action: 'create',
      name: { en: 'Record and post supplier returns', ar: 'تسجيل مرتجعات المشتريات وترحيلها' },
    },
  ],
  'administration.supplier-returns',
);

// Material requests (P6 plan §9.1, §9.3; design §6.2): `view` reads the register, a request and its files,
// within its grant's scope over the branch and the requester's department, and lets a requester withdraw
// their own; `create` raises a draft for its holder's own department and reads the items and the stores it
// may ask, without the keys of the masters; `edit` changes one, its requester's alone; `approve` decides a
// rung of its chain, returns one and reads what it decides on; `cancel` ends one of its department, whoever
// asked.
const materialRequestPermissions = declarePermissions(
  'administration',
  'administrationMaterialRequest',
  { en: 'Material requests', ar: 'طلبات الصرف' },
  [],
  [
    { action: 'view', name: { en: 'View material requests', ar: 'عرض طلبات الصرف' } },
    {
      action: 'create',
      name: { en: 'Create and submit material requests', ar: 'إنشاء طلبات الصرف وتقديمها' },
    },
    {
      action: 'edit',
      name: { en: 'Edit draft material requests', ar: 'تعديل مسودات طلبات الصرف' },
    },
    {
      action: 'approve',
      name: { en: 'Approve material requests', ar: 'اعتماد طلبات الصرف' },
    },
    {
      action: 'cancel',
      name: {
        en: 'Cancel material requests and what is left of them',
        ar: 'إلغاء طلبات الصرف والمتبقي منها',
      },
    },
  ],
  'administration.material-requests',
);

// Stock issues (P6 plan §9.1; design §6.2): `view` reads the register and a record, fail-closed by the
// store's branch (§7.2); `create` writes a draft on an approved request of a store of its reach, and changes,
// posts and cancels one, whoever began it (OD-10 A), and files the copy that was signed, without the keys of
// the requests, and picks the recipient among the people it reaches. `print` previews a draft's paper and
// prints a posted one's, counted.
const stockIssuePermissions = declarePermissions(
  'administration',
  'administrationStockIssue',
  { en: 'Stock issues', ar: 'أذون الصرف' },
  [],
  [
    { action: 'view', name: { en: 'View stock issues', ar: 'عرض أذون الصرف' } },
    {
      action: 'create',
      name: { en: 'Record and post stock issues', ar: 'تسجيل أذون الصرف وترحيلها' },
    },
    { action: 'print', name: { en: 'Print stock issues', ar: 'طباعة أذون الصرف' } },
  ],
  'administration.stock-issues',
);

// Stock returns (P6 plan §9.1; design §6.2): `view` reads the register, a record and its files, fail-closed by
// the store's branch (§7.2); `create` writes a draft on a posted issue of a store of its reach, and changes it,
// files its evidence, posts and cancels it, whoever began it (OD-10 A), and files the copy that was signed,
// without the keys of the issues, and names who brought the goods among the people it reaches. Its form is its
// readers'.
const stockReturnPermissions = declarePermissions(
  'administration',
  'administrationStockReturn',
  { en: 'Stock returns', ar: 'مرتجعات الصرف' },
  [],
  [
    { action: 'view', name: { en: 'View stock returns', ar: 'عرض مرتجعات الصرف' } },
    {
      action: 'create',
      name: { en: 'Record and post stock returns', ar: 'تسجيل مرتجعات الصرف وترحيلها' },
    },
  ],
  'administration.stock-returns',
);

// The procurement policy (P3 plan §9.1; OD-23 A): how many quotations a purchase needs by its value,
// and who signs the module's papers (P3Q-3). One key for the read and both writes, held at
// ORGANIZATION scope by its service: one policy serves the whole company.
const procurementPolicyPermissions = declarePermissions(
  'administration',
  'administrationProcurementPolicy',
  { en: 'Procurement policy', ar: 'سياسة المشتريات' },
  [],
  [
    {
      action: 'manage',
      name: {
        en: 'Manage the procurement policy and its value bands',
        ar: 'إدارة سياسة المشتريات وشرائح القيمة',
      },
    },
  ],
  'administration.procurement-policy',
);

export const administrationPermissions: PermissionDef[] = [
  ...warehousePermissions,
  ...itemPermissions,
  ...catalogPermissions,
  ...supplierPermissions,
  ...purchaseRequestPermissions,
  ...rfqPermissions,
  ...purchaseOrderPermissions,
  ...stockPermissions,
  ...goodsReceiptPermissions,
  ...supplierReturnPermissions,
  ...stockAdjustmentPermissions,
  ...materialRequestPermissions,
  ...stockIssuePermissions,
  ...stockReturnPermissions,
  ...procurementPolicyPermissions,
];

export const administrationPages: PageDef[] = [
  {
    id: 'administration.warehouses',
    moduleId: 'administration',
    name: { en: 'Warehouses', ar: 'المخازن' },
    route: '/administration/warehouses',
    sortOrder: 10,
  },
  {
    id: 'administration.items',
    moduleId: 'administration',
    name: { en: 'Items', ar: 'الأصناف' },
    route: '/administration/items',
    sortOrder: 20,
  },
  {
    id: 'administration.catalogs',
    moduleId: 'administration',
    name: { en: 'Units and categories', ar: 'وحدات القياس والتصنيفات' },
    route: '/administration/catalogs',
    sortOrder: 30,
  },
  {
    id: 'administration.suppliers',
    moduleId: 'administration',
    name: { en: 'Suppliers', ar: 'الموردون' },
    route: '/administration/suppliers',
    sortOrder: 40,
  },
  {
    id: 'administration.purchase-requests',
    moduleId: 'administration',
    name: { en: 'Purchase requests', ar: 'طلبات الشراء' },
    route: '/administration/purchase-requests',
    sortOrder: 50,
  },
  {
    id: 'administration.rfqs',
    moduleId: 'administration',
    name: { en: 'Requests for quotation', ar: 'طلبات عروض الأسعار' },
    route: '/administration/rfqs',
    sortOrder: 60,
  },
  {
    id: 'administration.purchase-orders',
    moduleId: 'administration',
    name: { en: 'Purchase orders', ar: 'أوامر الشراء' },
    route: '/administration/purchase-orders',
    sortOrder: 65,
  },
  {
    id: 'administration.stock',
    moduleId: 'administration',
    name: { en: 'Stock', ar: 'المخزون' },
    route: '/administration/stock',
    sortOrder: 66,
  },
  {
    id: 'administration.goods-receipts',
    moduleId: 'administration',
    name: { en: 'Goods receipts', ar: 'أذون الاستلام' },
    route: '/administration/goods-receipts',
    sortOrder: 67,
  },
  {
    id: 'administration.supplier-returns',
    moduleId: 'administration',
    name: { en: 'Supplier returns', ar: 'مرتجعات المشتريات' },
    route: '/administration/supplier-returns',
    sortOrder: 68,
  },
  {
    id: 'administration.stock-adjustments',
    moduleId: 'administration',
    name: { en: 'Stock adjustments', ar: 'التسويات المخزنية' },
    route: '/administration/stock-adjustments',
    sortOrder: 69,
  },
  {
    id: 'administration.material-requests',
    moduleId: 'administration',
    name: { en: 'Material requests', ar: 'طلبات الصرف' },
    route: '/administration/material-requests',
    sortOrder: 70,
  },
  {
    id: 'administration.stock-issues',
    moduleId: 'administration',
    name: { en: 'Stock issues', ar: 'أذون الصرف' },
    route: '/administration/stock-issues',
    sortOrder: 71,
  },
  {
    id: 'administration.stock-returns',
    moduleId: 'administration',
    name: { en: 'Stock returns', ar: 'مرتجعات الصرف' },
    route: '/administration/stock-returns',
    sortOrder: 72,
  },
  {
    id: 'administration.procurement-policy',
    moduleId: 'administration',
    name: { en: 'Procurement policy', ar: 'سياسة المشتريات' },
    route: '/administration/procurement-policy',
    sortOrder: 80,
  },
];

export const administrationModule: ModuleManifest = {
  id: 'administration',
  name: { en: 'Administrative Affairs', ar: 'الشئون الإدارية' },
  version: '0.1.0',
  requiresPlatform: '^2.2',
  permissions: administrationPermissions,
  pages: administrationPages,
  routes: [
    { prefix: '/administration/catalog-items', router: buildAdministrationCatalogItemsRouter() },
    {
      prefix: '/administration/item-categories',
      router: buildAdministrationItemCategoriesRouter(),
    },
    { prefix: '/administration/items', router: buildAdministrationItemsRouter() },
    { prefix: '/administration/warehouses', router: buildAdministrationWarehousesRouter() },
    // The box of a store's keeper, an issue's recipient and a return's returner (§7.8): read-only, over the
    // platform directory.
    { prefix: '/administration/people', router: buildAdministrationPeopleRouter() },
    { prefix: '/administration/suppliers', router: buildAdministrationSuppliersRouter() },
    {
      prefix: '/administration/purchase-requests',
      router: buildAdministrationPurchaseRequestsRouter(),
    },
    { prefix: '/administration/rfqs', router: buildAdministrationRfqsRouter() },
    {
      prefix: '/administration/purchase-orders',
      router: buildAdministrationPurchaseOrdersRouter(),
    },
    {
      prefix: '/administration/stock-balances',
      router: buildAdministrationStockBalancesRouter(),
    },
    {
      prefix: '/administration/stock-movements',
      router: buildAdministrationStockMovementsRouter(),
    },
    {
      prefix: '/administration/goods-receipts',
      router: buildAdministrationGoodsReceiptsRouter(),
    },
    {
      prefix: '/administration/supplier-returns',
      router: buildAdministrationSupplierReturnsRouter(),
    },
    {
      prefix: '/administration/opening-balances',
      router: buildAdministrationOpeningBalancesRouter(),
    },
    {
      prefix: '/administration/stock-adjustments',
      router: buildAdministrationStockAdjustmentsRouter(),
    },
    {
      prefix: '/administration/material-requests',
      router: buildAdministrationMaterialRequestsRouter(),
    },
    {
      prefix: '/administration/stock-issues',
      router: buildAdministrationStockIssuesRouter(),
    },
    {
      prefix: '/administration/stock-returns',
      router: buildAdministrationStockReturnsRouter(),
    },
    { prefix: '/administration/reports', router: buildAdministrationReportsRouter() },
    {
      prefix: '/administration/procurement-policy',
      router: buildAdministrationProcurementPolicyRouter(),
    },
  ],
  // Bookkeeping included (§3.3): the counter the item and supplier codes, and the documents' yearly
  // numbers, are taken from.
  collections: [
    'administration_catalog_items',
    'administration_item_categories',
    'administration_items',
    'administration_warehouses',
    'administration_suppliers',
    'administration_procurement_policies',
    'administration_purchase_requests',
    'administration_rfqs',
    'administration_quotations',
    'administration_purchase_orders',
    'administration_stock_movements',
    'administration_stock_balances',
    'administration_goods_receipts',
    'administration_supplier_returns',
    'administration_opening_balances',
    'administration_stock_adjustments',
    'administration_material_requests',
    'administration_stock_issues',
    'administration_stock_returns',
    'administration_counters',
  ],
  // The exit of an employee (P6 plan §7.9; P6.7): recorded in the history of each store they keep. HR sends it
  // on a tier that may lose it, so nothing depends on it, and their drafts are the daily task's below.
  eventSubscriptions: [
    {
      event: HrEmployeeEvents.EmployeeExited,
      handlerId: 'administration.recordKeeperExit',
      handler: recordKeeperExit,
    },
  ],
  // The module's first scheduled task (P2 plan §11.2; P2.7): each morning the approvers of a
  // request still waiting since an earlier Cairo day are reminded, and a request nobody can decide
  // is reported stuck. At leave's reminder hour, 06:00 UTC — 08:00 or 09:00 in Cairo, cron having
  // no time zone (RK-13) — so an approver's reminders arrive together. A failed run is retried:
  // the notices' idempotency keys skip what it already sent. The second (P3 plan §11; P3.8), at the
  // same hour: whoever issued an RFQ is reminded, once, when its response day is over and its
  // bidding still open. The third (P4 plan §11.2; P4.8): the orders' approvers, as the requests' are;
  // and the fourth (P5 plan §11.2; P5.11a), the stock adjustments'. The fifth (P5.12) tells of each order
  // whose delivery date has passed with something still to come, once: it was armed with the key that records
  // a receipt, for before it every order past its date would have been told of as late. The sixth (P6 plan
  // §11.2; P6.2): the material requests' approvers, as the purchase requests' are. The seventh (P6 plan §7.10;
  // P6.7) reminds nobody: it cancels the drafts, of either kind, of requesters HR has marked as having left,
  // and a run repeated finds them cancelled. Each a task of its own, so a failure in one holds back nothing of
  // another.
  scheduledTasks: [
    {
      key: 'administration.purchaseRequestApprovals',
      description:
        'Remind approvers of purchase requests awaiting a decision, and report the stuck ones',
      cron: '0 6 * * *',
      ownerService: 'administration',
      handler: async () => {
        await purchaseRequestSweeps.run();
      },
    },
    {
      key: 'administration.rfqBiddingDue',
      description:
        'Remind whoever issued a request for quotation, once, when its response day is over and bidding is still open',
      cron: '0 6 * * *',
      ownerService: 'administration',
      handler: async () => {
        await rfqSweeps.run();
      },
    },
    {
      key: 'administration.purchaseOrderApprovals',
      description:
        'Remind approvers of purchase orders awaiting a decision, and report the stuck ones',
      cron: '0 6 * * *',
      ownerService: 'administration',
      handler: async () => {
        await purchaseOrderSweeps.run();
      },
    },
    {
      key: 'administration.stockAdjustmentApprovals',
      description:
        'Remind approvers of stock adjustments awaiting a decision, and report the stuck ones',
      cron: '0 6 * * *',
      ownerService: 'administration',
      handler: async () => {
        await stockAdjustmentSweeps.run();
      },
    },
    {
      key: 'administration.lateDeliveries',
      description:
        'Tell the buyer and the keepers, once, of a purchase order whose delivery date has passed with something still to come',
      cron: '0 6 * * *',
      ownerService: 'administration',
      handler: async () => {
        await lateDeliverySweeps.run();
      },
    },
    {
      key: 'administration.materialRequestApprovals',
      description:
        'Remind approvers of material requests awaiting a decision, and report the stuck ones',
      cron: '0 6 * * *',
      ownerService: 'administration',
      handler: async () => {
        await materialRequestSweeps.run();
      },
    },
    {
      key: LEAVER_DRAFTS_TASK,
      description:
        'Cancel the draft purchase and material requests of requesters who have left the company',
      cron: '0 6 * * *',
      ownerService: 'administration',
      handler: async () => {
        await cancelLeaversDrafts(
          [purchaseRequestLeaverDrafts, materialRequestLeaverDrafts],
          (employeeIds) => administrationPeopleService.leaversAmong(employeeIds),
        );
      },
    },
  ],
  // A supplier's papers are filed under `administration/supplier` (§11.3), a purchase request's
  // files under `administration/purchaseRequest` (P2 plan §4.3, P2.6), a quotation's under its RFQ,
  // `administration/rfq` (P3 plan §4.3, P3.4), for the quotation itself names no entity of files, a
  // purchase order's signed copy under `administration/purchaseOrder` (P4 plan §4.3, P4.6), an
  // adjustment's evidence and its signed copy under `administration/stockAdjustment` (P5 plan §4.3,
  // P5.3a, P5.3b), an opening's evidence under `administration/openingBalance` (P5.4), what came with a
  // delivery and the receipt's signed copy under `administration/goodsReceipt` (P5.6, P5.9), a supplier
  // return's evidence and its signed copy under `administration/supplierReturn` (P5.7, P5.9), a material
  // request's files under `administration/materialRequest` (P6.1), a stock return's evidence and its signed
  // copy under `administration/stockReturn` (P6.4a, P6.6), and a stock issue's signed copy under
  // `administration/stockIssue` (P6.6).
  fileEntityAuthorizers: [
    supplierFileAuthorizer,
    purchaseRequestFileAuthorizer,
    rfqFileAuthorizer,
    purchaseOrderFileAuthorizer,
    stockAdjustmentFileAuthorizer,
    openingBalanceFileAuthorizer,
    goodsReceiptFileAuthorizer,
    supplierReturnFileAuthorizer,
    materialRequestFileAuthorizer,
    stockReturnFileAuthorizer,
    stockIssueFileAuthorizer,
  ],
  seed: seedAdministration,
};
