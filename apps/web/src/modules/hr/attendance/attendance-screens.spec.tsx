// AT-6 — what the four screens actually SHOW, asserted as markup facts.
//
// This suite has no DOM, so nothing can be typed and nothing clicked. What it can prove is
// precisely what the route specs cannot: that a control appears only for a caller holding its key,
// that the queue offers a decision only on a pending request, that every number rendered is a
// QUANTITY, and that both locales render their own text. The one dialog drawn here, the day
// decision, is drawn through stand-ins: a portal that returns its node, a `document` with a body
// for the cases that open it, and a `useState` that starts a seeded state at the value a choice
// would have set — as the purchase-request dialog's spec does.
//
// What the SERVER enforces — the two-step chain, the own scope, the overtime ceiling, the frozen
// guard — is proven in `apps/api/tests/integration/hr-attendance.spec.ts`. Nothing on a screen can
// enforce any of it; these screens only avoid offering what the server would refuse.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  figuresOf,
  type AttendanceDayDto,
  type AttendanceEmployeeDayDto,
  type AttendanceDecisionDto,
  type AttendanceEmployeeSummaryDto,
  type AttendanceRegularizationDto,
  type AttendanceSheetRowDto,
  type Locale,
  type MeDto,
} from '@ecms/contracts';
import { localeSlice, setLocale } from '../../../store/localeSlice';
import { store as appStore } from '../../../store';
import { authSlice } from '../../../store/authSlice';
import { uiSlice } from '../../../store/uiSlice';
import { formatDate } from '../../../shared/lib/format';
import { digitsSlice } from '../../../store/digitsSlice';
import { listKey } from '../../../shared/lib/query-keys';
import { SETTINGS_KEY } from '../../../platform/settings/settings-api';
import { DayDecisionDialog } from './components/DayDecisionDialog';
import { WorkingTimesNotice } from './components/WorkingTimesNotice';
import { DailySheetPage } from './pages/DailySheetPage';
import { MyAttendancePage } from './pages/MyAttendancePage';
import { RegularizationQueuePage } from './pages/RegularizationQueuePage';
import { EmployeeMonthPage } from './pages/EmployeeMonthPage';
import { cairoToday, LAST_N_DAYS, periodRange } from './components/period';
import { translate } from '../../../platform/localization/i18n';
import { withReaderDigits } from '../../../shared/lib/reader-digits-fixture';

const seeds = vi.hoisted(() => ({
  list: [] as { when: (initial: unknown) => boolean; value: unknown }[],
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    // Empty unless a case seeds it, so every other screen here renders with React's own state.
    useState: (initial: unknown) => {
      const at = seeds.list.findIndex((seed) => seed.when(initial));
      if (at === -1) return actual.useState(initial);
      const [seed] = seeds.list.splice(at, 1);
      return actual.useState(seed?.value);
    },
  };
});
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

/** What all three employee screens open on, and therefore the key their rows are seeded under. */
const PERIOD = periodRange('thisMonth');
/** One page of days — the screens ask for the server's maximum (`MAX_PAGE_SIZE`). */
const DAYS_PAGE = 100;

// The COMPANY's today (Africa/Cairo, R10), which is what the screens ask for. Read off UTC it is
// the wrong day for the two hours every night between Cairo midnight and UTC midnight: the page
// asks for one date, the seeded rows sit on another, and every assertion looks at an empty screen.
const TODAY = cairoToday();

const day = (over: Partial<AttendanceDayDto> = {}): AttendanceDayDto => ({
  id: 'd-1',
  employeeId: 'e-1',
  workDate: TODAY,
  status: 'late',
  shiftId: 's-1',
  firstInAt: `${TODAY}T07:20:00.000Z`,
  lastOutAt: `${TODAY}T15:00:00.000Z`,
  workedMinutes: 460,
  lateMinutes: 20,
  earlyLeaveMinutes: 0,
  shortfallMinutes: 20,
  requiredMinutes: 480,
  overtimeMinutes: 90,
  approvedOvertimeMinutes: 30,
  leaveId: null,
  flags: ['manualPunch'],
  branchId: 'b-1',
  computedAt: `${TODAY}T18:00:00.000Z`,
  frozenAt: null,
  version: 3,
  employeeCode: 'EMP-0007',
  employeeName: 'سارة أحمد',
  ...over,
});

const regularization = (
  over: Partial<AttendanceRegularizationDto> = {},
): AttendanceRegularizationDto => ({
  id: 'r-1',
  employeeId: 'e-1',
  workDate: TODAY,
  proposedInAt: `${TODAY}T07:00:00.000Z`,
  proposedOutAt: `${TODAY}T15:00:00.000Z`,
  reason: 'device failure at the branch gate',
  status: 'pendingManager',
  postFreeze: false,
  direct: false,
  managerDecidedBy: null,
  managerDecidedAt: null,
  managerComment: null,
  hrDecidedBy: null,
  hrDecidedAt: null,
  hrComment: null,
  branchId: 'b-1',
  version: 0,
  createdAt: `${TODAY}T06:00:00.000Z`,
  updatedAt: `${TODAY}T06:00:00.000Z`,
  employeeCode: 'EMP-0007',
  employeeName: 'سارة أحمد',
  ...over,
});

const me = (permissions: string[], employeeId: string | null): MeDto => ({
  id: 'u-1',
  email: 'user@ecms.local',
  username: null,
  mustChangePassword: false,
  name: { firstName: { ar: 'أ', en: 'A' }, lastName: { ar: 'ب', en: 'B' } },
  locale: 'en',
  theme: 'system',
  navLayout: 'rail',
  branchId: null,
  branchIds: [],
  employeeId,
  permissions: Object.fromEntries(permissions.map((key) => [key, 'organization' as const])),
  isPrivileged: false,
  flags: {},
  totpEnabled: true,
  external: null,
});

const paged = <T,>(items: T[]) => ({
  items,
  meta: { page: 1, pageSize: 50, totalItems: items.length, totalPages: 1 },
});

