// What the Administrative Affairs module does at every boot, in order (design §3.2, §15.3.2):
//
//   1. its indexes, FIRST — a unique index is the only race guard for one-name-one-row, and the
//      counter's upsert is safe only once `ux_counter_key` exists;
//   2. its counters (OD-05 A): the item code's and the supplier code's, each raised to the highest
//      code of its own already given, and this Cairo year's series of each numbered document, the
//      purchase request's (OD-58 A, P2.2), the RFQ's (P3.3), the purchase order's (P4.4), the stock
//      adjustment's (P5.3a), the opening balance's (P5.4), the goods receipt's (P5.6), the supplier
//      return's (P5.7), the material request's (P6.1), the stock issue's (P6.3) and the stock return's
//      (P6.4a), raised to its highest number;
//   3. its file categories: the suppliers' papers (OD-11 A), the requests' files (OD-76 A, P2.6),
//      the suppliers' quotations (P3.4), the signed papers (P3.6), the evidence of what puts stock
//      right (P5.3a) and what comes with a delivery (P5.6), before any upload asks for one;
//   4. its notification templates, the purchase request's (P2 plan §11.1), the RFQ's (P3 plan §11,
//      P3.8), the purchase order's (P4 plan §11.1, P4.8), its deliveries' (P5 plan §11.1, P5.11b) and
//      the stock adjustment's (P5.11a), before any act sends one — a send whose template is missing is
//      swallowed, so it would tell nobody and say nothing (RK-22);
//   5. the procurement policy, its default when there is none yet (P3Q-1, P3.5) — one that is there
//      is never touched;
//   6. its ready-made roles (OD-78 A), as managed roles.
//
// It holds no state and refuses nothing: a build that failed is a line in the log, and the write
// that needed it is refused by its repository's `ensureCollection`, which tries the build again.
// The counter and category steps are the same: every act that numbers a row repeats its counter's
// before its transaction, the first upload ensures the category, and the first read of the policy
// writes it.
import { AdministrationTemplates } from '@ecms/contracts';
import { logger } from '../../infrastructure/logging/logger';
import { notificationTemplateService } from '../../platform/notifications';
import { rbacService } from '../../platform/rbac';
import { reportLines, reportSummary, syncDeclaredIndexes } from '../../shared/base/index-sync';
import { administrationModels } from './administration-indexes';
import { ADMINISTRATION_ROLE_BUNDLES } from './administration-roles';
import { ensureItemCodeCounter } from './catalog/items';
import { administrationProcurementPolicyService } from './procurement/procurement-policy/index';
import { ensurePurchaseOrderNumberCounter } from './procurement/purchase-orders/index';
import { ensurePurchaseRequestNumberCounter } from './procurement/purchase-requests/index';
import { ensureQuotationsCategory, ensureRfqNumberCounter } from './procurement/rfqs/index';
import {
  ensureSupplierCodeCounter,
  ensureSupplierDocumentsCategory,
} from './procurement/suppliers';
import { ensureEvidenceCategory } from './shared/evidence';
import { ensureRequestAttachmentsCategory } from './shared/request-attachments';
import { ensureSignedPapersCategory } from './shared/signed-papers';
import {
  ensureDeliveryDocumentsCategory,
  ensureGoodsReceiptNumberCounter,
} from './warehouses/goods-receipts/index';
import { ensureMaterialRequestNumberCounter } from './warehouses/material-requests/index';
import { ensureOpeningBalanceNumberCounter } from './warehouses/opening-balances/index';
import { ensureStockAdjustmentNumberCounter } from './warehouses/stock-adjustments/index';
import { ensureStockIssueNumberCounter } from './warehouses/stock-issues/index';
import { ensureStockReturnNumberCounter } from './warehouses/stock-returns/index';
import { ensureSupplierReturnNumberCounter } from './warehouses/supplier-returns/index';

/**
 * The purchase request's notices (P2 plan §11.1), in-app and email, each in both languages, its one
 * variable the request's number — nothing personal goes with it. The approvers' notice ships with
 * the submission (P2.3); the requester's three and the stuck notice with the decision and the
 * return (P2.4); the cancel's with its act (P2.5); the reminder with the sweep (P2.7); the rest
 * with their acts. A decision is an approver's notice (`approval`); what the requester hears of its
 * outcome, and an approver of a request that ended, is the request's own course (`workflow`).
 */
