// The two steps around a decision that every document on a chain takes the same way: how whoever
// decides it, or returns it for amendment, reaches it, and who hears that it now waits on the next
// rung. The purchase requests, the orders and the adjustments each held a copy; the material requests
// would have been the fourth (P6.0). What a decision writes, and what follows the one that settles the
// chain, stay each document's own; what a record offers of a decision is `chain-acts.ts`. The morning's
// sweep (`approval-sweep.ts`) chooses whom to tell in the same way, and is not written over this: it must
// fail when it cannot read them, and a decision must not.
import { NotFoundError } from '../../../shared/errors';
import {
  hasPermission,
  scopeSelector,
  type AuthContext,
  type ScopeSelector,
} from '../../../shared/types';
import { approvalNotPending, firstUnsettledRung } from './approvals';
import { cairoYmd } from './cairo-day';
import { APPROVAL_OVERRIDE } from './chain-acts';
import { assertCurrentVersion } from './master-data';
import { type ChainStop } from './notices';

/** How one kind of document is reached by whoever decides it. */
export interface ChainDoor<S extends string, D extends { status: S; __v: number }> {
  /** The document in the words of a refusal: «purchase order». */
  name: string;
  /** Its `.approve` key. */
  approve: string;
  /** Whether a document in this status waits on a decision. */
  pending: Readonly<Record<S, boolean>>;
  /** The document within a scope, or null. */
  find: (id: string, scope: ScopeSelector) => Promise<D | null>;
}

/**
 * The document that a decision or a return is asked of: under `.approve`'s scope, then, when that finds
 * nothing, the override's, each only if the caller holds it, and 404 when neither finds it (P2 plan §8.3
 * step 1). A rung may be held below the branch, so neither key is asked to write to it (P4 plan §4.2):
 * the engine judges the caller's rungs from the document's Unit. Then whether it waits on a decision,
 * and its version. The scope that found it is the write's own filter.
 */
export const loadOnChain = async <S extends string, D extends { status: S; __v: number }>(
  door: ChainDoor<S, D>,
  id: string,
  { version }: { version: number },
  ctx: AuthContext,
): Promise<{ before: D; scope: ScopeSelector }> => {
  for (const key of [door.approve, APPROVAL_OVERRIDE]) {
    if (!hasPermission(ctx, key)) continue;
    const scope = scopeSelector(ctx, key);
    const before = await door.find(id, scope);
    if (before === null) continue;
    if (!door.pending[before.status]) throw approvalNotPending(before.status);
    assertCurrentVersion(before, version);
    return { before, scope };
  }
  throw new NotFoundError(`${door.name} not found`);
};

/** Whom one kind of document waits on, and its two notices, both best-effort. */
export interface NextRung<D> {
  /** The approvers of its live rung, less those its pairs bar; null when its copy left its branch. */
  approversOf: (doc: D) => Promise<string[] | null>;
  awaiting: (doc: D, approvers: string[]) => Promise<void>;
  stuck: (doc: D, stop: ChainStop) => Promise<void>;
}

/**
 * What follows a rung that leaves another to come, after its commit: the next one's approvers are told,
 * or, with nobody left to decide it, those who may step in, under the Cairo day, as the morning's run
 * tells them, so that the two say it once between them. A failed read of who to tell tells nobody, for
 * that is not «nobody can»: the decision stands.
 */
export const tellNextRung = async <
  D extends { approvalSteps: Parameters<typeof firstUnsettledRung>[0] },
>(
  doc: D,
  { approversOf, awaiting, stuck }: NextRung<D>,
): Promise<void> => {
  const approvers = await approversOf(doc).catch(() => null);
  if (approvers === null) return;
  if (approvers.length > 0) {
    await awaiting(doc, approvers);
    return;
  }
  await stuck(doc, {
    firstUnsettled: firstUnsettledRung(doc.approvalSteps),
    cairoDay: cairoYmd(new Date()),
  });
};