const render = (
  node: JSX.Element,
  {
    locale = 'en',
    permissions = [],
    employeeId = 'e-1',
    path = '/attendance/daily',
    seed = () => undefined,
  }: {
    locale?: Locale;
    permissions?: string[];
    employeeId?: string | null;
    path?: string;
    seed?: (qc: QueryClient) => void;
  } = {},
): string => {
  const store = configureStore({
    reducer: {
      locale: localeSlice.reducer,
      auth: authSlice.reducer,
      ui: uiSlice.reducer,
      digits: digitsSlice.reducer,
    },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
      auth: { me: me(permissions, employeeId), status: 'signedIn' as const },
      ui: { theme: 'light' as const, sidebarOpen: false },
    },
  });
  // `views/view-format.ts` reads the locale off the app's SINGLE store rather than through React
  // context, because its helpers are called from plain functions as well as from components. The
  // app has exactly one store, so that is correct there; a test that builds its own has to keep
  // the two in step, or every clock in the markup speaks the other language.
  appStore.dispatch(setLocale(locale));
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnMount: false } },
  });
  seed(qc);
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/attendance/daily" element={node} />
            <Route path="/attendance/me" element={node} />
            <Route path="/attendance/regularizations" element={node} />
            <Route path="/attendance/employees/:id" element={node} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

/**
 * A sheet LINE, which is a person rather than a row: `day` is null for somebody the engine has
 * written nothing for, and `status` is the resolved label the server worked out when it was read.
 */
const sheetRow = (over: Partial<AttendanceSheetRowDto> = {}): AttendanceSheetRowDto => ({
  arrivalBy: { source: 'device', area: null },
  departureBy: { source: 'mobile', area: 'Client site' },
  employeeId: 'e-1',
  employeeCode: 'EMP-0007',
  employeeName: 'سارة أحمد',
  employeePhotoFileId: null,
  employeeDepartment: { ar: 'الخزينة', en: 'Treasury' },
  branchId: 'b-1',
  date: TODAY,
  status: 'late',
  comment: null,
  expectedStartAt: `${TODAY}T07:00:00.000Z`,
  expectedEndAt: `${TODAY}T15:00:00.000Z`,
  day: day(),
  provisionalDay: null,
  employeeBranch: { ar: 'المهندسين', en: 'Mohandessin' },
  employeeJobTitle: { ar: 'أمين خزينة', en: 'Treasurer' },
  arrivedLateMinutes: null,
  completedShift: false,
  punchCount: 2,
  checkInCount: 1,
  checkOutCount: 1,
  // DERIVED FROM THE ROW'S OWN DAY, never written out beside it. Spelled separately they drifted
  // immediately: the day said twenty minutes late and the hand-written figures said none, so the
  // screen drew a dash and the test that asked for «0:20» was right to fail.
  figures: figuresOf(day()),
  ...over,
});

/**
 * The period's figures as the SERVER computes them. The screens do no arithmetic over a month, so
 * a test that invented its own totals here would be testing nothing the product does.
 */
const summary = (
  over: Partial<AttendanceEmployeeSummaryDto> = {},
): AttendanceEmployeeSummaryDto => ({
  from: PERIOD.from,
  to: PERIOD.to,
  employeeName: 'سارة أحمد',
  employeeCode: 'EMP-0007',
  daysPresent: 1,
  daysExpected: 1,
  usualArrival: 9 * 60 + 20,
  usualDeparture: 17 * 60,
  avgWorkedMinutes: 460,
  totalWorkedMinutes: 460,
  lateDays: 1,
  lateDoneDays: 0,
  lateMinutesTotal: 20,
  shortfallMinutesTotal: 20,
  absentDays: 0,
  incompleteDays: 0,
  dayStart: 9 * 60,
  graceMinutes: 15,
  lastPunchAt: `${TODAY}T15:00:00.000Z`,
  noRecordDays: 0,
  noScheduleDays: 0,
  firstPunchAt: null,
  ...over,
});

/**
 * What the page asks for on first load — `sortBy` / `sortDir` included, because the order is part
 * of the request now and therefore part of the cache key. The default is check-in ascending, which
 * is how the sheet opens.
 */
const dailyFilters = { date: TODAY, page: 1, pageSize: 50, sortBy: 'checkIn', sortDir: 'asc' };

/** Seeds the SHEET cache — the daily sheet reads `/days/sheet`, not the day list. */
const seedSheet =
  (rows: AttendanceSheetRowDto[]) =>
  (qc: QueryClient): void => {
    qc.setQueryData(listKey('hr', 'attendanceSheet', dailyFilters), paged(rows));
  };

/** Working times switched on: off is how the product ships, and what an unseeded screen reads. */
const inForce = (qc: QueryClient): void => {
  qc.setQueryData([...SETTINGS_KEY, 'workingTimes'], { enabled: true });
};

const sheet = (options: Parameters<typeof render>[1] = {}): string =>
  render(<DailySheetPage />, { seed: seedSheet([sheetRow()]), ...options });

describe('the notice on the pages that set hours', () => {
  const notice = (enabled?: boolean): string =>
    render(<WorkingTimesNotice />, {
      seed: (qc) => {
        if (enabled !== undefined) qc.setQueryData([...SETTINGS_KEY, 'workingTimes'], { enabled });
      },
    });

  it('says working times are off once the server has said so, and not before', () => {
    expect(notice(false)).toContain('Working times are switched off for now');
    expect(notice()).toBe('');
    expect(notice(true)).toBe('');
  });
});

describe('the daily sheet names both ends of a short day', () => {
  /**
   * The status column carried the late minutes and nothing at the other end, so a row the engine
   * calls «تأخير وانصراف مبكر» told half its story. Both are written in words,
   * under the time they are about.
   *
   * THE ENGINE DECIDES: under the flexible-hours rule a departure before the hour costs nothing
   * once the day's hours are complete, so the figure is drawn only on a status that already says
   * early — never from the number alone.
   */
  /** The row AND its figures from ONE day — `sheetRow` derives its default from its own. */
  const shortDay = (over: Partial<AttendanceDayDto> = {}): AttendanceSheetRowDto => {
    const d = day({
      status: 'lateAndEarly',
      lateMinutes: 67,
      earlyLeaveMinutes: 15,
      shortfallMinutes: 82,
      ...over,
    });
    return sheetRow({ status: d.status, day: d, figures: figuresOf(d) });
  };

  it('says how early they left beside how late they came', () => {
    const html = sheet({ permissions: ['attendance.view'], seed: seedSheet([shortDay()]) });
    expect(html).toContain('0:15 early');
    expect(html).toContain('1:07 late');
  });

  it('shows nothing early on a day the engine does not call early', () => {
    const html = sheet({
      permissions: ['attendance.view'],
      // The engine calls it only late; the early figure is still in the DTO and must not be drawn.
      seed: seedSheet([shortDay({ status: 'late' })]),
    });
    expect(html).not.toContain('0:15 early');
    expect(html).toContain('1:07 late');
  });
});

