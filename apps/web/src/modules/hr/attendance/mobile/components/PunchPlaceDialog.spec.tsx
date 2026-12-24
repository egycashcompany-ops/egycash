// Where a phone punch was made: the line in the scan log, and what its map dialog says.
//
// No DOM here (`renderToStaticMarkup`): what is asserted is markup — the area's name, the button,
// the figures beside the map. The map itself is `AttemptPointMap`, which only a browser loads.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Locale, MeDto } from '@ecms/contracts';
import { localeSlice } from '../../../../../store/localeSlice';
import { authSlice } from '../../../../../store/authSlice';
import { uiSlice } from '../../../../../store/uiSlice';
import type { PlacedScan } from '../../view-model';
import { ScanOrigin } from '../../views/scan-origin';
import type { ScanEntry } from '../../views/view-types';
import { PunchPlace } from './PunchPlaceDialog';

const me = (permissions: MeDto['permissions']): MeDto => ({
  id: 'u-1',
  email: 'hr@ecms.local',
  username: null,
  mustChangePassword: false,
  name: { firstName: { ar: 'منى', en: 'Mona' }, lastName: { ar: 'حسن', en: 'Hassan' } },
  locale: 'ar',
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

const render = (
  node: JSX.Element,
  { locale = 'ar', permissions = {} }: { locale?: Locale; permissions?: MeDto['permissions'] } = {},
): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
      auth: { me: me(permissions), status: 'signedIn' as const },
      ui: { theme: 'light' as const, sidebarOpen: false },
    },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>
    </Provider>,
  );
};

const entry = (over: Partial<ScanEntry> = {}): ScanEntry => ({
  time: '08:58:12',
  dayOffset: 0,
  direction: 'in',
  role: 'arrival',
  source: 'mobile',
  device: null,
  branch: null,
  ...over,
});

const scan = (place: Partial<PlacedScan['place']> = {}): PlacedScan => ({
  at: '2026-12-21T06:58:12.000Z',
  direction: 'in',
  source: 'mobile',
  role: 'arrival',
  deviceId: null,
  deviceName: null,
  branchName: null,
  place: {
    areaId: 'area-1',
    areaName: 'المقر الرئيسي',
    lat: 30.051234,
    lng: 31.245678,
    accuracyMeters: 12,
    ...place,
  },
});

describe('a scan’s origin in the log', () => {
  it('names a phone scan’s area and offers the map', () => {
    const html = render(
      <ScanOrigin scan={entry({ place: { area: 'المقر الرئيسي', onOpen: () => undefined } })} />,
    );
    expect(html).toContain('الموبايل');
    expect(html).toContain('<bdi>المقر الرئيسي</bdi>');
    expect(html).toContain('عرض على الخريطة');
  });

  it('offers no map when the page opens none, and prints no separator for a nameless area', () => {
    const html = render(<ScanOrigin scan={entry({ place: { area: null } })} />);
    expect(html).toContain('الموبايل');
    expect(html).not.toContain('·');
    expect(html).not.toContain('<button');
  });

  it('leaves a device’s scan as it was: the device’s name alone', () => {
    const html = render(<ScanOrigin scan={entry({ source: 'device', device: 'K40 Pro' })} />);
    expect(html).toContain('K40 Pro');
    expect(html).not.toContain('·');
    expect(html).not.toContain('<button');
  });
});

describe('the place of a phone punch', () => {
  it('says the area, the accuracy and the point, with its Google Maps link', () => {
    const html = render(<PunchPlace scan={scan()} />, { locale: 'en' });
    expect(html).toContain('المقر الرئيسي');
    expect(html).toContain('± 12 m');
    expect(html).toContain('30.051234, 31.245678');
    expect(html).toContain('https://www.google.com/maps?q=30.051234,31.245678');
  });

  it('keys the areas only for a reader who may see them', () => {
    const legend = 'مناطق الحضور';
    expect(render(<PunchPlace scan={scan()} />)).not.toContain(legend);
    expect(
      render(<PunchPlace scan={scan()} />, {
        permissions: { 'attendanceArea.view': 'organization' },
      }),
    ).toContain(legend);
  });

  it('says so when the area’s name is gone', () => {
    expect(render(<PunchPlace scan={scan({ areaName: null })} />)).toContain('غير مسجّل');
  });
});
