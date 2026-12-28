// What the return answers to its store and to its receipt registers as this index loads, with the manifest.
import './supplier-return-receipt-answer';
import './supplier-return-warehouse-hold';

export { supplierReturnFileAuthorizer } from './supplier-return-files';
// What the module's reports ask (P5.10b): whom a return's goods went back to, which an item's card says; and
// what the returns moved and took back, which the integrity report adds up.
export {
  givenBackOfOrders,
  postedReturnLines,
  returnedOfReceipts,
  suppliersOfSupplierReturns,
} from './supplier-return-reports';
export { buildAdministrationSupplierReturnsRouter } from './supplier-return.routes';
export { ensureSupplierReturnNumberCounter } from './supplier-return.service';
