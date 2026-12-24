// What a group's card and the editor's preview SAY of their counts (design §4.8, §4.9).
//
// No DOM here, as in every web spec: the group list is seeded into a real QueryClient and the page
// is rendered once with `renderToStaticMarkup`. The card's count line always says the member count
// (a group that selects nobody must be seen, so a zero has words of its own), adds the unsettled days
// and the members with no working hours only when the figure is above zero (a stopped group has
// none counted), and words each in the form Arabic gives that number — «يوم واحد · يومان · 3 أيام ·
// 11 يومًا · 100 يوم». The editor's preview is rendered the same way, its count seeded under the
// draft's preview key; a preview of nobody is amber, as RuleEditor's verdict of nobody.
// Each count is handed to its text as a number, so it is written in the reader's digits («الأرقام»):
// Latin by default and always in English, Arabic-Indic for an Arabic reader who chose them.
// Both name lists — the card's officers and the preview's sample — write each person with their
// job title, «الاسم (المسمى)», and the name alone with none on file («عايز أزود المسمي الوظيفى لكل
// أسم بيظهر»). The card names the officers' job titles before anybody named one by one, and says when
// none of them can act now.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  type Locale,
  type MeDto,
  type StatusOfficerGroupDto,
  type StatusOfficerJobTitleDto,
  type StatusOfficerNamedEmployeeDto,
  type StatusOfficerOfficerDto,
} from '@ecms/contracts';
import { localeSlice } from '../../../store/localeSlice';
import { authSlice } from '../../../store/authSlice';
import { uiSlice } from '../../../store/uiSlice';
import { withReaderDigits } from '../../../shared/lib/reader-digits-fixture';
import { statusOfficerKeys } from './api/status-officer-api';
import { GroupEditor, emptyDraft, filterOf, type GroupDraft } from './components/GroupEditor';
import { StatusOfficersPage, refusalOf } from './pages/StatusOfficersPage';

// ── Fixtures ────────────────────────────────────────────────────────────────

const MONA: StatusOfficerOfficerDto = {
  employeeId: 'e-2',
  code: 'E-0002',
  name: { ar: 'منى حسن', en: 'Mona Hassan' },
  jobTitle: { ar: 'مشرفة عمليات', en: 'Operations supervisor' },
  hasActiveAccount: true,
  isServing: true,
};

const group = (over: Partial<StatusOfficerGroupDto> = {}): StatusOfficerGroupDto => ({
  id: 'g00000000000000000000001',
  name: 'عمليات فرع المعادي',
  officerJobTitles: [],
  officerEmployeeIds: ['e-2'],
  officers: [MONA],
  coversLeave: false,
  filter: {
    branchIds: ['b-1'],
    departmentIds: [],
    sectionIds: [],
    jobTitleIds: [],
    managerIds: [],
  },
  includeEmployeeIds: [],
  excludeEmployeeIds: [],
  includeEmployees: [],
  excludeEmployees: [],
  managers: [],
  isActive: true,
  memberCount: 3,
  unsettledDayCount: 0,
  noWorkingHoursCount: 0,
  version: 1,
  createdAt: '2026-12-01T08:00:00.000Z',
  updatedAt: '2026-12-01T08:00:00.000Z',
  ...over,
});

const me: MeDto = {
  id: 'u-1',
  email: 'hr@ecms.local',
  username: null,
  mustChangePassword: false,
  name: { firstName: { ar: 'سارة', en: 'Sara' }, lastName: { ar: 'أحمد', en: 'Ahmed' } },
  locale: 'ar',
  theme: 'system',
  navLayout: 'rail',
  branchId: null,
  branchIds: [],
  employeeId: null,
  permissions: { 'attendance.manageStatusOfficers': 'organization' },
  isPrivileged: false,
  flags: {},
  totpEnabled: true,
  external: null,
};

const render = (
  element: JSX.Element,
  { locale = 'ar', build }: { locale?: Locale; build?: (qc: QueryClient) => void } = {},
): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
      auth: { me, status: 'signedIn' as const },
      ui: { theme: 'light' as const, sidebarOpen: false },
    },
  });
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnMount: false } },
  });
  build?.(qc);
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/hr-settings/status-officers']}>{element}</MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

/** The card's count line, as the reader sees it. */
const countLine = (groups: StatusOfficerGroupDto[], locale: Locale = 'ar'): string => {
  const markup = render(<StatusOfficersPage />, {
    locale,
    build: (qc) => qc.setQueryData(statusOfficerKeys.groups, groups),
  });
  const lines = [
    ...markup.matchAll(/<p class="text-xs text-slate-500 dark:text-slate-400">([^<]*)<\/p>/g),
  ].map((m) => m[1] as string);
  expect(lines, 'one count line per card').toHaveLength(groups.length);
  return lines[0] as string;
};

