// «محاولات الحضور المرفوضة» — every phone punch that was turned down, kept for review.
//
// «تتسجل المحاولات دى وتتحفظ لينا نشوفها» (2026-11-29): a punch refused on the phone is not lost.
// Outside every area, a fix too rough to judge, the location switched off, a phone other than the
// registered one, a fingerprint that did not verify — each lands here with whatever the phone
// sent, so a reviewer can tell an employee standing at the gate with a weak signal from one
// punching from home. «عرض على الخريطة» opens the attempt with its point drawn among the
// company's areas.
//
// The screen reads; it decides nothing. A refused punch stays refused, and a day that needs
// correcting goes through the regularization chain like any other.
//
// THE PERIOD IS CAIRO DAYS. The range opens on the last seven days of the company's calendar
// (today included) and is sent to the server as the instants those days begin and end in Cairo —
// not the browser's zone, which on a laptop set to UTC would move every boundary by two or three
// hours. It is deliberately not remembered: a reviewer coming back tomorrow wants this week again,
// not last Tuesday's narrowing. The reason is remembered; the employee and the area are not
// (tomorrow's question is about somebody else, or somewhere else).
//
// Above the list, the refusals outside every area are gathered by the nearest one (`RefusedByArea`),
// and picking an area there narrows the list to it. The gathering is the period's alone: it is the
// answer to «is this area drawn right?», which one employee or another reason says nothing about.
//
// The total in the summary is the server's count for the whole period — never a tally of the page
// on screen, which would undercount the moment there is a second page.
import { useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  MOBILE_PUNCH_REFUSALS,
  type Locale,
  type MobilePunchRefusal,
  type RefusedPunchAttemptDto,
} from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useAppSelector } from '../../../../../store';
import { PageContainer, PageHeader } from '../../../../../platform/layout/PageContainer';
import { Button, DataTable, EmptyState, type Column } from '../../../../../shared/ui';
import { FilterBar } from '../../../../../shared/ui/FilterBar';
import { FilterField } from '../../../../../shared/ui/FilterField';
import { Input, Select } from '../../../../../shared/ui/form';
import { SearchInput } from '../../../../../shared/ui/SearchInput';
import { Skeleton } from '../../../../../shared/ui/Skeleton';
import { Spinner } from '../../../../../shared/ui/Spinner';
import { NumberedPager } from '../../../../../shared/ui/NumberedPager';
import {
  AlertIcon,
  CalendarIcon,
  CloseIcon,
  EyeIcon,
  FingerprintIcon,
  PinIcon,
} from '../../../../../shared/ui/icons';
import { cn } from '../../../../../shared/lib/cn';
import { errorMessage } from '../../../../../shared/lib/errors';
import { listKey } from '../../../../../shared/lib/query-keys';
import { pluralForm } from '../../../../../shared/lib/plural';
import { useOnClickOutside } from '../../../../../shared/lib/useOnClickOutside';
import { useRememberedFilters } from '../../../../../shared/lib/useRememberedFilters';
import { formatDate } from '../../../../../shared/lib/format';
import { searchEmployees } from '../../api/attendance-api';
import {
  useAttendanceAreas,
  useRefusedAttemptsByArea,
  useRefusedPunchAttempts,
} from '../mobile-attendance-api';
import { RefusedByArea } from '../components/RefusedByArea';
import {
  ATTEMPT_REASON_TONE,
  AttemptDetailDialog,
  AttemptReasonBadge,
  attemptAccuracyText,
  attemptClock,
  attemptDay,
  attemptEmployeeName,
  attemptKindLabel,
  attemptPlaceText,
  attemptReasonLabel,
} from '../components/AttemptDetailDialog';

/** Remembered across visits: this screen's filters. `page` is derived, never kept. */
const REMEMBERED_FILTERS = ['reason'] as const;

export const REFUSED_ATTEMPTS_PAGE_SIZE = 50;
/** «The last 7 days» — today and the six before it. */
export const ATTEMPTS_DEFAULT_DAYS = 7;

type Translate = ReturnType<typeof useT>;

// ── Cairo days ──────────────────────────────────────────────────────────────

