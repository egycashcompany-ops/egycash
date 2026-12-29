// The allow-list (offline-mode design §3.1, §3.6, §6): what the copy may hold, pinned.
//
// - Every `apps/web/src/modules/*/offline.ts` is imported and registered, and the whole registered
//   set (reads and routes) is pinned here: a module that starts registering fails this spec until
//   the pin is edited and reviewed.
// - Each read's `shapeVersion`, and `ME_SHAPE_VERSION`, is pinned beside a COMPLETE fixture of the
//   entry's contract type (every field, nested ones included: `Complete<Dto>`) and the hash of that
//   fixture's shape. A contract change breaks the fixture's typecheck; mending the fixture changes
//   the hash; the pinned hash then fails until the version is raised with it.
// - The exact keys pass, each claimed by exactly one read; HR's variants without `me: 1`, another
//   employee's balances, prefixes, and every key §3.6 keeps out of the copy fail.
// - Every route loads the very chunk App.tsx lazy-loads for it, and App.tsx calls each module's
//   `registerOffline()` at start-up.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  type AttendanceEmployeeDayDto,
  type AttendanceEmployeeSummaryDto,
  type AttendanceRegularizationDto,
  type LeaveBalanceDto,
  type LeaveTypeDto,
  type MeDto,
  type MyApplicationCategoryDto,
  type MyEmployeeSummaryDto,
  type Paginated,
} from '@ecms/contracts';
import { type QueryClient, type QueryKey } from '@tanstack/react-query';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ME_SHAPE_VERSION,
  exactly,
  isAllowed,
  offlineReadById,
  offlineReadFor,
  offlineReads,
  offlineRoutes,
  registerOfflineReads,
  registerOfflineRoutes,
  resetOfflineRegistry,
  type OfflineRead,
} from './allow-list';

// ── The modules' registrations ──────────────────────────────────────────────────────────────────

const MODULES = import.meta.glob<{ registerOffline?: unknown }>('../../modules/*/offline.ts', {
  eager: true,
});

const registerEveryModule = (): void => {
  for (const module of Object.values(MODULES)) {
    if (typeof module.registerOffline === 'function') (module.registerOffline as () => void)();
  }
};

beforeAll(() => {
  resetOfflineRegistry();
  registerEveryModule();
});

afterAll(() => {
  resetOfflineRegistry();
});

// ── Complete fixtures ───────────────────────────────────────────────────────────────────────────

/** Every field required, at every depth: a fixture of it names every field the type has. */
type Complete<T> = T extends readonly (infer Item)[]
  ? Complete<Item>[]
  : T extends object
    ? { [Field in keyof T]-?: Complete<Exclude<T[Field], undefined>> }
    : T;

const ME_FIXTURE = {
  id: 'user-1',
  email: 'person@example.com',
  username: 'E1001',
  mustChangePassword: false,
  name: { firstName: { ar: 'أحمد', en: 'Ahmed' }, lastName: { ar: 'علي', en: 'Ali' } },
  locale: 'ar',
  navLayout: 'launchpad',
  theme: 'system',
  digits: 'latn',
  branchId: 'branch-1',
  branchIds: ['branch-1'],
  employeeId: 'emp-own',
  permissions: { 'leave.view': 'own' },
  isPrivileged: false,
  flags: { someFlag: true },
  totpEnabled: false,
  external: { moduleId: 'gold', subjectType: 'customer', subjectId: 'c-1', label: 'Label' },
  offlineEnabled: true,
} satisfies Complete<MeDto>;

const MY_APPLICATIONS_FIXTURE = [
  {
    id: 'category-1',
    name: { ar: 'الموارد البشرية', en: 'Human resources' },
    icon: 'users',
    applications: [
      {
        id: 'app-1',
        name: { ar: 'حضوري', en: 'My attendance' },
        icon: 'clock',
        route: '/attendance/me',
        personal: true,
      },
    ],
    sections: [
      {
        id: 'section-1',
        name: { ar: 'الإجازات', en: 'Leave' },
        applications: [
          {
            id: 'app-2',
            name: { ar: 'إجازاتي', en: 'My leave' },
            icon: 'calendar',
            route: '/leave',
            personal: true,
          },
        ],
      },
    ],
  },
] satisfies Complete<MyApplicationCategoryDto[]>;

