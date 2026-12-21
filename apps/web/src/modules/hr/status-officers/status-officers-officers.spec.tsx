// What the «المسؤولون» picker SAYS beside each chosen officer (design §4.9): their job title, after
// the name; green «لديه حساب مفعل» for one who can sign in now, red «ليس لديه حساب مفعل» for one who
// cannot yet, and «ليس على رأس العمل» — no account badge — for one who has stopped serving since.
// The managers picker and the include/exclude employees picker write each person's job title the
// same way — «عايز أزود المسمي الوظيفى لكل أسم بيظهر»: after the name on a chip, a second line under
// it on a result row — and `personLabel` writes a name as a sentence lists it, «الاسم (المسمى)».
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
import { QueryClient, QueryClientProvider, type QueryKey } from '@tanstack/react-query';
import {
  type Locale,
  type StatusOfficerNamedEmployeeDto,
  type StatusOfficerOfficerDto,
  type StatusOfficerPersonDto,
} from '@ecms/contracts';
import { localeSlice } from '../../../store/localeSlice';
import { authSlice } from '../../../store/authSlice';
import { uiSlice } from '../../../store/uiSlice';
import { statusOfficerKeys } from './api/status-officer-api';
import { GroupEditor, emptyDraft, type GroupDraft } from './components/GroupEditor';
import {
  EmployeesPicker,
  OfficersPicker,
  PeoplePicker,
  jobTitleName,
  personLabel,
} from './components/PeoplePicker';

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

const person = (over: Partial<StatusOfficerPersonDto>): StatusOfficerPersonDto => ({
  userId: 'u-0',
  name: { ar: 'م', en: 'M' },
  username: null,
  jobTitle: null,
  isActive: true,
  ...over,
});

const employee = (over: Partial<StatusOfficerNamedEmployeeDto>): StatusOfficerNamedEmployeeDto => ({
  id: 'n-0',
  code: 'E-0000',
  name: { ar: 'م', en: 'M' },
  jobTitle: null,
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
            options={{
              branches: [],
              departments: [],
              sections: [],
              jobTitles: [],
              jobHoldings: [],
            }}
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

/**
 * One picker on its own. With `typed`, its search box starts holding `typed.term` and the results
 * are seeded under `typed.key`, so the rows are written; without, only its chips are.
 */
const renderPicker = (
  picker: JSX.Element,
  locale: Locale,
  typed?: { term: string; key: QueryKey; items: readonly unknown[] },
): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
    },
  });
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnMount: false } },
  });
  if (typed !== undefined) {
    qc.setQueryData(typed.key, {
      items: typed.items,
      meta: { page: 1, pageSize: 20, totalItems: typed.items.length, totalPages: 1 },
    });
    state.typed = typed.term;
  }
  try {
    return renderToStaticMarkup(
      <Provider store={store}>
        <QueryClientProvider client={qc}>{picker}</QueryClientProvider>
      </Provider>,
    );
  } finally {
    state.typed = '';
  }
};

/** A result row's name block: the name line, then the title line when there is one. */
const NAME_BLOCK =
  '<span class="flex min-w-0 flex-col gap-0.5"><span class="flex items-center gap-2">';
const ROW_TITLE = (title: string): string =>
  `<span class="text-xs text-slate-500 dark:text-slate-400">${title}</span>`;
const CHIP_TITLE = (title: string): string =>
  `<span class="text-xs text-brand-700/80 dark:text-brand-300/80">${title}</span>`;
/** How a chip opens: its first `length` characters, to compare with what it should open with. */
const opening = (chip: string, expected: string): string => chip.slice(0, expected.length);

