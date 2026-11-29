// One refused phone punch, in full — «عرض على الخريطة» on the review page.
//
// The list says «على بعد 350 م من المقر الرئيسي»; this dialog lets the reviewer SEE it: the point
// the phone reported, the circle of its accuracy (a fix of ± 80 m says «somewhere in here», not
// «here»), and the company's active areas around it, with the nearest one drawn heavier. Beside
// the map, everything the phone sent with the attempt — down to the network address — because a
// refusal is kept precisely so somebody can look at it afterwards and judge it.
//
// Nothing here decides anything. A refused punch stays refused; a real correction to the day goes
// through the regularization chain like any other. The dialog only shows.
//
// This file also carries the few words and formats the review page and the dialog share (the
// reason labels and their colours, Cairo times, distances), so the two can never say the same
// thing two ways.
//
// The map is Leaflet, which reads `window` the moment it loads: `AttemptPointMap` is imported
// lazily, and only after the dialog has mounted in a browser — a render outside one (the specs)
// draws the placeholder and never asks for the chunk.
import { Suspense, lazy, useEffect, useState, type ReactNode } from 'react';
import {
  type AttendanceAreaDto,
  type Locale,
  type MobileDeviceEmployeeRef,
  type MobilePunchKind,
  type MobilePunchRefusal,
  type RefusedPunchAttemptDto,
} from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useAppSelector } from '../../../../../store';
import { ErrorBoundary } from '../../../../../platform/app/ErrorBoundary';
import { Badge, Button, Dialog, type Tone } from '../../../../../shared/ui';
import { AlertIcon, ExternalLinkIcon, PinIcon } from '../../../../../shared/ui/icons';
import { googleMapsUrl } from '../../../../../shared/lib/google-maps-url';
import { cn } from '../../../../../shared/lib/cn';

const AttemptPointMap = lazy(async () => import('./AttemptPointMap'));

type Translate = ReturnType<typeof useT>;

// ── Numbers and times ───────────────────────────────────────────────────────

const CAIRO = 'Africa/Cairo';

/** Western digits in both languages; Arabic keeps everything else its locale decides. */
export const attemptIntlLocale = (locale: Locale): string =>
  locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB';

type MomentStyle = 'clock' | 'day' | 'full';

const MOMENT_OPTIONS: Record<MomentStyle, Intl.DateTimeFormatOptions> = {
  clock: { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: CAIRO },
  day: { day: 'numeric', month: 'short', year: 'numeric', timeZone: CAIRO },
  // Seconds too: a reviewer lining the attempt up with the device's own log needs them.
  full: {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    timeZone: CAIRO,
  },
};

/** Made once per locale and style: a table formats every row's time on every render. */
const momentFormats = new Map<string, Intl.DateTimeFormat>();
const momentFormat = (locale: Locale, style: MomentStyle): Intl.DateTimeFormat => {
  const key = `${locale}:${style}`;
  let format = momentFormats.get(key);
  if (format === undefined) {
    format = new Intl.DateTimeFormat(attemptIntlLocale(locale), MOMENT_OPTIONS[style]);
    momentFormats.set(key, format);
  }
  return format;
};

/** «10:05» — the Cairo clock, whatever the reviewer's computer is set to. */
export const attemptClock = (iso: string, locale: Locale): string =>
  momentFormat(locale, 'clock').format(new Date(iso));

/** «29 نوفمبر 2026» — the Cairo date. */
export const attemptDay = (iso: string, locale: Locale): string =>
  momentFormat(locale, 'day').format(new Date(iso));

/** «الأحد، 29 نوفمبر 2026 في 10:05:42» — the whole instant, for the dialog. */
export const attemptMoment = (iso: string, locale: Locale): string =>
  momentFormat(locale, 'full').format(new Date(iso));

const numberFormats = new Map<string, Intl.NumberFormat>();
const numberFormat = (locale: Locale, fractionDigits: 0 | 1): Intl.NumberFormat => {
  const key = `${locale}:${String(fractionDigits)}`;
  let format = numberFormats.get(key);
  if (format === undefined) {
    format = new Intl.NumberFormat(attemptIntlLocale(locale), {
      maximumFractionDigits: fractionDigits,
    });
    numberFormats.set(key, format);
  }
  return format;
};