const MY_SUMMARY_FIXTURE = {
  employeeId: 'emp-own',
  code: 'E1001',
  fullNameAr: 'أحمد علي',
  fullNameEn: 'Ahmed Ali',
  birthDate: '1990-01-31',
  hasPhoto: true,
  photoFileId: 'file-1',
  jobTitle: { ar: 'محاسب', en: 'Accountant' },
  department: { ar: 'المالية', en: 'Finance' },
  branch: { ar: 'القاهرة', en: 'Cairo' },
  operatingBranch: { ar: 'المعادي', en: 'Maadi' },
} satisfies Complete<MyEmployeeSummaryDto>;

const MY_ATTENDANCE_PERIOD_FIXTURE = [
  {
    date: '2026-12-01',
    status: 'present',
    comment: null,
    firstInAt: '2026-12-01T07:00:00.000Z',
    lastOutAt: '2026-12-01T15:00:00.000Z',
    figures: {
      workedMinutes: 480,
      lateMinutes: 0,
      shortfallMinutes: 0,
      earlyLeaveMinutes: 0,
      overtimeMinutes: 0,
      requiredMinutes: 480,
    },
    arrivedLateMinutes: 0,
    completedShift: false,
    expectedStartAt: '2026-12-01T07:00:00.000Z',
    expectedEndAt: '2026-12-01T15:00:00.000Z',
    provisional: false,
    frozen: false,
    flags: ['manualPunch'],
    approvedOvertimeMinutes: 0,
    punches: [
      {
        at: '2026-12-01T07:00:00.000Z',
        direction: 'in',
        source: 'device',
        role: 'arrival',
        deviceId: 'serial-1',
        deviceName: 'Gate',
        branchName: { ar: 'القاهرة', en: 'Cairo' },
        place: {
          areaId: 'area-1',
          areaName: 'المقر الرئيسي',
          lat: 30.0444,
          lng: 31.2357,
          accuracyMeters: 12,
        },
      },
    ],
    repeatCount: 0,
    checkInCount: 1,
    checkOutCount: 1,
  },
] satisfies Complete<AttendanceEmployeeDayDto[]>;

const MY_ATTENDANCE_SUMMARY_FIXTURE = {
  from: '2026-12-01',
  to: '2026-12-15',
  employeeName: 'أحمد علي',
  employeeCode: 'E1001',
  daysPresent: 10,
  daysExpected: 11,
  usualArrival: 420,
  usualDeparture: 900,
  avgWorkedMinutes: 480,
  totalWorkedMinutes: 4800,
  lateDays: 1,
  lateDoneDays: 0,
  lateMinutesTotal: 12,
  shortfallMinutesTotal: 12,
  absentDays: 1,
  incompleteDays: 0,
  dayStart: 420,
  graceMinutes: 15,
  lastPunchAt: '2026-12-15T07:00:00.000Z',
  noRecordDays: 0,
  noScheduleDays: 0,
  firstPunchAt: '2024-01-02T07:00:00.000Z',
} satisfies Complete<AttendanceEmployeeSummaryDto>;

const MY_REGULARIZATIONS_FIXTURE = {
  items: [
    {
      id: 'reg-1',
      employeeId: 'emp-own',
      workDate: '2026-12-02',
      proposedInAt: '2026-12-02T07:00:00.000Z',
      proposedOutAt: '2026-12-02T15:00:00.000Z',
      reason: 'Forgot to scan',
      status: 'pendingManager',
      postFreeze: false,
      direct: false,
      managerDecidedBy: 'user-2',
      managerDecidedAt: '2026-12-03T07:00:00.000Z',
      managerComment: 'ok',
      hrDecidedBy: 'user-3',
      hrDecidedAt: '2026-12-04T07:00:00.000Z',
      hrComment: 'ok',
      branchId: 'branch-1',
      version: 0,
      createdAt: '2026-12-02T16:00:00.000Z',
      updatedAt: '2026-12-02T16:00:00.000Z',
      employeeCode: 'E1001',
      employeeName: 'أحمد علي',
    },
  ],
  meta: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 },
} satisfies Complete<Paginated<AttendanceRegularizationDto>>;

