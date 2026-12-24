// Reconnect, revocation and wipe (offline-mode design §3.8, ADR-043 decisions 7, 8 and 10): what the
// phone does with its copy each time it can reach the server again.
//
// WHEN. At every app open with a copy or a pending wipe report (App's bootstrap is step 1:
// `afterBootstrap`), on connectivity's return to `online` and after each move to `signedIn`
// (`start.ts`), and at an auth loss of a page with a session (main.tsx's `onAuthLost`). An auth
// loss on a page showing the copy (`offline`, `locked`) starts nothing: that page holds no session,
// and the refresh refused was made for it (step 1 here, or the pending sign-out's completion),
// whose own trigger runs the sequence. With no copy and no report nothing here sends anything, and
// the bootstrap answers as it always did.
//
// THE SEQUENCE (`run`), once across tabs: the contacting part holds the Web Lock
// `ecms-offline-reconnect`, and every answer the server gives is told to the other tabs on the
// channel of the same name. A tab whose turn comes after another tab's answer, heard after it
// asked, takes that answer instead of asking again: two tabs reconnecting at once make one check
// and one renew between them. Each still renews its own access token (the refresh is
// `ecms-auth-refresh`'s, one rotation at a time, so never read as reuse). Before and after are
// this tab's own order of runs and answers heard, never the phone's clock, which the copy never
// trusts (§3.9): a clock set back can neither hand a run an old answer nor skip its refresh.
//   0. A WIPE THE PHONE MADE ITSELF IS REPORTED FIRST (`wipe.ts` `sendWipeReport`): a check with
//      `wiped: true`, at once when online. Never a logout: that is the pending sign-out's. At an
//      app open the bootstrap waits for it (`stepZeroAtOpen`, at most `STEP_ZERO_WAIT_MS`).
//   1. REFRESH, for a page with a copy and no session (`locked`, `offline`), never while a sign-out
//      is still owed (`pending-sign-out.ts`: the cookie is the session signed out of), and never
//      again for a run asked before this tab's last refusal was heard: that refusal answers it, as
//      a check's answer does (so a refusal's own auth loss can never loop the refresh). Renewed:
//      `GET /auth/me`; a `me` of another account than the copy's is an account switch, never a
//      resume (the sign-in page puts the switch to the person). Otherwise `signedIn`, then the
//      renew. Unavailable: `offline` stays as it is, `locked` goes to 2. Refused, whatever the
//      code: 2. NO WIPE IS EVER DECIDED FROM A REFRESH CODE: an inactivity close, a stolen-cookie
//      check (`refresh-reuse`, which a phone that lost several replies also sets off) and a logout all
//      keep the grant on the server, so the check answers `keep` and the copy stays (§8 Q1).
//   2. THE GRANT CHECK (`POST /auth/offline/check`), anonymous, before any unlock is offered online.
//      `wipe`: 4. `keep`: `expired` and `permissionsChanged` are applied at once (the reads deleted,
//      the key wraps and the queue kept); then `locked` becomes `signedOut` (the sign-in page, the
//      copy kept), `signedOut` stays, and `offline` stays with the sign-in-again sheet
//      (`SignInAgainSheet.tsx`) while its reads are still there, or closes to the sign-in page when
//      they were just deleted. No answer: `locked` when not online, `signedOut` otherwise, and the
//      check runs again at the next trigger.
//   3. A SESSION (`signedIn`, the copy this account's): the renew (`POST …/renew`), then
//      a. `wipe`: 4;
//      b. `expired`: the reads deleted (already, when the phone saw it), `header.expired` cleared,
//         and rebuilt from a fresh `/auth/me` and the prefetch;
//      c. `permissionsChanged`: the queue sent first (`runQueue`, the server re-authorizes each
//         item), then the reads deleted, then rebuilt;
//      d. otherwise: realtime keys marked stale (ADR-029), the queue sent, `me` written, prefetch.
//      A renew sent whose answer never came may have spent its once-only `permissionsChanged` on
//      the server (S2 review), so the next answer this page hears is read as `permissionsChanged`;
//      so is a renew's `permissionsChanged` or `expired` whose reads could not be deleted here.
//      A tab that takes another tab's renew answer (heard on the channel) applies nothing of it to
//      the shared copy, which that tab did, but still sends its own queue: the forms it added are in
//      plain text in its memory alone, sealed to every other tab without the key (S4 review).
//   4. WIPE: the queue sent first whenever this page holds a live session (the switch off, lost
//      eligibility, the bound passkey removed, the grant replaced): the runner sends what this page
//      can read, the forms it added and, with the copy key, the rest; then the reason screen
//      (`WipeNotice.tsx`: `wipe.closed`, or `wipe.accountStopped`, with `wipe.discarded` and the
//      count of the forms that go with the copy, never their content: `discarded`, S4); then
//      `wipeDeviceCopy()`, and a page with no session goes to the sign-in page. Its token, if it
//      holds one, is left alone: every way to a page with no session drops the page's own (a
//      refusal, a renewal whose `me` failed, another account's session, a sign-out), so one held
//      now is a sign-in's still under way, on the sign-in page or the sheet, which is not the
//      copy's to end.
// Every answer re-anchors the copy's clock (`clock.ts` `timingAtContact`); only a renew moves
// `expiresAt`, and stores the inactivity window the last refresh answered (`header.idleMinutes`).
//
// THE BOOTSTRAP'S TOKEN is the bootstrap's to drop (`api.ts` `dropBootstrapToken`): a renewal whose
// `GET /auth/me` failed, and another account's session than the copy's at an open. Never a
// sign-in's: the sign-in page is open while the bootstrap is still out, and a sign-in there can set
// its token before the bootstrap answers, then wait on its copy read or its passkey offer.
//
// THE SIGN-IN-AGAIN SHEET's sign-in (`afterSignIn`) is the copy's account's only when it is the
// account of the copy open on this page (its `me`, no read needed); with no copy open, the header
// says, and a header that cannot be read in time is read as another account's: the switch is asked
// (`switchAccount`: the copy wiped, its report sent at once, then the new account signed in;
// `keepCopy`: the new session logged out, the copy left open), never a sign-in over it.
//
// THE QUEUE is S4's: `setRunQueue(run)` registers its runner (`start.ts`: `send-queue/runner.ts`),
// and until then sending is a promise that resolves at once. The runner, not this sequence, decides
// whether this page can send now (a session for the copy's account, and each item's plain text in
// memory or the copy key) or needs the one touch of `queue.unlockToSend` first: after a drop longer
// than the inactivity window, the session the queue is sent under is a new sign-in.
import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  OFFLINE_GRANT_ACTIONS,
  OFFLINE_WIPE_REASONS,
  type MeDto,
  type OfflineCheck,
  type OfflineGrantStatusDto,
  type OfflineWipeReason,
} from '@ecms/contracts';
import { type QueryClient } from '@tanstack/react-query';
import { type UnknownAction } from '@reduxjs/toolkit';
import {
  ApiError,
  getIdleMinutes,
  renewWithoutPresence,
  setAccessToken,
  type RenewOutcome,
} from '../../shared/lib/api-client';
import { queryClient } from '../../shared/lib/query-client';
import { store } from '../../store';
import { copyLocked, signedIn, signedOut, type AuthStatus } from '../../store/authSlice';
import { dropBootstrapToken, fetchMe } from '../auth/api';
import { hasPendingSignOut } from '../auth/pending-sign-out';
import { cancelAccountSwitch } from '../auth/useSignOut';
import { ALL_REALTIME_KEY_PREFIXES } from '../realtime/invalidation-registry';
import { timingAtContact } from './clock';
import { isOnline } from './connectivity';
import { dropCopyKey, expireCopy, heldCopyKey } from './copy';
import {
  deleteRecords,
  listRecordKeys,
  readHeader,
  recordKeys,
  updateHeader,
  type CopyHeader,
  type HeaderUpdate,
} from './copy-store';
import { checkOfflineGrant, renewOfflineGrant } from './grant-api';
import { persistMe } from './persist';
import { prefetchCopy } from './prefetch';
import {
  confirmAccountSwitch,
  hasWipeReport,
  sendWipeReport,
  within,
  wipeDeviceCopy,
  type ReportOutcome,
  type WipeOptions,
  type WipeOutcome,
} from './wipe';