/** Seeds the counts the sheet's tiles read. */
const counted =
  (byStatus: Record<string, number>) =>
  (qc: QueryClient): void => {
    qc.setQueryData(listKey('hr', 'attendanceSheetSummary', { date: TODAY }), {
      date: TODAY,
      total: 1,
      byStatus,
      cameLate: (byStatus.late ?? 0) + (byStatus.lateAndEarly ?? 0),
      cameLateDone: 0,
      byMethod: { fingerprint: 0, phone: 0 },
      arrivals: [],
      places: [],
      shiftStarts: [],
      dayStart: null,
      graceMinutes: 0,
      lastPunchAt: null,
      unlinkedScans: { identities: 0, rows: 0, ids: [] },
    });
  };
const text = (html: string): string => html.replace(/<[^>]+>/g, '|');

describe('the daily sheet while working times are off', () => {
  /** A day that is its two scans, as the server derives it with the switch off. */
  const scans = day({
    status: 'present',
    lateMinutes: 0,
    shortfallMinutes: 0,
    overtimeMinutes: 0,
    approvedOvertimeMinutes: 0,
    requiredMinutes: 0,
  });
  const scanRow = sheetRow({
    status: 'present',
    day: scans,
    figures: figuresOf(scans),
    expectedStartAt: null,
    expectedEndAt: null,
  });

  it('speaks of the check-in and the check-out, and of no hours to keep', () => {
    const html = sheet({
      permissions: ['attendance.view'],
      seed: (qc) => {
        seedSheet([scanRow])(qc);
        counted({ present: 1 })(qc);
      },
    });
    expect(text(html)).toContain('9:20 AM');
    expect(text(html)).toContain('Present');
    for (const word of ['Late', 'Overtime', 'On time', 'No schedule', 'Shortfall'])
      expect(text(html), word).not.toContain(word);
    // And with them in force, the same screen names them again.
    const measured = sheet({
      permissions: ['attendance.view'],
      seed: (qc) => {
        seedSheet([scanRow])(qc);
        counted({ present: 1 })(qc);
        inForce(qc);
      },
    });
    for (const word of ['Late', 'On time'])
      expect(text(measured), word).toContain(word);
  });

  it('still names the lateness of a day that carries it', () => {
    const html = sheet({
      permissions: ['attendance.view'],
      seed: (qc) => {
        seedSheet([sheetRow()])(qc);
        counted({ late: 1 })(qc);
      },
    });
    expect(text(html)).toContain('Late');
    expect(text(html)).toContain('0:20 late');
  });

  it('still lets overtime approved before the switch be lowered, on a day nothing is derived for', () => {
    const kept = { ...scans, approvedOvertimeMinutes: 45 };
    const html = sheet({
      permissions: ['attendance.view', 'attendance.approveOvertime'],
      seed: (qc) => {
        seedSheet([{ ...scanRow, day: kept, figures: figuresOf(kept) }])(qc);
        counted({ present: 1 })(qc);
      },
    });
    expect(text(html)).toContain('Approve overtime');
    expect(text(html)).toContain('0:45');
  });

  it('does not open on an empty board for a «late» filter remembered from before', () => {
    const html = sheet({
      permissions: ['attendance.view'],
      path: '/attendance/daily?show=late&sort=late&dir=desc',
      // Seeded under the default board's key: the remembered filter and order are not asked for.
      seed: (qc) => {
        seedSheet([scanRow])(qc);
        counted({ present: 1 })(qc);
      },
    });
    expect(html).toContain('EMP-0007');
  });
});

