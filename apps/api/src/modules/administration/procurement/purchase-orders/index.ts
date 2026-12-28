// What the order answers to the features its lines cite registers as this index loads, with the
// manifest (design §3.6): the item's unit lock, the warehouse's hold, and the orders of a purchase
// request and of an RFQ.
import './purchase-order-citations';
import './purchase-order-item-lock';
import './purchase-order-warehouse-hold';

// What is on order, for the stock's lists (P5 plan §7.14), and what is due at the stores of whoever
// receives there, for the goods receipts (§4.1).
export {
  purchaseOrderLinesDue,
  purchaseOrdersToCome,
  type PurchaseOrderLinesDue,
} from './purchase-order-to-come';
// What a goods receipt reads of its order (P5 plan §4.2, §7.12): the order itself, whoever approved it,
// what is still to come of a line, why it would refuse the receipt, and what a return would do to it; and,
// for the list of an order's receipts, the order as its own reader finds it, `purchaseOrderWithin`. With
// them what goods receipts and supplier returns move of an order in their own transaction (§7.8, §7.9),
// once `purchaseOrdersReady` was awaited, and what tells of either after its commit (§10); who sees the
// order's prices on either (§9.3); and the reader the receipts register, so that the acts that end an
// order ask them whether one stands on it (§7.10), with the order's signal, for whoever reads that answer
// on its record (§10.1).
export {
  auditPurchaseOrderReceived,
  auditReceivedLinesGivenBack,
  signalPurchaseOrder,
} from './purchase-order-audit';
export { announcePurchaseOrderReceived } from './purchase-order-events';
export { approversOf, purchaseOrdersReady, seesOrderPrices } from './purchase-order-readers';
export { type AdministrationPurchaseOrderDoc } from './purchase-order.model';
export {
  giveBackReceivedLines,
  purchaseOrderForReceipt,
  receivePurchaseOrderLines,
  type GivenBackOrder,
  type ReceivedLine,
  type ReceivedOrder,
  type ReceivingBy,
} from './purchase-order-receiving';
export {
  receivingProblems,
  receivingRefusal,
  returnOutcomeOf,
  toCome,
} from './purchase-order-rules';
export {
  registerPurchaseOrderReceiptReader,
  type PurchaseOrderReceiptReader,
  type PurchaseOrderReceipts,
} from './purchase-order-receipts';
// What a receipt and a return posted on an order tell of it (P5 plan §11.1): the order its notice names,
// its buyer, and the requesters whose goods came or will not.
export { purchaseOrderEntityRef } from './purchase-order-audit';
export {
  buyerOf,
  notifyRequestersGivenBack,
  notifyRequestersReceived,
} from './purchase-order-notices';
// Management's desk, which the manifest registers, and the daily sweep it schedules (P4 plan §11); and the
// late deliveries', which it schedules once receipts are recorded (P5 plan §11.2; P5.12).
export { registerPurchaseOrderDesk } from './purchase-order-desk';
export { purchaseOrderFileAuthorizer } from './purchase-order-files';
// What the orders say they received, and what they hold of the requests, which the integrity report adds up
// (P5.10b).
export { heldOfRequests, receivedCounters } from './purchase-order-reports';
export { buildAdministrationPurchaseOrdersRouter } from './purchase-order.routes';
export { ensurePurchaseOrderNumberCounter, purchaseOrderWithin } from './purchase-order.service';
export { lateDeliverySweeps, purchaseOrderSweeps } from './purchase-order-sweeps';