/** «350 م» under a kilometre, «12.4 كم» from one up — a home across the city reads as one. */
export const attemptDistanceText = (meters: number, locale: Locale, t: Translate): string => {
  const whole = Math.round(Math.max(0, meters));
  return whole < 1000
    ? t('attendance.attempts.meters', { n: numberFormat(locale, 0).format(whole) })
    : t('attendance.attempts.kilometers', { n: numberFormat(locale, 1).format(whole / 1000) });
};

/** «± 12 م» — how rough the phone said its own fix was. */
export const attemptAccuracyText = (meters: number, locale: Locale, t: Translate): string =>
  `± ${attemptDistanceText(meters, locale, t)}`;

// ── Words ───────────────────────────────────────────────────────────────────

/**
 * Red for the one refusal the areas exist for, amber for the location problems around it, slate
 * for the phone and the fingerprint. A `Record`, so a reason added to the contracts cannot reach
 * the screen without a colour — and the page's reason filter groups by these same colours.
 */
export const ATTEMPT_REASON_TONE: Record<MobilePunchRefusal, Tone> = {
  outsideAreas: 'danger',
  lowAccuracy: 'warning',
  locationUnavailable: 'warning',
  locationDenied: 'warning',
  deviceNotRegistered: 'neutral',
  deviceNotApproved: 'neutral',
  deviceMismatch: 'neutral',
  fingerprintFailed: 'neutral',
  notAPhone: 'neutral',
};

/** The reviewer's short label. Literal keys, so the module's i18n scan sees every one. */
export const attemptReasonLabel = (reason: MobilePunchRefusal, t: Translate): string => {
  switch (reason) {
    case 'outsideAreas':
      return t('attendance.attempts.reason.outsideAreas');
    case 'lowAccuracy':
      return t('attendance.attempts.reason.lowAccuracy');
    case 'locationUnavailable':
      return t('attendance.attempts.reason.locationUnavailable');
    case 'locationDenied':
      return t('attendance.attempts.reason.locationDenied');
    case 'deviceNotRegistered':
      return t('attendance.attempts.reason.deviceNotRegistered');
    case 'deviceNotApproved':
      return t('attendance.attempts.reason.deviceNotApproved');
    case 'deviceMismatch':
      return t('attendance.attempts.reason.deviceMismatch');
    case 'fingerprintFailed':
      return t('attendance.attempts.reason.fingerprintFailed');
    default:
      return t('attendance.attempts.reason.notAPhone');
  }
};

/** What the reason MEANS, in one sentence — the dialog says it under the badge. */
export const attemptReasonHint = (reason: MobilePunchRefusal, t: Translate): string => {
  switch (reason) {
    case 'outsideAreas':
      return t('attendance.attempts.reasonHint.outsideAreas');
    case 'lowAccuracy':
      return t('attendance.attempts.reasonHint.lowAccuracy');
    case 'locationUnavailable':
      return t('attendance.attempts.reasonHint.locationUnavailable');
    case 'locationDenied':
      return t('attendance.attempts.reasonHint.locationDenied');
    case 'deviceNotRegistered':
      return t('attendance.attempts.reasonHint.deviceNotRegistered');
    case 'deviceNotApproved':
      return t('attendance.attempts.reasonHint.deviceNotApproved');
    case 'deviceMismatch':
      return t('attendance.attempts.reasonHint.deviceMismatch');
    case 'fingerprintFailed':
      return t('attendance.attempts.reasonHint.fingerprintFailed');
    default:
      return t('attendance.attempts.reasonHint.notAPhone');
  }
};

export const attemptKindLabel = (kind: MobilePunchKind, t: Translate): string =>
  kind === 'in' ? t('attendance.attempts.kind.in') : t('attendance.attempts.kind.out');

/** The name the reader's language has; an Arabic-only record reads in Arabic on an English page. */
export const attemptEmployeeName = (employee: MobileDeviceEmployeeRef, locale: Locale): string =>
  locale === 'en' && employee.fullNameEn !== null && employee.fullNameEn.trim() !== ''
    ? employee.fullNameEn
    : employee.fullNameAr;

/**
 * Where the point was, against the areas: «على بعد 350 م من المقر الرئيسي», «داخل المقر الرئيسي»
 * (a punch refused for another reason can stand inside one), or that no area was active to measure
 * against. Null when the phone sent no position at all — each caller says that in its own room.
 */
