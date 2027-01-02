// "Which returns were posted of this issue?" (P6 plan §6.6, §7.7) — asked by an issue's record, which says what
// came back of the goods it gave out.
//
// The stock returns import the issues and never the other way round, so the question is inverted as "what went
// back of this receipt?" is (`goods-receipt-returns.ts`): this file holds the reader that the returns register
// at module load, and answers "none" while nobody has.

/** A posted return, as the record of its issue names it. */
export interface StockIssueReturnRef {
  id: string;
  number: string;
  postedAt: Date;
  /** Its store's branch, by which a reader's key of returns opens it. */
  branchId: string;
  hasDamaged: boolean;
}

/** The posted returns of an issue, the oldest first. */
export type StockIssueReturnReader = (
  stockIssueId: string,
) => Promise<readonly StockIssueReturnRef[]>;

let read: StockIssueReturnReader = () => Promise.resolve([]);

/** Called once, at module load, by the feature that writes stock returns. */
export const registerStockIssueReturnReader = (reader: StockIssueReturnReader): void => {
  read = reader;
};

/** What came back of an issue. A reader that fails, fails the read: it is never "none". */
export const stockIssueReturnsOf: StockIssueReturnReader = (stockIssueId) => read(stockIssueId);
