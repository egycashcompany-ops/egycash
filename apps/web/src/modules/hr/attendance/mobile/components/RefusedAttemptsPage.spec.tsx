// What «محاولات الحضور المرفوضة» SHOWS, asserted as markup facts.
//
// No DOM here, so nothing is typed, no dialog opens (`Dialog` portals to `document.body`) and no
// map is drawn (Leaflet needs `window`; the detail body draws its placeholder outside a browser).
// What a static render can prove: each row reads in the reviewer's words — the Cairo time, the
// kind, the reason in its colour, «على بعد 350 م من المقر الرئيسي», «± 12 م» — in Western digits in
// both languages; the total is the SERVER's count, not the page's; an attempt without a position
// says so instead of offering a map. The Cairo-day arithmetic behind the period is pure, and
// pinned first, summer time included.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  MOBILE_PUNCH_REFUSALS,
  type AttendanceAreaDto,
  type Locale,
  type MeDto,
  type Paginated,
  type RefusedPunchAttemptDto,
} from '@ecms/contracts';
import { localeSlice } from '../../../../../store/localeSlice';
import { authSlice } from '../../../../../store/authSlice';
import { uiSlice } from '../../../../../store/uiSlice';
import { translate } from '../../../../../platform/localization/i18n';
import { listKey } from '../../../../../shared/lib/query-keys';
import {
  REFUSED_ATTEMPTS_PAGE_SIZE,
  RefusedAttemptsPage,
  cairoDayEndIso,
  cairoDayStartIso,
  cairoToday,
  defaultAttemptRange,
  readAttemptRange,
  refusedAttemptsParams,
} from '../pages/RefusedAttemptsPage';
import { ATTEMPT_REASON_TONE, AttemptDetails } from './AttemptDetailDialog';

// ── Fixtures ────────────────────────────────────────────────────────────────

const EMPLOYEE_ID = 'e00000000000000000000001';

/** 08:05 UTC is 10:05 in Cairo (UTC+2 in November) — the screen must say 10:05. */
const OUTSIDE_AT = '2026-11-29T08:05:00.000Z';
/** 15:47 UTC is 17:47 in Cairo. */
const DENIED_AT = '2026-11-28T15:47:00.000Z';

const attempt = (over: Partial<RefusedPunchAttemptDto> = {}): RefusedPunchAttemptDto => ({
  id: 'att-1',
  at: OUTSIDE_AT,
  employee: {
    id: EMPLOYEE_ID,
    code: 'EMP-0007',
    fullNameAr: 'سارة أحمد',
    fullNameEn: 'Sara Ahmed',
    department: 'الموارد البشرية',
  },
  kind: 'in',
  reason: 'outsideAreas',
  position: { lat: 30.051234, lng: 31.245678, accuracyMeters: 12 },
  nearestArea: { id: 'area-1', name: 'المقر الرئيسي', distanceMeters: 350 },
  deviceLabel: 'Samsung SM-A546E · Chrome 131',
  ip: '197.45.12.8',
  ...over,
});

/** The phone refused the location: nothing to measure, nothing to draw. */
const denied = attempt({
  id: 'att-2',
  at: DENIED_AT,
  kind: 'out',
  reason: 'locationDenied',
  position: null,
  nearestArea: null,
  deviceLabel: null,
  ip: null,
});

/** Inside the area, but from a phone other than the approved one. */
const mismatch = attempt({
  id: 'att-3',
  reason: 'deviceMismatch',
  position: { lat: 30.0444, lng: 31.2357, accuracyMeters: 8 },
  nearestArea: { id: 'area-1', name: 'المقر الرئيسي', distanceMeters: 0 },
  deviceLabel: 'iPhone · Safari 18',
});

/** Across the city: kilometres, not metres. */
const far = attempt({
  id: 'att-4',
  reason: 'lowAccuracy',
  position: { lat: 29.98, lng: 31.13, accuracyMeters: 1450 },
  nearestArea: { id: 'area-1', name: 'المقر الرئيسي', distanceMeters: 12_400 },
});

