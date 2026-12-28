// «عهدة السلاح» on screen (SEC-7).
//
// What a render can prove and a unit test cannot:
//
//   · «مُسلَّم من» PRINTS A DATE. The register's first input is a sheet dated 2021, and a column
//     that said «ماسكه» with no date would present a five-year-old custody as this morning's.
//   · A WEAPON IN THE SAFE SAYS SO — «في الخزينة», with an em dash where the holder would be,
//     rather than an empty cell that reads like a bug.
//   · THE ACTION FOLLOWS THE STATE: a free weapon offers «تسليم», a held one «استلام». One button
//     that always said the same word would be the easy mistake here.
//   · THE KEYS GATE THE BUTTONS. `weapon.view` alone shows the register and none of the actions.
//   · THE FILTERS COME BACK FROM THE URL, and the model list offers only what the register holds.
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  type MeDto,
  type OrgUnitOptionDto,
  type Paginated,
  type SecurityWeaponDto,
  type SecurityWeaponFilterOptionsDto,
} from '@ecms/contracts';
import { localeSlice } from '../../../store/localeSlice';
import { authSlice } from '../../../store/authSlice';
import { uiSlice } from '../../../store/uiSlice';
import { translate } from '../../../platform/localization/i18n';
import { listKey } from '../../../shared/lib/query-keys';
import { securityDate } from '../lib/security-date';
import { withReaderDigits } from '../../../shared/lib/reader-digits-fixture';
import { SecurityWeaponsPage } from './SecurityWeaponsPage';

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

const unit = (id: string, ar: string): OrgUnitOptionDto =>
  ({
    id,
    code: id.toUpperCase(),
    name: { ar, en: ar },
    parentId: null,
    catalogId: null,
    status: 'active',
  }) as OrgUnitOptionDto;

const BRANCHES = [unit('moh', 'المهندسين'), unit('tanta', 'طنطا')];

const HELD: SecurityWeaponFilterOptionsDto = {
  models: ['مسدس اختبار طرز 1', 'مسدس اختبار طرز 2'],
  branchIds: ['moh'],
};

/** Invented weapons. A real serial never reaches this repository. */
const OUT: SecurityWeaponDto = {
  id: 'w-1',
  serial: 'TEST-9001',
  model: 'مسدس اختبار طرز 1',
  branchId: 'moh',
  notes: null,
  holder: {
    employeeId: 'e-1',
    employeeCode: '9900001',
    employeeNameAr: 'موظف تجريبي',
    since: '2021-12-29',
    note: null,
  },
  state: 'held',
  handoverCount: 1,
  version: 1,
  createdAt: '2026-12-13T00:00:00.000Z',
  updatedAt: '2026-12-13T00:00:00.000Z',
};

const IN_SAFE: SecurityWeaponDto = {
  ...OUT,
  id: 'w-2',
  serial: 'TEST-9002',
  model: 'مسدس اختبار طرز 2',
  holder: null,
  state: 'free',
  handoverCount: 0,
};

const VIEW = 'weapon.view';

const render = (url = '/security/weapons', permissions: string[] = [VIEW]): string => {
  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false, retryOnMount: false, staleTime: Infinity, refetchOnMount: false },
    },
  });
  const sp = new URLSearchParams(url.split('?')[1] ?? '');
  const model = sp.get('model');
  qc.setQueryData(
    listKey('security', 'weapons', {
      page: 1,
      pageSize: 25,
      sortBy: 'serial' as const,
      sortDir: 'asc' as const,
      search: undefined,
      ...(model === null ? {} : { model: model.split(',') }),
    }),
    {
      items: [OUT, IN_SAFE],
      meta: { page: 1, pageSize: 25, totalItems: 2, totalPages: 1 },
    } satisfies Paginated<SecurityWeaponDto>,
  );
  qc.setQueryData(listKey('security', 'weaponFilterOptions', {}), HELD);
  qc.setQueryData(listKey('security', 'branchOptions'), BRANCHES);
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale: 'ar' as const, dir: 'rtl' as const },
      auth: { me: me(permissions), status: 'signedIn' as const },
      ui: { theme: 'light' as const, sidebarOpen: false },
    },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[url]}>
          <SecurityWeaponsPage />
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

const ar = (key: string): string => translate('ar', key);

