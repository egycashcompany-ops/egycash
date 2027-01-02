// The manifest guards (the atm.module.spec and operations.module.spec precedent): the module
// registers cleanly, and its surface is exactly what the shipped slices claim. The pin-the-numbers
// block moves with every slice of design §19.1 — P1a.1: one key, one page, two routes, two
// collections, the units and the item categories; P1a.2: the items' three keys and page, their
// route, their collection and the counter's, their topic and the five bundles their key opens;
// P1a.3: the warehouses' three keys and page, their route and the people's, their collection,
// their topic, and the warehouse keys in the six bundles §6.5 gives them; P1b.1: the suppliers'
// three keys and page, their route and collection, their topic, their papers' authorizer, and the
// supplier keys each bundle gains; P2.2: the purchase requests' four keys and page, their route and
// collection, their topic, the department requester's bundle and the request keys four others gain
// (P2 plan §9), and the item reads opened to the request's create key; P2.3: the submission's
// route, and the request type the manifest registers with the approval engine as it loads; P2.6:
// the requests' files — their authorizer and their three routes; P2.4: the decision, the return
// and the awaiting-decision list, three routes on the same router; P2.5: the cancel's key and its
// route, and the key in the procurement manager's bundle;
// P2.7: the module's first scheduled task, the purchase requests' daily sweep
// `administration.purchaseRequestApprovals`, and the register's summary route; P3.2: the RFQs' three
// keys and page, their router and collection, their topic, the keys four bundles gain (P3 plan §9),
// and what the RFQ registers with the items and the purchase requests as its index loads; P3.4: the
// quotations' collection and topic, their files' authorizer, and seven routes on the RFQs' router;
// P3.5: the procurement policy's key and page, its router and collection, its topic, and the key in
// the master-data administrator's bundle; P3.8: the second scheduled task, the RFQs' daily sweep
// `administration.rfqBiddingDue`; P4.2: the purchase orders' page and the key their chains name, in
// the Affairs manager's bundle, and the approval type of each value band; P4.4: the orders' four
// other keys, their router and collection, their topic, the keys four bundles gain (P4 plan §9), and
// what an order registers with the items, the warehouses, the purchase requests and the RFQs as its
// index loads; P4.8: the third scheduled task, the orders' daily sweep
// `administration.purchaseOrderApprovals`; P5.3a: the stock adjustments' page and two of their three
// keys, their router and collection, their topic, their evidence's authorizer, the keys three bundles
// gain (P5 plan §9.1), the item reads opened to the key that writes one, and the stores it may name;
// P5.3b: their third key, in the Affairs manager's bundle, their approval type, and seven more routes;
// P5.4: the opening balances' key, in two bundles since P5.12, their router and collection, their topic,
// their evidence's authorizer, and the item reads and the writable stores opened to that key;
// P5.6a: the goods receipts' page and their two keys, the one that writes in one
// bundle since P5.12, their router
// and collection, their topic, their files' authorizer, and what a receipt answers its store and its order.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ADMINISTRATION_POLICY_MAX_BANDS } from '@ecms/contracts';
import { describe, expect, it, vi } from 'vitest';
import { platformSatisfies, validateManifest } from '../../platform/kernel/module-registry';
import { REALTIME_TOPICS } from '../../platform/realtime';
import {
  lateDeliverySweeps,
  purchaseOrderFileAuthorizer,
  purchaseOrderSweeps,
} from './procurement/purchase-orders/index';
import {
  purchaseRequestFileAuthorizer,
  purchaseRequestLeaverDrafts,
  purchaseRequestSweeps,
} from './procurement/purchase-requests/index';
import { rfqFileAuthorizer, rfqSweeps } from './procurement/rfqs/index';
import { supplierFileAuthorizer } from './procurement/suppliers';
import { ADMINISTRATION_PEOPLE_GRANTS, administrationPeopleService } from './people/people.service';
import { goodsReceiptFileAuthorizer } from './warehouses/goods-receipts/index';
import {
  materialRequestFileAuthorizer,
  materialRequestLeaverDrafts,
} from './warehouses/material-requests/index';
import { openingBalanceFileAuthorizer } from './warehouses/opening-balances/index';
import { materialRequestSweeps } from './warehouses/material-requests/index';
import {
  stockAdjustmentFileAuthorizer,
  stockAdjustmentSweeps,
} from './warehouses/stock-adjustments/index';
import { stockIssueFileAuthorizer } from './warehouses/stock-issues/index';
import { stockReturnFileAuthorizer } from './warehouses/stock-returns/index';
import { supplierReturnFileAuthorizer } from './warehouses/supplier-returns/index';
import { recordKeeperExit } from './warehouses/warehouses/index';
import { ADMINISTRATION_ROLE_BUNDLES } from './administration-roles';
import {
  administrationModule,
  administrationPages,
  administrationPermissions,
} from './administration.module';
// After the manifest, which loads the adapter that registers the type (and the engine with it).
import { getApprovalRequestType, listApprovalRequestTypes } from '../../platform/approvals';
import { purchaseOrderApprovalType, purchaseOrderBandOf } from './shared/approvals';

const HERE = dirname(fileURLToPath(import.meta.url));
const read = (relative: string): string => readFileSync(join(HERE, relative), 'utf8');

/**
 * The keys of Phase 6 that no ready-made role holds yet (P6 plan §3): the roles take them together, once
 * every page they open exists (P6.8), for a role is re-written at each boot and would show a dead link.
 */
const WAITING_KEYS = [
  'administrationMaterialRequest.view',
  'administrationMaterialRequest.create',
  'administrationMaterialRequest.edit',
  'administrationMaterialRequest.approve',
  'administrationMaterialRequest.cancel',
  'administrationStockIssue.view',
  'administrationStockIssue.create',
  'administrationStockIssue.print',
  'administrationStockReturn.view',
  'administrationStockReturn.create',
];