describe('the daily sheet reads quantities and offers only what the caller may do', () => {
  it('renders the derived numbers for the day', () => {
    const html = sheet({ permissions: ['attendance.view'] });
    expect(html).toContain('EMP-0007');
    // Late by 20 minutes, and the hours beside the hours due: what the owner decides by (2026-12-23).
    expect(html).toContain('0:20 late');
    expect(html).toContain('7:40');
    expect(html).toContain('−0:20');
  });

  // §1: a sheet that showed a value would have crossed into Payroll. The markup is the proof.
  it('shows no money, anywhere', () => {
    const html = sheet({ permissions: ['attendance.view', 'attendance.export'] });
    expect(html).not.toMatch(/EGP|ج\.م|salary|amount/i);
  });

  it('offers the CSV and the PDF only to a holder of attendance.export', () => {
    expect(sheet({ permissions: ['attendance.view', 'attendance.export'] })).toContain(
      'Export CSV',
    );
    expect(sheet({ permissions: ['attendance.view', 'attendance.export'] })).toContain(
      'PDF report',
    );
    expect(sheet({ permissions: ['attendance.view'] })).not.toContain('Export CSV');
    expect(sheet({ permissions: ['attendance.view'] })).not.toContain('PDF report');
  });

  it('offers the overtime approval only to a holder of the key, and only on an unfrozen surplus', () => {
    const withKey = sheet({ permissions: ['attendance.view', 'attendance.approveOvertime'] });
    expect(withKey).toContain('Approve overtime');
    expect(sheet({ permissions: ['attendance.view'] })).not.toContain('Approve overtime');

    // Frozen: the correction flows forward as an adjustment, so no button.
    const frozen = sheet({
      permissions: ['attendance.view', 'attendance.approveOvertime'],
      seed: seedSheet([sheetRow({ day: day({ frozenAt: `${TODAY}T23:00:00.000Z` }) })]),
    });
    expect(frozen).not.toContain('Approve overtime');
    expect(frozen).toContain('Frozen');

    // No derived surplus: nothing to release.
    const noOvertime = sheet({
      permissions: ['attendance.view', 'attendance.approveOvertime'],
      seed: seedSheet([sheetRow({ day: day({ overtimeMinutes: 0, approvedOvertimeMinutes: 0 }) })]),
    });
    expect(noOvertime).not.toContain('Approve overtime');
  });

  it('renders Arabic copy in Arabic', () => {
    const html = sheet({ locale: 'ar', permissions: ['attendance.view'] });
    expect(html).toContain('الحضور اليومي');
    expect(html).toContain('تأخير');
    expect(html).not.toContain('Daily attendance');
  });

  it('shows a person with NO day row as «لم يحضر بعد», and offers nothing to approve on them', () => {
    // The stage-2 line: an employee nobody has recomputed today. There are no quantities to print
    // and no version to send, so every number is a dash and the approval is not offered — but the
    // person is on the sheet, which is the entire point of the change.
    const html = sheet({
      locale: 'ar',
      permissions: ['attendance.view', 'attendance.approveOvertime'],
      seed: seedSheet([sheetRow({ status: 'pending', day: null })]),
    });
    expect(html).toContain('EMP-0007');
    expect(html).toContain('لم يحضر بعد');
    expect(html).not.toContain('اعتماد الإضافي');
  });

  it('says how much overtime an approval is for, on the approval itself', () => {
    const html = sheet({ permissions: ['attendance.view', 'attendance.approveOvertime'] });
    expect(html).toContain('1:30');
  });

  it('writes the arrival before the departure, in the direction being read', () => {
    // The card puts the ARRIVAL first in reading order in both languages (start side in RTL and
    // LTR alike), so the eye reaches the check-in before the check-out either way.
    const en = sheet({ permissions: ['attendance.view'] }).replace(/<[^>]+>/g, '');
    expect(en.indexOf('9:20 AM')).toBeGreaterThan(-1);
    expect(en.indexOf('9:20 AM')).toBeLessThan(en.lastIndexOf('5:00 PM'));
    const ar = sheet({ locale: 'ar', permissions: ['attendance.view'] }).replace(/<[^>]+>/g, '');
    expect(ar.indexOf('9:20 ص')).toBeGreaterThan(-1);
    expect(ar.indexOf('9:20 ص')).toBeLessThan(ar.lastIndexOf('5:00 م'));
  });
});

describe('the order of the sheet, and the URL that holds it', () => {
  it('opens on check-in ascending and says so where a screen reader can hear it', () => {
    const html = sheet({
      permissions: ['attendance.view'],
      seed: (qc) => {
        seedSheet([sheetRow()])(qc);
        inForce(qc);
      },
    });
    // The owner's default. The sort is a row of pressed/unpressed buttons now (a board of people,
    // not a table): `aria-pressed` is what a screen reader announces, the ▲ is for the eye.
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('▲');
    expect(html).toContain('Arrived');
    // Every sortable heading is a real BUTTON, so it is in the tab order and answers Enter and
    // Space with no key handling of our own — «keyboard-accessible headers», his words.
    expect(html).toContain('title="Sort descending"');
    for (const column of ['Employee', 'Code', 'Status', 'Arrived', 'Left', 'Late', 'Shortfall']) {
      expect(html, column).toContain(column);
    }
  });

  it('READS THE ORDER OUT OF THE URL, so a refresh, Back and a shared link all keep it', () => {
    // The request itself is keyed on the order, so seeding the cache under `worked`/`desc` and
    // getting rows back IS the proof that the page asked for that order: a page still asking for
    // the default would find nothing in the cache and render an empty table.
    const html = render(<DailySheetPage />, {
      permissions: ['attendance.view'],
      path: '/attendance/daily?sort=worked&dir=desc',
      seed: (qc) => {
        qc.setQueryData(
          listKey('hr', 'attendanceSheet', {
            date: TODAY,
            page: 1,
            pageSize: 50,
            sortBy: 'worked',
            sortDir: 'desc',
          }),
          paged([sheetRow()]),
        );
      },
    });
    expect(html).toContain('EMP-0007');
    expect(html).toContain('▼');
  });

  it('ignores a sort nobody declared rather than sending it to the server', () => {
    // A hand-edited or stale link must not travel to the server to be refused with a 400 — and
    // must not leave the screen empty either. It falls back to the default order.
    const html = render(<DailySheetPage />, {
      permissions: ['attendance.view'],
      path: '/attendance/daily?sort=salary&dir=sideways',
      seed: seedSheet([sheetRow()]),
    });
    expect(html).toContain('EMP-0007');
    expect(html).toContain('▲');
  });
});

