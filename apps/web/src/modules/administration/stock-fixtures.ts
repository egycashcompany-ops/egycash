// The stock the specs read (P5.W1a), as the API answers it: a store, what it holds of an item, the
// movements that made it so, the adjustments that put it right (P5.W1b) with their paper (P5.W6a), and the
// balances it opened with (P5.W2). Imported by specs only. The names and numbers are invented: the
// repository is public.
import {
  type AdministrationOpeningBalanceDetailDto,
  type AdministrationOpeningBalanceDto,
  type AdministrationOpeningBalanceLineDto,
  type AdministrationStockAdjustmentAwaitingDecisionDto,
  type AdministrationStockAdjustmentDetailDto,
  type AdministrationStockAdjustmentDto,
  type AdministrationStockAdjustmentLineDto,
  type AdministrationStockAdjustmentPaperDto,
  type AdministrationStockAdjustmentPaperLineDto,
  type AdministrationStockBalanceDto,
  type AdministrationStockDocumentFileDto,
  type AdministrationStockMovementDto,
  type AdministrationStockMovementsMeta,
  type AdministrationWritableWarehouseDto,
  type ApprovalTrailDto,
} from '@ecms/contracts';
import { type StockMovementsPage } from './api/stock-api';
import { type OrderStore } from './lib/purchase-order-form';
import { returnedRound } from './purchase-order-fixtures';
import { act, pendingTrail, requestFile } from './purchase-request-fixtures';

const STAMP = '2026-12-18T09:00:00.000Z';

export const STORE: OrderStore = {
  warehouseId: 'w-1',
  code: 'CAI-01',
  name: { ar: 'مخزن القاهرة الرئيسي', en: 'Cairo main store' },
  branchName: { ar: 'القاهرة', en: 'Cairo' },
};

/** The same store as the read of those a document's writer may choose names it (P5.W1c). */
export const writableStore = (
  over: Partial<AdministrationWritableWarehouseDto> = {},
): AdministrationWritableWarehouseDto => ({ ...STORE, branchId: 'b-1', ...over });

const ITEM = {
  itemId: 'i-1',
  itemCode: 'ITM-00001',
  itemName: { ar: 'ورق تصوير', en: 'Copy paper' },
  unitName: { ar: 'رزمة', en: 'Ream' },
};

/** Above its minimum, and asked with no level, which leaves what is on order unsaid. */
export const balanceRow = (
  over: Partial<AdministrationStockBalanceDto> = {},
): AdministrationStockBalanceDto => ({
  warehouseId: STORE.warehouseId,
  warehouseCode: STORE.code,
  warehouseName: STORE.name,
  ...ITEM,
  onHandQty: 40,
  minQty: 10,
  belowMin: false,
  lastMovementAt: STAMP,
  onOrderQty: null,
  ...over,
});

/** Put in by an adjustment the reader may open, with no cost, as an adjustment carries none. */
export const movementRow = (
  over: Partial<AdministrationStockMovementDto> = {},
): AdministrationStockMovementDto => ({
  id: 'mv-1',
  at: STAMP,
  warehouseId: STORE.warehouseId,
  warehouseCode: STORE.code,
  warehouseName: STORE.name,
  ...ITEM,
  kind: 'adjustmentIn',
  direction: 'in',
  qty: 5,
  document: { kind: 'stockAdjustment', id: 'adj-1', number: 'ADJ-2026-000001', opens: true },
  byUserId: 'u-keeper',
  reasonCode: 'samples',
  reason: null,
  unitCost: null,
  currency: null,
  ...over,
});

/** One page of movements; `totals` only where the filters name one item. */
export const movementsPage = (
  items: AdministrationStockMovementDto[],
  totals: AdministrationStockMovementsMeta['totals'] = null,
  totalItems = items.length,
): StockMovementsPage => ({
  items,
  meta: {
    page: 1,
    pageSize: 25,
    totalItems,
    totalPages: Math.max(1, Math.ceil(totalItems / 25)),
    totals,
  },
});

