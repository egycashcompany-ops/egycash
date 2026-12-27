// The returns' answer to the receipts: "what was posted of you?" (P5 plan §6.12, §7.9). A receipt's record
// names every return posted of it, whatever branch the reader may open: what is left of its lines says it
// already. A draft holds nothing of a receipt, so none is named.
import {
  registerGoodsReceiptReturnReader,
  type GoodsReceiptReturnReader,
} from '../goods-receipts/index';
import { returnsByReceipt } from './supplier-return-rules';
import { administrationSupplierReturnRepository as repository } from './supplier-return.repository';

/** Exported for the tests, which wrap it. A read that fails, fails the record that asked. */
export const supplierReturnsOfReceipts: GoodsReceiptReturnReader = async (goodsReceiptIds) =>
  returnsByReceipt(await repository.postedOn(goodsReceiptIds));

registerGoodsReceiptReturnReader(supplierReturnsOfReceipts);
