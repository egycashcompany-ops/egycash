// The welcome card «الحضور والانصراف», drawn — props in, markup out.
//
// Everything it shows was decided in `punch-card-view.ts`; this file only draws it, so the states
// render the same in a test as on a phone. The card wears the birthday card's language (a Card, an
// icon circle in the title) in an emerald tint, and is built for one thumb: every action is a full
// width target, the punch itself 56px tall.
import { type ReactNode } from 'react';
import { type Locale, type MyPunchDto } from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useAppSelector } from '../../../../../store';
import { Card } from '../../../../../shared/ui/Card';
import { Spinner } from '../../../../../shared/ui/Spinner';
import { ErrorState } from '../../../../../shared/ui/states/ErrorState';
import { LoadingState } from '../../../../../shared/ui/states/LoadingState';
import {
  AlertIcon,
  CheckIcon,
  FingerprintIcon,
  PhoneIcon,
  PinIcon,
} from '../../../../../shared/ui/icons';
import { cn } from '../../../../../shared/lib/cn';
import {
  cairoClock,
  metersText,
  workDayText,
  type PunchBusy,
  type PunchCardView,
  type PunchDay,
  type PunchLocation,
  type PunchProblem,
} from './punch-card-view';

type Translate = ReturnType<typeof useT>;

export interface MobilePunchCardViewProps {
  view: PunchCardView;
  onRegister: () => void;
  onWithdraw: () => void;
  onPunch: () => void;
  onAllowLocation: () => void;
  onRetryLocation: () => void;
  onRetryLoad: () => void;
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
        <p className="text-end text-xs text-slate-500 dark:text-slate-400" data-work-date={workDate}>
          {workDayText(workDate, locale)}
        </p>
      )}
    </div>
  );
};

