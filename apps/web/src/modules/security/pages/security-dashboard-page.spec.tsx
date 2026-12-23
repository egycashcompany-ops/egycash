// «لوحة المتابعة والتقارير» on screen (SEC-6), rendered over a seeded cache.
//
// The screen's whole job is to show ten numbers without lying about any of them, so what has to
// hold is about honesty rather than layout:
//
//   · THE TWO GROUPS ARE SEPARATE, under their own headings — the four that take no date and the
//     three that do. §8's decision, and invisible in a screenshot;
//   · «تحت الإصلاح» CARRIES ITS CONTRADICTION. It sits under «خلال الفترة» and is counted NOW
//     (§9 Q5), so the tile says so; a caption that went missing would make the figure look like a
//     period count;
//   · A ZERO IS A ZERO AND AN UNKNOWN IS NOT. «لا شيء» and «لم يُحسب بعد» are different claims, and
//     a dashboard that printed 0 while the figures were still in flight would be asserting an empty
//     register;
//   · EVERY FIGURE OPENS THE REGISTER IT WAS COUNTED FROM, carrying the same filters — because the
//     first question anybody asks of a number is «منين؟», and the period tiles must carry the
//     dates while the standing ones must not.
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type MeDto, type SecurityReportsDto } from '@ecms/contracts';
import { localeSlice } from '../../../store/localeSlice';
import { authSlice } from '../../../store/authSlice';
import { uiSlice } from '../../../store/uiSlice';
import { translate } from '../../../platform/localization/i18n';
import { formatNumber } from '../../../shared/lib/format';
import { listKey } from '../../../shared/lib/query-keys';
import { SecurityDashboardPage } from './SecurityDashboardPage';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

const me = (permissions: string[]): MeDto =>
  ({
    id: 'u-1',
    email: 'user@ecms.local',
    username: null,
    mustChangePassword: false,
    name: { firstName: { ar: 'أ', en: 'A' }, lastName: { ar: 'ب', en: 'B' } },
    locale: 'ar',
    theme: 'system',
    navLayout: 'rail',
    branchId: null,
    branchIds: [],
    employeeId: null,
    permissions: Object.fromEntries(permissions.map((key) => [key, 'organization' as const])),
    isPrivileged: false,
    external: null,
    flags: {},
    totpEnabled: true,
  }) as unknown as MeDto;

const REPORTS: SecurityReportsDto = {
  from: null,
  to: null,
  companyWeaponLicences: 7,
  personalWeaponLicences: 192,
  temporaryPractisingLicences: 4,
  securedPractisingLicences: 12,
  incidents: 3,
  visitors: 48,
  equipment: { arrivals: 11, exits: 9, underRepair: 2 },
  expiringWeaponLicences: 5,
  expiringPractisingLicences: 1,
  visitorsInside: 0,
  unsettledIncidents: 6,
};

const VIEW = 'securityReport.view';

const render = (
  figures: SecurityReportsDto | null = REPORTS,
  url = '/security/dashboard',
): string => {
  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false, retryOnMount: false, staleTime: Infinity, refetchOnMount: false },
    },
  });
  if (figures !== null) {
    const query = new URLSearchParams(url.split('?')[1] ?? '');
    const from = query.get('from');
    const to = query.get('to');
    const branch = query.get('branch');
    qc.setQueryData(
      listKey('security', 'reports', {
        ...(from === null ? {} : { from }),
        ...(to === null ? {} : { to }),
        ...(branch === null ? {} : { branchId: branch }),
      }),
      figures,
    );
  }
  qc.setQueryData(listKey('security', 'branchOptions'), []);
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale: 'ar' as const, dir: 'rtl' as const },
      auth: { me: me([VIEW]), status: 'signedIn' as const },
      ui: { theme: 'dark' as const, sidebarOpen: false },
    },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[url]}>
          <SecurityDashboardPage />
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

const ar = (key: string): string => translate('ar', key);
const digits = (value: number): string => formatNumber(value, 'ar');

