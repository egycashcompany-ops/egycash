// How much of a material request its store has given out (P6 plan §5, §6.1), derived from its lines and stored
// with them. PURE, as `purchase-request-lifecycle.ts` is for what was ordered of a purchase request.
import { type AdministrationMaterialRequestIssueStatus } from '@ecms/contracts';
import { progressOf, type RequestLineCounters } from '../../shared/line-cuts';

const ISSUE_STATUS: Readonly<
  Record<ReturnType<typeof progressOf>, AdministrationMaterialRequestIssueStatus>
> = { none: 'notIssued', some: 'partiallyIssued', all: 'fullyIssued' };

/**
 * What its lines say was issued, against what is asked of them less what was cancelled. What came back is not
 * in it: goods that were given out were given out. Nothing is left to issue of a request that reads
 * `fullyIssued`, which is when it closes.
 */
export const issueStatusOf = (
  lines: readonly (RequestLineCounters & { issuedQty: number })[],
): AdministrationMaterialRequestIssueStatus =>
  ISSUE_STATUS[progressOf(lines, ({ issuedQty }) => issuedQty)];
