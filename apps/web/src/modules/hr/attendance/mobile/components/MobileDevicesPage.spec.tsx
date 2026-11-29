// What «أجهزة الحضور بالموبايل» SHOWS, tab by tab, asserted as markup facts.
//
// No DOM here, so nothing is typed and no dialog opens (`Dialog` portals to `document.body`). What
// a static render can prove is what each tab offers: a decision only on a phone waiting for one, a
// revoke only on an approved phone, nothing to press in the history — and that every instant is
// Cairo's, in Western digits, in both languages. The two rules the approval dialog runs on (what a
// typed code becomes, and which refusal is a wrong code) are pure, and pinned at the end.
//
// Expected words come from the catalog itself (`translate`), so the assertions say «the label for
// this state is on the screen» rather than restating the copy.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  type Locale,
  type MeDto,
  type MobileAttendanceDeviceDto,
  type Paginated,
} from '@ecms/contracts';
import { localeSlice } from '../../../../../store/localeSlice';
import { authSlice } from '../../../../../store/authSlice';
import { uiSlice } from '../../../../../store/uiSlice';
import { translate } from '../../../../../platform/localization/i18n';
import { ApiError } from '../../../../../shared/lib/api-client';
import { listKey } from '../../../../../shared/lib/query-keys';
import { relativeTimeText } from '../../../../../shared/lib/relative-time';
import {
  MOBILE_DEVICES_PAGE_SIZE,
  MobileDevicesPage,
  deviceListParams,
} from '../pages/MobileDevicesPage';
import { isMatchCodeMismatch, normalizeMatchCode } from './ApproveDeviceDialog';
import { deviceDateTime, deviceEmployeeName } from './DecideDeviceDialog';

// ── Fixtures ────────────────────────────────────────────────────────────────

/** 06:42 UTC is 08:42 in Cairo (UTC+2 in November) — the screen must say 08:42. */
const REQUESTED = '2026-11-29T06:42:00.000Z';
const APPROVED = '2026-11-29T07:05:00.000Z';
const PUNCHED = '2026-11-30T06:58:00.000Z';

const device = (over: Partial<MobileAttendanceDeviceDto> = {}): MobileAttendanceDeviceDto => ({
  id: 'dev-1',
  employee: {
    id: 'e00000000000000000000001',
    code: 'EMP-0007',
    fullNameAr: 'سارة أحمد',
    fullNameEn: 'Sara Ahmed',
    department: 'الموارد البشرية',
  },
  status: 'pending',
  label: 'Samsung SM-A546E · Chrome 131',
  platform: 'android',
  requestedAt: REQUESTED,
  decidedAt: null,
  decidedByName: null,
  lastPunchAt: null,
  reason: null,
  ...over,
});

const iphone = (over: Partial<MobileAttendanceDeviceDto> = {}): MobileAttendanceDeviceDto =>
  device({
    id: 'dev-2',
    employee: {
      id: 'e00000000000000000000002',
      code: 'EMP-0112',
      fullNameAr: 'محمود علي',
      fullNameEn: null,
      department: null,
    },
    label: 'iPhone · Safari 18',
    platform: 'ios',
    ...over,
  });

const paged = (
  items: MobileAttendanceDeviceDto[],
  totalItems = items.length,
): Paginated<MobileAttendanceDeviceDto> => ({
  items,
  meta: {
    page: 1,
    pageSize: MOBILE_DEVICES_PAGE_SIZE,
    totalItems,
    totalPages: Math.max(1, Math.ceil(totalItems / MOBILE_DEVICES_PAGE_SIZE)),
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

type Seed = [Record<string, string | number>, Paginated<MobileAttendanceDeviceDto>];

const render = ({
  locale = 'en',
  path = '/attendance/mobile-devices',
  seeds = [],
  retryOnMount = true,
  build,
}: {
  locale?: Locale;
  path?: string;
  seeds?: Seed[];
  retryOnMount?: boolean;
  build?: (qc: QueryClient) => void;
} = {}): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
      auth: { me: me(), status: 'signedIn' as const },
      ui: { theme: 'light' as const, sidebarOpen: false },
    },
  });
  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false, retryOnMount, staleTime: Infinity, refetchOnMount: false },
    },
  });
  for (const [params, data] of seeds) {
    qc.setQueryData(listKey('hr', 'attendanceMobileDevices', params), data);
  }
  build?.(qc);
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[path]}>
          <MobileDevicesPage />
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

const en = (key: string, params?: Record<string, string | number>): string =>
  translate('en', key, params);