describe('deciding a day (stage 3)', () => {
  const decision = (over: Partial<AttendanceDecisionDto> = {}): AttendanceDecisionDto => ({
    id: 'dec-1',
    employeeId: 'e-1',
    workDate: TODAY,
    type: 'markPresent',
    inAt: `${TODAY}T07:00:00.000Z`,
    outAt: null,
    reason: 'الجهاز كان متوقفًا وتم التحقق من الحضور',
    status: 'pendingHr',
    overrodePunch: false,
    decidedBy: 'u-9',
    decidedAt: `${TODAY}T08:00:00.000Z`,
    hrDecidedBy: null,
    hrDecidedAt: null,
    hrComment: null,
    revokesId: null,
    substituteFor: null,
    source: null,
    branchId: 'b-1',
    version: 0,
    createdAt: `${TODAY}T08:00:00.000Z`,
    updatedAt: `${TODAY}T08:00:00.000Z`,
    employeeCode: 'EMP-0007',
    employeeName: 'سارة أحمد',
    ...over,
  });

  const decisionsTab = (
    rows: AttendanceDecisionDto[],
    permissions: string[],
    locale: Locale = 'en',
  ): string =>
    render(<RegularizationQueuePage />, {
      locale,
      permissions,
      path: '/attendance/regularizations?tab=decisions',
      seed: (qc) =>
        qc.setQueryData(
          listKey('hr', 'attendanceDecisions', { page: 1, pageSize: 25, status: ['pendingHr'] }),
          paged(rows),
        ),
    });

  it('offers Decide on the sheet only to a holder of attendance.decide', () => {
    expect(sheet({ permissions: ['attendance.view', 'attendance.decide'] })).toContain('Decide');
    expect(sheet({ permissions: ['attendance.view'] })).not.toContain('Decide');
  });

  it('offers Decide on a line with NO day row — the commonest case for it', () => {
    const html = sheet({
      permissions: ['attendance.view', 'attendance.decide'],
      seed: seedSheet([sheetRow({ status: 'absent', day: null })]),
    });
    expect(html).toContain('Decide');
  });

  it('does not offer Decide on a frozen day, which the server would refuse', () => {
    const html = sheet({
      permissions: ['attendance.view', 'attendance.decide'],
      seed: seedSheet([sheetRow({ day: day({ frozenAt: `${TODAY}T23:00:00.000Z` }) })]),
    });
    expect(html).not.toContain('Decide');
  });

  it('shows the queue with the REASON in full — it is what HR is approving', () => {
    const html = decisionsTab([decision()], ['attendance.decideApprove']);
    expect(html).toContain('EMP-0007');
    expect(html).toContain('الجهاز كان متوقفًا وتم التحقق من الحضور');
    expect(html).toContain('Awaiting HR');
    expect(html).toContain('Approve');
    expect(html).toContain('Reject');
  });

  it('marks a decision taken against device evidence', () => {
    const html = decisionsTab([decision({ overrodePunch: true })], ['attendance.decideApprove']);
    expect(html).toContain('Decided against device evidence');
  });

  it('offers no verdict to somebody holding only the deciding key', () => {
    // `decide` makes decisions; `decideApprove` clears them. One person holding both can still not
    // approve their own — the server enforces that, and it is proven in the API suite.
    const html = decisionsTab([decision()], ['attendance.decide']);
    expect(html).not.toContain('Approve');
    // The list itself is the clearing key's to read, so its tab is not offered either.
    expect(html).not.toContain('Day decisions');
  });

  it('names the officers’ outcomes in HR’s list, and the day a «بدل» replaces', () => {
    // None of them carries times. A «بدل» carries the day it stands in for instead, and that
    // date is what HR has to see to judge it. It describes the decision, so it is a second line
    // under the type, and the times cell stays a dash like the others.
    const rows = [
      decision({ id: 'dec-r', type: 'markRest', inAt: null }),
      decision({ id: 'dec-s', type: 'markSubstitute', inAt: null, substituteFor: '2026-12-05' }),
      decision({ id: 'dec-m', type: 'markMission', inAt: null }),
      decision({ id: 'dec-o', type: 'markOther', inAt: null, reason: 'Training at the bank' }),
    ];
    const en = decisionsTab(rows, ['attendance.decideApprove']);
    expect(en).toContain('Rest day recorded');
    expect(en).toContain('Substitute day recorded');
    expect(en).toContain('Mission recorded');
    // «أخرى» says what it was in its reason, beside it.
    expect(en).toContain('Other status recorded');
    expect(en).toContain('Training at the bank');
    expect(en).toContain(
      `Substitute day recorded<span class="block text-xs text-slate-500">In place of <span dir="ltr">${formatDate('2026-12-05', 'en')}</span></span>`,
    );

    const ar = decisionsTab(rows, ['attendance.decideApprove'], 'ar');
    expect(ar).toContain('تسجيل راحة');
    expect(ar).toContain('تسجيل يوم بدل');
    expect(ar).toContain('تسجيل مأمورية');
    expect(ar).toContain('تسجيل «أخرى»');
    expect(ar).toContain('بدلًا من يوم');
    expect(ar).toContain(`<span dir="ltr">${formatDate('2026-12-05', 'ar')}</span>`);
  });
});

describe('the day statuses an outcome derives', () => {
  it('names «بدل» and «مأمورية» on the sheet, in both languages', () => {
    const rows = [
      sheetRow({ employeeId: 'e-1', status: 'substituteDay', day: day({ status: 'substituteDay' }) }),
      sheetRow({
        employeeId: 'e-2',
        employeeCode: 'EMP-0008',
        status: 'mission',
        day: day({ id: 'd-2', employeeId: 'e-2', status: 'mission' }),
      }),
    ];
    const en = sheet({ permissions: ['attendance.view'], seed: seedSheet(rows) });
    expect(en).toContain('Substitute day');
    expect(en).toContain('Mission');
    const ar = sheet({ locale: 'ar', permissions: ['attendance.view'], seed: seedSheet(rows) });
    expect(ar).toContain('بدل');
    expect(ar).toContain('مأمورية');
    // The words come from those two rows, not from anything the sheet draws regardless.
    const neither = sheet({ permissions: ['attendance.view'] });
    expect(neither).not.toContain('Substitute day');
    expect(neither).not.toContain('Mission');
  });

  it('writes the comment beside «أخرى», and gives it a tile of its own', () => {
    const rows = [
      sheetRow({
        status: 'other',
        comment: 'تدريب في البنك المركزي',
        day: day({ status: 'other', flags: ['overriddenByManager'] }),
      }),
    ];
    const ar = sheet({
      locale: 'ar',
      permissions: ['attendance.view'],
      seed: (qc) => {
        seedSheet(rows)(qc);
        counted({ other: 1 })(qc);
      },
    });
    expect(text(ar)).toContain('أخرى |1|');
    expect(ar).toContain('تدريب في البنك المركزي');
    expect(sheet({ permissions: ['attendance.view'] })).not.toContain('Other');
  });
});

