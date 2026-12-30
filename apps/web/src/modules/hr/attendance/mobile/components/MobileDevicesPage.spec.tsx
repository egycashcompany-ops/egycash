// What «موبايلات الحضور» SHOWS, tab by tab, asserted as markup facts.
//
// No DOM here, so nothing is typed and no dialog opens (`Dialog` portals to `document.body`). What
// a static render can prove is what each tab offers: the registered phones with their one action —
// «حذف الموبايل», and only for those who hold `attendanceMobileDevice.revoke` — and the removed
// ones with when, by whom and why, nothing to press. There is no approval step any more: no
// waiting tab, no code, nothing to approve or reject. Every instant is Cairo's, in Western digits,
// in both languages.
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
  MOBILE_DEVICE_STATUSES,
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
import { errorMessage } from '../../../../../shared/lib/errors';
import { listKey } from '../../../../../shared/lib/query-keys';
import { relativeTimeText } from '../../../../../shared/lib/relative-time';
import {
  DEVICE_TABS,
  MOBILE_DEVICES_PAGE_SIZE,
  MobileDevicesPage,
  REVOKE_DEVICE_PERMISSION,
  deviceListParams,
} from '../pages/MobileDevicesPage';
import { DEVICE_REASON_MAX, deviceDateTime, deviceEmployeeName } from './RevokeDeviceDialog';

// ── Fixtures ────────────────────────────────────────────────────────────────

/** 06:42 UTC is 08:42 in Cairo (UTC+2 in November) — the screen must say 08:42. */
const REGISTERED = '2026-11-29T06:42:00.000Z';
const PUNCHED = '2026-11-30T06:58:00.000Z';
const REMOVED = '2026-11-30T07:05:00.000Z';

