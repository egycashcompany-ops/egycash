// The purchase orders the specs read (P4.W1), as the API answers them, beside `rfq-fixtures.ts`, which
// holds the awards they come from. Imported by specs only. The names and numbers are invented: the
// repository is public.
import {
  type AdministrationApprovalRoundDto,
  type AdministrationPurchaseOrderAwaitingDecisionDto,
  type AdministrationPurchaseOrderAwardDto,
  type AdministrationPurchaseOrderAwardFactsDto,
  type AdministrationPurchaseOrderAwardLineDto,
  type AdministrationPurchaseOrderAwardSourceDto,
  type AdministrationPurchaseOrderDetailDto,
  type AdministrationPurchaseOrderDto,
  type AdministrationPurchaseOrderLineDto,
  type AdministrationPurchaseOrderPaperDto,
  type AdministrationPurchaseOrderPaperLineDto,
  type AdministrationPurchaseOrderRefDto,
  type AdministrationPurchaseOrderSiblingDto,
  type AdministrationPurchaseOrderSourceDto,
} from '@ecms/contracts';

const STAMP = '2026-12-18T09:00:00.000Z';
const SUPPLIER = {
  supplierId: 's-1',
  code: 'SUP-00001',
  name: { ar: 'المورد الأول', en: 'First supplier' },
};

export const orderRef = (
  over: Partial<AdministrationPurchaseOrderRefDto> = {},
): AdministrationPurchaseOrderRefDto => ({
  id: 'po-1',
  number: 'PO-2026-000007',
  status: 'issued',
  ...over,
});

export const orderRow = (
  over: Partial<AdministrationPurchaseOrderDto> = {},
): AdministrationPurchaseOrderDto => ({
  ...orderRef(),
  receiptStatus: 'notReceived',
  supplier: SUPPLIER,
  rfqId: 'rfq-1',
  rfqNumber: 'RFQ-2026-000007',
  currency: 'EGP',
  finalTotal: 1482,
  expectedDeliveryAt: '2027-01-10',
  branchId: 'b-1',
  branchName: { ar: 'فرع القاهرة', en: 'Cairo branch' },
  createdByUserId: 'u-buyer',
  createdAt: STAMP,
  issuedAt: '2026-12-20T08:30:00.000Z',
  version: 3,
  ...over,
});

export const orderSource = (
  over: Partial<AdministrationPurchaseOrderSourceDto> = {},
): AdministrationPurchaseOrderSourceDto => ({
  purchaseRequestId: 'pr-1',
  purchaseRequestNumber: 'PR-2026-000014',
  prLineId: 'a-1',
  qty: 10,
  ...over,
});

export const orderLine = (
  over: Partial<AdministrationPurchaseOrderLineDto> = {},
): AdministrationPurchaseOrderLineDto => ({
  lineId: 'l-1',
  quotationLineId: 'ql-1',
  itemId: 'i-1',
  itemCode: 'ITM-00001',
  itemName: { ar: 'ورق تصوير', en: 'Copy paper' },
  unitId: 'u-ream',
  unitName: { ar: 'رزمة', en: 'Ream' },
  stockTracked: true,
  qty: 10,
  receivedQty: 0,
  cancelledQty: 0,
  unitPrice: 125,
  lineTotal: 1250,
  deliveryWarehouse: {
    warehouseId: 'w-1',
    code: 'CAI-01',
    name: { ar: 'مخزن القاهرة الرئيسي', en: 'Cairo main store' },
    branchName: { ar: 'القاهرة', en: 'Cairo' },
  },
  notes: null,
  sources: [orderSource()],
  ...over,
});

/**
 * What the quotation said, and that its award had the quotations the policy asks for: more than the
 * order took of it, and chosen by somebody who never decides the order (rule B3 of the API).
 */
export const orderAward = (
  over: Partial<AdministrationPurchaseOrderAwardFactsDto> = {},
): AdministrationPurchaseOrderAwardFactsDto => ({
  quotationId: 'q-1',
  supplierQuoteRef: 'Q-88/2026',
  linesTotal: 2000,
  adjustment: 100,
  tax: 294,
  total: 2394,
  validUntil: '2027-01-15',
  expired: false,
  awardedByUserId: 'u-head',
  shortfallReason: null,
  justifications: [],
  ...over,
});

export const orderSibling = (
  over: Partial<AdministrationPurchaseOrderSiblingDto> = {},
): AdministrationPurchaseOrderSiblingDto => ({
  ...orderRef({ id: 'po-2', number: 'PO-2026-000006', status: 'approved' }),
  supplier: {
    supplierId: 's-2',
    code: 'SUP-00002',
    name: { ar: 'المورد الثاني', en: 'Second supplier' },
  },
  netTotal: 200,
  adjustment: 0,
  tax: 28,
  finalTotal: 228,
  rejectionReason: null,
  ...over,
});

