// The welcome card «الحضور والانصراف», drawn — props in, markup out.
//
// Everything it shows was decided in `punch-card-view.ts`; this file only draws it, so the states
// render the same in a test as on a phone. The card wears the birthday card's language (a Card, an
// icon circle in the title) in an emerald tint, and is built for one thumb: every action is a full
// width target, the punch itself 56px tall.
import { useId, useState, type ReactNode } from 'react';
import { type Locale, type MyPunchDto } from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useAppSelector } from '../../../../../store';
import { pluralKey } from '../../../../../shared/lib/plural';
import { Card } from '../../../../../shared/ui/Card';
import { Spinner } from '../../../../../shared/ui/Spinner';
import { ErrorState } from '../../../../../shared/ui/states/ErrorState';
import { LoadingState } from '../../../../../shared/ui/states/LoadingState';
import {
  AlertIcon,
  CheckIcon,
  ChevronIcon,
  FingerprintIcon,
  HelpIcon,
  PhoneIcon,
  PinIcon,
  WifiOffIcon,
} from '../../../../../shared/ui/icons';
import { cn } from '../../../../../shared/lib/cn';
import { isolate } from '../lib/area-geometry';
import { attemptDistanceText } from '../lib/distance-text';
import { type PhoneSystem } from '../lib/this-device';
import {
  cairoClock,
  locationStepsAfter,
  metersText,
  workDayText,
  type LocationSteps,
  type PunchBusy,
  type PunchCardView,
  type PunchDay,
  type PunchLocation,
  type PunchPlace,
  type PunchProblem,
} from './punch-card-view';

type Translate = ReturnType<typeof useT>;

export interface MobilePunchCardViewProps {
  view: PunchCardView;
  onRegister: () => void;
  onConfirm: () => void;
  onPunch: () => void;
  onAllowLocation: () => void;
  onRetryLocation: () => void;
  onRetryLoad: () => void;
  /**
   * The page is not online (`platform/offline/connectivity.ts`). A check-in takes its time from the
   * server, so none is offered without it: the card says why instead (offline-mode design §3.10).
   */
  offline?: boolean | undefined;
  /** Whose settings the steps under the location name, and whose browser to open. */
  phone: PhoneSystem;
  /**
   * Offered while not online (S4, `punchRegularize`): open the regularization dialog, whose
   * self-service filing waits in the phone's send queue. The check-in itself is never queued.
   */
  onRegularize?: (() => void) | undefined;
  className?: string | undefined;
}

// ── Pieces ───────────────────────────────────────────────────────────────────

/**
 * «من الموبايل · المقر الرئيسي», «من جهاز البصمة». The area is the company's own name for it, in
 * whichever script it was written: isolated, so an Arabic name keeps its order in an English line.
 */
const Origin = ({ punch }: { punch: MyPunchDto }): JSX.Element => {
  const t = useT();
  return (
    <>
      {t(`attendance.mobile.origin.${punch.origin}`)}
      {punch.origin === 'mobile' && punch.areaName !== null && (
        <>
          {' · '}
          <bdi>{punch.areaName}</bdi>
        </>
      )}
    </>
  );
};

const Title = ({ workDate, locale }: { workDate: string | null; locale: Locale }): JSX.Element => {
  const t = useT();
  return (
    <div className="flex items-center justify-between gap-3">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-100">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-emerald-50 text-emerald-600 dark:bg-emerald-950 dark:text-emerald-300">
          <FingerprintIcon className="h-5 w-5" />
        </span>
        {t('attendance.mobile.title')}
      </h2>
      {workDate !== null && (
        <p
          className="text-end text-xs text-slate-500 dark:text-slate-400"
          data-work-date={workDate}
        >
          {workDayText(workDate, locale)}
        </p>
      )}
    </div>
  );
};

/**
 * «وردية الصباح · 09:00–17:00» — the times LTR, as every shift time in the app.
 *
 * The hours are the day row's own expectation: an assigned shift, or — with none assigned — the
 * department's working hours or the branch's default pattern. Those two are not shift documents
 * and have no name, so the line says «مواعيد العمل» in its place rather than naming a shift
 * nobody assigned; the hours themselves are real either way.
 */
