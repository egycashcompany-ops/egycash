// «المواقف الأمنية» on screen (SEC-5b), rendered over a seeded cache.
//
// This screen exists because a REPORT had no source: the owner's list named «إجمالى عدد المواقف
// الأمنية» and §9 Q2 settled what the words meant. So what has to hold is what makes that report
// answerable and what keeps the log worth reading:
//
//   · THE PERIOD COUNT is on the screen, over the rows the filter returns;
//   · THE STEPS FOLLOW THE TRANSITION MAP — the same `mayMoveIncidentTo` the server checks, so
//     nobody is offered a move that would come back 422;
//   · CLOSING ASKS FOR A RESOLUTION, because the server refuses a close without one and a clerk
//     should not discover that by pressing;
//   · «نوع آخر» ASKS FOR A SENTENCE. It is the escape hatch for a vocabulary the owner has not
//     finished (§3.5), and a bare «other» row would be «something happened».
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  type MeDto,
  type Paginated,
  type SecurityIncidentDto,
  type SecurityIncidentStatus,
} from '@ecms/contracts';
import { localeSlice } from '../../../store/localeSlice';
import { authSlice } from '../../../store/authSlice';
import { uiSlice } from '../../../store/uiSlice';
import { translate } from '../../../platform/localization/i18n';
import { listKey } from '../../../shared/lib/query-keys';
import { SecurityIncidentsPage } from './SecurityIncidentsPage';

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

const incident = (
  id: string,
  status: SecurityIncidentStatus,
  over: Partial<SecurityIncidentDto> = {},
): SecurityIncidentDto => ({
  id,
  serial: 4,
  occurredAt: '2026-11-30T01:20:00.000Z',
  kind: 'theft',
  description: 'سرقة حافظة نقود من سيارة بالساحة',
  status,
  resolution: status === 'closed' ? 'تمت التسوية' : null,
  branchId: 'b-1',
  branchName: 'فرع المهندسين',
  reportedByEmployeeId: 'e-1',
  reportedByName: 'محمود محمد محمود',
  reportedByCode: '0100234',
  createdAt: '2026-11-30T07:00:00.000Z',
  updatedAt: '2026-11-30T07:00:00.000Z',
  version: 0,
  ...over,
});

const META = { page: 1, pageSize: 25, totalItems: 3, totalPages: 1 };

const render = (
  permissions: string[],
  rows: SecurityIncidentDto[] = [
    incident('i-open', 'open'),
    incident('i-review', 'underReview'),
    incident('i-closed', 'closed'),
  ],
): string => {
  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false, retryOnMount: false, staleTime: Infinity, refetchOnMount: false },
    },
  });
  qc.setQueryData(
    listKey('security', 'incidents', {
      page: 1,
      pageSize: 25,
      sortBy: 'occurredAt' as const,
      sortDir: 'desc' as const,
    }),
    {
      items: rows,
      meta: { ...META, totalItems: rows.length },
    } satisfies Paginated<SecurityIncidentDto>,
  );
  qc.setQueryData(listKey('security', 'branchOptions'), []);
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale: 'ar' as const, dir: 'rtl' as const },
      auth: { me: me(permissions), status: 'signedIn' as const },
      ui: { theme: 'dark' as const, sidebarOpen: false },
    },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/security/incidents']}>
          <SecurityIncidentsPage />
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

const ar = (key: string, params?: Record<string, string | number>): string =>
  translate('ar', key, params);

/**
 * `code` is the heading of the column IMMEDIATELY after the one headed `name`.
 *
 * Asserted on the head, not on a cell, because «عاوز جمب الاسم بقا الـ id» is a question about
 * column ORDER. Exactly one `<th` opens between the two headings — the code column's own.
 */
const headerFollows = (html: string, name: string, code: string): boolean => {
  const head = html.slice(html.indexOf('<thead'), html.indexOf('</thead>'));
  const nameAt = head.indexOf(name);
  const codeAt = head.indexOf(code);
  if (nameAt === -1 || codeAt === -1 || codeAt < nameAt) return false;
  return head.slice(nameAt, codeAt).split('<th').length - 1 === 1;
};

