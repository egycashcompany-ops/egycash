// Doc → DTO mapping for the Administrative Affairs module (the ATM and IT mappers' precedent): ids
// and dates become strings, a reference's label is resolved by the caller at read time and handed
// in, and nothing the server owns alone — `nameKey` above all — leaves it.
import {
  cairoYmd,
  directionOf,
  fromMinorUnits,
  isBelowMin,
  scaleMinorUnits,
  sumMinorUnits,
  type AdministrationApprovalRoundDto,
  type AdministrationAvailableActionDto,
  type AdministrationCatalogItemDto,
  type AdministrationGoodsReceiptDetailDto,
  type AdministrationGoodsReceiptDto,
  type AdministrationIssuableLinesDto,
  type AdministrationIssueReturnableLinesDto,
  type AdministrationItemCardDto,
  type AdministrationItemCategoryDto,
  type AdministrationItemDto,
  type AdministrationLineUnitDto,
  type AdministrationMaterialRequestAwaitingDecisionDto,
  type AdministrationMaterialRequestDetailDto,
  type AdministrationMaterialRequestDto,
  type AdministrationOpeningBalanceDetailDto,
  type AdministrationOpeningBalanceDto,
  type AdministrationPersonDto,
  type AdministrationPolicyChainDto,
  type AdministrationPersonCopyDto,
  type AdministrationProcurementPolicyDto,
  type AdministrationPurchaseOrderAwaitingDecisionDto,
  type AdministrationPurchaseOrderAwardDto,
  type AdministrationPurchaseOrderDetailDto,
  type AdministrationPurchaseOrderDto,
  type AdministrationPurchaseOrderLineDto,
  type AdministrationPurchaseOrderRefDto,
  type AdministrationPurchaseOrderWarehouseDto,
  type AdministrationPurchaseRequestAttachmentDto,
  type AdministrationPurchaseRequestAwaitingSourcingDto,
  type AdministrationPurchaseRequestDetailDto,
  type AdministrationPurchaseRequestDto,
  type AdministrationPurchaseRequestLineRfqDto,
  type AdministrationPurchaseRequestOrderDto,
  type AdministrationQuotationBand,
  type AdministrationQuotationDto,
  type AdministrationQuotationFileDto,
  type AdministrationQuotationSupplierDto,
  type AdministrationReceivableOrderDto,
  type AdministrationReturnableLinesDto,
  type AdministrationRfqAwardDto,
  type AdministrationRfqAwardFiguresDto,
  type AdministrationRfqComparisonDto,
  type AdministrationRfqDetailDto,
  type AdministrationRfqDto,
  type AdministrationRfqPaperKind,
  type AdministrationRfqSupplierDto,
  type AdministrationStockAdjustmentAwaitingDecisionDto,
  type AdministrationStockAdjustmentDetailDto,
  type AdministrationStockAdjustmentDto,
  type AdministrationStockBalanceDto,
  type AdministrationStockIssueDetailDto,
  type AdministrationStockIssueDto,
  type AdministrationStockReturnDetailDto,
  type AdministrationStockReturnDto,
  type AdministrationStockMovementDto,
  type AdministrationSupplierDetailDto,
  type AdministrationSupplierDto,
  type AdministrationSupplierReturnDetailDto,
  type AdministrationSupplierReturnDto,
  type AdministrationWarehouseCardDto,
  type AdministrationWarehouseDto,
  type AdministrationWarehouseKeeperDto,
  type ApprovalTrailDto,
  type ApprovalWorkflowDto,
  type ScanStatus,
} from '@ecms/contracts';
import { type Types } from 'mongoose';
import { type DirectoryEmployee, type DirectoryEmployeeListing } from '../../platform/directory';
import { type AdministrationCatalogItemDoc } from './catalog/catalog-items/catalog-item.model';
import { type AdministrationItemCategoryDoc } from './catalog/item-categories/item-category.model';
import { type ItemCategoryParentNames } from './catalog/item-categories/item-category.service';
import { type AdministrationItemDoc } from './catalog/items/item.model';
import { type ItemLabels } from './catalog/items/item.service';
import { policyBandsOf } from './procurement/procurement-policy/policy-bands';
import {
  type AdministrationProcurementPolicyDoc,
  type AdministrationQuotationBandSub,
} from './procurement/procurement-policy/procurement-policy.model';
import { type ProcurementPolicyView } from './procurement/procurement-policy/procurement-policy.service';
import { sourceableQty } from './procurement/purchase-requests/purchase-request-lifecycle';
// `import type`: the order's service loads the features whose controllers load this file.
import type { OrderableOffer } from './procurement/purchase-orders/purchase-order-award';
import {
  type AdministrationPurchaseOrderDoc,
  type AdministrationPurchaseOrderLineSub,
} from './procurement/purchase-orders/purchase-order.model';
import type {
  PurchaseOrderClosing,
  PurchaseOrderRecord,
} from './procurement/purchase-orders/purchase-order.service';
import { type AdministrationPurchaseRequestDoc } from './procurement/purchase-requests/purchase-request.model';
import { isExpired } from './procurement/quotations/quotation-lifecycle';
import {
  type AdministrationQuotationDoc,
  type AdministrationQuotationFileSub,
} from './procurement/quotations/quotation.model';
import type { RfqAwardView } from './procurement/rfqs/rfq-award-reader';
import { type RfqComparison } from './procurement/rfqs/rfq-comparison';
import {
  type AdministrationRfqAwardSub,
  type AdministrationRfqDoc,
  type AdministrationRfqSupplierSub,
} from './procurement/rfqs/rfq.model';
import { type AdministrationSupplierDoc } from './procurement/suppliers/supplier.model';
import {
  type SupplierDetailFacts,
  type SupplierLabels,
} from './procurement/suppliers/supplier.service';
import type { AdministrationSupplierPartySnap } from './procurement/suppliers/supplier-snapshots';
import {
  toApprovalEntryDto,
  waitBeganAt,
  type AdministrationApprovalRoundSub,
} from './shared/approval-trail';
import { type AdministrationAttachmentSub } from './shared/file-link';
import { type AdministrationRequesterSnap } from './shared/snapshot-schemas';
import { signedCopyIsStale } from './warehouses/stock-adjustments/stock-adjustment-rules';
// `import type`: each service loads what loads this file.
import type { ReceivableOrder } from './warehouses/goods-receipts/goods-receipt-receivable';
import type { AdministrationGoodsReceiptDoc } from './warehouses/goods-receipts/goods-receipt.model';
import type { ReturnableReceipt } from './warehouses/goods-receipts/goods-receipt-returnable';
import type { GoodsReceiptRecord } from './warehouses/goods-receipts/goods-receipt.service';
import type { AdministrationMaterialRequestDoc } from './warehouses/material-requests/material-request.model';
import type { MaterialRequestRecord } from './warehouses/material-requests/material-request.service';
import type { AdministrationOpeningBalanceDoc } from './warehouses/opening-balances/opening-balance.model';
import type { OpeningBalanceRecord } from './warehouses/opening-balances/opening-balance.service';
import type { AdministrationStockAdjustmentDoc } from './warehouses/stock-adjustments/stock-adjustment.model';
import type { StockAdjustmentRecord } from './warehouses/stock-adjustments/stock-adjustment.service';
import type { IssuableRequest } from './warehouses/stock-issues/stock-issue-issuable';
import type { ReturnableIssue } from './warehouses/stock-issues/stock-issue-returnable';
import type { AdministrationStockIssueDoc } from './warehouses/stock-issues/stock-issue.model';
import type { StockIssueRecord } from './warehouses/stock-issues/stock-issue.service';
import { hasDamaged } from './warehouses/stock-returns/stock-return-rules';
import type { AdministrationStockReturnDoc } from './warehouses/stock-returns/stock-return.model';
import type { StockReturnRecord } from './warehouses/stock-returns/stock-return.service';
import type { AdministrationSupplierReturnDoc } from './warehouses/supplier-returns/supplier-return.model';
import type { SupplierReturnRecord } from './warehouses/supplier-returns/supplier-return.service';
// `import type`: the ledger's index loads the lists' controller, which loads this file, and so do the reports.
import type { CardOtherSide } from './reports/index';
import type {
  AdministrationStockMovementDoc,
  StockBalanceLabels,
  StockBalanceRow,
  StockItemCard,
  StockMovementLabels,
  StockWarehouseCard,
} from './warehouses/stock/index';
import { type AdministrationWarehouseDoc } from './warehouses/warehouses/warehouse.model';
import { type WarehouseLabels } from './warehouses/warehouses/warehouse.service';
import type {
  AdministrationWarehouseSnap,
  NamedWarehouse,
} from './warehouses/warehouses/warehouse-snapshots';

const iso = (d: Date): string => d.toISOString();
const isoOrNull = (d: Date | null): string | null => (d === null ? null : iso(d));
/** A date-only value, stored at UTC midnight, as its 'YYYY-MM-DD'. */
export const dayOrNull = (d: Date | null): string | null =>
  d === null ? null : iso(d).slice(0, 10);
const idOrNull = (id: unknown): string | null =>
  id === null || id === undefined ? null : String(id);

export const toAdministrationCatalogItemDto = (
  doc: AdministrationCatalogItemDoc,
): AdministrationCatalogItemDto => ({
  id: String(doc._id),
  kind: doc.kind,
  code: doc.code,
  name: doc.name,
  description: doc.description,
  sortOrder: doc.sortOrder,
  isActive: doc.isActive,
  version: doc.__v,
  createdAt: iso(doc.createdAt),
  updatedAt: iso(doc.updatedAt),
});