const ensurePurchaseRequestTemplates = async (): Promise<void> => {
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.PurchaseRequestAwaitingDecision,
    category: 'approval',
    priority: 'normal',
    subject: { ar: 'طلب شراء بانتظار قرارك', en: 'Purchase request awaiting your decision' },
    body: {
      ar: 'طلب الشراء {{number}} بانتظار قرارك.',
      en: 'Purchase request {{number}} is awaiting your decision.',
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
  // P2.7: the daily sweep's word to the same approvers, once the wait has crossed a Cairo day.
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.PurchaseRequestReminder,
    category: 'approval',
    priority: 'normal',
    subject: {
      ar: 'طلب شراء ما زال بانتظار قرارك',
      en: 'Purchase request still awaiting your decision',
    },
    body: {
      ar: 'طلب الشراء {{number}} ما زال بانتظار قرارك.',
      en: 'Purchase request {{number}} is still awaiting your decision.',
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.PurchaseRequestApproved,
    category: 'workflow',
    priority: 'normal',
    subject: { ar: 'تم اعتماد طلب شراء', en: 'Purchase request approved' },
    body: {
      ar: 'تم اعتماد طلب الشراء {{number}}.',
      en: 'Purchase request {{number}} was approved.',
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.PurchaseRequestRejected,
    category: 'workflow',
    priority: 'normal',
    subject: { ar: 'تم رفض طلب شراء', en: 'Purchase request rejected' },
    body: {
      ar: 'تم رفض طلب الشراء {{number}}.',
      en: 'Purchase request {{number}} was rejected.',
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.PurchaseRequestReturned,
    category: 'workflow',
    priority: 'normal',
    subject: { ar: 'أُعيد طلب شراء للتعديل', en: 'Purchase request returned for amendment' },
    body: {
      ar: 'أُعيد إليك طلب الشراء {{number}} لتعديله.',
      en: 'Purchase request {{number}} was returned to you for amendment.',
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.PurchaseRequestStuck,
    category: 'approval',
    priority: 'normal',
    subject: { ar: 'طلب شراء لا يوجد من يبت فيه', en: 'Purchase request with nobody to decide it' },
    body: {
      ar: 'طلب الشراء {{number}} متوقف، ولا يوجد الآن في سلسلة اعتماده من يستطيع البت فيه.',
      en: 'Purchase request {{number}} is waiting, and nobody on its approval chain can decide it now.',
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.PurchaseRequestCancelled,
    category: 'workflow',
    priority: 'normal',
    subject: { ar: 'تم إلغاء طلب شراء', en: 'Purchase request cancelled' },
    body: {
      ar: 'تم إلغاء طلب الشراء {{number}} الذي كان بانتظار قرارك.',
      en: 'Purchase request {{number}}, which was awaiting your decision, was cancelled.',
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
  // P4.8: what became of it once it was approved. An order is told by the request it bought for alone,
  // since its requester may not open it.
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.PurchaseRequestOrdered,
    category: 'workflow',
    priority: 'normal',
    subject: { ar: 'صدر أمر شراء لطلبك', en: 'A purchase order was issued for your request' },
    body: {
      ar: 'صدر أمر شراء لمورد ببنود من طلب الشراء {{number}}.',
      en: 'A purchase order was issued to a supplier for items of your request {{number}}.',
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.PurchaseRequestOrderCancelled,
    category: 'workflow',
    priority: 'normal',
    subject: { ar: 'أُلغي أمر شراء لطلبك', en: 'An order for your request was cancelled' },
    body: {
      ar: 'أُلغي أمر شراء كان يضم بنودًا من طلب الشراء {{number}}، ويمكن شراء هذه البنود من جديد.',
      en: 'A purchase order that held items of your request {{number}} was cancelled. The items are available to order again.',
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.PurchaseRequestRemainderCancelled,
    category: 'workflow',
    priority: 'normal',
    subject: { ar: 'أُلغيت كميات من طلبك', en: 'Quantities of your request were cancelled' },
    body: {
      ar: 'أُلغيت من طلب الشراء {{number}} كميات لم تُدرج في أمر شراء بعد.',
      en: 'Quantities of your request {{number}} that had not been ordered yet were cancelled.',
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
  // What became of the goods (P5 plan §11.1; P5.11b): some arrived, or will not.
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.PurchaseRequestGoodsReceived,
    category: 'workflow',
    priority: 'normal',
    subject: { ar: 'وصلت بنود من طلبك', en: 'Items of your request have arrived' },
    body: {
      ar: 'استلم المخزن بنودًا من طلب الشراء {{number}}.',
      en: 'The warehouse received items of your request {{number}}.',
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.PurchaseRequestDeliveryEnded,
    category: 'workflow',
    priority: 'normal',
    subject: { ar: 'بنود من طلبك لن تصل', en: 'Items of your request will not arrive' },
    body: {
      ar: 'لن تصل بنود من طلب الشراء {{number}}. إن كان الطلب مغلقًا لزمها طلب جديد، وإلا أمكن شراؤها من جديد.',
      en: 'Items of your request {{number}} will not arrive. If the request is closed they need a new one; otherwise they can be ordered again.',
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
};

/**
 * The RFQ's notices (P3 plan §11; P3.8), in the same shape: the number is their one variable, and no
 * supplier or price goes with it. Bidding closed asks its audience to award (`approval`); a response
 * day that is over, told to whoever issued it, and an award whose order can be written (P4.8) are the
 * RFQ's own course (`workflow`).
 */
const ensureRfqTemplates = async (): Promise<void> => {
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.RfqAwaitingAward,
    category: 'approval',
    priority: 'normal',
    subject: {
      ar: 'طلب عروض أسعار بانتظار الترسية',
      en: 'Request for quotation awaiting award',
    },
    body: {
      ar: 'أُغلق باب تقديم العروض على الطلب {{number}}، وهو بانتظار الترسية.',
      en: 'Bidding on {{number}} is closed. It is awaiting your award.',
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.RfqBiddingDue,
    category: 'workflow',
    priority: 'normal',
    subject: { ar: 'انتهى موعد استلام العروض', en: 'Bidding time has passed' },
    body: {
      ar: 'انتهى موعد استلام العروض على الطلب {{number}} ولم يُغلق بعد.',
      en: 'The response time of {{number}} has passed and bidding is still open.',
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.RfqAwaitingOrder,
    category: 'workflow',
    priority: 'normal',
    subject: {
      ar: 'طلب عروض أسعار بانتظار أمر الشراء',
      en: 'Request for quotation awaiting its purchase order',
    },
    body: {
      ar: 'تمت ترسية طلب عروض الأسعار {{number}}، ويمكن الآن كتابة أمر شراء لكل مورد تمت الترسية عليه.',
      en: '{{number}} was awarded. A purchase order can now be written for each supplier it was awarded to.',
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
};

/**
 * The purchase order's seven notices (P4 plan §11.1; P4.8), a request's in its own words, and the four of
 * its deliveries (P5.11b): the number is their one variable, and no supplier, item or amount goes with it.
 * What asks for a decision is an approver's notice (`approval`); what became of the order is its own course
 * (`workflow`).
 */
const ensurePurchaseOrderTemplates = async (): Promise<void> => {
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.PurchaseOrderAwaitingDecision,
    category: 'approval',
    priority: 'normal',
    subject: { ar: 'أمر شراء بانتظار قرارك', en: 'Purchase order awaiting your decision' },
    body: {
      ar: 'أمر الشراء {{number}} بانتظار قرارك.',
      en: 'Purchase order {{number}} is awaiting your decision.',
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.PurchaseOrderReminder,
    category: 'approval',
    priority: 'normal',
    subject: {
      ar: 'أمر شراء ما زال بانتظار قرارك',
      en: 'Purchase order still awaiting your decision',
    },
    body: {
      ar: 'أمر الشراء {{number}} ما زال بانتظار قرارك.',
      en: 'Purchase order {{number}} is still awaiting your decision.',
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.PurchaseOrderStuck,
    category: 'approval',
    priority: 'normal',
    subject: { ar: 'أمر شراء لا يوجد من يبت فيه', en: 'Purchase order with nobody to decide it' },
    body: {
      ar: 'أمر الشراء {{number}} متوقف، ولا يوجد الآن في مسار الموافقة عليه من يستطيع البت فيه.',
      en: 'Purchase order {{number}} is waiting, and nobody on its approval chain can decide it now.',
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.PurchaseOrderApproved,
    category: 'workflow',
    priority: 'normal',
    subject: { ar: 'تم اعتماد أمر شراء', en: 'Purchase order approved' },
    body: {
      ar: 'تم اعتماد أمر الشراء {{number}}، ويمكن الآن إصداره للمورد.',
      en: 'Purchase order {{number}} was approved. It can now be issued to the supplier.',
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.PurchaseOrderRejected,
    category: 'workflow',
    priority: 'normal',
    subject: { ar: 'تم رفض أمر شراء', en: 'Purchase order rejected' },
    body: {
      ar: 'تم رفض أمر الشراء {{number}}.',
      en: 'Purchase order {{number}} was rejected.',
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.PurchaseOrderReturned,
    category: 'workflow',
    priority: 'normal',
    subject: { ar: 'أُعيد أمر شراء للتعديل', en: 'Purchase order returned for amendment' },
    body: {
      ar: 'أُعيد إليك أمر الشراء {{number}} لتعديله.',
      en: 'Purchase order {{number}} was returned to you for amendment.',
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.PurchaseOrderCancelled,
    category: 'workflow',
    priority: 'normal',
    subject: { ar: 'تم إلغاء أمر شراء', en: 'Purchase order cancelled' },
    body: {
      ar: 'تم إلغاء أمر الشراء {{number}} الذي كان بانتظار قرارك.',
      en: 'Purchase order {{number}}, which was awaiting your decision, was cancelled.',
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
  // What its deliveries tell it (P5 plan §11.1; P5.11b): its buyer, and whoever receives at its stores.
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.PurchaseOrderGoodsReceived,
    category: 'workflow',
    priority: 'normal',
    subject: { ar: 'إذن استلام على أمر شراء', en: 'Goods receipt on a purchase order' },
    body: {
      ar: 'رُحِّل إذن استلام على أمر الشراء {{number}}، وتعرض صفحته ما وصل وما بقي توريده.',
      en: 'A goods receipt was posted on purchase order {{number}}. Its record shows what arrived and what is still to come.',
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.PurchaseOrderGoodsReturned,
    category: 'workflow',
    priority: 'normal',
    subject: { ar: 'مرتجع مشتريات على أمر شراء', en: 'Supplier return on a purchase order' },
    body: {
      ar: 'رُحِّل مرتجع مشتريات على أمر الشراء {{number}}.',
      en: 'A supplier return was posted on purchase order {{number}}.',
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.PurchaseOrderDeliveryLate,
    category: 'workflow',
    priority: 'normal',
    subject: { ar: 'أمر شراء تأخر توريده', en: 'Purchase order past its delivery date' },
    body: {
      ar: 'انقضى موعد تسليم أمر الشراء {{number}} ولم يُسجَّل استلام كل ما فيه بعد.',
      en: 'The delivery date of purchase order {{number}} has passed, and not all of it is recorded as received.',
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.DeliveryDueLate,
    category: 'workflow',
    priority: 'normal',
    subject: { ar: 'توريد تأخر وصوله إلى مخزنك', en: 'A delivery to your warehouse is late' },
    body: {
      ar: 'انقضى موعد تسليم أمر الشراء {{number}}، وما زالت فيه بنود لم يُسجَّل استلامها في المخزن.',
      en: 'The delivery date of purchase order {{number}} has passed, and items on it are not recorded as received at the warehouse.',
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
};

/**
 * The stock adjustment's seven notices (P5 plan §11.1; P5.11a), an order's in its own words: the number is
 * their one variable, and no store, item or quantity goes with it. What asks for a decision is an
 * approver's notice (`approval`); what became of the adjustment is its own course (`workflow`).
 */
const ensureStockAdjustmentTemplates = async (): Promise<void> => {
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.StockAdjustmentAwaitingDecision,
    category: 'approval',
    priority: 'normal',
    subject: { ar: 'تسوية مخزنية بانتظار قرارك', en: 'Stock adjustment awaiting your decision' },
    body: {
      ar: 'التسوية المخزنية {{number}} بانتظار قرارك.',
      en: 'Stock adjustment {{number}} is awaiting your decision.',
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.StockAdjustmentReminder,
    category: 'approval',
    priority: 'normal',
    subject: {
      ar: 'تسوية مخزنية ما زالت بانتظار قرارك',
      en: 'Stock adjustment still awaiting your decision',
    },
    body: {
      ar: 'التسوية المخزنية {{number}} ما زالت بانتظار قرارك.',
      en: 'Stock adjustment {{number}} is still awaiting your decision.',
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.StockAdjustmentStuck,
    category: 'approval',
    priority: 'normal',
    subject: {
      ar: 'تسوية مخزنية لا يوجد من يبت فيها',
      en: 'Stock adjustment with nobody to decide it',
    },
    body: {
      ar: 'التسوية المخزنية {{number}} متوقفة، ولا يوجد الآن في مسار الموافقة عليها من يستطيع البت فيها.',
      en: 'Stock adjustment {{number}} is waiting, and nobody on its approval chain can decide it now.',
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.StockAdjustmentApproved,
    category: 'workflow',
    priority: 'normal',
    subject: { ar: 'تم اعتماد تسوية مخزنية', en: 'Stock adjustment approved' },
    body: {
      ar: 'تم اعتماد التسوية المخزنية {{number}} وتحديث أرصدة المخزن.',
      en: "Stock adjustment {{number}} was approved, and the warehouse's balances were updated.",
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.StockAdjustmentRejected,
    category: 'workflow',
    priority: 'normal',
    subject: { ar: 'تم رفض تسوية مخزنية', en: 'Stock adjustment rejected' },
    body: {
      ar: 'تم رفض التسوية المخزنية {{number}}، ولم تتغير أرصدة المخزن.',
      en: "Stock adjustment {{number}} was rejected. The warehouse's balances did not change.",
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.StockAdjustmentReturned,
    category: 'workflow',
    priority: 'normal',
    subject: { ar: 'أُعيدت تسوية مخزنية للتعديل', en: 'Stock adjustment returned for amendment' },
    body: {
      ar: 'أُعيدت إليك التسوية المخزنية {{number}} لتعديلها.',
      en: 'Stock adjustment {{number}} was returned to you for amendment.',
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.StockAdjustmentCancelled,
    category: 'workflow',
    priority: 'normal',
    subject: { ar: 'تم إلغاء تسوية مخزنية', en: 'Stock adjustment cancelled' },
    body: {
      ar: 'تم إلغاء التسوية المخزنية {{number}} التي كانت بانتظار قرارك.',
      en: 'Stock adjustment {{number}}, which was awaiting your decision, was cancelled.',
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
};

/**
 * The material request's notices (P6 plan §11.1; P6.2), a purchase request's eight in its own words, the
 * keepers' (P6.3), who give out what was approved, and the one that tells whoever asked that goods went out
 * (P6.5a): the number is their one variable, and no store, item, quantity or reason goes with it. What asks
 * for a decision is an approver's notice (`approval`); what became of the request is its own course
 * (`workflow`).
 */
const ensureMaterialRequestTemplates = async (): Promise<void> => {
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.MaterialRequestAwaitingDecision,
    category: 'approval',
    priority: 'normal',
    subject: { ar: 'طلب صرف بانتظار قرارك', en: 'Material request awaiting your decision' },
    body: {
      ar: 'طلب الصرف {{number}} بانتظار قرارك.',
      en: 'Material request {{number}} is awaiting your decision.',
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.MaterialRequestReminder,
    category: 'approval',
    priority: 'normal',
    subject: {
      ar: 'طلب صرف ما زال بانتظار قرارك',
      en: 'Material request still awaiting your decision',
    },
    body: {
      ar: 'طلب الصرف {{number}} ما زال بانتظار قرارك.',
      en: 'Material request {{number}} is still awaiting your decision.',
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.MaterialRequestStuck,
    category: 'approval',
    priority: 'normal',
    subject: { ar: 'طلب صرف لا يوجد من يبت فيه', en: 'Material request with nobody to decide it' },
    body: {
      ar: 'طلب الصرف {{number}} متوقف، ولا يوجد الآن في سلسلة اعتماده من يستطيع البت فيه.',
      en: 'Material request {{number}} is waiting, and nobody on its approval chain can decide it now.',
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.MaterialRequestApproved,
    category: 'workflow',
    priority: 'normal',
    subject: { ar: 'تم اعتماد طلب صرف', en: 'Material request approved' },
    body: {
      ar: 'تم اعتماد طلب الصرف {{number}}.',
      en: 'Material request {{number}} was approved.',
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.MaterialRequestReadyToIssue,
    category: 'workflow',
    priority: 'normal',
    subject: { ar: 'طلب صرف بانتظار الصرف', en: 'Material request to issue' },
    body: {
      ar: 'اعتُمد طلب الصرف {{number}}، وهو بانتظار الصرف من المخزن.',
      en: 'Material request {{number}} was approved and is waiting to be issued from the warehouse.',
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.MaterialRequestIssued,
    category: 'workflow',
    priority: 'normal',
    subject: { ar: 'صُرفت بنود من طلبك', en: 'Items of your request were issued' },
    body: {
      ar: 'صرف المخزن بنودًا من طلب الصرف {{number}}، وتعرض صفحته ما صُرف وما بقي.',
      en: 'The warehouse issued items of material request {{number}}. Its record shows what was issued and what is left.',
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.MaterialRequestRejected,
    category: 'workflow',
    priority: 'normal',
    subject: { ar: 'تم رفض طلب صرف', en: 'Material request rejected' },
    body: {
      ar: 'تم رفض طلب الصرف {{number}}.',
      en: 'Material request {{number}} was rejected.',
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.MaterialRequestReturned,
    category: 'workflow',
    priority: 'normal',
    subject: { ar: 'أُعيد طلب صرف للتعديل', en: 'Material request returned for amendment' },
    body: {
      ar: 'أُعيد إليك طلب الصرف {{number}} لتعديله.',
      en: 'Material request {{number}} was returned to you for amendment.',
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.MaterialRequestCancelled,
    category: 'workflow',
    priority: 'normal',
    subject: { ar: 'تم إلغاء طلب صرف', en: 'Material request cancelled' },
    body: {
      ar: 'تم إلغاء طلب الصرف {{number}} الذي كان بانتظار قرارك.',
      en: 'Material request {{number}}, which was awaiting your decision, was cancelled.',
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
  await notificationTemplateService.ensure({
    key: AdministrationTemplates.MaterialRequestUnissuedCancelled,
    category: 'workflow',
    priority: 'normal',
    subject: {
      ar: 'أُلغي ما لم يُصرف من طلبك',
      en: 'What was not issued of your request was cancelled',
    },
    body: {
      ar: 'أُلغيت من طلب الصرف {{number}} كميات لم تُصرف، وتعرض صفحته السبب.',
      en: 'Quantities of material request {{number}} that had not been issued were cancelled. Its record shows the reason.',
    },
    channels: ['inApp', 'email'],
    variables: ['number'],
    defaultExpiryHours: null,
  });
};

export const seedAdministration = async (): Promise<void> => {
  const report = await syncDeclaredIndexes('apply', administrationModels);
  // Built at info; anything left unbuilt or unlike its declaration at warn — no field values.
  for (const line of [...reportLines(report), reportSummary(report)]) {
    logger[line.level]({ module: 'administration', ...line.fields }, line.msg);
  }

  // After the index step, so `ux_counter_key` exists before the first upsert and two processes
  // booting on a fresh database cannot write two counters. A counter the seed could not raise is a
  // line in the log, as an index it could not build is: every create raises it again first.
  try {
    await ensureItemCodeCounter();
  } catch (err) {
    logger.warn({ module: 'administration', err }, 'the item code counter was not ensured');
  }
  try {
    await ensureSupplierCodeCounter();
  } catch (err) {
    logger.warn({ module: 'administration', err }, 'the supplier code counter was not ensured');
  }
  try {
    await ensurePurchaseRequestNumberCounter();
  } catch (err) {
    logger.warn(
      { module: 'administration', err },
      'the purchase-request number counter was not ensured',
    );
  }
  try {
    await ensureRfqNumberCounter();
  } catch (err) {
    logger.warn({ module: 'administration', err }, 'the RFQ number counter was not ensured');
  }
  try {
    await ensurePurchaseOrderNumberCounter();
  } catch (err) {
    logger.warn(
      { module: 'administration', err },
      'the purchase-order number counter was not ensured',
    );
  }
  try {
    await ensureStockAdjustmentNumberCounter();
  } catch (err) {
    logger.warn(
      { module: 'administration', err },
      'the stock-adjustment number counter was not ensured',
    );
  }
  try {
    await ensureOpeningBalanceNumberCounter();
  } catch (err) {
    logger.warn(
      { module: 'administration', err },
      'the opening-balance number counter was not ensured',
    );
  }
  try {
    await ensureGoodsReceiptNumberCounter();
  } catch (err) {
    logger.warn(
      { module: 'administration', err },
      'the goods-receipt number counter was not ensured',
    );
  }
  try {
    await ensureSupplierReturnNumberCounter();
  } catch (err) {
    logger.warn(
      { module: 'administration', err },
      'the supplier-return number counter was not ensured',
    );
  }
  try {
    await ensureMaterialRequestNumberCounter();
  } catch (err) {
    logger.warn(
      { module: 'administration', err },
      'the material-request number counter was not ensured',
    );
  }
  try {
    await ensureStockIssueNumberCounter();
  } catch (err) {
    logger.warn(
      { module: 'administration', err },
      'the stock-issue number counter was not ensured',
    );
  }
  try {
    await ensureStockReturnNumberCounter();
  } catch (err) {
    logger.warn(
      { module: 'administration', err },
      'the stock-return number counter was not ensured',
    );
  }
  try {
    await ensureSupplierDocumentsCategory();
  } catch (err) {
    logger.warn({ module: 'administration', err }, 'the supplier papers category was not ensured');
  }
  try {
    await ensureRequestAttachmentsCategory();
  } catch (err) {
    logger.warn(
      { module: 'administration', err },
      'the request attachments category was not ensured',
    );
  }
  try {
    await ensureQuotationsCategory();
  } catch (err) {
    logger.warn({ module: 'administration', err }, 'the quotations category was not ensured');
  }
  try {
    await ensureSignedPapersCategory();
  } catch (err) {
    logger.warn({ module: 'administration', err }, 'the signed-papers category was not ensured');
  }
  try {
    await ensureEvidenceCategory();
  } catch (err) {
    logger.warn({ module: 'administration', err }, 'the evidence category was not ensured');
  }
  try {
    await ensureDeliveryDocumentsCategory();
  } catch (err) {
    logger.warn(
      { module: 'administration', err },
      'the delivery documents category was not ensured',
    );
  }
  try {
    await ensurePurchaseRequestTemplates();
  } catch (err) {
    logger.warn(
      { module: 'administration', err },
      'the purchase-request notification templates were not ensured',
    );
  }
  try {
    await ensureRfqTemplates();
  } catch (err) {
    logger.warn(
      { module: 'administration', err },
      'the RFQ notification templates were not ensured',
    );
  }
  try {
    await ensurePurchaseOrderTemplates();
  } catch (err) {
    logger.warn(
      { module: 'administration', err },
      'the purchase-order notification templates were not ensured',
    );
  }
  try {
    await ensureStockAdjustmentTemplates();
  } catch (err) {
    logger.warn(
      { module: 'administration', err },
      'the stock-adjustment notification templates were not ensured',
    );
  }
  try {
    await ensureMaterialRequestTemplates();
  } catch (err) {
    logger.warn(
      { module: 'administration', err },
      'the material-request notification templates were not ensured',
    );
  }
  try {
    await administrationProcurementPolicyService.ensure();
  } catch (err) {
    logger.warn({ module: 'administration', err }, 'the procurement policy was not ensured');
  }

  for (const bundle of ADMINISTRATION_ROLE_BUNDLES) {
    await rbacService.ensureManagedRole(bundle.key, bundle.name, [...bundle.permissionKeys]);
  }
};