const ShiftLine = ({ shift }: { shift: PunchDay['shift'] }): JSX.Element | null => {
  const t = useT();
  if (shift === null) return null;
  return (
    <p className="mt-3 flex flex-wrap items-center gap-x-1.5 text-xs text-slate-600 dark:text-slate-300">
      {shift.name !== null ? (
        <bdi className="font-medium">{shift.name}</bdi>
      ) : (
        <span className="font-medium">{t('attendance.mobile.workingHours')}</span>
      )}
      <span aria-hidden="true">·</span>
      <span dir="ltr" className="tabular-nums">
        {shift.startTime}–{shift.endTime}
      </span>
      {shift.crossesMidnight && (
        <span className="text-slate-500 dark:text-slate-400">
          ({t('attendance.mobile.shiftNextDay')})
        </span>
      )}
    </p>
  );
};

/**
 * One of the day's two counted punches: its time, and where it came from.
 *
 * A departure that is not a check-out — the last scan, which the day row reports as the departure
 * until somebody checks out (a lunch-break code, a presence-only reader) — says so under its time:
 * the card is still offering «تسجيل الانصراف», and the tile must not read as if the day were closed.
 */
const PunchTile = ({
  label,
  punch,
  locale,
  lastScan = false,
}: {
  label: string;
  punch: MyPunchDto | null;
  locale: Locale;
  lastScan?: boolean;
}): JSX.Element => {
  const t = useT();
  return (
    <div className="min-w-0 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-800/50">
      <p className="text-xs text-slate-500 dark:text-slate-400">{label}</p>
      {punch === null ? (
        <p className="mt-1 text-sm text-slate-400 dark:text-slate-500">
          {t('attendance.mobile.notYet')}
        </p>
      ) : (
        <>
          <p className="mt-0.5 text-xl font-bold tabular-nums text-slate-900 dark:text-white">
            {cairoClock(punch.at, locale)}
          </p>
          <p className="break-words text-xs leading-5 text-slate-500 dark:text-slate-400">
            <Origin punch={punch} />
          </p>
          {lastScan && (
            <p
              className="text-xs leading-5 text-amber-700 dark:text-amber-300"
              data-last-scan="true"
            >
              {t('attendance.mobile.lastScanSoFar')}
            </p>
          )}
        </>
      )}
    </div>
  );
};

const DayTiles = ({ day, locale }: { day: PunchDay; locale: Locale }): JSX.Element => {
  const t = useT();
  return (
    <div className="grid grid-cols-2 gap-3" data-punch-day="true">
      <PunchTile label={t('attendance.mobile.checkIn')} punch={day.checkIn} locale={locale} />
      <PunchTile
        label={t('attendance.mobile.checkOut')}
        punch={day.checkOut}
        locale={locale}
        // Provisional only while the phone can still check out over it: once its one check-out
        // is spent, the card offers nothing more and the scan is the day's as it stands.
        lastScan={day.checkOut !== null && day.checkOut.direction !== 'out' && day.next === 'out'}
      />
    </div>
  );
};

/** A refusal or a failure, in plain words, above the action it is about. */
const ProblemAlert = ({ problem }: { problem: PunchProblem | null }): JSX.Element | null => {
  const t = useT();
  if (problem === null) return null;
  return (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300"
      {...(problem.kind === 'refusal' ? { 'data-refusal': problem.reason } : {})}
    >
      <AlertIcon className="mt-0.5 h-4 w-4 shrink-0" />
      <p>
        {problem.kind === 'refusal'
          ? t(`attendance.mobile.refusal.${problem.reason}`)
          : problem.text}
      </p>
    </div>
  );
};

/**
 * Not online: why no check-in can be made. Never queued for later — the time of a check-in is the
 * server's, taken as it arrives (`platform.offline.punch`). What can be done instead, when the card
 * is given it (`punchRegularize`): a correction request, which the manager and HR approve and which
 * may wait on the phone until the network returns.
 */
const OfflineNote = ({
  onRegularize,
}: {
  onRegularize?: (() => void) | undefined;
}): JSX.Element => {
  const t = useT();
  return (
    <div
      role="status"
      data-punch-offline="true"
      className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-100"
    >
      <WifiOffIcon className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="space-y-1.5">
        <p>{t('platform.offline.punch')}</p>
        {onRegularize !== undefined && (
          <button
            type="button"
            data-punch-regularize="true"
            onClick={onRegularize}
            className="text-start font-semibold underline underline-offset-2 hover:no-underline focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
          >
            {t('platform.offline.punchRegularize')}
          </button>
        )}
      </div>
    </div>
  );
};

