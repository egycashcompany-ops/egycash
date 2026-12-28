// The module's ready-made roles (design §6.5; OD-78 A), seeded as MANAGED roles (D-20): each boot
// brings their keys back to this list, a hand-added key going and a hand-trimmed one returning.
// Managed, not system: a system role makes its holders privileged, and a privileged account signs
// in with a second factor — not a thing a catalog clerk's role should impose.
//
// Here and not in the seed, so the formal-Arabic gate reads the titles (it skips `*.seed.ts`). A
// bundle joins with the first slice that gives it a key, and none is seeded empty: the master-data
// administrator with the catalog (P1a.1); the storekeeper, the procurement officer and manager, the
// Administrative Affairs manager and the auditor with the item keys (P1a.2), each with the keys
// §6.5 gives it so far — the warehouse keys joined them in P1a.3, the supplier keys in P1b.1; the
// department requester with the purchase-request keys (P2.2), which also joined four of the others
// (P2 plan §9.3), and the request's cancel the procurement manager's (P2.5); the RFQ's keys the
// officer's and the manager's, its view the Affairs manager's and the auditor's (P3.2; P3 plan
// §9.3), and the procurement policy's the master-data administrator's (P3.5); the RFQ's award the
// procurement manager's (P3.6), and its comparison's export the auditor's (P3.7); the purchase
// order's approve the Affairs manager's (P4.2), as every approve key, its view theirs and the
// auditor's too, its drafting the officer's and the manager's, and its close the manager's alone
// (P4.4), its print and its issue the officer's and the manager's (P4.6), and its export the auditor's
// (P4.7); the stock's view the storekeeper's, the Affairs manager's, the master-data
// administrator's and the auditor's (P5.2; P5 plan §9.1), while procurement reads what arrived on its
// orders and not what the stores hold; the stock adjustment's view and drafting the storekeeper's,
// its view the Affairs manager's and the auditor's too (P5.3a), and its approve the Affairs manager's
// (P5.3b), as every approve key; the goods receipt's view the storekeeper's, the officer's and the
// manager's, the Affairs manager's and the auditor's (P5.6), and its print the storekeeper's alone
// (P5.9); the supplier return's view and drafting the storekeeper's, its view the Affairs manager's
// and the auditor's too (P5.7); the stock's export the Affairs manager's and the auditor's, the goods
// receipt's the auditor's (P5.10); and last the two that start a store (P5.12), the opening's the Affairs
// manager's and the master-data administrator's, the goods receipt's create the storekeeper's. The titles
// are the design's candidates: OD-67's fallback, A (B, the owner's words, not yet given).
// `ensureManagedRole` writes a title only when it creates the role, so a title changed later is renamed by
// hand.
//
// A STORE'S OPENINGS COME FIRST, AND NO BUNDLE KEEPS THAT ORDER: whoever holds the storekeeper's role may
// receive at once, and an item that moved before its opening was posted can never take one. So nobody is
// given the role in a branch before the openings of all its stores are posted (P5 plan §15, step 7).
//
// Listed in §6.5's order, so a later bundle takes its place in it: the count team member and the
// department requester after the storekeeper, the finance reader after the auditor.
import { type LocalizedString } from '@ecms/contracts';

export interface AdministrationRoleBundle {
  /** Found by this key at every boot — renaming it would seed a second role. */
  key: string;
  name: LocalizedString;
  permissionKeys: readonly string[];
}

/**
 * The procurement officer's keys: what they read, the RFQs they draft, edit and cancel (P3.2), and the
 * purchase orders they draft and edit (P4.4), print and send to their suppliers (P4.6), but do not
 * cancel: every act that ends an order is the manager's (OD-28 A).
 * The procurement manager holds them all, and more. Both are given at organization scope (P3Q-2), not
 * at branch scope over every branch: whoever holds the RFQ's create key there hears of each approved
 * purchase request (PRQ-2 (a); P3.8), and no holder at branch scope does.
 * The supplier register's writes are the master-data desk's, not the officer's: OD-04 A keeps
 * master data central, so §6.5's "+ create/edit if OD-04 gives suppliers to procurement" is not met.
 */
