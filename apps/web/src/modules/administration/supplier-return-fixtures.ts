// The supplier returns the specs read (P5.W4a), as the API answers them: a row of the register, a return's
// record as a draft, posted and cancelled, and what its receipt has left to return. Imported by specs only.
// The names and numbers are invented: the repository is public.
import {
  type AdministrationReturnableLineDto,
  type AdministrationReturnableLinesDto,
  type AdministrationSupplierReturnDetailDto,
  type AdministrationSupplierReturnDto,
  type AdministrationSupplierReturnLineDto,
} from '@ecms/contracts';
import { act } from './purchase-request-fixtures';
import { evidenceFile, STORE } from './stock-fixtures';

const CREATE = 'administrationSupplierReturn.create';
const STAMP = '2026-12-23T09:00:00.000Z';

const ITEM = {
  itemId: 'i-1',
  itemCode: 'ITM-00001',
  itemName: { ar: 'ورق تصوير', en: 'Copy paper' },
  unitId: 'u-ream',
  unitName: { ar: 'رزمة', en: 'Ream' },
};

/** Posted: goods sent back for two reasons. */
export const returnRow = (
  over: Partial<AdministrationSupplierReturnDto> = {},
): AdministrationSupplierReturnDto => ({
  id: 'sr-1',
  number: 'SRN-2026-000001',
  status: 'posted',
  warehouse: STORE,
  branchId: 'b-1',
  branchName: { ar: 'فرع القاهرة', en: 'Cairo branch' },
  goodsReceiptId: 'gr-1',
  goodsReceiptNumber: 'GRN-2026-000001',
  supplier: {
    supplierId: 's-1',
    code: 'SUP-00001',
    name: { ar: 'المتحدة للتوريدات', en: 'United Supplies' },
  },
  reasons: ['damaged', 'offSpec'],
  lineCount: 2,
  postedAt: STAMP,
  createdByUserId: 'u-keeper',
  createdAt: '2026-12-22T08:00:00.000Z',
  version: 3,
  ...over,
});

/** Five reams that go back, of the fifty taken in. */
export const returnLine = (
  over: Partial<AdministrationSupplierReturnLineDto> = {},
): AdministrationSupplierReturnLineDto => ({
  lineId: 'rl-1',
  grnLineId: 'gl-1',
  poLineId: 'pl-1',
  ...ITEM,
  qty: 5,
  reasonCode: 'damaged',
  reason: null,
  notes: null,
  movedStock: true,
  returnableQty: 50,
  unitPrice: null,
  lineValue: null,
  ...over,
});

/** Three boxes that go back, in words of the writer's own. */
export const returnBoxes = returnLine({
  lineId: 'rl-2',
  grnLineId: 'gl-2',
  poLineId: 'pl-2',
  itemId: 'i-2',
  itemCode: 'ITM-00002',
  itemName: { ar: 'أقلام جاف', en: 'Ballpoint pens' },
  unitId: 'u-box',
  unitName: { ar: 'علبة', en: 'Box' },
  qty: 3,
  reasonCode: 'offSpec',
  reason: 'لون غير مطلوب',
  notes: 'في كرتونة واحدة',
  returnableQty: 10,
});

/** A draft of goods for whoever may edit, post and cancel it, with nothing to warn of. */
export const returnDraft = (
  over: Partial<AdministrationSupplierReturnDetailDto> = {},
): AdministrationSupplierReturnDetailDto => ({
  ...returnRow({ number: null, status: 'draft', postedAt: null, version: 2 }),
  businessDate: null,
  notes: 'يستلمها سائق المورد',
  purchaseOrderId: 'po-1',
  purchaseOrderNumber: 'PO-2026-000001',
  gaveBack: null,
  currency: null,
  lines: [returnLine(), returnBoxes],
  attachments: [evidenceFile({ label: 'صورة التلف', fileName: 'damage.pdf' })],
  postedByUserId: null,
  cancelledAt: null,
  cancelledByUserId: null,
  // As the server lists them: the edit has no page before P5.W4b.
  availableActions: [act('edit', CREATE), act('post', CREATE), act('cancel', CREATE)],
  ...over,
});

const endedLines = [returnLine(), returnBoxes].map((line) => ({ ...line, returnableQty: null }));

/** Posted by somebody else, on an order that took the quantity back: it lists no act. */
export const returnPosted = (
  over: Partial<AdministrationSupplierReturnDetailDto> = {},
): AdministrationSupplierReturnDetailDto =>
  returnDraft({
    number: 'SRN-2026-000001',
    status: 'posted',
    version: 3,
    businessDate: '2026-12-23',
    postedAt: STAMP,
    postedByUserId: 'u-manager',
    gaveBack: true,
    lines: endedLines,
    availableActions: [],
    ...over,
  });

/** A draft that ended with no number. */
export const returnCancelled = (
  over: Partial<AdministrationSupplierReturnDetailDto> = {},
): AdministrationSupplierReturnDetailDto =>
  returnDraft({
    status: 'cancelled',
    version: 3,
    cancelledAt: '2026-12-24T10:00:00.000Z',
    cancelledByUserId: 'u-manager',
    lines: endedLines,
    availableActions: [],
    ...over,
  });

// ── What its receipt has left to return ─────────────────────────────────────

/** Fifty reams were taken in, and nothing of them went back. */
export const returnableLine = (
  over: Partial<AdministrationReturnableLineDto> = {},
): AdministrationReturnableLineDto => ({
  grnLineId: 'gl-1',
  ...ITEM,
  returnableQty: 50,
  ...over,
});

/** A receipt that closed its order: what goes back opens the order again. */
export const returnableLines = (
  over: Partial<AdministrationReturnableLinesDto> = {},
): AdministrationReturnableLinesDto => ({
  goodsReceiptId: 'gr-1',
  goodsReceiptNumber: 'GRN-2026-000001',
  outcome: { goods: 'reopensOrder', correction: 'comesAgain' },
  lines: [returnableLine()],
  ...over,
});