const MY_LEAVE_BALANCES_FIXTURE = [
  {
    typeId: 'type-1',
    typeCode: 'ANNUAL',
    year: 2026,
    granted: 21,
    carriedOver: 0,
    adjusted: 0,
    reserved: 1,
    consumed: 5,
    available: 15,
  },
] satisfies Complete<LeaveBalanceDto[]>;

const LEAVE_TYPES_FIXTURE = [
  {
    id: 'type-1',
    code: 'ANNUAL',
    name: { ar: 'اعتيادية', en: 'Annual' },
    payModel: 'tiered',
    payTiers: [{ days: 30, payRate: 100 }],
    balanceSource: 'self',
    balanceTypeId: 'type-1',
    baseDays: 21,
    entitlementSteps: [{ afterServiceYears: 10, days: 30 }],
    ageStepAge: 50,
    ageStepDays: 30,
    minServiceMonths: 6,
    gender: 'female',
    maxPerService: 3,
    allowedDuringProbation: false,
    maxConsecutiveDays: 15,
    requiresAttachment: false,
    attachmentStage: 'beforeApproval',
    allowHalfDay: true,
    countingMode: 'workdays',
    affectsEmployeeStatus: false,
    statusThresholdDays: 30,
    approvalShape: 'managerThenHr',
    carryoverMode: 'cap',
    carryoverCapDays: 7,
    carryoverExpiryMonths: 3,
    negativeCapDays: 0,
    active: true,
    sortOrder: 1,
    version: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
] satisfies Complete<LeaveTypeDto[]>;

/** A fixture's shape: its field names and JSON kinds, never its values. */
const shapeOf = (value: unknown): unknown => {
  if (value === null) return 'null';
  if (Array.isArray(value)) return value.map(shapeOf);
  if (typeof value === 'object') {
    const object = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(object)
        .sort()
        .map((field) => [field, shapeOf(object[field])]),
    );
  }
  return typeof value;
};

const shapeHash = (fixture: unknown): string =>
  createHash('sha256')
    .update(JSON.stringify(shapeOf(fixture)))
    .digest('hex')
    .slice(0, 16);

/**
 * THE PIN. Each entry's version and the hash of its fixture's shape. A change to an entry's
 * contract type raises its `shapeVersion` (in `allow-list.ts` or the module's `offline.ts`) and
 * then this row: the version and the new hash together, reviewed together.
 */
const PINS: Record<string, { shapeVersion: number; fixture: unknown; shapeHash: string }> = {
  // 2: `MeDto.digits` («الأرقام», 8 December 2026).
  me: { shapeVersion: 2, fixture: ME_FIXTURE, shapeHash: '50d0bb772f1d6045' },
  'platform.myApplications': {
    shapeVersion: 1,
    fixture: MY_APPLICATIONS_FIXTURE,
    shapeHash: 'b433e6c91ede68f7',
  },
  'hr.mySummary': { shapeVersion: 2, fixture: MY_SUMMARY_FIXTURE, shapeHash: '5b3ff761fad7eb7f' },
  // 4: `comment`, null in the employee's own days (29 December 2026).
  'hr.myAttendancePeriod': {
    shapeVersion: 4,
    fixture: MY_ATTENDANCE_PERIOD_FIXTURE,
    shapeHash: '89872818e22e6fb3',
  },
  'hr.myAttendanceSummary': {
    shapeVersion: 2,
    fixture: MY_ATTENDANCE_SUMMARY_FIXTURE,
    shapeHash: '78baeef8e62810dc',
  },
  'hr.myRegularizations': {
    shapeVersion: 1,
    fixture: MY_REGULARIZATIONS_FIXTURE,
    shapeHash: 'f8a147b0271a2fb0',
  },
  'hr.myLeaveBalances': {
    shapeVersion: 1,
    fixture: MY_LEAVE_BALANCES_FIXTURE,
    shapeHash: 'bdd91e7adc49fa80',
  },
  // 2: the notice, past-days and yearly and per-time limits left the type (23 December 2026).
  'hr.leaveTypes': { shapeVersion: 2, fixture: LEAVE_TYPES_FIXTURE, shapeHash: '4aba4d801730e787' },
};

