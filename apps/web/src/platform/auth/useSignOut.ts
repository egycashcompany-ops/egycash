// The platform's sign-out, for every account (offline-mode design §3.4 and §3.8, S1 item 4).
//
// The one a person asks for: the Topbar's, «Sign out now» in the inactivity warning, and each
// portal's own button. The inactivity countdown's sign-out is not this one: it stays a plain logout
// in `IdleSessionGuard` (§3.4).
//
// A deliberate sign-out leaves this browser with no live session and nothing of the account:
// - **The session ends on the server**, by `POST /auth/logout`. When that cannot be done (no
//   network, or an answer that did not close it), the page signs out all the same and leaves the
//   pending sign-out (`pending-sign-out.ts`), which closes the session through the browser's own
//   cookie at the next app open or return to `online`; one left while the api still answered is
//   tried once more at once. Until then nothing resumes it. A logout refused because the session
//   is already revoked leaves nothing owed.
// - **Every other tab signs out with it**, offline too: the pending sign-out's mark, or else
//   `announceSignOut`, reaches them through the `storage` event, so none goes on showing the
//   account. A tab whose session a later sign-in has replaced (it missed that session's sign-out)
//   signs only itself out: the cookie, and the tabs that show its session, are that sign-in's.
// - **The account's own keys go**: its recent pages, its offline-use offer, and the shared record
//   of the last activity. The theme, the language, the active branch and the filters are the
//   browser's, not the account's, and stay. Two of the account's keys stay on purpose: the passkey
//   offer's «not now», which ADR-035 decision 5 holds for thirty days on this browser, and an
//   unsaved ATM zone draft, which only its own author is offered back (atm-map-zones DM-29).
// - **The cache goes**, so the signed-out person's lists and menu are not left in memory behind
//   the sign-in screen.
// - **The offline copy goes** (slice S3a.4, §3.8) when this phone holds the signed-in account's:
//   online, after the logout, with its wipe report sent at once; not online, only once the person
//   has confirmed `signOutOffline` (`SignOutOfflineDialog`, the hook's `confirmation`), leaving the
//   wipe report beside the pending sign-out. A cancel does nothing at all. Any other copy (another
//   account's) and a phone with none are left as they are, and the sign-out is the one above.
// - **Forms not yet sent are warned of first, online too** (the owner's decision of 2026-12-06,
//   «أيوه، حذّر قبل المسح»). When that copy still holds forms in its send queue (its header's
//   `queueCount`, every form there whatever its state: waiting to be sent, sealed ones awaiting
//   the unlock among them, and refused or forbidden ones not yet edited), an online sign-out asks
//   before anything is sent: `signOutUnsent`, in the same dialog, with the count it read. A cancel
//   does nothing at all; confirmed, it goes on as above, unless the network went while the
//   question was open: then the logout is not tried, and the sign-out is left pending with the
//   wipe report beside it, as one made without the network. With none waiting nothing is asked.
// - **The header is read before anything is sent**, for an account that can hold a copy
//   (`me.offlineEnabled`): online to count the forms waiting, not online to ask at all, since a
//   cancel must change nothing. With none waiting (the common case) the logout follows that read
//   at once (tried only if the page is still online after it, since the read can take up to 3 s),
//   and online the header is read again after the logout for the wipe, so a copy wiped or made
//   meanwhile is the one there now. For any other account (the switch off, a portal's)
//   nothing is read first: online the session ends at the tap, as it always did (a copy of its own
//   found after it still goes), and not online the pending sign-out is left at the tap, as it
//   always was, and any copy left from before is the server's check's to wipe.
//   It FAILS CLOSED: for an account that can hold a copy, a header that cannot be read in time is
//   read as this account's copy, never as none: not online it is asked about, then wiped; online
//   nothing is asked, its count being unknown, and it is wiped after the logout.
// - **While the question is open the inactivity countdown runs on beneath it** (§3.4): `signOut`
//   tells its caller as the question opens and closes (`WhileAsking`), and the inactivity guard,
//   whose «Sign out now» asks through this hook, keeps renewing on activity beneath it, puts no
//   warning up over it and, with nobody answering by the end of the window, takes it down
//   unanswered (a cancel) and signs out as its countdown does, the copy kept.
import { createElement, useCallback, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError, setAccessToken } from '../../shared/lib/api-client';
import { queryClient } from '../../shared/lib/query-client';
import { useAppDispatch, useAppSelector } from '../../store';
import { signedOut } from '../../store/authSlice';
import { recentKeyOf } from '../navigation/NavPrefs';
import { isOnline } from '../offline/connectivity';
import { type CopyHeader } from '../offline/copy-store';
import { SignOutOfflineDialog, type SignOutQuestion } from '../offline/SignOutOfflineDialog';
import { copyOfAccount, wipeDeviceCopy, type WipeOptions } from '../offline/wipe';
import { logoutRequest } from './api';
import { clearActivity } from './idle-session';
import {
  announceSignOut,
  completePendingSignOut,
  holdsLatestSignIn,
  leavePendingSignOut,
} from './pending-sign-out';