const area = (over: Partial<AttendanceAreaDto> = {}): AttendanceAreaDto => ({
  id: 'area-1',
  name: 'المقر الرئيسي',
  shape: 'circle',
  points: [],
  center: { lat: 30.0444, lng: 31.2357 },
  radiusMeters: 150,
  isActive: true,
  note: null,
  punchesLast30Days: 412,
  updatedAt: '2026-11-20T09:00:00.000Z',
  updatedByName: 'منى حسن',
  ...over,
});

/** The server's count is the whole period — 37 here, though the page carries four rows. */
const paged = (
  items: RefusedPunchAttemptDto[],
  totalItems: number,
): Paginated<RefusedPunchAttemptDto> => ({
  items,
  meta: {
    page: 1,
    pageSize: REFUSED_ATTEMPTS_PAGE_SIZE,
    totalItems,
    totalPages: Math.max(1, Math.ceil(totalItems / REFUSED_ATTEMPTS_PAGE_SIZE)),
  },
});

const me = (): MeDto => ({
  id: 'u-1',
  email: 'hr@ecms.local',
  username: null,
  mustChangePassword: false,
  name: { firstName: { ar: 'منى', en: 'Mona' }, lastName: { ar: 'حسن', en: 'Hassan' } },
  locale: 'en',
  theme: 'system',
  navLayout: 'rail',
  branchId: null,
  branchIds: [],
  employeeId: null,
  permissions: {},
  isPrivileged: false,
  flags: {},
  totpEnabled: true,
  external: null,
});

const wrap = (node: JSX.Element, locale: Locale, path: string, seed: (qc: QueryClient) => void) => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
      auth: { me: me(), status: 'signedIn' as const },
      ui: { theme: 'light' as const, sidebarOpen: false },
    },
  });
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnMount: false } },
  });
  seed(qc);
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[path]}>{node}</MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

const ROWS = [attempt(), denied, mismatch, far];

const page = ({
  locale = 'en',
  path = '/attendance/attempts',
  params = refusedAttemptsParams({ range: defaultAttemptRange(cairoToday()) }),
  rows = ROWS,
  total = 37,
  areas = [area()],
}: {
  locale?: Locale;
  path?: string;
  params?: Record<string, string | number>;
  rows?: RefusedPunchAttemptDto[];
  total?: number;
  areas?: AttendanceAreaDto[];
} = {}): string =>
  wrap(<RefusedAttemptsPage />, locale, path, (qc) => {
    qc.setQueryData(listKey('hr', 'attendancePunchAttempts', params), paged(rows, total));
    qc.setQueryData(listKey('hr', 'attendanceAreas', {}), areas);
  });

const details = (row: RefusedPunchAttemptDto, locale: Locale = 'en'): string =>
  wrap(<AttemptDetails attempt={row} areas={[area()]} />, locale, '/', () => undefined);

const ARABIC_INDIC = /[٠-٩۰-۹]/;

// ── The period: Cairo days ──────────────────────────────────────────────────

