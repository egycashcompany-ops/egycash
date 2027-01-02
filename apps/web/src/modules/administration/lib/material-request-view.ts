// How the screens read a material request (P6 plan §9.4): pure, so a spec proves each rule without a
// browser. Its statuses are a purchase request's, so its pill and the word of one with no number are that
// document's (`PurchaseRequestStatusBadge`, `unnumberedKey`); what is its own is how much the store gave.
import {
  MR_SAYS_ISSUE,
  type AdministrationMaterialRequestDto,
  type AdministrationMaterialRequestIssueStatus,
  type AdministrationMaterialRequestLineDto,
} from '@ecms/contracts';

/** How much of it the store gave, in words: the register's column and filter, and the record's fact. */
export const issueStatusKey = (status: AdministrationMaterialRequestIssueStatus): string =>
  `administration.materialRequests.issueStatus.${status}`;

/** Whether what was issued of it is said: of the same requests that an issue state finds (`MR_SAYS_ISSUE`). */
export const showsIssue = ({ status }: Pick<AdministrationMaterialRequestDto, 'status'>): boolean =>
  MR_SAYS_ISSUE[status];

/** What the store has still to give of a line: what was asked, less what was lowered and what it gave. */
export const leftToIssue = ({
  qty,
  cancelledQty,
  issuedQty,
}: Pick<AdministrationMaterialRequestLineDto, 'cancelledQty' | 'issuedQty' | 'qty'>): number =>
  qty - cancelledQty - issuedQty;