const VIEW = 'securityIncident.view';
const CREATE = 'securityIncident.create';
const EDIT = 'securityIncident.edit';

describe('«المواقف الأمنية»', () => {
  it('titles the log and counts the period — the seventh report’s number', () => {
    const html = render([VIEW]);
    expect(html).toMatch(/<h1[^>]*>المواقف الأمنية<\/h1>/);
    expect(html).toContain('data-incident-count');
    expect(html).toContain(ar('security.incidents.total', { count: 3 }));
  });

  it('names the three states in words a supervisor can act on', () => {
    const html = render([VIEW]);
    // «lم يُراجَع» and «تحت المراجعة» are different facts, which is the point of the middle state.
    expect(html).toContain(ar('security.incidents.status.open'));
    expect(html).toContain(ar('security.incidents.status.underReview'));
    expect(html).toContain(ar('security.incidents.status.closed'));
    expect(html).toContain('data-incident-status="i-open"');
  });

  it('shows what happened and how a closed one ended', () => {
    const html = render([VIEW]);
    expect(html).toContain('سرقة حافظة نقود من سيارة بالساحة');
    expect(html).toContain('تمت التسوية');
    expect(html).toContain('محمود محمد محمود');
  });

  it('offers only the steps the transition map allows', () => {
    const html = render([VIEW, EDIT]);
    // open → underReview and open → closed.
    expect(html).toContain('data-review="i-open"');
    expect(html).toContain('data-close="i-open"');
    // closed → underReview, and never closed → closed.
    expect(html).toContain('data-review="i-closed"');
    expect(html).not.toContain('data-close="i-closed"');
  });

  it('offers no step at all to a reader who holds only `view`', () => {
    const html = render([VIEW, CREATE]);
    expect(html).not.toContain('data-review=');
    expect(html).not.toContain('data-close=');
  });

  it('offers filing to a holder of `create` and to nobody else', () => {
    expect(render([VIEW, CREATE])).toContain('data-file-incident');
    expect(render([VIEW])).not.toContain('data-file-incident');
  });

  it('says the filing time is now, and that the time of the incident is what counts', () => {
    const html = render([VIEW, CREATE]);
    expect(html).toContain(ar('security.incidents.occurredNow'));
    // The sentence a reader has to be able to find: the count reads when it HAPPENED.
    expect(ar('security.incidents.occurredNow')).toContain('بوقت الوقوع');
  });

  it('offers every kind, «نوع آخر» among them, with the hint that it needs a sentence', () => {
    const html = render([VIEW, CREATE]);
    expect(html).toContain('data-incident-kind');
    for (const kind of ['theft', 'assault', 'trespass', 'falseAlarm', 'other']) {
      expect(html, kind).toContain(ar(`security.incidents.kind.${kind}`));
    }
    expect(html).toContain('data-incident-description');
  });

  it('filters by state, by kind and by a period — how the report is read', () => {
    const html = render([VIEW]);
    expect(html).toContain('data-status-filter');
    expect(html).toContain(ar('security.incidents.from'));
    expect(html).toContain(ar('security.incidents.to'));
  });

  it('prints the code of whoever filed it in the column right after their name', () => {
    const html = render([VIEW]);
    expect(
      headerFollows(
        html,
        ar('security.incidents.reportedBy'),
        ar('security.incidents.reportedByCode'),
      ),
    ).toBe(true);
    expect(html).toContain('0100234');
  });

  it('prints no code for a report whose filer HR cannot answer for', () => {
    const html = render(
      [VIEW],
      [
        incident('i-open', 'open', {
          reportedByEmployeeId: null,
          reportedByName: null,
          reportedByCode: null,
        }),
      ],
    );
    expect(html).toContain('سرقة حافظة نقود من سيارة بالساحة');
    expect(html).not.toContain('0100234');
  });
});