describe('the day decision dialog', () => {
  // `Dialog` portals to `document.body`, which this suite has none of; the portal is a stand-in
  // above, and the body is lent only while these cases draw it.
  beforeAll(() => {
    (globalThis as Record<string, unknown>).document = { body: {} };
  });
  afterAll(() => {
    delete (globalThis as Record<string, unknown>).document;
  });

  const dialog = (
    locale: Locale = 'en',
    chosen: { type?: string; substituteFor?: string; reason?: string } = {},
    row: Partial<AttendanceSheetRowDto> = {},
    workingTimes = true,
  ): string => {
    // The dialog's own state, in the order it declares it: the type, then the replaced date, then
    // the reason (both of those start empty, so the first empty seed is the date).
    seeds.list = [
      ...(chosen.type === undefined
        ? []
        : [{ when: (initial: unknown) => initial === 'markPresent', value: chosen.type }]),
      ...(chosen.substituteFor === undefined && chosen.reason === undefined
        ? []
        : [
            { when: (initial: unknown) => initial === '', value: chosen.substituteFor ?? '' },
            { when: (initial: unknown) => initial === '', value: chosen.reason ?? '' },
          ]),
    ];
    const html = render(<DayDecisionDialog row={sheetRow(row)} onClose={() => undefined} />, {
      locale,
      ...(workingTimes ? { seed: inForce } : {}),
    });
    seeds.list = [];
    return html;
  };

  /** The submit button's opening tag. */
  const submitOf = (html: string, label: string): string =>
    new RegExp(`<button[^>]*>(?:(?!<button).)*?${label}`, 'su').exec(html)?.[0].split('>')[0] ?? '';

  it('offers the three outcomes beside the three decisions it already had', () => {
    const en = dialog();
    expect(en).toContain('<option value="markRest">Record a rest day</option>');
    expect(en).toContain('<option value="markSubstitute">Record a substitute day</option>');
    expect(en).toContain('<option value="markMission">Record a mission</option>');
    const ar = dialog('ar');
    expect(ar).toContain('<option value="markRest">تسجيل راحة</option>');
    expect(ar).toContain('<option value="markSubstitute">تسجيل يوم بدل</option>');
    expect(ar).toContain('<option value="markMission">تسجيل مأمورية</option>');
  });

  it('proposes nine to five only while working times are in force', () => {
    expect(dialog('en', { type: 'editTimes' })).toContain('value="09:00"');
    const off = dialog('en', { type: 'editTimes' }, {}, false);
    expect(off).toContain('type="time"');
    expect(off).not.toMatch(/value="(09:00|17:00)"/);
  });

  it('asks a «بدل» for the day it replaces, and for no times', () => {
    const html = dialog('en', { type: 'markSubstitute' });
    expect(html).toContain('type="date"');
    expect(html).toContain('aria-label="In place of"');
    expect(html).toContain('The day worked that this substitute day replaces.');
    expect(html).not.toContain('type="time"');
    // The row has device punches, which are kept: said before the outcome is recorded.
    expect(html).toContain('This day already carries device punches.');
    // Nothing chosen yet, so nothing can be sent.
    expect(submitOf(html, 'Record the decision')).toContain('disabled=""');
  });

  it('says punches are kept only on a day that has some', () => {
    // The nightly compute stores a row for a day nobody punched too, so a stored day is no
    // evidence; the usual day for these outcomes is exactly that one.
    for (const type of ['markAbsent', 'markRest', 'markSubstitute', 'markMission']) {
      const quiet = dialog(
        'en',
        { type },
        {
          status: 'noRecord',
          day: day({ status: 'noRecord', firstInAt: null, lastOutAt: null }),
          arrivedLateMinutes: null,
          completedShift: false,
          punchCount: 0,
        },
      );
      expect(quiet, type).not.toContain('This day already carries device punches.');
      const punched = dialog('en', { type }, { punchCount: 1 });
      expect(punched, type).toContain('This day already carries device punches.');
    }
  });

  it('asks a rest day and a mission for no times and no date', () => {
    for (const type of ['markRest', 'markMission']) {
      const html = dialog('en', { type });
      expect(html, type).not.toContain('type="time"');
      expect(html, type).not.toContain('type="date"');
    }
  });

  it('refuses a «بدل» in place of its own day, and accepts one in place of another', () => {
    const same = dialog('en', {
      type: 'markSubstitute',
      substituteFor: TODAY,
      reason: 'worked the holiday instead',
    });
    expect(same).toContain('A day cannot stand in for itself.');
    expect(submitOf(same, 'Record the decision')).toContain('disabled=""');

    const other = dialog('en', {
      type: 'markSubstitute',
      substituteFor: '2026-01-02',
      reason: 'worked the holiday instead',
    });
    expect(other).not.toContain('A day cannot stand in for itself.');
    expect(submitOf(other, 'Record the decision')).not.toContain('disabled=""');
  });
});

describe('the regularization queue reflects the two-step chain', () => {
  const queue = (
    rows: AttendanceRegularizationDto[],
    locale: Locale = 'en',
    permissions = ['attendance.decideRegularization'],
    path = '/attendance/regularizations',
  ): string =>
    render(<RegularizationQueuePage />, {
      locale,
      permissions,
      path,
      seed: (qc) => qc.setQueryData(listKey('hr', 'attendancePendingRegularizations', {}), rows),
    });

  it('shows both pending steps as awaiting a decision', () => {
    const html = queue([
      regularization({ status: 'pendingManager' }),
      regularization({ id: 'r-2', status: 'pendingHr' }),
    ]);
    expect(html).toContain('Awaiting manager');
    expect(html).toContain('Awaiting HR');
    // Two rows, each with its own approve/reject pair.
    expect([...html.matchAll(/Approve</g)]).toHaveLength(2);
    expect([...html.matchAll(/Reject</g)]).toHaveLength(2);
  });

  it('is a manager’s list alone, with none of HR’s keys, whatever tab a link names', () => {
    const mine = [regularization({ status: 'pendingManager' })];
    for (const path of ['', '?tab=all', '?tab=decisions']) {
      const html = queue(mine, 'en', [], `/attendance/regularizations${path}`);
      expect(html, path).toContain('Approve<');
      expect(html, path).not.toContain('role="tablist"');
    }
    const hr = queue(mine);
    expect(hr).toContain('All requests');
    expect(hr).not.toContain('Change log');
  });

  it('offers no decision on a request that is already decided', () => {
    for (const status of ['approved', 'rejected', 'cancelled'] as const) {
      const html = queue([regularization({ status })]);
      expect(html, status).not.toContain('Reject<');
    }
  });

  it('marks a correction that landed after the freeze', () => {
    const html = queue([regularization({ status: 'approved', postFreeze: true })]);
    expect(html).toContain('After freeze');
  });

  it('renders Arabic copy in Arabic', () => {
    const html = queue([regularization()], 'ar');
    expect(html).toContain('تسويات الحضور');
    expect(html).toContain('بانتظار المدير');
  });
});