/** The Web Lock the sequence's contacting part holds, and the channel its answers are told on. */
export const RECONNECT_LOCK = 'ecms-offline-reconnect';

/** How long the bootstrap waits for step 0's report to be answered before it goes on regardless. */
export const STEP_ZERO_WAIT_MS = 5_000;

/** How long a decision waits for the copy's header before it reads as no copy. */
export const HEADER_WAIT_MS = 2_000;

// ── The queue's seam (S4) ───────────────────────────────────────────────────────────────────────

let runQueueNow: () => Promise<void> = () => Promise.resolve();

/**
 * Register the send queue's runner (S4, `send-queue/runner.ts`). Until then sending resolves at
 * once and sends nothing. The runner decides itself whether it can send now (a live session for the
 * copy's account, and the copy key in memory) or must ask for the one unlock first (§3.7).
 */
export const setRunQueue = (run: () => Promise<void>): void => {
  runQueueNow = run;
};

/**
 * Send the queue now, through the registered runner (turning offline use off sends it first, §3.3).
 * Resolves at once until S4 registers one.
 */
export const runQueue = (): Promise<void> => runQueueNow();

// ── What the sequence acts on ───────────────────────────────────────────────────────────────────

/** The session store, as the sequence reads and moves it. */
export interface ReconnectStore {
  getState: () => { auth: { status: AuthStatus; me: MeDto | null } };
  dispatch: (action: UnknownAction) => unknown;
}

