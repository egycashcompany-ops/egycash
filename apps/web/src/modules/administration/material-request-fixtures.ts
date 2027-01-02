// The material requests the specs read (P6.W1a), as the API answers them: a row, a line, and the record in
// each state it stands in. Imported by specs only. The names and numbers are invented: the repository is
// public.
import {
  type AdministrationMaterialRequestAwaitingDecisionDto,
  type AdministrationMaterialRequestDetailDto,
  type AdministrationMaterialRequestDto,
  type AdministrationMaterialRequestLineDto,
  type ApprovalTrailDto,
} from '@ecms/contracts';
import { returnedRound } from './purchase-order-fixtures';
import { act, pendingTrail, requestFile } from './purchase-request-fixtures';
import { STORE } from './stock-fixtures';

const STAMP = '2027-01-03T09:00:00.000Z';
const CREATE = 'administrationMaterialRequest.create';
const EDIT = 'administrationMaterialRequest.edit';
const APPROVE = 'administrationMaterialRequest.approve';
const CANCEL = 'administrationMaterialRequest.cancel';

/** Approved, and its store gave part of it. */
export const materialRow = (
  over: Partial<AdministrationMaterialRequestDto> = {},
): AdministrationMaterialRequestDto => ({
  id: 'mr-1',
  number: 'MR-2027-000001',
  status: 'approved',
  issueStatus: 'partiallyIssued',
  warehouse: STORE,
  branchId: 'b-1',
  branchName: { ar: 'فرع القاهرة', en: 'Cairo branch' },
  departmentId: 'd-1',
  departmentName: { ar: 'خدمة العملاء', en: 'Customer service' },
  requesterUserId: 'u-req',
  requesterName: 'سمير عادل',
  lineCount: 2,
  submittedAt: STAMP,
  createdAt: '2027-01-02T08:00:00.000Z',
  version: 4,
  ...over,
});

export const materialAwaiting = (
  over: Partial<AdministrationMaterialRequestAwaitingDecisionDto> = {},
): AdministrationMaterialRequestAwaitingDecisionDto => ({
  ...materialRow({ status: 'pendingApproval', issueStatus: 'notIssued', version: 1 }),
  waitingSince: STAMP,
  ...over,
});

/** Ten asked, one lowered and four given: five are left. */
export const materialLine = (
  over: Partial<AdministrationMaterialRequestLineDto> = {},
): AdministrationMaterialRequestLineDto => ({
  lineId: '6500000000000000000000a1',
  itemId: '6500000000000000000000b1',
  itemCode: 'ITM-00001',
  itemName: { ar: 'ورق تصوير', en: 'Copy paper' },
  unitId: 'u-ream',
  unitName: { ar: 'رزمة', en: 'Ream' },
  qty: 10,
  issuedQty: 4,
  cancelledQty: 1,
  notes: 'مقاس A4',
  unitNow: null,
  itemInactive: false,
  ...over,
});

/** A line nothing has been given of, nor lowered. */
export const materialUntouched = (
  over: Partial<AdministrationMaterialRequestLineDto> = {},
): AdministrationMaterialRequestLineDto =>
  materialLine({
    lineId: '6500000000000000000000a2',
    itemId: '6500000000000000000000b2',
    itemCode: 'ITM-00002',
    itemName: { ar: 'أقلام جاف', en: 'Ballpoint pens' },
    unitId: 'u-box',
    unitName: { ar: 'علبة', en: 'Box' },
    qty: 5,
    issuedQty: 0,
    cancelledQty: 0,
    notes: null,
    ...over,
  });

/** The request's own chain, its first rung waiting on the reader. */
export const materialTrail = (over: Partial<ApprovalTrailDto> = {}): ApprovalTrailDto => {
  const trail = pendingTrail();
  return {
    ...trail,
    // A template, as the purchase requests' own trail says why.
    requestType: `administration.materialRequest`,
    steps: trail.steps.map((step) => ({ ...step, permissionKey: APPROVE })),
    ...over,
  };
};

export const materialDetail = (
  over: Partial<AdministrationMaterialRequestDetailDto> = {},
): AdministrationMaterialRequestDetailDto => ({
  ...materialRow(),
  notes: 'لمكتب الاستقبال',
  businessDate: '2027-01-03',
  requester: {
    employeeCode: '9910052',
    jobTitle: { ar: 'أخصائي خدمة عملاء', en: 'Customer service specialist' },
    departmentId: 'd-1',
    departmentName: { ar: 'خدمة العملاء', en: 'Customer service' },
  },
  lines: [materialLine(), materialUntouched()],
  attachments: [requestFile()],
  approvalTrail: null,
  approvalRounds: [],
  submittedBy: 'u-req',
  approvedAt: '2027-01-04T10:00:00.000Z',
  approvedByUserId: 'u-manager',
  rejectedAt: null,
  rejectedByUserId: null,
  returnedAt: null,
  returnedByUserId: null,
  returnReason: null,
  cancelledAt: null,
  cancelledByUserId: null,
  cancelReason: null,
  remainderCancelledAt: null,
  remainderCancelledByUserId: null,
  remainderCancelReason: null,
  remainderCancelledAs: null,
  closedAt: null,
  availableActions: [],
  ...over,
});

/** Never submitted: no number, no day, and nothing it went through. */
export const materialDraft = (
  over: Partial<AdministrationMaterialRequestDetailDto> = {},
): AdministrationMaterialRequestDetailDto =>
  materialDetail({
    number: null,
    status: 'draft',
    issueStatus: 'notIssued',
    businessDate: null,
    lines: [materialLine({ issuedQty: 0, cancelledQty: 0 }), materialUntouched()],
    submittedAt: null,
    submittedBy: null,
    approvedAt: null,
    approvedByUserId: null,
    availableActions: [act('edit', EDIT), act('submit', CREATE), act('cancel', CANCEL)],
    version: 0,
    ...over,
  });

/** Waiting on its first rung, one of its lines lowered by whoever decides it. */
export const materialPending = (
  over: Partial<AdministrationMaterialRequestDetailDto> = {},
): AdministrationMaterialRequestDetailDto =>
  materialDetail({
    status: 'pendingApproval',
    issueStatus: 'notIssued',
    lines: [materialLine({ issuedQty: 0 }), materialUntouched()],
    approvalTrail: materialTrail(),
    approvedAt: null,
    approvedByUserId: null,
    version: 2,
    ...over,
  });

/** Returned to its requester: a draft again that keeps its number, its day and its first round. */
export const materialReturned = (
  over: Partial<AdministrationMaterialRequestDetailDto> = {},
): AdministrationMaterialRequestDetailDto =>
  materialDraft({
    number: 'MR-2027-000001',
    businessDate: '2027-01-03',
    approvalRounds: [returnedRound()],
    submittedAt: STAMP,
    submittedBy: 'u-req',
    returnedAt: '2027-01-04T09:00:00.000Z',
    returnedByUserId: 'u-manager',
    returnReason: 'راجعوا الكمية',
    version: 3,
    ...over,
  });