describe('the registered set', () => {
  it('is registered by every module that has an offline.ts, through registerOffline', () => {
    expect(Object.keys(MODULES)).toEqual(['../../modules/hr/offline.ts']);
    for (const module of Object.values(MODULES)) {
      expect(typeof module.registerOffline).toBe('function');
    }
  });

  it('is pinned: the reads, in order', () => {
    expect(offlineReads().map((read) => read.id)).toEqual([
      'platform.myApplications',
      'hr.mySummary',
      'hr.myAttendancePeriod',
      'hr.myAttendanceSummary',
      'hr.myRegularizations',
      'hr.myLeaveBalances',
      'hr.leaveTypes',
    ]);
  });

  it('is pinned: the routes', () => {
    expect(offlineRoutes().map((route) => route.path)).toEqual([
      '/',
      '/attendance',
      '/attendance/me',
      '/leave',
      '/employees/me',
    ]);
  });

  it('registering again replaces, and adds nothing', () => {
    registerEveryModule();
    expect(offlineReads()).toHaveLength(7);
    expect(offlineRoutes()).toHaveLength(5);
  });
});

describe('shape versions', () => {
  it('ME_SHAPE_VERSION is pinned beside a complete MeDto', () => {
    expect(ME_SHAPE_VERSION).toBe(PINS['me']?.shapeVersion);
  });

  it.each(Object.keys(PINS).filter((id) => id !== 'me'))(
    '%s is pinned beside a complete fixture of its contract type',
    (id) => {
      expect(offlineReadById(id)?.shapeVersion).toBe(PINS[id]?.shapeVersion);
    },
  );

  it.each(Object.keys(PINS))(
    "%s's fixture has the pinned shape: a changed contract type raises the version",
    (id) => {
      const pin = PINS[id];
      expect(pin, id).toBeDefined();
      expect(shapeHash(pin?.fixture), `${id}: raise its shapeVersion, then this pin`).toBe(
        pin?.shapeHash,
      );
    },
  );

  it('a shape hash reads field names and kinds, not values', () => {
    expect(shapeHash({ a: 1, b: 'x' })).toBe(shapeHash({ b: 'y', a: 2 }));
    expect(shapeHash({ a: 1 })).not.toBe(shapeHash({ a: '1' }));
    expect(shapeHash({ a: 1 })).not.toBe(shapeHash({ a: 1, b: null }));
    expect(shapeHash([{ a: { b: 1 } }])).not.toBe(shapeHash([{ a: { c: 1 } }]));
  });
});

// ── The keys ────────────────────────────────────────────────────────────────────────────────────

/** 2026-12-15, noon in Cairo. */
const NOW = Date.parse('2026-12-15T10:00:00.000Z');
const DAY = 86_400_000;
const EMP = 'emp-own';
const OTHER = 'emp-other';
const ME: MeDto = { ...ME_FIXTURE, external: null, employeeId: EMP };

const THIS_MONTH = { from: '2026-12-01', to: '2026-12-15' };
const LAST_MONTH = { from: '2026-11-01', to: '2026-11-30' };

/** Each exact key, and the one read that claims it at NOW. */
const EXACT: Array<[QueryKey, string]> = [
  [['me', 'applications'], 'platform.myApplications'],
  [['hr', 'employees', 'me', 'summary'], 'hr.mySummary'],
  [['hr', 'attendanceEmployeePeriod', 'list', { ...THIS_MONTH, me: 1 }], 'hr.myAttendancePeriod'],
  [['hr', 'attendanceEmployeePeriod', 'list', { ...LAST_MONTH, me: 1 }], 'hr.myAttendancePeriod'],
  [['hr', 'attendanceEmployeeSummary', 'list', { ...THIS_MONTH, me: 1 }], 'hr.myAttendanceSummary'],
  [['hr', 'attendanceEmployeeSummary', 'list', { ...LAST_MONTH, me: 1 }], 'hr.myAttendanceSummary'],
  [
    ['hr', 'attendanceMyRegularizations', 'list', { page: 1, pageSize: 25 }],
    'hr.myRegularizations',
  ],
  [['hr', 'leave', 'balances', EMP, 'current'], 'hr.myLeaveBalances'],
  [['hr', 'leaveTypes', 'list', {}], 'hr.leaveTypes'],
];