/** One answer of the server about a grant, as told between tabs. */
export interface AnswerMessage {
  kind: 'answer';
  grantId: string;
  via: 'check' | 'renew';
  answer: OfflineGrantStatusDto;
}

/** The channel the sequence's answers are told on, to the other tabs of the origin. */
export interface AnswerChannel {
  post: (message: AnswerMessage) => void;
  listen: (handler: (message: AnswerMessage) => void) => () => void;
}

export interface ReconnectEnv {
  store: ReconnectStore;
  client: QueryClient;
  /** Web Locks, or null where the browser has none: then one tab's own turn. */
  locks: Pick<LockManager, 'request'> | null;
  /** The channel to the other tabs, opened when first asked for; null without one. */
  channel: () => AnswerChannel | null;
  isOnline: () => boolean;
  /** The phone's clock, ms since the epoch: the copy's clock rules only (`clock.ts`). */
  now: () => number;
  readHeader: () => Promise<CopyHeader | null>;
  updateHeader: (change: (header: CopyHeader) => HeaderUpdate) => Promise<CopyHeader | null>;
  /** At expiry: mark the header, delete the reads (`copy.ts`). */
  expireCopy: () => Promise<unknown>;
  /** Delete `me` and the query records; the key wraps, the queue and the drafts stay. */
  deleteReads: () => Promise<void>;
  /** Whether this page holds the copy key. */
  holdsKey: () => boolean;
  dropKey: () => void;
  /** The sequence's one refresh: the shared renewal, as no person (`presence: false`). */
  refresh: () => Promise<RenewOutcome>;
  fetchMe: () => Promise<MeDto>;
  check: (body: OfflineCheck) => Promise<OfflineGrantStatusDto>;
  renew: (grantId: string, checkSecret: string) => Promise<OfflineGrantStatusDto>;
  /** A sign-out made without the network is still owed (S1 item 4). */
  hasPendingSignOut: () => boolean;
  /** Keep no access token on this page. */
  dropToken: () => void;
  /**
   * Drop the token the bootstrap's renewal left, unless a sign-in has opened a session since the
   * bootstrap began (`api.ts` `dropBootstrapToken`): that token is the sign-in's.
   */
  dropBootstrapToken: () => void;
  /** The inactivity window the last refresh answered, in minutes (0 unknown). */
  idleMinutes: () => number;
  persistMe: (me: MeDto) => Promise<unknown>;
  prefetch: (me: MeDto) => Promise<unknown>;
  runQueue: () => Promise<void>;
  wipe: (options: WipeOptions) => Promise<WipeOutcome>;
  sendReport: () => Promise<ReportOutcome>;
  hasReport: () => boolean;
  /** ADR-029: the realtime screens' keys, marked stale, so what was missed is fetched again. */
  markRealtimeStale: () => void;
  /** The account switch confirmed: the copy wiped, its report sent at once (`wipe.ts`). */
  confirmSwitch: () => Promise<unknown>;
  /** The account switch cancelled: the new session logged out (`useSignOut.ts`). */
  cancelSwitch: (userId: string) => Promise<unknown>;
}

const isWipeReason = (value: unknown): value is OfflineWipeReason =>
  (OFFLINE_WIPE_REASONS as readonly unknown[]).includes(value);

/** Whether a channel message is one of the sequence's answers; anything else is ignored. */
export const answerMessageOf = (data: unknown): AnswerMessage | null => {
  if (typeof data !== 'object' || data === null) return null;
  const message = data as Record<string, unknown>;
  const answer = message.answer as Record<string, unknown> | null | undefined;
  if (
    message.kind !== 'answer' ||
    typeof message.grantId !== 'string' ||
    (message.via !== 'check' && message.via !== 'renew') ||
    typeof answer !== 'object' ||
    answer === null ||
    !(OFFLINE_GRANT_ACTIONS as readonly unknown[]).includes(answer.action) ||
    (answer.reason !== null && !isWipeReason(answer.reason)) ||
    typeof answer.serverTime !== 'string' ||
    (answer.expiresAt !== null && typeof answer.expiresAt !== 'string') ||
    typeof answer.expired !== 'boolean' ||
    typeof answer.permissionsChanged !== 'boolean'
  ) {
    return null;
  }
  return {
    kind: 'answer',
    grantId: message.grantId,
    via: message.via,
    answer: {
      action: answer.action as OfflineGrantStatusDto['action'],
      reason: answer.reason as OfflineWipeReason | null,
      serverTime: answer.serverTime,
      expiresAt: answer.expiresAt as string | null,
      expired: answer.expired,
      permissionsChanged: answer.permissionsChanged,
    },
  };
};

