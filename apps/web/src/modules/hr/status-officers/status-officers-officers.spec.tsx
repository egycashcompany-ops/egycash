// What the «المسؤولون» picker SAYS beside each chosen officer (design §4.9): their job title, after
// the name; green «لديه حساب مفعل» for one who can sign in now, red «ليس لديه حساب مفعل» for one who
// cannot yet, and «ليس على رأس العمل» — no account badge — for one who has stopped serving since.
//
// No DOM here, as in every web spec: the editor is rendered with `renderToStaticMarkup`, and each
// chip is read from its name to its remove button. Nothing can be typed, so for the results what was
// typed is seeded, as `reference-picker.spec.tsx` does: React's `useState` starts an empty string as
// `state.typed` (the picker's one state is its search), and the results are put in the query cache.
import { describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type Locale, type StatusOfficerOfficerDto } from '@ecms/contracts';
import { localeSlice } from '../../../store/localeSlice';
import { authSlice } from '../../../store/authSlice';
import { uiSlice } from '../../../store/uiSlice';
import { statusOfficerKeys } from './api/status-officer-api';
import { GroupEditor, emptyDraft, type GroupDraft } from './components/GroupEditor';
import { OfficersPicker } from './components/PeoplePicker';

const state = vi.hoisted(() => ({ typed: '' }));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    useState: (initial: unknown) => actual.useState(initial === '' ? state.typed : initial),
  };
});

const officer = (over: Partial<StatusOfficerOfficerDto>): StatusOfficerOfficerDto => ({
  employeeId: 'e-0',
  code: 'E-0000',
  name: { ar: 'م', en: 'M' },
  jobTitle: null,
  hasActiveAccount: true,
  isServing: true,
  ...over,
});

const draft: GroupDraft = {
  ...emptyDraft(),
  officers: [
    officer({
      employeeId: 'e-1',
      code: 'E-0001',
      name: { ar: 'منى حسن', en: 'Mona Hassan' },
      jobTitle: { ar: 'مديرة فرع', en: 'Branch manager' },
    }),
    officer({
      employeeId: 'e-2',
      code: 'E-0002',
      name: { ar: 'كريم سعد', en: 'Karim Saad' },
      // No English on file: the Arabic is shown in both languages.
      jobTitle: { ar: 'أمين خزينة', en: '' },
      hasActiveAccount: false,
    }),
    // No job title on file: nothing is written for it.
    officer({
      employeeId: 'e-3',
      code: 'E-0003',
      name: { ar: 'هالة نبيل', en: 'Hala Nabil' },
      isServing: false,
    }),
  ],
};

const render = (locale: Locale): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
      auth: { me: null, status: 'signedOut' as const },
      ui: { theme: 'light' as const, sidebarOpen: false },
    },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/hr-settings/status-officers']}>
          <GroupEditor
            draft={draft}
            options={{ branches: [], departments: [], sections: [], jobTitles: [] }}
            onChange={() => undefined}
          />
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

/** One chosen officer's chip, from their name to its remove button. */
const chipOf = (markup: string, name: string): string => {
  const start = markup.indexOf(`<span>${name}</span>`);
  expect(start, name).toBeGreaterThanOrEqual(0);
  return markup.slice(start, markup.indexOf('<button', start));
};

