// What the receipt answers to its store and to its order registers as this index loads, with the manifest.
import './goods-receipt-order-answer';
import './goods-receipt-warehouse-hold';

export { ensureDeliveryDocumentsCategory } from './goods-receipt-delivery-documents';
export { goodsReceiptFileAuthorizer } from './goods-receipt-files';
// What a supplier return asks of the receipt it cites (P5 plan §4.2, §7.9): the receipt itself, what is left
// to return of its lines, and why it would refuse the return; what its posting takes back of it, once
// `goodsReceiptsReady` was awaited, and the receipt's signal after the commit (§10.1); and the reader that
// the returns register, so that a receipt's record names those posted of it (§6.12).
export { signalGoodsReceipt } from './goods-receipt-audit';
export {
  goodsReceiptForReturn,
  goodsReceiptWithin,
  goodsReceiptsReady,
  takeBackReturned,
} from './goods-receipt-returning';
export {
  registerGoodsReceiptReturnReader,
  type GoodsReceiptReturnReader,
  type GoodsReceiptReturnRef,
} from './goods-receipt-returns';
export { returnableOf, returningProblems } from './goods-receipt-rules';
export {
  type AdministrationGoodsReceiptDoc,
  type AdministrationGoodsReceiptLineSub,
} from './goods-receipt.model';
// What the module's reports ask (P5.10b): whom a receipt's goods came from, which an item's card says; and
// what the receipts moved, accepted and had returned, which the integrity report adds up.
export {
  acceptedOfOrders,
  postedReceiptLines,
  returnedCounters,
  suppliersOfGoodsReceipts,
} from './goods-receipt-reports';
export { buildAdministrationGoodsReceiptsRouter } from './goods-receipt.routes';
export { ensureGoodsReceiptNumberCounter } from './goods-receipt.service';
