// The welcome card «الحضور والانصراف» — the part that talks to the phone and the server.
//
// It gathers what `derivePunchCard` decides from: the server's answer about today, whether this
// browser is a phone, the device key it holds, the location permission and the position watch. It
// runs the ceremonies (register this phone, confirm it, punch) and hands every outcome back to the
// view as state. Browser globals are read in effects and handlers only (`phoneSystem` answers
// without one), so the card renders in a node test as it does on a phone.
//
// The position is watched only while a punch can be made and the page is in front of the person:
// a hidden tab or a finished day lets the GPS rest. The challenge (a punch's, or the registered
// phone's confirming itself in a browser that lacks its key) is fetched ahead of the tap
// and renewed before it expires, because a fingerprint prompt has to open in the tap itself — a
// round trip in between can cost the browser's permission to show it. From the tap to its
// answer no other is asked for: the server keeps the newest only (`shouldAskAhead`).
//
// Once there is a position, the server is asked whether it is inside an area (`shouldAskPlace`), and
// the card says so before the press. It never holds the button: an answer that does not come leaves
// the card as it was, and a press from outside is still kept for HR, who may have drawn the area too
// tight.
import { useEffect, useRef, useState } from 'react';
import {
  type MobilePunchKind,
  type MobilePunchOptionsDto,
  type MobilePunchRefusal,
} from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useConnectivity } from '../../../../../platform/offline/connectivity';
import { useCan } from '../../../../../platform/rbac/Can';
import { useAppSelector } from '../../../../../store';
import { errorMessage } from '../../../../../shared/lib/errors';
import { toast } from '../../../../../shared/ui/toast/toast-store';
import {
  mobileDeviceConfirmOptions,
  mobilePunchOptions,
  mobilePunchPlace,
  reportClientPunchRefusal,
  useAfterMyAttendanceWrite,
  useMyMobileAttendance,
} from '../mobile-attendance-api';
import { loadDeviceKey } from '../lib/device-key';
import {
  fixIsFresh,
  locationPermission,
  watchFix,
  type FixResult,
  type LocationPermission,
} from '../lib/geolocation';
import {
  PLACE_ANSWER_WITHIN_MS,
  placeShown,
  shouldAskPlace,
  type PlaceAnswer,
} from '../lib/punch-place';
import {
  canAskFingerprint,
  inMainBrowser,
  isPhone,
  isTooOld,
  phoneSystem,
} from '../lib/this-device';
import {
  confirmThisPhone,
  optionsExpired,
  refusalOf,
  registerThisPhone,
  runPunch,
  shouldAskAhead,
  type ChallengeFor,
} from '../lib/punch-flow';
import { cairoClock, derivePunchCard, type PunchBusy } from './punch-card-view';
import { MobilePunchCardView } from './MobilePunchCardView';
import { cairoToday } from '../../components/period';
import { RegularizationDialog } from '../../components/RegularizationDialog';
import { useFilingCanWait } from '../../components/regularization-form';

/** How often the card re-reads the clock while a punch can be made (fix age, challenge expiry). */
const TICK_MS = 5_000;
/** The shortest gap between two restarts of a watch whose fix went stale. */
const WATCH_RESTART_MS = 15_000;
/**
 * How often the card re-reads its day while a punch can be made. The work date moves on at a
 * cut-over (last night's check-out closes when tonight's window opens), and a card left open across
 * one would go on offering the old day's punch. The server writes nothing for it (`stale`), so this
 * only keeps the card from offering it.
 */
const REREAD_MS = 60_000;

const askChallenge = (kind: ChallengeFor): Promise<MobilePunchOptionsDto> =>
  kind === 'confirm' ? mobileDeviceConfirmOptions() : mobilePunchOptions({ kind });