const ar = (key: string, params?: Record<string, string | number>): string =>
  translate('ar', key, params);

/** React escapes `'` and `&` in text; compare against what it actually writes. */
const html = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/'/g, '&#x27;').replace(/"/g, '&quot;');

const count = (markup: string, needle: string): number => markup.split(needle).length - 1;

const PENDING = deviceListParams({ tab: 'pending' });
const ACTIVE = deviceListParams({ tab: 'active' });
const REVOKED = deviceListParams({ tab: 'history' });
const REJECTED = deviceListParams({ tab: 'history', historyStatus: 'rejected' });

// ── The query each tab asks ─────────────────────────────────────────────────

describe('each tab is one fixed status', () => {
  it('asks the pending list first, a page at a time', () => {
    expect(PENDING).toEqual({ status: 'pending', page: 1, pageSize: MOBILE_DEVICES_PAGE_SIZE });
    expect(ACTIVE.status).toBe('active');
  });

  it('reads the history as revoked, or rejected when asked', () => {
    expect(REVOKED.status).toBe('revoked');
    expect(REJECTED.status).toBe('rejected');
  });

  it('carries the search only when there is one, trimmed', () => {
    expect(deviceListParams({ tab: 'pending', q: '   ' })).not.toHaveProperty('q');
    expect(deviceListParams({ tab: 'active', q: ' EMP-0007 ', page: 3 })).toEqual({
      status: 'active',
      q: 'EMP-0007',
      page: 3,
      pageSize: MOBILE_DEVICES_PAGE_SIZE,
    });
  });
});

// ── Waiting for approval ────────────────────────────────────────────────────

describe('«بانتظار الاعتماد» — the default tab', () => {
  const recent = new Date(Date.now() - 5 * 60_000).toISOString();
  const pending = (locale: Locale = 'en', total = 2): string =>
    render({
      locale,
      seeds: [[PENDING, paged([device(), iphone({ requestedAt: recent })], total)]],
    });

  it('opens on the phones waiting, with how many are waiting on the tab', () => {
    const markup = pending('en', 7);
    expect(markup).toContain(en('attendance.mobileDevices.title'));
    expect(markup).toMatch(/aria-selected="true"[^>]*data-device-tab="pending"/);
    expect(markup).toContain('data-waiting-count="7"');
  });

  it('names the employee — name, code, department — and the phone', () => {
    const markup = pending();
    expect(markup).toContain('Sara Ahmed');
    expect(markup).toContain('EMP-0007');
    expect(markup).toContain('<bdi>الموارد البشرية</bdi>');
    // No English name: the Arabic one, never an empty cell.
    expect(markup).toContain('محمود علي');
    expect(markup).toContain('<bdi>Samsung SM-A546E · Chrome 131</bdi>');
    expect(markup).toContain(en('attendance.mobileDevices.platform.android'));
    expect(markup).toContain(en('attendance.mobileDevices.platform.ios'));
  });

  it('says when it was asked in Cairo time, and how long ago', () => {
    const markup = pending();
    expect(markup).toContain('29 Nov 2026, 08:42');
    expect(markup).toContain(relativeTimeText(Date.parse(recent), Date.now(), 'en'));
  });

  it('offers approve and reject on every waiting phone, and nothing else', () => {
    const markup = pending();
    expect(count(markup, 'data-device-action="approve"')).toBe(2);
    expect(count(markup, 'data-device-action="reject"')).toBe(2);
    expect(markup).not.toContain('data-device-action="revoke"');
  });

  it('pages like every list — once there is a second page', () => {
    expect(pending('en', 60)).toContain(en('common.pagination.next'));
    expect(pending('en', 2)).not.toContain(en('common.pagination.next'));
  });

  it('says what to expect when nothing waits', () => {
    const markup = render({ seeds: [[PENDING, paged([])]] });
    expect(markup).toContain(html(en('attendance.mobileDevices.empty.pending')));
    expect(markup).toContain(html(en('attendance.mobileDevices.empty.pendingHint')));
    expect(markup).toContain('data-waiting-count="0"');
    expect(markup).not.toContain('data-device-action');
  });

  it('speaks Arabic, with Western digits and Cairo time', () => {
    const markup = pending('ar', 7);
    expect(markup).toContain(ar('attendance.mobileDevices.title'));
    expect(markup).toContain(ar('attendance.mobileDevices.tab.pending'));
    expect(markup).toContain(ar('attendance.mobileDevices.action.approve'));
    expect(markup).toContain(ar('attendance.mobileDevices.platform.android'));
    // The Arabic name in an Arabic page, whatever English one exists.
    expect(markup).toContain('سارة أحمد');
    expect(markup).not.toContain('Sara Ahmed');
    expect(markup).toContain('29 نوفمبر 2026، 08:42');
    expect(markup).toContain('>7</span>');
    expect(markup).not.toContain('٠٨:٤٢');
    expect(markup).not.toContain(en('attendance.mobileDevices.title'));
  });
});

