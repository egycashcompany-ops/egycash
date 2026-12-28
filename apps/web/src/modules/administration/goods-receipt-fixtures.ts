// The goods receipts the specs read (P5.W3a), as the API answers them: what an issued order still brings to
// a store, a receipt's row in the register, its record as a draft, posted and cancelled, its paper (P5.W6a),
// and what an order's own page is told of its receipts and their returns (P5.W5a). Imported by specs only.
// The names and numbers are invented: the repository is public.
import {
  type AdministrationGoodsReceiptDetailDto,
  type AdministrationGoodsReceiptDto,
  type AdministrationGoodsReceiptLineDto,
  type AdministrationGoodsReceiptPaperDto,
  type AdministrationGoodsReceiptPaperLineDto,
  type AdministrationGoodsReceiptReturnDto,
  type AdministrationOrderGoodsReceiptDto,
  type AdministrationReceivableLineDto,
  type AdministrationReceivableOrderDto,
} from '@ecms/contracts';
import { act } from './purchase-request-fixtures';
import { evidenceFile, STORE } from './stock-fixtures';

const CREATE = 'administrationGoodsReceipt.create';
const STAMP = '2026-12-20T09:00:00.000Z';

const ITEM = {
  itemId: 'i-1',
  itemCode: 'ITM-00001',
  itemName: { ar: 'ورق تصوير', en: 'Copy paper' },
  unitId: 'u-ream',
  unitName: { ar: 'رزمة', en: 'Ream' },
};

const ORDER = {
  purchaseOrderId: 'po-1',
  purchaseOrderNumber: 'PO-2026-000001',
  supplier: {
    supplierId: 's-1',
    code: 'SUP-00001',
    name: { ar: 'المتحدة للتوريدات', en: 'United Supplies' },
  },
};

// ── What is still to come ───────────────────────────────────────────────────

/** A hundred reams ordered: forty came, and sixty are still to come. */
export const receivableLine = (
  over: Partial<AdministrationReceivableLineDto> = {},
): AdministrationReceivableLineDto => ({
  poLineId: 'pl-1',
  ...ITEM,
  orderedQty: 100,
  receivedQty: 40,
  cancelledQty: 0,
  toComeQty: 60,
  ...over,
});

/** One order at one store, not late, with no draft, for a reader who may post its receipt. */
export const receivableOrder = (
  over: Partial<AdministrationReceivableOrderDto> = {},
): AdministrationReceivableOrderDto => ({
  ...ORDER,
  expectedDeliveryAt: '2026-12-28',
  isLate: false,
  warehouse: STORE,
  branchId: 'b-1',
  lines: [receivableLine()],
  drafts: [],
  mayPost: true,
  ...over,
});

// ── The receipts ────────────────────────────────────────────────────────────

/** Posted, with something refused. */
export const receiptRow = (
  over: Partial<AdministrationGoodsReceiptDto> = {},
): AdministrationGoodsReceiptDto => ({
  id: 'gr-1',
  number: 'GRN-2026-000001',
  status: 'posted',
  warehouse: STORE,
  branchId: 'b-1',
  branchName: { ar: 'فرع القاهرة', en: 'Cairo branch' },
  ...ORDER,
  deliveryNoteNo: 'DN-77/ب',
  lineCount: 2,
  hasRejected: true,
  postedAt: STAMP,
  createdByUserId: 'u-keeper',
  createdAt: '2026-12-19T08:00:00.000Z',
  version: 3,
  ...over,
});

/** Fifty reams came, all of them taken in, while sixty were to come. */
export const receiptLine = (
  over: Partial<AdministrationGoodsReceiptLineDto> = {},
): AdministrationGoodsReceiptLineDto => ({
  lineId: 'gl-1',
  poLineId: 'pl-1',
  ...ITEM,
  deliveredQty: 50,
  acceptedQty: 50,
  rejectedQty: 0,
  reasonCode: null,
  reason: null,
  notes: null,
  toComeQty: 60,
  unitNow: null,
  stockTracked: true,
  movedStock: null,
  returnedQty: null,
  returnableQty: null,
  unitPrice: null,
  lineValue: null,
  ...over,
});

/** Twelve boxes came and two of them were refused, in words of the writer's own. */
const receiptBoxes = receiptLine({
  lineId: 'gl-2',
  poLineId: 'pl-2',
  itemId: 'i-2',
  itemCode: 'ITM-00002',
  itemName: { ar: 'أقلام جاف', en: 'Ballpoint pens' },
  unitId: 'u-box',
  unitName: { ar: 'علبة', en: 'Box' },
  deliveredQty: 12,
  acceptedQty: 10,
  rejectedQty: 2,
  reasonCode: 'other',
  reason: 'لون غير مطلوب',
  notes: 'سُلِّمت على دفعتين',
  toComeQty: 20,
});

/** A draft for whoever may edit, post and cancel it, of an order that takes goods, with nothing to warn of. */
export const receiptDraft = (
  over: Partial<AdministrationGoodsReceiptDetailDto> = {},
): AdministrationGoodsReceiptDetailDto => ({
  ...receiptRow({ number: null, status: 'draft', postedAt: null, version: 2 }),
  businessDate: null,
  notes: 'وصلت مع سائق المورد',
  currency: null,
  lines: [receiptLine(), receiptBoxes],
  purchaseOrderStatus: 'issued',
  expectedDeliveryAt: '2026-12-28',
  mayPost: true,
  otherDrafts: [],
  sameNoteReceipts: [],
  returns: [],
  attachments: [evidenceFile({ label: 'إذن تسليم المورد', fileName: 'delivery-note.pdf' })],
  signedCopy: null,
  printCount: 0,
  lastPrintedAt: null,
  postedByUserId: null,
  cancelledAt: null,
  cancelledByUserId: null,
  // As the server lists them.
  availableActions: [act('edit', CREATE), act('post', CREATE), act('cancel', CREATE)],
  ...over,
});