/** The card's officers line, as the reader sees it. */
const officersLine = (groups: StatusOfficerGroupDto[], locale: Locale = 'ar'): string => {
  const markup = render(<StatusOfficersPage />, {
    locale,
    build: (qc) => qc.setQueryData(statusOfficerKeys.groups, groups),
  });
  const lines = [
    ...markup.matchAll(/<p class="text-sm text-slate-600 dark:text-slate-300">([^<]*)<\/p>/g),
  ].map((m) => m[1] as string);
  expect(lines, 'one officers line per card').toHaveLength(groups.length);
  return lines[0] as string;
};

const UNSETTLED = 'بدون موقف';
const NO_HOURS = 'بلا ساعات عمل';

// ── The group card ──────────────────────────────────────────────────────────

describe('the group card’s count line', () => {
  it('leaves a zero figure out, and says the member count alone', () => {
    const line = countLine([group({ unsettledDayCount: 0, noWorkingHoursCount: 0 })]);
    expect(line).toBe('تشمل 3 موظفين الآن');
    expect(line).not.toContain(UNSETTLED);
    expect(line).not.toContain(NO_HOURS);
  });

  it('says both figures, each in the form Arabic gives its number', () => {
    expect(countLine([group({ unsettledDayCount: 3, noWorkingHoursCount: 11 })])).toBe(
      'تشمل 3 موظفين الآن · 3 أيام بدون موقف من أول الشهر الماضي حتى أمس · 11 موظفًا بلا ساعات عمل',
    );
  });

  it('says one day as «يوم واحد», and leaves the zero beside it out', () => {
    const line = countLine([group({ unsettledDayCount: 1, noWorkingHoursCount: 0 })]);
    expect(line).toBe('تشمل 3 موظفين الآن · يوم واحد بدون موقف من أول الشهر الماضي حتى أمس');
    expect(line).not.toContain(NO_HOURS);
  });

  it('says neither figure on a stopped group, which is not counted', () => {
    const line = countLine([
      group({ isActive: false, unsettledDayCount: null, noWorkingHoursCount: null }),
    ]);
    expect(line).toBe('تشمل 3 موظفين الآن');
  });

  it('always says the member count, a group that selects nobody included', () => {
    expect(countLine([group({ memberCount: 0 })])).toBe('لا تشمل أي موظف الآن');
    expect(countLine([group({ memberCount: 1 })])).toBe('تشمل موظفًا واحدًا الآن');
    expect(countLine([group({ memberCount: 2 })])).toBe('تشمل موظفَين الآن');
    expect(countLine([group({ memberCount: 11 })])).toBe('تشمل 11 موظفًا الآن');
    expect(countLine([group({ memberCount: 100 })])).toBe('تشمل 100 موظف الآن');
  });

  it('reads in English too', () => {
    expect(
      countLine([group({ memberCount: 1, unsettledDayCount: 1, noWorkingHoursCount: 2 })], 'en'),
    ).toBe(
      'Covers one employee now · One day with no status from the 1st of last month to yesterday · 2 employees with no working hours',
    );
    expect(countLine([group({ memberCount: 0 })], 'en')).toBe('Covers no employees now');
  });

  it('writes each figure in the reader’s digits, never grouped: Latin by default and in English', () => {
    const groups = [group({ memberCount: 3, unsettledDayCount: 11, noWorkingHoursCount: 1250 })];
    expect(countLine(groups)).toBe(
      'تشمل 3 موظفين الآن · 11 يومًا بدون موقف من أول الشهر الماضي حتى أمس · 1250 موظفًا بلا ساعات عمل',
    );
    withReaderDigits('arab', () => {
      expect(countLine(groups)).toBe(
        'تشمل ٣ موظفين الآن · ١١ يومًا بدون موقف من أول الشهر الماضي حتى أمس · ١٢٥٠ موظفًا بلا ساعات عمل',
      );
      expect(countLine(groups, 'en')).toBe(
        'Covers 3 employees now · 11 days with no status from the 1st of last month to yesterday · 1250 employees with no working hours',
      );
      expect(countLine([group({ memberCount: 1, unsettledDayCount: 2 })])).toBe(
        'تشمل موظفًا واحدًا الآن · يومان بدون موقف من أول الشهر الماضي حتى أمس',
      );
    });
  });
});