describe('My Attendance is self-service only', () => {
  const mine = (options: Parameters<typeof render>[1] = {}): string =>
    render(<MyAttendancePage />, {
      path: '/attendance/me',
      seed: (qc) => {
        qc.setQueryData(
          listKey('hr', 'attendanceMyDays', { ...PERIOD, page: 1, pageSize: DAYS_PAGE }),
          paged([day()]),
        );
        qc.setQueryData(
          listKey('hr', 'attendanceEmployeeSummary', { ...PERIOD, me: 1 }),
          summary(),
        );
        qc.setQueryData(
          listKey('hr', 'attendanceMyRegularizations', { page: 1, pageSize: 25 }),
          paged([regularization()]),
        );
      },
      ...options,
    });

  it('renders my month and my requests', () => {
    const html = mine({ permissions: ['attendance.view'] });
    expect(html).toContain('My attendance');
    expect(html).toContain('7:40');
    expect(html).toContain('device failure at the branch gate');
  });

  // The employee sees their own request but decides nothing — C7 in the markup.
  it('never offers a decision on my own request', () => {
    const html = mine({
      permissions: ['attendance.view', 'attendance.decideRegularization'],
    });
    expect(html).not.toContain('Reject<');
  });

  it('leads a manager to what waits for their decision, and nobody else', () => {
    expect(mine()).not.toContain('/attendance/regularizations');
    const html = render(<MyAttendancePage />, {
      path: '/attendance/me',
      permissions: ['attendance.view'],
      seed: (qc) =>
        qc.setQueryData(listKey('hr', 'attendancePendingRegularizations', {}), [
          regularization({ status: 'pendingManager' }),
        ]),
    });
    expect(html).toContain('href="/attendance/regularizations"');
    expect(html).toContain('Corrections awaiting your decision (1)');
  });

  it('offers filing only to a holder of attendance.requestRegularization', () => {
    expect(
      mine({ permissions: ['attendance.view', 'attendance.requestRegularization'] }),
    ).toContain('Request a correction');
    expect(mine({ permissions: ['attendance.view'] })).not.toContain('Request a correction');
  });

  it('explains itself when the login has no employee record', () => {
    const html = mine({ permissions: ['attendance.view'], employeeId: null });
    expect(html).toContain('not linked to an employee record');
  });
});

