// The stock returns the specs read (P6.W4a), as the API answers them: a row of the register, a line, the
// record as a draft, posted and cancelled, what a stock issue's own page is told of its returns, and what may
// still come back of it (P6.W4b). Imported by specs only. The names and numbers are invented: the repository
// is public.
import {
  type AdministrationIssueReturnableLineDto,
  type AdministrationIssueReturnableLinesDto,
  type AdministrationStockIssueReturnDto,
  type AdministrationStockReturnDetailDto,
  type AdministrationStockReturnDto,
  type AdministrationStockReturnLineDto,
} from '@ecms/contracts';
import { act } from './purchase-request-fixtures';
import { evidenceFile, STORE } from './stock-fixtures';
import { issueLine } from './stock-issue-fixtures';

const CREATE = 'administrationStockReturn.create';
const STAMP = '2027-01-12T09:00:00.000Z';

/** Posted, of the issue of `stock-issue-fixtures.ts`, some of it damaged. */
export const stockReturnRow = (
  over: Partial<AdministrationStockReturnDto> = {},
): AdministrationStockReturnDto => ({
  id: 'rt-1',
  number: 'RTN-2027-000001',
  status: 'posted',
  warehouse: STORE,
  branchId: 'b-1',
  branchName: { ar: 'فرع القاهرة', en: 'Cairo branch' },
  stockIssueId: 'si-1',
  stockIssueNumber: 'ISS-2027-000001',
  departmentId: 'd-1',
  departmentName: { ar: 'خدمة العملاء', en: 'Customer service' },
  returnedByEmployeeId: 'e-1',
  returnedByName: 'سمير عادل',
  hasDamaged: true,
  lineCount: 2,
  postedAt: STAMP,
  createdByUserId: 'u-keeper',
  createdAt: '2027-01-11T08:00:00.000Z',
  version: 3,
  ...over,
});

const reams = issueLine();

/** Two reams in good order, of the three given out. */
export const stockReturnLine = (
  over: Partial<AdministrationStockReturnLineDto> = {},
): AdministrationStockReturnLineDto => ({
  lineId: 'rt-l1',
  issueLineId: reams.lineId,
  itemId: reams.itemId,
  itemCode: reams.itemCode,
  itemName: reams.itemName,
  unitId: reams.unitId,
  unitName: reams.unitName,
  qty: 2,
  condition: 'good',
  reasonCode: 'surplus',
  reason: null,
  notes: null,
  returnableQty: 3,
  unitNow: null,
  ...over,
});

/** A box that came back damaged, in words of the writer's own. */
export const stockReturnBox = stockReturnLine({
  lineId: 'rt-l2',
  issueLineId: 'il-2',
  itemId: 'i-2',
  itemCode: 'ITM-00002',
  itemName: { ar: 'أقلام جاف', en: 'Ballpoint pens' },
  unitId: 'u-box',
  unitName: { ar: 'علبة', en: 'Box' },
  qty: 1,
  condition: 'damaged',
  reasonCode: 'other',
  reason: 'جفّ الحبر',
  notes: 'العلبة مفتوحة',
  returnableQty: 2,
});

/** A draft for whoever may edit, post and cancel it, with nothing to warn of but what came back damaged. */
export const stockReturnDraft = (
  over: Partial<AdministrationStockReturnDetailDto> = {},
): AdministrationStockReturnDetailDto => ({
  ...stockReturnRow({ number: null, status: 'draft', postedAt: null, version: 2 }),
  businessDate: null,
  notes: 'أُعيدت بعد الجرد',
  returnedBy: {
    employeeCode: '9910052',
    jobTitle: { ar: 'أخصائي خدمة عملاء', en: 'Customer service specialist' },
    departmentId: 'd-2',
    departmentName: { ar: 'الحسابات', en: 'Accounts' },
  },
  lines: [stockReturnLine(), stockReturnBox],
  attachments: [evidenceFile()],
  signedCopy: null,
  postedByUserId: null,
  cancelledAt: null,
  cancelledByUserId: null,
  // As the server lists them.
  availableActions: [act('edit', CREATE), act('post', CREATE), act('cancel', CREATE)],
  ...over,
});

const endedLines = [stockReturnLine(), stockReturnBox].map((line) => ({
  ...line,
  returnableQty: null,
}));

/** Posted by somebody else: it lists no act drawn here. */
export const stockReturnPosted = (
  over: Partial<AdministrationStockReturnDetailDto> = {},
): AdministrationStockReturnDetailDto =>
  stockReturnDraft({
    number: 'RTN-2027-000001',
    status: 'posted',
    version: 3,
    businessDate: '2027-01-12',
    postedAt: STAMP,
    postedByUserId: 'u-manager',
    lines: endedLines,
    availableActions: [act('print', 'administrationStockReturn.view')],
    ...over,
  });

/** A draft that ended with no number. */
export const stockReturnCancelled = (
  over: Partial<AdministrationStockReturnDetailDto> = {},
): AdministrationStockReturnDetailDto =>
  stockReturnDraft({
    status: 'cancelled',
    version: 3,
    cancelledAt: '2027-01-13T10:00:00.000Z',
    cancelledByUserId: 'u-manager',
    lines: endedLines,
    availableActions: [],
    ...over,
  });

/** What the issue's own page is told of it. */
export const issueReturn = (
  over: Partial<AdministrationStockIssueReturnDto> = {},
): AdministrationStockIssueReturnDto => ({
  opens: true,
  id: 'rt-1',
  number: 'RTN-2027-000001',
  day: '2027-01-12',
  hasDamaged: false,
  ...over,
});

/** Three reams were given out, and none came back yet. */
export const comesBackLine = (
  over: Partial<AdministrationIssueReturnableLineDto> = {},
): AdministrationIssueReturnableLineDto => ({
  issueLineId: reams.lineId,
  itemId: reams.itemId,
  itemCode: reams.itemCode,
  itemName: reams.itemName,
  unitId: reams.unitId,
  unitName: reams.unitName,
  issuedQty: 3,
  returnedQty: 0,
  returnableQty: 3,
  ...over,
});

/** The two boxes given out with them. */
export const comesBackBox = comesBackLine({
  issueLineId: stockReturnBox.issueLineId,
  itemId: stockReturnBox.itemId,
  itemCode: stockReturnBox.itemCode,
  itemName: stockReturnBox.itemName,
  unitId: stockReturnBox.unitId,
  unitName: stockReturnBox.unitName,
  issuedQty: 2,
  returnableQty: 2,
});

/** What may still come back of the issue. */
export const comesBack = (
  over: Partial<AdministrationIssueReturnableLinesDto> = {},
): AdministrationIssueReturnableLinesDto => ({
  stockIssueId: 'si-1',
  stockIssueNumber: 'ISS-2027-000001',
  departmentName: { ar: 'خدمة العملاء', en: 'Customer service' },
  warehouse: STORE,
  recipient: { employeeId: 'e-1', name: 'سمير عادل' },
  lines: [comesBackLine(), comesBackBox],
  ...over,
});
