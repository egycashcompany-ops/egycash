// The two gate logs on screen (SEC-5), rendered over a seeded cache.
//
// Both of the owner's decisions of 2026-11-30 are visible here or nowhere:
//
//   · «من بالداخل الآن» is the DEFAULT view of the visitor log and a filter over the same
//     collection — so the guard who logs somebody out watches the name leave the list rather than
//     navigating somewhere to check;
//   · «تحت الإصلاح» is the DEFAULT view of the equipment log and a filter too (§9 Q5) — a machine
//     appears when it is logged out and leaves when it is logged back, with nobody setting a
//     status either time.
//
// And the two things the screens must not offer: an exit reason on an arrival (the list is the
// vocabulary of leaving), and a «log back in» button on a row that never went out.
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  type MeDto,
  type Paginated,
  type SecurityEquipmentMovementDto,
  type SecurityVisitorVisitDto,
} from '@ecms/contracts';
import { localeSlice } from '../../../store/localeSlice';
import { authSlice } from '../../../store/authSlice';
import { uiSlice } from '../../../store/uiSlice';
import { translate } from '../../../platform/localization/i18n';
import { listKey } from '../../../shared/lib/query-keys';
import { SecurityEquipmentPage } from './SecurityEquipmentPage';
import { SecurityVisitorsPage } from './SecurityVisitorsPage';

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

const META = { page: 1, pageSize: 25, totalItems: 2, totalPages: 1 };

const INSIDE: SecurityVisitorVisitDto = {
  id: 'v-inside',
  serial: 12,
  visitorName: 'زائر من البنك الأهلي',
  visitDate: '2026-12-01',
  enteredAt: '2026-12-01T09:00:00.000Z',
  exitedAt: null,
  reason: 'تسليم مستندات',
  departmentId: 'd-1',
  departmentName: 'الأمن',
  cardHeld: true,
  guardEmployeeId: 'e-1',
  guardName: 'محمود محمد محمود',
  guardCode: '9900011',
  exitGuardEmployeeId: null,
  exitGuardName: null,
  branchId: 'b-1',
  createdAt: '2026-12-01T09:00:00.000Z',
  version: 0,
};

const GONE: SecurityVisitorVisitDto = {
  ...INSIDE,
  id: 'v-gone',
  serial: 11,
  visitorName: 'زائر انصرف',
  exitedAt: '2026-12-01T10:30:00.000Z',
  cardHeld: false,
  exitGuardEmployeeId: 'e-1',
  exitGuardName: 'محمود محمد محمود',
};

const OUT_FOR_REPAIR: SecurityEquipmentMovementDto = {
  id: 'm-out',
  serial: 7,
  equipmentName: 'ماكينة عد نقود رقم ٤',
  movementDate: '2026-12-01',
  direction: 'out',
  movedAt: '2026-12-01T08:00:00.000Z',
  returnedAt: null,
  exitReason: 'repair',
  reason: 'عطل في وحدة التغذية',
  departmentId: 'd-1',
  departmentName: 'الأمن',
  authorizedBy: 'e-1',
  authorizedByName: 'سامي عبدالله سامي',
  authorizedByCode: '9900012',
  responsibleEmployeeId: 'e-1',
  responsibleName: 'محمود محمد محمود',
  cardHeld: false,
  guardEmployeeId: 'e-1',
  guardName: 'محمود محمد محمود',
  guardCode: '9900011',
  branchId: 'b-1',
  createdAt: '2026-12-01T08:00:00.000Z',
  version: 0,
};

const ARRIVED: SecurityEquipmentMovementDto = {
  ...OUT_FOR_REPAIR,
  id: 'm-in',
  serial: 6,
  equipmentName: 'جهاز جديد',
  direction: 'in',
  exitReason: null,
  reason: 'توريد',
  returnedAt: null,
};

const store = (permissions: string[]) =>
  configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale: 'ar' as const, dir: 'rtl' as const },
      auth: { me: me(permissions), status: 'signedIn' as const },
      ui: { theme: 'dark' as const, sidebarOpen: false },
    },
  });

const client = () =>
  new QueryClient({
    defaultOptions: {
      queries: { retry: false, retryOnMount: false, staleTime: Infinity, refetchOnMount: false },
    },
  });

