// The stock issues the specs read (P6.W3a, P6.W3b), as the API answers them: a row of the register, a line,
// the record as a draft, posted and cancelled, what a material request's own page is told of its issues, and
// what is left to issue of a request, which an issue's editor starts from.
// Imported by specs only. The names and numbers are invented: the repository is public.
import {
  type AdministrationIssuableLineDto,
  type AdministrationIssuableLinesDto,
  type AdministrationRequestStockIssueDto,
  type AdministrationStockIssueDetailDto,
  type AdministrationStockIssueDto,
  type AdministrationStockIssueLineDto,
} from '@ecms/contracts';
import { materialLine, materialUntouched } from './material-request-fixtures';
import { act } from './purchase-request-fixtures';
import { STORE } from './stock-fixtures';

const CREATE = 'administrationStockIssue.create';
const PRINT = 'administrationStockIssue.print';
const RETURN = 'administrationStockReturn.create';
const STAMP = '2027-01-10T09:00:00.000Z';

/** Posted, on the request of `material-request-fixtures.ts`. */
export const issueRow = (
  over: Partial<AdministrationStockIssueDto> = {},
): AdministrationStockIssueDto => ({
  id: 'si-1',
  number: 'ISS-2027-000001',
  status: 'posted',
  warehouse: STORE,
  branchId: 'b-1',
  branchName: { ar: 'فرع القاهرة', en: 'Cairo branch' },
  materialRequestId: 'mr-1',
  materialRequestNumber: 'MR-2027-000001',
  departmentId: 'd-1',
  departmentName: { ar: 'خدمة العملاء', en: 'Customer service' },
  recipientEmployeeId: 'e-1',
  recipientName: 'سمير عادل',
  lineCount: 2,
  postedAt: STAMP,
  createdByUserId: 'u-keeper',
  createdAt: '2027-01-09T08:00:00.000Z',
  version: 3,
  ...over,
});

const ofRequest = (line: ReturnType<typeof materialLine>) => ({
  mrLineId: line.lineId,
  itemId: line.itemId,
  itemCode: line.itemCode,
  itemName: line.itemName,
  unitId: line.unitId,
  unitName: line.unitName,
});

/** Three reams of a draft: five are left of the request's line, and the store holds forty. */
export const issueLine = (
  over: Partial<AdministrationStockIssueLineDto> = {},
): AdministrationStockIssueLineDto => ({
  lineId: 'il-1',
  ...ofRequest(materialLine()),
  qty: 3,
  notes: null,
  returnedQty: null,
  returnableQty: null,
  leftQty: 5,
  onHandQty: 40,
  unitNow: null,
  ...over,
});

/** Two boxes of five that are left, of twelve there. */
const issueBoxes = issueLine({
  lineId: 'il-2',
  ...ofRequest(materialUntouched()),
  qty: 2,
  notes: 'للدور الثاني',
  leftQty: 5,
  onHandQty: 12,
});

/** A draft for whoever may edit, post and cancel it, of a request that takes an issue: nothing to warn of. */
export const issueDraft = (
  over: Partial<AdministrationStockIssueDetailDto> = {},
): AdministrationStockIssueDetailDto => ({
  ...issueRow({ number: null, status: 'draft', postedAt: null, version: 2 }),
  businessDate: null,
  notes: 'يُسلَّم في مكتب الاستقبال',
  recipient: {
    employeeCode: '9910052',
    jobTitle: { ar: 'أخصائي خدمة عملاء', en: 'Customer service specialist' },
    departmentId: 'd-2',
    departmentName: { ar: 'الحسابات', en: 'Accounts' },
  },
  lines: [issueLine(), issueBoxes],
  issuable: true,
  otherDrafts: [],
  returns: [],
  signedCopy: null,
  printCount: 0,
  lastPrintedAt: null,
  postedByUserId: null,
  cancelledAt: null,
  cancelledByUserId: null,
  // As the server lists them.
  availableActions: [
    act('edit', CREATE),
    act('post', CREATE),
    act('cancel', CREATE),
    act('print', PRINT),
  ],
  ...over,
});

