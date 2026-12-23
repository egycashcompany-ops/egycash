// The RFQ records the specs read (P3.W1), their quotations and comparison (P3.W2), as the API answers
// them — beside `purchase-request-fixtures.ts`, which holds the purchase requests. Imported by specs
// only. The names and numbers are invented: the repository is public.
import {
  type AdministrationPurchaseRequestAwaitingSourcingDto,
  type AdministrationPurchaseRequestSourceableLineDto,
  type AdministrationQuotationDto,
  type AdministrationQuotationFileDto,
  type AdministrationQuotationLineDto,
  type AdministrationQuotationSupplierDto,
  type AdministrationRfqComparisonDto,
  type AdministrationRfqComparisonLineDto,
  type AdministrationRfqComparisonQuotationDto,
  type AdministrationRfqDetailDto,
  type AdministrationRfqDto,
  type AdministrationRfqLineDto,
  type AdministrationRfqOfferDto,
  type AdministrationRfqRequestPaperDto,
  type AdministrationRfqSourceDto,
  type AdministrationRfqSupplierDto,
} from '@ecms/contracts';

const STAMP = '2026-12-01T09:00:00.000Z';
/** Noon in Cairo on 20 December 2026, two hours ahead of UTC. */
const DUE = '2026-12-20T10:00:00.000Z';

export const rfqRow = (over: Partial<AdministrationRfqDto> = {}): AdministrationRfqDto => ({
  id: 'rfq-1',
  number: 'RFQ-2026-000007',
  status: 'issued',
  subject: 'توريد ورق تصوير وأقلام',
  branchId: 'b-1',
  branchName: { ar: 'فرع القاهرة', en: 'Cairo branch' },
  responseDueAt: DUE,
  lineCount: 2,
  supplierCount: 2,
  createdAt: STAMP,
  issuedAt: '2026-12-02T08:30:00.000Z',
  version: 3,
  ...over,
});

export const rfqSource = (
  over: Partial<AdministrationRfqSourceDto> = {},
): AdministrationRfqSourceDto => ({
  purchaseRequestId: '6500000000000000000000c1',
  purchaseRequestNumber: 'PR-2026-000014',
  prLineId: '6500000000000000000000a1',
  qty: 10,
  ...over,
});

export const rfqLine = (
  over: Partial<AdministrationRfqLineDto> = {},
): AdministrationRfqLineDto => ({
  lineId: '6500000000000000000000d1',
  itemId: '6500000000000000000000b1',
  itemCode: 'ITM-00001',
  itemName: { ar: 'ورق تصوير', en: 'Copy paper' },
  unitId: 'u-ream',
  unitName: { ar: 'رزمة', en: 'Ream' },
  stockTracked: true,
  qty: 10,
  notes: null,
  sources: [rfqSource()],
  ...over,
});

export const rfqSupplier = (
  over: Partial<AdministrationRfqSupplierDto> = {},
): AdministrationRfqSupplierDto => ({
  supplierId: '6500000000000000000000e1',
  code: 'SUP-00001',
  name: { ar: 'المورد الأول', en: 'First supplier' },
  ...over,
});

/** The second invited supplier, whom `rfqDetail` names after the first. */
export const secondSupplier = rfqSupplier({
  supplierId: '6500000000000000000000e2',
  code: 'SUP-00002',
  name: { ar: 'المورد الثاني', en: 'Second supplier' },
});

export const rfqDetail = (
  over: Partial<AdministrationRfqDetailDto> = {},
): AdministrationRfqDetailDto => ({
  ...rfqRow(),
  notes: null,
  lines: [
    rfqLine(),
    rfqLine({
      lineId: '6500000000000000000000d2',
      itemId: '6500000000000000000000b2',
      itemCode: 'ITM-00002',
      itemName: { ar: 'أقلام جاف', en: 'Ballpoint pens' },
      unitName: { ar: 'علبة', en: 'Box' },
      qty: 5,
      sources: [rfqSource({ prLineId: '6500000000000000000000a2', qty: 5 })],
    }),
  ],
  invitedSuppliers: [rfqSupplier(), secondSupplier],
  createdByUserId: 'u-buyer',
  issuedByUserId: 'u-buyer',
  biddingClosedAt: null,
  biddingClosedByUserId: null,
  awards: [],
  awardFigures: null,
  awardedAt: null,
  awardedByUserId: null,
  awardSignedCopy: null,
  cancelledAt: null,
  cancelledByUserId: null,
  cancelReason: null,
  papers: ['request'],
  availableActions: [],
  ...over,
});

