// The welcome card «الحضور والانصراف» — the part that talks to the phone and the server.
//
// It gathers what `derivePunchCard` decides from: the server's answer about today, whether this
// browser is a phone, the device key it holds, the location permission and the position watch. It
// runs the ceremonies (register this phone, withdraw a request, punch) and hands every outcome back
// to the view as state. Browser globals are read in effects and handlers only, so the card renders
// in a node test as it does on a phone.
//
// The position is watched only while a punch can be made and the page is in front of the person:
// a hidden tab or a finished day lets the GPS rest. The punch challenge is fetched ahead of the tap
// and renewed before it expires, because a fingerprint prompt has to open in the tap itself — a
// round trip in between can cost the browser's permission to show it.
import { useEffect, useRef, useState } from 'react';
import {
  type MobilePunchKind,
  type MobilePunchOptionsDto,
  type MobilePunchRefusal,
} from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useAppSelector } from '../../../../../store';
import { errorMessage } from '../../../../../shared/lib/errors';
import { toast } from '../../../../../shared/ui/toast/toast-store';
import {
  mobilePunchOptions,
  reportClientPunchRefusal,
  useAfterMyAttendanceWrite,
  useMyMobileAttendance,
  withdrawMobileDevice,
} from '../mobile-attendance-api';
import { loadDeviceKey } from '../lib/device-key';
import {
  fixIsFresh,
  locationPermission,
  watchFix,
  type FixResult,
  type LocationPermission,
} from '../lib/geolocation';
import { isPhone } from '../lib/this-device';
import { optionsExpired, refusalOf, registerThisPhone, runPunch } from '../lib/punch-flow';
import { cairoClock, derivePunchCard, type PunchBusy } from './punch-card-view';
import { MobilePunchCardView } from './MobilePunchCardView';

/** How often the card re-reads the clock while a punch can be made (fix age, challenge expiry). */
const TICK_MS = 5_000;
/** How often a request waiting for HR asks whether it was approved — HR approves in person. */
const PENDING_POLL_MS = 10_000;
/** The shortest gap between two restarts of a watch whose fix went stale. */
const WATCH_RESTART_MS = 15_000;
/** After a failed prefetch, wait this long before asking again (the tap still asks at once). */
const OPTIONS_RETRY_MS = 30_000;

/** Refusals that mean the binding changed under the card: read the day again. */
const DEVICE_REFUSALS: readonly MobilePunchRefusal[] = [
  'deviceNotRegistered',
  'deviceNotApproved',
  'deviceMismatch',
];

/**
 * The location failures already reported, per kind, for this page load. Module-level on purpose:
 * the card can remount (a route change and back) without a second report of the same failure.
 */
const reportedLocationFailures = new Set<MobilePunchKind>();