/** A row of what awaits a decision: sent for approval, and since when it waits on its present step. */
export const orderAwaiting = (
  over: Partial<AdministrationPurchaseOrderAwaitingDecisionDto> = {},
): AdministrationPurchaseOrderAwaitingDecisionDto => ({
  ...orderRow({ status: 'pendingApproval', issuedAt: null }),
  lineCount: 2,
  waitingSince: '2026-12-18T10:00:00.000Z',
  ...over,
});

/** An order sent to its supplier: approved, whole, and nothing left to act on. */
export const orderDetail = (
  over: Partial<AdministrationPurchaseOrderDetailDto> = {},
): AdministrationPurchaseOrderDetailDto => ({
  ...orderRow(),
  businessDate: '2026-12-18',
  supplier: { ...SUPPLIER, taxNumber: null, commercialRegistry: null, address: null },
  deliveryTerms: null,
  paymentTerms: null,
  notes: null,
  lines: [orderLine()],
  netTotal: 1250,
  adjustment: 50,
  adjustmentNote: null,
  tax: 182,
  cancelledTotal: 0,
  expiredOfferNote: null,
  award: orderAward(),
  aboveQuotation: { adjustment: false, tax: false },
  otherOrders: [],
  approvalTrail: null,
  approvalRounds: [],
  submittedAt: '2026-12-18T10:00:00.000Z',
  submittedBy: 'u-buyer',
  approvedAt: '2026-12-19T09:00:00.000Z',
  approvedByUserId: 'u-manager',
  rejectedAt: null,
  rejectedByUserId: null,
  returnedAt: null,
  returnedByUserId: null,
  returnReason: null,
  issuedByUserId: 'u-buyer',
  signedCopy: null,
  printCount: 0,
  lastPrintedAt: null,
  cancelledAt: null,
  cancelledByUserId: null,
  cancelReason: null,
  closedAt: null,
  closedByUserId: null,
  closedByName: null,
  closeReason: null,
  closedRequests: [],
  remainderCancelledAt: null,
  remainderCancelledByUserId: null,
  remainderCancelReason: null,
  availableActions: [],
  ...over,
});

/** Four of the ten came, and the rest were cancelled when the order was ended short (P5.W5a). */
export const orderEnded = (
  over: Partial<AdministrationPurchaseOrderDetailDto> = {},
): AdministrationPurchaseOrderDetailDto =>
  orderDetail({
    status: 'closed',
    receiptStatus: 'fullyReceived',
    lines: [orderLine({ receivedQty: 4, cancelledQty: 6 })],
    cancelledTotal: 750,
    closedAt: '2026-12-26T10:00:00.000Z',
    closedByUserId: 'u-manager',
    closedByName: { ar: 'ليلى سامي', en: 'Laila Samy' },
    closeReason: 'توقف المورد عن التوريد',
    ...over,
  });

/** All ten came, and the last receipt closed the order: nobody ended it (P5.W5a). */
export const orderCompleted = (
  over: Partial<AdministrationPurchaseOrderDetailDto> = {},
): AdministrationPurchaseOrderDetailDto =>
  orderDetail({
    status: 'closed',
    receiptStatus: 'fullyReceived',
    lines: [orderLine({ receivedQty: 10 })],
    closedAt: '2026-12-26T10:00:00.000Z',
    ...over,
  });

/** The same order before its first submission: no number, no day, and nobody's decision on it. */
export const orderDraft = (
  over: Partial<AdministrationPurchaseOrderDetailDto> = {},
): AdministrationPurchaseOrderDetailDto =>
  orderDetail({
    number: null,
    status: 'draft',
    businessDate: null,
    issuedAt: null,
    issuedByUserId: null,
    submittedAt: null,
    submittedBy: null,
    approvedAt: null,
    approvedByUserId: null,
    ...over,
  });

/** The round a return ended, as the API keeps it: what was decided in it before the return. */
export const returnedRound = (
  over: Partial<AdministrationApprovalRoundDto> = {},
): AdministrationApprovalRoundDto => ({
  round: 1,
  endedBy: 'returned',
  at: '2026-12-19T09:00:00.000Z',
  steps: [
    {
      stepIndex: 0,
      stepLabel: null,
      outcome: 'approved',
      deciderUserId: 'u-lead',
      deciderName: 'سارة نبيل',
      decidedAt: '2026-12-18T12:00:00.000Z',
      comment: 'السعر مناسب',
      overriddenWith: null,
    },
  ],
  ...over,
});

