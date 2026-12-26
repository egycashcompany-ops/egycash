// The sign-out made without the network (offline-mode design §3.8, S1 item 4).
//
// A deliberate sign-out ends the session on the server: `POST /auth/logout` revokes it and clears
// the refresh cookie. Without the network that call cannot be made, and the cookie this browser
// holds stays a live session: the next person to open the app on a shared phone would be resumed
// into it. So `useSignOut` signs the page out all the same and leaves a mark here,
// `localStorage['ecms.pendingSignOut']`, and the session is closed later through the browser's own
// cookie: a renewal with `presence: false` (not the person's activity, ADR-039), then the logout,
// with the token that renewal gave.
//
// - **While it is pending, nothing resumes.** The page starts signed out (`startPendingSignOut`,
//   from main.tsx), and the bootstrap (`bootstrapSession`) returns no session, whatever the
//   completion's own renewal answered.
// - **Every other tab of the browser signs out with the one that signed out**, offline too, so none
//   goes on showing the account: the `storage` event of the mark, or of `announceSignOut` when the
//   logout closed the session at once.
// - **It is completed at every app open and at every return to `online`**, once across tabs: under
//   the `ecms-pending-sign-out` Web Lock, re-read once the lock is held. A sign-out that left it
//   while the page was online (a `5xx`, a lost answer) tries it once more at once (`useSignOut`).
// - **A sign-in that opens a session drops it.** Its answer replaced the cookie, so renewing and
//   logging out would end the new person's session. The sign-in is sent under the same lock
//   (`signInTurn`), never beside a completion: a renewal answered after the sign-in would put the
//   old session's cookie back in the jar, and the logout after it would clear the new one.
// - **It is left only for the session behind the cookie.** Each sign-in that opens a session marks
//   itself the browser's latest (`ecms.latestSignIn`). A page whose own sign-in is no longer the
//   latest shows a session the cookie no longer holds (a tab that missed that session's sign-out):
//   its sign-out leaves nothing and announces nothing (`holdsLatestSignIn`), since the cookie, and
//   every tab that shows its session, are the later sign-in's.
// - **It holds nothing**: no account, no grant, nothing personal. Only that a sign-out is owed.
// - **It is idempotent.** A logout whose answer was lost leaves it pending; the next renewal is
//   then refused, the session being revoked, and that completes it.
// - **Where storage is refused** (blocked site data), nothing can be left, and the session closes
//   on the server's inactivity rule, as before.
import { type LoginResponse } from '@ecms/contracts';
import { ApiError, post, renewWithoutPresence, setAccessToken } from '../../shared/lib/api-client';
import { connectivity, isOnline } from '../offline/connectivity';
import { NOBODY_WAITS_AFTER_MS } from './sign-in-resend';

export const PENDING_SIGN_OUT_KEY = 'ecms.pendingSignOut';

/**
 * The Web Lock a completion and a sign-in take turns under, across every tab of the origin. The
 * name is part of the contract between builds, as `ecms-auth-refresh` is.
 */
export const PENDING_SIGN_OUT_LOCK = 'ecms-pending-sign-out';

/** Leave the pending sign-out: the session behind this browser's cookie is still to be closed. */
export const leavePendingSignOut = (): void => {
  try {
    window.localStorage.setItem(PENDING_SIGN_OUT_KEY, '1');
  } catch {
    // Storage refused: nothing can be owed past this page (see the top of this file).
  }
};

export const hasPendingSignOut = (): boolean => {
  try {
    return window.localStorage.getItem(PENDING_SIGN_OUT_KEY) !== null;
  } catch {
    return false;
  }
};

/** The session is closed, or the cookie is no longer the one that was signed out. */
export const dropPendingSignOut = (): void => {
  try {
    window.localStorage.removeItem(PENDING_SIGN_OUT_KEY);
  } catch {
    // Nothing was left.
  }
};

// ── Telling the other tabs ───────────────────────────────────────────────────

/** Where a sign-out that left nothing pending is announced: written, then removed at once. */
export const SIGNED_OUT_KEY = 'ecms.signedOut';

/**
 * Tell every other tab that the session they show was signed out here. The browser announces each
 * write to every tab of the origin but this one, so it is removed as soon as it is written: it
 * leaves nothing. A sign-out left pending needs none: its mark is announced the same way.
 */
