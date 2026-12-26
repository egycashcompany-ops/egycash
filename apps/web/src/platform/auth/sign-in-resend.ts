// A sign-in that met no answer, tried again by itself (ADR-044, decision 5).
//
// A sign-in page is left open: opened at home and used at work, or behind another app. The phone has
// changed network meanwhile, so the first request goes out on a connection that no longer exists
// and fails at once, while the next one opens its own and goes through. Seen in the morning rush of
// 2026-12-24: the page said the server could not be reached, and a second tap, seconds later,
// signed in. The page then made that second attempt itself, once and at once. Two mornings later
// phones still met the message with the server up: a tap on the fingerprint asks for a challenge
// first when the page has been open a while, and that request was not sent again; and a phone moving
// from its own data to a wifi has no network for some seconds, longer than one repeat at once.
//
// So what a person tapped is kept trying for `TRY_FOR_MS`: the api is asked (`askApi`) until it
// answers, and the request goes out again only then. Each tap is an ATTEMPT (`signInAttempts`): it
// says when it is taking long, and it can be withdrawn. Leaving the screen withdraws it, and so does
// signing in the other way: its request is cut, nothing more of it is sent, and no answer of it
// signs anybody in, on a screen they have since moved on to or as somebody else.
import { useEffect, useState } from 'react';
import { unansweredAs } from '../../shared/lib/api-client';
import { PROBE_TIMEOUT_MS, askApi } from '../offline/connectivity';

/** How long after its first failure what a person tapped is still sent again. */
export const TRY_FOR_MS = 20_000;

/** The pause after a silent probe, and before a third send. */
export const TRY_EVERY_MS = 2_000;

/**
 * How many times one request is sent, the first included. Not «as often as the time allows»: a
 * request whose answer was lost did arrive, and a mistyped password that arrives counts toward the
 * account lockout each time (five wrong ones by default).
 */
export const MOST_SENDS = 3;

/** A request still waiting its turn, or failing, after this long is a page's that slept: nobody waits. */
export const NOBODY_WAITS_AFTER_MS = 60_000;

/** A tap still unanswered after this long is told why it is waiting. */
export const SLOW_AFTER_MS = 3_000;

const withdrawn = (signal: AbortSignal | undefined): boolean => signal?.aborted === true;

/** Settled after `ms`, or as soon as `signal` is aborted. */
const pause = (ms: number, signal: AbortSignal | undefined): Promise<void> =>
  new Promise((resolve) => {
    if (withdrawn(signal)) {
      resolve();
      return;
    }
    const done = (): void => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener('abort', done);
  });

/** `false` once `signal` is aborted; without one, never settled. */
const givenUp = (signal: AbortSignal | undefined): Promise<false> =>
  new Promise((resolve) => {
    signal?.addEventListener('abort', () => resolve(false), { once: true });
  });

/**
 * Whether the api answers by `until`. A phone that sleeps in the middle wakes hours later, with a
 * network: its answer then is for nobody, so an answer counts only within a probe of `until`.
 */
const apiAnswers = async (until: number, signal: AbortSignal | undefined): Promise<boolean> => {
  while (!withdrawn(signal)) {
    // A probe can hang for ten seconds: an attempt withdrawn meanwhile does not wait for it.
    if (await Promise.race([askApi(), givenUp(signal)]))
      return !withdrawn(signal) && Date.now() <= until + PROBE_TIMEOUT_MS;
    if (Date.now() + TRY_EVERY_MS > until) return false;
    await pause(TRY_EVERY_MS, signal);
  }
  return false;
};

/**
 * Send a request, and again while it meets no answer, each time once the api answers its probe.
 *
 * With a `signal` somebody is waiting on it (a tap's attempt, or a page just opened), and it is kept
 * trying for `TRY_FOR_MS`, until the signal is aborted. Without one nobody is: one probe, and one
 * repeat if the api answers it.
 *
 * Only for a request whose repeat harms nothing if the first did arrive and only its answer was
 * lost: a password opens another session, a passkey's spent challenge is refused as expired, a
 * challenge asked for twice is one that expires unused. Never for the steps that take a code
 * (`totpChallengeRequest`, `completePortalChallenge`): a backup code or the portal's is spent by the
 * first, and its repeat would tell the person the code was wrong. A refusal is an answer, and is
 * never sent again; neither is a request its attempt withdrew. With the api silent to the end the
 * last failure stands.
 */
export const resendUnanswered = async <R>(
  send: () => Promise<R>,
  signal?: AbortSignal | undefined,
): Promise<R> => {
  const asked = Date.now();
  let until = 0;
  for (let sent = 1; ; sent += 1) {
    try {
      return await send();
    } catch (error) {
      if (unansweredAs(error) === null || sent === MOST_SENDS) throw error;
      const now = Date.now();
      if (sent === 1) {
        if (now - asked > NOBODY_WAITS_AFTER_MS) throw error;
        until = now + (signal === undefined ? 0 : TRY_FOR_MS);
      } else {
        if (now >= until) throw error;
        // The first repeat goes out as soon as the api answers. Failing again just after an answer,
        // the network is coming and going, and gets a moment.
        await pause(TRY_EVERY_MS, signal);
      }
      if (!(await apiAnswers(until, signal))) throw error;
    }
  }
};

// ── One tap ──────────────────────────────────────────────────────────────────

/** One press of «دخول», or of the fingerprint. */
export interface SignInAttempt {
  /**
   * Aborted when the attempt is withdrawn. Its requests carry it, and whoever awaits them asks it
   * before acting on an answer, or on a failure: both are then nobody's.
   */
  signal: AbortSignal;
  /** Wait on one of the attempt's requests; taking long, the screen is told. */
  waitOn: <R>(request: Promise<R>) => Promise<R>;
}

export interface SignInAttempts {
  /** A tap: the attempt before it, if one is still going, is withdrawn. */
  begin: () => SignInAttempt;
  /** Withdraw the attempt under way, if there is one. */
  withdraw: () => void;
}

/** A screen's attempts, one at a time. `onSlow` hears when the one under way starts and stops taking long. */
export const signInAttempts = (onSlow: (slow: boolean) => void): SignInAttempts => {
  let current: AbortController | null = null;
  const withdraw = (): void => {
    current?.abort();
    current = null;
  };
  const begin = (): SignInAttempt => {
    withdraw();
    const controller = new AbortController();
    current = controller;
    const { signal } = controller;
    const waitOn = async <R>(request: Promise<R>): Promise<R> => {
      if (signal.aborted) return request;
      const timer = setTimeout(() => onSlow(true), SLOW_AFTER_MS);
      const quiet = (): void => {
        clearTimeout(timer);
        onSlow(false);
      };
      // Withdrawn, it is quiet at once: a request can take its time to end. And only then: by the
      // time it has ended, the next attempt may be the one taking long.
      signal.addEventListener('abort', quiet, { once: true });
      try {
        return await request;
      } finally {
        if (!signal.aborted) quiet();
        signal.removeEventListener('abort', quiet);
      }
    };
    return { signal, waitOn };
  };
  return { begin, withdraw };
};

/** `signInAttempts` for a screen: the one under way is withdrawn when the screen goes away. */
export const useSignInAttempts = (): SignInAttempts & { slow: boolean } => {
  const [slow, setSlow] = useState(false);
  const [attempts] = useState(() => signInAttempts(setSlow));
  useEffect(() => () => attempts.withdraw(), [attempts]);
  return { ...attempts, slow };
};