// ── The stock adjustments (P5.W1b) ──────────────────────────────────────────

const CREATE = 'administrationStockAdjustment.create';
const APPROVE = 'administrationStockAdjustment.approve';
const VIEW = 'administrationStockAdjustment.view';

export const adjustmentRow = (
  over: Partial<AdministrationStockAdjustmentDto> = {},
): AdministrationStockAdjustmentDto => ({
  id: 'adj-1',
  number: 'ADJ-2026-000001',
  status: 'posted',
  warehouse: STORE,
  branchId: 'b-1',
  branchName: { ar: 'فرع القاهرة', en: 'Cairo branch' },
  lineCount: 3,
  createdByUserId: 'u-keeper',
  createdAt: '2026-12-17T08:00:00.000Z',
  version: 4,
  ...over,
});

export const adjustmentAwaiting = (
  over: Partial<AdministrationStockAdjustmentAwaitingDecisionDto> = {},
): AdministrationStockAdjustmentAwaitingDecisionDto => ({
  ...adjustmentRow({ status: 'pendingApproval', version: 2 }),
  waitingSince: STAMP,
  ...over,
});

/** Samples put in: a line that takes nothing out, so the server says nothing of what is there. */
export const lineIn: AdministrationStockAdjustmentLineDto = {
  lineId: 'ln-1',
  kind: 'adjustmentIn',
  ...ITEM,
  unitId: 'u-ream',
  qty: 5,
  reasonCode: 'samples',
  reason: null,
  notes: null,
  unitNow: null,
  onHandQty: null,
};

/** Taken out for a reason of its own words, with enough of it there. */
export const lineOut: AdministrationStockAdjustmentLineDto = {
  lineId: 'ln-2',
  kind: 'adjustmentOut',
  itemId: 'i-2',
  itemCode: 'ITM-00002',
  itemName: { ar: 'أقلام جاف', en: 'Ballpoint pens' },
  unitId: 'u-box',
  unitName: { ar: 'علبة', en: 'Box' },
  qty: 2,
  reasonCode: 'other',
  reason: 'صُرفت لفرع مغلق',
  notes: 'بحضور أمين المخزن',
  unitNow: null,
  onHandQty: 3,
};

/** Written off, which asks the document for its evidence. */
export const lineWriteOff: AdministrationStockAdjustmentLineDto = {
  lineId: 'ln-3',
  kind: 'writeOff',
  itemId: 'i-3',
  itemCode: 'ITM-00003',
  itemName: { ar: 'حبر طابعة', en: 'Printer toner' },
  unitId: 'u-pcs',
  unitName: { ar: 'قطعة', en: 'Piece' },
  qty: 1,
  reasonCode: 'damaged',
  reason: null,
  notes: null,
  unitNow: null,
  onHandQty: 4,
};

/** What shows the write-off, its scan passed. */
export const evidenceFile = (
  over: Partial<AdministrationStockDocumentFileDto> = {},
): AdministrationStockDocumentFileDto =>
  requestFile({
    attachmentId: 'f-1',
    categoryKey: 'administration-evidence',
    label: 'صورة التلف',
    fileName: 'damage.pdf',
    addedByUserId: 'u-keeper',
    ...over,
  });

/** The adjustment's own chain, its first rung waiting on the reader. */
export const adjustmentTrail = (over: Partial<ApprovalTrailDto> = {}): ApprovalTrailDto => {
  const trail = pendingTrail();
  return {
    ...trail,
    // A template, as the requests' own trail says why.
    requestType: `administration.stockAdjustment`,
    steps: trail.steps.map((step) => ({ ...step, permissionKey: APPROVE })),
    ...over,
  };
};

