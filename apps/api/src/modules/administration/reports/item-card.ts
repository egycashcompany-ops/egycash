// The other side of an item's card (P5 plan §6.12, §7.13): whom the goods of a receipt came from, and whom
// those of a return went back to. The ledger holds no name and imports no document, so the card's rows are
// taken to the two documents that have one. Of an adjustment the other side is its reason, which its row
// holds; an opening has none.
import type { AdministrationStockDocumentKind } from '@ecms/contracts';
import {
  suppliersOfGoodsReceipts,
  type AdministrationGoodsReceiptDoc,
} from '../warehouses/goods-receipts/index';
import type { ItemCardRow } from '../warehouses/stock/index';
import { suppliersOfSupplierReturns } from '../warehouses/supplier-returns/index';

/** The supplier of each document that has one, by the document's id. */
export type CardSuppliers = ReadonlyMap<
  string,
  Pick<AdministrationGoodsReceiptDoc, 'supplierId' | 'supplier'>
>;

/** The suppliers of the rows' documents, each kind asked once, and one that no row cites not at all. */
export const suppliersOnCard = async (
  rows: readonly Pick<ItemCardRow, 'source'>[],
): Promise<CardSuppliers> => {
  const cited = (kind: AdministrationStockDocumentKind): string[] => [
    ...new Set(
      rows.flatMap(({ source }) => (source.docType === kind ? [String(source.docId)] : [])),
    ),
  ];
  const [receipts, returns] = [cited('goodsReceipt'), cited('supplierReturn')];
  const [came, wentBack] = await Promise.all([
    receipts.length === 0 ? [] : suppliersOfGoodsReceipts(receipts),
    returns.length === 0 ? [] : suppliersOfSupplierReturns(returns),
  ]);
  return new Map([...came, ...wentBack]);
};