/** A channel of the browser's own, or null without `BroadcastChannel`. */
export const openAnswerChannel = (name: string = RECONNECT_LOCK): AnswerChannel | null => {
  if (typeof BroadcastChannel === 'undefined') return null;
  let channel: BroadcastChannel;
  try {
    channel = new BroadcastChannel(name);
  } catch {
    return null;
  }
  return {
    post: (message) => {
      try {
        channel.postMessage(message);
      } catch {
        // A closed channel: there is no other tab to tell.
      }
    },
    listen: (handler) => {
      const onMessage = (event: MessageEvent): void => {
        const message = answerMessageOf(event.data);
        if (message !== null) handler(message);
      };
      channel.addEventListener('message', onMessage);
      return () => channel.removeEventListener('message', onMessage);
    },
  };
};

// ── What the screens read ───────────────────────────────────────────────────────────────────────

/** A small store for `useSyncExternalStore`. */
export interface ValueStore<T> {
  get: () => T;
  set: (value: T) => void;
  subscribe: (listener: () => void) => () => void;
}

const valueStore = <T>(initial: T): ValueStore<T> => {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set: (next) => {
      if (Object.is(next, value)) return;
      value = next;
      for (const listener of [...listeners]) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
};

/**
 * The reason screen of a wipe: one the server answered (step 4), with its reason, or the PIN limit
 * (`pinLimit`, S3b: the 5th wrong PIN, or a try after a 5th cut short, wiped the copy, `pin.ts`).
 */
export interface WipeNoticeState {
  reason: OfflineWipeReason | 'pinLimit';
}

export type ReconnectOutcome =
  /** The phone holds no copy (and the page showing one, if any, went to the sign-in page). */
  | 'noCopy'
  /** The copy's header could not be read: nothing was decided. */
  | 'unreadable'
  /** The bootstrap is still out: it is step 1 (`afterBootstrap`). */
  | 'bootstrap'
  /** Not online: nothing to contact. */
  | 'notOnline'
  /** A session that is not the copy's account's, or no session at all, where one was needed. */
  | 'otherAccount'
  | 'noSession'
  /** Another account's session was in the jar: not resumed. */
  | 'accountSwitch'
  /** The server said keep, and what it said was applied. */
  | 'keep'
  /** The server said wipe, and the copy is gone. */
  | 'wipe'
  /** No answer: tried again at the next trigger. */
  | 'unavailable'
  /** A null bootstrap with a copy and no network: the unlock screen. */
  | 'locked'
  /** The bootstrap's session was resumed. */
  | 'signedIn';

export interface Reconnect {
  /** The sequence, by the page's status now (see the top of this file). Never rejects. */
  run: () => Promise<ReconnectOutcome>;
  /** App's bootstrap answered (step 1 at an open): the status it leaves, and the check with a copy. */
  afterBootstrap: (me: MeDto | null) => Promise<ReconnectOutcome>;
  /**
   * The sign-in-again sheet's sign-in answered: `signedIn`, or another account's, or one whose copy
   * could not be told (`otherAccount`: the switch is asked).
   */
  afterSignIn: (me: MeDto) => Promise<'signedIn' | 'otherAccount'>;
  /** The sheet's switch confirmed: the copy wiped (its report sent at once), then `other` signed in. */
  switchAccount: (other: MeDto) => Promise<void>;
  /** The sheet's switch cancelled: `other`'s session logged out, and the copy left open as it was. */
  keepCopy: (other: MeDto) => Promise<void>;
  /** Step 0 at the open: the bootstrap waits for this. */
  stepZeroAtOpen: () => Promise<void>;
  /** Whether the open's step 0 leaves nothing to wait for (no report, not online, or done). */
  stepZeroSettled: () => boolean;
  /** Listen to the other tabs' answers. Answers the stop. */
  listen: () => () => void;
  notice: ValueStore<WipeNoticeState | null>;
  /** How many unsent forms the notice's wipe discarded with the copy (S4, `wipe.discarded`). */
  discarded: ValueStore<number>;
  sheet: ValueStore<boolean>;
}

/** The answer was never heard: no answer at all, or a `5xx` after which it may have been done. */
const replyLost = (error: unknown): boolean => !(error instanceof ApiError) || error.status >= 500;

/** Make one sequence over `env`. The app has one (`reconnect`); the specs make one per tab. */
export const createReconnect = (env: ReconnectEnv): Reconnect => {
  const notice = valueStore<WipeNoticeState | null>(null);
  const discarded = valueStore(0);
  const sheet = valueStore(false);
  /**
   * This tab's runs, counted as each is asked. Whether an answer or a refusal came after a run was
   * asked is told by this count, never by the phone's clock (§3.9).
   */
  let asks = 0;
  /**
   * The latest answer heard for each grant, this tab's or another's, with `asks` when it was heard.
   * The answers are given one at a time (the lock), so the latest heard is the latest given.
   */
  const answers = new Map<
    string,
    { via: AnswerMessage['via']; heard: number; answer: OfflineGrantStatusDto }
  >();
  /**
   * Grants whose next answer is read as `permissionsChanged`: a renew sent and never answered, or
   * a renew's answer whose reads could not be deleted here (see 3, above).
   */
  const lost = new Set<string>();
  /** `asks` when this tab last heard its own refresh refused (step 1); 0 before any. */
  let refusedThrough = 0;

  const status = (): AuthStatus => env.store.getState().auth.status;
  const dispatch = (action: UnknownAction): void => {
    env.store.dispatch(action);
  };

  const hear = (message: AnswerMessage): void => {
    answers.set(message.grantId, { via: message.via, heard: asks, answer: message.answer });
  };

  const note = (grantId: string, via: 'check' | 'renew', answer: OfflineGrantStatusDto): void => {
    const message: AnswerMessage = { kind: 'answer', grantId, via, answer };
    hear(message);
    env.channel()?.post(message);
  };

  /**
   * An answer heard since run `asked` was asked that serves `need`: any for a check, a renew's for
   * a renew.
   */
  const heardSince = (
    grantId: string,
    need: 'check' | 'renew',
    asked: number,
  ): OfflineGrantStatusDto | null => {
    const known = answers.get(grantId);
    if (known === undefined || known.heard < asked) return null;
    if (need === 'renew' && known.via !== 'renew') return null;
    return known.answer;
  };

  const takeLost = (grantId: string): boolean => lost.delete(grantId);

  const inLock = async <T>(work: () => Promise<T>): Promise<T> => {
    if (env.locks === null) return work();
    let ran = false;
    try {
      return await env.locks.request(RECONNECT_LOCK, () => {
        ran = true;
        return work();
      });
    } catch (error) {
      // A lock the browser refused: this tab's own turn, as without Web Locks.
      if (ran) throw error;
      return work();
    }
  };

  const header = (): Promise<CopyHeader | null | 'unreadable'> =>
    within<CopyHeader | null | 'unreadable'>(env.readHeader, HEADER_WAIT_MS, 'unreadable');

  /** The open copy, closed: the sign-in page, nothing decrypted left in memory. */
  const closeCopy = (): void => {
    env.dropKey();
    env.client.clear();
    dispatch(signedOut());
  };

  /** Re-anchor the copy's clock on an answer; a renew also stores the inactivity window. */
  const anchor = async (answer: OfflineGrantStatusDto, renew: boolean): Promise<void> => {
    if (answer.expiresAt === null) return;
    const timing = timingAtContact(
      { serverTime: answer.serverTime, expiresAt: answer.expiresAt },
      env.now(),
    );
    const idle = env.idleMinutes();
    await env
      .updateHeader(() => (renew && idle > 0 ? { ...timing, idleMinutes: idle } : timing))
      .catch(() => null);
  };

  const sendQueue = async (): Promise<void> => {
    await env.runQueue().catch(() => undefined);
  };

  /** Delete `me` and the query records: whether it was done. */
  const deleted = (): Promise<boolean> =>
    env.deleteReads().then(
      () => true,
      () => false,
    );

  // ── 4. Wipe ──

  const wipeStep = async (
    reason: OfflineWipeReason | null,
    adopted: boolean,
  ): Promise<ReconnectOutcome> => {
    const live = status() === 'signedIn';
    // A wipe that leaves this page's session live sends first what can go: the runner passes over
    // what this page cannot read (no plain text held, no key). Adopted, too: what this tab added is
    // in its memory alone, though the tab that wiped has usually deleted the copy by now.
    if (live) await sendQueue();
    // What is still queued goes with the copy: the reason screen says how many (S4), never what.
    const left = await header();
    discarded.set(typeof left === 'object' && left !== null ? left.queueCount : 0);
    notice.set({ reason: reason ?? 'closed' });
    sheet.set(false);
    // The server revoked the grant itself: no report is owed.
    if (adopted) env.dropKey();
    else await env.wipe({});
    // No session here: the sign-in page. A token held now is a sign-in's still under way (see 4,
    // above), and stays.
    if (!live) closeCopy();
    return 'wipe';
  };

  // ── 2. The check ──

  const checkStep = async (copy: CopyHeader, asked: number): Promise<ReconnectOutcome> => {
    const heard = heardSince(copy.grantId, 'check', asked);
    let answer: OfflineGrantStatusDto;
    if (heard !== null) {
      answer = heard;
    } else {
      try {
        answer = await env.check({ grantId: copy.grantId, checkSecret: copy.checkSecret });
      } catch {
        // No answer: asked again at the next trigger.
        const now = status();
        if (now === 'locked' || now === 'unknown') {
          dispatch(env.isOnline() ? signedOut() : copyLocked());
        }
        return 'unavailable';
      }
      note(copy.grantId, 'check', answer);
    }
    const adopted = heard !== null;
    if (answer.action === 'wipe') return wipeStep(answer.reason, adopted);

    // Keep: `expired` and `permissionsChanged` at once; the key wraps and the queue stay. A delete
    // that fails moves the page all the same, as if it had worked (an open copy closes): the check
    // never spends either flag, so the next one says it again.
    let readsDeleted = false;
    if (!adopted) await anchor(answer, false);
    if (answer.expired) {
      if (!adopted) await env.expireCopy().catch(() => undefined);
      readsDeleted = true;
    }
    const lostRenew = !adopted && takeLost(copy.grantId);
    if (answer.permissionsChanged || lostRenew) {
      if (!adopted && !(await deleted())) lost.add(copy.grantId);
      readsDeleted = true;
    }
    const now = status();
    if (now === 'locked' || now === 'unknown') {
      dispatch(signedOut());
    } else if (now === 'offline') {
      if (readsDeleted) closeCopy();
      else sheet.set(true);
    }
    return 'keep';
  };

  // ── 3. A session ──

  /** 3b and 3c's rebuild: the expiry mark cleared, then a fresh `me` and the prefetch. */
  const rebuild = async (me: MeDto): Promise<void> => {
    await env.updateHeader(() => ({ expired: false })).catch(() => null);
    const fresh = await env.fetchMe().catch(() => me);
    const { auth } = env.store.getState();
    if (auth.status === 'signedIn' && auth.me?.id === fresh.id) dispatch(signedIn(fresh));
    await env.persistMe(fresh).catch(() => undefined);
    await env.prefetch(fresh).catch(() => undefined);
  };

  const sessionStep = async (
    copy: CopyHeader,
    asked: number,
    given?: MeDto,
  ): Promise<ReconnectOutcome> => {
    const me = given ?? env.store.getState().auth.me;
    if (me === null || status() !== 'signedIn') return 'noSession';
    // Another account never renews, writes or reads this copy: the switch is the sign-in page's.
    if (me.id !== copy.userId) return 'otherAccount';
    const heard = heardSince(copy.grantId, 'renew', asked);
    let answer: OfflineGrantStatusDto;
    if (heard !== null) {
      answer = heard;
    } else {
      try {
        answer = await env.renew(copy.grantId, copy.checkSecret);
      } catch (error) {
        if (replyLost(error)) lost.add(copy.grantId);
        // `me` is written at every bootstrap and sign-in, answered or not, while the session
        // lasts: the copy takes it only unexpired and of this account (`persist.ts`).
        if (status() === 'signedIn') await env.persistMe(me).catch(() => undefined);
        return 'unavailable';
      }
      note(copy.grantId, 'renew', answer);
    }
    const adopted = heard !== null;
    if (answer.action === 'wipe') return wipeStep(answer.reason, adopted);
    if (adopted) {
      // The tab that renewed applied the rest to the shared copy, and sent what it could read. The
      // forms this tab added are in its memory alone (sealed to that tab without the key): they
      // go now, under this page's session (the runner's lock keeps it to one sender at a time).
      await sendQueue();
      return 'keep';
    }

    const lostRenew = takeLost(copy.grantId);
    const permissionsChanged = answer.permissionsChanged || lostRenew;
    await anchor(answer, true);
    // The renew spent the server's `permissionsChanged`: reads that could not be deleted here are
    // deleted at the next answer, read as `permissionsChanged` again (see 3, above).
    if (permissionsChanged) {
      // 3c: sent first, under the permissions the server checks now; then the reads go.
      await sendQueue();
      if (!(await deleted())) lost.add(copy.grantId);
      await rebuild(me);
    } else if (answer.expired || copy.expired) {
      // 3b: deleted at expiry on the phone, or now if the phone's clock had not seen it.
      if (!(await deleted())) lost.add(copy.grantId);
      await rebuild(me);
    } else {
      // 3d.
      env.markRealtimeStale();
      await sendQueue();
      await env.persistMe(me).catch(() => undefined);
      await env.prefetch(me).catch(() => undefined);
    }
    return 'keep';
  };

  // ── 1. Refresh ──

  const resumed = (copy: CopyHeader, me: MeDto, asked: number): Promise<ReconnectOutcome> => {
    if (me.id !== copy.userId) {
      // Another account's session is in the jar: never a resume of this copy. The sign-in page
      // puts the switch to the person (`switchAccount`), at their sign-in.
      env.dropToken();
      closeCopy();
      return Promise.resolve('accountSwitch');
    }
    dispatch(signedIn(me));
    return sessionStep(copy, asked, me);
  };

  const resume = async (copy: CopyHeader, asked: number): Promise<ReconnectOutcome> => {
    // A sign-out still owed: the cookie is the session signed out of, never resumed. A run asked
    // before this tab last heard its refresh refused takes that refusal, as it takes an answer
    // heard since it asked: the refusal's own auth loss, or any trigger meanwhile, is never
    // answered by asking again. Before is this tab's count of runs, never the phone's clock.
    const refused = refusedThrough >= asked;
    if (!env.hasPendingSignOut() && !refused) {
      const renewal = await env.refresh();
      if (renewal === 'signedOut') refusedThrough = asks;
      if (renewal === 'renewed') {
        const me = await env.fetchMe().catch(() => null);
        if (me !== null) return resumed(copy, me, asked);
        // A renewal whose `me` failed is no session to show.
        env.dropToken();
        if (status() === 'offline') return 'unavailable';
      } else if (renewal === 'unavailable' && status() === 'offline') {
        return 'unavailable';
      }
    }
    // Refused, whatever the code (never a wipe), or no answer while locked: the check.
    return checkStep(copy, asked);
  };

  // ── The sequence ──

  const byStatus = async (asked: number): Promise<ReconnectOutcome> => {
    const copy = await header();
    if (copy === 'unreadable') return 'unreadable';
    const now = status();
    if (copy === null) {
      // Wiped meanwhile (another tab): a page that showed the copy shows the sign-in page.
      if (now === 'offline' || now === 'locked') closeCopy();
      sheet.set(false);
      return 'noCopy';
    }
    switch (now) {
      case 'unknown':
        return 'bootstrap';
      case 'signedIn':
        return sessionStep(copy, asked);
      case 'signedOut':
        return env.isOnline() ? checkStep(copy, asked) : 'notOnline';
      case 'locked':
      case 'offline':
        return env.isOnline() ? resume(copy, asked) : 'notOnline';
    }
  };

  const sequence = async (asked: number): Promise<ReconnectOutcome> => {
    // 0. A wipe the phone made itself, reported first.
    if (env.isOnline() && env.hasReport()) await env.sendReport();
    return inLock(() => byStatus(asked));
  };

  let running: Promise<ReconnectOutcome> | null = null;
  let queued: Promise<ReconnectOutcome> | null = null;

  const start = (asked: number): Promise<ReconnectOutcome> => {
    const run = sequence(asked)
      .catch((): ReconnectOutcome => 'unavailable')
      .finally(() => {
        if (running === run) running = null;
      });
    running = run;
    return run;
  };

  /**
   * One sequence at a time in this tab. A trigger while one runs is answered by one more run after
   * it, which every trigger meanwhile shares: it reads the status again, and takes the answers the
   * run before heard rather than asking again.
   */
  const run = (): Promise<ReconnectOutcome> => {
    asks += 1;
    const asked = asks;
    if (running === null) return start(asked);
    if (queued === null) {
      const after = running;
      queued = after
        .catch(() => undefined)
        .then(() => {
          queued = null;
          return start(asked);
        });
    }
    return queued;
  };

  // ── At an open ──

  const bootHeader = (): Promise<CopyHeader | null> =>
    within<CopyHeader | null>(env.readHeader, HEADER_WAIT_MS, null);

  const afterBootstrap = async (me: MeDto | null): Promise<ReconnectOutcome> => {
    asks += 1;
    const asked = asks;
    if (me === null) {
      // Any token is left alone: a renewal whose `GET /auth/me` failed dropped its own
      // (`bootstrapSession`), and one held now is a sign-in's on the sign-in page, which is open
      // while the bootstrap is out and may still be finishing (its copy read, its passkey offer).
      const copy = await bootHeader();
      // Something else decided meanwhile (another tab's sign-out): it stands.
      if (status() !== 'unknown') return 'noSession';
      if (copy === null) {
        dispatch(signedOut());
        return 'noCopy';
      }
      if (!env.isOnline()) {
        dispatch(copyLocked());
        return 'locked';
      }
      return inLock(() => checkStep(copy, asked)).catch((): ReconnectOutcome => {
        if (status() === 'unknown') dispatch(env.isOnline() ? signedOut() : copyLocked());
        return 'unavailable';
      });
    }
    // Only an account that can hold a copy is asked whose the copy is: the switch is about one.
    if (me.offlineEnabled === true) {
      const copy = await bootHeader();
      if (status() !== 'unknown') return 'noSession';
      if (copy !== null && copy.userId !== me.id) {
        // The bootstrap's token goes, unless a sign-in on the sign-in page has set its own since.
        env.dropBootstrapToken();
        dispatch(signedOut());
        return 'accountSwitch';
      }
    }
    dispatch(signedIn(me));
    return 'signedIn';
  };

  /**
   * Whose copy a sign-in here lands over: the account of the copy this page holds the key of (its
   * `me`, while the copy is open), else the header's; `unknown` when it cannot be read in time.
   */
  const ownerAtSignIn = async (): Promise<string | null | 'unknown'> => {
    const { auth } = env.store.getState();
    if ((auth.status === 'offline' || auth.status === 'signedIn') && env.holdsKey()) {
      if (auth.me !== null) return auth.me.id;
    }
    const copy = await header();
    return copy === 'unreadable' ? 'unknown' : (copy?.userId ?? null);
  };

  const afterSignIn = async (me: MeDto): Promise<'signedIn' | 'otherAccount'> => {
    const owner = await ownerAtSignIn();
    // Another account's copy, or one that cannot be told: the switch is asked, never a sign-in
    // over it (a different account never inherits the copy, its key or its reads).
    if (owner !== null && owner !== me.id) return 'otherAccount';
    sheet.set(false);
    dispatch(signedIn(me));
    return 'signedIn';
  };

  const switchAccount = async (other: MeDto): Promise<void> => {
    // The copy goes first, with its key and the cache, its report sent at once: nothing of it is
    // left in memory or on the phone when the new account comes in.
    await env.confirmSwitch();
    env.client.clear();
    sheet.set(false);
    dispatch(signedIn(other));
  };

  const keepCopy = async (other: MeDto): Promise<void> => {
    await env.cancelSwitch(other.id).catch(() => undefined);
  };

  let stepZero: Promise<void> | null = null;
  let stepZeroDone = false;

  return {
    run,
    afterBootstrap,
    afterSignIn,
    switchAccount,
    keepCopy,
    stepZeroAtOpen: () => {
      stepZero ??= within(env.sendReport, STEP_ZERO_WAIT_MS, 'kept' as ReportOutcome).then(() => {
        stepZeroDone = true;
      });
      return stepZero;
    },
    stepZeroSettled: () => stepZeroDone || !env.isOnline() || !env.hasReport(),
    listen: () => env.channel()?.listen(hear) ?? (() => undefined),
    notice,
    discarded,
    sheet,
  };
};

// ── The app's own ───────────────────────────────────────────────────────────────────────────────

const browserLocks = (): Pick<LockManager, 'request'> | null => {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  return typeof locks?.request === 'function' ? locks : null;
};

let pageChannel: AnswerChannel | null | undefined;

const appEnv = (): ReconnectEnv => ({
  store,
  client: queryClient,
  // Read when asked, never at import.
  get locks() {
    return browserLocks();
  },
  channel: () => {
    if (pageChannel === undefined) pageChannel = openAnswerChannel();
    return pageChannel;
  },
  isOnline,
  now: Date.now,
  readHeader,
  updateHeader,
  expireCopy,
  deleteReads: async () => {
    await deleteRecords([recordKeys.me, ...(await listRecordKeys('query:'))]);
  },
  holdsKey: () => heldCopyKey() !== null,
  dropKey: dropCopyKey,
  refresh: renewWithoutPresence,
  fetchMe,
  check: checkOfflineGrant,
  renew: renewOfflineGrant,
  hasPendingSignOut,
  dropToken: () => setAccessToken(null),
  dropBootstrapToken,
  idleMinutes: getIdleMinutes,
  persistMe,
  prefetch: (me) => prefetchCopy(queryClient, me),
  runQueue: () => runQueueNow(),
  wipe: (options) => wipeDeviceCopy(options),
  sendReport: () => sendWipeReport(),
  hasReport: () => hasWipeReport(),
  markRealtimeStale: () => {
    for (const prefix of ALL_REALTIME_KEY_PREFIXES) {
      void queryClient.invalidateQueries({ queryKey: [...prefix], refetchType: 'none' });
    }
  },
  confirmSwitch: () => confirmAccountSwitch(),
  cancelSwitch: (userId) => cancelAccountSwitch(userId),
});

/** The app's sequence. Nothing runs, and nothing is opened, until a trigger calls it. */
export const reconnect: Reconnect = createReconnect(appEnv());

/** The open's step 0: whether the bootstrap may run (App). */
export const useStepZeroAtOpen = (instance: Reconnect = reconnect): boolean => {
  const [settled, setSettled] = useState(() => instance.stepZeroSettled());
  useEffect(() => {
    if (settled) return undefined;
    let live = true;
    void instance.stepZeroAtOpen().then(() => {
      if (live) setSettled(true);
    });
    return () => {
      live = false;
    };
  }, [instance, settled]);
  return settled;
};

/** The reason screen of a wipe, while it is shown. */
export const useWipeNotice = (instance: Reconnect = reconnect): WipeNoticeState | null =>
  useSyncExternalStore(instance.notice.subscribe, instance.notice.get, instance.notice.get);

/** Whether the sign-in-again sheet is asked for. */
export const useSignInAgain = (instance: Reconnect = reconnect): boolean =>
  useSyncExternalStore(instance.sheet.subscribe, instance.sheet.get, instance.sheet.get);