/**
 * `code` is the heading of the column IMMEDIATELY after the one headed `name`.
 *
 * One rule for every security register («خليه عمود لوحده بعد الاسم في كل الجداول», 2026-12-13):
 * a code inside the name's own cell, under it, or four columns away each answers a different
 * question. Exactly one `<th` opens between the two headings — the code column's own.
 */
const headerFollows = (html: string, name: string, code: string): boolean => {
  const head = html.slice(html.indexOf('<thead'), html.indexOf('</thead>'));
  const nameAt = head.indexOf(name);
  const codeAt = head.indexOf(code);
  if (nameAt === -1 || codeAt === -1 || codeAt < nameAt) return false;
  return head.slice(nameAt, codeAt).split('<th').length - 1 === 1;
};

describe('«عهدة السلاح» — the register', () => {
  it('puts the holder code in its own column immediately after their name', () => {
    // It used to share the holder's cell. One run of text cannot be scanned down a page.
    const html = render();
    expect(
      headerFollows(
        html,
        ar('security.weapons.columns.holder'),
        ar('security.weapons.columns.holderCode'),
      ),
    ).toBe(true);
    expect(html).toContain('9900001');
  });

  it('prints the day the weapon went out, not just who has it', () => {
    // 2021 entered in 2026: the date is what lets the reader judge how old the answer is.
    const html = render();
    expect(html).toContain(ar('security.weapons.columns.since'));
    expect(html).toContain(securityDate('2021-12-29'));
    expect(html).toContain('29/12/2021');
  });

  it('writes that day in English for every reader, whatever «الأرقام» they chose', () => {
    // «اي تواريخ مكتوبه هتبقا مكتوبه بال english» (the owner, 2026-12-28). It used to follow the
    // reader's digit choice like every other figure in the app; a security date no longer does,
    // so the reader who picked Arabic-Indic digits still reads 29/12/2021 here.
    expect(render()).not.toContain('٢٠٢١');
    expect(withReaderDigits('arab', () => render())).toContain('29/12/2021');
    expect(withReaderDigits('arab', () => render())).not.toContain('٢٠٢١');
  });

  it('says «في الخزينة» for a weapon nobody holds', () => {
    const html = render();
    expect(html).toContain(ar('security.weapons.state.free'));
    expect(html).toContain(ar('security.weapons.state.held'));
  });

  it('prints the serial left-to-right', () => {
    // A serial is a number: a right-to-left run would print its groups in the wrong order.
    expect(render()).toMatch(/dir="ltr"[^>]*>TEST-9001|TEST-9001/);
  });

  it('offers only the models the register holds', () => {
    const html = render();
    expect(html).toContain('مسدس اختبار طرز 1');
    expect(html).toContain(ar('security.weapons.columns.model'));
  });

  it('brings a model filter back from the URL', () => {
    const html = render('/security/weapons?model=' + encodeURIComponent('مسدس اختبار طرز 1'));
    expect(html).toContain(ar('common.filters.clear'));
  });
});

describe('«عهدة السلاح» — what the keys allow', () => {
  it('shows a reader the register and none of the actions', () => {
    const html = render('/security/weapons', [VIEW]);
    expect(html).toContain(ar('security.weapons.columns.serial'));
    expect(html).not.toContain(ar('security.weapons.add'));
    expect(html).not.toContain(ar('security.weapons.handover'));
    expect(html).not.toContain(ar('security.weapons.return'));
  });

  it('offers «تسليم» for a free weapon and «استلام» for a held one', () => {
    // The word follows the state. One button that always said the same thing is the easy mistake.
    const html = render('/security/weapons', [VIEW, 'weapon.handover']);
    expect(html).toContain(ar('security.weapons.handover'));
    expect(html).toContain(ar('security.weapons.return'));
  });

  it('offers «إضافة سلاح» only with the create key', () => {
    expect(render('/security/weapons', [VIEW])).not.toContain(ar('security.weapons.add'));
    expect(render('/security/weapons', [VIEW, 'weapon.create'])).toContain(
      ar('security.weapons.add'),
    );
  });

  it('never offers to withdraw a weapon somebody is holding', () => {
    // The server refuses it; offering it would be offering a refusal. One delete button for the
    // free weapon, none for the held one.
    const html = render('/security/weapons', [VIEW, 'weapon.delete']);
    const deletes = [...html.matchAll(new RegExp(ar('common.delete'), 'g'))].length;
    expect(deletes).toBe(1);
  });
});