/** `parents` holds the names the caller resolved; a parent it could not name reads null. */
export const toAdministrationItemCategoryDto = (
  doc: AdministrationItemCategoryDoc,
  parents: ItemCategoryParentNames,
): AdministrationItemCategoryDto => {
  const parentId = doc.parentId === null ? null : String(doc.parentId);
  return {
    id: String(doc._id),
    code: doc.code,
    name: doc.name,
    parentId,
    parentName: parentId === null ? null : (parents.get(parentId) ?? null),
    description: doc.description,
    sortOrder: doc.sortOrder,
    isActive: doc.isActive,
    version: doc.__v,
    createdAt: iso(doc.createdAt),
    updatedAt: iso(doc.updatedAt),
  };
};

/**
 * `labels` holds the names the caller resolved (§19.4): the category's and its parent's, the
 * unit's. A reference it could not name reads null rather than failing the row. A row written
 * before the item's kind existed is a stock item (OD-14 C, absence-safe).
 */
export const toAdministrationItemDto = (
  doc: AdministrationItemDoc,
  labels: ItemLabels,
): AdministrationItemDto => {
  const categoryId = String(doc.categoryId);
  const unitId = String(doc.unitId);
  const category = labels.categories.get(categoryId) ?? null;
  return {
    id: String(doc._id),
    code: doc.code,
    barcode: doc.barcode,
    name: doc.name,
    categoryId,
    categoryName: category?.name ?? null,
    categoryParentId: category?.parentId ?? null,
    categoryParentName: category?.parentName ?? null,
    unitId,
    unitName: labels.units.get(unitId) ?? null,
    minQty: doc.minQty,
    reorderPointQty: doc.reorderPointQty,
    maxQty: doc.maxQty,
    description: doc.description,
    notes: doc.notes,
    stockTracked: doc.stockTracked ?? true,
    isActive: doc.isActive,
    version: doc.__v,
    createdAt: iso(doc.createdAt),
    updatedAt: iso(doc.updatedAt),
  };
};

/**
 * `labels` holds the names the caller resolved (§19.4): the branch's and the keeper's, read fresh
 * and never stored. A branch it could not name reads null rather than failing the row; a keeper HR
 * cannot name reads null beside the id that is still stored. `canEdit` is the server's answer for
 * this reader, which the web cannot work out itself (§19.3).
 */
export const toAdministrationWarehouseDto = (
  doc: AdministrationWarehouseDoc,
  labels: WarehouseLabels,
  canEdit: boolean,
): AdministrationWarehouseDto => {
  const branchId = String(doc.branchId);
  const keeperId = doc.responsibleEmployeeId === null ? null : String(doc.responsibleEmployeeId);
  return {
    id: String(doc._id),
    code: doc.code,
    name: doc.name,
    branchId,
    branchName: labels.branches.get(branchId) ?? null,
    type: doc.type,
    departmentId: doc.departmentId === null ? null : String(doc.departmentId),
    responsibleEmployeeId: keeperId,
    keeper: keeperId === null ? null : (labels.keepers.get(keeperId) ?? null),
    location: doc.location,
    notes: doc.notes,
    isActive: doc.isActive,
    canEdit,
    version: doc.__v,
    createdAt: iso(doc.createdAt),
    updatedAt: iso(doc.updatedAt),
  };
};

/** A directory listing as the module prints a person (§7.8): seven facts, nothing else of HR's. */
export const toAdministrationPersonDto = (
  person: DirectoryEmployeeListing,
): AdministrationPersonDto => ({
  employeeId: person.employeeId,
  code: person.code,
  fullNameAr: person.fullNameAr,
  status: person.status,
  branchId: person.branchId,
  departmentId: person.departmentId,
  jobTitleId: person.jobTitleId,
});

/** A keeper on a warehouse: who, and whether they still work here (the screen marks a leaver). */
export const toAdministrationKeeperDto = (
  employee: DirectoryEmployee,
): AdministrationWarehouseKeeperDto => ({
  employeeId: employee.employeeId,
  code: employee.code,
  fullNameAr: employee.fullNameAr,
  status: employee.status,
});

/**
 * A register row (§19.4): `labels` holds the category names the caller resolved, a category it
 * could not name reading null rather than failing the row. Its papers are the detail's alone.
 */
export const toAdministrationSupplierDto = (
  doc: AdministrationSupplierDoc,
  labels: SupplierLabels,
): AdministrationSupplierDto => ({
  id: String(doc._id),
  code: doc.code,
  name: doc.name,
  phone: doc.phone,
  email: doc.email,
  address: doc.address,
  contacts: doc.contacts.map((contact) => ({
    name: contact.name,
    role: contact.role,
    phone: contact.phone,
    email: contact.email,
  })),
  categories: doc.categoryIds.map((categoryId) => {
    const id = String(categoryId);
    return { id, name: labels.categories.get(id) ?? null };
  }),
  taxNumber: doc.taxNumber,
  commercialRegistry: doc.commercialRegistry,
  vatStatus: doc.vatStatus,
  paymentTerms: doc.paymentTerms,
  notes: doc.notes,
  isActive: doc.isActive,
  version: doc.__v,
  createdAt: iso(doc.createdAt),
  updatedAt: iso(doc.updatedAt),
});

/**
 * The record as its page reads it (§13.6 B): the row, each paper with its file's scan state read
 * at read time (null for a file gone or archived, §11.5), and the other holders of its tax number
 * — a warning, never a block (OD-11 (i)). A paper's file id stays on the server: the paper is read
 * through its own route, by `attachmentId`.
 */
export const toAdministrationSupplierDetailDto = (
  doc: AdministrationSupplierDoc,
  facts: SupplierDetailFacts,
): AdministrationSupplierDetailDto => ({
  ...toAdministrationSupplierDto(doc, facts.labels),
  attachments: doc.attachments.map((paper) => ({
    attachmentId: String(paper.attachmentId),
    categoryKey: paper.categoryKey,
    label: paper.label,
    fileName: paper.fileName,
    mime: paper.mime,
    size: paper.size,
    addedByUserId: String(paper.addedByUserId),
    addedAt: iso(paper.addedAt),
    scanStatus: facts.scanStates.get(String(paper.fileId)) ?? null,
  })),
  taxNumberMatches: facts.taxNumberMatches.map((match) => ({
    id: String(match._id),
    code: match.code,
    name: match.name,
    isActive: match.isActive,
  })),
});

/**
 * A register row (P2 plan §6.5): the request's own snapshots name its branch, department and
 * requester, so a page reads no other collection. Lists carry no trail (design §5.1.4).
 */
export const toAdministrationPurchaseRequestDto = (
  doc: AdministrationPurchaseRequestDoc,
): AdministrationPurchaseRequestDto => ({
  id: String(doc._id),
  number: doc.number,
  status: doc.status,
  orderStatus: doc.orderStatus,
  branchId: String(doc.branchId),
  branchName: doc.branch.name,
  departmentId: String(doc.departmentId),
  departmentName: doc.requester.departmentName ?? null,
  requesterUserId: String(doc.requesterUserId),
  requesterName: doc.requesterName,
  neededBy: dayOrNull(doc.neededBy),
  lineCount: doc.lines.length,
  submittedAt: isoOrNull(doc.submittedAt),
  createdAt: iso(doc.createdAt),
  version: doc.__v,
});

/**
 * A row of the awaiting-sourcing queue (P3 plan §7.7; P3.1): the request named as in the register,
 * with the lines that still have something to buy, in the request's own order, each with the RFQs
 * that cite it (P3.2) and what became of their awards (P4.4), read for the page by the service and
 * kept by line.
 */
export const toAdministrationPurchaseRequestAwaitingSourcingDto = (
  doc: AdministrationPurchaseRequestDoc,
  citations: ReadonlyMap<string, readonly AdministrationPurchaseRequestLineRfqDto[]>,
): AdministrationPurchaseRequestAwaitingSourcingDto => ({
  id: String(doc._id),
  number: doc.number,
  branchId: String(doc.branchId),
  branchName: doc.branch.name,
  departmentId: String(doc.departmentId),
  departmentName: doc.requester.departmentName ?? null,
  requesterUserId: String(doc.requesterUserId),
  requesterName: doc.requesterName,
  neededBy: dayOrNull(doc.neededBy),
  lines: doc.lines
    .filter((line) => sourceableQty(line) > 0)
    .map((line) => ({
      lineId: String(line._id),
      itemId: String(line.itemId),
      itemCode: line.itemCode,
      itemName: line.itemName,
      unitId: String(line.unitId),
      unitName: line.unitName ?? null,
      notes: line.notes,
      sourceableQty: sourceableQty(line),
      rfqs: [...(citations.get(String(line._id)) ?? [])],
    })),
});

/**
 * One file on a draft's list, its scan state read at read time (null for a file gone or archived, or
 * one this reader may not open; design §11.5). The file id stays on the server: a file is read through
 * its document's own route, by `attachmentId`.
 */
const toAttachmentDto = (
  entry: AdministrationAttachmentSub,
  scanStates: ReadonlyMap<string, ScanStatus | null>,
): AdministrationPurchaseRequestAttachmentDto => ({
  attachmentId: String(entry.attachmentId),
  categoryKey: entry.categoryKey,
  label: entry.label,
  fileName: entry.fileName,
  mime: entry.mime,
  size: entry.size,
  addedByUserId: String(entry.addedByUserId),
  addedAt: iso(entry.addedAt),
  scanStatus: scanStates.get(String(entry.fileId)) ?? null,
});

/** What a document keeps of a person beside their name, as HR had it when the document copied them. */
const personCopyOf = (person: AdministrationRequesterSnap): AdministrationPersonCopyDto => ({
  employeeCode: person.employeeCode ?? null,
  jobTitle: person.jobTitle ?? null,
  departmentId: idOrNull(person.departmentId),
  departmentName: person.departmentName ?? null,
});