const device = (over: Partial<MobileAttendanceDeviceDto> = {}): MobileAttendanceDeviceDto => ({
  id: 'dev-1',
  employee: {
    id: 'e00000000000000000000001',
    code: 'EMP-0007',
    fullNameAr: 'سارة أحمد',
    fullNameEn: 'Sara Ahmed',
    department: 'الموارد البشرية',
  },
  status: 'active',
  label: 'Samsung SM-A546E · Chrome 131',
  platform: 'android',
  registeredAt: REGISTERED,
  lastPunchAt: null,
  revokedAt: null,
  revokedByName: null,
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

const HR_KEYS: MeDto['permissions'] = {
  'attendanceMobileDevice.view': 'organization',
  [REVOKE_DEVICE_PERMISSION]: 'organization',
};
const VIEW_ONLY: MeDto['permissions'] = { 'attendanceMobileDevice.view': 'organization' };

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

type Seed = [Record<string, string | number>, Paginated<MobileAttendanceDeviceDto>];

const render = ({
  locale = 'en',
  path = '/attendance/mobile-devices',
  seeds = [],
  permissions = HR_KEYS,
  retryOnMount = true,
  build,
}: {
  locale?: Locale;
  path?: string;
  seeds?: Seed[];
  permissions?: MeDto['permissions'];
  retryOnMount?: boolean;
  build?: (qc: QueryClient) => void;
} = {}): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
      auth: { me: me(permissions), status: 'signedIn' as const },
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

const ACTIVE = deviceListParams({ tab: 'active' });
const REVOKED = deviceListParams({ tab: 'revoked' });

// ── The query each tab asks ─────────────────────────────────────────────────

describe('each tab is one fixed status', () => {
  it('has a tab for every status the contract knows, and nothing waiting for approval', () => {
    expect([...DEVICE_TABS].sort()).toEqual([...MOBILE_DEVICE_STATUSES].sort());
  });

  it('asks the registered phones first, a page at a time', () => {
    expect(ACTIVE).toEqual({ status: 'active', page: 1, pageSize: MOBILE_DEVICES_PAGE_SIZE });
    expect(REVOKED.status).toBe('revoked');
  });

  it('carries the search only when there is one, trimmed', () => {
    expect(deviceListParams({ tab: 'active', q: '   ' })).not.toHaveProperty('q');
    expect(deviceListParams({ tab: 'revoked', q: ' EMP-0007 ', page: 3 })).toEqual({
      status: 'revoked',
      q: 'EMP-0007',
      page: 3,
      pageSize: MOBILE_DEVICES_PAGE_SIZE,
    });
  });
});

// ── Registered ──────────────────────────────────────────────────────────────

describe('«المسجّلة» — the default tab', () => {
  const recent = new Date(Date.now() - 5 * 60_000).toISOString();
  const active = ({
    locale = 'en',
    total = 2,
    permissions = HR_KEYS,
  }: { locale?: Locale; total?: number; permissions?: MeDto['permissions'] } = {}): string =>
    render({
      locale,
      permissions,
      seeds: [
        [
          ACTIVE,
          paged([device({ lastPunchAt: PUNCHED }), iphone({ registeredAt: recent })], total),
        ],
      ],
    });

  it('opens on the registered phones', () => {
    const markup = active();
    expect(markup).toContain(en('attendance.mobileDevices.title'));
    expect(markup).toMatch(/aria-selected="true"[^>]*data-device-tab="active"/);
    expect(markup).toContain('data-device-tab="revoked"');
    expect(markup).not.toContain('data-device-tab="pending"');
  });

  it('names the employee — name, code, department — and the phone', () => {
    const markup = active();
    expect(markup).toContain('Sara Ahmed');
    expect(markup).toContain('EMP-0007');
    expect(markup).toContain('<bdi>الموارد البشرية</bdi>');
    // No English name: the Arabic one, never an empty cell.
    expect(markup).toContain('محمود علي');
    expect(markup).toContain('<bdi>Samsung SM-A546E · Chrome 131</bdi>');
    expect(markup).toContain(en('attendance.mobileDevices.platform.android'));
    expect(markup).toContain(en('attendance.mobileDevices.platform.ios'));
  });

  it('says when each phone was registered and last punched, in Cairo time, and how long ago', () => {
    const markup = active();
    expect(markup).toContain(en('attendance.mobileDevices.col.registeredAt'));
    expect(markup).toContain(en('attendance.mobileDevices.col.lastPunch'));
    expect(markup).toContain('29 Nov 2026, 08:42');
    expect(markup).toContain('30 Nov 2026, 08:58');
    expect(markup).toContain(relativeTimeText(Date.parse(recent), Date.now(), 'en'));
    expect(markup).toContain(en('attendance.mobileDevices.neverPunched'));
  });

  it('offers «حذف الموبايل» on every registered phone, and nothing else', () => {
    const markup = active();
    expect(count(markup, 'data-device-action="revoke"')).toBe(2);
    expect(count(markup, 'data-device-action=')).toBe(2);
    expect(markup).toContain(en('attendance.mobileDevices.action.revoke'));
    expect(markup).toContain(en('attendance.mobileDevices.col.actions'));
  });

  it('only reads for someone who may see the phones but not remove one', () => {
    const markup = active({ permissions: VIEW_ONLY });
    expect(markup).toContain('Sara Ahmed');
    expect(markup).not.toContain('data-device-action');
    expect(markup).not.toContain(en('attendance.mobileDevices.col.actions'));
  });

  it('pages like every list — once there is a second page', () => {
    expect(active({ total: 60 })).toContain(en('common.pagination.next'));
    expect(active({ total: 2 })).not.toContain(en('common.pagination.next'));
  });

  it('says how a phone gets here when none has been registered', () => {
    const markup = render({ seeds: [[ACTIVE, paged([])]] });
    expect(markup).toContain(html(en('attendance.mobileDevices.empty.active')));
    expect(markup).toContain(html(en('attendance.mobileDevices.empty.activeHint')));
    expect(markup).not.toContain('data-device-action');
  });

  it('speaks Arabic, with Western digits and Cairo time', () => {
    const markup = active({ locale: 'ar' });
    expect(markup).toContain(ar('attendance.mobileDevices.title'));
    expect(markup).toContain(ar('attendance.mobileDevices.tab.active'));
    expect(markup).toContain(ar('attendance.mobileDevices.action.revoke'));
    expect(markup).toContain(ar('attendance.mobileDevices.platform.android'));
    // The Arabic name in an Arabic page, whatever English one exists.
    expect(markup).toContain('سارة أحمد');
    expect(markup).not.toContain('Sara Ahmed');
    expect(markup).toContain('29 نوفمبر 2026، 08:42');
    expect(markup).not.toContain('٠٨:٤٢');
    expect(markup).not.toContain(en('attendance.mobileDevices.title'));
  });
});

// ── Removed ─────────────────────────────────────────────────────────────────

describe('«المحذوفة»', () => {
  const removed = (locale: Locale = 'en'): string =>
    render({
      locale,
      path: '/attendance/mobile-devices?tab=revoked',
      seeds: [
        [
          REVOKED,
          paged([
            device({
              status: 'revoked',
              lastPunchAt: PUNCHED,
              revokedAt: REMOVED,
              revokedByName: 'منى حسن',
              reason: 'غيّر الموظف موبايله',
            }),
          ]),
        ],
      ],
    });

  it('says when each phone was removed, by whom, and why', () => {
    const markup = removed();
    expect(markup).toMatch(/aria-selected="true"[^>]*data-device-tab="revoked"/);
    expect(markup).toContain(en('attendance.mobileDevices.col.removed'));
    expect(markup).toContain('30 Nov 2026, 09:05');
    expect(markup).toContain(en('attendance.mobileDevices.byName', { name: 'منى حسن' }));
    expect(markup).toContain('<bdi>غيّر الموظف موبايله</bdi>');
    // When it was registered, too: how long the old phone served.
    expect(markup).toContain('29 Nov 2026, 08:42');
  });

  it('offers nothing to press, whoever reads it', () => {
    expect(removed()).not.toContain('data-device-action');
    expect(removed()).not.toContain(en('attendance.mobileDevices.col.actions'));
  });

  it('says there is nothing, when nothing was removed', () => {
    expect(
      render({ path: '/attendance/mobile-devices?tab=revoked', seeds: [[REVOKED, paged([])]] }),
    ).toContain(html(en('attendance.mobileDevices.empty.revoked')));
  });

  it('speaks Arabic', () => {
    const markup = removed('ar');
    expect(markup).toContain(ar('attendance.mobileDevices.tab.revoked'));
    expect(markup).toContain(ar('attendance.mobileDevices.col.removed'));
    expect(markup).toContain(ar('attendance.mobileDevices.byName', { name: 'منى حسن' }));
    expect(markup).toContain('30 نوفمبر 2026، 09:05');
  });
});

// ── Search, loading, failure ────────────────────────────────────────────────

describe('searching, waiting and failing', () => {
  it('searches the open tab and says when nothing matches', () => {
    const markup = render({
      path: '/attendance/mobile-devices?q=EMP-9999',
      seeds: [[deviceListParams({ tab: 'active', q: 'EMP-9999' }), paged([])]],
    });
    expect(markup).toContain('value="EMP-9999"');
    expect(markup).toContain(html(en('attendance.mobileDevices.empty.search')));
  });

  it('opens an unknown tab as the registered phones', () => {
    const markup = render({
      path: '/attendance/mobile-devices?tab=pending',
      seeds: [[ACTIVE, paged([device()])]],
    });
    expect(markup).toMatch(/aria-selected="true"[^>]*data-device-tab="active"/);
    expect(markup).toContain('Sara Ahmed');
  });

  it('holds the table’s shape while the list loads', () => {
    const markup = render();
    expect(markup).toContain('animate-pulse');
    expect(markup).not.toContain(html(en('attendance.mobileDevices.empty.active')));
  });

  it('says the list could not be read, with a retry', () => {
    const failure = new ApiError('INTERNAL', 'boom', 500);
    const markup = render({
      retryOnMount: false,
      build: (qc) => {
        qc.getQueryCache()
          .build(qc, { queryKey: listKey('hr', 'attendanceMobileDevices', ACTIVE) })
          .setState({
            status: 'error',
            fetchStatus: 'idle',
            error: failure,
            errorUpdatedAt: Date.now(),
          });
      },
    });
    expect(markup).toContain(en('common.retry'));
    // The shared error panel words the failure and never prints the server's code (owner,
    // 2026-11-22, «صلحها» — ErrorState.tsx): this page printed «INTERNAL» only because the panel
    // did when the page was written. The panel's own sentence for the code is what reaches it now.
    expect(markup).toContain(html(errorMessage(failure, 'en')));
    expect(markup).not.toContain('INTERNAL');
  });
});

// ── How a phone is named, and what a removal asks for ───────────────────────

describe('how a phone is named', () => {
  it('reads every instant on Cairo’s clock', () => {
    expect(deviceDateTime(REGISTERED, 'en')).toBe('29 Nov 2026, 08:42');
    expect(deviceDateTime(REGISTERED, 'ar')).toBe('\u200F29 نوفمبر 2026، 08:42');
  });

  it('uses the English name only in English, and only when there is one', () => {
    const { employee } = device();
    expect(deviceEmployeeName(employee, 'en')).toBe('Sara Ahmed');
    expect(deviceEmployeeName(employee, 'ar')).toBe('سارة أحمد');
    expect(deviceEmployeeName({ ...employee, fullNameEn: ' ' }, 'en')).toBe('سارة أحمد');
  });

  it('takes a reason as long as the server does', () => {
    expect(DEVICE_REASON_MAX).toBe(300);
  });
});

describe('the words', () => {
  // Every key these screens call is a literal, so the module's scan (attendance-i18n.spec) finds
  // them; this adds the one thing it does not check — that the Arabic is Arabic.
  const keys = [
    'attendance.mobileDevices.title',
    ...DEVICE_TABS.map((tab) => `attendance.mobileDevices.tab.${tab}`),
    ...['android', 'ios', 'other'].map((p) => `attendance.mobileDevices.platform.${p}`),
    'attendance.mobileDevices.action.revoke',
    'attendance.mobileDevices.empty.activeHint',
    'attendance.mobileDevices.revoke.title',
    'attendance.mobileDevices.revoke.body',
    'attendance.mobileDevices.revoke.submit',
    'attendance.mobileDevices.revoke.done',
    'attendance.mobileDevices.summary.registered',
  ];

  for (const locale of ['en', 'ar'] as const) {
    it(`resolves in ${locale}`, () => {
      expect(keys.filter((key) => translate(locale, key) === key)).toEqual([]);
    });
  }

  it('says each one in Arabic, not in English', () => {
    expect(keys.filter((key) => ar(key) === en(key))).toEqual([]);
  });

  it('names the screen and its one action as the owner does', () => {
    expect(ar('attendance.mobileDevices.title')).toBe('موبايلات الحضور');
    expect(ar('attendance.mobileDevices.tab.active')).toBe('المسجّلة');
    expect(ar('attendance.mobileDevices.tab.revoked')).toBe('المحذوفة');
    expect(ar('attendance.mobileDevices.action.revoke')).toBe('حذف الموبايل');
  });

  it('tells HR the employee registers the new phone themselves — no approval to wait for', () => {
    expect(ar('attendance.mobileDevices.revoke.body')).toContain('تسجيل موبايله الجديد');
    expect(ar('attendance.mobileDevices.revoke.body')).not.toContain('اعتماد');
    expect(en('attendance.mobileDevices.revoke.body')).not.toMatch(/approv/i);
  });
});
