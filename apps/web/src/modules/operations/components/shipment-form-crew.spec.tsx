// The shipment form's collection crew per branch — docs/12-planning/atm-crew-board.md §17. The owner,
// 2026-12-02: «يتقسموا بالفرع في نفس الشغل ده». A new shipment's crew is picked from ONE branch's
// crews, chosen in «الفرع» as «لوحة التشغيلة» chooses it (the crew board's context); a saved one's
// crew is said by its own names, whatever its branch. Rendered against the real Arabic catalog, a real
// store and query client.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  type Locale,
  type MeDto,
  type OperationsBankDto,
  type OperationsDayBoardShipmentDto,
} from '@ecms/contracts';
import { localeSlice } from '../../../store/localeSlice';
import { authSlice } from '../../../store/authSlice';
import { uiSlice } from '../../../store/uiSlice';
import { translate } from '../../../platform/localization/i18n';
import { listKey } from '../../../shared/lib/query-keys';
import { ShipmentFormDialog } from './ShipmentFormDialog';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

const ar = (key: string, params?: Record<string, string | number>): string =>
  translate('ar', key, params);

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
    flags: {},
    totpEnabled: true,
    external: null,
  }) as unknown as MeDto;

const DESK = ['operationsShipment.view', 'operationsShipment.create', 'operationsCrew.view'];
const GIZA = { id: 'b-giza', name: { ar: 'فرع الجيزة', en: 'Giza' }, canPlan: true };
const TANTA = { id: 'b-tanta', name: { ar: 'فرع طنطا', en: 'Tanta' }, canPlan: true };

const render = ({
  permissions = DESK,
  shipment = null,
  branches = [GIZA],
  defaultBranchId = 'b-giza',
}: {
  permissions?: string[];
  shipment?: OperationsDayBoardShipmentDto | null;
  branches?: (typeof GIZA)[];
  defaultBranchId?: string | null;
}): string => {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnMount: false } },
  });
  qc.setQueryData(listKey('operations', 'crewContext', {}), { branches, defaultBranchId });
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale: 'ar' as Locale, dir: 'rtl' as const },
      auth: { me: me(permissions), status: 'signedIn' as const },
      ui: { theme: 'dark' as const, sidebarOpen: false },
    },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <ShipmentFormDialog
            open
            shipment={shipment}
            banks={[] as OperationsBankDto[]}
            currencies={[]}
            createType="daily"
            onClose={() => undefined}
          />
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

const FORM = readFileSync(
  fileURLToPath(new URL('./ShipmentFormDialog.tsx', import.meta.url)),
  'utf8',
);

describe('the shipment form — its collection crew is one branch’s (§17)', () => {
  it('shows «الفرع» before the captain’s box, on the context’s branch (one offered: held)', () => {
    const html = render({});
    const branch = html.indexOf('data-crew-pick-branch="b-giza"');
    expect(branch).toBeGreaterThan(-1);
    expect(branch).toBeLessThan(html.indexOf('data-vehicle-select="shipment-captain"'));
    expect(html).toMatch(/<option value="b-giza" selected="">فرع الجيزة<\/option>/);
  });

  // Code review of §17 — one branch's board was read: the line names the branch, not the whole day.
  it('says the branch shown has no crew on the collection day — not that the day has none', () => {
    expect(ar('operations.shipment.noCrewForDay')).toContain('لهذا الفرع');
    expect(translate('en', 'operations.shipment.noCrewForDay')).toMatch(/this branch/);
    expect(FORM).toContain("{t('operations.shipment.noCrewForDay')}");
  });

  it('several branches: opens at once on the context’s default, its crew box drawn, «الفرع» kept to switch (§19)', () => {
    const html = render({ branches: [GIZA, TANTA], defaultBranchId: 'b-tanta' });
    expect(html).toContain('data-crew-pick-branch="b-tanta"');
    expect(html).toContain('data-vehicle-select="shipment-captain"');
    expect(html).not.toContain('data-crew-pick-branch-prompt');
    const at = html.indexOf('data-crew-pick-branch="b-tanta"');
    const select = html.slice(html.lastIndexOf('<', at), html.indexOf('</select>', at));
    expect(select).not.toContain(' disabled=""');
    expect(select).not.toContain(ar('operations.crewPlan.branchSelect'));
    expect(select).toMatch(/<option value="b-giza">فرع الجيزة<\/option>/);
    expect(select).toMatch(/<option value="b-tanta" selected="">فرع طنطا<\/option>/);
  });

  it('an answer that names no default: the first branch «الفرع» lists, never a choice', () => {
    const html = render({ branches: [GIZA, TANTA], defaultBranchId: null });
    expect(html).toContain('data-crew-pick-branch="b-giza"');
    expect(html).toContain('data-vehicle-select="shipment-captain"');
    expect(html).not.toContain('data-crew-pick-branch-prompt');
  });

  // Code review of §19, finding 2: the default is the top bar's branch, the caller's own or the
  // first listed (OB-1) — not only "the caller's branch", as the form's §19 note said.
  it('its §19 note names the context’s default, not only the caller’s branch', () => {
    expect(FORM).not.toContain("the context's default (the caller's branch)");
  });

  it('a reader without the crew grant: no «الفرع», told why as before', () => {
    const html = render({ permissions: ['operationsShipment.view', 'operationsShipment.create'] });
    expect(html).not.toContain('data-crew-pick-branch');
    expect(html).toContain(ar('operations.shipment.form.crewNoAccess'));
  });

  it('a saved shipment’s crew, of whatever branch, is said by its own names — no «الفرع» on an edit', () => {
    const saved = {
      id: 's-1',
      shipmentType: 'daily',
      status: 'draft',
      mainBankId: 'b',
      secondaryBankId: null,
      originBranchId: 'o',
      destinationBranchId: 'd',
      areaName: null,
      lines: [],
      collectionDate: '2026-12-10T00:00:00.000Z',
      deliveryDate: null,
      notes: null,
      version: 1,
      origin: null,
      destination: null,
      crew: {
        crewAssignmentId: 'ca-other',
        vehicleId: 'v-900',
        vehicleCode: '900',
        looseNumber: null,
        captainEmployeeId: 'e-other',
        captainName: 'قائد من فرع آخر',
        captainCode: null,
        captainPhone: null,
        captainBranchId: 'b-tanta',
      },
    } as unknown as OperationsDayBoardShipmentDto;
    const html = render({ shipment: saved });
    expect(html).toContain('قائد من فرع آخر');
    expect(html).toContain('900');
    expect(html).not.toContain('data-crew-pick-branch');
  });

  it('reads the branch’s board and pool of the collection day; a branch change clears the crew picked, and says so', () => {
    expect(FORM).toContain(
      'useOperationsCrewBranchBoard(\n    crewOn ? collectionDate : null,\n    pick.branch,\n    crewOn,\n  );',
    );
    expect(FORM).toContain('const after = pickAfterBranchChange(crewKey);');
    expect(FORM).toContain('{crewCleared && <CrewBranchCleared />}');
  });
});