/** The rounds a return archived, as stored. */
const approvalRoundsOf = ({
  approvalRounds,
}: {
  approvalRounds: readonly AdministrationApprovalRoundSub[];
}): AdministrationApprovalRoundDto[] =>
  approvalRounds.map(({ round, endedBy, at, steps }) => ({
    round,
    endedBy,
    at: iso(at),
    steps: steps.map(toApprovalEntryDto),
  }));

/**
 * The record (P2 plan §6.5): the row, the request's texts, the requester's snapshot, the lines
 * with their snapshots and counters, its files with their scan states (P2.6), the current round's
 * trail as the engine read it for this reader (P2.4), the rounds a return archived as stored, every
 * act's stamp and reason, the `orders` this reader may open (P4.4), and `actions`, the server's
 * answer for this reader of what they may do now.
 */
export const toAdministrationPurchaseRequestDetailDto = (
  doc: AdministrationPurchaseRequestDoc,
  actions: AdministrationAvailableActionDto[],
  scanStates: ReadonlyMap<string, ScanStatus | null>,
  trail: ApprovalTrailDto | null,
  orders: AdministrationPurchaseRequestOrderDto[],
): AdministrationPurchaseRequestDetailDto => ({
  ...toAdministrationPurchaseRequestDto(doc),
  justification: doc.justification,
  notes: doc.notes,
  businessDate: dayOrNull(doc.businessDate),
  requester: personCopyOf(doc.requester),
  lines: doc.lines.map((line) => ({
    lineId: String(line._id),
    itemId: String(line.itemId),
    itemCode: line.itemCode,
    itemName: line.itemName,
    unitId: String(line.unitId),
    unitName: line.unitName ?? null,
    qty: line.qty,
    orderedQty: line.orderedQty,
    cancelledQty: line.cancelledQty,
    notes: line.notes,
    stockTracked: line.stockTracked ?? null,
  })),
  attachments: doc.attachments.map((entry) => toAttachmentDto(entry, scanStates)),
  approvalTrail: trail,
  approvalRounds: approvalRoundsOf(doc),
  submittedBy: idOrNull(doc.submittedBy),
  approvedAt: isoOrNull(doc.approvedAt),
  approvedByUserId: idOrNull(doc.approvedByUserId),
  rejectedAt: isoOrNull(doc.rejectedAt),
  rejectedByUserId: idOrNull(doc.rejectedByUserId),
  returnedAt: isoOrNull(doc.returnedAt),
  returnedByUserId: idOrNull(doc.returnedByUserId),
  returnReason: doc.returnReason,
  cancelledAt: isoOrNull(doc.cancelledAt),
  cancelledByUserId: idOrNull(doc.cancelledByUserId),
  cancelReason: doc.cancelReason,
  remainderCancelledAt: isoOrNull(doc.remainderCancelledAt ?? null),
  remainderCancelledByUserId: idOrNull(doc.remainderCancelledByUserId),
  remainderCancelReason: doc.remainderCancelReason ?? null,
  closedAt: isoOrNull(doc.closedAt ?? null),
  orders,
  availableActions: actions,
});

const quotationBandOf = ({
  upToMinor,
  minimumQuotations,
}: AdministrationQuotationBandSub): AdministrationQuotationBand => ({
  upTo: upToMinor === null ? null : fromMinorUnits(upToMinor),
  minimumQuotations,
});

/** A chain as the policy's page names it: whom it serves and its desks, never who sits at them. */
const policyChainOf = ({
  department,
  branch,
  steps,
}: ApprovalWorkflowDto): AdministrationPolicyChainDto => ({
  department: department?.name ?? null,
  branch: branch?.name ?? null,
  rungs: steps.map(({ level, label }) => ({ level, label })),
});

/**
 * The procurement policy (P3 plan §6.6; P4 plan §6.4): its bands in pounds, each with the chains that
 * are switched on for its orders, and who signs the papers now.
 */
export const toAdministrationProcurementPolicyDto = ({
  policy,
  chains,
  signatories,
}: ProcurementPolicyView): AdministrationProcurementPolicyDto => ({
  quotationBands: policyBandsOf(policy).map((band) => ({
    ...quotationBandOf(band),
    approvalBand: band.approvalBand,
    chains: (chains.get(band.approvalBand) ?? [])
      .filter(({ isActive }) => isActive)
      .map(policyChainOf),
  })),
  signatories,
  version: policy.__v,
});

/** A row of the RFQ register (P3 plan §6.6), named by the RFQ's own snapshots. */
export const toAdministrationRfqDto = (doc: AdministrationRfqDoc): AdministrationRfqDto => ({
  id: String(doc._id),
  number: doc.number,
  status: doc.status,
  subject: doc.subject,
  branchId: String(doc.branchId),
  branchName: doc.branch.name,
  responseDueAt: isoOrNull(doc.responseDueAt),
  lineCount: doc.lines.length,
  supplierCount: doc.invitedSuppliers.length,
  createdAt: iso(doc.createdAt),
  issuedAt: isoOrNull(doc.issuedAt),
  version: doc.__v,
});

/** A supplier as an RFQ or a quotation copied them. */
const supplierOf = ({
  supplierId,
  code,
  name,
}: AdministrationRfqSupplierSub): AdministrationRfqSupplierDto => ({
  supplierId: String(supplierId),
  code,
  name,
});

/** The supplier of a quotation or of an order, with what its paper says of them. */
export const toAdministrationSupplierPartyDto = ({
  supplierId,
  supplier,
}: {
  supplierId: Types.ObjectId;
  supplier: AdministrationSupplierPartySnap;
}): AdministrationQuotationSupplierDto => ({
  ...supplierOf({ supplierId, ...supplier }),
  taxNumber: supplier.taxNumber,
  commercialRegistry: supplier.commercialRegistry,
  address: supplier.address,
});

/** A stored file as its document links it, with its scan state as the caller read it. */
const fileOf = (
  file: AdministrationQuotationFileSub,
  scanStatus: ScanStatus | null,
): AdministrationQuotationFileDto => ({
  fileId: String(file.fileId),
  fileName: file.fileName,
  mime: file.mime,
  size: file.size,
  uploadedAt: iso(file.uploadedAt),
  scanStatus,
});

export const toAdministrationRfqAwardDto = (
  award: AdministrationRfqAwardSub,
): AdministrationRfqAwardDto => ({
  lineId: String(award.rfqLineId),
  quotationId: String(award.quotationId),
  quotationLineId: String(award.quotationLineId),
  supplierId: String(award.supplierId),
  justification: award.justification,
});

/** What the award stored of its judgement, in pounds, or null before it. */
const awardFiguresOf = (doc: AdministrationRfqDoc): AdministrationRfqAwardFiguresDto | null => {
  const { awardedTotalMinor, currency, requiredQuotations } = doc;
  if (awardedTotalMinor === null || currency === null || requiredQuotations === null) return null;
  return {
    awardedTotal: fromMinorUnits(awardedTotalMinor),
    currency,
    requiredQuotations,
    validQuotations: doc.validQuotationIds.length,
    shortfallReason: doc.shortfallReason,
  };
};

/** What an RFQ's record says beside the RFQ, as its reader has it. */
interface RfqDetailFacts {
  /** The papers that print now. */
  papers: AdministrationRfqPaperKind[];
  /** The scan state of its signed award sheet. */
  scan: ScanStatus | null;
  /** The orders written from its award that the reader may open (P4 plan §6.7). */
  orders: AdministrationPurchaseOrderRefDto[];
}

/** The RFQ's record (P3 plan §6.6), with the `actions` of this reader, as the service judged them. */
export const toAdministrationRfqDetailDto = (
  doc: AdministrationRfqDoc,
  { papers, scan, orders }: RfqDetailFacts,
  actions: AdministrationAvailableActionDto[],
): AdministrationRfqDetailDto => ({
  ...toAdministrationRfqDto(doc),
  notes: doc.notes,
  lines: doc.lines.map((line) => ({
    lineId: String(line._id),
    itemId: String(line.itemId),
    itemCode: line.itemCode,
    itemName: line.itemName,
    unitId: String(line.unitId),
    unitName: line.unitName ?? null,
    stockTracked: line.stockTracked,
    qty: line.qty,
    notes: line.notes,
    sources: line.sources.map((source) => ({
      purchaseRequestId: String(source.purchaseRequestId),
      purchaseRequestNumber: source.purchaseRequestNumber,
      prLineId: String(source.prLineId),
      qty: source.qty,
    })),
  })),
  invitedSuppliers: doc.invitedSuppliers.map(supplierOf),
  createdByUserId: idOrNull(doc.createdBy),
  issuedByUserId: idOrNull(doc.issuedByUserId),
  biddingClosedAt: isoOrNull(doc.biddingClosedAt),
  biddingClosedByUserId: idOrNull(doc.biddingClosedByUserId),
  awards: doc.awards.map(toAdministrationRfqAwardDto),
  awardFigures: awardFiguresOf(doc),
  awardedAt: isoOrNull(doc.awardedAt),
  awardedByUserId: idOrNull(doc.awardedByUserId),
  awardSignedCopy: doc.awardSignedCopy === null ? null : fileOf(doc.awardSignedCopy, scan),
  cancelledAt: isoOrNull(doc.cancelledAt),
  cancelledByUserId: idOrNull(doc.cancelledByUserId),
  cancelReason: doc.cancelReason,
  orders,
  papers,
  availableActions: actions,
});

/**
 * A supplier's quotation (P3 plan §6.6), its money in pounds: the `scanStatus` of its file and the
 * `actions` of this reader, as the caller read them. Whether it has expired is judged on the Cairo
 * day of `now`; one settled reads as it stood on the day its RFQ ended (P3 plan §7.6).
 */
