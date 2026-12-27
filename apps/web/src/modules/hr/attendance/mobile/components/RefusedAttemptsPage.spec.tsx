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
  type RefusedAttemptsByAreaDto,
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
  refusedByAreaParams,
} from '../pages/RefusedAttemptsPage';
import { ATTEMPT_REASON_TONE, AttemptDetails } from './AttemptDetailDialog';
import { AREAS_SHOWN } from './RefusedByArea';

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

/** Inside the area, but from a phone other than the registered one. */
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

const me = (permissions: MeDto['permissions']): MeDto => ({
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
  permissions,
  isPrivileged: false,
  flags: {},
  totpEnabled: true,
  external: null,
});

const wrap = (
  node: JSX.Element,
  locale: Locale,
  path: string,
  seed: (qc: QueryClient) => void,
  permissions: MeDto['permissions'] = {},
) => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
      auth: { me: me(permissions), status: 'signedIn' as const },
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
  byArea = [],
  permissions = {},
}: {
  locale?: Locale;
  path?: string;
  params?: Record<string, string | number>;
  rows?: RefusedPunchAttemptDto[];
  total?: number;
  areas?: AttendanceAreaDto[];
  byArea?: RefusedAttemptsByAreaDto[];
  permissions?: MeDto['permissions'];
} = {}): string => {
  const seed = (qc: QueryClient): void => {
    qc.setQueryData(listKey('hr', 'attendancePunchAttempts', params), paged(rows, total));
    qc.setQueryData(listKey('hr', 'attendanceAreas', {}), areas);
    qc.setQueryData(
      listKey('hr', 'attendancePunchAttempts', {
        ...refusedByAreaParams(defaultAttemptRange(cairoToday())),
        by: 'area',
      }),
      byArea,
    );
  };
  return wrap(<RefusedAttemptsPage />, locale, path, seed, permissions);
};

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
    for (const reason of ['deviceNotRegistered', 'fingerprintFailed', 'notAPhone'] as const) {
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

// ── The summary by area ─────────────────────────────────────────────────────

describe('the refusals outside every area, gathered by the nearest one', () => {
  const MAADI = 'a00000000000000000000001';
  type AreaNow = NonNullable<RefusedAttemptsByAreaDto['area']>;
  const areaNow = (id: string, name: string, over: Partial<AreaNow> = {}): AreaNow => ({
    id,
    name,
    state: 'active',
    changedAt: '2026-01-01T09:00:00.000Z',
    ...over,
  });
  const gathered = (over: Partial<RefusedAttemptsByAreaDto> = {}): RefusedAttemptsByAreaDto => ({
    area: areaNow(MAADI, 'فرع المعادي'),
    attempts: 61,
    employees: 9,
    byDistance: { near: 7, middle: 1, far: 1 },
    typicalDistanceMeters: 45,
    typicalAccuracyMeters: 12,
    tight: false,
    ...over,
  });
  /** One row of the summary, from its area's button to the end of the row. */
  const rowOf = (html: string, name: string): string =>
    /[\s\S]*?<\/tr>/.exec(html.slice(html.indexOf(`<bdi>${name}</bdi>`)))?.[0] ?? '';

  it('says how many people and how far, in the reader’s words, above the list', () => {
    const html = page({ locale: 'ar', byArea: [gathered()] });
    const row = rowOf(html, 'فرع المعادي');
    for (const text of ['>9<', '>61<', '>7<', '45 م', '± 12 م']) expect(row).toContain(text);
    expect(html).toContain('حتى 100 م');
    expect(html).toContain('من 100 م إلى 300 م');
    expect(html).toContain('أكثر من 300 م');
    expect(html).not.toMatch(ARABIC_INDIC);
    expect(html.indexOf('data-attempts-by-area')).toBeLessThan(html.indexOf('data-attempt-place'));
  });

  it('shows the mark in words on that row alone', () => {
    const html = page({
      byArea: [
        gathered({ tight: true }),
        gathered({ area: areaNow('a00000000000000000000002', 'المقر الرئيسي') }),
      ],
    });
    expect(html.match(/data-area-tight=/g)).toHaveLength(1);
    expect(rowOf(html, 'فرع المعادي')).toContain('Check its outline');
    expect(rowOf(html, 'المقر الرئيسي')).not.toContain('Check its outline');
  });

  it('keeps the list in sight: the first areas, and the one the list is narrowed to', () => {
    const many = Array.from({ length: AREAS_SHOWN + 4 }, (_, i) =>
      gathered({ area: areaNow(`a0000000000000000000010${i}`, `منطقة ${i}`) }),
    );
    const html = page({ byArea: many });
    expect(html).toContain(`<bdi>منطقة ${AREAS_SHOWN - 1}</bdi>`);
    expect(html).not.toContain(`<bdi>منطقة ${AREAS_SHOWN}</bdi>`);
    expect(html).toContain(`Show all areas (${AREAS_SHOWN + 4})`);

    const last = many[AREAS_SHOWN + 3]?.area?.id ?? '';
    const range = defaultAttemptRange(cairoToday());
    const narrowed = page({
      byArea: many,
      path: `/attendance/attempts?area=${last}`,
      params: refusedAttemptsParams({ range, areaId: last }),
    });
    expect(narrowed).toContain(`<bdi>منطقة ${AREAS_SHOWN + 3}</bdi>`);
    // Narrowed from the URL: the list asked for that area, and got it.
    expect(narrowed).toContain('data-attempt-total="37"');
  });

  it('offers to show all the areas only when some are not shown', () => {
    const six = Array.from({ length: AREAS_SHOWN + 1 }, (_, i) =>
      gathered({ area: areaNow(`a0000000000000000000010${i}`, `منطقة ${i}`) }),
    );
    const last = six[AREAS_SHOWN]?.area?.id ?? '';
    expect(page({ byArea: six })).toContain('Show all areas');
    expect(
      page({
        byArea: six,
        path: `/attendance/attempts?area=${last}`,
        params: refusedAttemptsParams({
          range: defaultAttemptRange(cairoToday()),
          areaId: last,
        }),
      }),
    ).not.toContain('Show all areas');
  });

  it('says in words, and to a screen reader, which area the list is narrowed to', () => {
    const range = defaultAttemptRange(cairoToday());
    const html = page({
      byArea: [
        gathered(),
        gathered({ area: areaNow('a00000000000000000000002', 'المقر الرئيسي') }),
      ],
      path: `/attendance/attempts?area=${MAADI}`,
      params: refusedAttemptsParams({ range, areaId: MAADI }),
    });
    expect(rowOf(html, 'فرع المعادي')).toContain('Shown in the list');
    expect(rowOf(html, 'المقر الرئيسي')).not.toContain('Shown in the list');
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
  });

  it('says when an area is paused or gone, and when it was changed inside the period', () => {
    const today = `${cairoToday()}T09:00:00.000Z`;
    const html = page({
      byArea: [
        gathered({ area: areaNow(MAADI, 'فرع المعادي', { changedAt: today }) }),
        gathered({ area: areaNow('a00000000000000000000002', 'موقوفة', { state: 'paused' }) }),
        gathered({
          area: areaNow('a00000000000000000000003', 'محذوفة', {
            state: 'removed',
            changedAt: null,
          }),
        }),
      ],
    });
    // Changed before the period began, a date would only be noise.
    expect(html.match(/data-area-changed=/g)).toHaveLength(1);
    expect(rowOf(html, 'فرع المعادي')).toContain('Area last changed');
    expect(rowOf(html, 'موقوفة')).toContain('Paused');
    expect(rowOf(html, 'محذوفة')).toContain('Removed');
  });

  it('leaves an area in the address alone beside another reason: only «outside» has one', () => {
    const range = defaultAttemptRange(cairoToday());
    // The list is asked for the reason alone, so it finds the answer seeded for that.
    const html = page({
      byArea: [gathered()],
      path: `/attendance/attempts?reason=fingerprintFailed&area=${MAADI}`,
      params: refusedAttemptsParams({ range, reason: 'fingerprintFailed' }),
    });
    expect(html).toContain('data-attempt-total="37"');
  });

  it('keeps the picked area’s name in a period where it refused nobody', () => {
    const range = defaultAttemptRange(cairoToday());
    const id = 'a00000000000000000000009';
    const at = (areas: AttendanceAreaDto[]): string =>
      page({
        byArea: [gathered()],
        areas,
        path: `/attendance/attempts?area=${id}`,
        params: refusedAttemptsParams({ range, areaId: id }),
      });
    expect(at([area({ id, name: 'فرع طنطا' })])).toContain('>فرع طنطا</option>');
    expect(at([])).toContain('>The chosen area</option>');
  });

  it('links to the areas only for who may open them', () => {
    const link = 'href="/attendance/areas"';
    expect(page({ byArea: [gathered()] })).not.toContain(link);
    expect(
      page({ byArea: [gathered()], permissions: { 'attendanceArea.view': 'organization' } }),
    ).toContain(link);
  });

  it('is not there for a period with none, for another reason, or for one employee', () => {
    const range = defaultAttemptRange(cairoToday());
    expect(page({ byArea: [] })).not.toContain('data-attempts-by-area');
    expect(
      page({
        byArea: [gathered()],
        path: '/attendance/attempts?reason=fingerprintFailed',
        params: refusedAttemptsParams({ range, reason: 'fingerprintFailed' }),
      }),
    ).not.toContain('data-attempts-by-area');
    expect(
      page({
        byArea: [gathered()],
        path: `/attendance/attempts?employee=${EMPLOYEE_ID}`,
        params: refusedAttemptsParams({ range, employeeId: EMPLOYEE_ID }),
      }),
    ).not.toContain('data-attempts-by-area');
  });

  it('says so when the refusals came while no area was active', () => {
    const html = page({
      byArea: [
        gathered({
          area: null,
          byDistance: { near: 0, middle: 0, far: 0 },
          typicalDistanceMeters: null,
        }),
      ],
    });
    expect(html).toContain('data-attempts-by-area="1"');
    expect(html).not.toContain('data-area-tight');
  });
});