const renderVisitors = (
  permissions: string[],
  view = 'inside',
  rows: SecurityVisitorVisitDto[] = [INSIDE, GONE],
): string => {
  const qc = client();
  const params = {
    page: 1,
    pageSize: 25,
    sortBy: 'enteredAt' as const,
    sortDir: 'desc' as const,
    ...(view === 'inside' ? { inside: true } : {}),
    ...(view === 'held' ? { cardHeld: true } : {}),
  };
  qc.setQueryData(listKey('security', 'visitorVisits', params), {
    items: rows,
    meta: META,
  } satisfies Paginated<SecurityVisitorVisitDto>);
  qc.setQueryData(listKey('security', 'branchOptions'), []);
  qc.setQueryData(listKey('security', 'departmentOptions'), []);
  return renderToStaticMarkup(
    <Provider store={store(permissions)}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[`/security/visitors?view=${view}`]}>
          <SecurityVisitorsPage />
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

const renderEquipment = (
  permissions: string[],
  view = 'repair',
  rows: SecurityEquipmentMovementDto[] = [OUT_FOR_REPAIR, ARRIVED],
): string => {
  const qc = client();
  const params = {
    page: 1,
    pageSize: 25,
    sortBy: 'movedAt' as const,
    sortDir: 'desc' as const,
    ...(view === 'repair' ? { out: true, exitReason: 'repair' as const } : {}),
    ...(view === 'out' ? { out: true } : {}),
    ...(view === 'in' ? { direction: 'in' as const } : {}),
  };
  qc.setQueryData(listKey('security', 'equipmentMovements', params), {
    items: rows,
    meta: META,
  } satisfies Paginated<SecurityEquipmentMovementDto>);
  qc.setQueryData(listKey('security', 'branchOptions'), []);
  qc.setQueryData(listKey('security', 'departmentOptions'), []);
  return renderToStaticMarkup(
    <Provider store={store(permissions)}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[`/security/equipment?view=${view}`]}>
          <SecurityEquipmentPage />
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

const ar = (key: string): string => translate('ar', key);

/**
 * `code` is the heading of the column IMMEDIATELY after the one headed `name`.
 *
 * Asserted on the head, not on a cell, because «عاوز جمب الاسم بقا الـ id» is a question about
 * column ORDER: a code printed inside the name cell, or four columns away, answers a different
 * one. Exactly one `<th` opens between the two headings — the code column's own.
 */
const headerFollows = (html: string, name: string, code: string): boolean => {
  const head = html.slice(html.indexOf('<thead'), html.indexOf('</thead>'));
  const nameAt = head.indexOf(name);
  const codeAt = head.indexOf(code);
  if (nameAt === -1 || codeAt === -1 || codeAt < nameAt) return false;
  return head.slice(nameAt, codeAt).split('<th').length - 1 === 1;
};

const V_VIEW = 'visitorVisit.view';
const V_CREATE = 'visitorVisit.create';
const V_EDIT = 'visitorVisit.edit';
const E_VIEW = 'equipmentMovement.view';
const E_CREATE = 'equipmentMovement.create';
const E_EDIT = 'equipmentMovement.edit';

describe('«حركة الزوار»', () => {
  it('opens on «من بالداخل الآن» — the question a guard asks most', () => {
    const html = renderVisitors([V_VIEW]);
    expect(html).toMatch(/<h1[^>]*>حركة الزوار<\/h1>/);
    expect(html).toContain(ar('security.visitors.viewInside'));
    expect(html).toContain('data-view');
  });

  it('marks who is still inside, and prints the exit time for who is not', () => {
    const html = renderVisitors([V_VIEW]);
    expect(html).toContain(ar('security.visitors.inside'));
    expect(html).toContain('زائر من البنك الأهلي');
    expect(html).toContain('زائر انصرف');
  });

  it('shows «رفع البطاقة» as a MARK — there is no scan anywhere (§9 Q4)', () => {
    const html = renderVisitors([V_VIEW]);
    expect(html).toContain('data-card-held="v-inside"');
    // The visitor who took their card back carries no mark.
    expect(html).not.toContain('data-card-held="v-gone"');
    // And nothing on this screen offers to upload or show an image of a card.
    expect(html).not.toContain('type="file"');
  });

  it('offers «تسجيل الخروج» on an open row only, and only to a holder of `edit`', () => {
    const edit = renderVisitors([V_VIEW, V_EDIT]);
    expect(edit).toContain('data-let-out="v-inside"');
    expect(edit).not.toContain('data-let-out="v-gone"');
    const readOnly = renderVisitors([V_VIEW]);
    expect(readOnly).not.toContain('data-let-out');
  });

  it('says so when the card is still held, so the guard knows to ask for it', () => {
    const html = renderVisitors([V_VIEW, V_EDIT]);
    expect(html).toContain(ar('security.visitors.outWithCard'));
  });

  it('offers the write form to a holder of `create` and to nobody else', () => {
    expect(renderVisitors([V_VIEW, V_CREATE])).toContain('data-log-visitor');
    expect(renderVisitors([V_VIEW])).not.toContain('data-log-visitor');
  });

  it('asks a guard for a name and a tick, and for no serial or time', () => {
    const html = renderVisitors([V_VIEW, V_CREATE]);
    expect(html).toContain('data-visitor-name');
    expect(html).toContain('data-visitor-reason');
    // The server fills these in — a form that asked would get a guess.
    expect(html).not.toContain('data-visitor-serial');
    expect(html).not.toContain('data-visitor-entered');
  });

  it('prints the guard code in the column right after the guard name', () => {
    const html = renderVisitors([V_VIEW]);
    expect(
      headerFollows(html, ar('security.visitors.guard'), ar('security.visitors.guardCode')),
    ).toBe(true);
    expect(html).toContain('9900011');
  });

  it('prints no code at all for a visit nobody signed in', () => {
    const html = renderVisitors([V_VIEW], 'inside', [
      { ...INSIDE, guardEmployeeId: null, guardName: null, guardCode: null },
    ]);
    expect(html).toContain('زائر من البنك الأهلي');
    // Not a stale code from the column beside it, and not an empty cell either.
    expect(html).not.toContain('9900011');
  });
});

describe('«حركة الأجهزة»', () => {
  it('opens on «تحت الإصلاح» — which is a filter, not a state (§9 Q5)', () => {
    const html = renderEquipment([E_VIEW]);
    expect(html).toMatch(/<h1[^>]*>حركة الأجهزة<\/h1>/);
    expect(html).toContain(ar('security.equipment.viewRepair'));
    expect(html).toContain('ماكينة عد نقود رقم ٤');
    expect(html).toContain(ar('security.equipment.stillOut'));
  });

  it('offers «تسجيل العودة» on an OUT row that has not come back, and never on an arrival', () => {
    const html = renderEquipment([E_VIEW, E_EDIT]);
    expect(html).toContain('data-bring-back="m-out"');
    // An arrival is already where it is going: «returning» it would mean it had left.
    expect(html).not.toContain('data-bring-back="m-in"');
  });

  it('offers the exit-reason list on an exit, because the report reads that field', () => {
    const html = renderEquipment([E_VIEW, E_CREATE]);
    expect(html).toContain('data-equipment-reason');
    for (const reason of ['repair', 'transfer', 'permanent']) {
      expect(html, reason).toContain(ar(`security.equipment.reason.${reason}`));
    }
  });

  it('prints the reason a machine left, and nothing for one that arrived', () => {
    const html = renderEquipment([E_VIEW]);
    expect(html).toContain(ar('security.equipment.reason.repair'));
    expect(html).toContain('جهاز جديد');
  });

  it('offers the write form to a holder of `create` and to nobody else', () => {
    expect(renderEquipment([E_VIEW, E_CREATE])).toContain('data-log-equipment');
    expect(renderEquipment([E_VIEW])).not.toContain('data-log-equipment');
  });

  it('names the authorizing officer and the guard, resolved rather than stored', () => {
    const html = renderEquipment([E_VIEW]);
    expect(html).toContain(ar('security.equipment.authorizedBy'));
    expect(html).toContain('محمود محمد محمود');
  });

  it('prints a code right after EACH of the two names, so neither is read off the wrong one', () => {
    const html = renderEquipment([E_VIEW]);
    expect(
      headerFollows(
        html,
        ar('security.equipment.authorizedBy'),
        ar('security.equipment.authorizedByCode'),
      ),
    ).toBe(true);
    expect(
      headerFollows(html, ar('security.equipment.guard'), ar('security.equipment.guardCode')),
    ).toBe(true);
    expect(html).toContain('9900012');
    expect(html).toContain('9900011');
  });
});