describe('the exact keys', () => {
  it.each(EXACT)('%j is claimed by %s alone', (key, id) => {
    expect(offlineReadFor(key, ME, NOW)?.id).toBe(id);
    expect(offlineReads().filter((read) => read.matches(key, ME, NOW))).toHaveLength(1);
    expect(isAllowed(key, ME, NOW)).toBe(true);
  });

  it('match whatever order their fields are written in', () => {
    const key = [
      'hr',
      'attendanceEmployeePeriod',
      'list',
      { me: 1, to: '2026-12-15', from: '2026-12-01' },
    ];
    expect(isAllowed(key, ME, NOW)).toBe(true);
  });
});

describe('the attendance months', () => {
  const period = (from: string, to: string): QueryKey => [
    'hr',
    'attendanceEmployeePeriod',
    'list',
    { from, to, me: 1 },
  ];

  it('are the current and the previous Cairo month, the current one ending today', () => {
    expect(isAllowed(period('2026-12-01', '2026-12-15'), ME, NOW)).toBe(true);
    expect(isAllowed(period('2026-11-01', '2026-11-30'), ME, NOW)).toBe(true);
    expect(isAllowed(period('2026-10-01', '2026-10-31'), ME, NOW)).toBe(false);
    expect(isAllowed(period('2026-12-01', '2026-12-31'), ME, NOW)).toBe(false);
    expect(isAllowed(period('2026-11-16', '2026-12-15'), ME, NOW)).toBe(false);
    expect(isAllowed(period('2026-12-15', '2026-12-15'), ME, NOW)).toBe(false);
  });

  it("yesterday's current month is claimed as of yesterday, not today", () => {
    const yesterday = period('2026-12-01', '2026-12-14');
    expect(isAllowed(yesterday, ME, NOW)).toBe(false);
    expect(isAllowed(yesterday, ME, NOW - DAY)).toBe(true);
  });

  it('turn at midnight in Cairo, not in UTC', () => {
    // 22:30 UTC on 31 December is 00:30 on 1 January in Cairo (UTC+2 in winter).
    const newYear = Date.parse('2026-12-31T22:30:00.000Z');
    expect(isAllowed(period('2027-01-01', '2027-01-01'), ME, newYear)).toBe(true);
    expect(isAllowed(period('2026-12-01', '2026-12-31'), ME, newYear)).toBe(true);
    expect(isAllowed(period('2026-11-01', '2026-11-30'), ME, newYear)).toBe(false);
    // An hour earlier it is still 31 December in Cairo: January is not yet a month of the copy.
    expect(isAllowed(period('2027-01-01', '2027-01-01'), ME, newYear - 3_600_000)).toBe(false);
    expect(isAllowed(period('2026-12-01', '2026-12-31'), ME, newYear - 3_600_000)).toBe(true);
  });
});

describe("HR's own variants, and nothing else", () => {
  it.each<[string, QueryKey]>([
    ['the period without me', ['hr', 'attendanceEmployeePeriod', 'list', THIS_MONTH]],
    ['the summary without me', ['hr', 'attendanceEmployeeSummary', 'list', THIS_MONTH]],
    [
      'the period of an employee',
      ['hr', 'attendanceEmployeePeriod', 'list', { ...THIS_MONTH, employeeId: OTHER }],
    ],
    [
      'the summary of an employee',
      ['hr', 'attendanceEmployeeSummary', 'list', { ...THIS_MONTH, employeeId: EMP }],
    ],
    [
      'the own period with a field more',
      ['hr', 'attendanceEmployeePeriod', 'list', { ...THIS_MONTH, me: 1, employeeId: OTHER }],
    ],
    [
      'the own period with me: 0',
      ['hr', 'attendanceEmployeePeriod', 'list', { ...THIS_MONTH, me: 0 }],
    ],
    [
      "HR's regularization queue",
      ['hr', 'attendanceRegularizations', 'list', { page: 1, pageSize: 25 }],
    ],
    [
      'my regularizations, page 2',
      ['hr', 'attendanceMyRegularizations', 'list', { page: 2, pageSize: 25 }],
    ],
    ["HR's day list", ['hr', 'attendanceDays', 'list', { employeeId: EMP }]],
    ['my days as a page', ['hr', 'attendanceMyDays', 'list', THIS_MONTH]],
    ['the leave types filtered', ['hr', 'leaveTypes', 'list', { active: true }]],
  ])('%s fails', (_label, key) => {
    expect(isAllowed(key, ME, NOW)).toBe(false);
  });
});