describe('the group card’s officers line', () => {
  const KARIM: StatusOfficerOfficerDto = {
    employeeId: 'e-3',
    code: 'E-0003',
    name: { ar: 'كريم سعد', en: 'Karim Saad' },
    jobTitle: null,
    hasActiveAccount: false,
    isServing: true,
  };
  const HALA: StatusOfficerOfficerDto = {
    employeeId: 'e-4',
    code: 'E-0004',
    name: { ar: 'هالة نبيل', en: 'Hala Nabil' },
    // No English on file: the Arabic is written in both languages.
    jobTitle: { ar: 'أمينة خزينة', en: '' },
    hasActiveAccount: true,
    isServing: true,
  };

  it('writes each officer’s job title in brackets after the name', () => {
    expect(officersLine([group()])).toBe('المسؤولون: منى حسن (مشرفة عمليات)');
  });

  it('writes an officer with no title on file by name alone, the names joined by «، »', () => {
    expect(
      officersLine([group({ officerEmployeeIds: ['e-2', 'e-3'], officers: [MONA, KARIM] })]),
    ).toBe('المسؤولون: منى حسن (مشرفة عمليات)، كريم سعد');
  });

  it('writes the English title in English, and the Arabic where there is no English', () => {
    const line = officersLine(
      [group({ officerEmployeeIds: ['e-2', 'e-3', 'e-4'], officers: [MONA, KARIM, HALA] })],
      'en',
    );
    expect(line).toContain('Officers: Mona Hassan (Operations supervisor)');
    expect(line).toContain('Karim Saad');
    expect(line).not.toContain('Karim Saad (');
    expect(line).toContain('Hala Nabil (أمينة خزينة)');
  });
});

describe('the group card’s job titles', () => {
  const title = (over: Partial<StatusOfficerJobTitleDto> = {}): StatusOfficerJobTitleDto => ({
    jobTitleId: 't-1',
    name: { ar: 'مشرف حضور', en: 'Attendance supervisor' },
    isActive: true,
    holderCount: 1,
    ableCount: 1,
    holders: [],
    ...over,
  });
  const byTitle = (over: Partial<StatusOfficerGroupDto> = {}): StatusOfficerGroupDto =>
    group({ officerEmployeeIds: [], officers: [], officerJobTitles: [title()], ...over });
  const page = (item: StatusOfficerGroupDto): string =>
    render(<StatusOfficersPage />, {
      build: (qc) => qc.setQueryData(statusOfficerKeys.groups, [item]),
    });
  const NOBODY = 'لا يوجد مسؤول لديه حساب مفعل الآن';

  it('names the titles, then the people named before them', () => {
    const second = title({ jobTitleId: 't-2', name: { ar: 'مدير عمليات', en: 'Operations' } });
    expect(officersLine([byTitle({ officerJobTitles: [title(), second] })])).toBe(
      'المسؤولون: مشرف حضور، مدير عمليات',
    );
    expect(officersLine([byTitle({ officers: [MONA] })])).toBe(
      'المسؤولون: مشرف حضور، منى حسن (مشرفة عمليات)',
    );
  });

  it('says when none of them can act now, on an active group alone', () => {
    const vacant = [title({ holderCount: 0, ableCount: 0 })];
    expect(page(byTitle())).not.toContain(NOBODY);
    expect(page(byTitle({ officerJobTitles: vacant }))).toContain(NOBODY);
    // Somebody named before still can.
    expect(page(byTitle({ officerJobTitles: vacant, officers: [MONA] }))).not.toContain(NOBODY);
    const suspended = { ...MONA, isServing: false };
    expect(page(byTitle({ officerJobTitles: vacant, officers: [suspended] }))).toContain(NOBODY);
    expect(page(byTitle({ officerJobTitles: vacant, isActive: false }))).not.toContain(NOBODY);
  });

  it('says which groups take the leave requests too', () => {
    expect(page(byTitle())).not.toContain('تشمل طلبات الإجازة');
    expect(page(byTitle({ coversLeave: true }))).toContain('تشمل طلبات الإجازة');
  });
});

describe('a refused save', () => {
  it('says each reason on the field it is about', () => {
    const of = (code: string, field = 'officerJobTitleIds') => refusalOf({ code, field });
    expect(of('STATUS_OFFICER_SELF_APPOINTMENT')).toEqual({
      field: 'officers',
      key: 'hr.statusOfficers.error.self',
    });
    // An officer of the group already: only the tick refused them.
    expect(of('STATUS_OFFICER_SELF_APPOINTMENT', 'coversLeave')).toEqual({
      field: 'coversLeave',
      key: 'hr.statusOfficers.error.selfLeave',
    });
    expect(of('STATUS_OFFICER_GROUP_NAME_TAKEN', 'name')?.field).toBe('name');
    expect(of('SOMETHING_ELSE')).toBeNull();
    expect(refusalOf({})).toBeNull();
  });
});