/**
 * The keys this browser holds for one account, each named after it, that the sign-out forgets. Not
 * the passkey offer's (`passkeys.ts`) nor an ATM zone draft (`zone-draft-storage.ts`): see the top
 * of this file.
 */
export const accountKeys = (userId: string): string[] => [
  recentKeyOf(userId),
  // The offer of offline use's «not now» (§3.3, `platform/offline/enrol.ts` `offlineOfferKeyOf`,
  // whose spec pins that the two agree): a deliberate sign-out forgets the account on the phone.
  `ecms.offlineOffer.${userId}`,
];

/** Forget the account on this browser: its own keys, and the shared activity record. */
export const forgetAccount = (userId: string | null): void => {
  if (userId !== null) {
    for (const key of accountKeys(userId)) {
      try {
        window.localStorage.removeItem(key);
      } catch {
        // Storage refused: there is nothing in it to forget.
      }
    }
  }
  clearActivity();
};

/**
 * The logout's own word that the session its token names is already closed: revoked, by a sign-out
 * in another tab, an administrator, or a reused cookie. Nothing is owed for it then, and nothing may
 * be: by now the jar's cookie may be another sign-in's, which a completion would log out.
 *
 * Only that code. An expired or invalid token is answered by the silent refresh first, and when the
 * refresh got no answer the logout's 401 stands although the session may be live. `UNAUTHENTICATED`
 * means no token was sent, which says nothing about any session.
 */
const sessionAlreadyRevoked = (error: unknown): boolean =>
  error instanceof ApiError && error.status === 401 && error.code === 'AUTH_SESSION_REVOKED';

/**
 * End this browser's session for a sign-out the person asked for, forget the account, and sign the
 * other tabs out. Never rejects: whatever the network does, the page is signed out after it.
 * `pending` when the sign-out is left owed, `loggedOut` otherwise: the session is closed (logged
 * out now, or found already revoked), or a later sign-in has replaced its cookie, so nothing on
 * this browser can resume it.
 *
 * Not online, the logout is not tried at all: it would fail, or, on a network that only says it is
 * there, hang the button until the browser gave up. Online, any other failure leaves the sign-out
 * pending: no answer, a `5xx`, or a token the silent refresh could not renew. When that refresh was
 * refused, the cookie opens no session, and completing it costs one refused renewal.
 */
export const endSessionHere = async (
  userId: string | null,
  online: boolean = isOnline(),
): Promise<'loggedOut' | 'pending'> => {
  let closed = false;
  if (online) {
    try {
      await logoutRequest();
      closed = true;
    } catch (error) {
      // Already revoked: closed. Anything else: the sign-out is owed (below).
      closed = sessionAlreadyRevoked(error);
    }
  }
  // Read after the logout, so a sign-in another tab made meanwhile counts. Once one has replaced
  // the cookie, nothing is left or announced: a completion would close that sign-in's session, and
  // the tabs that show it are not the ones signing out.
  const cookieIsOurs = holdsLatestSignIn();
  const owed = !closed && cookieIsOurs;
  // The mark is announced to the other tabs as it is written; a closed session needs its own word.
  if (owed) leavePendingSignOut();
  else if (cookieIsOurs) announceSignOut();
  // Whatever the server heard, this page keeps no token of the session it signed out of.
  setAccessToken(null);
  forgetAccount(userId);
  return owed ? 'pending' : 'loggedOut';
};

