// What the group editor SAYS of its people (design §4.9; reporting lines design §4.7).
//
// The officers are job titles, each with who holds it now, where they work, and whether they can sign
// in: green «لديه حساب مفعل», red «ليس لديه حساب مفعل», or «ليس على رأس العمل»; a title nobody holds says
// so in amber. The people named one by one before there were titles stay below them, marked the same,
// each with a ✕ and no way to add another. The managers picker and the include/exclude employees picker
// write each person's job title — «عايز أزود المسمي الوظيفى لكل أسم بيظهر»: after the name on a chip, a
// second line under it on a result row — and `personLabel` writes a name as a sentence lists it,
// «الاسم (المسمى)».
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
  type StatusOfficerJobTitleDto,
  type StatusOfficerNamedEmployeeDto,
  type StatusOfficerOfficerDto,
  type StatusOfficerPersonDto,
} from '@ecms/contracts';
import { localeSlice } from '../../../store/localeSlice';
import { authSlice } from '../../../store/authSlice';
import { uiSlice } from '../../../store/uiSlice';
import { statusOfficerKeys } from './api/status-officer-api';
import {
  GroupEditor,
  draftFrom,
  draftIsComplete,
  emptyDraft,
  type GroupDraft,
  type GroupFieldErrors,
} from './components/GroupEditor';
import { titlesPicked } from './components/OfficerTitles';
import {
  EmployeesPicker,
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

const render = (locale: Locale, shown: GroupDraft = draft, errors?: GroupFieldErrors): string => {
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
            draft={shown}
            errors={errors}
            options={{
              branches: [],
              departments: [],
              sections: [],
              jobTitles: [],
              jobHoldings: [],
              officerTitles: [],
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

// ── The officers, as job titles ─────────────────────────────────────────────

const title = (over: Partial<StatusOfficerJobTitleDto>): StatusOfficerJobTitleDto => ({
  jobTitleId: 't-0',
  name: { ar: 'مسمى', en: 'Title' },
  isActive: true,
  holderCount: 0,
  ableCount: 0,
  holders: [],
  ...over,
});
const holder = (
  over: Partial<StatusOfficerJobTitleDto['holders'][number]>,
): StatusOfficerJobTitleDto['holders'][number] => ({
  employeeId: 'h-0',
  name: { ar: 'م', en: 'م' },
  branch: { ar: 'القاهرة', en: 'Cairo' },
  hasActiveAccount: true,
  isServing: true,
  ...over,
});
const SUPERVISOR = title({
  jobTitleId: 't-1',
  name: { ar: 'مشرف وردية', en: 'Shift supervisor' },
  holderCount: 7,
  ableCount: 1,
  holders: [
    holder({ employeeId: 'h-1', name: { ar: 'منى حسن', en: 'منى حسن' } }),
    holder({
      employeeId: 'h-2',
      name: { ar: 'كريم سعد', en: 'كريم سعد' },
      branch: { ar: 'طنطا', en: 'Tanta' },
      hasActiveAccount: false,
    }),
    holder({ employeeId: 'h-3', name: { ar: 'هالة نبيل', en: 'هالة نبيل' }, isServing: false }),
  ],
});
const VACANT = title({ jobTitleId: 't-2', name: { ar: 'مشرف ليلي', en: 'Night supervisor' } });
const STOPPED = title({
  jobTitleId: 't-3',
  name: { ar: 'رئيس قسم', en: 'Head of section' },
  isActive: false,
});

describe('the officers, as job titles', () => {
  const titled: GroupDraft = { ...emptyDraft(), officerTitles: [SUPERVISOR, VACANT, STOPPED] };
  const markup = render('ar', titled);
  /** One holder's line, from their name to its end. */
  const lineOf = (name: string): string => {
    const start = markup.indexOf(name);
    expect(start, name).toBeGreaterThanOrEqual(0);
    return markup.slice(start, markup.indexOf('</li>', start));
  };

  it('says who holds a title, in which branch, and whether they can act', () => {
    expect(lineOf('منى حسن')).toMatch(/^منى حسن — القاهرة<\/span><span[^>]*>لديه حساب مفعل</u);
    expect(lineOf('كريم سعد')).toMatch(/^كريم سعد — طنطا<\/span><span[^>]*>ليس لديه حساب مفعل</u);
    // Suspended or gone, whatever their account.
    expect(lineOf('هالة نبيل')).toContain('ليس على رأس العمل');
    expect(lineOf('هالة نبيل')).not.toContain('حساب مفعل');
  });

  it('counts the holders it does not name', () => {
    expect(markup).toContain('>وغيرهم 4<');
  });

  it('says in amber that nobody holds a title, and marks a stopped one', () => {
    expect(markup.split('لا يشغل أحد هذا المسمى الآن')).toHaveLength(3); // the vacant and the stopped
    expect(markup).toMatch(/text-amber-700[^>]*>لا يشغل أحد هذا المسمى الآن/u);
    expect(markup).toMatch(/رئيس قسم<span[^>]*>موقوف</u);
    expect(markup).not.toMatch(/مشرف وردية<span/u);
  });

  it('gives each a ✕ of its own, and no search for a person', () => {
    expect(markup).toContain('aria-label="إزالة — مشرف وردية"');
    expect(markup).not.toContain('اختيروا بالاسم من قبل');
  });

  it('keeps a stopped title through a pick, and refuses one past the limit', () => {
    const next = titlesPicked(['t-3', 't-1'], [SUPERVISOR, VACANT], [STOPPED], 2);
    expect(next?.map((entry) => entry.jobTitleId)).toEqual(['t-3', 't-1']);
    expect(titlesPicked(['t-3', 't-1', 't-2'], [SUPERVISOR, VACANT], [STOPPED], 2)).toBeNull();
  });
});

describe('«تشمل طلبات الإجازة»', () => {
  const ticked = (shown: GroupDraft): boolean =>
    /<input type="checkbox"[^>]*checked=""[^>]*\/>تشمل طلبات الإجازة/u.test(render('ar', shown));

  it('starts ticked on a new group, and as it was saved on another', () => {
    expect(ticked(emptyDraft())).toBe(true);
    expect(ticked({ ...emptyDraft(), coversLeave: false })).toBe(false);
  });

  it('says on the tick itself that the reader may not take the leave', () => {
    const refusal = 'أنت من مسؤولي هذه المجموعة';
    const refused = render('ar', draft, { coversLeave: refusal });
    expect(refused.indexOf(refusal)).toBeGreaterThan(refused.indexOf('تشمل طلبات الإجازة'));
  });
});

describe('a group that can be saved', () => {
  const covering = { ...emptyDraft(), name: 'مجموعة', branchIds: ['b-1'] };
  it('has a job title, or one of the people named before', () => {
    expect(draftIsComplete(covering)).toBe(false);
    expect(draftIsComplete({ ...covering, officerTitles: [SUPERVISOR] })).toBe(true);
    expect(draftIsComplete({ ...covering, officers: draft.officers })).toBe(true);
  });

  it('opens with what is saved, the leave included', () => {
    const saved = {
      name: 'مجموعة',
      officerJobTitles: [SUPERVISOR],
      officers: draft.officers,
      coversLeave: false,
      filter: {
        branchIds: ['b-1'],
        departmentIds: [],
        sectionIds: [],
        jobTitleIds: [],
        managerIds: [],
      },
      managers: [],
      includeEmployees: [],
      excludeEmployees: [],
      isActive: true,
    } as unknown as Parameters<typeof draftFrom>[0];
    expect(draftFrom(saved)).toMatchObject({
      officerTitles: [SUPERVISOR],
      officers: draft.officers,
      coversLeave: false,
    });
  });
});

// ── The people named one by one before ──────────────────────────────────────

describe('the officers named before there were titles', () => {
  const markup = render('ar');

  it('stand under a heading of their own, with no way to add another', () => {
    expect(markup).toContain('اختيروا بالاسم من قبل');
    expect(markup).toContain('aria-label="إزالة — منى حسن"');
    // The search boxes are the managers', the added employees' and the excluded ones'.
    expect(markup.split('type="search"').length - 1).toBe(3);
  });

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

/** A result row's name block: the name, then the title under it when there is one. */
const NAME_BLOCK = '<span class="flex min-w-0 flex-col gap-0.5">';
const ROW_TITLE = (title: string): string =>
  `<span class="text-xs text-slate-500 dark:text-slate-400">${title}</span>`;
const CHIP_TITLE = (title: string): string =>
  `<span class="text-xs text-brand-700/80 dark:text-brand-300/80">${title}</span>`;
/** How a chip opens: its first `length` characters, to compare with what it should open with. */
const opening = (chip: string, expected: string): string => chip.slice(0, expected.length);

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
      `${NAME_BLOCK}<span>عادل منصور</span>${ROW_TITLE('مدير إدارة')}</span>`,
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
    expect(rows('ar')).toContain(`${NAME_BLOCK}<span>طارق زكي</span></span>`);
  });

  it('writes the English title on a row in English, and the Arabic where there is no English', () => {
    const english = rows('en');
    expect(english).toContain(
      `${NAME_BLOCK}<span>Adel Mansour</span>${ROW_TITLE('Department manager')}</span>`,
    );
    expect(english).toContain(
      `${NAME_BLOCK}<span>Laila Fahmy</span>${ROW_TITLE('رئيسة قسم')}</span>`,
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
      `${NAME_BLOCK}<span>نادية سمير</span>${ROW_TITLE('محاسبة')}</span>`,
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
    expect(rows('ar')).toContain(`${NAME_BLOCK}<span>رنا عادل</span></span>`);
  });

  it('writes the English title on a row in English, and the Arabic where there is no English', () => {
    const english = rows('en');
    expect(english).toContain(
      `${NAME_BLOCK}<span>Nadia Samir</span>${ROW_TITLE('Accountant')}</span>`,
    );
    expect(english).toContain(`${NAME_BLOCK}<span>Youssef Kamel</span>${ROW_TITLE('سائق')}</span>`);
  });
});