// ── Approved ────────────────────────────────────────────────────────────────

describe('«المعتمدة»', () => {
  const active = (locale: Locale = 'en'): string =>
    render({
      locale,
      path: '/attendance/mobile-devices?tab=active',
      seeds: [
        [PENDING, paged([device()], 3)],
        [
          ACTIVE,
          paged([
            device({
              status: 'active',
              decidedAt: APPROVED,
              decidedByName: 'منى حسن',
              lastPunchAt: PUNCHED,
            }),
            iphone({ status: 'active', decidedAt: APPROVED, decidedByName: 'منى حسن' }),
          ]),
        ],
      ],
    });

  it('says when each phone was approved, by whom, and when it last punched', () => {
    const markup = active();
    expect(markup).toMatch(/aria-selected="true"[^>]*data-device-tab="active"/);
    expect(markup).toContain('29 Nov 2026, 09:05');
    expect(markup).toContain(en('attendance.mobileDevices.byName', { name: 'منى حسن' }));
    expect(markup).toContain('30 Nov 2026, 08:58');
    expect(markup).toContain(en('attendance.mobileDevices.neverPunched'));
  });

  it('offers only the revoke', () => {
    const markup = active();
    expect(count(markup, 'data-device-action="revoke"')).toBe(2);
    expect(markup).not.toContain('data-device-action="approve"');
    expect(markup).not.toContain('data-device-action="reject"');
  });

  it('keeps counting what waits while another tab is open', () => {
    expect(active()).toContain('data-waiting-count="3"');
  });

  it('speaks Arabic', () => {
    const markup = active('ar');
    expect(markup).toContain(ar('attendance.mobileDevices.action.revoke'));
    expect(markup).toContain(ar('attendance.mobileDevices.byName', { name: 'منى حسن' }));
    expect(markup).toContain('30 نوفمبر 2026، 08:58');
  });
});

// ── History ─────────────────────────────────────────────────────────────────

describe('«السجل»', () => {
  it('opens on the revoked phones, with the reason and who decided', () => {
    const markup = render({
      path: '/attendance/mobile-devices?tab=history',
      seeds: [
        [
          REVOKED,
          paged([
            device({
              status: 'revoked',
              decidedAt: APPROVED,
              decidedByName: 'منى حسن',
              reason: 'فُقد الموبايل',
            }),
          ]),
        ],
      ],
    });
    expect(markup).toMatch(/aria-checked="true"[^>]*data-history-status="revoked"/);
    expect(markup).toContain(en('attendance.mobileDevices.status.revoked'));
    expect(markup).toContain('<bdi>فُقد الموبايل</bdi>');
    expect(markup).toContain(en('attendance.mobileDevices.byName', { name: 'منى حسن' }));
    expect(markup).toContain('29 Nov 2026, 09:05');
  });

  it('reads the rejected requests when asked, and offers nothing to press', () => {
    const markup = render({
      locale: 'ar',
      path: '/attendance/mobile-devices?tab=history&status=rejected',
      seeds: [
        [
          REJECTED,
          paged([
            iphone({
              status: 'rejected',
              decidedAt: APPROVED,
              decidedByName: 'منى حسن',
              reason: 'ليس الموبايل الشخصي للموظف',
            }),
          ]),
        ],
      ],
    });
    expect(markup).toMatch(/aria-checked="true"[^>]*data-history-status="rejected"/);
    expect(markup).toContain(ar('attendance.mobileDevices.status.rejected'));
    expect(markup).toContain('ليس الموبايل الشخصي للموظف');
    expect(markup).not.toContain('data-device-action');
  });

  it('says there is nothing, per status', () => {
    expect(
      render({ path: '/attendance/mobile-devices?tab=history', seeds: [[REVOKED, paged([])]] }),
    ).toContain(html(en('attendance.mobileDevices.empty.revoked')));
    expect(
      render({
        path: '/attendance/mobile-devices?tab=history&status=rejected',
        seeds: [[REJECTED, paged([])]],
      }),
    ).toContain(html(en('attendance.mobileDevices.empty.rejected')));
  });
});

// ── Search, loading, failure ────────────────────────────────────────────────