describe('administration module manifest (Administrative Affairs)', () => {
  it('passes kernel manifest validation', () => {
    expect(() => {
      validateManifest(administrationModule);
    }).not.toThrow();
  });

  it('targets a platform version this kernel satisfies', () => {
    expect(platformSatisfies(administrationModule.requiresPlatform)).toBe(true);
  });

  it('pins the current surface', () => {
    expect(administrationModule.id).toBe('administration');
    expect(administrationModule.version).toBe('0.1.0');
    expect(administrationPermissions.map((p) => p.key).sort()).toEqual([
      'administrationCatalog.manage',
      'administrationGoodsReceipt.create',
      'administrationGoodsReceipt.export',
      'administrationGoodsReceipt.print',
      'administrationGoodsReceipt.view',
      'administrationItem.create',
      'administrationItem.edit',
      'administrationItem.view',
      'administrationMaterialRequest.approve',
      'administrationMaterialRequest.cancel',
      'administrationMaterialRequest.create',
      'administrationMaterialRequest.edit',
      'administrationMaterialRequest.view',
      'administrationProcurementPolicy.manage',
      'administrationPurchaseOrder.approve',
      'administrationPurchaseOrder.close',
      'administrationPurchaseOrder.create',
      'administrationPurchaseOrder.edit',
      'administrationPurchaseOrder.export',
      'administrationPurchaseOrder.issue',
      'administrationPurchaseOrder.print',
      'administrationPurchaseOrder.view',
      'administrationPurchaseRequest.approve',
      'administrationPurchaseRequest.cancel',
      'administrationPurchaseRequest.create',
      'administrationPurchaseRequest.edit',
      'administrationPurchaseRequest.view',
      'administrationRfq.award',
      'administrationRfq.create',
      'administrationRfq.edit',
      'administrationRfq.export',
      'administrationRfq.view',
      'administrationStock.export',
      'administrationStock.openBalance',
      'administrationStock.view',
      'administrationStockAdjustment.approve',
      'administrationStockAdjustment.create',
      'administrationStockAdjustment.view',
      'administrationStockIssue.create',
      'administrationStockIssue.print',
      'administrationStockIssue.view',
      'administrationStockReturn.create',
      'administrationStockReturn.view',
      'administrationSupplier.create',
      'administrationSupplier.edit',
      'administrationSupplier.view',
      'administrationSupplierReturn.create',
      'administrationSupplierReturn.view',
      'administrationWarehouse.create',
      'administrationWarehouse.edit',
      'administrationWarehouse.view',
    ]);
    // §6.3's order: the warehouses first (10), then the items (20), the catalogs (30), the
    // suppliers (40), the purchase requests (50), the RFQs (60, P3.2), the purchase orders (65,
    // P4.2), the stock (66, P5.2), the goods receipts (67, P5.6), the supplier returns (68, P5.7), the
    // stock adjustments (69, P5.3a), the material requests (70, P6.1), the stock issues (71, P6.3), the
    // stock returns (72, P6.4a) and, last, the procurement policy (80; 70 until P6.1).
    expect(administrationPages.map((p) => p.id)).toEqual([
      'administration.warehouses',
      'administration.items',
      'administration.catalogs',
      'administration.suppliers',
      'administration.purchase-requests',
      'administration.rfqs',
      'administration.purchase-orders',
      'administration.stock',
      'administration.goods-receipts',
      'administration.supplier-returns',
      'administration.stock-adjustments',
      'administration.material-requests',
      'administration.stock-issues',
      'administration.stock-returns',
      'administration.procurement-policy',
    ]);
    expect(administrationPages.map((p) => p.sortOrder)).toEqual([
      10, 20, 30, 40, 50, 60, 65, 66, 67, 68, 69, 70, 71, 72, 80,
    ]);
    expect(administrationModule.routes.map((r) => r.prefix).sort()).toEqual([
      '/administration/catalog-items',
      '/administration/goods-receipts',
      '/administration/item-categories',
      '/administration/items',
      '/administration/material-requests',
      '/administration/opening-balances',
      '/administration/people',
      '/administration/procurement-policy',
      '/administration/purchase-orders',
      '/administration/purchase-requests',
      '/administration/reports',
      '/administration/rfqs',
      '/administration/stock-adjustments',
      '/administration/stock-balances',
      '/administration/stock-issues',
      '/administration/stock-movements',
      '/administration/stock-returns',
      '/administration/supplier-returns',
      '/administration/suppliers',
      '/administration/warehouses',
    ]);
    expect([...administrationModule.collections].sort()).toEqual([
      'administration_catalog_items',
      'administration_counters',
      'administration_goods_receipts',
      'administration_item_categories',
      'administration_items',
      'administration_material_requests',
      'administration_opening_balances',
      'administration_procurement_policies',
      'administration_purchase_orders',
      'administration_purchase_requests',
      'administration_quotations',
      'administration_rfqs',
      'administration_stock_adjustments',
      'administration_stock_balances',
      'administration_stock_issues',
      'administration_stock_movements',
      'administration_stock_returns',
      'administration_supplier_returns',
      'administration_suppliers',
      'administration_warehouses',
    ]);
    // P6.7: the module's first, for the stores' keepers (P6 plan §7.9).
    expect(administrationModule.eventSubscriptions).toEqual([
      {
        event: 'hr.employee.exited',
        handlerId: 'administration.recordKeeperExit',
        handler: recordKeeperExit,
      },
    ]);
    // P2.7: the purchase requests' daily sweep (P2 plan §11.2); P3.8: the RFQs' (P3 plan §11); P4.8:
    // the purchase orders' (P4 plan §11.2); P5.11a: the stock adjustments' (P5 plan §11.2); P5.12: the
    // late deliveries'; P6.2: the material requests' (P6 plan §11.2); P6.7: the drafts of leavers (§7.10).
    expect((administrationModule.scheduledTasks ?? []).map((task) => task.key)).toEqual([
      'administration.purchaseRequestApprovals',
      'administration.rfqBiddingDue',
      'administration.purchaseOrderApprovals',
      'administration.stockAdjustmentApprovals',
      'administration.lateDeliveries',
      'administration.materialRequestApprovals',
      'administration.leaverDrafts',
    ]);
    expect(administrationModule.jobHandlers ?? []).toEqual([]);
  });

  it('claims eleven file entities: the supplier for its papers, the purchase request for its files, the RFQ for its quotations’, the order for its signed copy, the stock adjustment for its evidence and its signed copy, the opening balance for its evidence, the goods receipt for what came with the goods and its signed copy, the supplier return for its evidence and its signed copy, the material request for its files, the stock return for its evidence and its signed copy, the stock issue for its signed copy (§11.3; P3.4, P4.6, P5.3a, P5.3b, P5.4, P5.6, P5.7, P5.9, P6.1, P6.4a, P6.6)', () => {
    expect(administrationModule.fileEntityAuthorizers).toEqual([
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
    ]);
    expect(supplierFileAuthorizer.entityType).toBe('supplier');
    // The request's audited entity type, so the files' own pair is one the registry classifies.
    expect(purchaseRequestFileAuthorizer.entityType).toBe('purchaseRequest');
    // A quotation's file is filed under its RFQ; `quotation` registers none of its own (P3 plan §4.3).
    expect(rfqFileAuthorizer.entityType).toBe('rfq');
    expect(purchaseOrderFileAuthorizer.entityType).toBe('purchaseOrder');
    expect(stockAdjustmentFileAuthorizer.entityType).toBe('stockAdjustment');
    expect(openingBalanceFileAuthorizer.entityType).toBe('openingBalance');
    expect(goodsReceiptFileAuthorizer.entityType).toBe('goodsReceipt');
    expect(supplierReturnFileAuthorizer.entityType).toBe('supplierReturn');
    expect(materialRequestFileAuthorizer.entityType).toBe('materialRequest');
    expect(stockReturnFileAuthorizer.entityType).toBe('stockReturn');
    expect(stockIssueFileAuthorizer.entityType).toBe('stockIssue');
    // These seven opt into the separate delete intent: the order for a copy it keeps once it closes
    // (OD-59 (iii)), the adjustment for a file its decision rests on, the opening for the sheet its
    // figures do, the receipt for the paper its goods came with, the two returns for what shows why the
    // goods went back or came back, and the issue for the paper that its recipient signed (P5 plan §4.3;
    // P6 plan §4.3). Of the others a removal is asked as a write (§11.3).
    expect(purchaseOrderFileAuthorizer.understandsDelete).toBe(true);
    expect(stockAdjustmentFileAuthorizer.understandsDelete).toBe(true);
    expect(openingBalanceFileAuthorizer.understandsDelete).toBe(true);
    expect(goodsReceiptFileAuthorizer.understandsDelete).toBe(true);
    expect(supplierReturnFileAuthorizer.understandsDelete).toBe(true);
    expect(stockReturnFileAuthorizer.understandsDelete).toBe(true);
    expect(stockIssueFileAuthorizer.understandsDelete).toBe(true);
    expect(supplierFileAuthorizer.understandsDelete).toBeUndefined();
    expect(purchaseRequestFileAuthorizer.understandsDelete).toBeUndefined();
    expect(materialRequestFileAuthorizer.understandsDelete).toBeUndefined();
    expect(rfqFileAuthorizer.understandsDelete).toBeUndefined();
  });

  it('schedules the purchase requests’ daily sweep: its key, owner and hour, retried by default, run by the sweep (P2.7; P2 plan §11.2)', async () => {
    const [task] = administrationModule.scheduledTasks ?? [];
    expect(task).toMatchObject({
      key: 'administration.purchaseRequestApprovals',
      description:
        'Remind approvers of purchase requests awaiting a decision, and report the stuck ones',
      // Leave's reminder hour, 06:00 UTC, so an approver's reminders arrive together.
      cron: '0 6 * * *',
      ownerService: 'administration',
    });
    expect(task?.retry).toBeUndefined();
    const run = vi.spyOn(purchaseRequestSweeps, 'run').mockResolvedValue();
    await task?.handler();
    expect(run).toHaveBeenCalledOnce();
    run.mockRestore();
  });

  it('schedules the RFQs’ daily sweep beside it: its key, owner and hour, retried by default, run by the sweep (P3.8; P3 plan §11)', async () => {
    const [, task] = administrationModule.scheduledTasks ?? [];
    expect(task).toMatchObject({
      key: 'administration.rfqBiddingDue',
      description:
        'Remind whoever issued a request for quotation, once, when its response day is over and bidding is still open',
      cron: '0 6 * * *',
      ownerService: 'administration',
    });
    expect(task?.retry).toBeUndefined();
    const run = vi.spyOn(rfqSweeps, 'run').mockResolvedValue();
    await task?.handler();
    expect(run).toHaveBeenCalledOnce();
    run.mockRestore();
  });

  it('schedules the purchase orders’ daily sweep after them: its key, owner and hour, retried by default, run by the sweep (P4.8; P4 plan §11.2)', async () => {
    const [, , task] = administrationModule.scheduledTasks ?? [];
    expect(task).toMatchObject({
      key: 'administration.purchaseOrderApprovals',
      description:
        'Remind approvers of purchase orders awaiting a decision, and report the stuck ones',
      cron: '0 6 * * *',
      ownerService: 'administration',
    });
    expect(task?.retry).toBeUndefined();
    const run = vi.spyOn(purchaseOrderSweeps, 'run').mockResolvedValue();
    await task?.handler();
    expect(run).toHaveBeenCalledOnce();
    run.mockRestore();
  });

  it('schedules the stock adjustments’ daily sweep after them: its key, owner and hour, retried by default, run by the sweep (P5.11a; P5 plan §11.2)', async () => {
    const [, , , task] = administrationModule.scheduledTasks ?? [];
    expect(task).toMatchObject({
      key: 'administration.stockAdjustmentApprovals',
      description:
        'Remind approvers of stock adjustments awaiting a decision, and report the stuck ones',
      cron: '0 6 * * *',
      ownerService: 'administration',
    });
    expect(task?.retry).toBeUndefined();
    const run = vi.spyOn(stockAdjustmentSweeps, 'run').mockResolvedValue();
    await task?.handler();
    expect(run).toHaveBeenCalledOnce();
    run.mockRestore();
  });

  it('schedules the late deliveries’ daily sweep after them, with the key that records a receipt: its key, owner and hour, retried by default, run by the sweep (P5.12; P5 plan §11.2)', async () => {
    const [, , , , task] = administrationModule.scheduledTasks ?? [];
    expect(task).toMatchObject({
      key: 'administration.lateDeliveries',
      description:
        'Tell the buyer and the keepers, once, of a purchase order whose delivery date has passed with something still to come',
      cron: '0 6 * * *',
      ownerService: 'administration',
    });
    expect(task?.retry).toBeUndefined();
    const run = vi.spyOn(lateDeliverySweeps, 'run').mockResolvedValue();
    const approvals = vi.spyOn(purchaseOrderSweeps, 'run').mockResolvedValue();
    await task?.handler();
    expect(run).toHaveBeenCalledOnce();
    expect(approvals, 'the orders’ other sweep is another task').not.toHaveBeenCalled();
    run.mockRestore();
    approvals.mockRestore();
  });

  it('schedules the material requests’ daily sweep: its key, owner and hour, retried by default, run by the sweep (P6.2; P6 plan §11.2)', async () => {
    const [, , , , , task] = administrationModule.scheduledTasks ?? [];
    expect(task).toMatchObject({
      key: 'administration.materialRequestApprovals',
      description:
        'Remind approvers of material requests awaiting a decision, and report the stuck ones',
      cron: '0 6 * * *',
      ownerService: 'administration',
    });
    expect(task?.retry).toBeUndefined();
    const run = vi.spyOn(materialRequestSweeps, 'run').mockResolvedValue();
    await task?.handler();
    expect(run).toHaveBeenCalledOnce();
    run.mockRestore();
  });

  it('schedules last the end of the drafts of leavers: its key, owner and hour, over the requests of both kinds, whose requesters the people feature is asked about (P6.7; P6 plan §7.10, §11.2)', async () => {
    const task = administrationModule.scheduledTasks?.at(-1);
    expect(administrationModule.scheduledTasks).toHaveLength(7);
    expect(task).toMatchObject({
      key: 'administration.leaverDrafts',
      description:
        'Cancel the draft purchase and material requests of requesters who have left the company',
      cron: '0 6 * * *',
      ownerService: 'administration',
    });
    expect(task?.retry).toBeUndefined();
    const kinds = [purchaseRequestLeaverDrafts, materialRequestLeaverDrafts];
    const read = kinds.map((kind) => vi.spyOn(kind, 'pageAfter').mockResolvedValue([]));
    const asked = vi
      .spyOn(administrationPeopleService, 'leaversAmong')
      .mockResolvedValue(new Set());
    await task?.handler();
    for (const page of read) expect(page.mock.calls).toEqual([[null]]);
    expect(asked).toHaveBeenCalledTimes(2);
    for (const spy of [...read, asked]) spy.mockRestore();
  });

  it('labels the supplier keys in formal Arabic, the resource genitive after its verbal noun', () => {
    const names = Object.fromEntries(
      administrationPermissions
        .filter((p) => p.resource === 'administrationSupplier')
        .map((p) => [p.key, p.name]),
    );
    expect(names).toEqual({
      'administrationSupplier.view': { en: 'View Suppliers', ar: 'عرض الموردين' },
      'administrationSupplier.create': { en: 'Create Suppliers', ar: 'إنشاء الموردين' },
      'administrationSupplier.edit': { en: 'Edit Suppliers', ar: 'تعديل الموردين' },
    });
  });

  it('names the supplier page as §6.3 does, after the catalogs', () => {
    expect(administrationPages.find((p) => p.id === 'administration.suppliers')).toEqual({
      id: 'administration.suppliers',
      moduleId: 'administration',
      name: { en: 'Suppliers', ar: 'الموردون' },
      route: '/administration/suppliers',
      sortOrder: 40,
    });
  });

  it('names the purchase-request keys and page as P2 plan §9.1 does, after the suppliers', () => {
    expect(administrationPages.find((p) => p.id === 'administration.purchase-requests')).toEqual({
      id: 'administration.purchase-requests',
      moduleId: 'administration',
      name: { en: 'Purchase requests', ar: 'طلبات الشراء' },
      route: '/administration/purchase-requests',
      sortOrder: 50,
    });
    const names = Object.fromEntries(
      administrationPermissions
        .filter((p) => p.resource === 'administrationPurchaseRequest')
        .map((p) => [p.key, p.name]),
    );
    expect(names).toEqual({
      'administrationPurchaseRequest.view': {
        en: 'View Purchase requests',
        ar: 'عرض طلبات الشراء',
      },
      'administrationPurchaseRequest.create': {
        en: 'Create Purchase requests',
        ar: 'إنشاء طلبات الشراء',
      },
      'administrationPurchaseRequest.edit': {
        en: 'Edit Purchase requests',
        ar: 'تعديل طلبات الشراء',
      },
      'administrationPurchaseRequest.approve': {
        en: 'Approve Purchase requests',
        ar: 'اعتماد طلبات الشراء',
      },
      // P2.5: a special key, and P4 plan §9.1's words for it once it also cancels what is left.
      'administrationPurchaseRequest.cancel': {
        en: 'Cancel purchase requests, or what is left of them',
        ar: 'إلغاء طلبات الشراء أو المتبقي منها',
      },
    });
  });

  it('names the RFQ keys and page as P3 plan §9.1 does, after the purchase requests', () => {
    expect(administrationPages.find((p) => p.id === 'administration.rfqs')).toEqual({
      id: 'administration.rfqs',
      moduleId: 'administration',
      name: { en: 'Requests for quotation', ar: 'طلبات عروض الأسعار' },
      route: '/administration/rfqs',
      sortOrder: 60,
    });
    expect(
      Object.fromEntries(
        administrationPermissions
          .filter((p) => p.resource === 'administrationRfq')
          .map((p) => [p.key, p.name]),
      ),
    ).toEqual({
      'administrationRfq.view': {
        en: 'View Requests for quotation',
        ar: 'عرض طلبات عروض الأسعار',
      },
      'administrationRfq.create': {
        en: 'Create Requests for quotation',
        ar: 'إنشاء طلبات عروض الأسعار',
      },
      'administrationRfq.edit': {
        en: 'Edit Requests for quotation',
        ar: 'تعديل طلبات عروض الأسعار',
      },
      'administrationRfq.award': {
        en: 'Award requests for quotation',
        ar: 'ترسية طلبات عروض الأسعار',
      },
      'administrationRfq.export': {
        en: 'Export Requests for quotation',
        ar: 'تصدير طلبات عروض الأسعار',
      },
    });
  });

  it('names the purchase order’s keys and page as P4 plan §9.1 does, between the RFQs and the policy', () => {
    expect(administrationPages.find((p) => p.id === 'administration.purchase-orders')).toEqual({
      id: 'administration.purchase-orders',
      moduleId: 'administration',
      name: { en: 'Purchase orders', ar: 'أوامر الشراء' },
      route: '/administration/purchase-orders',
      sortOrder: 65,
    });
    const keys = administrationPermissions.filter(
      (p) => p.resource === 'administrationPurchaseOrder',
    );
    expect(Object.fromEntries(keys.map((p) => [p.key, p.name]))).toEqual({
      'administrationPurchaseOrder.view': { en: 'View purchase orders', ar: 'عرض أوامر الشراء' },
      'administrationPurchaseOrder.create': {
        en: 'Create and submit purchase orders',
        ar: 'إنشاء أوامر الشراء وتقديمها',
      },
      'administrationPurchaseOrder.edit': {
        en: 'Edit draft purchase orders',
        ar: 'تعديل مسودات أوامر الشراء',
      },
      'administrationPurchaseOrder.approve': {
        en: 'Approve purchase orders',
        ar: 'اعتماد أوامر الشراء',
      },
      'administrationPurchaseOrder.print': {
        en: 'Print purchase orders',
        ar: 'طباعة أوامر الشراء',
      },
      'administrationPurchaseOrder.issue': {
        en: 'Issue purchase orders to suppliers',
        ar: 'إصدار أوامر الشراء للموردين',
      },
      'administrationPurchaseOrder.close': {
        en: 'Close, short-close and cancel purchase orders',
        ar: 'إغلاق أوامر الشراء كليًا أو جزئيًا وإلغاؤها',
      },
      'administrationPurchaseOrder.export': {
        en: 'Export purchase orders',
        ar: 'تصدير أوامر الشراء',
      },
    });
  });

  it('names the stock’s keys and page as P5 plan §9.1 does, after the orders', () => {
    expect(administrationPages.find((p) => p.id === 'administration.stock')).toEqual({
      id: 'administration.stock',
      moduleId: 'administration',
      name: { en: 'Stock', ar: 'المخزون' },
      route: '/administration/stock',
      sortOrder: 66,
    });
    const keys = administrationPermissions.filter((p) => p.resource === 'administrationStock');
    expect(Object.fromEntries(keys.map((p) => [p.key, p.name]))).toEqual({
      'administrationStock.view': {
        en: 'View stock balances and movements',
        ar: 'عرض أرصدة المخزون وحركته',
      },
      'administrationStock.openBalance': {
        en: 'Record and post opening balances',
        ar: 'تسجيل الأرصدة الافتتاحية وترحيلها',
      },
      'administrationStock.export': {
        en: 'Export stock balances, movements and cards',
        ar: 'تصدير أرصدة المخزون وحركته وكروته',
      },
    });
  });

  it('names the goods receipt’s keys and page as P5 plan §9.1 does, after the stock, its posting among them from the start', () => {
    expect(administrationPages.find((p) => p.id === 'administration.goods-receipts')).toEqual({
      id: 'administration.goods-receipts',
      moduleId: 'administration',
      name: { en: 'Goods receipts', ar: 'أذون الاستلام' },
      route: '/administration/goods-receipts',
      sortOrder: 67,
    });
    const keys = administrationPermissions.filter(
      (p) => p.resource === 'administrationGoodsReceipt',
    );
    expect(Object.fromEntries(keys.map((p) => [p.key, p.name]))).toEqual({
      'administrationGoodsReceipt.view': {
        en: 'View goods receipts',
        ar: 'عرض أذون الاستلام',
      },
      'administrationGoodsReceipt.create': {
        en: 'Record and post goods receipts',
        ar: 'تسجيل أذون الاستلام وترحيلها',
      },
      'administrationGoodsReceipt.export': {
        en: 'Export goods receipts',
        ar: 'تصدير أذون الاستلام',
      },
      'administrationGoodsReceipt.print': {
        en: 'Print goods receipts',
        ar: 'طباعة أذون الاستلام',
      },
    });
  });

  it('names the supplier return’s keys and page as P5 plan §9.1 does, after the receipts, its posting among them from the start', () => {
    expect(administrationPages.find((p) => p.id === 'administration.supplier-returns')).toEqual({
      id: 'administration.supplier-returns',
      moduleId: 'administration',
      name: { en: 'Supplier returns', ar: 'مرتجعات المشتريات' },
      route: '/administration/supplier-returns',
      sortOrder: 68,
    });
    const keys = administrationPermissions.filter(
      (p) => p.resource === 'administrationSupplierReturn',
    );
    expect(Object.fromEntries(keys.map((p) => [p.key, p.name]))).toEqual({
      'administrationSupplierReturn.view': {
        en: 'View supplier returns',
        ar: 'عرض مرتجعات المشتريات',
      },
      'administrationSupplierReturn.create': {
        en: 'Record and post supplier returns',
        ar: 'تسجيل مرتجعات المشتريات وترحيلها',
      },
    });
  });

  it('names the stock adjustment’s keys and page as P5 plan §9.1 does, after the returns', () => {
    expect(administrationPages.find((p) => p.id === 'administration.stock-adjustments')).toEqual({
      id: 'administration.stock-adjustments',
      moduleId: 'administration',
      name: { en: 'Stock adjustments', ar: 'التسويات المخزنية' },
      route: '/administration/stock-adjustments',
      sortOrder: 69,
    });
    const keys = administrationPermissions.filter(
      (p) => p.resource === 'administrationStockAdjustment',
    );
    expect(Object.fromEntries(keys.map((p) => [p.key, p.name]))).toEqual({
      'administrationStockAdjustment.view': {
        en: 'View stock adjustments',
        ar: 'عرض التسويات المخزنية',
      },
      'administrationStockAdjustment.create': {
        en: 'Create, submit and cancel stock adjustments',
        ar: 'إنشاء التسويات المخزنية وتقديمها وإلغاؤها',
      },
      'administrationStockAdjustment.approve': {
        en: 'Approve stock adjustments',
        ar: 'اعتماد التسويات المخزنية',
      },
    });
  });

  it('names the material request’s keys and page as P6 plan §9.1 does, after the adjustments', () => {
    expect(administrationPages.find((p) => p.id === 'administration.material-requests')).toEqual({
      id: 'administration.material-requests',
      moduleId: 'administration',
      name: { en: 'Material requests', ar: 'طلبات الصرف' },
      route: '/administration/material-requests',
      sortOrder: 70,
    });
    const keys = administrationPermissions.filter(
      (p) => p.resource === 'administrationMaterialRequest',
    );
    expect(Object.fromEntries(keys.map((p) => [p.key, p.name]))).toEqual({
      'administrationMaterialRequest.view': { en: 'View material requests', ar: 'عرض طلبات الصرف' },
      'administrationMaterialRequest.create': {
        en: 'Create and submit material requests',
        ar: 'إنشاء طلبات الصرف وتقديمها',
      },
      'administrationMaterialRequest.edit': {
        en: 'Edit draft material requests',
        ar: 'تعديل مسودات طلبات الصرف',
      },
      'administrationMaterialRequest.approve': {
        en: 'Approve material requests',
        ar: 'اعتماد طلبات الصرف',
      },
      'administrationMaterialRequest.cancel': {
        en: 'Cancel material requests and what is left of them',
        ar: 'إلغاء طلبات الصرف والمتبقي منها',
      },
    });
  });

  it('names the stock issue’s keys and page as P6 plan §9.1 does, after the requests', () => {
    expect(administrationPages.find((p) => p.id === 'administration.stock-issues')).toEqual({
      id: 'administration.stock-issues',
      moduleId: 'administration',
      name: { en: 'Stock issues', ar: 'أذون الصرف' },
      route: '/administration/stock-issues',
      sortOrder: 71,
    });
    const keys = administrationPermissions.filter((p) => p.resource === 'administrationStockIssue');
    expect(Object.fromEntries(keys.map((p) => [p.key, p.name]))).toEqual({
      'administrationStockIssue.view': { en: 'View stock issues', ar: 'عرض أذون الصرف' },
      // What it opens comes in two slices: the draft (P6.3), and its posting (P6.5a).
      'administrationStockIssue.create': {
        en: 'Record and post stock issues',
        ar: 'تسجيل أذون الصرف وترحيلها',
      },
      'administrationStockIssue.print': { en: 'Print stock issues', ar: 'طباعة أذون الصرف' },
    });
  });

  it('names the stock return’s keys and page as P6 plan §9.1 does, after the issues', () => {
    expect(administrationPages.find((p) => p.id === 'administration.stock-returns')).toEqual({
      id: 'administration.stock-returns',
      moduleId: 'administration',
      name: { en: 'Stock returns', ar: 'مرتجعات الصرف' },
      route: '/administration/stock-returns',
      sortOrder: 72,
    });
    const keys = administrationPermissions.filter(
      (p) => p.resource === 'administrationStockReturn',
    );
    expect(Object.fromEntries(keys.map((p) => [p.key, p.name]))).toEqual({
      'administrationStockReturn.view': { en: 'View stock returns', ar: 'عرض مرتجعات الصرف' },
      // What it opens comes in two slices: the draft, and its posting (P6.4b).
      'administrationStockReturn.create': {
        en: 'Record and post stock returns',
        ar: 'تسجيل مرتجعات الصرف وترحيلها',
      },
    });
  });

  it('names the procurement policy’s key and page as P3 plan §9.1 does, last', () => {
    expect(administrationPages.find((p) => p.id === 'administration.procurement-policy')).toEqual({
      id: 'administration.procurement-policy',
      moduleId: 'administration',
      name: { en: 'Procurement policy', ar: 'سياسة المشتريات' },
      route: '/administration/procurement-policy',
      sortOrder: 80,
    });
    const keys = administrationPermissions.filter(
      (p) => p.resource === 'administrationProcurementPolicy',
    );
    expect(Object.fromEntries(keys.map((p) => [p.key, p.name]))).toEqual({
      'administrationProcurementPolicy.manage': {
        en: 'Manage the procurement policy and its value bands',
        ar: 'إدارة سياسة المشتريات وشرائح القيمة',
      },
    });
  });

  it('is named as the owner names the department (OD-62 A) — never plain “Administration”', () => {
    // The navigation seed finds a category by its English name, and «إدارة النظام» already owns
    // "Administration" (design §19.5).
    expect(administrationModule.name).toEqual({
      en: 'Administrative Affairs',
      ar: 'الشئون الإدارية',
    });
  });

  it('puts every key on a page of its own module, and every page has a key', () => {
    const pages = new Set(administrationPages.map((page) => page.id));
    for (const permission of administrationPermissions) {
      expect(permission.moduleId, permission.key).toBe('administration');
      expect(pages.has(permission.pageId ?? ''), permission.key).toBe(true);
    }
    const used = new Set(administrationPermissions.map((p) => p.pageId));
    for (const page of administrationPages) expect(used.has(page.id), page.id).toBe(true);
  });

  it('names no permission with a parenthesis — the CI page-registry parser counts them', () => {
    for (const permission of administrationPermissions) {
      expect(`${permission.name.en}${permission.name.ar}`).not.toMatch(/[()]/);
    }
  });

  it('is registered with every other module, behind no environment gate (D-19)', () => {
    // Read as source: importing the registry would pull every other module into this one's specs.
    const index = read('../index.ts');
    expect(index).toContain(
      "import { administrationModule } from './administration/administration.module';",
    );
    expect(index).toMatch(/\n {2}administrationModule,\n/);
    expect(index).not.toMatch(/\?\s*\[administrationModule\]/);
  });
});

