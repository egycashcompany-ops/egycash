// The returns' answer to the issues: "what was posted of you?" (P6 plan §6.6). An issue's record names every
// return posted of it, whether or not the reader may open one: what came back of its lines says it already. A
// draft holds nothing of an issue, so none is named.
import { registerStockIssueReturnReader, type StockIssueReturnReader } from '../stock-issues/index';
import { returnRefOf } from './stock-return-rules';
import { administrationStockReturnRepository as repository } from './stock-return.repository';

/** Exported for the tests. A read that fails, fails the record that asked. */
export const returnsOfIssue: StockIssueReturnReader = async (stockIssueId) =>
  (await repository.postedOn(stockIssueId)).map(returnRefOf);

registerStockIssueReturnReader(returnsOfIssue);
