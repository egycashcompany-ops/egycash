// The stock the specs read (P5.W1a), as the API answers it: a store, what it holds of an item, the
// movements that made it so, and the adjustments that put it right (P5.W1b). Imported by specs only. The
// names and numbers are invented: the repository is public.
import {
  type AdministrationStockAdjustmentAwaitingDecisionDto,
  type AdministrationStockAdjustmentDetailDto,
  type AdministrationStockAdjustmentDto,
  type AdministrationStockAdjustmentLineDto,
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

/** Posted: its stock has moved, so no line says what is on hand, and its signed copy is all it takes. */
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
  availableActions: [act('signedCopy', CREATE)],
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