/** What the server holds back of an issue that ended: it is asked of a draft alone. */
const ENDED = {
  issuable: null,
  otherDrafts: [],
} satisfies Partial<AdministrationStockIssueDetailDto>;

const endedLines = [issueLine(), issueBoxes].map((line) => ({
  ...line,
  leftQty: null,
  onHandQty: null,
}));

/** Posted by somebody else, and nothing of it came back. */
export const issuePosted = (
  over: Partial<AdministrationStockIssueDetailDto> = {},
): AdministrationStockIssueDetailDto =>
  issueDraft({
    ...ENDED,
    number: 'ISS-2027-000001',
    status: 'posted',
    version: 3,
    businessDate: '2027-01-10',
    postedAt: STAMP,
    postedByUserId: 'u-manager',
    lines: endedLines.map((line) => ({ ...line, returnedQty: 0, returnableQty: line.qty })),
    availableActions: [act('print', PRINT), act('return', RETURN)],
    ...over,
  });

/** A draft that ended with no number. */
export const issueCancelled = (
  over: Partial<AdministrationStockIssueDetailDto> = {},
): AdministrationStockIssueDetailDto =>
  issueDraft({
    ...ENDED,
    status: 'cancelled',
    version: 3,
    cancelledAt: '2027-01-11T10:00:00.000Z',
    cancelledByUserId: 'u-manager',
    lines: endedLines,
    availableActions: [],
    ...over,
  });

// ── On the request's own page ───────────────────────────────────────────────

/** A posted issue that the reader may open, of both lines, with nothing come back. */
export const requestIssue = (
  over: Partial<AdministrationRequestStockIssueDto> = {},
): AdministrationRequestStockIssueDto => ({
  opens: true,
  id: 'si-1',
  number: 'ISS-2027-000001',
  status: 'posted',
  writtenBy: { ar: 'نادر حسني', en: 'Nader Hosny' },
  day: '2027-01-10',
  recipientName: 'سمير عادل',
  lines: [
    { mrLineId: materialLine().lineId, qty: 3, returnedQty: 0 },
    { mrLineId: materialUntouched().lineId, qty: 2, returnedQty: 0 },
  ],
  ...over,
});

// ── What is left to issue ───────────────────────────────────────────────────

/** Five reams are left of the request's ten, and the store holds forty. */
export const issuableLine = (
  over: Partial<AdministrationIssuableLineDto> = {},
): AdministrationIssuableLineDto => {
  const line = materialLine();
  return {
    ...ofRequest(line),
    qty: line.qty,
    issuedQty: line.issuedQty,
    cancelledQty: line.cancelledQty,
    leftQty: 5,
    onHandQty: 40,
    notes: line.notes,
    ...over,
  };
};

/** Five boxes, of twelve there. */
export const issuableBoxes = (
  over: Partial<AdministrationIssuableLineDto> = {},
): AdministrationIssuableLineDto =>
  issuableLine({
    ...ofRequest(materialUntouched()),
    qty: 5,
    issuedQty: 0,
    cancelledQty: 0,
    onHandQty: 12,
    notes: null,
    ...over,
  });

/** Of a request whose requester still works here, and which no draft stands on. */
export const issuableLines = (
  over: Partial<AdministrationIssuableLinesDto> = {},
): AdministrationIssuableLinesDto => ({
  materialRequestId: 'mr-1',
  materialRequestNumber: 'MR-2027-000001',
  departmentName: { ar: 'خدمة العملاء', en: 'Customer service' },
  warehouse: STORE,
  branchId: 'b-1',
  requester: { employeeId: 'e-1', name: 'سمير عادل' },
  lines: [issuableLine(), issuableBoxes()],
  drafts: [],
  ...over,
});