describe('the employee period', () => {
  const month = (
    rows: AttendanceEmployeeDayDto[],
    options: {
      locale?: Locale;
      figures?: AttendanceEmployeeSummaryDto;
      permissions?: string[];
      workingTimes?: boolean;
    } = {},
  ): string =>
    render(<EmployeeMonthPage />, {
      locale: options.locale ?? 'en',
      permissions: options.permissions ?? ['attendance.view'],
      path: `/attendance/employees/e-1?from=${PERIOD.from}&to=${PERIOD.to}`,
      seed: (qc) => {
        if (options.workingTimes ?? true) inForce(qc);
        // The resolved period, keyed as the page asks for it: no page or pageSize, because the
        // answer is one entry per calendar DATE rather than a page of stored rows.
        qc.setQueryData(
          listKey('hr', 'attendanceEmployeePeriod', {
            from: PERIOD.from,
            to: PERIOD.to,
            employeeId: 'e-1',
          }),
          rows,
        );
        qc.setQueryData(
          listKey('hr', 'attendanceEmployeeSummary', {
            employeeId: 'e-1',
            from: PERIOD.from,
            to: PERIOD.to,
          }),
          options.figures ?? summary(),
        );
      },
    });

  /**
   * A DATE AS THE SERVER RESOLVES IT. The screen is handed one of these per calendar day now, not
   * a page of stored rows — which is the fix: a date with no row used to be absent from the answer,
   * so the month skipped exactly the days that had punches and no recompute.
   */
  const resolved = (
    over: Partial<Omit<AttendanceEmployeeDayDto, 'figures'>> & {
      workedMinutes?: number;
      lateMinutes?: number;
    } = {},
  ): AttendanceEmployeeDayDto => {
    const { workedMinutes = 450, lateMinutes = 0, ...rest } = over;
    const firstInAt =
      'firstInAt' in rest ? (rest.firstInAt ?? null) : `${PERIOD.from}T06:40:00.000Z`;
    const lastOutAt =
      'lastOutAt' in rest ? (rest.lastOutAt ?? null) : `${PERIOD.from}T14:10:00.000Z`;
    return {
      date: PERIOD.from,
      status: 'present',
      comment: null,
      arrivedLateMinutes: null,
      completedShift: false,
      expectedStartAt: null,
      expectedEndAt: null,
      provisional: false,
      frozen: false,
      flags: [],
      approvedOvertimeMinutes: 0,
      punches: [],
      repeatCount: 0,
      checkInCount: 0,
      checkOutCount: 0,
      ...rest,
      firstInAt,
      lastOutAt,
      // Through `figuresOf`, so a fixture with no check-out carries the server's blanks — which is
      // what the «حضر فقط» case below is checking the screen does with them.
      figures: figuresOf({
        firstInAt,
        lastOutAt,
        workedMinutes,
        lateMinutes,
        shortfallMinutes: 0,
        earlyLeaveMinutes: 0,
        overtimeMinutes: 0,
        requiredMinutes: 480,
      }),
    };
  };

  it('leads with who it is about and the figures the server computed', () => {
    const html = month([resolved()]);
    expect(html).toContain('سارة أحمد');
    expect(html).toContain('EMP-0007');
    // The six figures, in the words the design uses — and the day behind them.
    expect(html).toContain('Days present');
    expect(html).toContain('Usual arrival');
    expect(html).toContain('On time');
    const text = html.replace(/<[^>]+>/g, '');
    expect(text).toContain('1/1');
    expect(text).toContain('9:20 AM');
    expect(text).toContain('7:40');
  });

  it('writes what an «أخرى» day was on a line of its own, scanned or not', () => {
    const written = { status: 'other', comment: 'Training at the bank' } as const;
    const line = /<p class="basis-full[^"]*">Training at the bank<\/p>/g;
    const quiet = { firstInAt: null, lastOutAt: null, punches: [] };
    for (const over of [{}, quiet])
      expect(month([resolved({ ...written, ...over })]).match(line)).toHaveLength(1);
  });

  // The round-2 pictures caught «{{n}} يومًا» on the period picker: the preset was handed no
  // days. They come from the window itself, a count in the reader's digits («الأرقام»).
  it('names every period preset with its figure filled in, in the reader’s digits', () => {
    for (const locale of ['ar', 'en'] as const) {
      const html = month([resolved()], { locale });
      expect(html).not.toContain('{{');
      expect(html).toContain(translate(locale, 'attendance.period.last30', { n: LAST_N_DAYS }));
      for (const key of ['thisMonth', 'lastMonth', 'custom'] as const)
        expect(html).toContain(translate(locale, `attendance.period.${key}`));
    }
    expect(translate('ar', 'attendance.period.last30', { n: LAST_N_DAYS })).toBe('30 يومًا');
    expect(translate('en', 'attendance.period.last30', { n: LAST_N_DAYS })).toBe('30 days');
    const arabic = withReaderDigits('arab', () => month([resolved()], { locale: 'ar' }));
    expect(arabic).toContain('٣٠ يومًا');
    expect(arabic).not.toContain('{{');
  });

  it('shows no figures at all until the server has sent them', () => {
    // A screen of zeros reads as «لم يحضر ولا يومًا», which is a claim about the person rather
    // than about a request still in flight.
    const html = render(<EmployeeMonthPage />, {
      permissions: ['attendance.view'],
      path: `/attendance/employees/e-1?from=${PERIOD.from}&to=${PERIOD.to}`,
      seed: () => undefined,
    });
    expect(html).toContain('Loading');
    expect(html).not.toContain('Days present');
  });

  it('says a day with a check-in and no check-out is exactly that', () => {
    // A FIXED PAST MONTH, so the assertion does not depend on what today happens to be: the same
    // stored `checkedIn` reads «في العمل» on today's line and «دخول فقط» on a finished day, and
    // this is the finished one.
    const past = { from: '2026-10-01', to: '2026-10-31' };
    const html = render(<EmployeeMonthPage />, {
      permissions: ['attendance.view'],
      path: `/attendance/employees/e-1?from=${past.from}&to=${past.to}`,
      seed: (qc) => {
        qc.setQueryData(listKey('hr', 'attendanceEmployeePeriod', { ...past, employeeId: 'e-1' }), [
          resolved({
            date: '2026-10-05',
            status: 'checkedIn',
            firstInAt: '2026-10-05T07:20:00.000Z',
            lastOutAt: null,
            workedMinutes: 0,
            lateMinutes: 0,
          }),
        ]);
        qc.setQueryData(
          listKey('hr', 'attendanceEmployeeSummary', { employeeId: 'e-1', ...past }),
          summary({ ...past, incompleteDays: 1, avgWorkedMinutes: null, totalWorkedMinutes: 0 }),
        );
      },
    });
    expect(html).toContain('Checked in only');
    // And no invented hours anywhere on it.
    expect(html).toContain('No complete days in this period.');
  });

  it('keeps a date the engine concluded nothing about, and says so', () => {
    // The calendar lays its weeks out by position, so a missing date would shift every cell after
    // it onto the wrong weekday. The date stays and reads «لا يوجد سجل» rather than «يوم راحة».
    const html = month([]);
    expect(html).toContain('No record');
  });

  it('offers the per-day decision only to a holder of attendance.decide', () => {
    expect(
      month([resolved()], { permissions: ['attendance.view', 'attendance.decide'] }),
    ).toContain('Decide');
    expect(month([resolved()])).not.toContain('Decide');
  });

  it('offers the export only to a holder of attendance.export', () => {
    expect(
      month([resolved()], { permissions: ['attendance.view', 'attendance.export'] }),
    ).toContain('Export CSV');
    expect(month([resolved()])).not.toContain('Export CSV');
  });

  it('draws no lateness line for somebody nobody has rostered', () => {
    const html = month([resolved()], { figures: summary({ dayStart: null, graceMinutes: 0 }) });
    expect(html).toContain('No working hours are set for this employee');
    expect(html).not.toContain('Late after');
  });

  it('is a check-in and a check-out while working times are off', () => {
    const figures = summary({
      dayStart: null,
      graceMinutes: 0,
      lateDays: 0,
      lateMinutesTotal: 0,
      shortfallMinutesTotal: 0,
    });
    const html = month([resolved()], { figures, workingTimes: false });
    const text = html.replace(/<[^>]+>/g, '|');
    expect(text).toContain('9:20 AM');
    // The hours worked keep their place on the calendar with no expected hours to fill a bar against,
    // written as a duration: «7:30» under two clock times would read as a third.
    expect(text).toContain('7h 30m');
    for (const word of ['On time', 'Late', 'late', 'Left early', 'Expected', 'working hours'])
      expect(text, word).not.toContain(word);
    // A month closed before the switch still says how late it was.
    expect(month([resolved()], { figures: summary(), workingTimes: false })).toContain('On time');
  });

  it('keeps the legend of a day closed as an early leave, though nobody was late that month', () => {
    const early = month([resolved({ status: 'earlyLeave' })], {
      figures: summary({ lateDays: 0, lateMinutesTotal: 0 }),
      workingTimes: false,
    });
    expect(early.replace(/<[^>]+>/g, '|')).toMatch(/\|Late\|+1\|/);
  });

  it('shows no money, anywhere', () => {
    expect(month([resolved()])).not.toMatch(/ج\.م|EGP|جنيه/);
  });

  it('renders Arabic copy in Arabic', () => {
    const html = month([resolved()], { locale: 'ar' });
    expect(html).toContain('السجل اليومي');
    expect(html).toContain('أيام الحضور');
    expect(html).toContain('الشهر في لمحة');
  });
});