export const announceSignOut = (): void => {
  try {
    window.localStorage.setItem(SIGNED_OUT_KEY, String(Date.now()));
    window.localStorage.removeItem(SIGNED_OUT_KEY);
  } catch {
    // Storage refused: the other tabs sign out at their next renewal, as before.
  }
};

// ── Whose session the cookie holds ───────────────────────────────────────────

/**
 * The sign-in that opened the session behind this browser's cookie: a fresh random value at each
 * one, nothing personal. Kept across sign-outs: a tab that loaded before a sign-in must never find
 * its own again.
 */
export const LATEST_SIGN_IN_KEY = 'ecms.latestSignIn';

const readLatestSignIn = (): string | null => {
  try {
    return window.localStorage.getItem(LATEST_SIGN_IN_KEY);
  } catch {
    return null;
  }
};

/**
 * The sign-in behind this page's session: the browser's latest when the page loaded, whose cookie
 * the bootstrap resumes, or the one this page made since.
 */
let pageSignIn: string | null = readLatestSignIn();

/**
 * Whether this page's session is still the one behind the cookie: no sign-in has replaced it since.
 * Not, and the cookie is a later sign-in's: a completion would log its person out.
 */
export const holdsLatestSignIn = (): boolean => readLatestSignIn() === pageSignIn;