describe('the officers picker’s results', () => {
  const RESULTS = [
    ...draft.officers.slice(0, 2),
    officer({ employeeId: 'e-4', code: 'E-0004', name: { ar: 'سامي فؤاد', en: 'Sami Fouad' } }),
  ];
  const rows = (locale: Locale): string =>
    renderPicker(
      <OfficersPicker value={[]} onChange={() => undefined} emptyText="—" max={20} />,
      locale,
      { term: 'م', key: statusOfficerKeys.officers('م'), items: RESULTS },
    );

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

// ── A person's job title, as a sentence lists it ────────────────────────────

describe('jobTitleName and personLabel', () => {
  const titled = employee({
    name: { ar: 'منى حسن', en: 'Mona Hassan' },
    jobTitle: { ar: 'مديرة فرع', en: 'Branch manager' },
  });
  const arabicOnly = person({
    name: { ar: 'كريم سعد', en: 'Karim Saad' },
    jobTitle: { ar: 'أمين خزينة', en: '' },
  });
  const untitled = officer({ name: { ar: 'هالة نبيل', en: 'Hala Nabil' } });

  it('writes a titled person as «الاسم (المسمى)»', () => {
    expect(jobTitleName(titled, 'ar')).toBe('مديرة فرع');
    expect(personLabel(titled, 'ar')).toBe('منى حسن (مديرة فرع)');
  });

  it('writes the name alone for one with no title on file', () => {
    expect(jobTitleName(untitled, 'ar')).toBeNull();
    expect(personLabel(untitled, 'ar')).toBe('هالة نبيل');
    expect(personLabel(untitled, 'en')).toBe('Hala Nabil');
  });

  it('writes the English title for an English reader', () => {
    expect(jobTitleName(titled, 'en')).toBe('Branch manager');
    expect(personLabel(titled, 'en')).toBe('Mona Hassan (Branch manager)');
  });

  it('writes the Arabic title where the English is blank, rather than empty brackets', () => {
    expect(jobTitleName(arabicOnly, 'en')).toBe('أمين خزينة');
    expect(personLabel(arabicOnly, 'en')).toBe('Karim Saad (أمين خزينة)');
    expect(
      personLabel(person({ ...arabicOnly, jobTitle: { ar: 'أمين خزينة', en: '  ' } }), 'en'),
    ).toBe('Karim Saad (أمين خزينة)');
  });
});

// ── The managers picker ─────────────────────────────────────────────────────

describe('the managers picker', () => {
  const MANAGERS = [
    person({
      userId: 'u-1',
      name: { ar: 'عادل منصور', en: 'Adel Mansour' },
      username: 'adel.m',
      jobTitle: { ar: 'مدير إدارة', en: 'Department manager' },
    }),
    // No English on file, and suspended since chosen.
    person({
      userId: 'u-2',
      name: { ar: 'ليلى فهمي', en: 'Laila Fahmy' },
      username: 'laila.f',
      jobTitle: { ar: 'رئيسة قسم', en: '' },
      isActive: false,
    }),
    // Linked to no employee file: no title.
    person({ userId: 'u-3', name: { ar: 'طارق زكي', en: 'Tarek Zaki' }, username: 'tarek.z' }),
  ];
  const chips = (locale: Locale): string =>
    renderPicker(
      <PeoplePicker value={MANAGERS} onChange={() => undefined} emptyText="—" max={20} />,
      locale,
    );
  const rows = (locale: Locale): string =>
    renderPicker(
      <PeoplePicker value={[]} onChange={() => undefined} emptyText="—" max={20} />,
      locale,
      { term: 'ع', key: statusOfficerKeys.people('ع'), items: MANAGERS },
    );

  it('writes the job title on a chip right after the name, in the chip’s quieter tone', () => {
    const expected = `<span>عادل منصور</span>${CHIP_TITLE('مدير إدارة')}`;
    expect(opening(chipOf(chips('ar'), 'عادل منصور'), expected)).toBe(expected);
  });

  it('writes the title before the «suspended» mark of a login suspended since', () => {
    const chip = chipOf(chips('ar'), 'ليلى فهمي');
    expect(chip).toContain(CHIP_TITLE('رئيسة قسم'));
    expect(chip.indexOf('رئيسة قسم')).toBeLessThan(chip.indexOf('حساب موقوف'));
  });

  it('writes no title on the chip of a manager with none on file', () => {
    const chip = chipOf(chips('ar'), 'طارق زكي');
    expect(chip).not.toContain('<span class="text-xs text-brand-700/80 dark:text-brand-300/80">');
  });

  it('writes the English title on a chip in English, and the Arabic where there is no English', () => {
    const english = chips('en');
    expect(chipOf(english, 'Adel Mansour')).toContain(CHIP_TITLE('Department manager'));
    expect(chipOf(english, 'Laila Fahmy')).toContain(CHIP_TITLE('رئيسة قسم'));
  });

  it('writes the job title as a second line under the name on a result row', () => {
    expect(rows('ar')).toContain(
      `${NAME_BLOCK}<span>عادل منصور</span></span>${ROW_TITLE('مدير إدارة')}</span>`,
    );
  });

  it('keeps the username at the far end of the row, after the title', () => {
    const markup = rows('ar');
    const row = markup.slice(markup.indexOf('<span>عادل منصور</span>'));
    expect(row.indexOf('مدير إدارة')).toBeGreaterThan(0);
    expect(row.indexOf('مدير إدارة')).toBeLessThan(row.indexOf('dir="ltr">adel.m</span>'));
    expect(row.indexOf('dir="ltr">adel.m</span>')).toBeLessThan(row.indexOf('</button>'));
  });

  it('writes no second line for a manager with no title on file', () => {
    expect(rows('ar')).toContain(`${NAME_BLOCK}<span>طارق زكي</span></span></span>`);
  });

  it('writes the English title on a row in English, and the Arabic where there is no English', () => {
    const english = rows('en');
    expect(english).toContain(
      `${NAME_BLOCK}<span>Adel Mansour</span></span>${ROW_TITLE('Department manager')}</span>`,
    );
    expect(english).toContain(
      `${NAME_BLOCK}<span>Laila Fahmy</span></span>${ROW_TITLE('رئيسة قسم')}</span>`,
    );
  });
});

// ── The include / exclude employees picker ──────────────────────────────────

describe('the employees picker', () => {
  const EMPLOYEES = [
    employee({
      id: 'n-1',
      code: 'E-0101',
      name: { ar: 'نادية سمير', en: 'Nadia Samir' },
      jobTitle: { ar: 'محاسبة', en: 'Accountant' },
    }),
    // No English on file.
    employee({
      id: 'n-2',
      code: 'E-0102',
      name: { ar: 'يوسف كامل', en: 'Youssef Kamel' },
      jobTitle: { ar: 'سائق', en: '' },
    }),
    // No title on file.
    employee({ id: 'n-3', code: 'E-0103', name: { ar: 'رنا عادل', en: 'Rana Adel' } }),
  ];
  const chips = (locale: Locale): string =>
    renderPicker(
      <EmployeesPicker value={EMPLOYEES} onChange={() => undefined} emptyText="—" max={20} />,
      locale,
    );
  const rows = (locale: Locale): string =>
    renderPicker(
      <EmployeesPicker value={[]} onChange={() => undefined} emptyText="—" max={20} />,
      locale,
      { term: 'ن', key: statusOfficerKeys.employees('ن'), items: EMPLOYEES },
    );

  it('writes the job title on a chip after the name and before the code', () => {
    const chip = chipOf(chips('ar'), 'نادية سمير');
    const expected = `<span>نادية سمير</span>${CHIP_TITLE('محاسبة')}`;
    expect(opening(chip, expected)).toBe(expected);
    expect(chip.indexOf('محاسبة')).toBeLessThan(chip.indexOf('dir="ltr">E-0101</span>'));
  });

  it('writes no title on the chip of an employee with none on file, the code right after the name', () => {
    const chip = chipOf(chips('ar'), 'رنا عادل');
    expect(chip).not.toContain('<span class="text-xs text-brand-700/80 dark:text-brand-300/80">');
    expect(chip).toMatch(
      /^<span>رنا عادل<\/span><span class="font-mono[^"]*" dir="ltr">E-0103<\/span>/u,
    );
  });

  it('writes the English title on a chip in English, and the Arabic where there is no English', () => {
    const english = chips('en');
    expect(chipOf(english, 'Nadia Samir')).toContain(CHIP_TITLE('Accountant'));
    expect(chipOf(english, 'Youssef Kamel')).toContain(CHIP_TITLE('سائق'));
  });

  it('writes the job title as a second line under the name on a result row', () => {
    expect(rows('ar')).toContain(
      `${NAME_BLOCK}<span>نادية سمير</span></span>${ROW_TITLE('محاسبة')}</span>`,
    );
  });

  it('keeps the code at the far end of the row, after the title', () => {
    const markup = rows('ar');
    const row = markup.slice(markup.indexOf('<span>نادية سمير</span>'));
    expect(row.indexOf('محاسبة')).toBeGreaterThan(0);
    expect(row.indexOf('محاسبة')).toBeLessThan(row.indexOf('dir="ltr">E-0101</span>'));
    expect(row.indexOf('dir="ltr">E-0101</span>')).toBeLessThan(row.indexOf('</button>'));
  });

  it('writes no second line for an employee with no title on file', () => {
    expect(rows('ar')).toContain(`${NAME_BLOCK}<span>رنا عادل</span></span></span>`);
  });

  it('writes the English title on a row in English, and the Arabic where there is no English', () => {
    const english = rows('en');
    expect(english).toContain(
      `${NAME_BLOCK}<span>Nadia Samir</span></span>${ROW_TITLE('Accountant')}</span>`,
    );
    expect(english).toContain(
      `${NAME_BLOCK}<span>Youssef Kamel</span></span>${ROW_TITLE('سائق')}</span>`,
    );
  });
});