describe('the officers picker’s chips', () => {
  const markup = render('ar');

  it('marks one who can sign in green', () => {
    const chip = chipOf(markup, 'منى حسن');
    expect(chip).toContain('لديه حساب مفعل');
    expect(chip).not.toContain('ليس لديه حساب مفعل');
    expect(chip).toContain('bg-emerald-100');
  });

  it('marks one with no active account red', () => {
    const chip = chipOf(markup, 'كريم سعد');
    expect(chip).toContain('ليس لديه حساب مفعل');
    expect(chip).toContain('bg-red-100');
  });

  it('marks one who has stopped serving as such, with no account badge', () => {
    const chip = chipOf(markup, 'هالة نبيل');
    expect(chip).toContain('ليس على رأس العمل');
    expect(chip).not.toContain('حساب مفعل');
  });

  it('writes the employee code left to right beside the name', () => {
    expect(chipOf(markup, 'منى حسن')).toContain('dir="ltr">E-0001</span>');
  });

  it('writes the job title after the name, before the code, in the chip’s quieter tone', () => {
    const chip = chipOf(markup, 'منى حسن');
    expect(chip).toContain(
      '<span class="text-xs text-brand-700/80 dark:text-brand-300/80">مديرة فرع</span>',
    );
    expect(chip.indexOf('مديرة فرع')).toBeLessThan(chip.indexOf('E-0001'));
  });

  it('writes nothing for a job title that is not on file', () => {
    const chip = chipOf(markup, 'هالة نبيل');
    expect(chip).not.toContain('<span class="text-xs text-brand-700/80 dark:text-brand-300/80">');
  });

  it('reads in English too', () => {
    const english = render('en');
    expect(chipOf(english, 'Mona Hassan')).toContain('Has an active account');
    expect(chipOf(english, 'Mona Hassan')).toContain('>Branch manager</span>');
    expect(chipOf(english, 'Karim Saad')).toContain('No active account');
    // A title with no English is written in Arabic rather than left blank.
    expect(chipOf(english, 'Karim Saad')).toContain('>أمين خزينة</span>');
    expect(chipOf(english, 'Hala Nabil')).toContain('Not in service');
  });
});

describe('the officers picker’s results', () => {
  const RESULTS = [
    ...draft.officers.slice(0, 2),
    officer({ employeeId: 'e-4', code: 'E-0004', name: { ar: 'سامي فؤاد', en: 'Sami Fouad' } }),
  ];
  const rows = (locale: Locale): string => {
    const store = configureStore({
      reducer: { locale: localeSlice.reducer },
      preloadedState: {
        locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
      },
    });
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnMount: false } },
    });
    qc.setQueryData(statusOfficerKeys.officers('م'), {
      items: RESULTS,
      meta: { page: 1, pageSize: 20, totalItems: RESULTS.length, totalPages: 1 },
    });
    state.typed = 'م';
    try {
      return renderToStaticMarkup(
        <Provider store={store}>
          <QueryClientProvider client={qc}>
            <OfficersPicker value={[]} onChange={() => undefined} emptyText="—" max={20} />
          </QueryClientProvider>
        </Provider>,
      );
    } finally {
      state.typed = '';
    }
  };

  it('writes the job title as a second line under the name and its badge', () => {
    expect(rows('ar')).toMatch(
      /<span class="flex min-w-0 flex-col gap-0\.5"><span class="flex items-center gap-2"><span>منى حسن<\/span><span[^>]*>لديه حساب مفعل<\/span><\/span><span class="text-xs text-slate-500 dark:text-slate-400">مديرة فرع<\/span><\/span>/u,
    );
  });

  it('keeps the code at the far end of the row, after the title', () => {
    const markup = rows('ar');
    const row = markup.slice(markup.indexOf('<span>منى حسن</span>'));
    expect(row.indexOf('مديرة فرع')).toBeGreaterThan(0);
    expect(row.indexOf('مديرة فرع')).toBeLessThan(row.indexOf('dir="ltr">E-0001</span>'));
    expect(row.indexOf('dir="ltr">E-0001</span>')).toBeLessThan(row.indexOf('</button>'));
  });

  it('writes no second line for an officer with no title on file', () => {
    expect(rows('ar')).toMatch(
      /<span class="flex min-w-0 flex-col gap-0\.5"><span class="flex items-center gap-2"><span>سامي فؤاد<\/span><span[^>]*>لديه حساب مفعل<\/span><\/span><\/span>/u,
    );
  });

  it('writes the English title in English, and the Arabic where there is no English', () => {
    const english = rows('en');
    expect(english).toContain(
      '<span class="text-xs text-slate-500 dark:text-slate-400">Branch manager</span>',
    );
    expect(english).toContain(
      '<span class="text-xs text-slate-500 dark:text-slate-400">أمين خزينة</span>',
    );
  });
});