/** The order returned to its buyer: a draft again that keeps its number, its day and its first round. */
export const orderReturned = (
  over: Partial<AdministrationPurchaseOrderDetailDto> = {},
): AdministrationPurchaseOrderDetailDto =>
  orderDraft({
    number: 'PO-2026-000007',
    businessDate: '2026-12-18',
    submittedAt: '2026-12-18T10:00:00.000Z',
    submittedBy: 'u-buyer',
    returnedAt: '2026-12-19T09:00:00.000Z',
    returnedByUserId: 'u-manager',
    returnReason: 'راجعوا الكمية',
    approvalRounds: [returnedRound()],
    ...over,
  });

export const orderPaperLine = (
  over: Partial<AdministrationPurchaseOrderPaperLineDto> = {},
): AdministrationPurchaseOrderPaperLineDto => ({
  itemCode: 'ITM-00001',
  itemName: { ar: 'ورق تصوير', en: 'Copy paper' },
  unitName: { ar: 'رزمة', en: 'Ream' },
  qty: 10,
  unitPrice: 125,
  lineTotal: 1250,
  cancelledQty: 0,
  warehouse: {
    code: 'CAI-01',
    name: { ar: 'مخزن القاهرة الرئيسي', en: 'Cairo main store' },
    branchName: { ar: 'القاهرة', en: 'Cairo' },
  },
  ...over,
});

/** The order's paper as the print route answers it (P4.W4): the original, of one just approved. */
export const orderPaper = (
  over: Partial<AdministrationPurchaseOrderPaperDto> = {},
): AdministrationPurchaseOrderPaperDto => ({
  number: 'PO-2026-000007',
  businessDate: '2026-12-18',
  status: 'approved',
  printNumber: 1,
  rfqNumber: 'RFQ-2026-000007',
  supplierQuoteRef: 'Q-88/2026',
  supplier: { ...SUPPLIER, taxNumber: null, commercialRegistry: null, address: null },
  lines: [orderPaperLine()],
  currency: 'EGP',
  netTotal: 1250,
  adjustment: 50,
  adjustmentNote: null,
  tax: 182,
  finalTotal: 1482,
  cancelledTotal: 0,
  expectedDeliveryAt: '2027-01-10',
  deliveryTerms: null,
  paymentTerms: null,
  notes: null,
  approvals: [
    {
      stepLabel: { ar: 'مدير المشتريات', en: 'Procurement manager' },
      deciderName: 'سارة نبيل',
      decidedAt: '2026-12-19T09:00:00.000Z',
    },
  ],
  signatories: [
    { role: 'procurementOfficer', title: 'مسؤول المشتريات', name: 'هالة نبيل' },
    { role: 'procurementManager', title: 'مدير المشتريات', name: null },
  ],
  cancelledAt: null,
  ...over,
});

export const awardSource = (
  over: Partial<AdministrationPurchaseOrderAwardSourceDto> = {},
): AdministrationPurchaseOrderAwardSourceDto => ({
  ...orderSource(),
  requesterName: 'منى سعيد',
  branchName: { ar: 'فرع القاهرة', en: 'Cairo branch' },
  openQty: 10,
  defaultQty: 10,
  ...over,
});

export const awardLine = (
  over: Partial<AdministrationPurchaseOrderAwardLineDto> = {},
): AdministrationPurchaseOrderAwardLineDto => ({
  quotationLineId: 'ql-1',
  itemId: 'i-1',
  itemCode: 'ITM-00001',
  itemName: { ar: 'ورق تصوير', en: 'Copy paper' },
  unitId: 'u-ream',
  unitName: { ar: 'رزمة', en: 'Ream' },
  stockTracked: true,
  offeredQty: 10,
  unitPrice: 125,
  orderedQty: 0,
  orderableQty: 10,
  justification: null,
  sources: [awardSource()],
  ...over,
});

/** What may still be ordered of the draft's own quotation. */
export const orderableAward = (
  lines: AdministrationPurchaseOrderAwardLineDto[] = [awardLine()],
): AdministrationPurchaseOrderAwardDto => ({
  rfqId: 'rfq-1',
  rfqNumber: 'RFQ-2026-000007',
  offers: [
    {
      quotationId: 'q-1',
      supplier: SUPPLIER,
      supplierQuoteRef: 'Q-88/2026',
      validUntil: '2027-01-15',
      expired: false,
      deliveryTerms: null,
      paymentTerms: null,
      notes: null,
      linesTotal: 1250,
      adjustment: 50,
      tax: 182,
      total: 1482,
      takesWhole: true,
      lines,
    },
  ],
});
