// The loop of a module's daily sweep: every document of a set, a page at a time, each swept on its own,
// so that every module's pages, counts and fails by one rule. Administrative Affairs wrote it for its
// purchase requests and RFQs; Marketing's contracts use it too.
//
// A PAGE IS READ AFTER THE LAST ID, never at an offset: an act that moves a document out of the set
// mid-run then neither skips nor repeats another. ONE DOCUMENT THAT CANNOT BE SWEPT is logged and
// passed over, so it never silences the ones after it; the run then fails once it has swept the
// rest, so the scheduler records it and retries, and what a notice's idempotency key says was sent
// is not sent again. A RUN ENDS WITH ONE LINE of what it did, as the scheduler keeps only whether
// it failed.
import { type Types } from 'mongoose';
import { logger } from '../../infrastructure/logging/logger';

export interface DailySweep<Doc extends { _id: Types.ObjectId }, Outcome extends string> {
  /** The module whose log lines these are. */
  module: string;
  /** The sweep as its log lines and its failure name it, «the purchase-request sweep». */
  name: string;
  /** One document of its set, in the same lines: «request». */
  noun: string;
  /** The field a log line gives a document's id in. */
  idField: string;
  /** What sweeping one document may come to, each at 0. */
  counts: Record<Outcome, number>;
  /** The rows of a full page: a shorter one is the last. */
  pageSize: number;
  /** One page in `_id` order: from the start for null, else after `lastId`. */
  pageAfter: (lastId: Types.ObjectId | null) => Promise<Doc[]>;
  /** One document. It throws when the document could not be read or its people told. */
  sweep: (doc: Doc) => Promise<Outcome>;
}

/** One run over the whole set. It throws at its end when a document could not be swept. */
export const runDailySweep = async <Doc extends { _id: Types.ObjectId }, Outcome extends string>({
  module,
  name,
  noun,
  idField,
  counts,
  pageSize,
  pageAfter,
  sweep,
}: DailySweep<Doc, Outcome>): Promise<void> => {
  const done = { ...counts };
  let swept = 0;
  let failed = 0;
  let lastId: Types.ObjectId | null = null;
  let more = true;
  while (more) {
    const page: Doc[] = await pageAfter(lastId);
    for (const doc of page) {
      swept += 1;
      try {
        done[await sweep(doc)] += 1;
      } catch (err) {
        failed += 1;
        logger.warn(
          { module, [idField]: String(doc._id), err },
          `${name} could not sweep one ${noun}`,
        );
      }
    }
    more = page.length === pageSize;
    lastId = page.at(-1)?._id ?? lastId;
  }
  const results: Record<string, number> = { swept, ...done, failed };
  logger.info({ module, ...results }, `${name} is done`);
  if (failed > 0) throw new Error(`${name} could not sweep ${String(failed)} ${noun}(s)`);
};
