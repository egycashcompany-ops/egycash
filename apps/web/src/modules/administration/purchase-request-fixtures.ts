// The purchase-request records the screen specs read (P2.W1), as the API answers them — beside the
// module's `screen-fixtures.tsx`, which holds the reader, the renderer and the catalog records.
// Imported by specs only. The names and numbers are invented: the repository is public.
import {
  type AdministrationAvailableActionDto,
  type AdministrationPurchaseRequestAttachmentDto,
  type AdministrationPurchaseRequestDetailDto,
  type AdministrationPurchaseRequestDto,
  type AdministrationPurchaseRequestLineDto,
  type ApprovalTrailDto,
} from '@ecms/contracts';

const STAMP = '2026-11-26T09:00:00.000Z';

export const requestRow = (
  over: Partial<AdministrationPurchaseRequestDto> = {},
): AdministrationPurchaseRequestDto => ({
  id: 'pr-1',
  number: 'PR-2026-000014',
  status: 'pendingApproval',
  orderStatus: 'notOrdered',
  branchId: 'b-1',
  branchName: { ar: 'فرع القاهرة', en: 'Cairo branch' },
  departmentId: 'd-1',
  departmentName: { ar: 'الشئون الإدارية', en: 'Administrative Affairs' },
  requesterUserId: 'u-req',
  requesterName: 'سمير عادل',
  neededBy: '2026-12-10',
  lineCount: 2,
  submittedAt: STAMP,
  createdAt: '2026-11-25T08:00:00.000Z',
  version: 2,
  ...over,
});

export const requestLine = (
  over: Partial<AdministrationPurchaseRequestLineDto> = {},
): AdministrationPurchaseRequestLineDto => ({
  lineId: '6500000000000000000000a1',
  itemId: '6500000000000000000000b1',
  itemCode: 'ITM-00001',
  itemName: { ar: 'ورق تصوير', en: 'Copy paper' },
  unitId: 'u-ream',
  unitName: { ar: 'رزمة', en: 'Ream' },
  qty: 10,
  orderedQty: 0,
  cancelledQty: 0,
  notes: null,
  stockTracked: true,
  ...over,
});

/** One file on the request's list, its scan passed (P2.W2). */
export const requestFile = (
  over: Partial<AdministrationPurchaseRequestAttachmentDto> = {},
): AdministrationPurchaseRequestAttachmentDto => ({
  attachmentId: '6500000000000000000000f1',
  categoryKey: 'administration-request-attachments',
  label: 'مواصفات الطابعة',
  fileName: 'printer-spec.pdf',
  mime: 'application/pdf',
  size: 245_760,
  addedByUserId: 'u-req',
  addedAt: STAMP,
  scanStatus: 'clean',
  ...over,
});

/** One act as the record lists it: enabled, or disabled with its reason. */
export const act = (
  key: string,
  permission: string,
  reason: string | null = null,
): AdministrationAvailableActionDto => ({ key, permission, enabled: reason === null, reason });

/** A chain of two rungs, the first waiting and the reader standing on it. */
export const pendingTrail = (over: Partial<ApprovalTrailDto> = {}): ApprovalTrailDto => ({
  // The engine's request type, not a catalog key: a template, so the module's key scan, which
  // reads every quoted `administration.…` as one, passes it by.
  requestType: `administration.purchaseRequest`,
  workflowId: 'w-1',
  steps: [
    {
      permissionKey: 'administrationPurchaseRequest.approve',
      level: 'unit',
      label: null,
      outcome: 'pending',
      decidedBy: null,
      decidedAt: null,
      comment: null,
      overriddenWith: null,
    },
    {
      permissionKey: 'administrationPurchaseRequest.approve',
      level: 'branch',
      label: null,
      outcome: 'unreached',
      decidedBy: null,
      decidedAt: null,
      comment: null,
      overriddenWith: null,
    },
  ],
  currentStep: 0,
  viewerMayDecide: true,
  viewerStep: 0,
  viewerCovers: [],
  viewerMayOverride: false,
  ...over,
});

export const purchaseRequestDetail = (
  over: Partial<AdministrationPurchaseRequestDetailDto> = {},
): AdministrationPurchaseRequestDetailDto => ({
  ...requestRow(),
  justification: 'نفاد ورق التصوير من المخزن',
  notes: null,
  businessDate: '2026-11-26',
  requester: {
    employeeCode: '9910052',
    jobTitle: { ar: 'أخصائي شئون إدارية', en: 'Administrative specialist' },
    departmentId: 'd-1',
    departmentName: { ar: 'الشئون الإدارية', en: 'Administrative Affairs' },
  },
  lines: [
    requestLine(),
    requestLine({
      lineId: '6500000000000000000000a2',
      itemId: '6500000000000000000000b2',
      itemCode: 'ITM-00002',
      itemName: { ar: 'أقلام جاف', en: 'Ballpoint pens' },
      unitName: { ar: 'علبة', en: 'Box' },
      qty: 5,
    }),
  ],
  attachments: [],
  approvalTrail: pendingTrail(),
  approvalRounds: [],
  submittedBy: 'u-req',
  approvedAt: null,
  approvedByUserId: null,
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
  closedAt: null,
  orders: [],
  availableActions: [],
  ...over,
});
