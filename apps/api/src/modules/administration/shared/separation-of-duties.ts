// The separation-of-duties pairs of a document on an approval chain (design §6.6, OD-21 B): who may
// not decide it, or return it, whatever key, override or delegation they act under. Moved from the
// purchase request's rules (P2.4) before a second document needed them (P4 plan §1.4 item 7), and
// asked there still: a document hands in its people and its current round, and never its feature.
//
// Pure: the caller's login id is compared with ids the document stores.
import { ErrorCodes, type AdministrationSeparationOfDutiesPair } from '@ecms/contracts';
import { AppError } from '../../../shared/errors';

/** What the pairs read of a document: the three roles of pair A1, and the current round. */
export interface PairFacts {
  requesterUserId: unknown;
  createdBy: unknown;
  submittedBy: unknown;
  approvalSteps: readonly { deciderUserId: unknown }[];
}

/**
 * Pair A1's set (design §6.6): the document's requester, creator and submitter, each once — whom
 * no rung of its chain counts as an approver. On a purchase request the three are one person,
 * since only the requester creates, edits and submits it (P2 plan §1.2 item 22).
 */
export const pairA1Of = (
  document: Pick<PairFacts, 'requesterUserId' | 'createdBy' | 'submittedBy'>,
): string[] => [
  ...new Set(
    [document.requesterUserId, document.createdBy, document.submittedBy].flatMap((id) =>
      id === null || id === undefined ? [] : [String(id)],
    ),
  ),
];

/** Pair A1 (design §6.6): the document's requester, creator or submitter never decides or returns it. */
export const inPairA1 = (document: PairFacts, userId: string): boolean =>
  pairA1Of(document).includes(userId);

/** Pair B1 (design §6.6): one person decides one rung per round — the current round only. */
export const inPairB1 = (document: PairFacts, userId: string): boolean =>
  document.approvalSteps.some(
    (entry) => entry.deciderUserId !== null && String(entry.deciderUserId) === userId,
  );

/**
 * 403 `ADMINISTRATION_SEPARATION_OF_DUTIES`, `actor` · the pair, or null (design §6.6, OD-21 B):
 * A1 on every decision and every return, B1 on a decision only — a return decides no rung. Asked
 * of the caller's login id, whatever key, override or delegation they act under, so the pairs bind
 * override holders and delegates too. B1 reads the current round alone: a return archives the
 * round, and the next one starts with nobody barred by it.
 */
export const separationOfDutiesRefusal = (
  document: PairFacts,
  userId: string,
  act: { pairB1: boolean },
): AppError | null => {
  const pair: AdministrationSeparationOfDutiesPair | null = inPairA1(document, userId)
    ? 'A1'
    : act.pairB1 && inPairB1(document, userId)
      ? 'B1'
      : null;
  if (pair === null) return null;
  const message =
    pair === 'A1'
      ? 'the requester, creator or submitter of a request never decides or returns it'
      : 'one person decides one rung of a round';
  return new AppError(ErrorCodes.ADMINISTRATION_SEPARATION_OF_DUTIES, 403, message, {
    details: [{ field: 'actor', code: pair, message }],
  });
};
