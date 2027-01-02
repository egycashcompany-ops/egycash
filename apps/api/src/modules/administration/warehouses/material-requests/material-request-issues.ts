// "Is a stock issue of this request in draft?" (P6 plan §1.3 item 3, §7.5) — asked by the cancel of an
// approved request, which waits for its store to let the draft go, and by the record, which says so.
//
// The stock issues import the requests and never the other way round, so the question is inverted as an
// order's about its receipts is (`purchase-order-receipts.ts`): this file holds the reader that the issues
// register at module load, and answers "none" while nobody has.
import type { ClientSession } from 'mongoose';

/** A draft issue of a request, which has no number: whoever wrote it, and the Cairo day it was begun. */
export interface MaterialRequestDraftIssue {
  writtenBy: string;
  day: string;
}

/** An act that writes on the answer asks inside its transaction; the record asks without one. */
export type MaterialRequestIssueReader = (
  materialRequestId: string,
  session?: ClientSession,
) => Promise<readonly MaterialRequestDraftIssue[]>;

let read: MaterialRequestIssueReader = () => Promise.resolve([]);

/** Called once, at module load, by the feature that writes stock issues. */
export const registerMaterialRequestIssueReader = (reader: MaterialRequestIssueReader): void => {
  read = reader;
};

/** The drafts of the request now. A reader that fails, fails the act: it is never read as "none". */
export const draftIssuesOf: MaterialRequestIssueReader = (materialRequestId, session) =>
  read(materialRequestId, session);