/** The card's one big action: full width, 56px, a spinner while it works. */
const BigButton = ({
  tone,
  icon,
  busy,
  disabled,
  onClick,
  describedBy,
  children,
}: {
  tone: 'emerald' | 'brand';
  icon: ReactNode;
  busy: boolean;
  disabled: boolean;
  onClick: () => void;
  /** The ids of what says why the button is held, so a screen reader reads it with the button. */
  describedBy?: string | undefined;
  children: ReactNode;
}): JSX.Element => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled || busy}
    aria-busy={busy}
    aria-describedby={describedBy}
    data-primary-action="true"
    className={cn(
      'inline-flex h-14 w-full items-center justify-center gap-2.5 rounded-xl px-4 text-base font-semibold shadow-sm transition-colors',
      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900',
      'disabled:cursor-not-allowed',
      busy
        ? tone === 'emerald'
          ? 'bg-emerald-600/80 text-white'
          : 'bg-brand-600/80 text-white'
        : disabled
          ? 'bg-slate-200 text-slate-500 shadow-none dark:bg-slate-800 dark:text-slate-500'
          : tone === 'emerald'
            ? 'bg-emerald-600 text-white hover:bg-emerald-700 focus-visible:ring-emerald-500 active:bg-emerald-800'
            : 'bg-brand-600 text-white hover:bg-brand-700 focus-visible:ring-brand-500 active:bg-brand-800',
    )}
  >
    {busy ? <Spinner className="h-5 w-5" /> : icon}
    {children}
  </button>
);

const SECOND_ACTION =
  'inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700';

/** A second action, as easy to hit as the first and quieter to look at. */
const SecondButton = ({
  onClick,
  disabled = false,
  children,
}: {
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}): JSX.Element => (
  <button type="button" onClick={onClick} disabled={disabled} className={SECOND_ACTION}>
    {children}
  </button>
);

/**
 * What the person has to do while the card waits on them — the fingerprint prompt — said under the
 * button. The button itself carries the spinner and `aria-busy` for every other wait.
 */
const BusyLine = ({ busy }: { busy: PunchBusy | null }): JSX.Element | null => {
  const t = useT();
  const hint =
    busy === 'verifying'
      ? t('attendance.mobile.busy.verifyingHint')
      : busy === 'registering' || busy === 'confirming'
        ? t('attendance.mobile.busy.registeringHint')
        : null;
  if (hint === null) return null;
  return (
    <p role="status" className="text-center text-sm text-slate-500 dark:text-slate-400">
      {hint}
    </p>
  );
};

const busyLabel = (busy: PunchBusy, t: Translate): string => t(`attendance.mobile.busy.${busy}`);

// ── The location ─────────────────────────────────────────────────────────────

const LOCATION_TONE: Record<PunchLocation['state'], string> = {
  ok: 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200',
  locating:
    'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-300',
  needsPermission:
    'border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900 dark:bg-sky-950/50 dark:text-sky-200',
  imprecise:
    'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200',
  unavailable:
    'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200',
  denied:
    'border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300',
};

/** The question each set of steps answers, the steps on each phone, and what to do after them. */
const LOCATION_STEPS: Record<
  LocationSteps,
  { show: string; phone: Record<PhoneSystem, readonly string[]>; still: string }
> = {
  // Two places can block it. The browser keeps an answer for each site, and once it is «no» the page
  // cannot ask again; and the phone has a switch for the location itself and one for each browser.
  allow: {
    show: 'attendance.mobile.allow.show',
    phone: {
      android: [
        'attendance.mobile.allow.android.site',
        'attendance.mobile.allow.android.choose',
        'attendance.mobile.allow.android.phone',
        'attendance.mobile.allow.reopen',
      ],
      ios: [
        'attendance.mobile.allow.ios.services',
        'attendance.mobile.allow.ios.browser',
        'attendance.mobile.allow.ios.safari',
        'attendance.mobile.allow.reopen',
      ],
    },
    still: 'attendance.mobile.allow.still',
  },
  // A browser given an approximate position only (about ±2,000 m on Android) never gets a better one
  // by waiting. On Android there are two switches: the phone's, for the browser, and the one Chrome
  // has for each site since May 2026.
  precise: {
    show: 'attendance.mobile.precise.show',
    phone: {
      android: [
        'attendance.mobile.precise.android.appInfo',
        'attendance.mobile.precise.android.permission',
        'attendance.mobile.precise.android.site',
        'attendance.mobile.precise.reopen',
      ],
      ios: [
        'attendance.mobile.precise.ios.services',
        'attendance.mobile.precise.ios.browser',
        'attendance.mobile.precise.ios.turnOn',
        'attendance.mobile.precise.reopen',
      ],
    },
    still: 'attendance.mobile.precise.still',
  },
};

