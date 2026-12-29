// The two licence registers on screen — «رخص السلاح» and «رخص مزاولة المهنة».
//
// WHAT THIS FILE IS FOR. One rule, asked for twice and in these words: «خليه عمود لوحده بعد الاسم
// في كل الجداول» (the owner, 2026-12-13). Every security register prints the person's code in its
// OWN column, IMMEDIATELY after their name. These two reached that rule from opposite mistakes —
// the weapon register put the code in the first column, four away from the name it belongs to;
// the practice register hid it UNDER the name in small grey type, where it is a caption rather
// than a field. A column order is exactly the kind of thing that drifts back on the next edit
// unless something pins it, so it is pinned here.
//
// The other thing worth a render: the weapon licence's code is STORED on the row while the name
// is resolved per page, so a holder HR can no longer name still has a code — the row stays
// readable, which is the whole reason the code is denormalized there.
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
  type SecurityProfessionalLicenceDto,
  type SecurityWeaponLicenseDto,
} from '@ecms/contracts';
import { localeSlice } from '../../../store/localeSlice';
import { authSlice } from '../../../store/authSlice';
import { uiSlice } from '../../../store/uiSlice';
import { translate } from '../../../platform/localization/i18n';
import { listKey } from '../../../shared/lib/query-keys';
import { formatDate } from '../../../shared/lib/format';
import { SecurityWeaponLicensesPage } from './SecurityWeaponLicensesPage';
import { SecurityProfessionalLicencesPage } from './SecurityProfessionalLicencesPage';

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

const unit = (id: string, ar_: string): OrgUnitOptionDto =>
  ({
    id,
    code: id.toUpperCase(),
    name: { ar: ar_, en: ar_ },
    parentId: null,
    catalogId: null,
    status: 'active',
  }) as OrgUnitOptionDto;

const BRANCHES = [unit('moh', 'المهندسين')];
const META = { page: 1, pageSize: 25, totalItems: 2, totalPages: 1 };

/** Invented people. A real code or name never reaches this repository. */
const WEAPON_LICENCE: SecurityWeaponLicenseDto = {
  id: 'wl-1',
  employeeId: 'e-1',
  employeeCode: '9900001',
  employeeNameAr: 'حامل تجريبي',
  licenseNumber: '493/2',
  ownership: 'company',
  weaponRef: 'TEST-9001',
  notes: null,
  kind: 'secured',
  issuedAt: '2021-01-10',
  renewedAt: null,
  expiresAt: '2027-01-09',
  militaryExemption: false,
  renewed: false,
  branchId: 'moh',
  version: 1,
  createdAt: '2026-12-13T00:00:00.000Z',
  updatedAt: '2026-12-13T00:00:00.000Z',
};

/** The holder HR can no longer answer for — the row keeps its code. */
const UNNAMED: SecurityWeaponLicenseDto = {
  ...WEAPON_LICENCE,
  id: 'wl-2',
  licenseNumber: null,
  employeeId: 'e-2',
  employeeCode: '9900002',
  employeeNameAr: null,
  expiresAt: '2027-03-01',
};

const PROFESSIONAL_LICENCE: SecurityProfessionalLicenceDto = {
  id: 'pl-1',
  employeeId: 'e-1',
  employeeCode: '9900001',
  employeeNameAr: 'حامل تجريبي',
  licenceNumber: '605/1',
  branchId: 'moh',
  status: 'issued',
  kind: 'secured',
  issuedAt: '2024-02-01',
  renewedAt: null,
  expiresAt: '2027-01-31',
  policeStation: 'قسم تجريبي',
  documents: [],
  notes: null,
  expired: false,
  createdAt: '2026-12-13T00:00:00.000Z',
  updatedAt: '2026-12-13T00:00:00.000Z',
  version: 1,
};

const client = () =>
  new QueryClient({
    defaultOptions: {
      queries: { retry: false, retryOnMount: false, staleTime: Infinity, refetchOnMount: false },
    },
  });

const store = (permissions: string[]) =>
  configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale: 'ar' as const, dir: 'rtl' as const },
      auth: { me: me(permissions), status: 'signedIn' as const },
      ui: { theme: 'light' as const, sidebarOpen: false },
    },
  });

