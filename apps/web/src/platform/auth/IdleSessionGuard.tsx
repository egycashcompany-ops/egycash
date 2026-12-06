// The browser's half of the inactivity rule (the setting `auth.session.idleMinutes`).
//
// Two jobs, and they are opposites:
//
//   • while somebody is there — renew the session, so working for an hour never signs anybody
//     out and the token behind a long form is never the stale one;
//   • while nobody is there — stop renewing, warn on the last minute, and then close the
//     session and go to the sign-in screen.
//
// THE SERVER DECIDES; THIS ONLY KEEPS UP. `auth.service.refresh()` revokes a session whose
// `lastUsedAt` is older than the window, so a tab that failed to sign itself out is refused at
// its next request anyway. What this buys is that the person SEES it happen, on time, with a
// minute's notice, instead of discovering it when a save fails.
//
// Every decision is `idle-session.ts`, which is tested on its own; this file is the wiring —
// listeners, one interval, a dialog.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../shared/ui/Button';
import { Dialog } from '../../shared/ui/Dialog';
import { getIdleMinutes, renewSession } from '../../shared/lib/api-client';
import { queryClient } from '../../shared/lib/query-client';
import { useAppDispatch } from '../../store';
import { signedOut } from '../../store/authSlice';
import { useT } from '../localization/useT';
import { logoutRequest } from './api';
import {
  ACTIVITY_EVENTS,
  ACTIVITY_WRITE_THROTTLE_MS,
  clearActivity,
  idleStateAt,
  lastRenewForRetry,
  markActivity,
  readActivityAt,
  secondsLeft,
  shouldRenew,
} from './idle-session';
import { useSignOut, withoutIdleReason, type WhileAsking } from './useSignOut';

/** How often the countdown is recomputed. One second, because it is shown as seconds. */
const TICK_MS = 1_000;

