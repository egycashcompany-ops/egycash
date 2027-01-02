// The other side of an item's card (P5 plan §6.12, §7.13; P6 plan §7.11): whom the goods of a receipt came
// from, and whom those of a supplier's return went back to; which department asked for what was issued, and for
// what came back of it. The ledger holds no name and imports no document, so the card's rows are taken to the
// documents that have one. Of an adjustment the other side is its reason, which its row holds; an opening has
// none.
import type { AdministrationStockDocumentKind } from '@ecms/contracts';
import {
  suppliersOfGoodsReceipts,
  type AdministrationGoodsReceiptDoc,
} from '../warehouses/goods-receipts/index';
import {
  departmentsOfMovements,
  type ItemCardRow,
  type MovementDepartments,
} from '../warehouses/stock/index';
import { suppliersOfSupplierReturns } from '../warehouses/supplier-returns/index';

/** The supplier of each document that has one, by the document's id. */
type CardSuppliers = ReadonlyMap<
  string,
  Pick<AdministrationGoodsReceiptDoc, 'supplierId' | 'supplier'>
>;

/** Who stands on the other side of the rows' documents: a supplier, or a department. */
export interface CardOtherSide {
  suppliers: CardSuppliers;
  departments: MovementDepartments;
}

/** The other side of the rows' documents, each kind asked once, and one that no row cites not at all. */
export const otherSideOf = async (
  rows: readonly Pick<ItemCardRow, 'source'>[],
): Promise<CardOtherSide> => {
  const cited = (kind: AdministrationStockDocumentKind): string[] => [
    ...new Set(
      rows.flatMap(({ source }) => (source.docType === kind ? [String(source.docId)] : [])),
    ),
  ];
  const [receipts, returns] = [cited('goodsReceipt'), cited('supplierReturn')];
  const [came, wentBack, departments] = await Promise.all([
    receipts.length === 0 ? [] : suppliersOfGoodsReceipts(receipts),
    returns.length === 0 ? [] : suppliersOfSupplierReturns(returns),
    departmentsOfMovements({ stockIssue: cited('stockIssue'), stockReturn: cited('stockReturn') }),
  ]);
  return { suppliers: new Map([...came, ...wentBack]), departments };
};