/**
 * How to allow the location, or to make it precise, behind its question. A page cannot open the
 * phone's settings: it can only say the way there. An installed system has no location permission of
 * its own, it uses the browser's, so the steps go through the browser.
 */
const LocationHelp = ({
  steps,
  phone,
}: {
  steps: LocationSteps;
  phone: PhoneSystem;
}): JSX.Element => {
  const t = useT();
  const { show, phone: byPhone, still } = LOCATION_STEPS[steps];
  return (
    <details className="group mt-2.5" data-location-steps={steps} data-phone={phone}>
      <summary
        className={cn(SECOND_ACTION, 'cursor-pointer list-none [&::-webkit-details-marker]:hidden')}
      >
        <HelpIcon className="h-5 w-5 shrink-0 rtl:-scale-x-100" />
        {t(show)}
        <ChevronIcon className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" />
      </summary>
      <ol className="mt-2.5 list-decimal space-y-1.5 ps-5">
        {byPhone[phone].map((key) => (
          <li key={key}>{t(key)}</li>
        ))}
      </ol>
      <p className="mt-2.5">{t(still)}</p>
    </details>
  );
};

/** Metres as a walk is judged by: to the ten from a hundred up — a phone's position is no finer. */
const walkText = (meters: number, locale: Locale, t: Translate): string =>
  attemptDistanceText(meters < 100 ? meters : Math.round(meters / 10) * 10, locale, t);

/** What the server said of the position, and what the person can do about it. */
const placeText = (place: PunchPlace, locale: Locale, t: Translate): string => {
  switch (place.state) {
    case 'inside':
      return t('attendance.mobile.place.inside', { area: isolate(place.area) });
    case 'outside':
      return t('attendance.mobile.place.outside', {
        distance: walkText(place.meters, locale, t),
        area: isolate(place.area),
      });
    case 'noArea':
      return t('attendance.mobile.place.noArea');
  }
};

const LocationBox = ({
  id,
  location,
  place,
  canRetry,
  locale,
  phone,
  onAllow,
  onRetry,
}: {
  id: string;
  location: PunchLocation;
  place: PunchPlace | null;
  canRetry: boolean;
  locale: Locale;
  phone: PhoneSystem;
  onAllow: () => void;
  onRetry: () => void;
}): JSX.Element => {
  const t = useT();
  const [stepsBefore, setStepsBefore] = useState<LocationSteps | null>(null);
  const steps = locationStepsAfter(stepsBefore, location.state);
  if (steps !== stepsBefore) setStepsBefore(steps);
  const found =
    location.state === 'ok'
      ? t('attendance.mobile.location.ok', { meters: metersText(location.meters, locale) })
      : null;
  const text =
    found !== null
      ? place === null
        ? found
        : placeText(place, locale, t)
      : location.state === 'imprecise'
        ? t('attendance.mobile.location.imprecise', {
            meters: metersText(location.meters, locale),
          })
        : t(`attendance.mobile.location.${location.state}`);
  // Green is kept for «inside»: a position that was only found reads as «all is well», and people
  // pressed on it from the street.
  const tone =
    location.state !== 'ok' || place?.state === 'inside'
      ? LOCATION_TONE[location.state]
      : place === null
        ? LOCATION_TONE.locating
        : LOCATION_TONE.imprecise;
  return (
    <div
      className={cn('rounded-lg border px-3 py-2.5 text-sm', tone)}
      data-location={location.state}
      data-place={place?.state}
    >
      <p className="flex items-start gap-2">
        {location.state === 'locating' ? (
          <Spinner className="mt-0.5 h-4 w-4 shrink-0" />
        ) : place?.state === 'inside' ? (
          <CheckIcon className="mt-0.5 h-4 w-4 shrink-0" />
        ) : (
          <PinIcon className="mt-0.5 h-4 w-4 shrink-0" />
        )}
        <span id={id} className={place === null ? undefined : 'font-medium'}>
          {text}
        </span>
      </p>
      {found !== null && place !== null && place.state !== 'noArea' && (
        <p className="ms-6 mt-1" data-place-hint="true">
          {place.state === 'inside'
            ? found
            : place.mayBeInside
              ? t('attendance.mobile.place.settle', {
                  meters: metersText(location.state === 'ok' ? location.meters : 0, locale),
                })
              : t('attendance.mobile.place.closer')}
        </p>
      )}
      {location.state === 'needsPermission' && (
        <div className="mt-2.5">
          <SecondButton onClick={onAllow}>
            <PinIcon className="h-4 w-4" />
            {t('attendance.mobile.location.allow')}
          </SecondButton>
        </div>
      )}
      {/* Keyed: the other steps are another question, and open closed. */}
      {steps !== null && <LocationHelp key={steps} steps={steps} phone={phone} />}
      {(location.state === 'denied' || location.state === 'unavailable') && (
        <div className="mt-2.5">
          <SecondButton onClick={onRetry} disabled={!canRetry}>
            {t('attendance.mobile.location.retry')}
          </SecondButton>
        </div>
      )}
    </div>
  );
};