export const MobilePunchCard = ({ className }: { className?: string }): JSX.Element | null => {
  const t = useT();
  const locale = useAppSelector((state) => state.locale.locale);
  const userId = useAppSelector((state) => state.auth.me?.id ?? null);
  const query = useMyMobileAttendance(userId !== null);
  const afterWrite = useAfterMyAttendanceWrite();

  const [phone, setPhone] = useState<boolean | null>(null);
  const [localKeyId, setLocalKeyId] = useState<string | null | undefined>(undefined);
  const [permission, setPermission] = useState<LocationPermission | null>(null);
  const [locationRequested, setLocationRequested] = useState(false);
  const [fixResult, setFixResult] = useState<FixResult | null>(null);
  const [watchRound, setWatchRound] = useState(0);
  const [visible, setVisible] = useState(true);
  const [now, setNow] = useState(() => new Date());
  const [busy, setBusy] = useState<PunchBusy | null>(null);
  const [refusal, setRefusal] = useState<MobilePunchRefusal | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  /** The challenge fetched ahead of the tap, for the kind it was asked for. */
  const options = useRef<{ kind: MobilePunchKind; options: MobilePunchOptionsDto } | null>(null);
  const optionsInFlight = useRef(false);
  const optionsFailedAt = useRef(0);
  const watchStartedAt = useRef(0);
  /** «إعادة المحاولة» was tapped: the next location failure is reported. */
  const retrying = useRef(false);
  const kindRef = useRef<MobilePunchKind | null>(null);
  const keyRef = useRef<string | null>(null);

  const view = derivePunchCard({
    data: query.data,
    loadError: query.error,
    isPhone: phone,
    localKeyId,
    permission,
    locationRequested,
    fixResult,
    now,
    busy,
    refusal,
    errorText,
  });
  const ready = view.state === 'ready';
  const kind = view.state === 'ready' ? view.kind : null;
  const pendingHere = view.state === 'pendingHere';
  kindRef.current = kind;
  keyRef.current = localKeyId ?? null;
  // Watch on its own once the person has said yes (or the browser cannot say); a «prompt» waits
  // for the button, so the browser's question comes from a tap and not out of nowhere.
  const mayWatch = permission === 'granted' || permission === 'unsupported' || locationRequested;
  const fixStale = fixResult !== null && fixResult.ok && !fixIsFresh(fixResult.fix, now);

  // ── What this browser is ──────────────────────────────────────────────────

  useEffect(() => {
    setPhone(isPhone());
  }, []);

  useEffect(() => {
    if (userId === null) return;
    let live = true;
    loadDeviceKey(userId).then(
      (key) => {
        if (live) setLocalKeyId(key?.keyId ?? null);
      },
      () => {
        if (live) setLocalKeyId(null);
      },
    );
    return () => {
      live = false;
    };
  }, [userId]);

  useEffect(() => {
    const read = (): void => setVisible(document.visibilityState === 'visible');
    read();
    document.addEventListener('visibilitychange', read);
    return () => document.removeEventListener('visibilitychange', read);
  }, []);

  // The permission is read again each time the page comes back: the person may have just allowed
  // the location in the browser's settings.
  useEffect(() => {
    if (!visible || phone !== true) return;
    let live = true;
    locationPermission().then(
      (answer) => {
        if (live) setPermission(answer);
      },
      () => {
        if (live) setPermission('prompt');
      },
    );
    return () => {
      live = false;
    };
  }, [visible, phone]);

  // ── The position ──────────────────────────────────────────────────────────

  useEffect(() => {
    if (!ready || !visible || !mayWatch) return;
    // A new watch owes a new answer: what the last one said (a refusal before the person allowed
    // it in the settings, a fix from before the tab was hidden) no longer holds.
    setFixResult(null);
    watchStartedAt.current = Date.now();
    return watchFix((result) => {
      setFixResult(result);
      if (!retrying.current) return;
      retrying.current = false;
      const failedKind = kindRef.current;
      if (result.ok || failedKind === null || reportedLocationFailures.has(failedKind)) return;
      // Asked again and still nothing: the attempt is kept like any refusal, once per kind.
      reportedLocationFailures.add(failedKind);
      reportClientPunchRefusal({
        kind: failedKind,
        reason: result.reason,
        keyId: keyRef.current,
      }).catch(() => undefined);
    });
  }, [ready, visible, mayWatch, watchRound]);

  useEffect(() => {
    if (!ready || !visible) return;
    setNow(new Date());
    const id = window.setInterval(() => setNow(new Date()), TICK_MS);
    return () => window.clearInterval(id);
  }, [ready, visible]);

  // A phone standing still may stop reporting; a fix that has aged out is asked for afresh.
  useEffect(() => {
    if (!fixStale || !ready || !visible) return;
    if (Date.now() - watchStartedAt.current < WATCH_RESTART_MS) return;
    setWatchRound((round) => round + 1);
  }, [fixStale, ready, visible, now]);

  // ── The challenge, ready before the tap ───────────────────────────────────

  useEffect(() => {
    if (!ready || !visible || kind === null || optionsInFlight.current) return;
    const held = options.current;
    if (held !== null && held.kind === kind && !optionsExpired(held.options, now)) return;
    if (Date.now() - optionsFailedAt.current < OPTIONS_RETRY_MS) return;
    optionsInFlight.current = true;
    void mobilePunchOptions({ kind })
      .then(
        (fresh) => {
          options.current = { kind, options: fresh };
        },
        () => {
          // Quiet: the tap asks again, and says what went wrong if it still does.
          options.current = null;
          optionsFailedAt.current = Date.now();
        },
      )
      .finally(() => {
        optionsInFlight.current = false;
      });
  }, [ready, visible, kind, now]);

  // A problem belongs to the state it was raised in: when the card becomes something else (a
  // refused punch found the phone unregistered), the new state says what to do, and the old
  // message would only contradict it.
  const shownState = useRef(view.state);
  useEffect(() => {
    if (shownState.current === view.state) return;
    shownState.current = view.state;
    setRefusal(null);
    setErrorText(null);
  }, [view.state]);

  // ── A request waiting for HR flips to approved on its own ─────────────────

  const { refetch } = query;
  useEffect(() => {
    if (!pendingHere || !visible) return;
    const id = window.setInterval(() => void refetch(), PENDING_POLL_MS);
    return () => window.clearInterval(id);
  }, [pendingHere, visible, refetch]);

  if (userId === null) return null;

  // ── The ceremonies ────────────────────────────────────────────────────────

  const clearProblem = (): void => {
    setRefusal(null);
    setErrorText(null);
  };

  /** A refusal in the card's words (a closed fingerprint prompt included), anything else as is. */
  const fail = (error: unknown): void => {
    const reason = refusalOf(error);
    if (reason === null) {
      setErrorText(errorMessage(error, locale));
      return;
    }
    setRefusal(reason);
    if (DEVICE_REFUSALS.includes(reason)) {
      // The binding is not what the card thought: read the day and this phone's key again, and
      // let the card become what they now say.
      void refetch();
      loadDeviceKey(userId).then(
        (key) => setLocalKeyId(key?.keyId ?? null),
        () => setLocalKeyId(null),
      );
    }
  };

  const register = async (): Promise<void> => {
    if (busy !== null) return;
    clearProblem();
    setBusy('registering');
    try {
      const updated = await registerThisPhone(userId);
      // The key the request names is the one this phone now holds: read it before the answer
      // lands, so the card goes straight to the code and never through «another phone».
      const key = await loadDeviceKey(userId).catch(() => null);
      setLocalKeyId(key?.keyId ?? null);
      afterWrite(updated);
    } catch (error) {
      fail(error);
    } finally {
      setBusy(null);
    }
  };

  const withdraw = async (): Promise<void> => {
    if (busy !== null) return;
    clearProblem();
    setBusy('withdrawing');
    try {
      afterWrite(await withdrawMobileDevice());
    } catch (error) {
      setErrorText(errorMessage(error, locale));
    } finally {
      setBusy(null);
    }
  };

  const punch = async (): Promise<void> => {
    if (view.state !== 'ready' || !view.canPunch || fixResult === null || !fixResult.ok) return;
    const punchKind = view.kind;
    // The freshest fix there is: the one the watch delivered last, checked fresh by `canPunch`.
    const { fix } = fixResult;
    clearProblem();
    try {
      let held = options.current;
      if (held === null || held.kind !== punchKind || optionsExpired(held.options, new Date())) {
        setBusy('preparing');
        held = { kind: punchKind, options: await mobilePunchOptions({ kind: punchKind }) };
      }
      // A challenge answers once, whatever the answer.
      options.current = null;
      setBusy('verifying');
      const updated = await runPunch({ userId, kind: punchKind, fix, options: held.options });
      afterWrite(updated);
      const counted = punchKind === 'in' ? updated.checkIn : updated.checkOut;
      // The counted punch is this one unless the fingerprint device got there first; then the
      // server's clock says when this one was recorded.
      const at = counted !== null && counted.origin === 'mobile' ? counted.at : updated.serverTime;
      toast.success(t(`attendance.mobile.toast.${punchKind}`, { time: cairoClock(at, locale) }));
    } catch (error) {
      options.current = null;
      fail(error);
    } finally {
      setBusy(null);
    }
  };

  const allowLocation = (): void => {
    setLocationRequested(true);
    setWatchRound((round) => round + 1);
  };

  const retryLocation = (): void => {
    clearProblem();
    retrying.current = true;
    setLocationRequested(true);
    setWatchRound((round) => round + 1);
    locationPermission().then(setPermission, () => undefined);
  };

  return (
    <MobilePunchCardView
      view={view}
      className={className}
      onRegister={() => void register()}
      onWithdraw={() => void withdraw()}
      onPunch={() => void punch()}
      onAllowLocation={allowLocation}
      onRetryLocation={retryLocation}
      onRetryLoad={() => void refetch()}
    />
  );
};