/** Posted: its stock has moved, so no line says what is on hand; it prints, and takes its signed copy. */
export const adjustmentDetail = (
  over: Partial<AdministrationStockAdjustmentDetailDto> = {},
): AdministrationStockAdjustmentDetailDto => ({
  ...adjustmentRow(),
  businessDate: '2026-12-18',
  notes: 'بعد جرد المخزن',
  lines: [lineIn, lineOut, lineWriteOff].map((line) => ({ ...line, onHandQty: null })),
  attachments: [evidenceFile()],
  approvalTrail: null,
  approvalRounds: [],
  submittedAt: STAMP,
  submittedBy: 'u-keeper',
  postedAt: '2026-12-19T10:00:00.000Z',
  postedByUserId: 'u-manager',
  rejectedAt: null,
  rejectedByUserId: null,
  returnedAt: null,
  returnedByUserId: null,
  returnReason: null,
  signedCopy: null,
  signedCopyStale: false,
  cancelledAt: null,
  cancelledByUserId: null,
  cancelReason: null,
  availableActions: [act('print', VIEW), act('signedCopy', CREATE)],
  ...over,
});

/** The same before its first submission: no number and no day, for its writer. */
export const adjustmentDraft = (
  over: Partial<AdministrationStockAdjustmentDetailDto> = {},
): AdministrationStockAdjustmentDetailDto =>
  adjustmentDetail({
    number: null,
    status: 'draft',
    version: 1,
    businessDate: null,
    lines: [lineIn, lineOut, lineWriteOff],
    submittedAt: null,
    submittedBy: null,
    postedAt: null,
    postedByUserId: null,
    availableActions: [act('edit', CREATE), act('submit', CREATE), act('cancel', CREATE)],
    ...over,
  });

/** The same waiting on its first rung, for whoever stands there. */
export const adjustmentPending = (
  over: Partial<AdministrationStockAdjustmentDetailDto> = {},
): AdministrationStockAdjustmentDetailDto =>
  adjustmentDetail({
    status: 'pendingApproval',
    version: 2,
    lines: [lineIn, lineOut, lineWriteOff],
    approvalTrail: adjustmentTrail(),
    postedAt: null,
    postedByUserId: null,
    availableActions: [
      act('decide', APPROVE),
      act('return', APPROVE),
      act('print', VIEW),
      act('signedCopy', CREATE),
      act('cancel', CREATE),
    ],
    ...over,
  });

/** The same returned to its writer: a draft again that keeps its number, its day and its first round. */
export const adjustmentReturned = (
  over: Partial<AdministrationStockAdjustmentDetailDto> = {},
): AdministrationStockAdjustmentDetailDto =>
  adjustmentDraft({
    number: 'ADJ-2026-000001',
    version: 3,
    businessDate: '2026-12-18',
    submittedAt: STAMP,
    submittedBy: 'u-keeper',
    returnedAt: '2026-12-19T09:00:00.000Z',
    returnedByUserId: 'u-manager',
    returnReason: 'راجعوا الكمية',
    approvalRounds: [returnedRound()],
    ...over,
  });

/** Samples put in, as its paper prints them. */
export const adjustmentPaperLine = (
  over: Partial<AdministrationStockAdjustmentPaperLineDto> = {},
): AdministrationStockAdjustmentPaperLineDto => ({
  itemCode: ITEM.itemCode,
  itemName: ITEM.itemName,
  unitName: ITEM.unitName,
  kind: 'adjustmentIn',
  qty: 5,
  reasonCode: 'samples',
  reason: null,
  ...over,
});

/** A posted adjustment's paper, as the print route answers it. */
export const adjustmentPaper = (
  over: Partial<AdministrationStockAdjustmentPaperDto> = {},
): AdministrationStockAdjustmentPaperDto => ({
  number: 'ADJ-2026-000001',
  businessDate: '2026-12-18',
  status: 'posted',
  warehouse: { code: STORE.code, name: STORE.name, branchName: { ar: 'القاهرة', en: 'Cairo' } },
  lines: [adjustmentPaperLine()],
  notes: null,
  approvals: [
    {
      stepLabel: { ar: 'مدير المخازن', en: 'Warehouses manager' },
      deciderName: 'سارة نبيل',
      decidedAt: '2026-12-19T09:00:00.000Z',
    },
  ],
  keeperName: 'كريم فؤاد',
  submittedByName: 'هالة نبيل',
  ...over,
});

