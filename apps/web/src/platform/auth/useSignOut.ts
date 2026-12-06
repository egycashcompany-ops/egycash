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
//   It FAILS CLOSED: for an account that can hold a copy (`me.offlineEnabled`), a header that cannot
//   be read in time is read as this account's copy (asked, then wiped), never as none. Online the
//   header is read only after the logout, so the session ends at the tap as it always did; not
//   online it is read first, since a cancel must change nothing, and only for an account that can
//   hold a copy: for any other account (the switch off, a portal's) the pending sign-out is left at
//   the tap, as it always was, and any copy left from before is the server's check's to wipe.
import { createElement, useCallback, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError, setAccessToken } from '../../shared/lib/api-client';
import { queryClient } from '../../shared/lib/query-client';
import { useAppDispatch, useAppSelector } from '../../store';
import { signedOut } from '../../store/authSlice';
import { recentKeyOf } from '../navigation/NavPrefs';
import { isOnline } from '../offline/connectivity';
import { type CopyHeader } from '../offline/copy-store';
import { SignOutOfflineDialog } from '../offline/SignOutOfflineDialog';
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
 * A sign-out the person asked for, with the offline copy (§3.8): when this phone holds the
 * signed-in account's copy and is not online, `confirm` is asked first (`signOutOffline`), and a
 * cancel answers null with nothing done. Otherwise the session ends as `endSessionHere` ends it,
 * and then the copy is wiped, leaving its report: sent at once when online, and otherwise beside
 * the pending sign-out, for the next contact. Without a copy of this account it is
 * `endSessionHere` and nothing else.
 *
 * `canHoldCopy` is `me.offlineEnabled`: for such an account a header that cannot be read in time
 * counts as its copy (fail closed). Not online, any other account is `endSessionHere` at once, with
 * nothing read first. Never rejects.
 */
export const endSessionAndCopy = async (
  userId: string | null,
  confirm: () => Promise<boolean>,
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
    // Nothing is asked: the session ends at the tap, as it always did, and then the copy goes.
    const outcome = await endSessionHere(userId, true);
    if (ours(await copyOf(userId))) await wipe({ report: true, sendReport: online() });
    return outcome;
  }
  const copy = canHoldCopy ? await copyOf(userId) : null;
  const wiping = ours(copy);
  if (wiping && !(await confirm())) return null;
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
 * for it (the inactivity guard) carries on. Each caller renders `confirmation`: the
 * `signOutOffline` dialog while it asks (§3.8), null otherwise.
 */
export const useSignOut = (
  signInPath: string,
): { signOut: () => Promise<boolean>; confirmation: JSX.Element | null } => {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const userId = useAppSelector((state) => state.auth.me?.id ?? null);
  // Whether the account can hold an offline copy: the server's switch, on for it (§3.2).
  const canHoldCopy = useAppSelector((state) => state.auth.me?.offlineEnabled === true);
  // A second tap while the logout is out is the same sign-out, not another one.
  const busy = useRef(false);
  // The answer the open `signOutOffline` dialog is waiting for; null while nothing is asked.
  const [asking, setAsking] = useState<((answer: boolean) => void) | null>(null);

  const confirm = useCallback(
    () =>
      new Promise<boolean>((resolve) => {
        setAsking(() => (answer: boolean) => {
          setAsking(null);
          resolve(answer);
        });
      }),
    [],
  );

  const signOut = useCallback(async (): Promise<boolean> => {
    if (busy.current) return false;
    busy.current = true;
    let outcome: 'loggedOut' | 'pending' | null = 'pending';
    try {
      outcome = await endSessionAndCopy(userId, confirm, isOnline, canHoldCopy);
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
  }, [dispatch, navigate, signInPath, userId, canHoldCopy, confirm]);

  const confirmation =
    asking === null
      ? null
      : createElement(SignOutOfflineDialog, {
          onConfirm: () => asking(true),
          onCancel: () => asking(false),
        });

  return { signOut, confirmation };
};