const PROCUREMENT_OFFICER_KEYS = [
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
] as const;

export const ADMINISTRATION_ROLE_BUNDLES: readonly AdministrationRoleBundle[] = [
  {
    key: 'administration-storekeeper',
    name: { en: 'Storekeeper', ar: 'أمين المخزن' },
    // Assigned in the branch of the keeper's warehouses, which its scope reads fail-closed, their
    // stock included; items and suppliers are read whole whatever the scope. No order key, ever: that
    // is what keeps prices from a keeper (P5 plan §9.3).
    permissionKeys: [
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
    ],
  },
  {
    key: 'administration-department-requester',
    name: { en: 'Department requester', ar: 'منسق طلبات الإدارة' },
    // A department's focal point (OD-16 A): assigned at department scope, over the requester's own
    // department copy, where it raises, edits and reads that department's purchase requests.
    permissionKeys: [
      'administrationPurchaseRequest.view',
      'administrationPurchaseRequest.create',
      'administrationPurchaseRequest.edit',
    ],
  },
  {
    key: 'administration-procurement-officer',
    name: { en: 'Procurement officer', ar: 'موظف المشتريات' },
    permissionKeys: [...PROCUREMENT_OFFICER_KEYS],
  },
  {
    key: 'administration-procurement-manager',
    name: { en: 'Procurement manager', ar: 'مدير المشتريات' },
    // The officer's keys, and the manager's own as each ships: a request's cancel (P2.5); the award
    // (P3.6), never beside the policy's key (OD-21), whose holders at organization scope hear of each
    // RFQ that awaits it (P3.8); a purchase order's close (P4.4).
    permissionKeys: [
      ...PROCUREMENT_OFFICER_KEYS,
      'administrationPurchaseRequest.cancel',
      'administrationRfq.award',
      'administrationPurchaseOrder.close',
    ],
  },
  {
    key: 'administration-affairs-manager',
    name: { en: 'Administrative Affairs manager', ar: 'مدير الشئون الإدارية' },
    // Every view key, and every approve key, as each ships — at organization scope, the
    // organization rungs — one export, the stock's (§6.5), and the opening of a store, which takes two
    // people and so stands in two bundles (P5Q-8).
    permissionKeys: [
      'administrationItem.view',
      'administrationWarehouse.view',
      'administrationSupplier.view',
      'administrationPurchaseRequest.view',
      'administrationPurchaseRequest.approve',
      'administrationRfq.view',
      'administrationPurchaseOrder.view',
      'administrationPurchaseOrder.approve',
      'administrationStock.view',
      'administrationStock.openBalance',
      'administrationStock.export',
      'administrationGoodsReceipt.view',
      'administrationSupplierReturn.view',
      'administrationStockAdjustment.view',
      'administrationStockAdjustment.approve',
    ],
  },
  {
    key: 'administration-master-data',
    name: { en: 'Master-data administrator', ar: 'مسؤول البيانات الأساسية' },
    // Assigned at organization scope (§6.7): the master-data writes refuse every narrower one, and
    // the warehouse writes then reach every branch.
    permissionKeys: [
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
      // Never beside an award key: whoever sets the quotation minimums does not choose the supplier
      // they judge (OD-21; P3 plan §9.3).
      'administrationProcurementPolicy.manage',
      'administrationStock.view',
      // One of its two bundles: whoever wrote an opening does not post it (P5Q-8).
      'administrationStock.openBalance',
    ],
  },
  {
    key: 'administration-auditor',
    name: { en: 'Internal auditor', ar: 'المراجع الداخلي' },
    // Every view key, and every export key (OD-60 A), as each ships; nothing that writes.
    permissionKeys: [
      'administrationItem.view',
      'administrationWarehouse.view',
      'administrationSupplier.view',
      'administrationPurchaseRequest.view',
      'administrationRfq.view',
      'administrationRfq.export',
      'administrationPurchaseOrder.view',
      'administrationPurchaseOrder.export',
      'administrationStock.view',
      'administrationStock.export',
      'administrationGoodsReceipt.view',
      'administrationGoodsReceipt.export',
      'administrationSupplierReturn.view',
      'administrationStockAdjustment.view',
    ],
  },
];