/** What it offers of a draft whose order takes no more goods: the cancel, by which the draft is let go. */
export const ENDED_ORDER_ACTS = [
  act('edit', CREATE, 'notReceivable'),
  act('post', CREATE, 'notReceivable'),
  act('cancel', CREATE),
];

/** What the server holds back of a receipt that ended: it is asked of a draft alone. */
const ENDED = {
  purchaseOrderStatus: null,
  expectedDeliveryAt: null,
  mayPost: null,
  otherDrafts: [],
  sameNoteReceipts: [],
  availableActions: [],
} satisfies Partial<AdministrationGoodsReceiptDetailDto>;

const endedLines = [receiptLine(), receiptBoxes].map((line) => ({
  ...line,
  toComeQty: null,
  stockTracked: null,
}));

/** What its posting left: both items are kept in the store, and nothing of them went back. */
const postedLines = endedLines.map((line) => ({
  ...line,
  movedStock: true,
  returnedQty: 0,
  returnableQty: line.acceptedQty,
}));

/** Posted by somebody else: it lists no act, not to whoever may write a return of it. */
export const receiptPosted = (
  over: Partial<AdministrationGoodsReceiptDetailDto> = {},
): AdministrationGoodsReceiptDetailDto =>
  receiptDraft({
    ...ENDED,
    number: 'GRN-2026-000001',
    status: 'posted',
    version: 3,
    businessDate: '2026-12-20',
    postedAt: STAMP,
    postedByUserId: 'u-manager',
    lines: postedLines,
    ...over,
  });

/** A draft that ended with no number. */
export const receiptCancelled = (
  over: Partial<AdministrationGoodsReceiptDetailDto> = {},
): AdministrationGoodsReceiptDetailDto =>
  receiptDraft({
    ...ENDED,
    status: 'cancelled',
    version: 3,
    cancelledAt: '2026-12-21T10:00:00.000Z',
    cancelledByUserId: 'u-manager',
    lines: endedLines,
    ...over,
  });

// ── Its paper ───────────────────────────────────────────────────────────────

/** Fifty reams came, all of them taken in. */
export const receiptPaperLine = (
  over: Partial<AdministrationGoodsReceiptPaperLineDto> = {},
): AdministrationGoodsReceiptPaperLineDto => ({
  itemCode: ITEM.itemCode,
  itemName: ITEM.itemName,
  unitName: ITEM.unitName,
  deliveredQty: 50,
  acceptedQty: 50,
  rejectedQty: 0,
  reasonCode: null,
  reason: null,
  ...over,
});

/** The first print of record of a posted receipt, as the print route answers it. */
export const receiptPaper = (
  over: Partial<AdministrationGoodsReceiptPaperDto> = {},
): AdministrationGoodsReceiptPaperDto => ({
  number: 'GRN-2026-000001',
  businessDate: '2026-12-20',
  status: 'posted',
  printNumber: 1,
  purchaseOrderNumber: ORDER.purchaseOrderNumber,
  deliveryNoteNo: 'DN-4471',
  supplier: { code: ORDER.supplier.code, name: ORDER.supplier.name },
  warehouse: { code: STORE.code, name: STORE.name, branchName: { ar: 'القاهرة', en: 'Cairo' } },
  lines: [receiptPaperLine()],
  notes: null,
  keeperName: 'كريم فؤاد',
  postedByName: 'هالة نبيل',
  ...over,
});

/** A draft's preview: no number, no day and nobody's name. */
export const receiptPreview = (
  over: Partial<AdministrationGoodsReceiptPaperDto> = {},
): AdministrationGoodsReceiptPaperDto =>
  receiptPaper({
    number: null,
    businessDate: null,
    status: 'draft',
    printNumber: null,
    keeperName: null,
    postedByName: null,
    ...over,
  });

// ── On the order's own page (P5.W5a) ────────────────────────────────────────

/** Goods sent back to the supplier while the order was open: their quantity is to come again. */
export const receiptReturn = (
  over: Partial<AdministrationGoodsReceiptReturnDto> = {},
): AdministrationGoodsReceiptReturnDto => ({
  opens: true,
  id: 'sr-1',
  number: 'SRN-2026-000001',
  day: '2026-12-23',
  gaveBack: true,
  entryError: false,
  reasons: ['damaged', 'offSpec'],
  ...over,
});

/** A posted receipt that the reader may open, with nothing sent back. */
export const orderReceipt = (
  over: Partial<AdministrationOrderGoodsReceiptDto> = {},
): AdministrationOrderGoodsReceiptDto => ({
  opens: true,
  id: 'gr-1',
  number: 'GRN-2026-000001',
  status: 'posted',
  warehouse: STORE,
  writtenBy: { ar: 'نادر حسني', en: 'Nader Hosny' },
  day: '2026-12-20',
  returns: [],
  ...over,
});