/** The same signed before its decision: nobody has approved it yet. */
export const adjustmentPaperPending = (
  over: Partial<AdministrationStockAdjustmentPaperDto> = {},
): AdministrationStockAdjustmentPaperDto =>
  adjustmentPaper({ status: 'pendingApproval', approvals: [], ...over });

// ── The opening balances (P5.W2) ────────────────────────────────────────────

const OPEN = 'administrationStock.openBalance';

export const openingRow = (
  over: Partial<AdministrationOpeningBalanceDto> = {},
): AdministrationOpeningBalanceDto => ({
  id: 'ob-1',
  number: 'OB-2026-000001',
  status: 'posted',
  warehouse: STORE,
  branchId: 'b-1',
  branchName: { ar: 'فرع القاهرة', en: 'Cairo branch' },
  asOfDate: '2026-12-15',
  lineCount: 2,
  postedAt: STAMP,
  createdByUserId: 'u-keeper',
  createdAt: '2026-12-16T08:00:00.000Z',
  version: 3,
  ...over,
});

/** Forty reams counted, whose cost is known. */
export const openingLine = (
  over: Partial<AdministrationOpeningBalanceLineDto> = {},
): AdministrationOpeningBalanceLineDto => ({
  lineId: 'ol-1',
  ...ITEM,
  unitId: 'u-ream',
  qty: 40,
  unitCost: 180,
  notes: null,
  unitNow: null,
  ...over,
});

/** Boxes counted, whose cost nobody typed. */
const openingBoxes = openingLine({
  lineId: 'ol-2',
  itemId: 'i-2',
  itemCode: 'ITM-00002',
  itemName: { ar: 'أقلام جاف', en: 'Ballpoint pens' },
  unitId: 'u-box',
  unitName: { ar: 'علبة', en: 'Box' },
  qty: 12,
  unitCost: null,
  notes: 'على الرف الأعلى',
});

/** Posted: it lists no act, and its reader sees the costs. */
export const openingPosted = (
  over: Partial<AdministrationOpeningBalanceDetailDto> = {},
): AdministrationOpeningBalanceDetailDto => ({
  ...openingRow(),
  businessDate: '2026-12-18',
  currency: 'EGP',
  notes: 'جرد نهاية العام',
  lines: [openingLine(), openingBoxes],
  showsCosts: true,
  preparedBy: [{ userId: 'u-keeper', name: { ar: 'سامي ناصر', en: 'Samy Nasser' } }],
  attachments: [evidenceFile({ label: 'محضر الجرد الموقع', fileName: 'count.pdf' })],
  postedByUserId: 'u-manager',
  cancelledAt: null,
  cancelledByUserId: null,
  availableActions: [],
  ...over,
});

/** The same before its posting: no number, for whoever may edit it, post it or cancel it. */
export const openingDraft = (
  over: Partial<AdministrationOpeningBalanceDetailDto> = {},
): AdministrationOpeningBalanceDetailDto =>
  openingPosted({
    number: null,
    status: 'draft',
    version: 2,
    businessDate: null,
    postedAt: null,
    postedByUserId: null,
    availableActions: [act('edit', OPEN), act('post', OPEN), act('cancel', OPEN)],
    ...over,
  });

/** A draft that ended with no number. */
export const openingCancelled = (
  over: Partial<AdministrationOpeningBalanceDetailDto> = {},
): AdministrationOpeningBalanceDetailDto =>
  openingDraft({
    status: 'cancelled',
    version: 3,
    cancelledAt: '2026-12-19T10:00:00.000Z',
    cancelledByUserId: 'u-manager',
    availableActions: [],
    ...over,
  });