describe('the balances', () => {
  it("pass for the caller's own employee only", () => {
    expect(isAllowed(['hr', 'leave', 'balances', EMP, 'current'], ME, NOW)).toBe(true);
    expect(isAllowed(['hr', 'leave', 'balances', OTHER, 'current'], ME, NOW)).toBe(false);
    expect(
      isAllowed(['hr', 'leave', 'balances', OTHER, 'current'], { ...ME, employeeId: OTHER }, NOW),
    ).toBe(true);
  });

  it('fail for another year, and for an account with no employee', () => {
    expect(isAllowed(['hr', 'leave', 'balances', EMP, 2025], ME, NOW)).toBe(false);
    expect(
      isAllowed(['hr', 'leave', 'balances', EMP, 'current'], { ...ME, employeeId: null }, NOW),
    ).toBe(false);
    expect(
      isAllowed(['hr', 'leave', 'balances', 'null', 'current'], { ...ME, employeeId: null }, NOW),
    ).toBe(false);
  });
});

describe('what the copy never holds (§3.6)', () => {
  it.each<[string, QueryKey]>([
    ['the full profile', ['hr', 'employees', 'detail', 'me']],
    ["an employee's profile", ['hr', 'employees', 'detail', EMP]],
    ['the ID card', ['hr', 'employees', 'national-id-card', EMP]],
    ['my payslips', ['hr', 'myPayslips', 'list', { page: 1, pageSize: 25 }]],
    ["an employee's payslips", ['hr', 'employeePayslips', 'list', { employeeId: EMP }]],
    ['my loans', ['hr', 'employeeLoans', 'mine', {}]],
    ["an employee's loans", ['hr', 'employeeLoans', EMP, {}]],
    ['my adjustments', ['hr', 'myAdjustments', 'list', {}]],
    ["an employee's adjustments", ['hr', 'payrollAdjustments', EMP, {}]],
    ['my medical profile', ['hr', 'medicalProfiles', 'me']],
    ['my performance reviews', ['hr', 'myPerformanceReviews', 'list', {}]],
    ['the notifications inbox', ['notifications', 'inbox', 1, false]],
    ['the unread count', ['notifications', 'unread-count']],
    ['the notifications preview', ['notifications', 'preview']],
    ['the My Leave request list', ['hr', 'leave', 'list', { page: 1, pageSize: 25 }]],
    ['a leave request', ['hr', 'leave', 'detail', 'request-1']],
    ['the approvals inbox', ['hr', 'leave', 'pendingApprovals']],
    ['the sessions', ['platform', 'auth', 'sessions']],
    ['the passkeys', ['platform', 'auth', 'passkeys']],
    ['the session bootstrap', ['platform', 'auth', 'bootstrap']],
    ['the phone check-in status', ['hr', 'attendanceMobileMe']],
    ['the photo', ['hr', 'employeePhotos', 'me', 'file-1']],
    ['the IT car list', ['it', 'vehicleCheckCars', 'list']],
  ])('%s fails', (_label, key) => {
    expect(isAllowed(key, ME, NOW)).toBe(false);
  });

  it.each<[string, QueryKey]>([
    ['a module alone', ['hr']],
    ['the me prefix', ['me']],
    ['the summary prefix', ['hr', 'employees', 'me']],
    ['a feature prefix', ['hr', 'attendanceEmployeePeriod']],
    ['a list without its params', ['hr', 'leaveTypes', 'list']],
    ['an exact key with one more element', ['me', 'applications', 'extra']],
    ['the balances prefix', ['hr', 'leave', 'balances', EMP]],
    ['an empty key', []],
  ])('%s, a prefix or an extension, fails', (_label, key) => {
    expect(isAllowed(key, ME, NOW)).toBe(false);
  });
});