// ── The states ───────────────────────────────────────────────────────────────

const ReadyBody = ({
  view,
  locale,
  offline,
  phone,
  onPunch,
  onRegularize,
  onAllowLocation,
  onRetryLocation,
}: {
  view: Extract<PunchCardView, { state: 'ready' }>;
  locale: Locale;
  offline: boolean;
  phone: PhoneSystem;
  onPunch: () => void;
  onRegularize?: (() => void) | undefined;
  onAllowLocation: () => void;
  onRetryLocation: () => void;
}): JSX.Element => {
  const t = useT();
  const punching = view.busy === 'preparing' || view.busy === 'verifying';
  const locationId = useId();
  const opensId = useId();
  // What stands between the person and a punch is read with the button: the location when that is
  // not good yet or lies outside, the time it opens when a hold is the reason.
  const wellPlaced =
    view.location.state === 'ok' && (view.place === null || view.place.state === 'inside');
  const describedBy =
    [wellPlaced ? null : locationId, view.canPunch || view.opensAt === null ? null : opensId]
      .filter((id): id is string => id !== null)
      .join(' ') || undefined;
  return (
    <div className="space-y-3" data-punch-kind={view.kind}>
      <LocationBox
        id={locationId}
        location={view.location}
        place={view.place}
        canRetry={view.canRetryLocation}
        locale={locale}
        phone={phone}
        onAllow={onAllowLocation}
        onRetry={onRetryLocation}
      />
      <ProblemAlert problem={view.problem} />
      {/* Not online, the reason takes the button's place: no check-in is offered at all. */}
      {offline ? (
        <OfflineNote onRegularize={onRegularize} />
      ) : (
        <BigButton
          tone={view.kind === 'in' ? 'emerald' : 'brand'}
          icon={<FingerprintIcon className="h-6 w-6" />}
          busy={punching}
          disabled={!view.canPunch}
          onClick={onPunch}
          describedBy={describedBy}
        >
          {punching && view.busy !== null
            ? busyLabel(view.busy, t)
            : t(view.kind === 'in' ? 'attendance.mobile.punch.in' : 'attendance.mobile.punch.out')}
        </BigButton>
      )}
      <BusyLine busy={view.busy} />
      {view.opensAt !== null && (
        <p
          id={opensId}
          role="status"
          className="text-center text-sm text-slate-500 dark:text-slate-400"
          data-opens-at={view.opensAt}
          data-opens-for={view.opensFor ?? undefined}
        >
          {view.opensFor === 'day'
            ? t('attendance.mobile.punch.dayOpensAt', { time: cairoClock(view.opensAt, locale) })
            : /* The gap is the organization's setting, so its count varies — and Arabic counts in
                 five forms («دقيقة · دقيقتين · 10 دقائق · 15 دقيقة»): one key per form. Measured
                 from the check-in, or from a later scan the punch would be folded into. */
              t(
                pluralKey(
                  view.opensFor === 'retap'
                    ? 'attendance.mobile.punch.retapOpensAt'
                    : 'attendance.mobile.punch.outOpensAt',
                  locale,
                  view.minPunchGapMinutes,
                ),
                { time: cairoClock(view.opensAt, locale), minutes: view.minPunchGapMinutes },
              )}
        </p>
      )}
      {view.kind === 'out' && view.checkIn !== null && (
        <p
          className="text-center text-sm text-slate-600 dark:text-slate-300"
          data-counted-in="true"
        >
          {t('attendance.mobile.checkedInAt', { time: cairoClock(view.checkIn.at, locale) })}
          <span className="text-slate-500 dark:text-slate-400">
            {' · '}
            <Origin punch={view.checkIn} />
          </span>
        </p>
      )}
    </div>
  );
};