export const IdleSessionGuard = ({
  children,
  signedOutPath = '/login?reason=idle',
}: {
  children: ReactNode;
  /**
   * Where an expired session lands. The staff sign-in by default; each portal passes its own, so
   * a customer or a candidate is never dropped on a sign-in screen that is not theirs.
   */
  signedOutPath?: string;
}): JSX.Element => {
  const t = useT();
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const [warningSeconds, setWarningSeconds] = useState<number | null>(null);

  // Refs, not state: the tick reads these every second and must never be the reason the tree
  // re-renders. Only the countdown itself is state, because only it is on screen.
  const lastRenewAt = useRef<number>(Date.now());
  const signingOut = useRef(false);
  const lastWrite = useRef(0);
  // The question of «Sign out now»'s sign-out while it is open (§3.8), as the way to take it down
  // unanswered; null while none is.
  const question = useRef<(() => void) | null>(null);

  // «Sign out now» is the person's own sign-out, the Topbar's (offline-mode design §3.4): it ends
  // the session even without the network and forgets the account. It lands on the same sign-in,
  // less the `reason=idle` that says the countdown ran out, which is not what happened.
  const { signOut, confirmation } = useSignOut(withoutIdleReason(signedOutPath));

  /**
   * Sign out because the window ran out.
   *
   * The server call is best-effort and its failure changes nothing: the session is already
   * unusable by the rule above, and a network error must not leave the person staring at a
   * screen that is no longer signed in. Local state is cleared either way.
   */
  const endSession = useCallback((): void => {
    if (signingOut.current) return;
    signingOut.current = true;
    setWarningSeconds(null);
    clearActivity();
    void logoutRequest()
      .catch(() => {
        // Already closed server-side, or unreachable. Nothing here depends on the answer.
      })
      .finally(() => {
        // ONE synchronous update, not two. Every route gate (`RequireAuth`, `RequirePortal`,
        // `RequireApplicantPortal`) answers a signed-out visitor with its own redirect to a bare
        // sign-in path. Scheduled normally, the store change renders first — on the OLD location —
        // the gate's redirect lands after the navigation below, and the reason is lost. Flushed
        // together, the sign-in route is the one that renders, so no gate is there to redirect.
        flushSync(() => {
          dispatch(signedOut());
          queryClient.clear();
          // `reason` is what lets the sign-in screen say WHY, instead of the bare form that reads
          // as "you were thrown out" to somebody who only stepped away for coffee.
          navigate(signedOutPath, { replace: true });
        });
      });
  }, [dispatch, navigate, signedOutPath]);

  /**
   * Told by «Sign out now»'s sign-out as its question opens (with the way to take it down) and as
   * it closes. While it is open the countdown runs on beneath it, with no warning put up over it
   * (the tick): the server's clock runs on while the person reads, so activity there renews the
   * session, and with nobody answering by the end of the window the tick takes the question down
   * unanswered, then signs out as the countdown does (§3.4, the copy kept). Closed, answered or
   * taken down, the countdown stops again until that sign-out returns.
   */
  const whileAsking: WhileAsking = (dismiss) => {
    question.current = dismiss;
    signingOut.current = dismiss === null;
  };

  /**
   * «Sign out now»: the countdown stops, and nothing here renews or signs out beside it, but for
   * the time its question is open (`whileAsking`). A sign-out the person cancels (the hook's
   * confirmation, from slice S3a) hands the countdown back.
   */
  const signOutNow = (): void => {
    if (signingOut.current) return;
    signingOut.current = true;
    setWarningSeconds(null);
    void signOut(whileAsking).then((done) => {
      if (!done) signingOut.current = false;
    });
  };

  /** Somebody is here: reset the count, and take the warning down if it was up. */
  const noteActivity = useCallback((): void => {
    const now = Date.now();
    markActivity(now);
    // React bails out when the next value is the one already held, so setting `null` on a tick
    // where no warning is up costs nothing and there is no need to read the current value.
    setWarningSeconds(null);
    lastWrite.current = now;
  }, []);

  /**
   * Renew now, and act on the answer. One path for the tick and for «stay signed in», so a renewal
   * that got no answer is asked again shortly whichever of them sent it.
   */
  const renewNow = useCallback((idleMs: number): void => {
    lastRenewAt.current = Date.now();
    void renewSession().then((outcome) => {
      // A refused renewal is a session that is already gone; the api client has signed the
      // app out through its own auth-loss handler, so there is nothing to do but stop.
      if (outcome === 'signedOut') signingOut.current = true;
      // No answer about the session — a dropped connection, a deploy, a rate limit. The
      // person stays signed in and the renewal is asked again shortly, not a cadence later.
      else if (outcome === 'unavailable')
        lastRenewAt.current = lastRenewForRetry(Date.now(), idleMs);
    });
  }, []);

  // ── The listeners ────────────────────────────────────────────────────────
  useEffect(() => {
    markActivity();
    const onActivity = (): void => {
      const now = Date.now();
      // Throttled: `pointermove` and `scroll` arrive in bursts and each one would otherwise be a
      // write to storage. The deadline is a minute away at worst, so five seconds of resolution
      // costs nothing and keeps a drag from writing a hundred times.
      if (now - lastWrite.current < ACTIVITY_WRITE_THROTTLE_MS) return;
      lastWrite.current = now;
      markActivity(now);
    };
    for (const name of ACTIVITY_EVENTS) {
      window.addEventListener(name, onActivity, { passive: true });
    }
    return () => {
      for (const name of ACTIVITY_EVENTS) window.removeEventListener(name, onActivity);
    };
  }, []);

  // ── The tick ─────────────────────────────────────────────────────────────
  useEffect(() => {
    const tick = (): void => {
      // Signing out already: a warning put back up, or a renewal, would only race it.
      if (signingOut.current) return;
      const idleMs = getIdleMinutes() * 60_000;
      if (idleMs <= 0) {
        // No window on this deployment, or the server has not said yet. Nothing counts down.
        setWarningSeconds(null);
        return;
      }
      const now = Date.now();
      const lastActivityAt = readActivityAt();
      const state = idleStateAt({ lastActivityAt, now, idleMs });

      if (state.phase === 'expired') {
        // «Sign out now»'s question still open, nobody having answered it: taken down unanswered
        // (a cancel, so nothing is wiped), that sign-out returns and hands the countdown back, and
        // the next tick ends the session here. Ended now, its return would race the logout.
        if (question.current !== null) question.current();
        else endSession();
        return;
      }

      // No warning over «Sign out now»'s open question: that question is the person's own sign-out,
      // already asked, and the warning would stack a second `Dialog` on it. Each saves the page's
      // scroll as it finds it and gives it back as it closes, and the question's saves it again at
      // every render here (its callbacks are new each time), so the two closing could leave the
      // page unable to scroll. Activity beneath it still renews, and the window's end takes it down.
      setWarningSeconds(
        state.phase === 'warning' && question.current === null ? secondsLeft(state.msLeft) : null,
      );

      // The renewal is what tells the server somebody is here, so it happens only when somebody
      // has been — see `shouldRenew`.
      if (shouldRenew({ lastActivityAt, lastRenewAt: lastRenewAt.current, now, idleMs })) {
        renewNow(idleMs);
      }
    };
    const id = window.setInterval(tick, TICK_MS);
    return () => {
      window.clearInterval(id);
    };
  }, [endSession, renewNow]);

  return (
    <>
      {children}
      <Dialog
        open={warningSeconds !== null}
        // Not dismissible by a stray click: the one way to answer this is to say you are here,
        // and a backdrop click that silently cancelled the warning while the countdown carried
        // on would be the worst of both.
        dismissOnOutsideClick={false}
        onClose={noteActivity}
        size="sm"
        title={t('auth.idle.warningTitle')}
        description={t('auth.idle.warningBody', { seconds: String(warningSeconds ?? 0) })}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={signOutNow}>
              {t('auth.idle.signOutNow')}
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                noteActivity();
                renewNow(getIdleMinutes() * 60_000);
              }}
            >
              {t('auth.idle.staySignedIn')}
            </Button>
          </div>
        }
      >
        <p className="text-sm text-[var(--color-text-muted)]">{t('auth.idle.warningHint')}</p>
      </Dialog>
      {confirmation}
    </>
  );
};
