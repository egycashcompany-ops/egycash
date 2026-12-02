// «مناطق الحضور» offers its writes only to who may make them.
//
// The server checks `attendanceArea.manage` on every write route; the screen asks the same key, so
// a reader holding `attendanceArea.view` alone gets the list and the map and nothing to press that
// the server would refuse. Rendered statically, the way the other screens of the module are — the
// map itself is Leaflet's and is not rendered here (it arrives lazily, behind a placeholder).
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type AttendanceAreaDto, type MeDto } from '@ecms/contracts';
import { localeSlice } from '../../../../../store/localeSlice';
import { authSlice } from '../../../../../store/authSlice';
import { uiSlice } from '../../../../../store/uiSlice';
import { translate } from '../../../../../platform/localization/i18n';
import { listKey } from '../../../../../shared/lib/query-keys';
import { AttendanceAreasPage, MANAGE_AREAS_PERMISSION } from '../pages/AttendanceAreasPage';

// Leaflet reads the browser at import; the page only ever shows the map's placeholder here.
vi.mock('./AreasMap', () => ({ default: () => null }));

const area = (over: Partial<AttendanceAreaDto> = {}): AttendanceAreaDto => ({
  id: 'area-1',
  name: 'المقر الرئيسي',
  shape: 'circle',
  points: [],
  center: { lat: 30.0444, lng: 31.2357 },
  radiusMeters: 150,
  isActive: true,
  note: null,
  punchesLast30Days: 12,
  updatedAt: '2026-11-29T06:42:00.000Z',
  updatedByName: 'منى حسن',
  ...over,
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

const VIEW: MeDto['permissions'] = { 'attendanceArea.view': 'organization' };
const MANAGE: MeDto['permissions'] = { ...VIEW, [MANAGE_AREAS_PERMISSION]: 'organization' };

const render = (permissions: MeDto['permissions'], areas: AttendanceAreaDto[]): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale: 'en' as const, dir: 'ltr' as const },
      auth: { me: me(permissions), status: 'signedIn' as const },
      ui: { theme: 'light' as const, sidebarOpen: false },
    },
  });
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnMount: false } },
  });
  qc.setQueryData(listKey('hr', 'attendanceAreas', {}), areas);
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/attendance/areas']}>
          <AttendanceAreasPage />
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

const NEW_AREA = `>${translate('en', 'attendance.areas.new')}<`;

describe('who may draw an area', () => {
  it('is the same key the server’s write routes check', () => {
    expect(MANAGE_AREAS_PERMISSION).toBe('attendanceArea.manage');
  });

  it('offers «منطقة جديدة» to who manages the areas — in the header, and on an empty list', () => {
    expect(render(MANAGE, [area()])).toContain(NEW_AREA);
    const empty = render(MANAGE, []);
    expect(empty).toContain(translate('en', 'attendance.areas.empty.title'));
    expect(empty.split(NEW_AREA).length - 1).toBe(2);
  });

  it('lets a reader see every area, and offers nothing to write', () => {
    const html = render(VIEW, [area(), area({ id: 'area-2', name: 'الفرع', isActive: false })]);
    expect(html).toContain('المقر الرئيسي');
    expect(html).toContain('الفرع');
    expect(html).toContain(translate('en', 'attendance.areas.status.paused'));
    expect(html).not.toContain(NEW_AREA);
    expect(render(VIEW, [])).not.toContain(NEW_AREA);
  });
});