/** A draft of the same RFQ: no number, nothing stamped. */
export const rfqDraft = (
  over: Partial<AdministrationRfqDetailDto> = {},
): AdministrationRfqDetailDto =>
  rfqDetail({ number: null, status: 'draft', issuedAt: null, issuedByUserId: null, ...over });

/** One line of the queue, with all of it still to buy. */
export const queueLine = (
  over: Partial<AdministrationPurchaseRequestSourceableLineDto> = {},
): AdministrationPurchaseRequestSourceableLineDto => ({
  lineId: '6500000000000000000000a1',
  itemId: '6500000000000000000000b1',
  itemCode: 'ITM-00001',
  itemName: { ar: 'ورق تصوير', en: 'Copy paper' },
  unitId: 'u-ream',
  unitName: { ar: 'رزمة', en: 'Ream' },
  notes: null,
  sourceableQty: 10,
  rfqs: [],
  ...over,
});

/** One request of the queue, with its lines still to buy. */
export const queueRequest = (
  over: Partial<AdministrationPurchaseRequestAwaitingSourcingDto> = {},
): AdministrationPurchaseRequestAwaitingSourcingDto => ({
  id: '6500000000000000000000c1',
  number: 'PR-2026-000014',
  branchId: 'b-1',
  branchName: { ar: 'فرع القاهرة', en: 'Cairo branch' },
  departmentId: 'd-1',
  departmentName: { ar: 'الشئون الإدارية', en: 'Administrative Affairs' },
  requesterUserId: 'u-req',
  requesterName: 'سمير عادل',
  neededBy: '2026-12-30',
  lines: [queueLine()],
  ...over,
});

/** One supplier's copy of the request, as the print route answers it. */
export const rfqPaper = (
  over: Partial<AdministrationRfqRequestPaperDto> = {},
): AdministrationRfqRequestPaperDto => ({
  kind: 'request',
  number: 'RFQ-2026-000007',
  businessDate: '2026-12-02',
  status: 'issued',
  branch: { code: 'CAI', name: { ar: 'فرع القاهرة', en: 'Cairo branch' } },
  subject: 'توريد ورق تصوير وأقلام',
  responseDueAt: DUE,
  cancelledAt: null,
  signatories: [
    { role: 'procurementOfficer', title: 'مسئول المشتريات', name: 'هالة نبيل' },
    { role: 'procurementManager', title: 'مدير المشتريات', name: null },
  ],
  supplier: rfqSupplier(),
  notes: null,
  lines: [
    {
      itemCode: 'ITM-00001',
      itemName: { ar: 'ورق تصوير', en: 'Copy paper' },
      unitName: { ar: 'رزمة', en: 'Ream' },
      qty: 10,
      notes: null,
    },
  ],
  ...over,
});

// ── The quotations and their comparison (P3.W2) ─────────────────────────────

/** A supplier's paper, its scan passed. */
export const quotationFile = (
  over: Partial<AdministrationQuotationFileDto> = {},
): AdministrationQuotationFileDto => ({
  fileId: '6500000000000000000000f1',
  fileName: 'offer-first.pdf',
  mime: 'application/pdf',
  size: 184_320,
  uploadedAt: '2026-12-05T10:00:00.000Z',
  scanStatus: 'clean',
  ...over,
});

export const quotationLine = (
  over: Partial<AdministrationQuotationLineDto> = {},
): AdministrationQuotationLineDto => ({
  lineId: '6500000000000000000000a7',
  rfqLineId: '6500000000000000000000d1',
  offeredQty: 10,
  unitPrice: 120,
  lineTotal: 1200,
  leadTimeDays: 7,
  notes: null,
  ...over,
});

/** Who a quotation is of, by default the first supplier: what a paper prints of them too. */
export const quotationSupplier = (
  over: Partial<AdministrationQuotationSupplierDto> = {},
): AdministrationQuotationSupplierDto => ({
  ...rfqSupplier(),
  taxNumber: null,
  commercialRegistry: null,
  address: null,
  ...over,
});