const CAIRO = 'Africa/Cairo';
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const OBJECT_ID = /^[0-9a-fA-F]{24}$/;
const DAY_MS = 86_400_000;

const cairoParts = new Intl.DateTimeFormat('en-US', {
  timeZone: CAIRO,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

/** Cairo's wall clock at an instant, as if that wall clock were UTC. */
const cairoWall = (at: number): { ymd: string; wallMs: number } => {
  const parts = cairoParts.formatToParts(new Date(at));
  const get = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((part) => part.type === type)?.value ?? '0');
  const year = get('year');
  const month = get('month');
  const day = get('day');
  return {
    ymd: `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    wallMs: Date.UTC(year, month - 1, day, get('hour') % 24, get('minute'), get('second')),
  };
};

/** Today's date on the company's calendar. */
export const cairoToday = (now: Date = new Date()): string => cairoWall(now.getTime()).ymd;

const ymdUtc = (ymd: string): number => {
  const [year = 1970, month = 1, day = 1] = ymd.split('-').map(Number);
  return Date.UTC(year, month - 1, day);
};

/** `ymd` moved by whole calendar days. */
export const shiftDay = (ymd: string, days: number): string =>
  new Date(ymdUtc(ymd) + days * DAY_MS).toISOString().slice(0, 10);

/**
 * The instant a Cairo day begins. Two passes, because the offset itself depends on the instant:
 * Egypt keeps summer time, and its changeovers fall at midnight — on the spring one the day starts
 * at 01:00, which the second pass lands on.
 */
const cairoDayStartMs = (ymd: string): number => {
  const wall = ymdUtc(ymd);
  const at = (guess: number): number => wall - (cairoWall(guess).wallMs - (guess - (guess % 1000)));
  return at(at(wall));
};

export const cairoDayStartIso = (ymd: string): string =>
  new Date(cairoDayStartMs(ymd)).toISOString();

/** The last millisecond of a Cairo day — right whether the server compares with `<` or `<=`. */
export const cairoDayEndIso = (ymd: string): string =>
  new Date(cairoDayStartMs(shiftDay(ymd, 1)) - 1).toISOString();

export interface AttemptRange {
  from: string;
  to: string;
}

export const defaultAttemptRange = (today: string): AttemptRange => ({
  from: shiftDay(today, -(ATTEMPTS_DEFAULT_DAYS - 1)),
  to: today,
});

/** The range the URL asks for, made sensible: real dates, none in the future, in order. */
export const readAttemptRange = (
  from: string | null,
  to: string | null,
  today: string,
): AttemptRange => {
  const fallback = defaultAttemptRange(today);
  const day = (value: string | null, otherwise: string): string =>
    value !== null && YMD.test(value) && value <= today ? value : otherwise;
  const start = day(from, fallback.from);
  const end = day(to, fallback.to);
  return start <= end ? { from: start, to: end } : { from: end, to: start };
};

const isReason = (value: string | null): value is MobilePunchRefusal =>
  (MOBILE_PUNCH_REFUSALS as readonly string[]).includes(value ?? '');

/** The exact query the list asks — exported so a test seeds the same cache entry. */
export const refusedAttemptsParams = ({
  range,
  reason = '',
  employeeId = '',
  areaId = '',
  page = 1,
}: {
  range: AttemptRange;
  reason?: MobilePunchRefusal | '';
  employeeId?: string;
  areaId?: string;
  page?: number;
}): Record<string, string | number> => ({
  from: cairoDayStartIso(range.from),
  to: cairoDayEndIso(range.to),
  page,
  pageSize: REFUSED_ATTEMPTS_PAGE_SIZE,
  ...(reason === '' ? {} : { reason }),
  ...(employeeId === '' ? {} : { employeeId }),
  ...(areaId === '' ? {} : { areaId }),
});

/** The period, as the summary by area asks for it. */
export const refusedByAreaParams = (range: AttemptRange): Record<string, string> => ({
  from: cairoDayStartIso(range.from),
  to: cairoDayEndIso(range.to),
});

// ── Words ───────────────────────────────────────────────────────────────────

/** «37 محاولة مرفوضة» — Arabic's five forms. Literal keys, so the module's i18n scan sees them. */
const totalText = (count: number, locale: Locale, t: Translate): string => {
  switch (pluralForm(locale, count)) {
    case 'one':
      return t('attendance.attempts.summary.total.one', { count });
    case 'two':
      return t('attendance.attempts.summary.total.two', { count });
    case 'few':
      return t('attendance.attempts.summary.total.few', { count });
    case 'many':
      return t('attendance.attempts.summary.total.many', { count });
    default:
      return t('attendance.attempts.summary.total.other', { count });
  }
};

/**
 * A calendar day already in Cairo terms, so it is formatted as the bare date it is — in the
 * reader's digits («الأرقام»), from the shared formatter's cache.
 */
const rangeDay = (ymd: string, locale: Locale): string =>
  formatDate(new Date(ymdUtc(ymd)), locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

/** The reasons as the filter offers them: the location ones, then the phone and fingerprint. */
const LOCATION_REASONS = MOBILE_PUNCH_REFUSALS.filter((r) => ATTEMPT_REASON_TONE[r] !== 'neutral');
const DEVICE_REASONS = MOBILE_PUNCH_REFUSALS.filter((r) => ATTEMPT_REASON_TONE[r] === 'neutral');

// ── The employee filter ─────────────────────────────────────────────────────

/** Enough characters to mean something. One letter matches most of the company. */
const MIN_SEARCH = 2;

/**
 * A search box rather than a dropdown: the list is the company, and a select loaded from one page
 * would quietly hide everybody past it. Once somebody is chosen the box becomes their name, with
 * the way back beside it.
 */
const EmployeeFilter = ({
  employeeId,
  label,
  onPick,
  onClear,
}: {
  employeeId: string;
  label: string;
  onPick: (id: string, label: string) => void;
  onClear: () => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [term, setTerm] = useState('');
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement | null>(null);
  useOnClickOutside(box, () => setOpen(false), open);
  const q = term.trim();
  const searching = employeeId === '' && q.length >= MIN_SEARCH;
  const search = useQuery({
    queryKey: listKey('hr', 'attendanceEmployeeSearch', q),
    queryFn: () => searchEmployees(q),
    enabled: searching,
    staleTime: 30_000,
  });

  if (employeeId !== '') {
    return (
      <span
        data-attempt-employee={employeeId}
        className="inline-flex h-9 w-full min-w-0 items-center gap-2 rounded-lg border border-brand-200 bg-brand-50 pe-1 ps-3 text-sm text-brand-800 dark:border-brand-800 dark:bg-brand-950 dark:text-brand-200"
      >
        <span className="min-w-0 flex-1 truncate" title={label}>
          {label}
        </span>
        <button
          type="button"
          onClick={onClear}
          aria-label={t('attendance.attempts.filter.clearEmployee')}
          title={t('attendance.attempts.filter.clearEmployee')}
          className="shrink-0 rounded-md p-1 hover:bg-brand-100 dark:hover:bg-brand-900"
        >
          <CloseIcon className="h-4 w-4" />
        </button>
      </span>
    );
  }

  const results = search.data?.items ?? [];
  return (
    <div
      ref={box}
      className="relative"
      onFocus={() => setOpen(true)}
      onKeyDown={(event) => {
        if (event.key === 'Escape') setOpen(false);
      }}
    >
      <SearchInput
        className="w-full"
        value={term}
        onChange={(value) => {
          setTerm(value);
          setOpen(true);
        }}
        placeholder={t('attendance.attempts.filter.employeeSearch')}
      />
      {open && searching && (
        <div className="absolute inset-x-0 top-full z-20 mt-1 max-h-64 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-elevated dark:border-slate-700 dark:bg-slate-900">
          {search.isPending ? (
            <div className="grid place-items-center p-3">
              <Spinner />
            </div>
          ) : search.isError ? (
            <p className="px-3 py-2 text-sm text-red-600 dark:text-red-400">
              {errorMessage(search.error, locale)}
            </p>
          ) : results.length === 0 ? (
            <p className="px-3 py-2 text-sm text-slate-500 dark:text-slate-400">
              {t('attendance.attempts.filter.noEmployees')}
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {results.map((employee) => {
                const name =
                  locale === 'en' &&
                  employee.personal.fullNameEn !== null &&
                  employee.personal.fullNameEn.trim() !== ''
                    ? employee.personal.fullNameEn
                    : employee.personal.fullNameAr;
                return (
                  <li key={employee.id}>
                    <button
                      type="button"
                      className="flex w-full items-center justify-between gap-3 px-3 py-2 text-start text-sm hover:bg-slate-50 dark:hover:bg-slate-800/60"
                      onClick={() => {
                        onPick(employee.id, name);
                        setTerm('');
                        setOpen(false);
                      }}
                    >
                      <span className="min-w-0 truncate text-slate-800 dark:text-slate-100">
                        {name}
                      </span>
                      <span className="shrink-0 font-mono text-xs text-slate-500" dir="ltr">
                        {employee.code}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};

// ── The page ────────────────────────────────────────────────────────────────

export const RefusedAttemptsPage = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);

  // The view lives in the URL, so a reload or a shared link opens the same period, reason and
  // person. Written with `replace`: narrowing a list is a view of this screen, not a place to go
  // Back to.
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);
  const patch = (updates: Record<string, string | null>, resetPage = true): void => {
    const next = new URLSearchParams(sp);
    for (const [name, value] of Object.entries(updates)) {
      if (value === null || value === '') next.delete(name);
      else next.set(name, value);
    }
    if (resetPage && !('page' in updates)) next.delete('page');
    setSp(next, { replace: true });
  };

  const today = cairoToday();
  const standard = defaultAttemptRange(today);
  const range = readAttemptRange(sp.get('from'), sp.get('to'), today);
  const reasonParam = sp.get('reason');
  const reason: MobilePunchRefusal | '' = isReason(reasonParam) ? reasonParam : '';
  const employeeParam = sp.get('employee') ?? '';
  const employeeId = OBJECT_ID.test(employeeParam) ? employeeParam : '';
  // Only a refusal outside every area has a nearest one: beside another reason, however the address
  // came to hold both, an area would leave an empty list with nothing on screen saying why.
  const aboutAreas = reason === '' || reason === 'outsideAreas';
  const areaParam = sp.get('area') ?? '';
  const areaId = aboutAreas && OBJECT_ID.test(areaParam) ? areaParam : '';
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);

  // A date is written to the URL only when it differs from the default, so a bare arrival still
  // means «the last seven days» tomorrow too.
  const setRange = (next: AttemptRange): void =>
    patch({
      from: next.from === standard.from ? null : next.from,
      to: next.to === standard.to ? null : next.to,
    });
  const setFrom = (value: string): void => {
    const from = YMD.test(value) ? value : standard.from;
    setRange({ from, to: from > range.to ? from : range.to });
  };
  const setTo = (value: string): void => {
    const to = YMD.test(value) && value <= today ? value : standard.to;
    setRange({ from: to < range.from ? to : range.from, to });
  };
  const setReason = (value: string): void =>
    patch({ reason: value, ...(value === '' || value === 'outsideAreas' ? {} : { area: null }) });
  const setArea = (value: string): void => patch({ area: value });
  const setPage = (next: number): void => patch({ page: next <= 1 ? null : String(next) }, false);

  // The chosen person's name, as picked. A link or a reload brings only the id; the rows then
  // name them (every row is theirs), and a period without any says «the chosen employee».
  const [picked, setPicked] = useState<{ id: string; label: string } | null>(null);
  const pickEmployee = (id: string, label: string): void => {
    setPicked({ id, label });
    patch({ employee: id });
  };
  const clearEmployee = (): void => {
    setPicked(null);
    patch({ employee: null });
  };

  const attempts = useRefusedPunchAttempts(
    refusedAttemptsParams({ range, reason, employeeId, areaId, page }),
  );
  const byArea = useRefusedAttemptsByArea(refusedByAreaParams(range), aboutAreas);
  const areaRows = byArea.data ?? [];
  const areas = useAttendanceAreas();
  const [open, setOpen] = useState<RefusedPunchAttemptDto | null>(null);

  const rows = attempts.data?.items ?? [];
  const meta = attempts.data?.meta;
  // While a new period or page loads, the hook keeps the last answer on screen so the table does
  // not blink; it is dimmed, and the total waits, rather than presenting another period's figure.
  const settling = attempts.isPlaceholderData;
  const fromRows = rows.find((row) => row.employee.id === employeeId)?.employee;
  const employeeLabel =
    picked !== null && picked.id === employeeId
      ? picked.label
      : fromRows !== undefined
        ? `${attemptEmployeeName(fromRows, locale)} · ${fromRows.code}`
        : t('attendance.attempts.filter.chosenEmployee');

  const rangeChanged = range.from !== standard.from || range.to !== standard.to;
  const filtered = rangeChanged || reason !== '' || employeeId !== '' || areaId !== '';
  const noActiveArea = areas.data !== undefined && !areas.data.some((area) => area.isActive);

  const columns: Column<RefusedPunchAttemptDto>[] = [
    {
      key: 'at',
      header: t('attendance.attempts.col.time'),
      render: (a) => (
        <div className="whitespace-nowrap tabular-nums">
          <p className="font-medium text-slate-800 dark:text-slate-100">
            {attemptClock(a.at, locale)}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">{attemptDay(a.at, locale)}</p>
        </div>
      ),
    },
    {
      key: 'employee',
      header: t('attendance.attempts.col.employee'),
      render: (a) => (
        <div className="min-w-0">
          {/* One click narrows the list to this person — «is this a pattern, or once?» */}
          <button
            type="button"
            onClick={() =>
              pickEmployee(
                a.employee.id,
                `${attemptEmployeeName(a.employee, locale)} · ${a.employee.code}`,
              )
            }
            title={t('attendance.attempts.filter.onlyThisEmployee')}
            className="max-w-full truncate text-start font-medium text-slate-800 hover:text-brand-700 hover:underline dark:text-slate-100 dark:hover:text-brand-300"
          >
            {attemptEmployeeName(a.employee, locale)}
          </button>
          <p className="truncate text-xs text-slate-500 dark:text-slate-400">
            <span className="font-mono" dir="ltr">
              {a.employee.code}
            </span>
            {a.employee.department !== null && a.employee.department.trim() !== '' && (
              <>
                {' · '}
                <bdi>{a.employee.department}</bdi>
              </>
            )}
          </p>
        </div>
      ),
    },
    {
      key: 'kind',
      header: t('attendance.attempts.col.kind'),
      render: (a) => (
        <span className="whitespace-nowrap text-sm text-slate-700 dark:text-slate-200">
          {attemptKindLabel(a.kind, t)}
        </span>
      ),
    },
    {
      key: 'reason',
      header: t('attendance.attempts.col.reason'),
      render: (a) => <AttemptReasonBadge reason={a.reason} />,
    },
    {
      key: 'place',
      header: t('attendance.attempts.col.place'),
      className: 'max-w-xs',
      render: (a) => {
        const place = attemptPlaceText(a, locale, t);
        return place === null ? (
          <span className="text-sm text-slate-400 dark:text-slate-500">
            {t('attendance.attempts.noLocation')}
          </span>
        ) : (
          <span
            data-attempt-place
            className={cn(
              'text-sm',
              a.reason === 'outsideAreas'
                ? 'font-medium text-red-700 dark:text-red-300'
                : 'text-slate-700 dark:text-slate-200',
            )}
          >
            {place}
          </span>
        );
      },
    },
    {
      key: 'accuracy',
      header: t('attendance.attempts.col.accuracy'),
      render: (a) =>
        a.position === null ? (
          <span className="text-slate-400 dark:text-slate-500">—</span>
        ) : (
          <span
            className={cn(
              'whitespace-nowrap text-sm tabular-nums',
              a.reason === 'lowAccuracy'
                ? 'font-medium text-amber-700 dark:text-amber-300'
                : 'text-slate-700 dark:text-slate-200',
            )}
          >
            {attemptAccuracyText(a.position.accuracyMeters, locale, t)}
          </span>
        ),
    },
    {
      key: 'phone',
      header: t('attendance.attempts.col.phone'),
      className: 'max-w-[14rem]',
      render: (a) =>
        a.deviceLabel === null || a.deviceLabel.trim() === '' ? (
          <span className="text-xs text-slate-400 dark:text-slate-500">
            {t('attendance.attempts.unknownPhone')}
          </span>
        ) : (
          <span
            className="block truncate text-xs text-slate-600 dark:text-slate-300"
            title={a.deviceLabel}
          >
            <bdi>{a.deviceLabel}</bdi>
          </span>
        ),
    },
    {
      key: 'actions',
      header: t('attendance.attempts.col.actions'),
      align: 'end',
      render: (a) => (
        <Button
          size="sm"
          variant="ghost-brand"
          leftIcon={
            a.position === null ? <EyeIcon className="h-4 w-4" /> : <PinIcon className="h-4 w-4" />
          }
          onClick={() => setOpen(a)}
          data-attempt-open={a.id}
        >
          {/* Without a position there is no map to show — the button says what it does open. */}
          {a.position === null
            ? t('attendance.attempts.viewDetails')
            : t('attendance.attempts.viewOnMap')}
        </Button>
      ),
    },
  ];

  const empty = filtered ? (
    <EmptyState
      icon={<FingerprintIcon className="h-10 w-10" />}
      title={t('attendance.attempts.emptyFiltered')}
    />
  ) : (
    <EmptyState
      icon={<FingerprintIcon className="h-10 w-10" />}
      title={t('attendance.attempts.empty')}
      description={t('attendance.attempts.emptyHint')}
    />
  );

  return (
    <PageContainer>
      <PageHeader
        title={t('attendance.attempts.title')}
        breadcrumbs={[
          { label: t('attendance.module.title') },
          { label: t('attendance.attempts.title') },
        ]}
      />

      <div className="space-y-4">
        {noActiveArea && (
          <p
            role="note"
            className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
          >
            <AlertIcon className="mt-0.5 h-4 w-4 shrink-0" />
            {t('attendance.attempts.noActiveAreas')}
          </p>
        )}

        <FilterBar
          hasActiveFilters={filtered}
          onClear={() => {
            setPicked(null);
            patch({ from: null, to: null, reason: null, employee: null, area: null });
          }}
        >
          <FilterField
            label={t('attendance.attempts.filter.from')}
            active={range.from !== standard.from}
            className="w-full sm:w-40"
          >
            <Input
              type="date"
              value={range.from}
              max={range.to}
              onChange={(event) => setFrom(event.target.value)}
              aria-label={t('attendance.attempts.filter.from')}
            />
          </FilterField>
          <FilterField
            label={t('attendance.attempts.filter.to')}
            active={range.to !== standard.to}
            className="w-full sm:w-40"
          >
            <Input
              type="date"
              value={range.to}
              min={range.from}
              max={today}
              onChange={(event) => setTo(event.target.value)}
              aria-label={t('attendance.attempts.filter.to')}
            />
          </FilterField>
          <FilterField
            label={t('attendance.attempts.filter.reason')}
            active={reason !== ''}
            className="w-full sm:w-60"
          >
            <Select
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              aria-label={t('attendance.attempts.filter.reason')}
            >
              <option value="">{t('attendance.attempts.filter.allReasons')}</option>
              <optgroup label={t('attendance.attempts.reasonGroup.location')}>
                {LOCATION_REASONS.map((value) => (
                  <option key={value} value={value}>
                    {attemptReasonLabel(value, t)}
                  </option>
                ))}
              </optgroup>
              <optgroup label={t('attendance.attempts.reasonGroup.device')}>
                {DEVICE_REASONS.map((value) => (
                  <option key={value} value={value}>
                    {attemptReasonLabel(value, t)}
                  </option>
                ))}
              </optgroup>
            </Select>
          </FilterField>
          <FilterField
            label={t('attendance.attempts.filter.employee')}
            active={employeeId !== ''}
            className="w-full sm:w-72"
          >
            <EmployeeFilter
              employeeId={employeeId}
              label={employeeLabel}
              onPick={pickEmployee}
              onClear={clearEmployee}
            />
          </FilterField>
          {aboutAreas && (areaRows.some((row) => row.area !== null) || areaId !== '') && (
            <FilterField
              label={t('attendance.attempts.filter.area')}
              active={areaId !== ''}
              className="w-full sm:w-60"
            >
              <Select
                value={areaId}
                onChange={(event) => setArea(event.target.value)}
                aria-label={t('attendance.attempts.filter.area')}
              >
                <option value="">{t('attendance.attempts.filter.allAreas')}</option>
                {areaRows.map((row) =>
                  row.area === null ? null : (
                    <option key={row.area.id} value={row.area.id}>
                      {row.area.name}
                    </option>
                  ),
                )}
                {/* A period in which that area refused nobody: named by the areas themselves, for a
                    reader who may see them. */}
                {areaId !== '' && !areaRows.some((row) => row.area?.id === areaId) && (
                  <option value={areaId}>
                    {areas.data?.find((area) => area.id === areaId)?.name ??
                      t('attendance.attempts.filter.chosenArea')}
                  </option>
                )}
              </Select>
            </FilterField>
          )}
        </FilterBar>

        {aboutAreas &&
          employeeId === '' &&
          (byArea.isLoading || byArea.isError || areaRows.length > 0) && (
            <div
              aria-busy={byArea.isPlaceholderData}
              className={cn('transition-opacity', byArea.isPlaceholderData && 'opacity-60')}
            >
              <RefusedByArea
                rows={areaRows}
                loading={byArea.isLoading}
                error={byArea.isError ? byArea.error : undefined}
                onRetry={() => void byArea.refetch()}
                since={cairoDayStartIso(range.from)}
                areaId={areaId}
                onPick={setArea}
              />
            </div>
          )}

        <div data-attempt-summary className="flex flex-wrap items-center gap-2">
          {attempts.isLoading || settling ? (
            <Skeleton className="h-7 w-36 rounded-full" />
          ) : meta === undefined ? null : (
            <span
              data-attempt-total={meta.totalItems}
              className={cn(
                'inline-flex items-center rounded-full px-3 py-1 text-sm font-semibold tabular-nums ring-1 ring-inset',
                meta.totalItems > 0
                  ? 'bg-red-50 text-red-700 ring-red-200 dark:bg-red-950/50 dark:text-red-300 dark:ring-red-900'
                  : 'bg-slate-100 text-slate-600 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700',
              )}
            >
              {totalText(meta.totalItems, locale, t)}
            </span>
          )}
          <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-sm text-slate-600 tabular-nums dark:bg-slate-800 dark:text-slate-300">
            <CalendarIcon className="h-4 w-4 text-slate-400" />
            {range.from === range.to
              ? t('attendance.attempts.summary.day', { day: rangeDay(range.from, locale) })
              : t('attendance.attempts.summary.range', {
                  from: rangeDay(range.from, locale),
                  to: rangeDay(range.to, locale),
                })}
          </span>
        </div>

        <div
          aria-busy={settling}
          className={cn('transition-opacity', settling && 'pointer-events-none opacity-60')}
        >
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(a) => a.id}
            loading={attempts.isLoading}
            error={attempts.isError ? attempts.error : undefined}
            onRetry={() => void attempts.refetch()}
            empty={empty}
            hoverable
            dense
          />
        </div>

        {/* A pager only where there is somewhere to page to — and always past the first page, so
            a period that shrank under a deep link still offers the way back. */}
        {meta !== undefined && (meta.totalPages > 1 || page > 1) && (
          <NumberedPager meta={meta} onPageChange={setPage} />
        )}
      </div>

      {open !== null && (
        <AttemptDetailDialog
          attempt={open}
          areas={areas.data}
          areasFailed={areas.isError}
          onClose={() => setOpen(null)}
        />
      )}
    </PageContainer>
  );
};
