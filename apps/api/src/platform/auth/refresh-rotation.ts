// What a presented refresh token is to its session, and what the session holds after a renewal
// (ADR-006, amended 2026-12-23). Pure, so the rule can be read and tested in one place.
//
// THE PROBLEM. Every renewal used to spend its token at once. A phone that lost the answer came back
// with the token before it and read as a thief: the session was closed and the administrators were
// alerted, dozens of times a day. Browsers lose it routinely. Chromium keeps a new cookie in memory
// for about half a minute before writing it to disk, so an app swiped away in that time starts again
// from the old one; a page closed or reloaded while its renewal is in flight never gets the answer.
//
// THE RULE. A token stays good until the one issued in its place has itself been exchanged. The
// browser that holds the new one retires the old with its next exchange; the browser that lost it
// can still come back. Anything older is a copy somebody else is using, and closes the session.
//
// AND THE CURRENT TOKEN IS EXCHANGED AT MOST ONCE A MINUTE, longer than a browser takes to write a
// cookie down. Several page loads in a row would otherwise leave the disk more than one token behind.
// The previous one is exchanged each time it comes back, whatever the age of the current one;
// `PREVIOUS_TOKEN_LIMIT` (auth.service.ts) says how often.
//
// OF TWO RENEWALS AT ONCE WITH ONE TOKEN, ONE EXCHANGES IT. The other is answered with the token it
// sent: both answers go to the same browser, in either order, and both tokens are good.
import { type SessionDoc } from './session.model';

/** Used hashes kept per session; a replay of one older than these is an unknown token, refused. */
const USED_HASHES_KEPT = 20;

/** A token younger than this is renewed as it is, not exchanged for another. */
export const MIN_TOKEN_AGE_MS = 60_000;

type Tokens = Pick<SessionDoc, 'currentTokenHash' | 'usedTokenHashes' | 'rotatedAt'>;

/**
 * - `current`: the newest token issued.
 * - `previous`: the one it was issued for. The last of `usedTokenHashes`, always (`exchanged`).
 * - `reused`: anything before that, or a newer one that was given up for lost.
 */
export type TokenStanding = 'current' | 'previous' | 'reused';

export const standingOf = (session: Tokens, presentedHash: string): TokenStanding => {
  if (session.currentTokenHash === presentedHash) return 'current';
  return session.usedTokenHashes.at(-1) === presentedHash ? 'previous' : 'reused';
};

/**
 * Whether the presented token is renewed as it is, with no other issued in its place: the current one
 * while it is young, and the previous one when `lostRace`, that is when another renewal exchanged it
 * while this one was being answered. Exchanged again, it would spend the token the browser has just
 * been given. Not for a previous token that comes later, however soon: a copy that sent it every
 * minute would stay beside its owner for good.
 */
export const keepsItsToken = (
  session: Tokens,
  standing: TokenStanding,
  { now, lostRace }: { now: Date; lostRace: boolean },
): boolean => {
  if (standing === 'previous') return lostRace;
  return (
    standing === 'current' &&
    session.rotatedAt !== undefined &&
    now.getTime() - session.rotatedAt.getTime() < MIN_TOKEN_AGE_MS
  );
};

/**
 * The session's tokens after `presentedHash` is exchanged for `issuedHash`. The presented one goes
 * last among the used, which is what makes it the `previous` of the next renewal. When it was the
 * previous already, the token it is answered in place of was lost on the way: that one is spent too,
 * and closes the session if somebody does hold it and sends it.
 */
export const exchanged = (
  session: Tokens,
  presentedHash: string,
  issuedHash: string,
  now: Date,
): Required<Tokens> => {
  const spent = [...session.usedTokenHashes, session.currentTokenHash].filter(
    (hash) => hash !== presentedHash,
  );
  return {
    currentTokenHash: issuedHash,
    usedTokenHashes: [...spent, presentedHash].slice(-USED_HASHES_KEPT),
    rotatedAt: now,
  };
};