describe('the ready-made roles (OD-78 A, D-20)', () => {
  const declared = new Set(administrationPermissions.map((p) => p.key));
  const bundle = (key: string) => ADMINISTRATION_ROLE_BUNDLES.find((b) => b.key === key);
  const viewKeys = administrationPermissions
    .filter((p) => p.key.endsWith('.view'))
    .map((p) => p.key);

  it('seeds every bundle that holds a key so far, in §6.5’s order, and nothing empty', () => {
    expect(ADMINISTRATION_ROLE_BUNDLES.map((b) => b.key)).toEqual([
      'administration-storekeeper',
      'administration-department-requester',
      'administration-procurement-officer',
      'administration-procurement-manager',
      'administration-affairs-manager',
      'administration-master-data',
      'administration-auditor',
    ]);
    for (const b of ADMINISTRATION_ROLE_BUNDLES) {
      expect(b.permissionKeys.length, b.key).toBeGreaterThan(0);
      for (const key of b.permissionKeys) expect(declared.has(key), key).toBe(true);
      expect(new Set(b.permissionKeys).size, `${b.key} names a key once`).toBe(
        b.permissionKeys.length,
      );
    }
  });

  it('gives each bundle §6.5’s P1a and P1b keys, as far as they have shipped', () => {
    expect(bundle('administration-storekeeper')?.permissionKeys).toEqual([
      'administrationWarehouse.view',
      'administrationItem.view',
      'administrationSupplier.view',
      'administrationStock.view',
      'administrationGoodsReceipt.view',
      'administrationGoodsReceipt.create',
      'administrationGoodsReceipt.print',
      'administrationSupplierReturn.view',
      'administrationSupplierReturn.create',
      'administrationStockAdjustment.view',
      'administrationStockAdjustment.create',
    ]);
    // OD-04 A keeps the supplier writes central: the officer reads the register, never writes it.
    expect(bundle('administration-procurement-officer')?.permissionKeys).toEqual([
      'administrationItem.view',
      'administrationWarehouse.view',
      'administrationSupplier.view',
      'administrationPurchaseRequest.view',
      'administrationRfq.view',
      'administrationRfq.create',
      'administrationRfq.edit',
      'administrationPurchaseOrder.view',
      'administrationPurchaseOrder.create',
      'administrationPurchaseOrder.edit',
      'administrationPurchaseOrder.print',
      'administrationPurchaseOrder.issue',
      'administrationGoodsReceipt.view',
    ]);
    expect(bundle('administration-master-data')?.permissionKeys).toEqual([
      'administrationWarehouse.view',
      'administrationWarehouse.create',
      'administrationWarehouse.edit',
      'administrationItem.view',
      'administrationItem.create',
      'administrationItem.edit',
      'administrationCatalog.manage',
      'administrationSupplier.view',
      'administrationSupplier.create',
      'administrationSupplier.edit',
      'administrationProcurementPolicy.manage',
      'administrationStock.view',
      'administrationStock.openBalance',
    ]);
  });

  it('reads the stock in four bundles, and gives none that keeps it the key that shows a price (P5 plan §9.1, §9.3)', () => {
    const holders = ADMINISTRATION_ROLE_BUNDLES.filter((b) =>
      b.permissionKeys.includes('administrationStock.view'),
    );
    expect(holders.map((b) => b.key)).toEqual([
      'administration-storekeeper',
      'administration-affairs-manager',
      'administration-master-data',
      'administration-auditor',
    ]);
    // A movement says what it cost to whoever sees the whole company's orders, and to nobody else.
    const orders = bundle('administration-storekeeper')?.permissionKeys.filter((key) =>
      key.startsWith('administrationPurchaseOrder.'),
    );
    expect(orders).toEqual([]);
  });

  it('writes a stock adjustment in the storekeeper’s bundle alone, approves one in the Affairs manager’s alone, and reads one in the auditor’s too (P5 plan §9.1)', () => {
    const holders = (key: string): string[] =>
      ADMINISTRATION_ROLE_BUNDLES.filter((b) => b.permissionKeys.includes(key)).map((b) => b.key);
    expect(holders('administrationStockAdjustment.create')).toEqual(['administration-storekeeper']);
    // Whoever counts a store does not decide what its figures become (P5.3b).
    expect(holders('administrationStockAdjustment.approve')).toEqual([
      'administration-affairs-manager',
    ]);
    expect(holders('administrationStockAdjustment.view')).toEqual([
      'administration-storekeeper',
      'administration-affairs-manager',
      'administration-auditor',
    ]);
  });

  it('reads a goods receipt in the store’s bundle, the buyers’ two, the Affairs manager’s and the auditor’s, and prints one in the store’s alone (P5 plan §9.1)', () => {
    const holders = (key: string): string[] =>
      ADMINISTRATION_ROLE_BUNDLES.filter((b) => b.permissionKeys.includes(key)).map((b) => b.key);
    // Whoever bought follows what arrived, and does not read what the stores hold.
    expect(holders('administrationGoodsReceipt.view')).toEqual([
      'administration-storekeeper',
      'administration-procurement-officer',
      'administration-procurement-manager',
      'administration-affairs-manager',
      'administration-auditor',
    ]);
    // Whoever signs for the goods prints their paper, each print counted (P5.9).
    expect(holders('administrationGoodsReceipt.print')).toEqual(['administration-storekeeper']);
  });

  it('writes a supplier return in the storekeeper’s bundle alone, and reads one in the Affairs manager’s and the auditor’s too (P5 plan §9.1)', () => {
    const holders = (key: string): string[] =>
      ADMINISTRATION_ROLE_BUNDLES.filter((b) => b.permissionKeys.includes(key)).map((b) => b.key);
    expect(holders('administrationSupplierReturn.create')).toEqual(['administration-storekeeper']);
    expect(holders('administrationSupplierReturn.view')).toEqual([
      'administration-storekeeper',
      'administration-affairs-manager',
      'administration-auditor',
    ]);
  });

  it('starts a store by two bundles that open it and one that receives, and each stands with what it needs to (P5 plan §9.1; P5.12; P5Q-8)', () => {
    const holders = (key: string): string[] =>
      ADMINISTRATION_ROLE_BUNDLES.filter((b) => b.permissionKeys.includes(key)).map((b) => b.key);
    // Two, for whoever wrote an opening does not post it; and neither keeps a store, whose keeper would
    // then count it and say what it held.
    expect(holders('administrationStock.openBalance')).toEqual([
      'administration-affairs-manager',
      'administration-master-data',
    ]);
    expect(holders('administrationGoodsReceipt.create')).toEqual(['administration-storekeeper']);
    // Whoever approves an order does not receive on it (A2), so no bundle holds both.
    expect(holders('administrationPurchaseOrder.approve')).toEqual([
      'administration-affairs-manager',
    ]);
    for (const [key, view] of [
      ['administrationStock.openBalance', 'administrationStock.view'],
      ['administrationGoodsReceipt.create', 'administrationGoodsReceipt.view'],
    ] as const) {
      for (const one of holders(key)) expect(bundle(one)?.permissionKeys, one).toContain(view);
    }
  });

  it('leaves no key of the module out of every bundle but those that wait for their pages: what is declared, somebody may be given (P5 plan §16, criterion 21)', () => {
    const given = new Set(ADMINISTRATION_ROLE_BUNDLES.flatMap((b) => b.permissionKeys));
    expect([...declared].filter((key) => !given.has(key))).toEqual(WAITING_KEYS);
  });

  it('gives a department’s focal point the request’s three draft keys, and nothing else (OD-16 A, P2.2)', () => {
    expect(bundle('administration-department-requester')?.permissionKeys).toEqual([
      'administrationPurchaseRequest.view',
      'administrationPurchaseRequest.create',
      'administrationPurchaseRequest.edit',
    ]);
  });

  it('gives the procurement manager the officer’s keys, the request’s cancel, the RFQ’s award and the order’s close, and no other bundle any of the three (P2.5, P3.6, P4.4; OD-28 A)', () => {
    expect(bundle('administration-procurement-manager')?.permissionKeys).toEqual([
      'administrationItem.view',
      'administrationWarehouse.view',
      'administrationSupplier.view',
      'administrationPurchaseRequest.view',
      'administrationRfq.view',
      'administrationRfq.create',
      'administrationRfq.edit',
      'administrationPurchaseOrder.view',
      'administrationPurchaseOrder.create',
      'administrationPurchaseOrder.edit',
      'administrationPurchaseOrder.print',
      'administrationPurchaseOrder.issue',
      'administrationGoodsReceipt.view',
      'administrationPurchaseRequest.cancel',
      'administrationRfq.award',
      'administrationPurchaseOrder.close',
    ]);
    for (const key of [
      'administrationPurchaseRequest.cancel',
      'administrationRfq.award',
      'administrationPurchaseOrder.close',
    ]) {
      const holders = ADMINISTRATION_ROLE_BUNDLES.filter((b) => b.permissionKeys.includes(key));
      expect(
        holders.map((b) => b.key),
        key,
      ).toEqual(['administration-procurement-manager']);
    }
  });

  it('never gives one bundle the award and the policy: who sets the minimums does not choose (OD-21)', () => {
    const both = ADMINISTRATION_ROLE_BUNDLES.filter(
      ({ permissionKeys }) =>
        permissionKeys.includes('administrationRfq.award') &&
        permissionKeys.includes('administrationProcurementPolicy.manage'),
    );
    expect(both).toEqual([]);
  });

  it('raises a request in no other bundle, and approves one in the Administrative Affairs manager’s alone (§9.3)', () => {
    const holders = (key: string) =>
      ADMINISTRATION_ROLE_BUNDLES.filter((b) => b.permissionKeys.includes(key)).map((b) => b.key);
    expect(holders('administrationPurchaseRequest.create')).toEqual([
      'administration-department-requester',
    ]);
    expect(holders('administrationPurchaseRequest.edit')).toEqual([
      'administration-department-requester',
    ]);
    expect(holders('administrationPurchaseRequest.approve')).toEqual([
      'administration-affairs-manager',
    ]);
    // P4.2: whoever buys does not approve what was bought either (design §6.5).
    expect(holders('administrationPurchaseOrder.approve')).toEqual([
      'administration-affairs-manager',
    ]);
    expect(holders('administrationPurchaseRequest.view')).toEqual([
      'administration-department-requester',
      'administration-procurement-officer',
      'administration-procurement-manager',
      'administration-affairs-manager',
      'administration-auditor',
    ]);
  });

  it('writes an RFQ in the two procurement bundles alone, and reads one in the Affairs manager’s and the auditor’s too (P3 plan §9.3)', () => {
    const holders = (key: string) =>
      ADMINISTRATION_ROLE_BUNDLES.filter((b) => b.permissionKeys.includes(key)).map((b) => b.key);
    const procurement = [
      'administration-procurement-officer',
      'administration-procurement-manager',
    ];
    expect(holders('administrationRfq.create')).toEqual(procurement);
    expect(holders('administrationRfq.edit')).toEqual(procurement);
    expect(holders('administrationRfq.view')).toEqual([
      ...procurement,
      'administration-affairs-manager',
      'administration-auditor',
    ]);
    // A source named anew is read under the purchase request's own `.view` (P3 plan §7.7), so a
    // bundle that drafts an RFQ holds it.
    for (const key of procurement) {
      expect(bundle(key)?.permissionKeys, key).toContain('administrationPurchaseRequest.view');
    }
  });

  it('writes an order in the two procurement bundles alone, and reads one in the Affairs manager’s and the auditor’s too (P4 plan §9.3)', () => {
    const holders = (key: string) =>
      ADMINISTRATION_ROLE_BUNDLES.filter((b) => b.permissionKeys.includes(key)).map((b) => b.key);
    const procurement = [
      'administration-procurement-officer',
      'administration-procurement-manager',
    ];
    expect(holders('administrationPurchaseOrder.create')).toEqual(procurement);
    expect(holders('administrationPurchaseOrder.edit')).toEqual(procurement);
    expect(holders('administrationPurchaseOrder.view')).toEqual([
      ...procurement,
      'administration-affairs-manager',
      'administration-auditor',
    ]);
    // An order is drafted from an RFQ its drafter may open.
    for (const key of procurement) {
      expect(bundle(key)?.permissionKeys, key).toContain('administrationRfq.view');
    }
  });

  it('gives the procurement policy to the master-data administrator alone, who never awards (OD-21; P3 plan §9.3)', () => {
    const holders = ADMINISTRATION_ROLE_BUNDLES.filter((b) =>
      b.permissionKeys.includes('administrationProcurementPolicy.manage'),
    );
    expect(holders.map((b) => b.key)).toEqual(['administration-master-data']);
    // Whoever sets the minimums an award is judged on does not choose the supplier.
    expect(holders.flatMap((b) => b.permissionKeys)).not.toContain('administrationRfq.award');
  });

  it('gives the warehouse writes to the master-data administrator alone (§6.5)', () => {
    const writers = ADMINISTRATION_ROLE_BUNDLES.filter((b) =>
      b.permissionKeys.some(
        (key) => key === 'administrationWarehouse.create' || key === 'administrationWarehouse.edit',
      ),
    ).map((b) => b.key);
    expect(writers).toEqual(['administration-master-data']);
  });

  it('no bundle but the master-data desk writes a supplier (OD-04 A)', () => {
    const writers = ADMINISTRATION_ROLE_BUNDLES.filter((b) =>
      b.permissionKeys.some((k) => k.startsWith('administrationSupplier.') && !k.endsWith('.view')),
    ).map((b) => b.key);
    expect(writers).toEqual(['administration-master-data']);
  });

  it('the procurement manager holds every key of the officer’s', () => {
    const manager = new Set(bundle('administration-procurement-manager')?.permissionKeys);
    for (const key of bundle('administration-procurement-officer')?.permissionKeys ?? []) {
      expect(manager.has(key), key).toBe(true);
    }
  });

  it('the Administrative Affairs manager and the auditor hold every view key that has shipped', () => {
    // A view key shipped without them fails here — "every view key as it ships" (§6.5).
    for (const key of ['administration-affairs-manager', 'administration-auditor']) {
      expect([...(bundle(key)?.permissionKeys ?? [])].sort(), key).toEqual(
        expect.arrayContaining(viewKeys.filter((view) => !WAITING_KEYS.includes(view))),
      );
    }
  });

  it('the auditor reads and takes away, and writes nothing: one other bundle exports, the stock alone (§6.5; OD-60 A; P3.7, P4.7, P5.10)', () => {
    const auditor = bundle('administration-auditor')?.permissionKeys ?? [];
    expect(auditor.filter((k) => !k.endsWith('.view'))).toEqual([
      'administrationRfq.export',
      'administrationPurchaseOrder.export',
      'administrationStock.export',
      'administrationGoodsReceipt.export',
    ]);
    const exporters = ADMINISTRATION_ROLE_BUNDLES.filter((b) =>
      b.permissionKeys.some((k) => k.endsWith('.export')),
    );
    expect(exporters.map((b) => b.key)).toEqual([
      'administration-affairs-manager',
      'administration-auditor',
    ]);
    expect(
      bundle('administration-affairs-manager')?.permissionKeys.filter((k) => k.endsWith('.export')),
    ).toEqual(['administrationStock.export']);
  });

  it('the Administrative Affairs manager holds every approve key that has shipped, but those that wait for their pages (§6.5)', () => {
    const approveKeys = administrationPermissions
      .map((p) => p.key)
      .filter((key) => key.endsWith('.approve') && !WAITING_KEYS.includes(key));
    expect(approveKeys.length, 'an approve key has shipped').toBeGreaterThan(0);
    expect(bundle('administration-affairs-manager')?.permissionKeys).toEqual(
      expect.arrayContaining(approveKeys),
    );
  });

  it('titles each bundle in both languages, with §6.5’s candidate titles (OD-67 A)', () => {
    expect(Object.fromEntries(ADMINISTRATION_ROLE_BUNDLES.map((b) => [b.key, b.name]))).toEqual({
      'administration-storekeeper': { en: 'Storekeeper', ar: 'أمين المخزن' },
      'administration-department-requester': {
        en: 'Department requester',
        ar: 'منسق طلبات الإدارة',
      },
      'administration-procurement-officer': { en: 'Procurement officer', ar: 'موظف المشتريات' },
      'administration-procurement-manager': { en: 'Procurement manager', ar: 'مدير المشتريات' },
      'administration-affairs-manager': {
        en: 'Administrative Affairs manager',
        ar: 'مدير الشئون الإدارية',
      },
      'administration-master-data': {
        en: 'Master-data administrator',
        ar: 'مسؤول البيانات الأساسية',
      },
      'administration-auditor': { en: 'Internal auditor', ar: 'المراجع الداخلي' },
    });
  });

  it('seeds them as managed roles, never system roles — no second factor forced on holders', () => {
    const seed = read('administration.seed.ts');
    expect(seed).toContain('rbacService.ensureManagedRole(');
    expect(seed).not.toContain('ensureSystemRole');
  });
});