describe('the period is counted in Cairo days', () => {
  it('starts a winter day at 22:00 UTC the evening before, and ends it a millisecond before the next', () => {
    expect(cairoDayStartIso('2026-11-29')).toBe('2026-11-28T22:00:00.000Z');
    expect(cairoDayEndIso('2026-11-29')).toBe('2026-11-29T21:59:59.999Z');
  });

  it('follows Egyptian summer time, including the night the clocks jump at midnight', () => {
    expect(cairoDayStartIso('2026-07-01')).toBe('2026-06-30T21:00:00.000Z');
    // The last Friday of April: 00:00 does not exist, the day begins at 01:00 summer time.
    expect(cairoDayStartIso('2026-04-24')).toBe('2026-04-23T22:00:00.000Z');
    // The last Thursday of October is 25 hours long; the next day starts on winter time.
    expect(cairoDayStartIso('2026-10-30')).toBe('2026-10-29T22:00:00.000Z');
  });

  it('knows which Cairo day it is, not the computer’s', () => {
    // 22:30 UTC on the 29th is already 00:30 on the 30th in Cairo.
    expect(cairoToday(new Date('2026-11-29T22:30:00.000Z'))).toBe('2026-11-30');
    expect(cairoToday(new Date('2026-11-29T21:30:00.000Z'))).toBe('2026-11-29');
  });

  it('opens on the last seven days, today included', () => {
    expect(defaultAttemptRange('2026-11-29')).toEqual({ from: '2026-11-23', to: '2026-11-29' });
    // Across a month end.
    expect(defaultAttemptRange('2026-12-03')).toEqual({ from: '2026-11-27', to: '2026-12-03' });
  });

  it('reads a range from the URL sensibly: real dates, none in the future, in order', () => {
    const today = '2026-11-29';
    expect(readAttemptRange(null, null, today)).toEqual({ from: '2026-11-23', to: today });
    expect(readAttemptRange('2026-11-01', '2026-11-10', today)).toEqual({
      from: '2026-11-01',
      to: '2026-11-10',
    });
    expect(readAttemptRange('2026-11-10', '2026-11-01', today)).toEqual({
      from: '2026-11-01',
      to: '2026-11-10',
    });
    expect(readAttemptRange('2026-12-25', 'soon', today)).toEqual({
      from: '2026-11-23',
      to: today,
    });
  });

  it('asks the server for those instants, and for nothing it did not set', () => {
    expect(refusedAttemptsParams({ range: { from: '2026-11-23', to: '2026-11-29' } })).toEqual({
      from: '2026-11-22T22:00:00.000Z',
      to: '2026-11-29T21:59:59.999Z',
      page: 1,
      pageSize: REFUSED_ATTEMPTS_PAGE_SIZE,
    });
    expect(
      refusedAttemptsParams({
        range: { from: '2026-11-29', to: '2026-11-29' },
        reason: 'outsideAreas',
        employeeId: EMPLOYEE_ID,
        page: 3,
      }),
    ).toMatchObject({ reason: 'outsideAreas', employeeId: EMPLOYEE_ID, page: 3 });
  });
});

// ── The list ────────────────────────────────────────────────────────────────

