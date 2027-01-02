// The drafts of people who have left (P6 plan §7.10; OD-44 A): each morning every draft whose requester HR
// has marked as having left is cancelled. Nobody is there to finish it, and while a material request's stands
// it keeps its store from being retired. Only a positive answer cancels: a person the directory does not know,
// or no answer at all while HR is absent, leaves the draft as it is. A request that left draft is not read:
// the department still needs the goods.
//
// WHO ASKS, AND WHOSE DRAFTS THEY ARE, ARE HANDED IN. `shared/` imports neither kind of request, nor the people:
// each kind gives its collection and its audit row, in its own `-leavers.ts`, and the module's file puts them
// together. The cancel is a draft's cancel done by nobody: it tells nobody and is no event, as no draft's is.
// EACH KIND IS A RUN OF ITS OWN, with its own line in the log: one that fails holds nothing of the other back,
// and fails the task at its end, for the scheduler to retry.
import { type Types } from 'mongoose';
import { AppError } from '../../../shared/errors';
import { PENDING_APPROVAL_PAGE } from './approval-host';
import { runDailySweep } from './daily-sweep';

/** The scheduled task, as the manifest declares it and as the row of each cancel names it. */
export const LEAVER_DRAFTS_TASK = 'administration.leaverDrafts';
/** Why the draft ended, as its record says it (P6Q-6). */
const LEAVER_CANCEL_REASON = 'انتهاء خدمة مقدم الطلب';

/** What the task reads of a draft: whose it is, and the version it is cancelled at. */
interface LeaverDraft {
  _id: Types.ObjectId;
  __v: number;
  requesterEmployeeId: Types.ObjectId;
}

/** What the cancel of a leaver's draft sets, on a request of either kind: nobody ended it. */
interface LeaverCancelSet {
  status: 'cancelled';
  cancelledAt: Date;
  cancelledByUserId: null;
  cancelReason: string;
}

/** A kind of request's collection, as far as the task uses it. */
interface DraftStore<Doc> {
  ensureCollection: () => Promise<void>;
  /** One page of its drafts, after `lastId` in `_id` order. */
  draftsAfter: (lastId: Types.ObjectId | null) => Promise<Doc[]>;
  /** Writes the draft at the version given, and only while it is one. */
  updateById: (
    id: string,
    set: LeaverCancelSet,
    meta: { by: null; version: number },
  ) => Promise<Doc>;
}

/** One kind of request, as the task reads and ends its drafts. */
export interface LeaverDrafts {
  /** Its run, as the log lines and the failure name it. */
  name: string;
  /** The field a log line gives a draft's id in. */
  idField: string;
  pageAfter: (lastId: Types.ObjectId | null) => Promise<LeaverDraft[]>;
  /** Cancels one. False when another act reached it first: it is left to the next day. */
  cancel: (draft: LeaverDraft) => Promise<boolean>;
}

/** One kind's drafts, by its collection and by the audit row of its cancel, which names this task. */
export const leaverDraftsOf = <Doc extends LeaverDraft>({
  store,
  audit,
  ...names
}: Pick<LeaverDrafts, 'name' | 'idField'> & {
  store: DraftStore<Doc>;
  audit: (before: { status: 'draft' }, after: Doc, source: string) => Promise<void>;
}): LeaverDrafts => ({
  ...names,
  pageAfter: (lastId) => store.draftsAfter(lastId),
  cancel: async ({ _id, __v: version }) => {
    await store.ensureCollection();
    const set: LeaverCancelSet = {
      status: 'cancelled',
      cancelledAt: new Date(),
      cancelledByUserId: null,
      cancelReason: LEAVER_CANCEL_REASON,
    };
    let after: Doc;
    try {
      after = await store.updateById(String(_id), set, { by: null, version });
    } catch (error) {
      // Saved, sent or ended since the page was read. Anything else is a failure, and is counted as one.
      if (error instanceof AppError) return false;
      throw error;
    }
    await audit({ status: 'draft' }, after, LEAVER_DRAFTS_TASK);
    return true;
  },
});

/** Which of these employees have left: the people feature's answer. */
type LeaversAmong = (employeeIds: readonly string[]) => Promise<ReadonlySet<string>>;

/** One run over the drafts of one kind, the requesters of each page asked about together. */
const sweepDrafts = async (kind: LeaverDrafts, leaversAmong: LeaversAmong): Promise<void> => {
  let left: ReadonlySet<string> = new Set();
  await runDailySweep<LeaverDraft, 'cancelled' | 'moved' | 'kept'>({
    name: kind.name,
    noun: 'draft',
    idField: kind.idField,
    counts: { cancelled: 0, moved: 0, kept: 0 },
    pageSize: PENDING_APPROVAL_PAGE,
    pageAfter: async (lastId) => {
      const page = await kind.pageAfter(lastId);
      left = await leaversAmong(page.map(({ requesterEmployeeId }) => String(requesterEmployeeId)));
      return page;
    },
    sweep: async (draft) => {
      if (!left.has(String(draft.requesterEmployeeId))) return 'kept';
      return (await kind.cancel(draft)) ? 'cancelled' : 'moved';
    },
  });
};

/** The task: one run a kind, in turn, and a failure at the end when any of them failed. */
export const cancelLeaversDrafts = async (
  kinds: readonly LeaverDrafts[],
  leaversAmong: LeaversAmong,
): Promise<void> => {
  const failures: unknown[] = [];
  for (const kind of kinds) {
    try {
      await sweepDrafts(kind, leaversAmong);
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length > 0) {
    throw new AggregateError(
      failures,
      failures.map((one) => (one instanceof Error ? one.message : String(one))).join('; '),
    );
  }
};