describe('the registry', () => {
  const read = (id: string, key: QueryKey): OfflineRead => ({
    id,
    shapeVersion: 1,
    matches: exactly(key),
    prefetch: async (_client: QueryClient) => undefined,
  });

  afterAll(() => {
    resetOfflineRegistry();
    registerEveryModule();
  });

  it('claims a key two reads claim for neither: an ambiguous key is never written', () => {
    registerOfflineReads([
      read('test.first', ['test', 'same']),
      read('test.second', ['test', 'same']),
    ]);
    expect(offlineReadFor(['test', 'same'], ME, NOW)).toBeNull();
    expect(isAllowed(['test', 'same'], ME, NOW)).toBe(false);
  });

  it('refuses a read with no id of its own, or no shape version', () => {
    expect(() => registerOfflineReads([read('me', ['x'])])).toThrow(TypeError);
    expect(() => registerOfflineReads([read('platform.myApplications', ['x'])])).toThrow(TypeError);
    expect(() => registerOfflineReads([read('no-dot', ['x'])])).toThrow(TypeError);
    expect(() => registerOfflineReads([{ ...read('test.zero', ['x']), shapeVersion: 0 }])).toThrow(
      TypeError,
    );
    expect(() =>
      registerOfflineReads([{ ...read('test.half', ['x']), shapeVersion: 1.5 }]),
    ).toThrow(TypeError);
  });

  it('refuses a route that is not one path, or is the platform’s', () => {
    const load = async (): Promise<unknown> => undefined;
    expect(() => registerOfflineRoutes([{ path: 'attendance', load }])).toThrow(TypeError);
    expect(() => registerOfflineRoutes([{ path: '/attendance/*', load }])).toThrow(TypeError);
    expect(() => registerOfflineRoutes([{ path: '/employees/:id', load }])).toThrow(TypeError);
    expect(() => registerOfflineRoutes([{ path: '/', load }])).toThrow(TypeError);
  });

  it('forgets the modules on reset, and keeps the platform’s own', () => {
    resetOfflineRegistry();
    expect(offlineReads().map((entry) => entry.id)).toEqual(['platform.myApplications']);
    expect(offlineRoutes().map((route) => route.path)).toEqual(['/']);
  });
});

// ── The routes ──────────────────────────────────────────────────────────────────────────────────

const APP = readFileSync(fileURLToPath(new URL('../app/App.tsx', import.meta.url)), 'utf8');

/**
 * The chunk each route opens with, as App.tsx names it. platform/offline and platform/app sit at
 * the same depth, so App.tsx's specifier is also this spec's.
 */
const CHUNKS: Record<string, { specifier: string; load: () => Promise<unknown> }> = {
  '/': { specifier: '../layout/AppShell', load: () => import('../layout/AppShell') },
  '/attendance': {
    specifier: '../../modules/hr/attendance/routes',
    load: () => import('../../modules/hr/attendance/routes'),
  },
  '/attendance/me': {
    specifier: '../../modules/hr/attendance/routes',
    load: () => import('../../modules/hr/attendance/routes'),
  },
  '/leave': {
    specifier: '../../modules/hr/leave-management/routes',
    load: () => import('../../modules/hr/leave-management/routes'),
  },
  '/employees/me': {
    specifier: '../../modules/hr/employee-management/routes',
    load: () => import('../../modules/hr/employee-management/routes'),
  },
};

describe('the routes', () => {
  it('each opens with a chunk App.tsx lazy-loads', () => {
    for (const { specifier } of Object.values(CHUNKS)) {
      expect(APP, specifier).toContain(`import('${specifier}')`);
    }
  });

  it('each loads the very module App.tsx loads for it, so Vite emits one chunk for both', async () => {
    for (const route of offlineRoutes()) {
      const chunk = CHUNKS[route.path];
      expect(chunk, route.path).toBeDefined();
      expect(await route.load(), route.path).toBe(await chunk?.load());
    }
  }, 60_000);
});

describe('start-up', () => {
  const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  it("calls each module's registerOffline from App.tsx, eagerly, at the top level", () => {
    for (const path of Object.keys(MODULES)) {
      // platform/offline and platform/app sit at the same depth: the specifier is the same.
      const specifier = path.replace(/\.ts$/, '');
      const imported = new RegExp(
        `^import \\{ registerOffline as (\\w+) \\} from '${escaped(specifier)}';$`,
        'm',
      ).exec(APP);
      expect(imported, specifier).not.toBeNull();
      expect(APP, specifier).not.toContain(`import('${specifier}')`);
      expect(APP).toMatch(new RegExp(`^${imported?.[1] ?? 'registerOffline'}\\(\\);$`, 'm'));
    }
  });
});