export const toAdministrationQuotationDto = (
  doc: AdministrationQuotationDoc,
  scanStatus: ScanStatus | null,
  actions: AdministrationAvailableActionDto[],
  now: Date,
): AdministrationQuotationDto => ({
  id: String(doc._id),
  rfqId: String(doc.rfqId),
  rfqNumber: doc.rfqNumber,
  branchId: String(doc.branchId),
  status: doc.status,
  supplier: toAdministrationSupplierPartyDto(doc),
  supplierQuoteRef: doc.supplierQuoteRef,
  validUntil: iso(doc.validUntil).slice(0, 10),
  expired: isExpired(doc.validUntil, cairoYmd(doc.settledAt ?? now)),
  deliveryTerms: doc.deliveryTerms,
  paymentTerms: doc.paymentTerms,
  notes: doc.notes,
  receivedAt: iso(doc.receivedAt),
  receivedByUserId: String(doc.receivedByUserId),
  currency: doc.currency,
  adjustment: fromMinorUnits(doc.adjustmentMinor),
  tax: fromMinorUnits(doc.taxMinor),
  total: fromMinorUnits(doc.totalMinor),
  lines: doc.lines.map((line) => ({
    lineId: String(line._id),
    rfqLineId: String(line.rfqLineId),
    offeredQty: line.offeredQty,
    unitPrice: fromMinorUnits(line.unitPriceMinor),
    lineTotal: fromMinorUnits(line.lineTotalMinor),
    leadTimeDays: line.leadTimeDays,
    notes: line.notes,
  })),
  quotationFile: fileOf(doc.quotationFile, scanStatus),
  withdrawnAt: isoOrNull(doc.withdrawnAt),
  withdrawnByUserId: idOrNull(doc.withdrawnByUserId),
  withdrawReason: doc.withdrawReason,
  settledAt: isoOrNull(doc.settledAt),
  version: doc.__v,
  availableActions: actions,
});

/**
 * An RFQ's offers side by side (P3 plan §7.6), in pounds. The count of valid quotations and the
 * `policy`'s bands are for an RFQ that may still be awarded, and so is `stillToBuy`, what is left to
 * buy of each line in the lines' order: both are null once it has ended, and the award then says its
 * own figures, a cancel none.
 */
export const toAdministrationRfqComparisonDto = (
  rfq: AdministrationRfqDoc,
  { quotations, lines }: RfqComparison,
  policy: AdministrationProcurementPolicyDoc | null,
  stillToBuy: readonly number[] | null,
): AdministrationRfqComparisonDto => ({
  rfqId: String(rfq._id),
  status: rfq.status,
  version: rfq.__v,
  lines: lines.map(({ line, offers }, i) => ({
    lineId: String(line._id),
    itemCode: line.itemCode,
    itemName: line.itemName,
    unitName: line.unitName ?? null,
    qty: line.qty,
    sourceableQty: stillToBuy?.[i] ?? null,
    notes: line.notes,
    offers: offers.map(({ by, offer, partial, lowest, awarded }) => ({
      quotationId: String(by.quotation._id),
      quotationLineId: String(offer._id),
      supplier: supplierOf({ supplierId: by.quotation.supplierId, ...by.quotation.supplier }),
      offeredQty: offer.offeredQty,
      unitPrice: fromMinorUnits(offer.unitPriceMinor),
      lineTotal: fromMinorUnits(offer.lineTotalMinor),
      leadTimeDays: offer.leadTimeDays,
      expired: by.expired,
      fileBlocked: by.fileBlocked,
      fileUnavailable: by.fileUnavailable,
      supplierInactive: by.supplierInactive,
      partial,
      lowest,
      awarded,
    })),
  })),
  quotations: quotations.map(({ quotation, valid }) => ({
    quotationId: String(quotation._id),
    supplier: supplierOf({ supplierId: quotation.supplierId, ...quotation.supplier }),
    supplierQuoteRef: quotation.supplierQuoteRef,
    status: quotation.status,
    valid,
    validUntil: iso(quotation.validUntil).slice(0, 10),
    deliveryTerms: quotation.deliveryTerms,
    paymentTerms: quotation.paymentTerms,
    notes: quotation.notes,
    currency: quotation.currency,
    linesTotal: fromMinorUnits(
      sumMinorUnits(quotation.lines.map(({ lineTotalMinor }) => lineTotalMinor)),
    ),
    adjustment: fromMinorUnits(quotation.adjustmentMinor),
    tax: fromMinorUnits(quotation.taxMinor),
    total: fromMinorUnits(quotation.totalMinor),
  })),
  validQuotations: policy === null ? null : quotations.filter(({ valid }) => valid === true).length,
  quotationBands: policy === null ? null : policy.quotationBands.map(quotationBandOf),
  awardFigures: awardFiguresOf(rfq),
});

// ── Purchase orders (P4 plan §6.7) ──────────────────────────────────────────

/** A row of the order register, named by the order's own snapshots, its amounts in pounds. */
export const toAdministrationPurchaseOrderDto = (
  doc: AdministrationPurchaseOrderDoc,
): AdministrationPurchaseOrderDto => ({
  id: String(doc._id),
  number: doc.number,
  status: doc.status,
  receiptStatus: doc.receiptStatus,
  supplier: supplierOf({ supplierId: doc.supplierId, ...doc.supplier }),
  rfqId: idOrNull(doc.rfqId),
  rfqNumber: doc.rfqNumber,
  currency: doc.currency,
  finalTotal: fromMinorUnits(doc.finalTotalMinor),
  expectedDeliveryAt: dayOrNull(doc.expectedDeliveryAt),
  branchId: String(doc.branchId),
  branchName: doc.branch.name,
  createdByUserId: idOrNull(doc.createdBy),
  createdAt: iso(doc.createdAt),
  issuedAt: isoOrNull(doc.issuedAt),
  version: doc.__v,
});

/** A row of what awaits a decision: the register's, with how much it buys and since when it waits. */
export const toAdministrationPurchaseOrderAwaitingDecisionDto = (
  doc: AdministrationPurchaseOrderDoc,
): AdministrationPurchaseOrderAwaitingDecisionDto => ({
  ...toAdministrationPurchaseOrderDto(doc),
  lineCount: doc.lines.length,
  waitingSince: isoOrNull(waitBeganAt(doc)),
});

/** Where a line is delivered, as the order copied it; null while a draft has not said. */
export const toAdministrationPurchaseOrderWarehouseDto = (
  warehouse: AdministrationWarehouseSnap | null,
): AdministrationPurchaseOrderWarehouseDto | null =>
  warehouse === null
    ? null
    : { code: warehouse.code, name: warehouse.name, branchName: warehouse.branchName ?? null };

/** What an order's cancelled quantities come to, at its prices (P4 plan §6.2): its totals stay. */
export const purchaseOrderCancelledTotal = (
  lines: readonly Pick<AdministrationPurchaseOrderLineSub, 'unitPriceMinor' | 'cancelledQty'>[],
): number =>
  fromMinorUnits(
    sumMinorUnits(
      lines.map(({ unitPriceMinor, cancelledQty }) =>
        scaleMinorUnits(unitPriceMinor, cancelledQty),
      ),
    ),
  );

const purchaseOrderLineOf = (
  line: AdministrationPurchaseOrderLineSub,
): AdministrationPurchaseOrderLineDto => {
  const warehouse = toAdministrationPurchaseOrderWarehouseDto(line.deliveryWarehouse);
  return {
    lineId: String(line._id),
    quotationLineId: String(line.quotationLineId),
    itemId: String(line.itemId),
    itemCode: line.itemCode,
    itemName: line.itemName,
    unitId: String(line.unitId),
    unitName: line.unitName ?? null,
    stockTracked: line.stockTracked,
    qty: line.qty,
    receivedQty: line.receivedQty,
    cancelledQty: line.cancelledQty,
    unitPrice: fromMinorUnits(line.unitPriceMinor),
    lineTotal: fromMinorUnits(line.lineTotalMinor),
    deliveryWarehouse:
      line.deliveryWarehouseId === null || warehouse === null
        ? null
        : { warehouseId: String(line.deliveryWarehouseId), ...warehouse },
    notes: line.notes,
    sources: line.sources.map((source) => ({
      purchaseRequestId: String(source.purchaseRequestId),
      purchaseRequestNumber: source.purchaseRequestNumber,
      prLineId: String(source.prLineId),
      qty: source.qty,
    })),
  };
};

/** The four amounts of an award's quotation, in pounds. */
const quotationMoneyOf = (quotation: RfqAwardView['quotations'][number]) => ({
  linesTotal: fromMinorUnits(quotation.linesTotalMinor),
  adjustment: fromMinorUnits(quotation.adjustmentMinor),
  tax: fromMinorUnits(quotation.taxMinor),
  total: fromMinorUnits(quotation.totalMinor),
});

/**
 * The order's record (P4 plan §6.7), one for whoever views orders and whoever decides them: what
 * is said beside it, of its award, of its end and of its signed copy's scan, and the current round's
 * `trail`, as they were read for this reader, and their `actions`.
 */
