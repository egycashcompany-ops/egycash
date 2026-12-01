// «نموذج الأقارب» on a screen (SEC-2b), rendered over a seeded cache.
//
// §4.1 calls this the most data-protection-sensitive surface in the module, and the screen is
// where two of its five rules are either kept or quietly lost. Both are pinned here:
//
//   · A MASKED NUMBER IS READ-ONLY. The server hands «290*******4567» to a reader without
//     `licenceRelatives.viewSensitive`, and an enabled box over that value is a save that writes
//     asterisks over a real national ID. The box is disabled and says why;
//   · PRINTING DEMANDS THE SENSITIVE KEY, so the button is absent for a reader who could not read
//     the numbers on screen — otherwise the paper is the way around the mask.
//
// And two things the owner asked for: his thirteen blocks in his order, and «متوفى» available on
// every row, because «وكذا كتابة المتوفيين إن وجد» is his own instruction.
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type Locale, type MeDto, type SecurityLicenceRelativesDto } from '@ecms/contracts';
import { localeSlice } from '../../../store/localeSlice';
import { authSlice } from '../../../store/authSlice';
import { uiSlice } from '../../../store/uiSlice';
import { translate } from '../../../platform/localization/i18n';
import { detailKey } from '../../../shared/lib/query-keys';
import { SecurityRelativesPage } from './SecurityRelativesPage';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

const GUARD = '507f1f77bcf86cd799439011';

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

/** Synthetic fourteen-digit numbers, shaped like a card and nobody's. */
const BROTHER_ID = '29001011234567';
const MASKED_BROTHER = '290*******4567';

const dto = (over: Partial<SecurityLicenceRelativesDto> = {}): SecurityLicenceRelativesDto => ({
  id: 'r-1',
  employeeId: GUARD,
  licenceId: null,
  applicant: {
    employeeId: GUARD,
    code: '0100031',
    fullNameAr: 'محمود محمد محمود أحمد',
    birth: '1990-04-11 — الجيزة',
    job: 'فرد أمن',
    residence: 'المهندسين، الجيزة',
    currentResidence: 'بولاق الدكرور، الجيزة',
    maritalStatus: 'متزوج',
    nationalId: '29004111234567',
    nationalIdUnmasked: true,
  },
  form: {
    father: {
      name: 'محمد محمود أحمد علي',
      birth: '1958',
      job: null,
      residence: null,
      deceased: true,
    },
    mother: null,
    paternalGrandfather: null,
    maternalGrandfather: null,
    wife: null,
    children: [],
    brothers: [
      {
        name: 'أحمد محمد محمود أحمد',
        nationalId: BROTHER_ID,
        job: 'محاسب',
        residence: 'الدقي',
        deceased: false,
      },
    ],
    sisters: [],
    maternalAunts: [],
    paternalAunts: [],
    paternalUncles: [],
    maternalUncles: [],
  },
  nationalIdsUnmasked: true,
  createdAt: '2026-11-20T08:00:00.000Z',
  updatedAt: '2026-11-20T08:00:00.000Z',
  version: 1,
  ...over,
});

const render = ({
  permissions,
  data = dto(),
  employeeId = GUARD,
  locale = 'ar',
}: {
  permissions: string[];
  data?: SecurityLicenceRelativesDto | null;
  employeeId?: string | null;
  locale?: Locale;
}): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
      auth: { me: me(permissions), status: 'signedIn' as const },
      ui: { theme: 'dark' as const, sidebarOpen: false },
    },
  });
  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false, retryOnMount: false, staleTime: Infinity, refetchOnMount: false },
    },
  });
  if (employeeId !== null && data !== null) {
    qc.setQueryData(detailKey('security', 'licenceRelatives', employeeId), data);
  }
  const url =
    employeeId === null
      ? '/security/licence-relatives'
      : `/security/licence-relatives?employeeId=${employeeId}`;
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[url]}>
          <SecurityRelativesPage />
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

const ar = (key: string, params?: Record<string, string | number>): string =>
  translate('ar', key, params);

const VIEW = 'licenceRelatives.view';
const EDIT = 'licenceRelatives.edit';
const SENSITIVE = 'licenceRelatives.viewSensitive';