export const attemptPlaceText = (
  attempt: Pick<RefusedPunchAttemptDto, 'position' | 'nearestArea'>,
  locale: Locale,
  t: Translate,
): string | null => {
  if (attempt.position === null) return null;
  const area = attempt.nearestArea;
  if (area === null) return t('attendance.attempts.noActiveArea');
  return area.distanceMeters <= 0
    ? t('attendance.attempts.insideArea', { area: area.name })
    : t('attendance.attempts.distance', {
        distance: attemptDistanceText(area.distanceMeters, locale, t),
        area: area.name,
      });
};

export const AttemptReasonBadge = ({ reason }: { reason: MobilePunchRefusal }): JSX.Element => {
  const t = useT();
  const tone = ATTEMPT_REASON_TONE[reason];
  return (
    // The hooks are inert markup a test can read the colour by, without leaning on class names.
    <span data-attempt-reason={reason} data-reason-tone={tone} className="inline-flex">
      <Badge tone={tone} size="sm" className="whitespace-nowrap">
        {attemptReasonLabel(reason, t)}
      </Badge>
    </span>
  );
};

// ── The body ────────────────────────────────────────────────────────────────

const Detail = ({ label, children }: { label: string; children: ReactNode }): JSX.Element => (
  <div className="min-w-0">
    <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</dt>
    <dd className="mt-0.5 break-words text-sm text-slate-800 dark:text-slate-100">{children}</dd>
  </div>
);

const Muted = ({ children }: { children: ReactNode }): JSX.Element => (
  <span className="text-slate-400 dark:text-slate-500">{children}</span>
);

const MapPlaceholder = (): JSX.Element => (
  <div className="h-72 w-full animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
);

const Swatch = ({ className }: { className: string }): JSX.Element => (
  <span aria-hidden="true" className={cn('inline-block shrink-0', className)} />
);

/**
 * Everything the dialog shows, without the dialog — so a render outside a browser can read it
 * (`Dialog` portals to `document.body`).
 */