export const toAdministrationPurchaseOrderDetailDto = (
  doc: AdministrationPurchaseOrderDoc,
  {
    award,
    aboveQuotation,
    otherOrders,
    closedByName,
    closedRequests,
    scan,
  }: PurchaseOrderRecord & PurchaseOrderClosing & { scan: ScanStatus | null },
  trail: ApprovalTrailDto | null,
  actions: AdministrationAvailableActionDto[],
): AdministrationPurchaseOrderDetailDto => ({
  ...toAdministrationPurchaseOrderDto(doc),
  businessDate: dayOrNull(doc.businessDate),
  supplier: toAdministrationSupplierPartyDto(doc),
  deliveryTerms: doc.deliveryTerms,
  paymentTerms: doc.paymentTerms,
  notes: doc.notes,
  lines: doc.lines.map(purchaseOrderLineOf),
  netTotal: fromMinorUnits(doc.totalMinor),
  adjustment: fromMinorUnits(doc.adjustmentMinor),
  adjustmentNote: doc.adjustmentNote,
  tax: fromMinorUnits(doc.taxMinor),
  cancelledTotal: purchaseOrderCancelledTotal(doc.lines),
  expiredOfferNote: doc.expiredOfferNote,
  award:
    award === null
      ? null
      : {
          quotationId: String(award.quotation.quotationId),
          supplierQuoteRef: award.quotation.supplierQuoteRef,
          ...quotationMoneyOf(award.quotation),
          validUntil: iso(award.quotation.validUntil).slice(0, 10),
          expired: award.expired,
          awardedByUserId: idOrNull(award.award.awardedByUserId),
          shortfallReason: award.award.shortfallReason,
          justifications: award.quotation.lines.flatMap(({ itemCode, itemName, justification }) =>
            justification === null ? [] : [{ itemCode, itemName, justification }],
          ),
        },
  aboveQuotation,
  otherOrders: otherOrders.map((order) => ({
    id: String(order._id),
    number: order.number,
    status: order.status,
    supplier: supplierOf({ supplierId: order.supplierId, ...order.supplier }),
    netTotal: fromMinorUnits(order.totalMinor),
    adjustment: fromMinorUnits(order.adjustmentMinor),
    tax: fromMinorUnits(order.taxMinor),
    finalTotal: fromMinorUnits(order.finalTotalMinor),
    rejectionReason:
      order.approvalSteps.find(({ outcome }) => outcome === 'rejected')?.comment ?? null,
  })),
  approvalTrail: trail,
  approvalRounds: approvalRoundsOf(doc),
  submittedAt: isoOrNull(doc.submittedAt),
  submittedBy: idOrNull(doc.submittedBy),
  approvedAt: isoOrNull(doc.approvedAt),
  approvedByUserId: idOrNull(doc.approvedByUserId),
  rejectedAt: isoOrNull(doc.rejectedAt),
  rejectedByUserId: idOrNull(doc.rejectedByUserId),
  returnedAt: isoOrNull(doc.returnedAt),
  returnedByUserId: idOrNull(doc.returnedByUserId),
  returnReason: doc.returnReason,
  issuedByUserId: idOrNull(doc.issuedByUserId),
  signedCopy: doc.signedCopy === null ? null : fileOf(doc.signedCopy, scan),
  printCount: doc.printCount,
  lastPrintedAt: isoOrNull(doc.lastPrintedAt),
  cancelledAt: isoOrNull(doc.cancelledAt),
  cancelledByUserId: idOrNull(doc.cancelledByUserId),
  cancelReason: doc.cancelReason,
  closedAt: isoOrNull(doc.closedAt ?? null),
  closedByUserId: idOrNull(doc.closedByUserId),
  closedByName,
  closeReason: doc.closeReason ?? null,
  closedRequests,
  remainderCancelledAt: isoOrNull(doc.remainderCancelledAt),
  remainderCancelledByUserId: idOrNull(doc.remainderCancelledByUserId),
  remainderCancelReason: doc.remainderCancelReason,
  availableActions: actions,
});

/** What may be ordered of an award (P4 plan §7.8), read `at` an instant, whose Cairo day it is. */
export const toAdministrationPurchaseOrderAwardDto = ({
  award,
  offers,
  at,
}: {
  award: RfqAwardView;
  offers: readonly OrderableOffer[];
  at: Date;
}): AdministrationPurchaseOrderAwardDto => ({
  rfqId: String(award.rfqId),
  rfqNumber: award.number,
  offers: offers.map(({ quotation, takesWhole, lines }) => ({
    quotationId: String(quotation.quotationId),
    supplier: supplierOf({ supplierId: quotation.supplierId, ...quotation.supplier }),
    supplierQuoteRef: quotation.supplierQuoteRef,
    validUntil: iso(quotation.validUntil).slice(0, 10),
    expired: isExpired(quotation.validUntil, cairoYmd(at)),
    deliveryTerms: quotation.deliveryTerms,
    paymentTerms: quotation.paymentTerms,
    notes: quotation.notes,
    ...quotationMoneyOf(quotation),
    takesWhole,
    lines: lines.map(({ line, orderedQty, orderableQty, sources }) => ({
      quotationLineId: String(line.quotationLineId),
      itemId: String(line.itemId),
      itemCode: line.itemCode,
      itemName: line.itemName,
      unitId: String(line.unitId),
      unitName: line.unitName,
      stockTracked: line.stockTracked,
      offeredQty: line.offeredQty,
      unitPrice: fromMinorUnits(line.unitPriceMinor),
      orderedQty,
      orderableQty,
      justification: line.justification,
      sources: sources.map(({ source, found, openQty, defaultQty }) => ({
        purchaseRequestId: String(source.purchaseRequestId),
        purchaseRequestNumber: found?.number ?? source.purchaseRequestNumber,
        prLineId: String(source.prLineId),
        qty: source.qty,
        requesterName: found?.requesterName ?? null,
        branchName: found?.branchName ?? null,
        openQty,
        defaultQty,
      })),
    })),
  })),
});

// ── The stock (P5 plan §6.12) ───────────────────────────────────────────────

/** What one store holds of one item, both named as they are now. */
export const toAdministrationStockBalanceDto = (
  row: StockBalanceRow,
  { units, onOrder }: StockBalanceLabels,
): AdministrationStockBalanceDto => ({
  warehouseId: String(row.warehouseId),
  warehouseCode: row.warehouse.code,
  warehouseName: row.warehouse.name,
  itemId: String(row.itemId),
  itemCode: row.item.code,
  itemName: row.item.name,
  unitName: units.get(String(row.item.unitId)) ?? null,
  onHandQty: row.onHandQty,
  minQty: row.item.minQty,
  belowMin: isBelowMin(row.onHandQty, row.item.minQty),
  lastMovementAt: iso(row.lastMovementAt),
  onOrderQty: onOrder(row),
});

/** What the movements' list and an item's card both say of a movement. */
const movementOf = (
  doc: StockItemCard['rows'][number] | AdministrationStockMovementDoc,
  { stores, opens }: Pick<StockMovementLabels, 'stores' | 'opens'>,
) => {
  const store = stores.get(String(doc.warehouseId))?.snap;
  return {
    id: String(doc._id),
    at: iso(doc.at),
    warehouseId: String(doc.warehouseId),
    warehouseCode: store?.code ?? null,
    warehouseName: store?.name ?? null,
    kind: doc.kind,
    direction: doc.direction,
    qty: doc.qty,
    document: {
      kind: doc.source.docType,
      id: String(doc.source.docId),
      number: doc.source.docNumber,
      opens: opens(doc),
    },
    reasonCode: doc.reasonCode,
    reason: doc.reason,
  };
};

/** A movement as its list shows it: its cost held back from whoever may not see it. */
export const toAdministrationStockMovementDto = (
  doc: AdministrationStockMovementDoc,
  { stores, items, opens, showsCosts }: StockMovementLabels,
): AdministrationStockMovementDto => {
  const item = items.get(String(doc.itemId))?.snap;
  return {
    ...movementOf(doc, { stores, opens }),
    itemId: String(doc.itemId),
    itemCode: item?.itemCode ?? null,
    itemName: item?.itemName ?? null,
    unitName: item?.unitName ?? null,
    byUserId: String(doc.byUserId),
    unitCost: showsCosts && doc.unitCostMinor !== null ? fromMinorUnits(doc.unitCostMinor) : null,
    currency: showsCosts ? doc.currency : null,
  };
};

/** The store that a card is of, as it is called now. */
const cardWarehouseOf = ({
  warehouseId,
  snap,
}: NamedWarehouse): AdministrationWarehouseCardDto['warehouse'] => ({
  id: String(warehouseId),
  code: snap.code,
  name: snap.name,
  branchName: snap.branchName,
});

/** An item's card, on the days it was asked for, its figures the whole range's. It says no cost (§9.3). */
export const toAdministrationItemCardDto = (
  { item, warehouse, openingQty, closingQty, rows, stores, opens }: StockItemCard,
  { suppliers, departments }: CardOtherSide,
  { from, to }: { from?: string | undefined; to?: string | undefined },
): AdministrationItemCardDto => ({
  item: {
    id: item.id,
    code: item.snap.itemCode,
    name: item.snap.itemName,
    unitName: item.snap.unitName,
  },
  warehouse: warehouse === null ? null : cardWarehouseOf(warehouse),
  from: from ?? null,
  to: to ?? null,
  openingQty,
  closingQty,
  rows: rows.map((row) => {
    const document = String(row.source.docId);
    const of = suppliers.get(document);
    return {
      ...movementOf(row, { stores, opens }),
      supplier: of === undefined ? null : supplierOf({ supplierId: of.supplierId, ...of.supplier }),
      department: departments.get(document) ?? null,
      balanceAfter: row.after,
    };
  }),
});

/** A store's card, on the days it was asked for: what each item of it did. */
export const toAdministrationWarehouseCardDto = (
  { warehouse, rows, categories, units }: StockWarehouseCard,
  { from, to }: { from: string; to: string },
): AdministrationWarehouseCardDto => ({
  warehouse: cardWarehouseOf(warehouse),
  from,
  to,
  rows: rows.map(({ itemId, item, openingQty, inQty, outQty, byKind, closingQty }) => ({
    itemId: String(itemId),
    itemCode: item.code,
    itemName: item.name,
    categoryName: categories.get(String(item.categoryId))?.name ?? null,
    unitName: units.get(String(item.unitId)) ?? null,
    openingQty,
    inQty,
    outQty,
    byKind,
    closingQty,
  })),
});

// ── Opening balances (P5 plan §6.12) ────────────────────────────────────────