describe('the realtime topics (§19.6)', () => {
  it('classifies warehouses on their view key — a branch record, signalled with its branch', () => {
    expect(REALTIME_TOPICS['administration.warehouse']).toEqual({
      permission: 'administrationWarehouse.view',
    });
  });

  it('classifies suppliers on their own view key (P1b.1, §9.2)', () => {
    expect(REALTIME_TOPICS['administration.supplier']).toEqual({
      permission: 'administrationSupplier.view',
    });
  });

  it('classifies items, and moves units and categories to the item key — the wider of their reads', () => {
    for (const topic of [
      'administration.item',
      'administration.catalogItem',
      'administration.itemCategory',
    ]) {
      expect(REALTIME_TOPICS[topic], topic).toEqual({ permission: 'administrationItem.view' });
    }
  });

  it('classifies purchase requests on their view key — a branch record, signalled with its branch (P2.2)', () => {
    expect(REALTIME_TOPICS['administration.purchaseRequest']).toEqual({
      permission: 'administrationPurchaseRequest.view',
    });
  });

  it('classifies RFQs on their view key — a branch record, signalled with its branch (P3.2)', () => {
    expect(REALTIME_TOPICS['administration.rfq']).toEqual({ permission: 'administrationRfq.view' });
  });

  it('classifies quotations on their RFQ’s view key — signalled with its branch (P3.4)', () => {
    expect(REALTIME_TOPICS['administration.quotation']).toEqual({
      permission: 'administrationRfq.view',
    });
  });

  it('classifies purchase orders on their view key — a branch record, signalled with its branch (P4.4)', () => {
    expect(REALTIME_TOPICS['administration.purchaseOrder']).toEqual({
      permission: 'administrationPurchaseOrder.view',
    });
  });

  it('classifies the procurement policy on its one key (P3.5; P3 plan §10)', () => {
    expect(REALTIME_TOPICS['administration.procurementPolicy']).toEqual({
      permission: 'administrationProcurementPolicy.manage',
    });
  });

  it('classifies the stock on its view key — signalled with the branch whose stock moved (P5.2)', () => {
    expect(REALTIME_TOPICS['administration.stock']).toEqual({
      permission: 'administrationStock.view',
    });
  });

  it('classifies stock adjustments on their view key — a branch record, signalled with its branch (P5.3a)', () => {
    expect(REALTIME_TOPICS['administration.stockAdjustment']).toEqual({
      permission: 'administrationStockAdjustment.view',
    });
  });

  it('classifies opening balances on the stock’s view key — branch records too, signalled with their branch (P5.4)', () => {
    expect(REALTIME_TOPICS['administration.openingBalance']).toEqual({
      permission: 'administrationStock.view',
    });
  });

  it('classifies goods receipts on their view key — a branch record, signalled with its store’s branch (P5.6)', () => {
    expect(REALTIME_TOPICS['administration.goodsReceipt']).toEqual({
      permission: 'administrationGoodsReceipt.view',
    });
  });

  it('classifies supplier returns on their view key — a branch record, signalled with its store’s branch (P5.7)', () => {
    expect(REALTIME_TOPICS['administration.supplierReturn']).toEqual({
      permission: 'administrationSupplierReturn.view',
    });
  });

  it('classifies material requests on their view key — a record of its requester’s branch, signalled with it (P6.1)', () => {
    expect(REALTIME_TOPICS['administration.materialRequest']).toEqual({
      permission: 'administrationMaterialRequest.view',
    });
  });

  it('classifies stock issues on their view key — a branch record, signalled with its store’s branch (P6.3)', () => {
    expect(REALTIME_TOPICS['administration.stockIssue']).toEqual({
      permission: 'administrationStockIssue.view',
    });
  });

  it('classifies stock returns on their view key — a branch record, signalled with its store’s branch (P6.4a)', () => {
    expect(REALTIME_TOPICS['administration.stockReturn']).toEqual({
      permission: 'administrationStockReturn.view',
    });
  });

  it('names no other topic of this module yet', () => {
    expect(
      Object.keys(REALTIME_TOPICS)
        .filter((topic) => topic.startsWith('administration.'))
        .sort(),
    ).toEqual([
      'administration.catalogItem',
      'administration.goodsReceipt',
      'administration.item',
      'administration.itemCategory',
      'administration.materialRequest',
      'administration.openingBalance',
      'administration.procurementPolicy',
      'administration.purchaseOrder',
      'administration.purchaseRequest',
      'administration.quotation',
      'administration.rfq',
      'administration.stock',
      'administration.stockAdjustment',
      'administration.stockIssue',
      'administration.stockReturn',
      'administration.supplier',
      'administration.supplierReturn',
      'administration.warehouse',
    ]);
  });
});

describe('the catalog reads (§19.3)', () => {
  const routesOf = (file: string): string[] =>
    [...read(file).matchAll(/router\.(get|post|patch)\([\s\S]*?\n {2}\);/g)].map((m) => m[0]);
  const gateOf = (route: string): string =>
    (/authorizeAny\(([\s\S]*?)\)/.exec(route)?.[1] ?? '').replace(/\s+/g, ' ').trim();

  it.each([
    [
      'catalog/catalog-items/catalog-item.routes.ts',
      "'administrationItem.view', 'administrationCatalog.manage'",
    ],
    [
      // A supplier editor picks the categories a supplier supplies (P1b.1); no supplier key reads
      // the units, which no supplier names.
      'catalog/item-categories/item-category.routes.ts',
      "'administrationItem.view', 'administrationCatalog.manage', 'administrationSupplier.create', 'administrationSupplier.edit',",
    ],
  ])('%s reads under its keys, and writes under the catalog key alone', (file, gate) => {
    const [list, ...writes] = routesOf(file);
    expect(gateOf(list ?? '')).toBe(gate);
    expect(writes.length).toBe(2);
    for (const write of writes)
      expect(write).toContain("authorize('administrationCatalog.manage')");
  });
});