export const AttemptDetails = ({
  attempt,
  areas,
  areasFailed = false,
}: {
  attempt: RefusedPunchAttemptDto;
  /** The company's areas; undefined while they load (the point is drawn meanwhile). */
  areas: readonly AttendanceAreaDto[] | undefined;
  areasFailed?: boolean;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  // Leaflet is asked for only once this has mounted in a browser.
  const [inBrowser, setInBrowser] = useState(false);
  useEffect(() => setInBrowser(true), []);

  const { employee, position } = attempt;
  const place = attemptPlaceText(attempt, locale, t);
  const extra = [employee.department].filter(
    (part): part is string => part !== null && part.trim() !== '',
  );

  return (
    <div className="space-y-5">
      <div
        className={cn(
          'flex flex-col gap-2 rounded-lg border px-3 py-2.5 sm:flex-row sm:items-center sm:gap-3',
          ATTEMPT_REASON_TONE[attempt.reason] === 'danger'
            ? 'border-red-200 bg-red-50/60 dark:border-red-900/60 dark:bg-red-950/30'
            : ATTEMPT_REASON_TONE[attempt.reason] === 'warning'
              ? 'border-amber-200 bg-amber-50/60 dark:border-amber-900/60 dark:bg-amber-950/30'
              : 'border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800/50',
        )}
      >
        <AttemptReasonBadge reason={attempt.reason} />
        <p className="text-sm text-slate-700 dark:text-slate-200">
          {attemptReasonHint(attempt.reason, t)}
        </p>
      </div>

      <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
        <Detail label={t('attendance.attempts.detail.employee')}>
          <span className="font-medium">{attemptEmployeeName(employee, locale)}</span>
          <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">
            <span className="font-mono" dir="ltr">
              {employee.code}
            </span>
            {extra.map((part) => (
              <span key={part}>
                {' · '}
                <bdi>{part}</bdi>
              </span>
            ))}
          </span>
        </Detail>
        <Detail label={t('attendance.attempts.detail.time')}>
          <span className="tabular-nums">{attemptMoment(attempt.at, locale)}</span>
        </Detail>
        <Detail label={t('attendance.attempts.detail.kind')}>
          {attemptKindLabel(attempt.kind, t)}
        </Detail>
        <Detail label={t('attendance.attempts.detail.nearestArea')}>
          {place === null ? <Muted>—</Muted> : place}
        </Detail>
        <Detail label={t('attendance.attempts.detail.coordinates')}>
          {position === null ? (
            <Muted>{t('attendance.attempts.noLocation')}</Muted>
          ) : (
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-mono text-xs tabular-nums" dir="ltr">
                {position.lat.toFixed(6)}, {position.lng.toFixed(6)}
              </span>
              <a
                href={googleMapsUrl(position)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline dark:text-brand-400"
              >
                {t('attendance.attempts.detail.openInGoogleMaps')}
                <ExternalLinkIcon className="h-3.5 w-3.5" />
              </a>
            </span>
          )}
        </Detail>
        <Detail label={t('attendance.attempts.detail.accuracy')}>
          {position === null ? (
            <Muted>—</Muted>
          ) : (
            <span
              className={cn(
                'tabular-nums',
                attempt.reason === 'lowAccuracy' && 'font-medium text-amber-700 dark:text-amber-300',
              )}
            >
              {attemptAccuracyText(position.accuracyMeters, locale, t)}
            </span>
          )}
        </Detail>
        <Detail label={t('attendance.attempts.detail.phone')}>
          {attempt.deviceLabel === null || attempt.deviceLabel.trim() === '' ? (
            <Muted>{t('attendance.attempts.unknownPhone')}</Muted>
          ) : (
            <bdi>{attempt.deviceLabel}</bdi>
          )}
        </Detail>
        <Detail label={t('attendance.attempts.detail.ip')}>
          {attempt.ip === null || attempt.ip.trim() === '' ? (
            <Muted>{t('attendance.attempts.detail.notRecorded')}</Muted>
          ) : (
            <span className="font-mono text-xs" dir="ltr">
              {attempt.ip}
            </span>
          )}
        </Detail>
      </dl>

      {position === null ? (
        <p
          data-attempt-no-position
          className="flex items-start gap-2 rounded-lg border border-dashed border-slate-300 px-3 py-4 text-sm text-slate-600 dark:border-slate-700 dark:text-slate-300"
        >
          <PinIcon className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
          {t('attendance.attempts.detail.noPosition')}
        </p>
      ) : (
        <div className="space-y-2">
          {inBrowser ? (
            <ErrorBoundary
              fallback={
                <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-4 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                  <AlertIcon className="mt-0.5 h-4 w-4 shrink-0" />
                  {t('attendance.attempts.detail.mapFailed')}
                </p>
              }
            >
              <Suspense fallback={<MapPlaceholder />}>
                <AttemptPointMap
                  point={position}
                  areas={areas ?? []}
                  nearestAreaId={attempt.nearestArea?.id ?? null}
                />
              </Suspense>
            </ErrorBoundary>
          ) : (
            <MapPlaceholder />
          )}
          <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
            <li className="inline-flex items-center gap-1.5">
              <Swatch className="h-3 w-3 rounded-full border-2 border-white bg-red-600 shadow ring-1 ring-red-600" />
              {t('attendance.attempts.detail.legend.point')}
            </li>
            <li className="inline-flex items-center gap-1.5">
              <Swatch className="h-3 w-3 rounded-full border border-dashed border-red-500 bg-red-500/10" />
              {t('attendance.attempts.detail.legend.accuracy')}
            </li>
            <li className="inline-flex items-center gap-1.5">
              <Swatch className="h-3 w-3 rounded-sm border-2 border-emerald-600 bg-emerald-600/20" />
              {t('attendance.attempts.detail.legend.areas')}
            </li>
          </ul>
          {areasFailed && (
            <p className="text-xs text-amber-700 dark:text-amber-300">
              {t('attendance.attempts.detail.areasFailed')}
            </p>
          )}
        </div>
      )}
    </div>
  );
};

export const AttemptDetailDialog = ({
  attempt,
  areas,
  areasFailed = false,
  onClose,
}: {
  attempt: RefusedPunchAttemptDto;
  areas: readonly AttendanceAreaDto[] | undefined;
  areasFailed?: boolean;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={
        attempt.kind === 'in'
          ? t('attendance.attempts.detail.titleIn')
          : t('attendance.attempts.detail.titleOut')
      }
      description={`${attemptEmployeeName(attempt.employee, locale)} · ${attemptClock(attempt.at, locale)} · ${attemptDay(attempt.at, locale)}`}
      footer={
        <Button variant="secondary" onClick={onClose}>
          {t('common.close')}
        </Button>
      }
    >
      <AttemptDetails attempt={attempt} areas={areas} areasFailed={areasFailed} />
    </Dialog>
  );
};
