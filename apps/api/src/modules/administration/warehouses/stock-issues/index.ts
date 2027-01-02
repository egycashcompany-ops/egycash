// What the issue answers to its store and to its request registers as this index loads, with the manifest.
import './stock-issue-request-answer';
import './stock-issue-warehouse-hold';

// What a stock return asks of the issue it cites (P6 plan §4.2, §7.7): the issue itself, what may still come
// back of its lines, and why it would refuse the return; and the reader that the returns register, so that an
// issue's record names those posted of it (§6.6).
export { stockIssueForReturn, stockIssueWithin } from './stock-issue-returnable';
export {
  registerStockIssueReturnReader,
  type StockIssueReturnReader,
  type StockIssueReturnRef,
} from './stock-issue-returns';
export { returnableOf, returningProblems } from './stock-issue-rules';
export {
  type AdministrationStockIssueDoc,
  type AdministrationStockIssueLineSub,
} from './stock-issue.model';
export { buildAdministrationStockIssuesRouter } from './stock-issue.routes';
export { ensureStockIssueNumberCounter } from './stock-issue.service';