/** A sign-in opened a session here: its cookie is the browser's now, and this page holds it. */
const noteSignIn = (): void => {
  pageSignIn = `${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
  try {
    window.localStorage.setItem(LATEST_SIGN_IN_KEY, pageSignIn);
  } catch {
    // Storage refused: nothing can be left pending either.
  }
};

// ── Taking turns ─────────────────────────────────────────────────────────────

/** The browser's lock manager, or null where Web Locks are absent (an older browser, the specs). */
const webLocks = (): Pick<LockManager, 'request'> | null => {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  return typeof locks?.request === 'function' ? locks : null;
};

/** Without Web Locks, one turn at a time in this tab. */
let tabTurns: Promise<unknown> = Promise.resolve();

/**
 * Run `work` in its turn: under the lock across tabs, or in this tab's queue without Web Locks. The
 * wait is not bounded: a completion holds the lock for one renewal and one logout, and a sign-in
 * sent beside it is the race this closes.
 */
const inTurn = async <T>(work: () => Promise<T>): Promise<T> => {
  const locks = webLocks();
  if (locks !== null) return await locks.request(PENDING_SIGN_OUT_LOCK, work);
  const turn = tabTurns.then(work, work);
  tabTurns = turn.catch(() => undefined);
  return await turn;
};

// ── Completing it ────────────────────────────────────────────────────────────

export type PendingSignOutOutcome =
  /** Nothing was owed: none was left, or a sign-in or another tab has dropped it. */
  | 'none'
  /** The session behind the cookie is closed: logged out now, or already refused. */
  | 'completed'
  /** No answer about it (no network, a 5xx, a rate limit): it stays, for the next trigger. */
  | 'unavailable';

/** What the page does once the session is known closed: it signs out too (main.tsx). */
let signedOutHere: () => void = () => undefined;

/** The logout's own refusal of the token: the session it names is already closed. */
const sessionAlreadyClosed = (error: unknown): boolean =>
  error instanceof ApiError && error.status === 401;

const complete = async (): Promise<PendingSignOutOutcome> => {
  // Re-read in the turn: another tab may have completed it, or a sign-in dropped it, meanwhile.
  if (!hasPendingSignOut()) return 'none';
  const renewal = await renewWithoutPresence();
  // A sign-in that was already out when this began has opened its session meanwhile, and dropped what
  // was owed: the cookie is that session's now, and not to be closed.
  if (!hasPendingSignOut()) return 'none';
  if (renewal === 'unavailable') return 'unavailable';
  if (renewal === 'renewed') {
    try {
      await post<void>('/auth/logout', {});
    } catch (error) {
      if (!sessionAlreadyClosed(error)) {
        // The renewal's token is this session's: no page that signed out keeps one.
        setAccessToken(null);
        return 'unavailable';
      }
    }
    setAccessToken(null);
  }
  // `signedOut` from the renewal: the cookie opens no session any more (revoked, expired,
  // idle-closed, or no cookie at all), which is all the sign-out asked.
  dropPendingSignOut();
  try {
    signedOutHere();
  } catch {
    // The page's own sign-out failing never keeps the pending one.
  }
  return 'completed';
};

/** The completion this tab has under way: everyone who asks meanwhile shares it. */
let completing: Promise<PendingSignOutOutcome> | null = null;

/** Complete the pending sign-out now, if one is left. Never rejects. */
export const completePendingSignOut = (): Promise<PendingSignOutOutcome> => {
  if (completing !== null) return completing;
  if (!hasPendingSignOut()) return Promise.resolve('none');
  completing = inTurn(complete)
    .catch((): PendingSignOutOutcome => 'unavailable')
    .finally(() => {
      completing = null;
    });
  return completing;
};

/**
 * Send a sign-in in its turn with any completion, and once the answer opened a session (the cookie
 * replaced) drop the pending sign-out and mark this sign-in the browser's latest. A sign-in that
 * only asked for the TOTP code, or that was refused, replaced nothing: the old session is still
 * owed its logout.
 *
 * With nothing pending it is sent at once: a completion runs only while one is left.
 */
export const signInTurn = async <R extends LoginResponse>(send: () => Promise<R>): Promise<R> => {
  const asked = Date.now();
  const signIn = async (): Promise<R> => {
    // The wait for the turn has no limit, and a phone can sleep through it. Hours later nobody is
    // waiting to be signed in: it ends as a sign-in that never reached the server.
    if (Date.now() - asked > NOBODY_WAITS_AFTER_MS) throw new TypeError('The turn came too late.');
    const response = await send();
    if (!response.totpRequired) {
      dropPendingSignOut();
      noteSignIn();
    }
    return response;
  };
  return hasPendingSignOut() ? inTurn(signIn) : signIn();
};

// ── When ─────────────────────────────────────────────────────────────────────

/** Where another tab's change to `localStorage` is announced: the window's `storage` event. */
export interface StorageAnnouncer {
  addEventListener(type: 'storage', listener: (event: StorageEvent) => void): void;
}

export interface PendingSignOutEnv {
  /** Sign this page out: the store and the cache. */
  signedOutHere: () => void;
  /** Whether the page is online (`platform/offline/connectivity.ts`). */
  isOnline?: () => boolean;
  /** Where a change of connectivity is announced. */
  subscribe?: (listener: () => void) => () => void;
  /** Where another tab's change to `localStorage` is announced. The window by default. */
  storageEvents?: StorageAnnouncer | null;
}

const windowStorageEvents = (): StorageAnnouncer | null =>
  typeof window !== 'undefined' && typeof window.addEventListener === 'function' ? window : null;

/**
 * Called once from main.tsx, before the first render, for the life of the page: nothing stops it.
 * With a sign-out pending the page starts signed out, so the bootstrap never runs and the sign-in
 * page shows at once, offline too. The completion runs now when online, and again at every return
 * to `online`.
 *
 * A sign-out made in another tab meanwhile signs this page out at once, whether it was left pending
 * (the mark) or closed the session at once (`announceSignOut`). The browser announces each write to
 * every tab of the origin but the one that wrote it. Only a page holding the latest sign-in writes
 * either, so whatever this page shows is that session, now closed or owed its logout, or an older
 * one the cookie no longer holds; its token goes with it. Its own forgetting of the account (the
 * keys) was done by the tab that signed out, in the one `localStorage`.
 */
export const startPendingSignOut = (env: PendingSignOutEnv): void => {
  const online = env.isOnline ?? isOnline;
  const subscribe = env.subscribe ?? connectivity.subscribe;
  signedOutHere = env.signedOutHere;
  if (hasPendingSignOut()) env.signedOutHere();

  const storageEvents = env.storageEvents === undefined ? windowStorageEvents() : env.storageEvents;
  storageEvents?.addEventListener('storage', (event) => {
    if (event.newValue === null) return;
    if (event.key !== PENDING_SIGN_OUT_KEY && event.key !== SIGNED_OUT_KEY) return;
    setAccessToken(null);
    env.signedOutHere();
  });

  let wasOnline = online();
  if (wasOnline) void completePendingSignOut();
  subscribe(() => {
    const now = online();
    if (now && !wasOnline) void completePendingSignOut();
    wasOnline = now;
  });
};