/** The first supplier's quotation, recorded in full: 1,200 and 250, less 50, and 196 of tax. */
export const quotation = (
  over: Partial<AdministrationQuotationDto> = {},
): AdministrationQuotationDto => ({
  id: '6500000000000000000000f7',
  rfqId: 'rfq-1',
  rfqNumber: 'RFQ-2026-000007',
  branchId: 'b-1',
  status: 'received',
  supplier: quotationSupplier(),
  supplierQuoteRef: 'Q-118',
  validUntil: '2027-01-15',
  expired: false,
  deliveryTerms: 'التسليم خلال أسبوع',
  paymentTerms: null,
  notes: 'خصم على إجمالي العرض',
  receivedAt: '2026-12-05T10:05:00.000Z',
  receivedByUserId: 'u-buyer',
  currency: 'EGP',
  adjustment: -50,
  tax: 196,
  total: 1596,
  lines: [
    quotationLine(),
    quotationLine({
      lineId: '6500000000000000000000a8',
      rfqLineId: '6500000000000000000000d2',
      offeredQty: 5,
      unitPrice: 50,
      lineTotal: 250,
      leadTimeDays: null,
    }),
  ],
  quotationFile: quotationFile(),
  withdrawnAt: null,
  withdrawnByUserId: null,
  withdrawReason: null,
  settledAt: null,
  version: 4,
  availableActions: [],
  ...over,
});

/** One offer of the comparison: valid, whole and neither the lowest nor awarded. */
export const rfqOffer = (
  over: Partial<AdministrationRfqOfferDto> = {},
): AdministrationRfqOfferDto => ({
  quotationId: 'q-1',
  quotationLineId: 'ql-1',
  supplier: rfqSupplier(),
  offeredQty: 10,
  unitPrice: 120,
  lineTotal: 1200,
  leadTimeDays: 7,
  expired: false,
  fileBlocked: false,
  fileUnavailable: false,
  supplierInactive: false,
  partial: false,
  lowest: false,
  awarded: false,
  ...over,
});

export const comparisonLine = (
  over: Partial<AdministrationRfqComparisonLineDto> = {},
): AdministrationRfqComparisonLineDto => ({
  lineId: '6500000000000000000000d1',
  itemCode: 'ITM-00001',
  itemName: { ar: 'ورق تصوير', en: 'Copy paper' },
  unitName: { ar: 'رزمة', en: 'Ream' },
  qty: 10,
  notes: null,
  offers: [
    rfqOffer({ lowest: true }),
    rfqOffer({
      quotationId: 'q-2',
      quotationLineId: 'ql-2',
      supplier: secondSupplier,
      unitPrice: 130,
      lineTotal: 1300,
    }),
  ],
  ...over,
});

export const comparedQuotation = (
  over: Partial<AdministrationRfqComparisonQuotationDto> = {},
): AdministrationRfqComparisonQuotationDto => ({
  quotationId: 'q-1',
  supplier: rfqSupplier(),
  supplierQuoteRef: 'Q-118',
  status: 'received',
  valid: true,
  validUntil: '2027-01-15',
  deliveryTerms: null,
  paymentTerms: null,
  notes: null,
  currency: 'EGP',
  linesTotal: 1200,
  adjustment: 0,
  tax: 168,
  total: 1368,
  ...over,
});

/** Two suppliers side by side while the RFQ is being evaluated, the first the lowest. */
export const rfqComparison = (
  over: Partial<AdministrationRfqComparisonDto> = {},
): AdministrationRfqComparisonDto => ({
  rfqId: 'rfq-1',
  status: 'evaluating',
  version: 6,
  lines: [comparisonLine()],
  quotations: [
    comparedQuotation(),
    comparedQuotation({
      quotationId: 'q-2',
      supplier: secondSupplier,
      supplierQuoteRef: null,
      linesTotal: 1300,
      tax: 182,
      total: 1482,
    }),
  ],
  validQuotations: 2,
  quotationBands: [
    { upTo: 1200, minimumQuotations: 1 },
    { upTo: null, minimumQuotations: 3 },
  ],
  awardFigures: null,
  ...over,
});
