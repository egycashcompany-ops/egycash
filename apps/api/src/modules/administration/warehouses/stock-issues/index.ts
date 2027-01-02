// What the issue answers to its store and to its request registers as this index loads, with the manifest.
import './stock-issue-request-answer';
import './stock-issue-warehouse-hold';

export { stockIssueFileAuthorizer } from './stock-issue-files';
// What a stock return asks of the issue it cites (P6 plan §4.2, §7.7): the issue itself, what may still come
// back of its lines, and why it would refuse the return; what the return's posting takes back of it, and the
// signal of that; and the reader that the returns register, so that an issue's record names those posted of it
// (§6.6).
export { signalStockIssueAndRequest } from './stock-issue-audit';
export {
  stockIssueForReturn,
  stockIssueWithin,
  stockIssuesReady,
  takeBackIssued,
} from './stock-issue-returning';
export {
  registerStockIssueReturnReader,
  type StockIssueReturnReader,
  type StockIssueReturnRef,
} from './stock-issue-returns';
export { returnableOf, returningProblems } from './stock-issue-rules';
// What the integrity report reads of them (P6 plan §7.11). Its file tells the ledger whose goods they were.
export {
  issuedOfRequests,
  postedStockIssueLines,
  returnedOfIssueCounters,
} from './stock-issue-reports';
export {
  type AdministrationStockIssueDoc,
  type AdministrationStockIssueLineSub,
} from './stock-issue.model';
export { buildAdministrationStockIssuesRouter } from './stock-issue.routes';
export { ensureStockIssueNumberCounter } from './stock-issue.service';