describe('each refused attempt reads in the reviewer’s words', () => {
  it('renders the rows in Arabic, with Western digits and Cairo times', () => {
    const html = page({ locale: 'ar' });
    expect(html).toContain('محاولات الحضور المرفوضة');
    expect(html).toContain('سارة أحمد');
    expect(html).toContain('EMP-0007');
    expect(html).toContain('10:05');
    expect(html).toContain('17:47');
    expect(html).toContain('حضور');
    expect(html).toContain('انصراف');
    expect(html).toContain('خارج مناطق الحضور');
    expect(html).toContain('رفض إذن الموقع');
    expect(html).toContain('على بعد 350 م من المقر الرئيسي');
    expect(html).toContain('± 12 م');
    expect(html).toContain('داخل المقر الرئيسي');
    expect(html).toContain('على بعد 12.4 كم من المقر الرئيسي');
    expect(html).toContain('Samsung SM-A546E · Chrome 131');
    expect(html).toContain('عرض على الخريطة');
    expect(html).not.toMatch(ARABIC_INDIC);
    // Every key resolved — a missing one would surface as the key itself.
    expect(html).not.toContain('attendance.attempts.');
  });

  it('renders the rows in English', () => {
    const html = page();
    expect(html).toContain('Sara Ahmed');
    expect(html).toContain('10:05');
    expect(html).toContain('350 m from المقر الرئيسي');
    expect(html).toContain('± 12 m');
    expect(html).not.toContain('attendance.attempts.');
  });

  it('colours the reason by what kind of problem it is', () => {
    const html = page();
    expect(html).toContain('data-attempt-reason="outsideAreas" data-reason-tone="danger"');
    expect(html).toContain('data-attempt-reason="locationDenied" data-reason-tone="warning"');
    expect(html).toContain('data-attempt-reason="lowAccuracy" data-reason-tone="warning"');
    expect(html).toContain('data-attempt-reason="deviceMismatch" data-reason-tone="neutral"');
    // Red, amber, slate — the badge's own palette.
    expect(ATTEMPT_REASON_TONE.outsideAreas).toBe('danger');
    for (const reason of ['deviceNotRegistered', 'deviceNotApproved', 'fingerprintFailed', 'notAPhone'] as const) {
      expect(ATTEMPT_REASON_TONE[reason]).toBe('neutral');
    }
  });

  it('offers a map only where the phone sent a position', () => {
    const html = page();
    expect([...html.matchAll(/data-attempt-open="/g)]).toHaveLength(ROWS.length);
    expect([...html.matchAll(/View on map</g)]).toHaveLength(3);
    expect([...html.matchAll(/View details</g)]).toHaveLength(1);
  });

  it('shows the server’s total for the period, not the rows on this page', () => {
    expect(page()).toContain('data-attempt-total="37"');
    expect(page()).toContain('37 refused attempts');
    // Arabic's five forms: 37 takes the singular after the number.
    expect(page({ locale: 'ar' })).toContain('37 محاولة مرفوضة');
    expect(page({ locale: 'ar', total: 5 })).toContain('5 محاولات مرفوضة');
    expect(page({ locale: 'ar', total: 2 })).toContain('محاولتان مرفوضتان');
  });

  it('says when no area is active — every punch would be refused as outside', () => {
    expect(page({ areas: [area({ isActive: false })] })).toContain('role="note"');
    expect(page()).not.toContain('role="note"');
  });

  it('opens the reason filter on every one of the nine reasons', () => {
    const html = page();
    for (const reason of MOBILE_PUNCH_REFUSALS) {
      expect(html, reason).toContain(`<option value="${reason}"`);
    }
  });

  it('narrows to one employee from the URL, naming them from their rows', () => {
    const params = refusedAttemptsParams({
      range: defaultAttemptRange(cairoToday()),
      reason: 'outsideAreas',
      employeeId: EMPLOYEE_ID,
    });
    const html = page({
      path: `/attendance/attempts?reason=outsideAreas&employee=${EMPLOYEE_ID}`,
      params,
      rows: [attempt()],
      total: 1,
    });
    expect(html).toContain(`data-attempt-employee="${EMPLOYEE_ID}"`);
    expect(html).toContain('Sara Ahmed · EMP-0007');
    expect(html).toContain('<option value="outsideAreas" selected=""');
    // A narrowed list offers the way back.
    expect(html).toContain(`aria-label="${translate('en', 'common.filters.clear')}"`);
  });

  it('says the period is empty in its own words', () => {
    const html = page({ rows: [], total: 0 });
    expect(html).toContain('No refused attempts in this period');
    expect(html).toContain('data-attempt-total="0"');
  });
});

// ── One attempt, in full ────────────────────────────────────────────────────

describe('the attempt’s details', () => {
  it('lists everything the phone sent, the network address included', () => {
    const html = details(attempt(), 'ar');
    expect(html).toContain('197.45.12.8');
    expect(html).toContain('30.051234, 31.245678');
    expect(html).toContain('Samsung SM-A546E · Chrome 131');
    expect(html).toContain('على بعد 350 م من المقر الرئيسي');
    expect(html).toContain('± 12 م');
    expect(html).toContain('https://www.google.com/maps?q=30.051234,31.245678');
    // Outside a browser the map is its placeholder; Leaflet is never asked for.
    expect(html).not.toContain('leaflet');
    expect(html).not.toMatch(ARABIC_INDIC);
    expect(html).not.toContain('attendance.attempts.');
  });

  it('says the phone sent no location, rather than drawing an empty map', () => {
    const html = details(denied, 'ar');
    expect(html).toContain('data-attempt-no-position');
    expect(html).toContain('لم يُرسل الموبايل أي موقع');
    expect(html).not.toContain('google.com/maps');
    expect(html).not.toContain('attendance.attempts.');
  });
});

describe('every reason has a label and a meaning in both languages', () => {
  for (const locale of ['en', 'ar'] as const) {
    it(locale, () => {
      for (const reason of MOBILE_PUNCH_REFUSALS) {
        for (const key of [
          `attendance.attempts.reason.${reason}`,
          `attendance.attempts.reasonHint.${reason}`,
        ]) {
          expect(translate(locale, key), key).not.toBe(key);
        }
      }
    });
  }
});