/** A note in a soft box, with its icon. */
const Note = ({
  tone,
  icon,
  title,
  children,
}: {
  tone: 'neutral' | 'warning';
  icon: ReactNode;
  title: string;
  children?: ReactNode;
}): JSX.Element => (
  <div
    className={cn(
      'flex items-start gap-3 rounded-lg border px-3 py-3 text-sm',
      tone === 'warning'
        ? 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-100'
        : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-200',
    )}
  >
    <span className="mt-0.5 shrink-0">{icon}</span>
    <div className="min-w-0">
      <p className="font-medium">{title}</p>
      {children !== undefined && (
        <div className="mt-1 text-slate-600 dark:text-slate-300">{children}</div>
      )}
    </div>
  </div>
);

/**
 * «الموبايل المسجّل» over «Samsung SM-A546E · Chrome 131» — the label as the phone wrote it, on a
 * line of its own and isolated, so it never wraps into the Arabic around it.
 */
const RegisteredPhone = ({ label }: { label: string }): JSX.Element => {
  const t = useT();
  return (
    <div data-registered-phone="true">
      <p className="text-xs">{t('attendance.mobile.registeredPhone')}</p>
      <p className="font-medium text-slate-800 dark:text-slate-100">
        <bdi dir="ltr">{label}</bdi>
      </p>
    </div>
  );
};

/** The day's counted punches under a registration step — only once there is one to show. */
const CountedSoFar = ({ day, locale }: { day: PunchDay; locale: Locale }): JSX.Element | null =>
  day.checkIn === null && day.checkOut === null ? null : (
    <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
      <DayTiles day={day} locale={locale} />
    </div>
  );

