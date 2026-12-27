// The separation-of-duties pairs (design §6.6, OD-21 B): who may not decide a document on an approval
// chain, return it, or post one that is posted by a second person, whatever key, override or delegation
// they act under. Moved from the purchase request's rules (P2.4) before a second document needed them
// (P4 plan §1.4 item 7), and asked there still: a document hands in its people and its current round,
// and never its feature.
//
// Pure: the caller's login id is compared with ids the document stores.
import { ErrorCodes, type AdministrationSeparationOfDutiesPair } from '@ecms/contracts';
import { AppError } from '../../../shared/errors';

/** What the pairs read of a document: its people, whichever it has, and the current round. */
export interface PairFacts {
  requesterUserId?: unknown;
  createdBy: unknown;
  submittedBy: unknown;
  /** Who chose the offer a purchase order buys. */
  awardedByUserId?: unknown;
  approvalSteps: readonly { deciderUserId: unknown }[];
}

const idsOf = (people: readonly unknown[]): string[] => [
  ...new Set(people.flatMap((id) => (id === null || id === undefined ? [] : [String(id)]))),
];

/**
 * Pair A1's set (design §6.6): the document's requester, creator and submitter, each once — whom
 * no rung of its chain counts as an approver. On a purchase request the three are one person,
 * since only the requester creates, edits and submits it (P2 plan §1.2 item 22).
 */
export const pairA1Of = (
  document: Pick<PairFacts, 'requesterUserId' | 'createdBy' | 'submittedBy'>,
): string[] => idsOf([document.requesterUserId, document.createdBy, document.submittedBy]);

/** The pairs of a document on a chain; the others keep somebody off a posting (P5 plan §7.12). */
type ChainPair = 'A1' | 'B1' | 'B3';
type PostingPair = Exclude<AdministrationSeparationOfDutiesPair, ChainPair>;

/** Whom each pair names on a document (design §6.6). */
const NAMED_BY: Readonly<Record<ChainPair, (document: PairFacts) => string[]>> = {
  A1: pairA1Of,
  // One person decides one rung per round: the current round alone, since a return archives it and
  // the next one starts with nobody barred by it.
  B1: ({ approvalSteps }) => idsOf(approvalSteps.map(({ deciderUserId }) => deciderUserId)),
  B3: ({ awardedByUserId }) => idsOf([awardedByUserId]),
};

/** What a person is asked to do on a document's chain. */
export type ChainAct = 'decide' | 'return';

/**
 * Which pairs bind each act, in the order they are named to whoever two of them bar. A return decides
 * no rung and approves nobody's choice, so A1 alone binds it.
 */
const BINDING: Readonly<Record<ChainAct, readonly ChainPair[]>> = {
  decide: ['A1', 'B1', 'B3'],
  return: ['A1'],
};

/**
 * Everybody the pairs keep off an act on this document, each once: whom a rung cannot wait on. A
 * submission asks it of a draft with the caller as its submitter, before anybody has decided.
 */
export const barredFrom = (document: PairFacts, act: ChainAct): string[] => [
  ...new Set(BINDING[act].flatMap((pair) => NAMED_BY[pair](document))),
];

const SAID: Readonly<Record<AdministrationSeparationOfDutiesPair, string>> = {
  A1: 'the requester, creator or submitter of a document never decides or returns it',
  B1: 'one person decides one rung of a round',
  B3: 'whoever chose the offer an order buys never decides it',
  OB1: 'whoever wrote or edited an opening balance never posts it',
  A2: 'whoever approved an order never posts its goods receipt',
};

/** 403 `ADMINISTRATION_SEPARATION_OF_DUTIES`, `actor` · the pair. */
const refusedBy = (pair: AdministrationSeparationOfDutiesPair): AppError => {
  const message = SAID[pair];
  return new AppError(ErrorCodes.ADMINISTRATION_SEPARATION_OF_DUTIES, 403, message, {
    details: [{ field: 'actor', code: pair, message }],
  });
};

/**
 * The pair that keeps `userId` off the act, or null (design §6.6, OD-21 B). Asked of the caller's
 * login id, whatever key, override or delegation they act under, so the pairs bind override holders
 * and delegates too.
 */
export const pairBarring = (document: PairFacts, userId: string, act: ChainAct): ChainPair | null =>
  BINDING[act].find((pair) => NAMED_BY[pair](document).includes(userId)) ?? null;

/** The refusal of a decision or a return, or null. */
export const separationOfDutiesRefusal = (
  document: PairFacts,
  userId: string,
  act: ChainAct,
): AppError | null => {
  const pair = pairBarring(document, userId, act);
  return pair === null ? null : refusedBy(pair);
};

/** The refusal of a posting by one of those `pair` keeps off it, `barred`, or null. */
export const postingPairRefusal = (
  pair: PostingPair,
  barred: readonly unknown[],
  userId: string,
): AppError | null => (idsOf(barred).includes(userId) ? refusedBy(pair) : null);
