// The daily sweep of the documents waiting on their chains (P2 plan §11.2; OD-61 A; ADR-041 decision 3):
// whom a document waits on is reminded once its wait has crossed a Cairo day, and one that nobody can
// decide is reported. Written for the purchase requests, then again for the orders, and moved here when
// the stock adjustments came (P5 plan §11.2). Each document hands in whom it waits on and its two sends,
// which stay beside its own notices.
//
// IT ONLY NOTIFIES: no document is written and no audit row recorded. The notices' keys name the document,
// the round's first unsettled rung and the Cairo date, so a rerun that day, a retry of a failed run, or
// the decision's stuck notice earlier that day sends nothing again.
import { type Types } from 'mongoose';
import { logger } from '../../../infrastructure/logging/logger';
import { PENDING_APPROVAL_PAGE } from './approval-host';
import { remindsOn } from './approval-trail';
import { firstUnsettledRung } from './approvals';
import { cairoYmd } from './cairo-day';
import { runDailySweep } from './daily-sweep';
import { type ChainStop } from './notices';

/** What the sweep reads of a document itself: when its wait began, and the rungs its round has settled. */
interface OnAChain {
  _id: Types.ObjectId;
  submittedAt: Date | null;
  approvalSteps: readonly { stepIndex: number; decidedAt: Date }[];
}

/** What a sweep needs of one kind of document on a chain. */
export interface ApprovalSweep<Doc extends OnAChain> {
  /** The sweep as its log lines and its failure name it, «the purchase-order sweep». */
  name: string;
  /** One document of its set, in the same lines: «order». */
  noun: string;
  /** The field a log line gives a document's id in. */
  idField: string;
  /** One page of those that wait, after `lastId` in `_id` order. */
  pageAfter: (lastId: Types.ObjectId | null) => Promise<Doc[]>;
  /** Whom it waits on now, less those its pairs bar; null once its department's copy left its branch. */
  approversOf: (doc: Doc) => Promise<string[] | null>;
  /** What the log says of one whose copy left its branch. */
  movedMessage: string;
  /** Its two sends, which throw: a failed one fails the run, for the scheduler to retry. */
  remind: (doc: Doc, approvers: readonly string[], stop: ChainStop) => Promise<void>;
  stuck: (doc: Doc, stop: ChainStop) => Promise<void>;
}

/** What one document's sweep did: whom it told, or why nobody. */
type Swept = 'reminded' | 'stuck' | 'notDue' | 'copyMoved';

/** One document: its approvers reminded, or, with none, the stuck notice, or nothing. */
const sweepOne = async <Doc extends OnAChain>(
  { idField, approversOf, movedMessage, remind, stuck }: ApprovalSweep<Doc>,
  doc: Doc,
  today: string,
): Promise<Swept> => {
  const approvers = await approversOf(doc);
  if (approvers === null) {
    // Every act on it is refused `copyMoved` until an operator's fix (design §7.6): nobody to tell.
    logger.warn({ module: 'administration', [idField]: String(doc._id) }, movedMessage);
    return 'copyMoved';
  }
  const stop = { firstUnsettled: firstUnsettledRung(doc.approvalSteps), cairoDay: today };
  // Before the day is asked: one that nobody can decide is reported whatever day its wait began.
  if (approvers.length === 0) {
    await stuck(doc, stop);
    return 'stuck';
  }
  if (!remindsOn(doc, today)) return 'notDue';
  await remind(doc, approvers, stop);
  return 'reminded';
};

/**
 * One run over every document of a kind that waits on its chain, at `now`: one instant, so every notice
 * of a run carries the same Cairo date, whenever its last page is read.
 */
export const sweepApprovals = async <Doc extends OnAChain>(
  sweep: ApprovalSweep<Doc>,
  now: Date,
): Promise<void> => {
  const today = cairoYmd(now);
  const { name, noun, idField, pageAfter } = sweep;
  await runDailySweep<Doc, Swept>({
    name,
    noun,
    idField,
    counts: { reminded: 0, stuck: 0, notDue: 0, copyMoved: 0 },
    pageSize: PENDING_APPROVAL_PAGE,
    pageAfter,
    sweep: (doc) => sweepOne(sweep, doc, today),
  });
};