/** «وردية الصباح · 09:00–17:00» — the times LTR, as every shift time in the app. */
const ShiftLine = ({ shift }: { shift: PunchDay['shift'] }): JSX.Element | null => {
  const t = useT();
  if (shift === null) return null;
  return (
    <p className="mt-3 flex flex-wrap items-center gap-x-1.5 text-xs text-slate-600 dark:text-slate-300">
      <bdi className="font-medium">{shift.name}</bdi>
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

/** One of the day's two counted punches: its time, and where it came from. */
const PunchTile = ({
  label,
  punch,
  locale,
}: {
  label: string;
  punch: MyPunchDto | null;
  locale: Locale;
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
      <PunchTile label={t('attendance.mobile.checkOut')} punch={day.checkOut} locale={locale} />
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

/** The card's one big action: full width, 56px, a spinner while it works. */
const BigButton = ({
  tone,
  icon,
  busy,
  disabled,
  onClick,
  children,
}: {
  tone: 'emerald' | 'brand';
  icon: ReactNode;
  busy: boolean;
  disabled: boolean;
  onClick: () => void;
  children: ReactNode;
}): JSX.Element => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled || busy}
    aria-busy={busy}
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
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
  >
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
      : busy === 'registering'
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

const LocationBox = ({
  location,
  canRetry,
  locale,
  onAllow,
  onRetry,
}: {
  location: PunchLocation;
  canRetry: boolean;
  locale: Locale;
  onAllow: () => void;
  onRetry: () => void;
}): JSX.Element => {
  const t = useT();
  const text =
    location.state === 'ok'
      ? t('attendance.mobile.location.ok', { meters: metersText(location.meters, locale) })
      : location.state === 'imprecise'
        ? t('attendance.mobile.location.imprecise', {
            meters: metersText(location.meters, locale),
          })
        : t(`attendance.mobile.location.${location.state}`);
  return (
    <div
      className={cn('rounded-lg border px-3 py-2.5 text-sm', LOCATION_TONE[location.state])}
      data-location={location.state}
    >
      <p className="flex items-start gap-2">
        {location.state === 'locating' ? (
          <Spinner className="mt-0.5 h-4 w-4 shrink-0" />
        ) : location.state === 'ok' ? (
          <CheckIcon className="mt-0.5 h-4 w-4 shrink-0" />
        ) : (
          <PinIcon className="mt-0.5 h-4 w-4 shrink-0" />
        )}
        <span>{text}</span>
      </p>
      {location.state === 'needsPermission' && (
        <div className="mt-2.5">
          <SecondButton onClick={onAllow}>
            <PinIcon className="h-4 w-4" />
            {t('attendance.mobile.location.allow')}
          </SecondButton>
        </div>
      )}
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
  onPunch,
  onAllowLocation,
  onRetryLocation,
}: {
  view: Extract<PunchCardView, { state: 'ready' }>;
  locale: Locale;
  onPunch: () => void;
  onAllowLocation: () => void;
  onRetryLocation: () => void;
}): JSX.Element => {
  const t = useT();
  const punching = view.busy === 'preparing' || view.busy === 'verifying';
  return (
    <div className="space-y-3" data-punch-kind={view.kind}>
      <LocationBox
        location={view.location}
        canRetry={view.canRetryLocation}
        locale={locale}
        onAllow={onAllowLocation}
        onRetry={onRetryLocation}
      />
      <ProblemAlert problem={view.problem} />
      <BigButton
        tone={view.kind === 'in' ? 'emerald' : 'brand'}
        icon={<FingerprintIcon className="h-6 w-6" />}
        busy={punching}
        disabled={!view.canPunch}
        onClick={onPunch}
      >
        {punching && view.busy !== null
          ? busyLabel(view.busy, t)
          : t(view.kind === 'in' ? 'attendance.mobile.punch.in' : 'attendance.mobile.punch.out')}
      </BigButton>
      <BusyLine busy={view.busy} />
      {view.kind === 'out' && view.checkIn !== null && (
        <p className="text-center text-sm text-slate-600 dark:text-slate-300" data-counted-in="true">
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

/** The six digits HR types, in two groups of three, left to right in either language. */
const MatchCode = ({ code }: { code: string }): JSX.Element => {
  const t = useT();
  const digits = code.split('');
  const spoken = digits.join(' ');
  return (
    <div
      dir="ltr"
      role="img"
      aria-label={t('attendance.mobile.pending.codeAria', { code: spoken })}
      className="flex justify-center gap-4"
      data-match-code={code}
    >
      {[digits.slice(0, 3), digits.slice(3)].map((group, g) => (
        <div key={g} className="flex gap-1.5" aria-hidden="true">
          {group.map((digit, i) => (
            <span
              key={i}
              className="grid h-14 w-10 place-items-center rounded-lg border border-emerald-200 bg-emerald-50 font-mono text-3xl font-bold tabular-nums text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200"
            >
              {digit}
            </span>
          ))}
        </div>
      ))}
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
          onPunch={props.onPunch}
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
              <p>
                {t(
                  view.device === 'pending'
                    ? 'attendance.mobile.desktop.pending'
                    : 'attendance.mobile.desktop.none',
                )}
              </p>
            )}
          </Note>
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

    case 'pendingHere':
      return (
        <div className="space-y-4 text-center">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {t('attendance.mobile.pending.codeLabel')}
          </p>
          <MatchCode code={view.matchCode} />
          <p className="text-sm leading-6 text-slate-700 dark:text-slate-200">
            {t('attendance.mobile.pending.show')}
          </p>
          <p className="flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="relative flex h-2 w-2" aria-hidden="true">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75 motion-reduce:animate-none" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
            </span>
            {t('attendance.mobile.pending.waiting')}
          </p>
          <ProblemAlert problem={view.problem} />
          <button
            type="button"
            onClick={props.onWithdraw}
            disabled={view.busy !== null}
            className="inline-flex min-h-11 items-center justify-center gap-2 px-4 text-sm font-medium text-slate-500 underline-offset-4 hover:text-slate-700 hover:underline disabled:cursor-not-allowed disabled:opacity-60 dark:text-slate-400 dark:hover:text-slate-200"
          >
            {view.busy === 'withdrawing' && <Spinner className="h-4 w-4" />}
            {view.busy === 'withdrawing'
              ? busyLabel('withdrawing', t)
              : t('attendance.mobile.pending.withdraw')}
          </button>
        </div>
      );

    case 'pendingElsewhere':
    case 'otherPhone':
      return (
        <div className="space-y-3">
          <Note
            tone="warning"
            icon={<PhoneIcon className="h-5 w-5 text-amber-600 dark:text-amber-300" />}
            title={t(
              view.state === 'otherPhone'
                ? 'attendance.mobile.otherPhone.title'
                : 'attendance.mobile.pendingElsewhere.title',
            )}
          >
            {view.state === 'otherPhone' && <RegisteredPhone label={view.registeredLabel} />}
            <p className={cn(view.state === 'otherPhone' && 'mt-2')}>
              {t(
                view.state === 'otherPhone'
                  ? 'attendance.mobile.otherPhone.body'
                  : 'attendance.mobile.pendingElsewhere.body',
              )}
            </p>
          </Note>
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
              : t('attendance.mobile.register.instead')}
          </BigButton>
          <BusyLine busy={view.busy} />
          <CountedSoFar day={view} locale={locale} />
        </div>
      );
  }
};

// ── The card ─────────────────────────────────────────────────────────────────

export const MobilePunchCardView = (props: MobilePunchCardViewProps): JSX.Element => {
  const { view, onRetryLoad, className } = props;
  const locale = useAppSelector((state) => state.locale.locale);
  const t = useT();

  return (
    <Card className={cn('flex flex-col p-5', className)}>
      <section aria-label={t('attendance.mobile.title')} data-punch-card={view.state}>
        <Title
          workDate={view.state === 'loading' || view.state === 'error' ? null : view.workDate}
          locale={locale}
        />
        {view.state === 'loading' ? (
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