/** A row of the openings' register, its store as the opening last copied it. */
export const toAdministrationOpeningBalanceDto = (
  doc: AdministrationOpeningBalanceDoc,
): AdministrationOpeningBalanceDto => ({
  id: String(doc._id),
  number: doc.number,
  status: doc.status,
  warehouse: {
    warehouseId: String(doc.warehouseId),
    code: doc.warehouse.code,
    name: doc.warehouse.name,
    branchName: doc.warehouse.branchName ?? null,
  },
  branchId: String(doc.branchId),
  branchName: doc.branch.name,
  asOfDate: iso(doc.asOfDate).slice(0, 10),
  lineCount: doc.lines.length,
  postedAt: isoOrNull(doc.postedAt),
  createdByUserId: idOrNull(doc.createdBy),
  createdAt: iso(doc.createdAt),
  version: doc.__v,
});

/** The unit an item is counted in now, where a line of it is written in another; null where it is not. */
const unitSince = (
  line: { itemId: unknown; unitId: unknown },
  units: ReadonlyMap<string, AdministrationLineUnitDto> | null,
): AdministrationLineUnitDto | null => {
  const now = units?.get(String(line.itemId));
  return now === undefined || now.unitId === String(line.unitId) ? null : now;
};

/**
 * The record: the row, its lines, each of a draft with the unit its item is counted in now, where the
 * line's is another, whoever prepared it, its evidence with its scan states, every act's stamp, and
 * `actions`, the server's answer for this reader of what they may do now. A cost is null for a reader it
 * is held back from, whom `showsCosts` tells.
 */
export const toAdministrationOpeningBalanceDetailDto = (
  doc: AdministrationOpeningBalanceDoc,
  {
    showsCosts,
    preparers,
    units,
    scanStates,
  }: OpeningBalanceRecord & { scanStates: ReadonlyMap<string, ScanStatus | null> },
  actions: AdministrationAvailableActionDto[],
): AdministrationOpeningBalanceDetailDto => ({
  ...toAdministrationOpeningBalanceDto(doc),
  businessDate: dayOrNull(doc.businessDate),
  currency: doc.currency,
  notes: doc.notes,
  lines: doc.lines.map((line) => ({
    lineId: String(line._id),
    itemId: String(line.itemId),
    itemCode: line.itemCode,
    itemName: line.itemName,
    unitId: String(line.unitId),
    unitName: line.unitName ?? null,
    qty: line.qty,
    unitCost: showsCosts && line.unitCostMinor !== null ? fromMinorUnits(line.unitCostMinor) : null,
    notes: line.notes,
    unitNow: unitSince(line, units),
  })),
  showsCosts,
  preparedBy: preparers,
  attachments: doc.attachments.map((entry) => toAttachmentDto(entry, scanStates)),
  postedByUserId: idOrNull(doc.postedByUserId),
  cancelledAt: isoOrNull(doc.cancelledAt),
  cancelledByUserId: idOrNull(doc.cancelledByUserId),
  availableActions: actions,
});

// ── Goods receipts (P5 plan §6.12) ──────────────────────────────────────────

/** A row of the receipts' register, its store as the receipt last copied it. It says no price. */
export const toAdministrationGoodsReceiptDto = (
  doc: AdministrationGoodsReceiptDoc,
): AdministrationGoodsReceiptDto => ({
  id: String(doc._id),
  number: doc.number,
  status: doc.status,
  warehouse: {
    warehouseId: String(doc.warehouseId),
    code: doc.warehouse.code,
    name: doc.warehouse.name,
    branchName: doc.warehouse.branchName ?? null,
  },
  branchId: String(doc.branchId),
  branchName: doc.branch.name,
  purchaseOrderId: String(doc.purchaseOrderId),
  purchaseOrderNumber: doc.purchaseOrderNumber,
  supplier: supplierOf({ supplierId: doc.supplierId, ...doc.supplier }),
  deliveryNoteNo: doc.deliveryNoteNo,
  lineCount: doc.lines.length,
  hasRejected: doc.lines.some(({ rejectedQty }) => rejectedQty > 0),
  postedAt: isoOrNull(doc.postedAt),
  createdByUserId: idOrNull(doc.createdBy),
  createdAt: iso(doc.createdAt),
  version: doc.__v,
});

/**
 * The record: the row, its lines, each of a draft with what is to come of the order's line now, the
 * unit its item is counted in now, where the order's is another, and whether a store keeps it now, and
 * each of a posted receipt with what went back of it and what is left to return, what its order says,
 * what else is in draft and what else came under the same note's number, its posted returns, its files
 * and its signed copy with their scan states, every act's stamp, and `actions`, the server's answer for
 * this reader of what they may do now. The prices and their currency are null together to whoever may
 * not see them, and to everybody until it is posted (§9.3).
 */
export const toAdministrationGoodsReceiptDetailDto = (
  doc: AdministrationGoodsReceiptDoc,
  {
    order,
    units,
    stockTracked,
    otherDrafts,
    sameNoteReceipts,
    returnable,
    returns,
    showsPrices,
    scanStates,
    signedCopyScan,
  }: GoodsReceiptRecord & {
    scanStates: ReadonlyMap<string, ScanStatus | null>;
    signedCopyScan: ScanStatus | null;
  },
  actions: AdministrationAvailableActionDto[],
): AdministrationGoodsReceiptDetailDto => ({
  ...toAdministrationGoodsReceiptDto(doc),
  businessDate: dayOrNull(doc.businessDate),
  notes: doc.notes,
  currency: showsPrices ? doc.currency : null,
  lines: doc.lines.map((line) => ({
    lineId: String(line._id),
    poLineId: String(line.poLineId),
    itemId: String(line.itemId),
    itemCode: line.itemCode,
    itemName: line.itemName,
    unitId: String(line.unitId),
    unitName: line.unitName ?? null,
    deliveredQty: line.qty,
    acceptedQty: line.acceptedQty,
    rejectedQty: line.rejectedQty,
    reasonCode: line.reasonCode,
    reason: line.reason,
    notes: line.notes,
    toComeQty: order?.toCome.get(String(line.poLineId)) ?? null,
    unitNow: unitSince(line, units),
    stockTracked: stockTracked?.get(String(line.itemId)) ?? null,
    movedStock: line.movedStock,
    returnedQty: returnable === null ? null : line.returnedQty,
    returnableQty: returnable?.get(String(line._id)) ?? null,
    unitPrice: showsPrices ? fromMinorUnits(line.unitPriceMinor) : null,
    lineValue: showsPrices
      ? fromMinorUnits(scaleMinorUnits(line.unitPriceMinor, line.acceptedQty))
      : null,
  })),
  purchaseOrderStatus: order?.status ?? null,
  expectedDeliveryAt: dayOrNull(order?.expectedDeliveryAt ?? null),
  mayPost: order?.mayPost ?? null,
  otherDrafts,
  sameNoteReceipts,
  returns,
  attachments: doc.attachments.map((entry) => toAttachmentDto(entry, scanStates)),
  signedCopy: doc.signedCopy === null ? null : fileOf(doc.signedCopy, signedCopyScan),
  printCount: doc.printCount,
  lastPrintedAt: isoOrNull(doc.lastPrintedAt),
  postedByUserId: idOrNull(doc.postedByUserId),
  cancelledAt: isoOrNull(doc.cancelledAt),
  cancelledByUserId: idOrNull(doc.cancelledByUserId),
  availableActions: actions,
});

/** What one order still brings to one store, both named as the order names them. It says no price. */
export const toAdministrationReceivableOrderDto = (
  due: ReceivableOrder,
): AdministrationReceivableOrderDto => ({
  purchaseOrderId: String(due.purchaseOrderId),
  purchaseOrderNumber: due.number,
  supplier: supplierOf({ supplierId: due.supplierId, ...due.supplier }),
  expectedDeliveryAt: dayOrNull(due.expectedDeliveryAt),
  isLate: due.isLate,
  warehouse: {
    warehouseId: String(due.warehouseId),
    code: due.warehouse.code,
    name: due.warehouse.name,
    branchName: due.warehouse.branchName ?? null,
  },
  branchId: String(due.branchId),
  lines: due.lines.map((line) => ({
    poLineId: String(line.poLineId),
    itemId: String(line.itemId),
    itemCode: line.itemCode,
    itemName: line.itemName,
    unitId: String(line.unitId),
    unitName: line.unitName ?? null,
    orderedQty: line.qty,
    receivedQty: line.receivedQty,
    cancelledQty: line.cancelledQty,
    toComeQty: line.toCome,
  })),
  drafts: due.drafts,
  mayPost: due.mayPost,
});

/** What a return of one posted receipt starts from, each line as the receipt names it. It says no price. */
export const toAdministrationReturnableLinesDto = ({
  goodsReceiptId,
  number,
  outcome,
  lines,
}: ReturnableReceipt): AdministrationReturnableLinesDto => ({
  goodsReceiptId: String(goodsReceiptId),
  goodsReceiptNumber: number,
  outcome,
  lines: lines.map((line) => ({
    grnLineId: String(line._id),
    itemId: String(line.itemId),
    itemCode: line.itemCode,
    itemName: line.itemName,
    unitId: String(line.unitId),
    unitName: line.unitName ?? null,
    returnableQty: line.returnable,
  })),
});

// ── Supplier returns (P5 plan §6.12) ────────────────────────────────────────

/** A row of the returns' register, its store as the return last copied it. It says no price. */
export const toAdministrationSupplierReturnDto = (
  doc: AdministrationSupplierReturnDoc,
): AdministrationSupplierReturnDto => ({
  id: String(doc._id),
  number: doc.number,
  status: doc.status,
  warehouse: {
    warehouseId: String(doc.warehouseId),
    code: doc.warehouse.code,
    name: doc.warehouse.name,
    branchName: doc.warehouse.branchName ?? null,
  },
  branchId: String(doc.branchId),
  branchName: doc.branch.name,
  goodsReceiptId: String(doc.goodsReceiptId),
  goodsReceiptNumber: doc.goodsReceiptNumber,
  supplier: supplierOf({ supplierId: doc.supplierId, ...doc.supplier }),
  reasons: [...new Set(doc.lines.map(({ reasonCode }) => reasonCode))],
  lineCount: doc.lines.length,
  postedAt: isoOrNull(doc.postedAt),
  createdByUserId: idOrNull(doc.createdBy),
  createdAt: iso(doc.createdAt),
  version: doc.__v,
});

