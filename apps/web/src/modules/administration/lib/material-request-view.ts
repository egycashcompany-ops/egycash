// How the screens read a material request (P6 plan §9.4): pure, so a spec proves each rule without a
// browser. Its statuses are a purchase request's, so its pill and the word of one with no number are that
// document's (`PurchaseRequestStatusBadge`, `unnumberedKey`); what is its own is how much the store gave.
import {
  MR_SAYS_ISSUE,
  type AdministrationMaterialRequestAction,
  type AdministrationMaterialRequestDetailDto,
  type AdministrationMaterialRequestDto,
  type AdministrationMaterialRequestIssueStatus,
  type AdministrationMaterialRequestLineDto,
  type AdministrationMaterialRequestRemainderDoor,
  type AdministrationMaterialRequestStatus,
} from '@ecms/contracts';

/** How much of it the store gave, in words: the register's column and filter, and the record's fact. */
export const issueStatusKey = (status: AdministrationMaterialRequestIssueStatus): string =>
  `administration.materialRequests.issueStatus.${status}`;

/** Whether what was issued of it is said: of the same requests that an issue state finds (`MR_SAYS_ISSUE`). */
export const showsIssue = ({ status }: Pick<AdministrationMaterialRequestDto, 'status'>): boolean =>
  MR_SAYS_ISSUE[status];

/** The requests a store has something to give of: approved, with some of it, or all of it, left to issue. */
export const AWAITING_ISSUE = {
  status: 'approved' satisfies AdministrationMaterialRequestStatus,
  issueStatus: (
    ['notIssued', 'partiallyIssued'] satisfies AdministrationMaterialRequestIssueStatus[]
  ).join(','),
} as const;

/** The register of those requests alone, of one store where one is named. */
export const awaitingIssuePath = (warehouseId = ''): string =>
  `/administration/material-requests?${new URLSearchParams({
    status: AWAITING_ISSUE.status,
    issue: AWAITING_ISSUE.issueStatus,
    ...(warehouseId === '' ? {} : { warehouse: warehouseId }),
  }).toString()}`;

/** What the store has still to give of a line: what was asked, less what was lowered and what it gave. */
export const leftToIssue = ({
  qty,
  cancelledQty,
  issuedQty,
}: Pick<AdministrationMaterialRequestLineDto, 'cancelledQty' | 'issuedQty' | 'qty'>): number =>
  qty - cancelledQty - issuedQty;

/** The acts the record draws, in the contracts' order. The issue leads to an issue's editor (P6.W3b). */
export const MATERIAL_RECORD_ACTS = [
  'edit',
  'submit',
  'decide',
  'return',
  'cancel',
  'cancelRemainder',
  'withdraw',
  'issue',
] as const satisfies readonly AdministrationMaterialRequestAction[];

/**
 * Why the record no longer lists a cancel its dialog was refused for: something of it was given out since,
 * whether or not it has closed since; or it moved in some other way. A withdrawal ends with the round's
 * first decision, long before an issue.
 */
export const materialCancelGoneKey = (
  { status, lines }: Pick<AdministrationMaterialRequestDetailDto, 'lines' | 'status'>,
  act: 'cancel' | 'withdraw',
): string =>
  act === 'cancel' && showsIssue({ status }) && lines.some(({ issuedQty }) => issuedQty > 0)
    ? 'administration.materialRequests.refusals.issued'
    : 'administration.purchaseRequests.refusals.moved';

// ── The cancel of what is left of it (P6 plan §7.5; P6.W5a) ─────────────────

/** The key that whoever keeps its store ends what is left of it under; any other is its department's. */
const KEEPER_KEY = 'administrationStockIssue.create';

/** On whose behalf the cancel of what is left is, by the key the server listed it under. */
export const remainderDoorOf = (permission: string): AdministrationMaterialRequestRemainderDoor =>
  permission === KEEPER_KEY ? 'keeper' : 'department';

/** What the act is called: its button, its dialog and its confirm. */
export const remainderActKey = (door: AdministrationMaterialRequestRemainderDoor): string =>
  `administration.materialRequests.acts.cancelRemainder.${door}`;

/**
 * Why there is nothing to cancel, or why the record no longer lists the act: all of it was given out or
 * cancelled, which closed it too; or it moved in some other way.
 */
export const materialRemainderGoneKey = ({
  status,
  lines,
}: Pick<AdministrationMaterialRequestDetailDto, 'lines' | 'status'>): string =>
  showsIssue({ status }) && lines.every((line) => leftToIssue(line) <= 0)
    ? 'administration.materialRequests.refusals.nothingOpen'
    : 'administration.purchaseRequests.refusals.moved';