describe('his thirteen blocks', () => {
  it('runs them in HIS order — the aunts between the sisters and the uncles', () => {
    const html = render({ permissions: [VIEW, EDIT, SENSITIVE] });
    const order = [
      ar('security.relatives.father'),
      ar('security.relatives.mother'),
      ar('security.relatives.paternalGrandfather'),
      ar('security.relatives.maternalGrandfather'),
      ar('security.relatives.wife'),
      ar('security.relatives.children'),
      ar('security.relatives.brothers'),
      ar('security.relatives.sisters'),
      ar('security.relatives.maternalAunts'),
      ar('security.relatives.paternalAunts'),
      ar('security.relatives.paternalUncles'),
      ar('security.relatives.maternalUncles'),
    ];
    const positions = order.map((heading) => html.indexOf(`>${heading}<`));
    expect(
      positions.every((at) => at >= 0),
      order.join(' / '),
    ).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  it('carries his own note where the clerk filling it can read it', () => {
    const html = render({ permissions: [VIEW] });
    expect(html).toContain('data-form-note');
    expect(html).toContain(ar('security.relatives.note'));
  });

  it('offers «متوفى» on a row, and shows the one already marked', () => {
    const html = render({ permissions: [VIEW, EDIT, SENSITIVE] });
    expect(html).toContain(ar('security.relatives.deceased'));
    expect(html).toContain('محمد محمود أحمد علي');
  });

  it('counts the relatives named', () => {
    // The father and one brother — two.
    const html = render({ permissions: [VIEW] });
    expect(html).toContain('data-named-count');
    expect(html).toContain(ar('security.relatives.named', { count: 2 }));
  });
});

describe('the applicant’s own row is HR’s', () => {
  it('shows his seven cells and says they are changed in HR', () => {
    const html = render({ permissions: [VIEW] });
    expect(html).toContain('data-applicant-row');
    for (const value of [
      'محمود محمد محمود أحمد',
      '1990-04-11 — الجيزة',
      'فرد أمن',
      'المهندسين، الجيزة',
      'بولاق الدكرور، الجيزة',
      'متزوج',
    ]) {
      expect(html, value).toContain(value);
    }
    expect(html).toContain(ar('security.relatives.applicantIsHr'));
  });

  it('offers no box for any of them — a typed ID here would disagree with the record', () => {
    const html = render({ permissions: [VIEW, EDIT, SENSITIVE] });
    const start = html.indexOf('data-applicant-row');
    const row = html.slice(start, html.indexOf('</section>', start));
    expect(row).not.toContain('<input');
  });
});

describe('a masked reader', () => {
  it('is handed the mask, in a box they cannot type into', () => {
    const html = render({
      permissions: [VIEW, EDIT],
      data: dto({
        nationalIdsUnmasked: false,
        form: {
          ...dto().form,
          brothers: [
            {
              name: 'أحمد محمد محمود أحمد',
              nationalId: MASKED_BROTHER,
              job: 'محاسب',
              residence: 'الدقي',
              deceased: false,
            },
          ],
        },
      }),
    });
    expect(html).toContain(MASKED_BROTHER);
    expect(html).not.toContain(BROTHER_ID);
    // The box over a masked value is disabled — otherwise a save writes asterisks over a number.
    const box = html.slice(html.indexOf(MASKED_BROTHER) - 400, html.indexOf(MASKED_BROTHER) + 80);
    expect(box).toContain('disabled');
    expect(html).toContain(ar('security.relatives.maskedHint'));
  });

  it('is told the numbers are hidden, rather than left to wonder', () => {
    const html = render({ permissions: [VIEW, EDIT] });
    expect(html).toContain('data-masked-notice');
    expect(html).toContain(ar('security.relatives.maskedNotice'));
  });

  it('is offered NO print button — the paper would carry what the screen hid', () => {
    const html = render({ permissions: [VIEW, EDIT] });
    expect(html).not.toContain('data-print-relatives');
  });
});

describe('a reader who holds the sensitive key', () => {
  it('sees the numbers in full, in a box they may correct', () => {
    const html = render({ permissions: [VIEW, EDIT, SENSITIVE] });
    expect(html).toContain(BROTHER_ID);
    expect(html).not.toContain('data-masked-notice');
  });

  it('is offered the print button', () => {
    const html = render({ permissions: [VIEW, EDIT, SENSITIVE] });
    expect(html).toContain('data-print-relatives');
    expect(html).toContain(ar('security.relatives.print'));
  });
});

describe('by grant', () => {
  it('offers no save and no «أضف» to a reader who holds only `view`', () => {
    const html = render({ permissions: [VIEW, SENSITIVE] });
    expect(html).not.toContain('data-save-relatives');
    expect(html).not.toContain('data-add-row');
  });

  it('offers both to a holder of `edit`', () => {
    const html = render({ permissions: [VIEW, EDIT] });
    expect(html).toContain('data-save-relatives');
    expect(html).toContain('data-add-row');
  });
});

describe('the subject', () => {
  it('asks whose form to open when the URL names nobody', () => {
    const html = render({ permissions: [VIEW], employeeId: null });
    expect(html).toContain('data-employee-picker');
    expect(html).toContain(ar('security.relatives.pickSomebody'));
  });

  it('opens the named person’s form, with a way back to the picker', () => {
    const html = render({ permissions: [VIEW] });
    expect(html).not.toContain('data-employee-picker');
    expect(html).toContain('data-change-employee');
  });
});
