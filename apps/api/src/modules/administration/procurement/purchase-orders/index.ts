// What the order answers to the features its lines cite registers as this index loads, with the
// manifest (design §3.6): the item's unit lock, the warehouse's hold, and the orders of a purchase
// request and of an RFQ.
import './purchase-order-citations';
import './purchase-order-item-lock';
import './purchase-order-warehouse-hold';

// Management's desk, which the manifest registers, and the daily sweep it schedules (P4 plan §11).
export { registerPurchaseOrderDesk } from './purchase-order-desk';
export { purchaseOrderFileAuthorizer } from './purchase-order-files';
export { buildAdministrationPurchaseOrdersRouter } from './purchase-order.routes';
export { ensurePurchaseOrderNumberCounter } from './purchase-order.service';
export { purchaseOrderSweeps } from './purchase-order-sweeps';
