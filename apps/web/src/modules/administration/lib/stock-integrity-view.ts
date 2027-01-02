// How the integrity report «مطابقة الأرصدة» says a difference (P5 plan §7.15, §9.4): pure, so a spec holds each
// part. The three records are complete, so a figure, a document or a check that the server adds does not
// compile until it has its words.
import {
  type AdministrationStockDifferenceDto,
  type AdministrationStockIntegrityCheck,
  type AdministrationStockIntegrityDto,
  type AdministrationStockIntegrityFigure,
} from '@ecms/contracts';
import { STOCK_DOCUMENT_PATHS } from './stock-view';

/** The word of what differs. */
export const STOCK_FIGURE_KEYS: Readonly<Record<AdministrationStockIntegrityFigure, string>> = {
  onHandQty: 'administration.stock.columns.onHand',
  moveSeq: 'administration.stock.integrity.figure.moveSeq',
  movedQty: 'administration.stock.integrity.figure.movedQty',
  receivedQty: 'administration.stock.integrity.figure.receivedQty',
  orderedQty: 'administration.purchaseRequests.lines.ordered',
  issuedQty: 'administration.materialRequests.lines.issued',
  returnedQty: 'administration.stock.integrity.figure.returnedQty',
  status: 'administration.purchaseRequests.columns.status',
};

type DifferenceDocument = NonNullable<AdministrationStockDifferenceDto['document']>;

/**
 * Of each document its name, as its own paper is called; its register's path, none while it has no screens;
 * and the keys its record's route asks for, any one of which opens it. The answer has no `opens`, as a
 * movement has.
 */
export const STOCK_DIFFERENCE_DOCUMENTS: Readonly<
  Record<DifferenceDocument['kind'], { word: string; path: string | undefined; openedBy: string[] }>
> = {
  goodsReceipt: {
    word: 'administration.goodsReceipts.paper.title',
    path: STOCK_DOCUMENT_PATHS.goodsReceipt,
    openedBy: ['administrationGoodsReceipt.view'],
  },
  supplierReturn: {
    word: 'administration.supplierReturns.paper.title',
    path: STOCK_DOCUMENT_PATHS.supplierReturn,
    openedBy: ['administrationSupplierReturn.view'],
  },
  openingBalance: {
    word: 'administration.stock.kind.openingBalance',
    path: STOCK_DOCUMENT_PATHS.openingBalance,
    openedBy: ['administrationStock.view'],
  },
  stockAdjustment: {
    word: 'administration.stockAdjustments.paper.title',
    path: STOCK_DOCUMENT_PATHS.stockAdjustment,
    openedBy: ['administrationStockAdjustment.view', 'administrationStockAdjustment.approve'],
  },
  // These two are named as their movements are until the web has their papers, and the papers' titles with
  // them (P6.W5b).
  stockIssue: {
    word: 'administration.stock.kind.issue',
    path: STOCK_DOCUMENT_PATHS.stockIssue,
    openedBy: ['administrationStockIssue.view'],
  },
  stockReturn: {
    word: 'administration.stock.kind.issueReturn',
    path: STOCK_DOCUMENT_PATHS.stockReturn,
    openedBy: ['administrationStockReturn.view'],
  },
  purchaseOrder: {
    word: 'administration.purchaseOrders.paper.title',
    path: '/administration/purchase-orders',
    openedBy: ['administrationPurchaseOrder.view', 'administrationPurchaseOrder.approve'],
  },
  purchaseRequest: {
    word: 'administration.stock.integrity.purchaseRequest',
    path: '/administration/purchase-requests',
    openedBy: ['administrationPurchaseRequest.view', 'administrationPurchaseRequest.approve'],
  },
  materialRequest: {
    word: 'administration.stock.integrity.materialRequest',
    path: '/administration/material-requests',
    openedBy: ['administrationMaterialRequest.view', 'administrationMaterialRequest.approve'],
  },
};

/** The record of a difference's document, or null for a reader with none of its keys. */
export const stockDifferencePath = (
  { kind, id }: Pick<DifferenceDocument, 'id' | 'kind'>,
  canAny: (keys: string[]) => boolean,
): string | null => {
  const { path, openedBy } = STOCK_DIFFERENCE_DOCUMENTS[kind];
  return path !== undefined && canAny(openedBy) ? `${path}/${id}` : null;
};

/**
 * Which of the three a check's rows are of. One that it is not of is null in every row, where a column of it
 * would say that something is missing.
 */
export const STOCK_DIFFERENCE_COLUMNS: Readonly<
  Record<AdministrationStockIntegrityCheck, readonly ('document' | 'item' | 'warehouse')[]>
> = {
  balances: ['item', 'warehouse'],
  documents: ['document', 'item', 'warehouse'],
  counters: ['document', 'item'],
  requests: ['document'],
};

/** Whether every check that ran found nothing: those that did not run say so for themselves. */
export const stockIntegrityClean = ({
  checks,
}: Pick<AdministrationStockIntegrityDto, 'checks'>): boolean => {
  const ran = checks.filter((check) => check.ran);
  return ran.length > 0 && ran.every(({ found }) => found === 0);
};