/** Refusals that mean the binding changed under the card (HR removed it): read the day again. */
const DEVICE_REFUSALS: readonly MobilePunchRefusal[] = ['deviceNotRegistered', 'deviceMismatch'];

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
  // A check-in needs the server's clock: not online, the card says so and offers none (§3.10).
  const online = useConnectivity() === 'online';
  // What is offered instead (S4, `punchRegularize`): the employee's own correction request, whose
  // dialog queues it on the phone until the network returns. Only where it can wait: on a phone that
  // holds a copy of this account; elsewhere a filing with no network fails at once, so the card
  // offers nothing more than it did before S4. The check-in is never queued: this card hands the
  // dialog nothing but the day.
  const canRegularize = useCan()('attendance.requestRegularization');
  const filingCanWait = useFilingCanWait();
  const [regularizing, setRegularizing] = useState<string | null>(null);

  const [phone, setPhone] = useState<boolean | null>(null);
  const [fingerprint, setFingerprint] = useState(true);
  const [localKeyId, setLocalKeyId] = useState<string | null | undefined>(undefined);
  const [permission, setPermission] = useState<LocationPermission | null>(null);
  const [locationRequested, setLocationRequested] = useState(false);
  const [fixResult, setFixResult] = useState<FixResult | null>(null);
  const [watchRound, setWatchRound] = useState(0);
  const [visible, setVisible] = useState(true);
  const [now, setNow] = useState(() => new Date());
  const [busy, setBusy] = useState<PunchBusy | null>(null);
  const [refusal, setRefusal] = useState<MobilePunchRefusal | null>(null);
  /** What the server last said of where this phone is, and for which position. */
  const [placeAnswer, setPlaceAnswer] = useState<PlaceAnswer | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  /** The challenge fetched ahead of the tap, for the kind it was asked for. */
  const options = useRef<{ kind: ChallengeFor; options: MobilePunchOptionsDto } | null>(null);
  /** The ask ahead of the tap still on its way: a tap meanwhile waits for it, never asks beside it. */
  const optionsInFlight = useRef<{
    kind: ChallengeFor;
    asked: Promise<MobilePunchOptionsDto>;
  } | null>(null);
  const optionsFailedAt = useRef(0);
  /** The ask about the place still on its way, and when one last went out and last failed. */
  const placeAsk = useRef<{ current: symbol | null; askedAt: number; failedAt: number }>({
    current: null,
    askedAt: 0,
    failedAt: 0,
  });
  const watchStartedAt = useRef(0);
  /** «إعادة المحاولة» was tapped: the next location failure is reported. */
  const retrying = useRef(false);
  const kindRef = useRef<MobilePunchKind | null>(null);
  const keyRef = useRef<string | null>(null);

  // The server's clock against this browser's, from the last answer: the window after a check-in,
  // a challenge's expiry and a fix's age are all measured on the server's.
  const measuredOffsetMs =
    query.data === undefined ? 0 : Date.parse(query.data.serverTime) - query.dataUpdatedAt;
  const serverOffsetMs = Number.isFinite(measuredOffsetMs) ? measuredOffsetMs : 0;
  /** The server's time now, as near as this browser can tell. */
  const serverNow = (at: Date): Date => new Date(at.getTime() + serverOffsetMs);
  const view = derivePunchCard({
    data: query.data,
    loadError: query.error,
    serverOffsetMs,
    isPhone: phone,
    canAskFingerprint: fingerprint,
    isTooOld: isTooOld(),
    localKeyId,
    permission,
    locationRequested,
    fixResult,
    place:
      fixResult !== null && fixResult.ok
        ? placeShown(placeAnswer, fixResult.fix, now.getTime())
        : null,
    now,
    busy,
    refusal,
    errorText,
  });
  const ready = view.state === 'ready';
  const kind = view.state === 'ready' ? view.kind : null;
  /** What the card's one button would answer a challenge for. */
  const challenge: ChallengeFor | null = view.state === 'otherPhone' ? 'confirm' : kind;
  kindRef.current = kind;
  keyRef.current = localKeyId ?? null;
  // Watch on its own once the person has said yes (or the browser cannot say); a «prompt» waits
  // for the button, so the browser's question comes from a tap and not out of nowhere.
  const mayWatch = permission === 'granted' || permission === 'unsupported' || locationRequested;
  const fixStale = fixResult !== null && fixResult.ok && !fixIsFresh(fixResult.fix, now);

  // ── What this browser is ──────────────────────────────────────────────────

  useEffect(() => {
    setPhone(isPhone());
    setFingerprint(canAskFingerprint());
  }, []);

  useEffect(() => {
    if (userId === null) return;
    let live = true;
    loadDeviceKey().then(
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

  const waiting = challenge !== null;
  useEffect(() => {
    if (!waiting || !visible) return;
    setNow(new Date());
    const id = window.setInterval(() => setNow(new Date()), TICK_MS);
    return () => window.clearInterval(id);
  }, [waiting, visible]);

  // A phone standing still may stop reporting; a fix that has aged out is asked for afresh.
  useEffect(() => {
    if (!fixStale || !ready || !visible) return;
    if (Date.now() - watchStartedAt.current < WATCH_RESTART_MS) return;
    setWatchRound((round) => round + 1);
  }, [fixStale, ready, visible, now]);

  // ── Inside an area, or not ────────────────────────────────────────────────

  // Not while the punch waits for its time (`opensAt`): somebody who has just checked in need not be
  // told where they stand, and the card may stay open for hours. Not from the tap to its answer
  // either: the punch itself is then asking.
  const fix = fixResult !== null && fixResult.ok ? fixResult.fix : null;
  const mayAskPlace =
    view.state === 'ready' &&
    view.location.state === 'ok' &&
    view.opensAt === null &&
    visible &&
    online &&
    busy === null;
  useEffect(() => {
    const at = Date.now();
    const ask = placeAsk.current;
    if (
      fix === null ||
      !shouldAskPlace({
        ready: mayAskPlace,
        asking: ask.current !== null,
        fix,
        answer: placeAnswer,
        askedAt: ask.askedAt,
        failedAt: ask.failedAt,
        now: at,
      })
    ) {
      return;
    }
    const mine = Symbol('place');
    ask.current = mine;
    ask.askedAt = at;
    // Quiet: the card goes on without an answer, as it did before it asked.
    const giveUp = (): void => {
      if (ask.current !== mine) return;
      ask.current = null;
      ask.failedAt = at;
    };
    const timer = window.setTimeout(giveUp, PLACE_ANSWER_WITHIN_MS);
    mobilePunchPlace({ lat: fix.lat, lng: fix.lng, accuracyMeters: fix.accuracyMeters })
      .then((place) => {
        // One that comes after it was given up, or after a refusal, answers nobody.
        if (ask.current !== mine) return;
        ask.current = null;
        setPlaceAnswer({ fix, place, at });
      }, giveUp)
      .finally(() => window.clearTimeout(timer));
  }, [mayAskPlace, fix, placeAnswer, now]);

  /** A punch was refused as outside: what was said before it is out of date, and is asked again. */
  const askPlaceAgain = (): void => {
    const ask = placeAsk.current;
    // One still on its way answers for before the refusal: its `mine` no longer matches.
    ask.current = null;
    ask.askedAt = 0;
    ask.failedAt = 0;
    setPlaceAnswer(null);
  };

  // ── The challenge, ready before the tap ───────────────────────────────────

  useEffect(() => {
    if (challenge === null) return;
    const ask = shouldAskAhead({
      ready: waiting,
      visible,
      online,
      busy: busy !== null,
      asking: optionsInFlight.current !== null,
      kind: challenge,
      held: options.current,
      onServer: new Date(now.getTime() + serverOffsetMs),
      sinceFailureMs: Date.now() - optionsFailedAt.current,
    });
    if (!ask) return;
    const asked = askChallenge(challenge);
    optionsInFlight.current = { kind: challenge, asked };
    void asked
      .then(
        (fresh) => {
          options.current = { kind: challenge, options: fresh };
        },
        () => {
          // Quiet: the tap asks again, and says what went wrong if it still does.
          options.current = null;
          optionsFailedAt.current = Date.now();
        },
      )
      .finally(() => {
        optionsInFlight.current = null;
      });
  }, [waiting, visible, online, challenge, busy, now, serverOffsetMs]);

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

  const { refetch } = query;

  useEffect(() => {
    if (!ready || !visible || busy !== null) return;
    const id = window.setInterval(() => void refetch(), REREAD_MS);
    return () => window.clearInterval(id);
  }, [ready, visible, busy, refetch]);

  if (userId === null) return null;

  // ── The ceremonies ────────────────────────────────────────────────────────

  const clearProblem = (): void => {
    setRefusal(null);
    setErrorText(null);
  };

  /**
   * The binding is not what the card thought: read the day and this phone's key again, and let the
   * card become what they now say.
   */
  const rereadBinding = (): void => {
    void refetch();
    loadDeviceKey().then(
      (key) => setLocalKeyId(key?.keyId ?? null),
      () => setLocalKeyId(null),
    );
  };

  /** A refusal in the card's words (a closed fingerprint prompt included), anything else as is. */
  const fail = (error: unknown): void => {
    const reason = refusalOf(error);
    if (reason === null) {
      setErrorText(errorMessage(error, locale));
      return;
    }
    setRefusal(reason);
    if (reason === 'outsideAreas') askPlaceAgain();
    if (DEVICE_REFUSALS.includes(reason)) rereadBinding();
  };

  /** The phone gave no answer, in a browser that may be why: which one to open if it goes on. */
  const tryMainBrowser = (): void =>
    setErrorText(t(`attendance.mobile.tryBrowser.${phoneSystem()}`));

  const register = async (): Promise<void> => {
    if (busy !== null) return;
    clearProblem();
    setBusy('registering');
    try {
      const result = await registerThisPhone();
      if (result.outcome === 'alreadyRegistered') {
        // A phone was registered for this person since the card last read the day (another phone,
        // another tab): the day says which, and the card shows it rather than an error.
        rereadBinding();
        return;
      }
      if (result.outcome === 'phoneTaken') {
        // This phone is another employee's registered phone: one phone serves one employee.
        setErrorText(t('attendance.mobile.register.phoneTaken'));
        return;
      }
      if (result.outcome === 'noStorage') {
        setErrorText(t('attendance.mobile.otherPhone.noStorage'));
        return;
      }
      if (result.outcome === 'notConfirmed') {
        if (inMainBrowser()) fail(result.error);
        else tryMainBrowser();
        return;
      }
      // The key the registration names is the one this phone now holds: read it before the answer
      // lands, so the card goes straight to the punch and never through «another phone».
      const key = await loadDeviceKey().catch(() => null);
      setLocalKeyId(key?.keyId ?? null);
      afterWrite(result.day);
      toast.success(t('attendance.mobile.toast.registered'));
    } catch (error) {
      fail(error);
    } finally {
      setBusy(null);
    }
  };

  /** The challenge held ahead of this tap, while it can still be answered. */
  const heldFor = (wanted: ChallengeFor): MobilePunchOptionsDto | null => {
    const held = options.current;
    return held !== null &&
      held.kind === wanted &&
      !optionsExpired(held.options, serverNow(new Date()))
      ? held.options
      : null;
  };

  /**
   * None held: one already on its way is this tap's (a second beside it would leave the server
   * holding whichever reached it last, and the finger answering the other), else a new one.
   */
  const askNow = (wanted: ChallengeFor): Promise<MobilePunchOptionsDto> => {
    setBusy('preparing');
    const ahead = optionsInFlight.current;
    return ahead !== null && ahead.kind === wanted ? ahead.asked : askChallenge(wanted);
  };

  /** «هذا موبايلي المسجّل»: the registered phone, in a browser that does not hold its key. */
  const confirm = async (): Promise<void> => {
    if (view.state !== 'otherPhone' || busy !== null || !online) return;
    clearProblem();
    try {
      // Nothing awaited when one is held: the prompt opens in the tap itself.
      const held = heldFor('confirm') ?? (await askNow('confirm'));
      // A challenge answers once, whatever the answer.
      options.current = null;
      setBusy('confirming');
      const result = await confirmThisPhone(held);
      if (result.outcome === 'notConfirmed' && !inMainBrowser()) {
        tryMainBrowser();
        return;
      }
      if (result.outcome === 'notConfirmed' || result.outcome === 'noStorage') {
        setErrorText(t(`attendance.mobile.otherPhone.${result.outcome}`));
        return;
      }
      if (result.outcome === 'phoneTaken') {
        setErrorText(t('attendance.mobile.register.phoneTaken'));
        return;
      }
      setLocalKeyId(result.keyId);
      afterWrite(result.day);
      toast.success(t('attendance.mobile.toast.confirmed'));
    } catch (error) {
      options.current = null;
      fail(error);
    } finally {
      setBusy(null);
    }
  };

  const punch = async (): Promise<void> => {
    if (view.state !== 'ready' || !view.canPunch || !online) return;
    if (fixResult === null || !fixResult.ok) return;
    const punchKind = view.kind;
    const { workDate } = view;
    // The freshest fix there is: the one the watch delivered last, checked fresh by `canPunch`.
    const { fix } = fixResult;
    clearProblem();
    try {
      const held = heldFor(punchKind) ?? (await askNow(punchKind));
      // A challenge answers once, whatever the answer.
      options.current = null;
      setBusy('verifying');
      const updated = await runPunch({
        kind: punchKind,
        fix,
        options: held,
        workDate,
        serverOffsetMs,
      });
      afterWrite(updated);
      const counted = punchKind === 'in' ? updated.checkIn : updated.checkOut;
      // What became of it. Only `recorded` wrote anything: «recorded» is said for that alone.
      if (updated.outcome === 'stale') {
        // The card was out of date (read before a cut-over, pressed after it): nothing was written,
        // and the card now shows the day a punch made now belongs to.
        toast.warning(t('attendance.mobile.punch.stale'));
        return;
      }
      if (updated.outcome === 'alreadyRecorded') {
        toast.info(t('attendance.mobile.punch.alreadyRecorded'));
        return;
      }
      // `held`: it could not count yet — the card now says from when. (A server from before the
      // outcome sends none; then nothing counted for this kind means nothing was taken.)
      if (updated.outcome === 'held' || counted === null) return;
      // The counted punch is this one unless the fingerprint device got there first; then the
      // server's clock says when this one was recorded.
      const at = counted.origin === 'mobile' ? counted.at : updated.serverTime;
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

  // The day the card shows, or Cairo's today before the card has read one.
  const shownDay =
    view.state === 'loading' || view.state === 'error' ? cairoToday() : view.workDate;

  return (
    <>
      <MobilePunchCardView
        view={view}
        className={className}
        onRegister={() => void register()}
        onConfirm={() => void confirm()}
        onPunch={() => void punch()}
        onAllowLocation={allowLocation}
        onRetryLocation={retryLocation}
        onRetryLoad={() => void refetch()}
        offline={!online}
        phone={phoneSystem()}
        onRegularize={canRegularize && filingCanWait ? () => setRegularizing(shownDay) : undefined}
      />
      {regularizing !== null && (
        <RegularizationDialog workDate={regularizing} onClose={() => setRegularizing(null)} />
      )}
    </>
  );
};