/**
 * The record: the row, its order, its lines, each of a draft with what is left to return of the receipt's
 * line now, whether the order got the quantity back, its files and its signed copy with their scan states,
 * every act's stamp, and `actions`, the server's answer for this reader of what they may do now. The prices
 * and their currency are null together to whoever may not see them, and to everybody until it is posted
 * (§9.3).
 */
export const toAdministrationSupplierReturnDetailDto = (
  doc: AdministrationSupplierReturnDoc,
  {
    returnable,
    showsPrices,
    scanStates,
    signedCopyScan,
  }: SupplierReturnRecord & {
    scanStates: ReadonlyMap<string, ScanStatus | null>;
    signedCopyScan: ScanStatus | null;
  },
  actions: AdministrationAvailableActionDto[],
): AdministrationSupplierReturnDetailDto => ({
  ...toAdministrationSupplierReturnDto(doc),
  businessDate: dayOrNull(doc.businessDate),
  notes: doc.notes,
  purchaseOrderId: String(doc.purchaseOrderId),
  purchaseOrderNumber: doc.purchaseOrderNumber,
  gaveBack: doc.gaveBack,
  currency: showsPrices ? doc.currency : null,
  lines: doc.lines.map((line) => ({
    lineId: String(line._id),
    grnLineId: String(line.grnLineId),
    poLineId: String(line.poLineId),
    itemId: String(line.itemId),
    itemCode: line.itemCode,
    itemName: line.itemName,
    unitId: String(line.unitId),
    unitName: line.unitName ?? null,
    qty: line.qty,
    reasonCode: line.reasonCode,
    reason: line.reason,
    notes: line.notes,
    movedStock: line.movedStock,
    returnableQty: returnable?.get(String(line.grnLineId)) ?? null,
    unitPrice: showsPrices ? fromMinorUnits(line.unitPriceMinor) : null,
    lineValue: showsPrices ? fromMinorUnits(scaleMinorUnits(line.unitPriceMinor, line.qty)) : null,
  })),
  attachments: doc.attachments.map((entry) => toAttachmentDto(entry, scanStates)),
  signedCopy: doc.signedCopy === null ? null : fileOf(doc.signedCopy, signedCopyScan),
  postedByUserId: idOrNull(doc.postedByUserId),
  cancelledAt: isoOrNull(doc.cancelledAt),
  cancelledByUserId: idOrNull(doc.cancelledByUserId),
  availableActions: actions,
});

// ── Stock adjustments (P5 plan §6.12) ───────────────────────────────────────

/** A row of the adjustments' register, its store as the adjustment last copied it. */
export const toAdministrationStockAdjustmentDto = (
  doc: AdministrationStockAdjustmentDoc,
): AdministrationStockAdjustmentDto => ({
  id: String(doc._id),
  number: doc.number,
  status: doc.status,
  warehouse: {
    warehouseId: String(doc.warehouseId),
    code: doc.warehouse.code,
    name: doc.warehouse.name,
    branchName: doc.warehouse.branchName ?? null,
  },
  branchId: String(doc.branchId),
  branchName: doc.branch.name,
  lineCount: doc.lines.length,
  createdByUserId: idOrNull(doc.createdBy),
  createdAt: iso(doc.createdAt),
  version: doc.__v,
});

/** A row of what awaits a decision: the register's, with since when it waits. */
export const toAdministrationStockAdjustmentAwaitingDecisionDto = (
  doc: AdministrationStockAdjustmentDoc,
): AdministrationStockAdjustmentAwaitingDecisionDto => ({
  ...toAdministrationStockAdjustmentDto(doc),
  waitingSince: isoOrNull(waitBeganAt(doc)),
});

/**
 * The record: the row, its lines, each until the adjustment ends with the unit its item is counted in now,
 * where the line's is another, and with what the store holds of it, where the line takes stock out, its
 * evidence and its signed copy with their scan states, the current round's `trail` as the engine read it
 * for this reader, the rounds a return archived as stored, every act's stamp, and `actions`, the server's
 * answer for this reader of what they may do now.
 */
export const toAdministrationStockAdjustmentDetailDto = (
  doc: AdministrationStockAdjustmentDoc,
  {
    onHand,
    units,
    scanStates,
    signedCopyScan,
  }: StockAdjustmentRecord & {
    scanStates: ReadonlyMap<string, ScanStatus | null>;
    signedCopyScan: ScanStatus | null;
  },
  trail: ApprovalTrailDto | null,
  actions: AdministrationAvailableActionDto[],
): AdministrationStockAdjustmentDetailDto => ({
  ...toAdministrationStockAdjustmentDto(doc),
  businessDate: dayOrNull(doc.businessDate),
  notes: doc.notes,
  lines: doc.lines.map((line) => ({
    lineId: String(line._id),
    kind: line.kind,
    itemId: String(line.itemId),
    itemCode: line.itemCode,
    itemName: line.itemName,
    unitId: String(line.unitId),
    unitName: line.unitName ?? null,
    qty: line.qty,
    reasonCode: line.reasonCode,
    reason: line.reason,
    notes: line.notes,
    unitNow: unitSince(line, units),
    onHandQty:
      onHand !== null && directionOf(line.kind, 'onHand') === 'out'
        ? (onHand.get(String(line.itemId)) ?? 0)
        : null,
  })),
  attachments: doc.attachments.map((entry) => toAttachmentDto(entry, scanStates)),
  approvalTrail: trail,
  approvalRounds: approvalRoundsOf(doc),
  submittedAt: isoOrNull(doc.submittedAt),
  submittedBy: idOrNull(doc.submittedBy),
  postedAt: isoOrNull(doc.postedAt),
  postedByUserId: idOrNull(doc.postedByUserId),
  rejectedAt: isoOrNull(doc.rejectedAt),
  rejectedByUserId: idOrNull(doc.rejectedByUserId),
  returnedAt: isoOrNull(doc.returnedAt),
  returnedByUserId: idOrNull(doc.returnedByUserId),
  returnReason: doc.returnReason,
  signedCopy: doc.signedCopy === null ? null : fileOf(doc.signedCopy, signedCopyScan),
  signedCopyStale: signedCopyIsStale(doc),
  cancelledAt: isoOrNull(doc.cancelledAt),
  cancelledByUserId: idOrNull(doc.cancelledByUserId),
  cancelReason: doc.cancelReason,
  availableActions: actions,
});

// ── Material requests (P6 plan §6.6) ────────────────────────────────────────

/** A row of the register, the store as the request last copied it, in the request's own branch. */
export const toAdministrationMaterialRequestDto = (
  doc: AdministrationMaterialRequestDoc,
): AdministrationMaterialRequestDto => ({
  id: String(doc._id),
  number: doc.number,
  status: doc.status,
  issueStatus: doc.issueStatus,
  warehouse: {
    warehouseId: String(doc.warehouseId),
    code: doc.warehouse.code,
    name: doc.warehouse.name,
    branchName: doc.branch.name,
  },
  branchId: String(doc.branchId),
  branchName: doc.branch.name,
  departmentId: String(doc.departmentId),
  departmentName: doc.requester.departmentName ?? null,
  requesterUserId: String(doc.requesterUserId),
  requesterName: doc.requesterName,
  lineCount: doc.lines.length,
  submittedAt: isoOrNull(doc.submittedAt),
  createdAt: iso(doc.createdAt),
  version: doc.__v,
});

/** A row of what awaits a decision: the register's, with since when it waits. */
export const toAdministrationMaterialRequestAwaitingDecisionDto = (
  doc: AdministrationMaterialRequestDoc,
): AdministrationMaterialRequestAwaitingDecisionDto => ({
  ...toAdministrationMaterialRequestDto(doc),
  waitingSince: isoOrNull(waitBeganAt(doc)),
});

/**
 * The record: the row, the request's note, its requester as HR had them, its lines, each of a draft with
 * the unit its item is counted in now, where the line's is another, and whether the item has retired since,
 * its files with their scan states, the current round's `trail` as the engine read it for this reader, the
 * rounds a return archived, every act's stamp, and `actions`, the server's answer for this reader of what
 * they may do now.
 */
export const toAdministrationMaterialRequestDetailDto = (
  doc: AdministrationMaterialRequestDoc,
  {
    units,
    retired,
    scanStates,
    trail,
  }: MaterialRequestRecord & {
    scanStates: ReadonlyMap<string, ScanStatus | null>;
    trail: ApprovalTrailDto | null;
  },
  actions: AdministrationAvailableActionDto[],
): AdministrationMaterialRequestDetailDto => ({
  ...toAdministrationMaterialRequestDto(doc),
  notes: doc.notes,
  businessDate: dayOrNull(doc.businessDate),
  requester: personCopyOf(doc.requester),
  lines: doc.lines.map((line) => ({
    lineId: String(line._id),
    itemId: String(line.itemId),
    itemCode: line.itemCode,
    itemName: line.itemName,
    unitId: String(line.unitId),
    unitName: line.unitName ?? null,
    qty: line.qty,
    issuedQty: line.issuedQty,
    cancelledQty: line.cancelledQty,
    notes: line.notes,
    unitNow: unitSince(line, units),
    itemInactive: retired?.has(String(line.itemId)) ?? false,
  })),
  attachments: doc.attachments.map((entry) => toAttachmentDto(entry, scanStates)),
  approvalTrail: trail,
  approvalRounds: approvalRoundsOf(doc),
  submittedBy: idOrNull(doc.submittedBy),
  approvedAt: isoOrNull(doc.approvedAt),
  approvedByUserId: idOrNull(doc.approvedByUserId),
  rejectedAt: isoOrNull(doc.rejectedAt),
  rejectedByUserId: idOrNull(doc.rejectedByUserId),
  returnedAt: isoOrNull(doc.returnedAt),
  returnedByUserId: idOrNull(doc.returnedByUserId),
  returnReason: doc.returnReason,
  cancelledAt: isoOrNull(doc.cancelledAt),
  cancelledByUserId: idOrNull(doc.cancelledByUserId),
  cancelReason: doc.cancelReason,
  remainderCancelledAt: isoOrNull(doc.remainderCancelledAt),
  remainderCancelledByUserId: idOrNull(doc.remainderCancelledByUserId),
  remainderCancelReason: doc.remainderCancelReason,
  remainderCancelledAs: doc.remainderCancelledAs,
  closedAt: isoOrNull(doc.closedAt),
  availableActions: actions,
});