/** What the sign-out reads and wipes of the copy. The app's own by default; the specs pass theirs. */
export interface SignOutCopyEnv {
  /** `wipe.ts` `copyOfAccount`: this account's copy, none, or `unreadable`. */
  copyOf: (userId: string | null) => Promise<CopyHeader | null | 'unreadable'>;
  wipe: (options: WipeOptions) => Promise<unknown>;
}

/**
 * What `signOut`'s caller is told of its question (§3.8): as it opens, a way to take it down
 * unanswered, which is a cancel; and null as it closes, answered or taken down, before the sign-out
 * goes on. The inactivity guard counts on beneath the question with it (§3.4).
 */
export type WhileAsking = (dismiss: (() => void) | null) => void;

/** The question on screen (the hook's `confirmation`), and the one way it is answered. */
export interface OpenQuestion {
  question: SignOutQuestion;
  answer: (answer: boolean) => void;
}

/**
 * Put `question` on screen (`show`) and wait for its answer: `true` to sign out, `false` for a
 * cancel or a dismissal. `whileAsking` is told as it opens, and as it closes before the answer is
 * given back, so a caller that let its countdown run while it was open stops it before the
 * sign-out goes on. Answered once: a later answer (a dismissal after the person's, or the
 * reverse) changes nothing.
 */
export const askQuestion = (
  question: SignOutQuestion,
  show: (open: OpenQuestion | null) => void,
  whileAsking?: WhileAsking,
): Promise<boolean> =>
  new Promise<boolean>((resolve) => {
    let open = true;
    const answer = (yes: boolean): void => {
      if (!open) return;
      open = false;
      show(null);
      whileAsking?.(null);
      resolve(yes);
    };
    show({ question, answer });
    whileAsking?.(() => answer(false));
  });

/**
 * A sign-out the person asked for, with the offline copy (§3.8). `confirm` is asked first, and a
 * cancel answers null with nothing done (no logout, no wipe, nothing forgotten or announced):
 * - not online, when this phone holds the signed-in account's copy (`{ variant: 'offline' }`,
 *   `signOutOffline`);
 * - online, when that copy still holds forms in its send queue (`{ variant: 'unsent', unsent }`,
 *   `signOutUnsent`, with the header's `queueCount`: the owner's decision of 2026-12-06).
 * Otherwise, or once confirmed, the session ends as `endSessionHere` ends it, and then the copy is
 * wiped, leaving its report: sent at once when online, and otherwise beside the pending sign-out,
 * for the next contact. Without a copy of this account it is `endSessionHere` and nothing else.
 *
 * `canHoldCopy` is `me.offlineEnabled`: for such an account a header that cannot be read in time
 * counts as its copy (fail closed), and online asks nothing, its count being unknown. Any other
 * account is `endSessionHere` at once, with nothing read first. Never rejects.
 */
export const endSessionAndCopy = async (
  userId: string | null,
  confirm: (question: SignOutQuestion) => Promise<boolean>,
  online: () => boolean = isOnline,
  canHoldCopy = true,
  given: Partial<SignOutCopyEnv> = {},
): Promise<'loggedOut' | 'pending' | null> => {
  const copyOf = given.copyOf ?? ((id: string | null) => copyOfAccount(id));
  const wipe = given.wipe ?? ((options: WipeOptions) => wipeDeviceCopy(options));
  /** Whether what was read is this account's copy, or may be. */
  const ours = (copy: CopyHeader | null | 'unreadable'): boolean =>
    copy === 'unreadable' ? canHoldCopy : copy !== null;
  if (online()) {
    // The forms still waiting in this account's copy, read before anything is sent, since a cancel
    // must change nothing; none read for an account that cannot hold a copy, nor counted from a
    // header that could not be read in time.
    const before = canHoldCopy ? await copyOf(userId) : null;
    const unsent = before === null || before === 'unreadable' ? 0 : before.queueCount;
    const ask = unsent > 0;
    if (ask && !(await confirm({ variant: 'unsent', unsent }))) return null;
    // With none waiting the session ends at once, as it always did. The network may have gone
    // since the tap, while the header was read or the question was open: the logout is tried only
    // if the page is still online, and otherwise left pending, as not online below.
    const outcome = await endSessionHere(userId, online());
    // Read again for the wipe: a copy wiped or made meanwhile (another tab) is the one there now.
    if (ours(await copyOf(userId))) await wipe({ report: true, sendReport: online() });
    return outcome;
  }
  const copy = canHoldCopy ? await copyOf(userId) : null;
  const wiping = ours(copy);
  if (wiping && !(await confirm({ variant: 'offline' }))) return null;
  const outcome = await endSessionHere(userId, false);
  if (wiping) await wipe({ report: true, sendReport: online() });
  return outcome;
};