describe('the item reads open to whoever picks a document’s items (P2.2, P5.3a, P5.4, P6.1; design §13.6 D)', () => {
  const source = read('catalog/items/item.routes.ts');

  it('reads the register and one item under the item key, or the key that writes a purchase request, a stock adjustment, an opening balance or a material request', () => {
    const keys = /const ITEM_READ_KEYS = \[([\s\S]*?)\] as const;/.exec(source)?.[1] ?? '';
    expect([...keys.matchAll(/'([^']+)'/g)].map((m) => m[1])).toEqual([
      'administrationItem.view',
      'administrationPurchaseRequest.create',
      'administrationStockAdjustment.create',
      'administrationStock.openBalance',
      'administrationMaterialRequest.create',
    ]);
    const reads = [...source.matchAll(/router\.get\(\s*'([^']+)',([\s\S]*?)\n {2}\);/g)];
    expect(reads.map((m) => m[1])).toEqual(['/', '/:id']);
    for (const read of reads) expect(read[2]).toContain('authorizeAny(...ITEM_READ_KEYS)');
  });

  it('writes under the item keys alone', () => {
    expect(source).toContain("authorize('administrationItem.create')");
    expect(source).toContain("authorize('administrationItem.edit')");
    expect(source.match(/ITEM_READ_KEYS/g)).toHaveLength(3);
  });
});

describe('the purchase-request routes (P2 plan §4.1)', () => {
  const source = read('procurement/purchase-requests/purchase-request.routes.ts');
  const routes = [
    ...source.matchAll(/router\.(get|post|patch|delete)\(\s*'([^']+)',[\s\S]*?\n {2}\);/g),
  ].map((m) => ({ method: m[1] ?? '', path: m[2] ?? '', body: m[0] }));
  const gate = (route: { body: string }): string =>
    (/authorize(?:Any)?\(([^)]*)\)/.exec(route.body)?.[1] ?? '').replace(/\s+/g, ' ').trim();

  it('serves P2.2’s four routes, P2.3’s submission under the key that raised the draft, P2.4’s three, P2.5’s cancel, P2.7’s summary, P3.1’s queue and P4.3’s cancel of what is left', () => {
    expect(
      routes
        .filter((r) => !r.path.includes('/attachments'))
        .map((r) => `${r.method.toUpperCase()} ${r.path} ${gate(r)}`),
    ).toEqual([
      "GET / 'administrationPurchaseRequest.view'",
      // P2.7: the register's summary, under the register's key and its filters.
      "GET /summary 'administrationPurchaseRequest.view'",
      // A literal segment before `/:id`, which would read it as an id and refuse it (P2 plan §4.1).
      "GET /awaiting-decision 'administrationPurchaseRequest.approve'",
      // P3.1 (P3 plan §4.1): what is approved and still to buy, under the register's key.
      "GET /awaiting-sourcing 'administrationPurchaseRequest.view'",
      "GET /:id 'administrationPurchaseRequest.view', 'administrationPurchaseRequest.approve'",
      "POST / 'administrationPurchaseRequest.create'",
      "PATCH /:id 'administrationPurchaseRequest.edit'",
      "POST /:id/submit 'administrationPurchaseRequest.create'",
      // The platform's override stands in for the approve key within its own reach (P2 plan §1.2
      // item 19), and the engine judges the rung.
      "POST /:id/decide 'administrationPurchaseRequest.approve', 'approval.override'",
      "POST /:id/return 'administrationPurchaseRequest.approve', 'approval.override'",
      // Under the read key: the service admits a holder of `.cancel` over the Unit, or the
      // requester's own withdrawal (P2 plan §7.4).
      "POST /:id/cancel 'administrationPurchaseRequest.view'",
      // P4.3 (P4 plan §4.2): what is left is the key holder's alone, never a withdrawal.
      "POST /:id/cancel-remainder 'administrationPurchaseRequest.cancel'",
    ]);
    const body = (path: string): string => routes.find((r) => r.path === path)?.body ?? '';
    expect(body('/:id/submit')).toContain('body: SubmitAdministrationPurchaseRequestSchema');
    expect(body('/:id/decide')).toContain('body: DecideAdministrationPurchaseRequestSchema');
    expect(body('/:id/return')).toContain('body: ReturnAdministrationPurchaseRequestSchema');
    expect(body('/:id/cancel')).toContain('body: CancelAdministrationPurchaseRequestSchema');
    expect(body('/:id/cancel-remainder')).toContain(
      'body: CancelAdministrationPurchaseRequestRemainderSchema',
    );
    expect(body('/awaiting-decision')).toContain(
      'query: ListAdministrationPurchaseRequestsAwaitingDecisionQuerySchema',
    );
    expect(body('/summary')).toContain('query: AdministrationPurchaseRequestSummaryQuerySchema');
    expect(body('/awaiting-sourcing')).toContain(
      'query: ListAdministrationPurchaseRequestsAwaitingSourcingQuerySchema',
    );
  });

  it('serves P2.6’s three file routes: written under either draft key, read as the record is', () => {
    expect(
      routes
        .filter((r) => r.path.includes('/attachments'))
        .map((r) => `${r.method.toUpperCase()} ${r.path} ${gate(r)}`),
    ).toEqual([
      "POST /:id/attachments 'administrationPurchaseRequest.create', 'administrationPurchaseRequest.edit'",
      "GET /:id/attachments/:attachmentId 'administrationPurchaseRequest.view', 'administrationPurchaseRequest.approve'",
      "DELETE /:id/attachments/:attachmentId 'administrationPurchaseRequest.create', 'administrationPurchaseRequest.edit'",
    ]);
    // The category's own limit is the one a requester meets: the multipart cap sits above it.
    expect(source).toContain('multipartUpload(ADMINISTRATION_REQUEST_ATTACHMENT_MAX_MB)');
  });

  it('validates every :param route’s params, and deletes no request — only a file’s link', () => {
    for (const route of routes.filter((r) => r.path.includes(':'))) {
      expect(route.body, `${route.method} ${route.path}`).toMatch(/params: \w+ParamSchema/);
    }
    expect(routes.filter((r) => r.method === 'delete').map((r) => r.path)).toEqual([
      '/:id/attachments/:attachmentId',
    ]);
  });

  it('registers the purchase request, and the stock adjustment, with the approval engine as the manifest loads (design §6.4; P5 plan §7.3)', () => {
    // The chain screen offers only a registered type's keys, and a save naming another is refused
    // (ADR-041 decision 9), so a chain can name `.approve` and nothing else.
    expect(getApprovalRequestType('administration.purchaseRequest')).toEqual({
      key: 'administration.purchaseRequest',
      moduleId: 'administration',
      name: { ar: 'طلبات الشراء', en: 'Purchase requests' },
      permissionKeys: ['administrationPurchaseRequest.approve'],
    });
    expect(getApprovalRequestType('administration.stockAdjustment')).toEqual({
      key: 'administration.stockAdjustment',
      moduleId: 'administration',
      name: { ar: 'التسويات المخزنية', en: 'Stock adjustments' },
      permissionKeys: ['administrationStockAdjustment.approve'],
    });
    expect(getApprovalRequestType('administration.materialRequest')).toEqual({
      key: 'administration.materialRequest',
      moduleId: 'administration',
      name: { ar: 'طلبات الصرف', en: 'Material requests' },
      permissionKeys: ['administrationMaterialRequest.approve'],
    });
    expect(
      listApprovalRequestTypes()
        .filter((type) => type.moduleId === 'administration')
        .map((type) => type.key)
        .filter((key) => !key.startsWith('administration.purchaseOrder.')),
    ).toEqual([
      'administration.materialRequest',
      'administration.purchaseRequest',
      'administration.stockAdjustment',
    ]);
    expect(read('administration.module.ts')).toContain("import './shared/approvals';");
  });

  it('registers a purchase order’s type for each band the policy may have, all under one key (P4 plan §6.4)', () => {
    const bands = Array.from({ length: ADMINISTRATION_POLICY_MAX_BANDS }, (_, i) => i + 1);
    expect(bands.map((band) => getApprovalRequestType(purchaseOrderApprovalType(band)))).toEqual(
      bands.map((band) => ({
        key: `administration.purchaseOrder.band${band}`,
        moduleId: 'administration',
        name: { ar: `أوامر الشراء، مسار ${band}`, en: `Purchase orders, chain ${band}` },
        permissionKeys: ['administrationPurchaseOrder.approve'],
      })),
    );
    expect(
      listApprovalRequestTypes().filter((type) =>
        type.key.startsWith('administration.purchaseOrder.'),
      ),
    ).toHaveLength(bands.length);
    expect(bands.map((band) => purchaseOrderBandOf(purchaseOrderApprovalType(band)))).toEqual(
      bands,
    );
    for (const other of [
      'administration.purchaseRequest',
      'administration.purchaseOrder',
      'administration.purchaseOrder.band0',
      'administration.purchaseOrder.band11',
    ]) {
      expect(purchaseOrderBandOf(other), other).toBeNull();
    }
  });

  it('registers the request’s line lock with the items as its index loads (§6.2)', () => {
    expect(read('procurement/purchase-requests/index.ts')).toContain(
      "import './purchase-request-item-lock';",
    );
    expect(read('procurement/purchase-requests/purchase-request-item-lock.ts')).toMatch(
      /registerItemReferenceChecker\(async \(itemId\) =>\s*\(await repository\.namesItem\(itemId\)\) \? 'purchaseRequestLine' : null,/,
    );
  });
});

describe('the procurement policy’s routes (P3 plan §4.1)', () => {
  const source = read('procurement/procurement-policy/procurement-policy.routes.ts');

  it('serves the read, the bands and the signatories, each under the policy’s one key', () => {
    const routes = [
      ...source.matchAll(/router\.(get|post|patch|put|delete)\(\s*'([^']+)',([\s\S]*?)\n {2}\);/g),
    ].map(([, method = '', path = '', body = '']) => {
      expect(body, path).toContain('authenticate,');
      return [
        method.toUpperCase(),
        path,
        /authorize\('([^']+)'\)/.exec(body)?.[1] ?? '',
        /body: (\w+)/.exec(body)?.[1] ?? '',
      ].join(' ');
    });
    expect(routes).toEqual([
      'GET / administrationProcurementPolicy.manage ',
      'PATCH / administrationProcurementPolicy.manage UpdateAdministrationProcurementPolicySchema',
      'PATCH /signatories administrationProcurementPolicy.manage UpdateAdministrationSignatoriesSchema',
    ]);
    expect(source.match(/router\.\w+\(/g), 'the scan read them all').toHaveLength(3);
  });
});

describe('the RFQ routes (P3 plan §4.1)', () => {
  const source = read('procurement/rfqs/rfq.routes.ts');
  const routes = [
    ...source.matchAll(/router\.(get|post|patch|put|delete)\(\s*'([^']+)',[\s\S]*?\n {2}\);/g),
  ].map((m) => ({ method: m[1] ?? '', path: m[2] ?? '', body: m[0] }));

  it('serves P3.2’s five, P3.3’s three, P3.4’s seven, P3.6’s five and P3.7’s one, each under its one key and its schema, and deletes no RFQ and no quotation', () => {
    expect(
      routes.map((r) =>
        [
          r.method.toUpperCase(),
          r.path,
          /authorize\('([^']+)'\)/.exec(r.body)?.[1] ?? '',
          /(?:body|query): (\w+)/.exec(r.body)?.[1] ?? '',
        ].join(' '),
      ),
    ).toEqual([
      'GET / administrationRfq.view ListAdministrationRfqsQuerySchema',
      'GET /:id administrationRfq.view ',
      'POST / administrationRfq.create CreateAdministrationRfqSchema',
      'PATCH /:id administrationRfq.edit UpdateAdministrationRfqSchema',
      'POST /:id/issue administrationRfq.create IssueAdministrationRfqSchema',
      'POST /:id/close-bidding administrationRfq.edit CloseAdministrationRfqBiddingSchema',
      'POST /:id/cancel administrationRfq.edit CancelAdministrationRfqSchema',
      // A read that is a POST for its body: it prints under the view key.
      'POST /:id/print administrationRfq.view PrintAdministrationRfqSchema',
      // A quotation has no key of its own: the RFQ's reads it and writes it (P3 plan §4.1).
      'GET /:id/quotations administrationRfq.view ',
      'POST /:id/quotations administrationRfq.edit CreateAdministrationQuotationSchema',
      'POST /:id/quotations/file administrationRfq.edit UploadAdministrationQuotationFileSchema',
      'PATCH /:id/quotations/:quotationId administrationRfq.edit UpdateAdministrationQuotationSchema',
      'GET /:id/quotations/:quotationId/file administrationRfq.view ',
      'POST /:id/quotations/:quotationId/file administrationRfq.edit ReplaceAdministrationQuotationFileSchema',
      'POST /:id/quotations/:quotationId/withdraw administrationRfq.edit WithdrawAdministrationQuotationSchema',
      'GET /:id/comparison administrationRfq.view ',
      // The comparison's file has a key of its own (OD-60 A).
      'GET /:id/comparison/export administrationRfq.export ',
      'POST /:id/award administrationRfq.award AwardAdministrationRfqSchema',
      'GET /:id/award-signed-copy administrationRfq.view ',
      'POST /:id/award-signed-copy administrationRfq.award AdministrationRfqSignedCopyVersionSchema',
      // It withdraws the signed copy's link: the one DELETE of the feature (P3 plan §4.1).
      'DELETE /:id/award-signed-copy administrationRfq.award AdministrationRfqSignedCopyVersionSchema',
    ]);
    for (const route of routes) expect(route.body, route.path).toContain('authenticate,');
    for (const route of routes.filter((r) => r.path.includes(':'))) {
      const params = route.path.includes(':quotationId') ? 'QuotationParamSchema' : 'IdParamSchema';
      expect(route.body, route.path).toContain(`params: ${params}`);
    }
  });

  it('takes a quotation’s file and the signed copy through the module’s one intake, each capped by its category, and nothing else does', () => {
    const uploads = routes.filter((r) => r.body.includes('multipartUpload('));
    expect(
      uploads.map(
        (r) => `${r.method} ${r.path} ${/multipartUpload\((\w+)\)/.exec(r.body)?.[1] ?? ''}`,
      ),
    ).toEqual([
      'post /:id/quotations/file ADMINISTRATION_QUOTATION_FILE_MAX_MB',
      'post /:id/quotations/:quotationId/file ADMINISTRATION_QUOTATION_FILE_MAX_MB',
      'post /:id/award-signed-copy ADMINISTRATION_SIGNED_PAPER_MAX_MB',
    ]);
    for (const { body } of uploads) {
      const intake = body.indexOf('multipartUpload(');
      // After the key, so no stranger's bytes are buffered; before the schema, which reads the fields.
      expect(intake).toBeGreaterThan(body.indexOf('authorize('));
      expect(body.indexOf('validate(')).toBeGreaterThan(intake);
    }
  });

  it('registers its line lock with the items and its citations with the purchase requests as its index loads', () => {
    const index = read('procurement/rfqs/index.ts');
    expect(index).toContain("import './rfq-item-lock';");
    expect(index).toContain("import './rfq-citations';");
    expect(read('procurement/rfqs/rfq-item-lock.ts')).toMatch(
      /registerItemReferenceChecker\(async \(itemId\) =>\s*\(await repository\.namesItem\(itemId\)\) \? 'rfqLine' : null,/,
    );
    expect(read('procurement/rfqs/rfq-citations.ts')).toContain('registerRfqCitationReader(async');
  });
});