// ── Stock issues (P6 plan §6.6) ─────────────────────────────────────────────

/** A row of the issues' register, its store as the issue last copied it. */
export const toAdministrationStockIssueDto = (
  doc: AdministrationStockIssueDoc,
): AdministrationStockIssueDto => ({
  id: String(doc._id),
  number: doc.number,
  status: doc.status,
  warehouse: {
    warehouseId: String(doc.warehouseId),
    code: doc.warehouse.code,
    name: doc.warehouse.name,
    branchName: doc.warehouse.branchName ?? null,
  },
  branchId: String(doc.branchId),
  branchName: doc.branch.name,
  materialRequestId: String(doc.materialRequestId),
  materialRequestNumber: doc.materialRequestNumber,
  departmentId: String(doc.department.departmentId),
  departmentName: doc.department.departmentName ?? null,
  recipientEmployeeId: String(doc.recipientEmployeeId),
  recipientName: doc.recipientName,
  lineCount: doc.lines.length,
  postedAt: isoOrNull(doc.postedAt),
  createdByUserId: idOrNull(doc.createdBy),
  createdAt: iso(doc.createdAt),
  version: doc.__v,
});

/**
 * The record: the row, its recipient as HR had them, its lines, each of a draft with what is left of the
 * request's line now, what the store holds of its item, where this reader may edit it, and the unit its item
 * is counted in now, where the line's is another, and each of a posted one with what came back of it and what
 * still may; whether its request takes it, the other drafts of that request, the returns posted of it, its
 * signed copy with its scan state, its prints, every act's stamp, and `actions`, the server's answer for this
 * reader of what they may do now.
 */
export const toAdministrationStockIssueDetailDto = (
  doc: AdministrationStockIssueDoc,
  {
    issuable,
    left,
    onHand,
    units,
    otherDrafts,
    returnable,
    returns,
    signedCopyScan,
  }: StockIssueRecord & { signedCopyScan: ScanStatus | null },
  actions: AdministrationAvailableActionDto[],
): AdministrationStockIssueDetailDto => ({
  ...toAdministrationStockIssueDto(doc),
  businessDate: dayOrNull(doc.businessDate),
  notes: doc.notes,
  recipient: personCopyOf(doc.recipient),
  lines: doc.lines.map((line) => ({
    lineId: String(line._id),
    mrLineId: String(line.mrLineId),
    itemId: String(line.itemId),
    itemCode: line.itemCode,
    itemName: line.itemName,
    unitId: String(line.unitId),
    unitName: line.unitName ?? null,
    qty: line.qty,
    notes: line.notes,
    returnedQty: returnable === null ? null : line.returnedQty,
    returnableQty: returnable?.get(String(line._id)) ?? null,
    // A line that the request no longer has, or an item with no row in the store, is none.
    leftQty: left === null ? null : (left.get(String(line.mrLineId)) ?? 0),
    onHandQty: onHand === null ? null : (onHand.get(String(line.itemId)) ?? 0),
    unitNow: unitSince(line, units),
  })),
  issuable,
  otherDrafts,
  returns,
  signedCopy: doc.signedCopy === null ? null : fileOf(doc.signedCopy, signedCopyScan),
  printCount: doc.printCount,
  lastPrintedAt: isoOrNull(doc.lastPrintedAt),
  postedByUserId: idOrNull(doc.postedByUserId),
  cancelledAt: isoOrNull(doc.cancelledAt),
  cancelledByUserId: idOrNull(doc.cancelledByUserId),
  availableActions: actions,
});

/** What an issue of one request starts from, its store and each line as the request names them. */
export const toAdministrationIssuableLinesDto = ({
  request,
  requester,
  lines,
  drafts,
}: IssuableRequest): AdministrationIssuableLinesDto => ({
  materialRequestId: String(request._id),
  materialRequestNumber: request.number,
  departmentName: request.requester.departmentName ?? null,
  warehouse: {
    warehouseId: String(request.warehouseId),
    code: request.warehouse.code,
    name: request.warehouse.name,
    branchName: request.branch.name,
  },
  branchId: String(request.branchId),
  requester,
  lines: lines.map(({ line, leftQty, onHandQty }) => ({
    mrLineId: String(line._id),
    itemId: String(line.itemId),
    itemCode: line.itemCode,
    itemName: line.itemName,
    unitId: String(line.unitId),
    unitName: line.unitName ?? null,
    qty: line.qty,
    issuedQty: line.issuedQty,
    cancelledQty: line.cancelledQty,
    leftQty,
    onHandQty,
    notes: line.notes,
  })),
  drafts,
});

/** What a return of one posted issue starts from, its store and each line as the issue names them. */
export const toAdministrationIssueReturnableLinesDto = ({
  issue,
  number,
  lines,
}: ReturnableIssue): AdministrationIssueReturnableLinesDto => ({
  stockIssueId: String(issue._id),
  stockIssueNumber: number,
  departmentName: issue.department.departmentName ?? null,
  warehouse: {
    warehouseId: String(issue.warehouseId),
    code: issue.warehouse.code,
    name: issue.warehouse.name,
    branchName: issue.warehouse.branchName ?? null,
  },
  recipient: { employeeId: String(issue.recipientEmployeeId), name: issue.recipientName },
  lines: lines.map(({ line, returnable }) => ({
    issueLineId: String(line._id),
    itemId: String(line.itemId),
    itemCode: line.itemCode,
    itemName: line.itemName,
    unitId: String(line.unitId),
    unitName: line.unitName ?? null,
    issuedQty: line.qty,
    returnedQty: line.returnedQty,
    returnableQty: returnable,
  })),
});

// ── Stock returns (P6 plan §6.6) ────────────────────────────────────────────

/** A row of the returns' register, its store as the return last copied it. */
export const toAdministrationStockReturnDto = (
  doc: AdministrationStockReturnDoc,
): AdministrationStockReturnDto => ({
  id: String(doc._id),
  number: doc.number,
  status: doc.status,
  warehouse: {
    warehouseId: String(doc.warehouseId),
    code: doc.warehouse.code,
    name: doc.warehouse.name,
    branchName: doc.warehouse.branchName ?? null,
  },
  branchId: String(doc.branchId),
  branchName: doc.branch.name,
  stockIssueId: String(doc.stockIssueId),
  stockIssueNumber: doc.stockIssueNumber,
  departmentId: String(doc.department.departmentId),
  departmentName: doc.department.departmentName ?? null,
  returnedByEmployeeId: String(doc.returnedByEmployeeId),
  returnedByName: doc.returnedByName,
  hasDamaged: hasDamaged(doc.lines),
  lineCount: doc.lines.length,
  postedAt: isoOrNull(doc.postedAt),
  createdByUserId: idOrNull(doc.createdBy),
  createdAt: iso(doc.createdAt),
  version: doc.__v,
});

/**
 * The record: the row, whoever handed the goods back as HR had them, its lines, each of a draft with what may
 * still come back of the issue's line now and the unit its item is counted in now, where the line's is another;
 * its evidence and its signed copy with their scan states, every act's stamp, and `actions`, the server's
 * answer for this reader of what they may do now.
 */
export const toAdministrationStockReturnDetailDto = (
  doc: AdministrationStockReturnDoc,
  {
    returnable,
    units,
    scanStates,
    signedCopyScan,
  }: StockReturnRecord & {
    scanStates: ReadonlyMap<string, ScanStatus | null>;
    signedCopyScan: ScanStatus | null;
  },
  actions: AdministrationAvailableActionDto[],
): AdministrationStockReturnDetailDto => ({
  ...toAdministrationStockReturnDto(doc),
  businessDate: dayOrNull(doc.businessDate),
  notes: doc.notes,
  returnedBy: personCopyOf(doc.returnedBy),
  lines: doc.lines.map((line) => ({
    lineId: String(line._id),
    issueLineId: String(line.issueLineId),
    itemId: String(line.itemId),
    itemCode: line.itemCode,
    itemName: line.itemName,
    unitId: String(line.unitId),
    unitName: line.unitName ?? null,
    qty: line.qty,
    condition: line.condition,
    reasonCode: line.reasonCode,
    reason: line.reason,
    notes: line.notes,
    returnableQty: returnable === null ? null : (returnable.get(String(line.issueLineId)) ?? 0),
    unitNow: unitSince(line, units),
  })),
  attachments: doc.attachments.map((entry) => toAttachmentDto(entry, scanStates)),
  signedCopy: doc.signedCopy === null ? null : fileOf(doc.signedCopy, signedCopyScan),
  postedByUserId: idOrNull(doc.postedByUserId),
  cancelledAt: isoOrNull(doc.cancelledAt),
  cancelledByUserId: idOrNull(doc.cancelledByUserId),
  availableActions: actions,
});