/**
 * The account switch, cancelled (§3.8, `switchAccount`): another account signed in where this
 * phone holds a copy, and the person said no. The new session is logged out as any sign-out the
 * person asks for ends one (`endSessionHere`: its logout, or the pending sign-out when the server
 * cannot be reached), and the copy is left as it is. Confirmed, it is `wipe.ts`
 * `confirmAccountSwitch`.
 */
export const cancelAccountSwitch = (userId: string): Promise<'loggedOut' | 'pending'> =>
  endSessionHere(userId);

/**
 * Where a sign-out the person asked for lands: the guard's own path, less the `reason=idle` that
 * tells the sign-in page the countdown ran out. A portal's people still land on its own sign-in.
 */
export const withoutIdleReason = (path: string): string => {
  const at = path.indexOf('?');
  if (at === -1) return path;
  const params = new URLSearchParams(path.slice(at + 1));
  if (params.get('reason') === 'idle') params.delete('reason');
  const rest = params.toString();
  return rest === '' ? path.slice(0, at) : `${path.slice(0, at)}?${rest}`;
};

/**
 * The sign-out, for a button. `signOut` ends the session (or leaves it pending), forgets the
 * account, wipes this account's offline copy, signs the store out, clears the cache and goes to
 * `signInPath`. It resolves whether this call signed the page out: `false` while an earlier tap's
 * sign-out is still under way, and when the person cancels `confirmation`, so a caller that paused
 * for it (the inactivity guard) carries on. Each caller renders `confirmation`: while it asks
 * (§3.8), `SignOutOfflineDialog` with the question put (`signOutOffline` not online,
 * `signOutUnsent` online with forms waiting); null otherwise. A caller that passes `whileAsking`
 * is told as that question opens and closes (the inactivity guard, which counts on beneath it).
 */
export const useSignOut = (
  signInPath: string,
): {
  signOut: (whileAsking?: WhileAsking) => Promise<boolean>;
  confirmation: JSX.Element | null;
} => {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const userId = useAppSelector((state) => state.auth.me?.id ?? null);
  // Whether the account can hold an offline copy: the server's switch, on for it (§3.2).
  const canHoldCopy = useAppSelector((state) => state.auth.me?.offlineEnabled === true);
  // A second tap while the logout is out is the same sign-out, not another one.
  const busy = useRef(false);
  // The question the open dialog puts, and the answer it waits for; null while nothing is asked.
  const [asking, setAsking] = useState<OpenQuestion | null>(null);

  const confirm = useCallback(
    (question: SignOutQuestion, whileAsking?: WhileAsking) =>
      askQuestion(question, setAsking, whileAsking),
    [],
  );

  const signOut = useCallback(
    async (whileAsking?: WhileAsking): Promise<boolean> => {
      if (busy.current) return false;
      busy.current = true;
      let outcome: 'loggedOut' | 'pending' | null = 'pending';
      try {
        const ask = (question: SignOutQuestion): Promise<boolean> => confirm(question, whileAsking);
        outcome = await endSessionAndCopy(userId, ask, isOnline, canHoldCopy);
      } finally {
        busy.current = false;
        // Cancelled at the confirmation: nothing was done, and the page stays as it is.
        if (outcome !== null) {
          dispatch(signedOut());
          queryClient.clear();
          navigate(signInPath, { replace: true });
        }
      }
      if (outcome === null) return false;
      // Left while the api still answers (a 5xx, a lost answer): connectivity stays `online`, so no
      // return to it would complete it on this page. Tried once more now, then at the next open or
      // the next return to `online`.
      if (outcome === 'pending' && isOnline()) void completePendingSignOut();
      return true;
    },
    [dispatch, navigate, signInPath, userId, canHoldCopy, confirm],
  );

  const confirmation =
    asking === null
      ? null
      : createElement(SignOutOfflineDialog, {
          ...asking.question,
          onConfirm: () => asking.answer(true),
          onCancel: () => asking.answer(false),
        });

  return { signOut, confirmation };
};