const renderWeaponLicences = (rows: SecurityWeaponLicenseDto[] = [WEAPON_LICENCE, UNNAMED]) => {
  const qc = client();
  qc.setQueryData(
    listKey('security', 'weaponLicenses', {
      page: 1,
      pageSize: 25,
      sortBy: 'expiresAt' as const,
      sortDir: 'asc' as const,
    }),
    { items: rows, meta: META } as Paginated<SecurityWeaponLicenseDto>,
  );
  qc.setQueryData(listKey('security', 'branchOptions'), BRANCHES);
  return renderToStaticMarkup(
    <Provider store={store(['weaponLicense.view'])}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/security/weapon-licenses']}>
          <SecurityWeaponLicensesPage />
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

const renderProfessionalLicences = (
  rows: SecurityProfessionalLicenceDto[] = [PROFESSIONAL_LICENCE],
) => {
  const qc = client();
  qc.setQueryData(
    listKey('security', 'professionalLicences', {
      page: 1,
      pageSize: 25,
      sortBy: 'expiresAt' as const,
      sortDir: 'asc' as const,
    }),
    {
      items: rows,
      meta: { ...META, totalItems: rows.length },
    } as Paginated<SecurityProfessionalLicenceDto>,
  );
  return renderToStaticMarkup(
    <Provider store={store(['professionalLicence.view'])}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/security/professional-licences']}>
          <SecurityProfessionalLicencesPage />
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

const ar = (key: string): string => translate('ar', key);

/**
 * `code` is the heading of the column IMMEDIATELY after the one headed `name`.
 *
 * One rule for every security register: a code inside the name's own cell, under it, or four
 * columns away each answers a different question. Exactly one `<th` opens between the two
 * headings — the code column's own.
 */
const headerFollows = (html: string, name: string, code: string): boolean => {
  const head = html.slice(html.indexOf('<thead'), html.indexOf('</thead>'));
  const nameAt = head.indexOf(name);
  const codeAt = head.indexOf(code);
  if (nameAt === -1 || codeAt === -1 || codeAt < nameAt) return false;
  return head.slice(nameAt, codeAt).split('<th').length - 1 === 1;
};

describe('«رخص السلاح»', () => {
  it('prints the licence number in its own column, after the holder’s code', () => {
    // «اهم حاجه ان اي حاجه محطوطه فالملف اللي هبعتو تكون موجوده علي سيستم» (2026-12-24): 200 of
    // the owner's 251 weapon rows carry one, and the register had nowhere to put them.
    const html = renderWeaponLicences();
    expect(
      headerFollows(
        html,
        ar('security.weaponLicenses.columns.code'),
        ar('security.weaponLicenses.columns.licenseNumber'),
      ),
    ).toBe(true);
    expect(html).toContain('493/2');
  });

  it('puts «الكود» in its own column immediately after «صاحب الرخصة»', () => {
    // It used to be the FIRST column, four away from the name it belongs to.
    const html = renderWeaponLicences();
    expect(
      headerFollows(
        html,
        ar('security.weaponLicenses.columns.holder'),
        ar('security.weaponLicenses.columns.code'),
      ),
    ).toBe(true);
    expect(html).toContain('9900001');
  });

  it('makes the holder’s name open their details, and leaves an unnamed row alone', () => {
    // «عاوز اعرض ليهم كل حاجتهم مش اسم بس او كود بس» (owner, 2026-12-28). A row HR cannot name has
    // nobody to open, so it stays plain text rather than becoming a button that leads nowhere.
    const html = renderWeaponLicences();
    expect(html).toMatch(/<button[^>]*>حامل تجريبي/u);
    expect(html).not.toMatch(/<button[^>]*>—/u);
  });

  it('keeps the code on a row whose holder HR can no longer name', () => {
    // The code is STORED on the licence and the name is resolved per page: that is what makes
    // this row still readable rather than a dash with an expiry date beside it.
    const html = renderWeaponLicences([UNNAMED]);
    expect(html).toContain('9900002');
    expect(html).not.toContain('حامل تجريبي');
  });
});

describe('«رخص مزاولة المهنة»', () => {
  it('prints the licence number in its own column, after the holder’s code', () => {
    // 772 of the owner's 774 practice rows carry one. A STRING: «605/1» is not a number.
    const html = renderProfessionalLicences();
    expect(
      headerFollows(
        html,
        ar('security.professionalLicences.columns.holderCode'),
        ar('security.professionalLicences.columns.licenceNumber'),
      ),
    ).toBe(true);
    expect(html).toContain('605/1');
  });

  it('puts the code in its own column immediately after «الموظف»', () => {
    // It used to sit UNDER the name in small grey type — a caption, not a field.
    const html = renderProfessionalLicences();
    expect(
      headerFollows(
        html,
        ar('security.professionalLicences.columns.holder'),
        ar('security.professionalLicences.columns.holderCode'),
      ),
    ).toBe(true);
    expect(html).toContain('9900001');
  });

  it('still names the holder on the row', () => {
    expect(renderProfessionalLicences()).toContain('حامل تجريبي');
  });

  it('writes the expiry as 31/01/2027', () => {
    // The owner read «312027/01/» off this column and answered, asked which shape he wanted,
    // `31/01/2027` (2026-12-28). Neither the stored `2027-01-31` nor the Arabic formatter's
    // string is that.
    const html = renderProfessionalLicences();
    expect(html).toContain('31/01/2027');
    expect(html).not.toContain('2027-01-31');
  });

  it('puts no direction mark in the expiry, which is what garbled it', () => {
    // THE BUG, pinned where it happened. `formatDate(…, 'ar')` is `31\u200F/01\u200F/2027`; those
    // marks tell the browser the separators run right to left, and the `dir="ltr"` span around
    // them renders «312027/01/». A date with no marks in it cannot be re-ordered by any cell.
    expect(renderProfessionalLicences()).not.toMatch(/[\u200e\u200f\u061c]/u);
    expect(renderWeaponLicences()).not.toMatch(/[\u200e\u200f\u061c]/u);
    expect(formatDate('2027-01-31', 'ar')).toMatch(/[\u200f]/u);
  });

  it('never clips the holder’s name to fit the column', () => {
    // «لا خلي الكلمه مفروده عادي متتضغطش العمود لا خليها تاخد مساحتها» (2026-12-13). The name
    // carried `truncate`, which ends a three-word name in «…» as soon as the board narrows.
    const html = renderProfessionalLicences();
    expect(html).toContain('حامل تجريبي');
    expect(html).not.toMatch(/<button[^>]*class="[^"]*truncate/u);
  });
});

describe('both registers write their dates the same way', () => {
  it('writes the weapon licence’s expiry in English too', () => {
    expect(renderWeaponLicences()).toContain('09/01/2027');
  });
});
