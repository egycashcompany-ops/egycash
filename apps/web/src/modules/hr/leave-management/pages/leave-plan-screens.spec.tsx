// «مقترح الإجازات السنوية» (leave design §19): the employee's calendar and the page of whoever decides
// their leave, as markup. Nothing can be pressed (no DOM). «Today» is Sunday 10 January 2027. Every
// name here is invented.
import {
  type LeavePlanDto,
  type TeamLeavePlanDto,
  type TeamLeavePlansDto,
  type WorkCalendarDto,
} from '@ecms/contracts';
import { configureStore } from '@reduxjs/toolkit';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { translate } from '../../../../platform/localization/i18n';
import { ApiError } from '../../../../shared/lib/api-client';
import { errorMessage } from '../../../../shared/lib/errors';
import { localeSlice } from '../../../../store/localeSlice';
import { LeavePlanDialog } from '../components/LeavePlanDialog';
import { LeavePlansPage } from './LeavePlansPage';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

const answers = vi.hoisted(() => ({
  plan: undefined as LeavePlanDto | undefined,
  team: undefined as TeamLeavePlansDto | undefined,
  /** The work calendar did not come. */
  noCalendar: false,
}));
const WORK: WorkCalendarDto = {
  weekendDays: [5, 6],
  holidays: [
    {
      id: 'h-1',
      date: '2027-01-25',
      name: { ar: 'عيد الثورة وعيد الشرطة', en: 'Revolution & Police Day' },
      active: true,
      version: 0,
    },
  ],
};
vi.mock('../api/leave-queries', () => {
  const query = (data: unknown) => ({
    data,
    isLoading: false,
    isError: false,
    error: null,
    refetch: () => undefined,
  });
  return {
    useMyLeavePlan: () => query(answers.plan),
    useTeamLeavePlans: () => query(answers.team),
    useWorkCalendar: () =>
      answers.noCalendar
        ? { ...query(undefined), isError: true, error: new Error('x') }
        : query(WORK),
    useSaveLeavePlan: () => ({ mutate: () => undefined, isPending: false }),
  };
});

const ar = (key: string, params?: Record<string, string | number>): string =>
  translate('ar', key, params);

/** The markup without the invisible marks that keep an Arabic date in its own direction. */
const render = (node: JSX.Element, at = '/'): string => {
  const store = configureStore({ reducer: { locale: localeSlice.reducer } });
  store.dispatch(localeSlice.actions.setLocale('ar'));
  return renderToStaticMarkup(
    <Provider store={store}>
      <MemoryRouter initialEntries={[at]}>{node}</MemoryRouter>
    </Provider>,
  ).replace(/\p{Cf}/gu, '');
};

beforeAll(() => {
  vi.useFakeTimers({ now: new Date('2027-01-10T09:00:00Z'), toFake: ['Date'] });
});
afterAll(() => {
  vi.useRealTimers();
});
beforeEach(() => {
  answers.noCalendar = false;
});