const Body = ({
  view,
  locale,
  props,
}: {
  view: Exclude<PunchCardView, { state: 'loading' } | { state: 'error' }>;
  locale: Locale;
  props: MobilePunchCardViewProps;
}): JSX.Element => {
  const t = useT();
  switch (view.state) {
    case 'ready':
      return (
        <ReadyBody
          view={view}
          locale={locale}
          offline={props.offline === true}
          phone={props.phone}
          onPunch={props.onPunch}
          onRegularize={props.onRegularize}
          onAllowLocation={props.onAllowLocation}
          onRetryLocation={props.onRetryLocation}
        />
      );

    case 'done':
      return (
        <div className="space-y-4">
          <div className="flex items-center gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-3 dark:border-emerald-900 dark:bg-emerald-950/50">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-emerald-600 text-white">
              <CheckIcon className="h-5 w-5" />
            </span>
            <p className="text-sm font-semibold text-emerald-800 dark:text-emerald-200">
              {t('attendance.mobile.done')}
            </p>
          </div>
          <DayTiles day={view} locale={locale} />
        </div>
      );

    case 'desktop':
      return (
        <div className="space-y-4">
          <DayTiles day={view} locale={locale} />
          <Note
            tone="neutral"
            icon={<PhoneIcon className="h-5 w-5 text-slate-500 dark:text-slate-400" />}
            title={t('attendance.mobile.desktop.only')}
          >
            {view.device === 'active' && view.registeredLabel !== null ? (
              <RegisteredPhone label={view.registeredLabel} />
            ) : (
              <p>{t('attendance.mobile.desktop.none')}</p>
            )}
          </Note>
        </div>
      );

    case 'otherBrowser':
    case 'oldPhone':
      return (
        <div className="space-y-3">
          <Note
            tone="warning"
            icon={<PhoneIcon className="h-5 w-5 text-amber-600 dark:text-amber-300" />}
            title={t(`attendance.mobile.${view.state}.title`)}
          >
            <p>
              {view.state === 'oldPhone'
                ? t('attendance.mobile.oldPhone.body')
                : t(`attendance.mobile.otherBrowser.${props.phone}`)}
            </p>
            {view.registeredLabel !== null && (
              <div className="mt-2">
                <RegisteredPhone label={view.registeredLabel} />
              </div>
            )}
          </Note>
          {/* A correction request needs no fingerprint: it is offered here as on every other card. */}
          {props.offline === true && <OfflineNote onRegularize={props.onRegularize} />}
          <CountedSoFar day={view} locale={locale} />
        </div>
      );

    case 'unregistered':
      return (
        <div className="space-y-3">
          <div>
            <p className="font-semibold text-slate-800 dark:text-slate-100">
              {t('attendance.mobile.register.title')}
            </p>
            <p className="mt-1 text-sm leading-6 text-slate-600 dark:text-slate-300">
              {t('attendance.mobile.register.body')}
            </p>
          </div>
          <ProblemAlert problem={view.problem} />
          <BigButton
            tone="brand"
            icon={<PhoneIcon className="h-6 w-6" />}
            busy={view.busy === 'registering'}
            disabled={view.busy !== null}
            onClick={props.onRegister}
          >
            {view.busy === 'registering'
              ? busyLabel('registering', t)
              : t('attendance.mobile.register.action')}
          </BigButton>
          <BusyLine busy={view.busy} />
          <CountedSoFar day={view} locale={locale} />
        </div>
      );

    case 'otherPhone':
      // The registered phone in another browser confirms itself with its fingerprint. Another phone
      // cannot: it waits for HR to remove the registered one, and then registers.
      return (
        <div className="space-y-3">
          <Note
            tone="warning"
            icon={<PhoneIcon className="h-5 w-5 text-amber-600 dark:text-amber-300" />}
            title={t('attendance.mobile.otherPhone.title')}
          >
            <RegisteredPhone label={view.registeredLabel} />
            <p className="mt-2">{t('attendance.mobile.otherPhone.body')}</p>
            <p className="mt-2" data-change-phone="true">
              {t('attendance.mobile.otherPhone.changed')}
            </p>
          </Note>
          <ProblemAlert problem={view.problem} />
          {props.offline === true ? (
            <OfflineNote onRegularize={props.onRegularize} />
          ) : (
            <BigButton
              tone="brand"
              icon={<FingerprintIcon className="h-6 w-6" />}
              busy={view.busy !== null}
              disabled={view.busy !== null}
              onClick={props.onConfirm}
            >
              {view.busy === null
                ? t('attendance.mobile.otherPhone.action')
                : busyLabel(view.busy, t)}
            </BigButton>
          )}
          <BusyLine busy={view.busy} />
          <CountedSoFar day={view} locale={locale} />
        </div>
      );
  }
};

// ── The card ─────────────────────────────────────────────────────────────────

export const MobilePunchCardView = (props: MobilePunchCardViewProps): JSX.Element => {
  const { view, onRetryLoad, offline = false, onRegularize, className } = props;
  const locale = useAppSelector((state) => state.locale.locale);
  const t = useT();

  return (
    <Card className={cn('flex flex-col p-5', className)}>
      <section aria-label={t('attendance.mobile.title')} data-punch-card={view.state}>
        <Title
          workDate={view.state === 'loading' || view.state === 'error' ? null : view.workDate}
          locale={locale}
        />
        {(view.state === 'loading' || view.state === 'error') && offline ? (
          // Nothing read yet and no network to read it: the reason, not a spinner that never ends.
          <div className="mt-4">
            <OfflineNote onRegularize={onRegularize} />
          </div>
        ) : view.state === 'loading' ? (
          <LoadingState />
        ) : view.state === 'error' ? (
          <ErrorState error={view.error} onRetry={onRetryLoad} />
        ) : (
          <>
            <ShiftLine shift={view.shift} />
            <div className="mt-4">
              <Body view={view} locale={locale} props={props} />
            </div>
          </>
        )}
      </section>
    </Card>
  );
};
