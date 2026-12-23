// The RFQ records the specs read (P3.W1), as the API answers them — beside
// `purchase-request-fixtures.ts`, which holds the purchase requests. Imported by specs only. The
// names and numbers are invented: the repository is public.
import {
  type AdministrationPurchaseRequestAwaitingSourcingDto,
  type AdministrationPurchaseRequestSourceableLineDto,
  type AdministrationRfqDetailDto,
  type AdministrationRfqDto,
  type AdministrationRfqLineDto,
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
  invitedSuppliers: [
    rfqSupplier(),
    rfqSupplier({
      supplierId: '6500000000000000000000e2',
      code: 'SUP-00002',
      name: { ar: 'المورد الثاني', en: 'Second supplier' },
    }),
  ],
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
