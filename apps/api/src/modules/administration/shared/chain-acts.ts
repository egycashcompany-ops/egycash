// What a record offers of a decision and a return (design §5.1.4, §5.2), one answer for every document
// on an approval chain. Moved from the purchase request's rules before a second document needed it
// (P4.5a). Pure, and shared, so it imports no feature.
import { type ActJudgement } from './lifecycle';
import { pairBarring, type ChainAct, type PairFacts } from './separation-of-duties';

/** Stands in for a document's `.approve` within its own reach (ADR-041 decision 6). */
export const APPROVAL_OVERRIDE = 'approval.override';

/** Why a decision or a return is shown and not offered. */
export type ChainActReason = 'outOfReach' | 'separationOfDuties' | 'notYourStep';

/** The reader's place on the current round, as the engine's trail gives it. */
export interface ViewerPlace {
  viewerMayDecide: boolean;
  viewerMayOverride: boolean;
}

/**
 * The act as this reader has it, or null for one who holds neither key. The reasons are asked in the
 * order the route refuses them, so a button's words say what pressing it would answer: reach before
 * the pairs, the pairs before the rung.
 */
export const judgeChainAct = (
  act: ChainAct,
  reader: {
    document: PairFacts;
    userId: string;
    /** The document's own `.approve`. */
    approve: string;
    holds: (key: string) => boolean;
    /**
     * Whether the key's own scope, as the top bar narrows it (ADR-028), reads the document: its route
     * loads it under `approve`'s, then the override's, and the engine's flags never look at that.
     */
    loads: (key: string) => boolean;
    /** Null while the document holds no pin, so nobody may decide it. */
    place: ViewerPlace | null;
  },
): ActJudgement => {
  const keys = [reader.approve, APPROVAL_OVERRIDE].filter(reader.holds);
  const own = keys[0];
  if (own === undefined) return null;
  const mayDecide = reader.place?.viewerMayDecide === true;
  const mayOverride = reader.place?.viewerMayOverride === true;
  const permission =
    mayDecide || !keys.includes(APPROVAL_OVERRIDE) ? reader.approve : APPROVAL_OVERRIDE;
  const refused = (reason: ChainActReason): ActJudgement => ({
    permission,
    enabled: false,
    reason,
  });
  if (!keys.some(reader.loads)) return refused('outOfReach');
  if (pairBarring(reader.document, reader.userId, act) !== null) {
    return refused('separationOfDuties');
  }
  if (!mayDecide && !mayOverride) return refused('notYourStep');
  return { permission, enabled: true, reason: null };
};