describe('the purchase-order routes (P4 plan §4.1)', () => {
  const source = read('procurement/purchase-orders/purchase-order.routes.ts');
  const routes = [
    ...source.matchAll(/router\.(get|post|patch|put|delete)\(\s*'([^']+)',[\s\S]*?\n {2}\);/g),
  ].map((m) => ({ method: m[1] ?? '', path: m[2] ?? '', body: m[0] }));

  it('serves P4.4’s six, P4.5’s four, P4.6’s five, P4.7’s two and P5.5’s one, each under its keys and its schema, and deletes no order', () => {
    expect(
      routes.map((r) =>
        [
          r.method.toUpperCase(),
          r.path,
          (/authorize(?:Any)?\(([^)]+)\)/.exec(r.body)?.[1] ?? '').replace(/['\s]/g, ''),
          /(?:body|query): (\w+)/.exec(r.body)?.[1] ?? '',
        ].join(' '),
      ),
    ).toEqual([
      'GET / administrationPurchaseOrder.view ListAdministrationPurchaseOrdersQuerySchema',
      // These three before `/:id`, which would read each as an id.
      'GET /export administrationPurchaseOrder.export ExportAdministrationPurchaseOrdersQuerySchema',
      'GET /awaiting-decision administrationPurchaseOrder.approve ListAdministrationPurchaseOrdersAwaitingDecisionQuerySchema',
      'GET /award administrationPurchaseOrder.create,administrationPurchaseOrder.edit AdministrationPurchaseOrderAwardQuerySchema',
      // One record for whoever views orders and whoever decides them.
      'GET /:id administrationPurchaseOrder.view,administrationPurchaseOrder.approve ',
      'POST / administrationPurchaseOrder.create CreateAdministrationPurchaseOrderSchema',
      'PATCH /:id administrationPurchaseOrder.edit UpdateAdministrationPurchaseOrderSchema',
      'POST /:id/submit administrationPurchaseOrder.create SubmitAdministrationPurchaseOrderSchema',
      // The platform's override stands in for `.approve` (ADR-041 decision 6).
      'POST /:id/decide administrationPurchaseOrder.approve,approval.override DecideAdministrationPurchaseOrderSchema',
      'POST /:id/return administrationPurchaseOrder.approve,approval.override ReturnAdministrationPurchaseOrderSchema',
      'POST /:id/print administrationPurchaseOrder.print PrintAdministrationPurchaseOrderSchema',
      'POST /:id/issue administrationPurchaseOrder.issue IssueAdministrationPurchaseOrderSchema',
      'GET /:id/signed-copy administrationPurchaseOrder.view,administrationPurchaseOrder.approve ',
      'POST /:id/signed-copy administrationPurchaseOrder.issue AdministrationPurchaseOrderSignedCopyVersionSchema',
      // It withdraws the copy: no order is ever deleted.
      'DELETE /:id/signed-copy administrationPurchaseOrder.issue AdministrationPurchaseOrderSignedCopyVersionSchema',
      'POST /:id/cancel administrationPurchaseOrder.close CancelAdministrationPurchaseOrderSchema',
      'POST /:id/close administrationPurchaseOrder.close CloseAdministrationPurchaseOrderSchema',
      'POST /:id/cancel-remainder administrationPurchaseOrder.close CancelAdministrationPurchaseOrderRemainderSchema',
    ]);
    // The key is asked before a byte of the file is read.
    expect(routes.find((r) => r.path === '/:id/signed-copy' && r.method === 'post')?.body).toMatch(
      /authorize\([^)]*\),\s*multipartUpload\(ADMINISTRATION_SIGNED_PAPER_MAX_MB\),\s*validate\(/,
    );
    for (const route of routes) expect(route.body, route.path).toContain('authenticate,');
    for (const route of routes.filter((r) => r.path.includes(':'))) {
      expect(route.body, route.path).toContain('params: IdParamSchema');
    }
  });

  it('registers what it answers the items, the warehouses, the purchase requests and the RFQs as its index loads (design §3.6)', () => {
    const index = read('procurement/purchase-orders/index.ts');
    for (const file of ['citations', 'item-lock', 'warehouse-hold']) {
      expect(index).toContain(`import './purchase-order-${file}';`);
    }
    expect(read('procurement/purchase-orders/purchase-order-item-lock.ts')).toMatch(
      /registerItemReferenceChecker\(async \(itemId\) =>\s*\(await repository\.namesItem\(itemId\)\) \? 'purchaseOrderLine' : null,/,
    );
    expect(read('procurement/purchase-orders/purchase-order-warehouse-hold.ts')).toMatch(
      /registerWarehouseHoldChecker\('openDocument', \(warehouseId\) =>\s*repository\.namesWarehouse\(warehouseId\),/,
    );
    const citations = read('procurement/purchase-orders/purchase-order-citations.ts');
    expect(citations).toContain('registerPurchaseOrderCitationReader(async');
    expect(citations).toContain('registerPurchaseOrderClaimReader(openClaimsOf);');
    expect(citations).toContain('registerRfqOrderReader(async');
  });
});

describe('the stock routes (P5 plan §4.1)', () => {
  it('read two lists under the one key, take each away under the other, and write nothing', () => {
    const source = read('warehouses/stock/stock.routes.ts');
    const routes = [...source.matchAll(/router\.(\w+)\(\s*'([^']*)'([\s\S]*?)\n {2}\);/g)];
    expect(routes.map(([, method, path]) => `${method ?? ''} ${path ?? ''}`)).toEqual([
      'get /',
      'get /export',
      'get /',
      'get /export',
    ]);
    expect(routes.map(([, , , body]) => /query: (\w+)/.exec(body ?? '')?.[1])).toEqual([
      'ListAdministrationStockBalancesQuerySchema',
      'ExportAdministrationStockBalancesQuerySchema',
      'ListAdministrationStockMovementsQuerySchema',
      'ExportAdministrationStockMovementsQuerySchema',
    ]);
    // Each answers its own: the two files' handlers are of one type, so the compiler would let them swap.
    expect(routes.map(([, , , body]) => /asyncHandler\((\w+)\)/.exec(body ?? '')?.[1])).toEqual([
      'listAdministrationStockBalances',
      'exportAdministrationStockBalances',
      'listAdministrationStockMovements',
      'exportAdministrationStockMovements',
    ]);
    for (const [, , path, body] of routes) {
      expect(body).toContain('authenticate');
      const key = path === '/export' ? 'export' : 'view';
      expect(body).toContain(`authorize('administrationStock.${key}')`);
    }
  });

  it('open a movement’s document by its own keys, every one of them declared', () => {
    const service = read('warehouses/stock/stock.service.ts');
    const table = /STOCK_DOCUMENT_READ_KEYS[\s\S]*?= \{([\s\S]*?)\n\};/.exec(service)?.[1] ?? '';
    const asked = [...table.matchAll(/'(administration\w+\.\w+)'/g)].map((m) => m[1] ?? '');
    const declared = administrationPermissions.map((p) => p.key as string);
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.filter((key) => !declared.includes(key))).toEqual([]);
  });

  it('register what the ledger answers the items and the warehouses as its index loads (design §3.6)', () => {
    const index = read('warehouses/stock/index.ts');
    for (const file of ['holds', 'item-lock']) expect(index).toContain(`import './stock-${file}';`);
    expect(read('warehouses/stock/stock-holds.ts')).toContain(
      "registerWarehouseHoldChecker('holdsStock', holdsStock);",
    );
    expect(read('warehouses/stock/stock-item-lock.ts')).toMatch(
      /registerItemReferenceChecker\(async \(itemId\) =>\s*\(await repository\.namesItem\(itemId\)\) \? 'stockMovement' : null,/,
    );
  });
});

describe('the reports’ routes (P5 plan §4.1, §8.3)', () => {
  it('are the two cards, their files and the integrity report, each under the stock’s own key and its own schema, and write nothing', () => {
    const source = read('reports/report.routes.ts');
    const routes = [...source.matchAll(/router\.(\w+)\(\s*'([^']*)'([\s\S]*?)\n {2}\);/g)];
    expect(
      routes.map(([, method, path, body]) => [
        `${method ?? ''} ${path ?? ''}`,
        /authorize\('([^']+)'\)/.exec(body ?? '')?.[1],
        /query: (\w+)/.exec(body ?? '')?.[1],
        // A card's handler and its file's are of one type, so the compiler would let them swap.
        /asyncHandler\((\w+)\)/.exec(body ?? '')?.[1],
      ]),
    ).toEqual([
      [
        'get /item-card',
        'administrationStock.view',
        'AdministrationItemCardQuerySchema',
        'getAdministrationItemCard',
      ],
      [
        'get /item-card/export',
        'administrationStock.export',
        'ExportAdministrationItemCardQuerySchema',
        'exportAdministrationItemCard',
      ],
      [
        'get /warehouse-card',
        'administrationStock.view',
        'AdministrationWarehouseCardQuerySchema',
        'getAdministrationWarehouseCard',
      ],
      [
        'get /warehouse-card/export',
        'administrationStock.export',
        'ExportAdministrationWarehouseCardQuerySchema',
        'exportAdministrationWarehouseCard',
      ],
      [
        'get /stock-integrity',
        'administrationStock.view',
        'AdministrationStockIntegrityQuerySchema',
        'getAdministrationStockIntegrity',
      ],
    ]);
    for (const [, , path, body] of routes) expect(body, path).toContain('authenticate,');
  });

  it('read each card by the key that its route asks: a card and its file are one read', () => {
    const controller = read('reports/report.controller.ts');
    expect(controller).toContain("const VIEW = 'administrationStock.view';");
    expect(controller).toContain("const EXPORT = 'administrationStock.export';");
    expect(
      [
        ...controller.matchAll(
          /export const (\w+) = [\s\S]*?stock\.(\w+)\((?:[^()]|\(\w*\))*, (\w+)\)/g,
        ),
      ].map(([, handler, card, key]) => [handler, card, key]),
    ).toEqual([
      ['getAdministrationItemCard', 'itemCard', 'VIEW'],
      ['exportAdministrationItemCard', 'itemCard', 'EXPORT'],
      ['getAdministrationWarehouseCard', 'warehouseCard', 'VIEW'],
      ['exportAdministrationWarehouseCard', 'warehouseCard', 'EXPORT'],
    ]);
  });
});

describe('the stock-adjustment routes (P5 plan §4.1)', () => {
  const source = read('warehouses/stock-adjustments/stock-adjustment.routes.ts');
  const routes = [
    ...source.matchAll(/router\.(get|post|patch|put|delete)\(\s*'([^']+)',[\s\S]*?\n {2}\);/g),
  ].map((m) => ({ method: m[1] ?? '', path: m[2] ?? '', body: m[0] }));

  it('serves P5.3a’s eight, P5.3b’s seven and P5.9’s form, each under its keys and its schema, and deletes no adjustment', () => {
    expect(
      routes.map((r) =>
        [
          r.method.toUpperCase(),
          r.path,
          (/authorize(?:Any)?\(([^)]+)\)/.exec(r.body)?.[1] ?? '').replace(/['\s]/g, ''),
          /(?:body|query): (\w+)/.exec(r.body)?.[1] ?? '',
        ].join(' '),
      ),
    ).toEqual([
      'GET / administrationStockAdjustment.view ListAdministrationStockAdjustmentsQuerySchema',
      // Before `/:id`, or its word is read as an id.
      'GET /awaiting-decision administrationStockAdjustment.approve ListAdministrationStockAdjustmentsAwaitingDecisionQuerySchema',
      // Whoever decides one sees all of it, its files too.
      'GET /:id administrationStockAdjustment.view,administrationStockAdjustment.approve ',
      'POST / administrationStockAdjustment.create CreateAdministrationStockAdjustmentSchema',
      'PATCH /:id administrationStockAdjustment.create UpdateAdministrationStockAdjustmentSchema',
      'POST /:id/submit administrationStockAdjustment.create SubmitAdministrationStockAdjustmentSchema',
      // The platform's override stands in for `.approve` (ADR-041 decision 6).
      'POST /:id/decide administrationStockAdjustment.approve,approval.override DecideAdministrationStockAdjustmentSchema',
      'POST /:id/return administrationStockAdjustment.approve,approval.override ReturnAdministrationStockAdjustmentSchema',
      'POST /:id/cancel administrationStockAdjustment.create CancelAdministrationStockAdjustmentSchema',
      // Whoever only decides one reads it, and prints nothing.
      'POST /:id/print administrationStockAdjustment.view PrintAdministrationStockDocumentSchema',
      'POST /:id/attachments administrationStockAdjustment.create AddAdministrationStockDocumentFileSchema',
      'GET /:id/attachments/:attachmentId administrationStockAdjustment.view,administrationStockAdjustment.approve ',
      // Each takes a file's link off, a draft's or the signed copy's: no adjustment is ever deleted.
      'DELETE /:id/attachments/:attachmentId administrationStockAdjustment.create AdministrationStockDocumentFileVersionSchema',
      'GET /:id/signed-copy administrationStockAdjustment.view,administrationStockAdjustment.approve ',
      'POST /:id/signed-copy administrationStockAdjustment.create AdministrationStockDocumentFileVersionSchema',
      'DELETE /:id/signed-copy administrationStockAdjustment.create AdministrationStockDocumentFileVersionSchema',
    ]);
    // The key is asked before a byte of the file is read.
    for (const [path, limit] of [
      ['/:id/attachments', 'ADMINISTRATION_EVIDENCE_MAX_MB'],
      ['/:id/signed-copy', 'ADMINISTRATION_SIGNED_PAPER_MAX_MB'],
    ] as const) {
      expect(routes.find((r) => r.path === path && r.method === 'post')?.body, path).toMatch(
        new RegExp(`authorize\\([^)]*\\),\\s*multipartUpload\\(${limit}\\),\\s*validate\\(`),
      );
    }
    for (const route of routes) expect(route.body, route.path).toContain('authenticate,');
    for (const route of routes.filter((r) => r.path.includes(':'))) {
      const params = route.path.includes(':attachmentId')
        ? 'AttachmentParamSchema'
        : 'IdParamSchema';
      expect(route.body, route.path).toContain(`params: ${params}`);
    }
  });

  it('registers its hold on a store as its index loads (design §3.6)', () => {
    expect(read('warehouses/stock-adjustments/index.ts')).toContain(
      "import './stock-adjustment-warehouse-hold';",
    );
    expect(read('warehouses/stock-adjustments/stock-adjustment-warehouse-hold.ts')).toMatch(
      /registerWarehouseHoldChecker\('openDocument', \(warehouseId\) =>\s*repository\.namesWarehouse\(warehouseId\),/,
    );
  });
});

describe('the material-request routes (P6 plan §4.1)', () => {
  const source = read('warehouses/material-requests/material-request.routes.ts');
  const routes = [
    ...source.matchAll(/router\.(get|post|patch|put|delete)\(\s*'([^']+)',[\s\S]*?\n {2}\);/g),
  ].map((m) => ({ method: m[1] ?? '', path: m[2] ?? '', body: m[0] }));

  it('serves P6.1’s nine, P6.2’s four and P6.5’s one, each under its keys and its schema, and deletes no request', () => {
    expect(
      routes.map((r) =>
        [
          r.method.toUpperCase(),
          r.path,
          (/authorize(?:Any)?\(([^)]+)\)/.exec(r.body)?.[1] ?? '').replace(/['\s]/g, ''),
          /(?:body|query): (\w+)/.exec(r.body)?.[1] ?? '',
        ].join(' '),
      ),
    ).toEqual([
      'GET / administrationMaterialRequest.view ListAdministrationMaterialRequestsQuerySchema',
      // Before `/:id`, or their words are read as ids. Whoever writes a request reads the stores it may ask.
      'GET /awaiting-decision administrationMaterialRequest.approve ListAdministrationMaterialRequestsAwaitingDecisionQuerySchema',
      'GET /warehouses administrationMaterialRequest.create,administrationMaterialRequest.edit ListAdministrationRequestableWarehousesQuerySchema',
      // Whoever decides a request opens it, and its files, with no key to the register.
      'GET /:id administrationMaterialRequest.view,administrationMaterialRequest.approve ',
      'POST / administrationMaterialRequest.create CreateAdministrationMaterialRequestSchema',
      'PATCH /:id administrationMaterialRequest.edit UpdateAdministrationMaterialRequestSchema',
      'POST /:id/submit administrationMaterialRequest.create SubmitAdministrationMaterialRequestSchema',
      // The override stands in for the key on these two; the engine judges which rung.
      'POST /:id/decide administrationMaterialRequest.approve,approval.override DecideAdministrationMaterialRequestSchema',
      'POST /:id/return administrationMaterialRequest.approve,approval.override ReturnAdministrationMaterialRequestSchema',
      // The service asks the cancel key, or whether the caller is the requester (row 6).
      'POST /:id/cancel administrationMaterialRequest.view CancelAdministrationMaterialRequestSchema',
      // Whoever may cancel the department's requests, or whoever gives out of the store; the service asks which.
      'POST /:id/cancel-remainder administrationMaterialRequest.cancel,administrationStockIssue.create CancelAdministrationRequestRemainderSchema',
      'POST /:id/attachments administrationMaterialRequest.create,administrationMaterialRequest.edit AddAdministrationStockDocumentFileSchema',
      'GET /:id/attachments/:attachmentId administrationMaterialRequest.view,administrationMaterialRequest.approve ',
      // It takes a file's link off: no request is ever deleted.
      'DELETE /:id/attachments/:attachmentId administrationMaterialRequest.create,administrationMaterialRequest.edit AdministrationStockDocumentFileVersionSchema',
    ]);
    // The key is asked before a byte of the file is read.
    expect(routes.find((r) => r.path === '/:id/attachments' && r.method === 'post')?.body).toMatch(
      /authorizeAny\([^)]*\),\s*multipartUpload\(ADMINISTRATION_REQUEST_ATTACHMENT_MAX_MB\),\s*validate\(/,
    );
    for (const route of routes) expect(route.body, route.path).toContain('authenticate,');
    for (const route of routes.filter((r) => r.path.includes(':'))) {
      const params = route.path.includes(':attachmentId')
        ? 'AttachmentParamSchema'
        : 'IdParamSchema';
      expect(route.body, route.path).toContain(`params: ${params}`);
    }
  });

  it('registers its hold on a store and its lock on an item’s unit as its index loads (design §3.6)', () => {
    const index = read('warehouses/material-requests/index.ts');
    expect(index).toContain("import './material-request-warehouse-hold';");
    expect(index).toContain("import './material-request-item-lock';");
    expect(read('warehouses/material-requests/material-request-warehouse-hold.ts')).toMatch(
      /registerWarehouseHoldChecker\('openDocument', \(warehouseId\) =>\s*repository\.namesWarehouse\(warehouseId\),/,
    );
    expect(read('warehouses/material-requests/material-request-item-lock.ts')).toMatch(
      /registerItemReferenceChecker\(async \(itemId\) =>\s*\(await repository\.namesItem\(itemId\)\) \? 'materialRequestLine' : null,/,
    );
  });
});

describe('the stock-issue routes (P6 plan §4.1)', () => {
  const source = read('warehouses/stock-issues/stock-issue.routes.ts');
  const routes = [
    ...source.matchAll(/router\.(get|post|patch|put|delete)\(\s*'([^']+)',[\s\S]*?\n {2}\);/g),
  ].map((m) => ({ method: m[1] ?? '', path: m[2] ?? '', body: m[0] }));

  it('serves its thirteen, each under its keys and its schema, and deletes no issue (P6.3, P6.4a, P6.5a, P6.6)', () => {
    expect(
      routes.map((r) =>
        [
          r.method.toUpperCase(),
          r.path,
          (/authorize(?:Any)?\(([^)]+)\)/.exec(r.body)?.[1] ?? '').replace(/['\s]/g, ''),
          /(?:body|query): (\w+)/.exec(r.body)?.[1] ?? '',
        ].join(' '),
      ),
    ).toEqual([
      'GET / administrationStockIssue.view ListAdministrationStockIssuesQuerySchema',
      // These two before `/:id`, or their words are read as ids. The second is also asked by whoever writes
      // a return, who may hold no key of the issues.
      'GET /issuable-lines administrationStockIssue.create AdministrationIssuableLinesQuerySchema',
      'GET /returnable-lines administrationStockIssue.view,administrationStockReturn.create AdministrationIssueReturnableLinesQuerySchema',
      // The list on a request's page, for whoever may open that request.
      'GET /of-request/:id administrationMaterialRequest.view,administrationMaterialRequest.approve ',
      'GET /:id administrationStockIssue.view ',
      'POST / administrationStockIssue.create CreateAdministrationStockIssueSchema',
      'PATCH /:id administrationStockIssue.create UpdateAdministrationStockIssueSchema',
      'POST /:id/post administrationStockIssue.create PostAdministrationStockDocumentSchema',
      'POST /:id/cancel administrationStockIssue.create CancelAdministrationStockDocumentSchema',
      'POST /:id/print administrationStockIssue.print PrintAdministrationStockDocumentSchema',
      'GET /:id/signed-copy administrationStockIssue.view ',
      'POST /:id/signed-copy administrationStockIssue.create AdministrationStockDocumentFileVersionSchema',
      // It withdraws the copy: no issue is ever deleted.
      'DELETE /:id/signed-copy administrationStockIssue.create AdministrationStockDocumentFileVersionSchema',
    ]);
    // The key is asked before a byte of the file is read.
    expect(routes.find((r) => r.path === '/:id/signed-copy' && r.method === 'post')?.body).toMatch(
      /authorize\([^)]*\),\s*multipartUpload\(ADMINISTRATION_SIGNED_PAPER_MAX_MB\),\s*validate\(/,
    );
    for (const route of routes) expect(route.body, route.path).toContain('authenticate,');
    for (const route of routes.filter((r) => r.path.includes(':'))) {
      expect(route.body, route.path).toContain('params: IdParamSchema');
    }
  });

  it('registers its hold on a store, and what it answers its request, as its index loads (design §3.6; P6 plan §7.5)', () => {
    const index = read('warehouses/stock-issues/index.ts');
    for (const file of ['request-answer', 'warehouse-hold']) {
      expect(index).toContain(`import './stock-issue-${file}';`);
    }
    expect(read('warehouses/stock-issues/stock-issue-warehouse-hold.ts')).toMatch(
      /registerWarehouseHoldChecker\('openDocument', \(warehouseId\) =>\s*repository\.namesWarehouse\(warehouseId\),/,
    );
    expect(read('warehouses/stock-issues/stock-issue-request-answer.ts')).toContain(
      'registerMaterialRequestIssueReader(draftIssuesOnRequest);',
    );
  });
});

describe('the stock-return routes (P6 plan §4.1)', () => {
  const source = read('warehouses/stock-returns/stock-return.routes.ts');
  const routes = [
    ...source.matchAll(/router\.(get|post|patch|put|delete)\(\s*'([^']+)',[\s\S]*?\n {2}\);/g),
  ].map((m) => ({ method: m[1] ?? '', path: m[2] ?? '', body: m[0] }));

  it('serves its thirteen, each under its key and its schema, and deletes no return (P6.4a, P6.4b, P6.6)', () => {
    expect(
      routes.map((r) =>
        [
          r.method.toUpperCase(),
          r.path,
          /authorize\('([^']+)'\)/.exec(r.body)?.[1] ?? '',
          /(?:body|query): (\w+)/.exec(r.body)?.[1] ?? '',
        ].join(' '),
      ),
    ).toEqual([
      'GET / administrationStockReturn.view ListAdministrationStockReturnsQuerySchema',
      'GET /:id administrationStockReturn.view ',
      'POST / administrationStockReturn.create CreateAdministrationStockReturnSchema',
      'PATCH /:id administrationStockReturn.create UpdateAdministrationStockReturnSchema',
      'POST /:id/post administrationStockReturn.create PostAdministrationStockDocumentSchema',
      'POST /:id/cancel administrationStockReturn.create CancelAdministrationStockDocumentSchema',
      // Its form is for whoever reads it: no key of its own.
      'POST /:id/print administrationStockReturn.view PrintAdministrationStockDocumentSchema',
      'POST /:id/attachments administrationStockReturn.create AddAdministrationStockDocumentFileSchema',
      'GET /:id/attachments/:attachmentId administrationStockReturn.view ',
      // Each takes a file's link off, a draft's or the signed copy's: no return is ever deleted.
      'DELETE /:id/attachments/:attachmentId administrationStockReturn.create AdministrationStockDocumentFileVersionSchema',
      'GET /:id/signed-copy administrationStockReturn.view ',
      'POST /:id/signed-copy administrationStockReturn.create AdministrationStockDocumentFileVersionSchema',
      'DELETE /:id/signed-copy administrationStockReturn.create AdministrationStockDocumentFileVersionSchema',
    ]);
    // The key is asked before a byte of the file is read.
    for (const [path, limit] of [
      ['/:id/attachments', 'ADMINISTRATION_EVIDENCE_MAX_MB'],
      ['/:id/signed-copy', 'ADMINISTRATION_SIGNED_PAPER_MAX_MB'],
    ] as const) {
      expect(routes.find((r) => r.path === path && r.method === 'post')?.body, path).toMatch(
        new RegExp(`authorize\\([^)]*\\),\\s*multipartUpload\\(${limit}\\),\\s*validate\\(`),
      );
    }
    for (const route of routes) expect(route.body, route.path).toContain('authenticate,');
    for (const route of routes.filter((r) => r.path.includes(':'))) {
      const params = route.path.includes(':attachmentId')
        ? 'AttachmentParamSchema'
        : 'IdParamSchema';
      expect(route.body, route.path).toContain(`params: ${params}`);
    }
  });

  it('registers its hold on a store, and what it answers its issue, as its index loads (design §3.6; P6 plan §6.6)', () => {
    const index = read('warehouses/stock-returns/index.ts');
    for (const file of ['issue-answer', 'warehouse-hold']) {
      expect(index).toContain(`import './stock-return-${file}';`);
    }
    expect(read('warehouses/stock-returns/stock-return-warehouse-hold.ts')).toMatch(
      /registerWarehouseHoldChecker\('openDocument', \(warehouseId\) =>\s*repository\.namesWarehouse\(warehouseId\),/,
    );
    expect(read('warehouses/stock-returns/stock-return-issue-answer.ts')).toContain(
      'registerStockIssueReturnReader(returnsOfIssue);',
    );
  });
});

describe('the opening-balance routes (P5 plan §4.1)', () => {
  const source = read('warehouses/opening-balances/opening-balance.routes.ts');
  const routes = [
    ...source.matchAll(/router\.(get|post|patch|put|delete)\(\s*'([^']+)',[\s\S]*?\n {2}\);/g),
  ].map((m) => ({ method: m[1] ?? '', path: m[2] ?? '', body: m[0] }));

  it('serves nine, read under the stock’s key and written under the openings’, each with its schema, and deletes no opening', () => {
    expect(
      routes.map((r) =>
        [
          r.method.toUpperCase(),
          r.path,
          (/authorize(?:Any)?\(([^)]+)\)/.exec(r.body)?.[1] ?? '').replace(/['\s]/g, ''),
          /(?:body|query): (\w+)/.exec(r.body)?.[1] ?? '',
        ].join(' '),
      ),
    ).toEqual([
      'GET / administrationStock.view ListAdministrationOpeningBalancesQuerySchema',
      'GET /:id administrationStock.view ',
      'POST / administrationStock.openBalance CreateAdministrationOpeningBalanceSchema',
      'PATCH /:id administrationStock.openBalance UpdateAdministrationOpeningBalanceSchema',
      'POST /:id/post administrationStock.openBalance PostAdministrationStockDocumentSchema',
      'POST /:id/cancel administrationStock.openBalance CancelAdministrationStockDocumentSchema',
      'POST /:id/attachments administrationStock.openBalance AddAdministrationStockDocumentFileSchema',
      'GET /:id/attachments/:attachmentId administrationStock.view ',
      // It takes a file's link off a draft: no opening is ever deleted.
      'DELETE /:id/attachments/:attachmentId administrationStock.openBalance AdministrationStockDocumentFileVersionSchema',
    ]);
    // The key is asked before a byte of the file is read.
    expect(routes.find((r) => r.path === '/:id/attachments' && r.method === 'post')?.body).toMatch(
      /authorize\([^)]*\),\s*multipartUpload\(ADMINISTRATION_EVIDENCE_MAX_MB\),\s*validate\(/,
    );
    for (const route of routes) expect(route.body, route.path).toContain('authenticate,');
    for (const route of routes.filter((r) => r.path.includes(':'))) {
      const params = route.path.includes(':attachmentId')
        ? 'AttachmentParamSchema'
        : 'IdParamSchema';
      expect(route.body, route.path).toContain(`params: ${params}`);
    }
  });

  it('registers its hold on a store as its index loads (design §3.6)', () => {
    expect(read('warehouses/opening-balances/index.ts')).toContain(
      "import './opening-balance-warehouse-hold';",
    );
    expect(read('warehouses/opening-balances/opening-balance-warehouse-hold.ts')).toMatch(
      /registerWarehouseHoldChecker\('openDocument', \(warehouseId\) =>\s*repository\.namesWarehouse\(warehouseId\),/,
    );
  });
});

describe('the goods-receipt routes (P5 plan §4.1)', () => {
  const source = read('warehouses/goods-receipts/goods-receipt.routes.ts');
  const routes = [
    ...source.matchAll(/router\.(get|post|patch|put|delete)\(\s*'([^']+)',[\s\S]*?\n {2}\);/g),
  ].map((m) => ({ method: m[1] ?? '', path: m[2] ?? '', body: m[0] }));

  it('serves its seventeen, each under its keys and its schema, and deletes no receipt', () => {
    expect(
      routes.map((r) =>
        [
          r.method.toUpperCase(),
          r.path,
          (/authorize(?:Any)?\(([^)]+)\)/.exec(r.body)?.[1] ?? '').replace(/['\s]/g, ''),
          /(?:body|query): (\w+)/.exec(r.body)?.[1] ?? '',
        ].join(' '),
      ),
    ).toEqual([
      'GET / administrationGoodsReceipt.view ListAdministrationGoodsReceiptsQuerySchema',
      'GET /export administrationGoodsReceipt.export ExportAdministrationGoodsReceiptsQuerySchema',
      // What is due is for whoever writes them; and before the record, which would read its name as an id.
      'GET /receivable administrationGoodsReceipt.create ListAdministrationReceivableQuerySchema',
      // What is left to return, before the record too: whoever writes the returns may read no receipt.
      'GET /returnable-lines administrationGoodsReceipt.view,administrationSupplierReturn.create AdministrationReturnableLinesQuerySchema',
      // The receipts of one order, by the order's id: its readers are asked for no key of receipts.
      'GET /of-order/:id administrationPurchaseOrder.view,administrationPurchaseOrder.approve ',
      'GET /:id administrationGoodsReceipt.view ',
      'POST / administrationGoodsReceipt.create CreateAdministrationGoodsReceiptSchema',
      'PATCH /:id administrationGoodsReceipt.create UpdateAdministrationGoodsReceiptSchema',
      'POST /:id/post administrationGoodsReceipt.create PostAdministrationStockDocumentSchema',
      'POST /:id/cancel administrationGoodsReceipt.create CancelAdministrationStockDocumentSchema',
      'POST /:id/print administrationGoodsReceipt.print PrintAdministrationStockDocumentSchema',
      'POST /:id/attachments administrationGoodsReceipt.create AddAdministrationStockDocumentFileSchema',
      'GET /:id/attachments/:attachmentId administrationGoodsReceipt.view ',
      // Each takes a file's link off, a draft's or the signed copy's: no receipt is ever deleted.
      'DELETE /:id/attachments/:attachmentId administrationGoodsReceipt.create AdministrationStockDocumentFileVersionSchema',
      'GET /:id/signed-copy administrationGoodsReceipt.view ',
      'POST /:id/signed-copy administrationGoodsReceipt.create AdministrationStockDocumentFileVersionSchema',
      'DELETE /:id/signed-copy administrationGoodsReceipt.create AdministrationStockDocumentFileVersionSchema',
    ]);
    // The key is asked before a byte of the file is read.
    for (const [path, limit] of [
      ['/:id/attachments', 'ADMINISTRATION_DELIVERY_DOCUMENT_MAX_MB'],
      ['/:id/signed-copy', 'ADMINISTRATION_SIGNED_PAPER_MAX_MB'],
    ] as const) {
      expect(routes.find((r) => r.path === path && r.method === 'post')?.body, path).toMatch(
        new RegExp(`authorize\\([^)]*\\),\\s*multipartUpload\\(${limit}\\),\\s*validate\\(`),
      );
    }
    for (const route of routes) expect(route.body, route.path).toContain('authenticate,');
    for (const route of routes.filter((r) => r.path.includes(':'))) {
      const params = route.path.includes(':attachmentId')
        ? 'AttachmentParamSchema'
        : 'IdParamSchema';
      expect(route.body, route.path).toContain(`params: ${params}`);
    }
  });

  it('registers its hold on a store, and what it answers its order, as its index loads (design §3.6; P5 plan §7.10)', () => {
    const index = read('warehouses/goods-receipts/index.ts');
    for (const file of ['order-answer', 'warehouse-hold']) {
      expect(index).toContain(`import './goods-receipt-${file}';`);
    }
    expect(read('warehouses/goods-receipts/goods-receipt-warehouse-hold.ts')).toMatch(
      /registerWarehouseHoldChecker\('openDocument', \(warehouseId\) =>\s*repository\.namesWarehouse\(warehouseId\),/,
    );
    expect(read('warehouses/goods-receipts/goods-receipt-order-answer.ts')).toContain(
      'registerPurchaseOrderReceiptReader(goodsReceiptsOnOrder);',
    );
  });
});

describe('the supplier-return routes (P5 plan §4.1)', () => {
  const source = read('warehouses/supplier-returns/supplier-return.routes.ts');
  const routes = [
    ...source.matchAll(/router\.(get|post|patch|put|delete)\(\s*'([^']+)',[\s\S]*?\n {2}\);/g),
  ].map((m) => ({ method: m[1] ?? '', path: m[2] ?? '', body: m[0] }));

  it('serves its thirteen, each under its key and its schema, and deletes no return', () => {
    expect(
      routes.map((r) =>
        [
          r.method.toUpperCase(),
          r.path,
          /authorize\('([^']+)'\)/.exec(r.body)?.[1] ?? '',
          /(?:body|query): (\w+)/.exec(r.body)?.[1] ?? '',
        ].join(' '),
      ),
    ).toEqual([
      'GET / administrationSupplierReturn.view ListAdministrationSupplierReturnsQuerySchema',
      'GET /:id administrationSupplierReturn.view ',
      'POST / administrationSupplierReturn.create CreateAdministrationSupplierReturnSchema',
      'PATCH /:id administrationSupplierReturn.create UpdateAdministrationSupplierReturnSchema',
      'POST /:id/post administrationSupplierReturn.create PostAdministrationStockDocumentSchema',
      'POST /:id/cancel administrationSupplierReturn.create CancelAdministrationStockDocumentSchema',
      // A form that nothing counts is its readers' (OD-59 A).
      'POST /:id/print administrationSupplierReturn.view PrintAdministrationStockDocumentSchema',
      'POST /:id/attachments administrationSupplierReturn.create AddAdministrationStockDocumentFileSchema',
      'GET /:id/attachments/:attachmentId administrationSupplierReturn.view ',
      // Each takes a file's link off, a draft's or the signed copy's: no return is ever deleted.
      'DELETE /:id/attachments/:attachmentId administrationSupplierReturn.create AdministrationStockDocumentFileVersionSchema',
      'GET /:id/signed-copy administrationSupplierReturn.view ',
      'POST /:id/signed-copy administrationSupplierReturn.create AdministrationStockDocumentFileVersionSchema',
      'DELETE /:id/signed-copy administrationSupplierReturn.create AdministrationStockDocumentFileVersionSchema',
    ]);
    // The key is asked before a byte of the file is read.
    for (const [path, limit] of [
      ['/:id/attachments', 'ADMINISTRATION_EVIDENCE_MAX_MB'],
      ['/:id/signed-copy', 'ADMINISTRATION_SIGNED_PAPER_MAX_MB'],
    ] as const) {
      expect(routes.find((r) => r.path === path && r.method === 'post')?.body, path).toMatch(
        new RegExp(`authorize\\([^)]*\\),\\s*multipartUpload\\(${limit}\\),\\s*validate\\(`),
      );
    }
    for (const route of routes) expect(route.body, route.path).toContain('authenticate,');
    for (const route of routes.filter((r) => r.path.includes(':'))) {
      const params = route.path.includes(':attachmentId')
        ? 'AttachmentParamSchema'
        : 'IdParamSchema';
      expect(route.body, route.path).toContain(`params: ${params}`);
    }
  });

  it('registers its hold on a store, and what it answers its receipt, as its index loads (design §3.6; P5 plan §7.9)', () => {
    const index = read('warehouses/supplier-returns/index.ts');
    for (const file of ['receipt-answer', 'warehouse-hold']) {
      expect(index).toContain(`import './supplier-return-${file}';`);
    }
    expect(read('warehouses/supplier-returns/supplier-return-warehouse-hold.ts')).toMatch(
      /registerWarehouseHoldChecker\('openDocument', \(warehouseId\) =>\s*repository\.namesWarehouse\(warehouseId\),/,
    );
    expect(read('warehouses/supplier-returns/supplier-return-receipt-answer.ts')).toContain(
      'registerGoodsReceiptReturnReader(supplierReturnsOfReceipts);',
    );
  });
});

describe('the warehouse routes (§19.3)', () => {
  const source = read('warehouses/warehouses/warehouse.routes.ts');
  const routes = [
    ...source.matchAll(/router\.(get|post|patch)\(\s*'([^']*)'([\s\S]*?)\n {2}\);/g),
  ].map((m) => ({ method: m[1], path: m[2], body: m[3] ?? '' }));

  it('reads under the view key, creates under the create key and edits under the edit key', () => {
    expect(routes.map((r) => `${r.method ?? ''} ${r.path ?? ''}`)).toEqual([
      'get /',
      'get /branch-options',
      'get /writable',
      'get /:id',
      'post /',
      'patch /:id',
    ]);
    const gate = (method: string, path: string) =>
      routes.find((r) => r.method === method && r.path === path)?.body ?? '';
    for (const path of ['/', '/branch-options', '/:id']) {
      expect(gate('get', path), path).toContain("authorize('administrationWarehouse.view')");
    }
    // The stores a document may be written on, to whoever writes one of either (P5 plan §4.1).
    expect(gate('get', '/writable')).toContain(
      "authorizeAny('administrationStockAdjustment.create', 'administrationStock.openBalance')",
    );
    expect(gate('post', '/')).toContain("authorize('administrationWarehouse.create')");
    expect(gate('patch', '/:id')).toContain("authorize('administrationWarehouse.edit')");
  });

  it('declares the branch options and the writable stores before `/:id`, so no segment is read as an id', () => {
    const at = (path: string) => routes.findIndex((r) => r.method === 'get' && r.path === path);
    for (const path of ['/branch-options', '/writable']) {
      expect(at(path), path).toBeGreaterThanOrEqual(0);
      expect(at(path), path).toBeLessThan(at('/:id'));
    }
  });

  it('opens the box of people to whoever writes a warehouse, a stock issue or a stock return, each to its own document’s reach (§7.8; P6 plan §4.1)', () => {
    expect(ADMINISTRATION_PEOPLE_GRANTS).toEqual([
      'administrationWarehouse.create',
      'administrationWarehouse.edit',
      'administrationStockIssue.create',
      'administrationStockReturn.create',
    ]);
    // Which of them answers is the document's that asks: never the gate's whole list.
    const people = read('people/people.controller.ts');
    expect(people).not.toContain('ADMINISTRATION_PEOPLE_GRANTS');
    expect(people.match(/, peopleScopes\(req, query\.for\)\)/g)).toHaveLength(2);
    expect(people).toMatch(
      /const scopes = peopleScopesOf\(authContext\(req\), document\);\s*if \(scopes\.length === 0\) throw new ForbiddenError\(/,
    );
    const peopleRoutes = read('people/people.routes.ts');
    expect(peopleRoutes.match(/authorizeAny\(\.\.\.ADMINISTRATION_PEOPLE_GRANTS\)/g)).toHaveLength(
      2,
    );
    expect(peopleRoutes).not.toMatch(/router\.(post|patch|put|delete)\(/);
  });

  it('keeps the warehouse keys off the organization-only list — a warehouse is a branch record (§6.7)', () => {
    expect(read('shared/org-authority.ts')).not.toContain('administrationWarehouse');
  });
});

describe('the supplier routes (§19.3)', () => {
  const source = read('procurement/suppliers/supplier.routes.ts');
  const routes = [
    ...source.matchAll(/router\.(get|post|patch|delete)\(\s*'([^']+)',[\s\S]*?\n {2}\);/g),
  ].map((m) => ({ method: m[1] ?? '', path: m[2] ?? '', body: m[0] }));
  const gate = (route: { body: string }): string =>
    /authorize\('([^']+)'\)/.exec(route.body)?.[1] ?? '';

  it('serves the seven routes §19.3 lists, papers included, and no supplier delete', () => {
    expect(routes.map((r) => `${r.method.toUpperCase()} ${r.path} ${gate(r)}`)).toEqual([
      'GET / administrationSupplier.view',
      'GET /:id administrationSupplier.view',
      'POST / administrationSupplier.create',
      'PATCH /:id administrationSupplier.edit',
      'POST /:id/attachments administrationSupplier.edit',
      'GET /:id/attachments/:attachmentId administrationSupplier.view',
      'DELETE /:id/attachments/:attachmentId administrationSupplier.edit',
    ]);
  });

  it('validates every :param route’s params', () => {
    for (const route of routes.filter((r) => r.path.includes(':'))) {
      expect(route.body, `${route.method} ${route.path}`).toMatch(/params: \w+ParamSchema/);
    }
  });
});