describe('«لوحة المتابعة والتقارير»', () => {
  it('titles the screen and keeps the three blocks apart', () => {
    const html = render();
    expect(html).toMatch(/<h1[^>]*>لوحة المتابعة والتقارير<\/h1>/);
    expect(html).toContain(ar('security.dashboard.needsAttention'));
    expect(html).toContain(ar('security.dashboard.standing'));
    expect(html).toContain(ar('security.dashboard.overPeriod'));
    // The grids themselves, so a block cannot quietly lose its tiles.
    expect(html).toContain('data-attention');
    expect(html).toContain('data-standing');
    expect(html).toContain('data-period');
    // Apart on screen too: the page frame puts no gap between its children, so without a holder that
    // spaces them each heading touches the cards of the block above it.
    expect(html).toMatch(/<div class="space-y-8"><section/);
  });

  it('prints the owner’s four standing figures', () => {
    const html = render();
    for (const [label, value] of [
      ['security.dashboard.companyWeaponLicences', 7],
      ['security.dashboard.personalWeaponLicences', 192],
      ['security.dashboard.temporaryPractisingLicences', 4],
      ['security.dashboard.securedPractisingLicences', 12],
    ] as const) {
      expect(html).toContain(ar(label));
      expect(html).toContain(digits(value));
    }
  });

  it('prints the three period figures, and the equipment report’s three numbers', () => {
    const html = render();
    expect(html).toContain(digits(3));
    expect(html).toContain(digits(48));
    expect(html).toContain(digits(11));
    expect(html).toContain(digits(9));
    expect(html).toContain(digits(2));
  });

  it('says on the «تحت الإصلاح» tile that it is counted now, not over the period', () => {
    // §9 Q5 on screen. The tile sits under «خلال الفترة» and contradicts it on purpose, so the
    // sentence that explains it is part of the figure rather than decoration.
    const html = render();
    expect(html).toContain(ar('security.dashboard.underRepair'));
    expect(html).toContain(ar('security.dashboard.countedNow'));
  });

  it('leads with what needs doing, and shows a real zero as a zero', () => {
    const html = render();
    expect(html).toContain(ar('security.dashboard.expiringWeaponLicences'));
    expect(html).toContain(ar('security.dashboard.expiringPractisingLicences'));
    expect(html).toContain(ar('security.dashboard.unsettledIncidents'));
    // «من بالداخل الآن» is 0 in the fixture: nobody is inside, which is an answer. It must print
    // as a zero and not as the muted dash that means «not known».
    expect(html).toContain(ar('security.dashboard.visitorsInside'));
    expect(html).toContain(digits(0));
  });

  it('holds the space with skeletons before any figure has arrived', () => {
    // The other half of the same rule: nothing is known yet, so nothing is claimed. A dashboard
    // that rendered zeros here would be reporting an empty department.
    const html = render(null);
    expect(html).toContain('animate-pulse');
    expect(html).not.toContain(digits(192));
  });

  it('opens each register from the figure, carrying the period only where it belongs', () => {
    const html = render(
      { ...REPORTS, from: '2026-11-01', to: '2026-11-30' },
      '/security/dashboard?from=2026-11-01&to=2026-11-30&branch=b-7',
    );
    const links = [...html.matchAll(/href="([^"]+)"/g)].map((m) =>
      (m[1] ?? '').replace(/&amp;/g, '&'),
    );
    // A period figure opens its log under the same dates and branch...
    expect(links).toContain('/security/incidents?branch=b-7&from=2026-11-01&to=2026-11-30');
    expect(links).toContain('/security/visitors?branch=b-7&from=2026-11-01&to=2026-11-30');
    // ...and a standing figure opens its register under the branch ALONE, because the register
    // would otherwise filter a count that was never period-bounded and disagree with the tile.
    expect(links).toContain('/security/weapon-licenses?branch=b-7');
    expect(links).toContain('/security/professional-licences?branch=b-7');
    // «تحت الإصلاح» is the one tile under «خلال الفترة» whose link carries no dates, for the same
    // reason its caption says it is counted now.
    expect(links).toContain('/security/equipment?branch=b-7');
  });

  it('says where the numbers come from', () => {
    // The line that makes the screen arguable: counted at read time, stored nowhere, open any
    // figure to see its rows.
    expect(render()).toContain(ar('security.dashboard.provenance'));
  });
});