describe('the employee’s calendar', () => {
  const dialog = (over: Partial<LeavePlanDto> = {}): string => {
    answers.plan = {
      from: '2026-12-25',
      to: '2027-12-24',
      available: 19,
      dates: ['2027-02-14', '2027-02-15'],
      taken: ['2027-01-12'],
      ...over,
    };
    return render(<LeavePlanDialog onClose={() => undefined} />);
  };
  /** The day's own button, by the start of what it is called. */
  const day = (html: string, called: string): string => {
    const end = html.indexOf('</button>', html.indexOf(`aria-label="${called}`));
    return html.slice(html.lastIndexOf('<button', end), end);
  };

  it('says what is left, what is proposed and what would be left after it', () => {
    const html = dialog();
    const figures = [...html.matchAll(/tabular-nums[^"]*">([\d.]+)<\/p>/g)].map((m) => m[1]);
    expect(figures).toEqual(['19', '2', '17']);
    expect(html).toContain('14 – 15 فبراير');
    expect(html).not.toContain(ar('leave.plan.over'));
  });

  it('opens the working days ahead, and no other', () => {
    const html = dialog();
    expect(day(html, 'الاثنين، 11 يناير')).not.toContain('disabled=""');
    expect(day(html, 'الأحد، 14 فبراير')).toContain('aria-pressed="true"');
    for (const [called, said] of [
      ['الخميس، 7 يناير', ar('leave.plan.day.past')],
      ['الثلاثاء، 12 يناير', ar('leave.plan.day.taken')],
      ['الجمعة، 15 يناير', ar('leave.plan.day.weekend')],
      ['الاثنين، 25 يناير', 'عيد الثورة وعيد الشرطة'],
    ] as const) {
      expect(day(html, called), called).toContain('disabled=""');
      expect(day(html, called), called).toContain(said);
    }
  });

  it('says so when the balance has since become less than the proposal', () => {
    expect(dialog({ available: 1 })).toContain(ar('leave.plan.over'));
    // With nothing proposed there is nothing to remove, so nothing asks for it.
    expect(dialog({ available: -2, dates: [] })).not.toContain(ar('leave.plan.over'));
  });

  it('is not drawn without its holidays, which would look like days to propose', () => {
    answers.noCalendar = true;
    const html = dialog();
    expect(html).not.toContain('يناير');
    expect(html).toContain(ar('common.retry'));
  });

  it('words both refusals of a save', () => {
    for (const code of ['LEAVE_PLAN_DAY_CLOSED', 'LEAVE_PLAN_OVER_BALANCE']) {
      const refusal = new ApiError(code, 'server words', 422);
      expect(errorMessage(refusal, 'ar')).toMatch(/المقترح/);
      expect(errorMessage(refusal, 'en')).toMatch(/propos/);
    }
  });
});

describe('the page of whoever decides their leave', () => {
  const one = (over: Partial<TeamLeavePlanDto>): TeamLeavePlanDto => ({
    employeeId: `e-${String(over.employeeCode)}`,
    employeeCode: '9900001',
    employeeName: 'منى',
    jobTitle: { ar: 'محاسب', en: 'Accountant' },
    branch: { ar: 'الرئيسي', en: 'HQ' },
    available: 21,
    dates: [],
    taken: [],
    proposedAt: '2027-01-05T08:00:00.000Z',
    ...over,
  });
  const page = (people: TeamLeavePlanDto[], search = ''): string => {
    answers.team = { from: '2026-12-25', to: '2027-12-24', people };
    return render(<LeavePlansPage />, `/leave/plans${search}`);
  };
  const people = [
    one({ dates: ['2027-01-21', '2027-01-24'], taken: ['2027-01-12'] }),
    one({ employeeCode: '9900002', employeeName: 'سمير', dates: ['2027-01-21'] }),
    one({ employeeCode: '9900003', employeeName: 'هدى', proposedAt: null }),
    one({ employeeCode: '9900004', employeeName: 'طارق' }),
  ];

  it('lists each person’s periods, and says who proposed nothing or has nothing ahead', () => {
    const html = page(people);
    expect(html).toContain('21 – 24 يناير · يومان');
    expect(html).toContain('محاسب · الرئيسي');
    expect(html.split(ar('leave.plans.none'))).toHaveLength(2);
    expect(html.split(ar('leave.plans.noneAhead'))).toHaveLength(2);
    expect(html).toContain(ar('leave.plans.answered', { done: 3, all: 4 }));
  });

  it('counts on each day of the month everybody who would be away', () => {
    const html = page(people, '?view=month');
    const row = html.slice(html.lastIndexOf('<tr'), html.lastIndexOf('</tr>'));
    const counts = [...row.matchAll(/<td[^>]*>(\d*)<\/td>/g)].map((m) => m[1]);
    // The page opens on January, the month it is.
    expect(counts).toHaveLength(31);
    expect(counts.flatMap((n, i) => (n === '' ? [] : [[i + 1, n]]))).toEqual([
      [12, '1'],
      [21, '2'],
      [24, '1'],
    ]);
  });

  it('finds somebody by name or code, and counts the days of whoever it found', () => {
    expect(page(people, '?q=9900003')).toContain('هدى');
    expect(page(people, '?q=9900003')).not.toContain('سمير');
    const html = page(people, `?view=month&q=${encodeURIComponent('سمير')}`);
    expect(html).toMatch(/<td[^>]*>1<\/td>/);
    expect(html).not.toMatch(/<td[^>]*>2<\/td>/);
    expect(page(people, '?view=month&q=zzz')).toContain(ar('common.noResults'));
  });

  it('counts the whole team, and draws a page of it', () => {
    const many = Array.from({ length: 30 }, (_, i) =>
      one({
        employeeCode: String(9900100 + i),
        employeeName: `موظف ${String(i)}`,
        dates: ['2027-01-21'],
      }),
    );
    const html = page(many, '?view=month');
    expect(html.split('scope="row"')).toHaveLength(25 + 1 + 1);
    expect(html).toMatch(/<td[^>]*>30<\/td>/);
  });

  it('says that nobody answers to the reader, in either view', () => {
    for (const search of ['', '?view=month']) {
      expect(page([], search)).toContain(ar('leave.plans.empty'));
      expect(page([], search)).not.toContain(ar('leave.plans.answered', { done: 0, all: 0 }));
    }
  });
});