describe('searching, waiting and failing', () => {
  it('searches the open tab and says when nothing matches — the waiting count stays whole', () => {
    const markup = render({
      path: '/attendance/mobile-devices?q=EMP-9999',
      seeds: [
        [PENDING, paged([device()], 4)],
        [deviceListParams({ tab: 'pending', q: 'EMP-9999' }), paged([])],
      ],
    });
    expect(markup).toContain('value="EMP-9999"');
    expect(markup).toContain(html(en('attendance.mobileDevices.empty.search')));
    expect(markup).toContain('data-waiting-count="4"');
  });

  it('holds the table’s shape while the list loads', () => {
    const markup = render();
    expect(markup).toContain('animate-pulse');
    expect(markup).not.toContain(html(en('attendance.mobileDevices.empty.pending')));
  });

  it('says the list could not be read, with a retry', () => {
    const markup = render({
      retryOnMount: false,
      build: (qc) => {
        qc.getQueryCache()
          .build(qc, { queryKey: listKey('hr', 'attendanceMobileDevices', PENDING) })
          .setState({
            status: 'error',
            fetchStatus: 'idle',
            error: new ApiError('INTERNAL', 'boom', 500),
            errorUpdatedAt: Date.now(),
          });
      },
    });
    expect(markup).toContain(en('common.retry'));
    expect(markup).toContain('INTERNAL');
  });
});

// ── The rules the dialogs run on ────────────────────────────────────────────

describe('the match code', () => {
  it('keeps six digits, from any keyboard or paste', () => {
    expect(normalizeMatchCode('482913')).toBe('482913');
    expect(normalizeMatchCode('٤٨٢٩١٣')).toBe('482913');
    expect(normalizeMatchCode('482 913')).toBe('482913');
    expect(normalizeMatchCode('48-29-13')).toBe('482913');
    expect(normalizeMatchCode('4829137')).toBe('482913');
    expect(normalizeMatchCode('abc')).toBe('');
  });

  it('knows a wrong code from every other refusal', () => {
    expect(
      isMatchCodeMismatch(
        new ApiError('BUSINESS_RULE', 'mismatch', 422, [
          { code: 'MATCH_CODE_MISMATCH', message: 'mismatch' },
        ]),
      ),
    ).toBe(true);
    expect(isMatchCodeMismatch(new ApiError('MATCH_CODE_MISMATCH', 'mismatch', 422))).toBe(true);
    expect(isMatchCodeMismatch(new ApiError('CONFLICT', 'decided', 409))).toBe(false);
    expect(isMatchCodeMismatch(new Error('MATCH_CODE_MISMATCH'))).toBe(false);
  });
});

describe('how a phone is named', () => {
  it('reads every instant on Cairo’s clock', () => {
    expect(deviceDateTime(REQUESTED, 'en')).toBe('29 Nov 2026, 08:42');
    expect(deviceDateTime(REQUESTED, 'ar')).toBe('29 نوفمبر 2026، 08:42');
  });

  it('uses the English name only in English, and only when there is one', () => {
    const { employee } = device();
    expect(deviceEmployeeName(employee, 'en')).toBe('Sara Ahmed');
    expect(deviceEmployeeName(employee, 'ar')).toBe('سارة أحمد');
    expect(deviceEmployeeName({ ...employee, fullNameEn: ' ' }, 'en')).toBe('سارة أحمد');
  });
});

describe('the words', () => {
  // Every key these screens call is a literal, so the module's scan (attendance-i18n.spec) finds
  // them; this adds the one thing it does not check — that the Arabic is Arabic.
  const keys = [
    'attendance.mobileDevices.title',
    ...['pending', 'active', 'history'].map((tab) => `attendance.mobileDevices.tab.${tab}`),
    ...['pending', 'active', 'rejected', 'revoked'].map(
      (status) => `attendance.mobileDevices.status.${status}`,
    ),
    ...['android', 'ios', 'other'].map((p) => `attendance.mobileDevices.platform.${p}`),
    'attendance.mobileDevices.approve.instruction',
    'attendance.mobileDevices.approve.mismatch',
    'attendance.mobileDevices.approve.replacesBody',
    'attendance.mobileDevices.revoke.body',
  ];

  for (const locale of ['en', 'ar'] as const) {
    it(`resolves in ${locale}`, () => {
      expect(keys.filter((key) => translate(locale, key) === key)).toEqual([]);
    });
  }

  it('says each one in Arabic, not in English', () => {
    expect(keys.filter((key) => ar(key) === en(key))).toEqual([]);
  });
});