// ── The editor's preview ────────────────────────────────────────────────────

describe('the editor’s preview', () => {
  const draft: GroupDraft = { ...emptyDraft(), branchIds: ['b-1'] };
  const previewMarkup = (
    memberCount: number,
    {
      sample = [],
      locale = 'ar',
    }: { sample?: StatusOfficerNamedEmployeeDto[]; locale?: Locale } = {},
  ): string =>
    render(
      <GroupEditor
        draft={draft}
        options={{
          branches: [],
          departments: [],
          sections: [],
          jobTitles: [],
          jobHoldings: [],
          officerTitles: [],
        }}
        onChange={() => undefined}
      />,
      {
        locale,
        build: (qc) =>
          qc.setQueryData(
            statusOfficerKeys.preview({
              filter: filterOf(draft),
              includeEmployeeIds: [],
              excludeEmployeeIds: [],
            }),
            { memberCount, sample },
          ),
      },
    );
  const preview = (memberCount: number): string =>
    /<p class="font-medium[^"]*">([^<]*)<\/p>/.exec(previewMarkup(memberCount))?.[1] ?? '';

  const SAMPLE: StatusOfficerNamedEmployeeDto[] = [
    {
      id: 'n-1',
      code: 'E-0101',
      name: { ar: 'نادية سمير', en: 'Nadia Samir' },
      jobTitle: { ar: 'محاسبة', en: 'Accountant' },
    },
    // No title on file.
    { id: 'n-2', code: 'E-0102', name: { ar: 'رنا عادل', en: 'Rana Adel' }, jobTitle: null },
    // No English on file.
    {
      id: 'n-3',
      code: 'E-0103',
      name: { ar: 'يوسف كامل', en: 'Youssef Kamel' },
      jobTitle: { ar: 'سائق', en: '' },
    },
  ];
  /** The names line under the preview's count. */
  const sampleLine = (memberCount: number, locale: Locale = 'ar'): string => {
    const markup = previewMarkup(memberCount, { sample: SAMPLE, locale });
    const section = markup.slice(markup.indexOf('aria-live="polite"'));
    return (
      /<p class="text-xs text-slate-500 dark:text-slate-400">([^<]*)<\/p>/.exec(section)?.[1] ?? ''
    );
  };

  it('counts the members in the form Arabic gives their number', () => {
    expect(preview(1)).toBe('تشمل المجموعة موظفًا واحدًا');
    expect(preview(2)).toBe('تشمل المجموعة موظفَين');
    expect(preview(3)).toBe('تشمل المجموعة 3 موظفين');
    expect(preview(11)).toBe('تشمل المجموعة 11 موظفًا');
    expect(preview(100)).toBe('تشمل المجموعة 100 موظف');
  });

  it('says a group of nobody in words of its own, in amber', () => {
    expect(preview(0)).toBe('لا تشمل المجموعة أي موظف');
    expect(previewMarkup(0)).toContain('border-amber-300');
    expect(previewMarkup(3)).not.toContain('border-amber-300');
  });

  it('writes the count in the reader’s digits, Latin by default', () => {
    expect(preview(11)).toBe('تشمل المجموعة 11 موظفًا');
    withReaderDigits('arab', () => {
      expect(preview(11)).toBe('تشمل المجموعة ١١ موظفًا');
      expect(preview(100)).toBe('تشمل المجموعة ١٠٠ موظف');
      expect(preview(2)).toBe('تشمل المجموعة موظفَين');
    });
  });

  it('writes each sampled member with their job title in brackets, one with none by name alone', () => {
    expect(sampleLine(3)).toBe('نادية سمير (محاسبة)، رنا عادل، يوسف كامل (سائق)');
  });

  it('ends the sample with « …» when the group covers more than it', () => {
    expect(sampleLine(40)).toBe('نادية سمير (محاسبة)، رنا عادل، يوسف كامل (سائق) …');
  });

  it('writes the sample’s English titles in English, and the Arabic where there is no English', () => {
    const line = sampleLine(3, 'en');
    expect(line).toContain('Nadia Samir (Accountant)');
    expect(line).toContain('Rana Adel');
    expect(line).not.toContain('Rana Adel (');
    expect(line).toContain('Youssef Kamel (سائق)');
  });
});
