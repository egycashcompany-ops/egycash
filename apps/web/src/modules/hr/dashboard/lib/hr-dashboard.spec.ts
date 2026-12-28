import { describe, expect, it } from 'vitest';
import {
  type HrDashboardDayDto,
  type HrDashboardPeopleDto,
  type HrDashboardTodayDto,
  type OrgUnitOptionDto,
} from '@ecms/contracts';
import {
  TOP_DEPARTMENTS,
  attendanceRate,
  branchFigures,
  daysSince,
  departmentFigures,
  employeesLink,
  leftIn,
  monthDays,
  sheetLink,
  stageLink,
  waitingTotal,
} from './hr-dashboard';

const DAY: HrDashboardDayDto = {
  came: 60,
  late: 5,
  notCome: 10,
  unregistered: 30,
  off: 20,
  onLeave: 4,
  noSchedule: 0,
};
const DEPARTMENT = { key: 'name:الأمن', ids: ['d-1', 'd-2'] };

const paramsOf = (link: string): Record<string, string> =>
  Object.fromEntries(new URL(link, 'https://ecms.test').searchParams);

describe('where a figure leads', () => {
  it('is always a narrowed list: a bare address opens on what its reader left there last', () => {
    expect(paramsOf(employeesLink({}))).toEqual({ origin: 'recruitment,direct' });
    expect(paramsOf(sheetLink({}, 'came'))).toEqual({ show: 'came' });
    expect(stageLink({ kind: 'applicants', route: '/applicants' })).toBe('/applicants?status=new');
    expect(stageLink({ kind: 'evaluation', route: '/evaluations/phase/p' })).toBe(
      '/evaluations/phase/p?status=waiting',
    );
    expect(stageLink({ kind: 'employeesReady', route: '/employees/ready' })).toBe(
      '/employees/ready?branch=',
    );
  });

  it('carries the branch and the department, each as that list names them', () => {
    const of = { branchId: 'b-1', department: DEPARTMENT };
    expect(paramsOf(employeesLink(of))).toMatchObject({ branch: 'b-1', dept: 'name:الأمن' });
    expect(paramsOf(sheetLink(of, 'notCome', 'none'))).toEqual({
      show: 'notCome',
      registered: 'none',
      branch: 'b-1',
      department: 'd-1,d-2',
    });
  });

  it('opens those who left among everybody, being on the list of nobody employed', () => {
    const movement = {
      ...leftIn({ from: '2026-01-01', to: '2026-12-28' }),
      exitTypes: ['death' as const],
    };
    expect(paramsOf(employeesLink({}, { movement }))).toEqual({
      view: 'all',
      origin: 'recruitment,direct',
      leftfrom: '2026-01-01',
      leftto: '2026-12-28',
      exittype: 'death',
    });
  });

  it('covers the whole of a past month and this one up to today', () => {
    const period = { from: '2026-01-01', to: '2026-12-28' };
    expect(monthDays('2026-02', period)).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(monthDays('2026-10', period)).toEqual({ from: '2026-10-01', to: '2026-10-31' });
    expect(monthDays('2026-12', period)).toEqual({ from: '2026-12-01', to: '2026-12-28' });
  });
});

describe('the figures', () => {
  it('rate those who came against those due, the unregistered among them', () => {
    expect(attendanceRate(DAY)).toBe(60);
    expect(attendanceRate({ ...DAY, came: 0, notCome: 0, unregistered: 0 })).toBeNull();
  });

  it('count an age in Cairo days: last night is yesterday, an hour ago is today', () => {
    const now = new Date('2026-12-28T06:00:00.000Z');
    expect(daysSince('2026-12-28T05:00:00.000Z', now)).toBe(0);
    expect(daysSince('2026-12-27T20:00:00.000Z', now)).toBe(1);
    // 22:30 in UTC is already the next day in Cairo.
    expect(daysSince('2026-12-27T22:30:00.000Z', now)).toBe(0);
  });

  it('add the queues up and keep the one waiting longest', () => {
    expect(
      waitingTotal([
        { key: 'leaveRequests', count: 3, oldestAt: '2026-12-20T00:00:00.000Z' },
        { key: 'jobOffers', count: 2, oldestAt: '2026-12-01T00:00:00.000Z' },
        { key: 'employeeLoans', count: 0, oldestAt: null },
      ]),
    ).toEqual({ count: 5, oldestAt: '2026-12-01T00:00:00.000Z' });
    expect(waitingTotal([])).toEqual({ count: 0, oldestAt: null });
  });
});

describe('the branches', () => {
  const name = (ar: string) => ({ ar, en: ar });
  const today: HrDashboardTodayDto = {
    date: '2026-12-28',
    asOf: '2026-12-28T08:00:00.000Z',
    stillExpected: true,
    measured: false,
    total: DAY,
    branches: [{ branchId: 'b-1', name: name('الجيزة'), ...DAY }],
  };
  const people = {
    employees: 50,
    hired: 1,
    left: 2,
    branches: [
      { branchId: 'b-1', name: name('الجيزة'), employees: 20, hired: 1, left: 0 },
      { branchId: 'b-2', name: name('طنطا'), employees: 30, hired: 0, left: 2 },
    ],
  } as HrDashboardPeopleDto;

  it('stand largest first, one with nobody on the sheet still there with its people', () => {
    const { branches, whole } = branchFigures(today, people);
    expect(branches.map((branch) => branch.branchId)).toEqual(['b-2', 'b-1']);
    expect(branches[0]?.day?.came).toBe(0);
    expect(whole.day).toBe(DAY);
    expect(whole.people?.employees).toBe(50);
  });

  it('carry only what the reader was answered', () => {
    expect(branchFigures(today, undefined).branches[0]).not.toHaveProperty('people');
    expect(branchFigures(undefined, people).branches[0]).not.toHaveProperty('day');
  });
});

describe('the departments people leave most', () => {
  const unit = (id: string, catalogId: string | null, ar: string): OrgUnitOptionDto => ({
    id,
    code: id,
    name: { ar, en: ar },
    parentId: null,
    catalogId,
  });
  const units = [
    unit('g-1', 'c-g', 'الأمن'),
    unit('g-2', 'c-g', 'الأمن'),
    unit('m-1', 'c-m', 'الحركة'),
    unit('q-1', 'c-q', 'الجودة'),
  ];

  it('are one line whatever their branches, and none for a department nobody left', () => {
    const rows = departmentFigures(
      [
        { departmentId: 'g-1', employees: 10, left: 3 },
        { departmentId: 'm-1', employees: 40, left: 4 },
        { departmentId: 'g-2', employees: 20, left: 2 },
        { departmentId: 'q-1', employees: 9, left: 0 },
      ],
      units,
      units,
    );
    expect(rows).toEqual([
      expect.objectContaining({ key: 'catalog:c-g', employees: 30, left: 5 }),
      expect.objectContaining({ key: 'catalog:c-m', employees: 40, left: 4 }),
    ]);
    expect(rows[0]?.listed?.ids).toEqual(['g-1', 'g-2']);
  });

  it('open no list when a closed branch copy is in the count, which the list cannot be asked for', () => {
    const [row] = departmentFigures(
      [
        { departmentId: 'g-1', employees: 10, left: 3 },
        { departmentId: 'g-2', employees: 0, left: 2 },
      ],
      units,
      units.filter(({ id }) => id !== 'g-2'),
    );
    expect(row).toMatchObject({ left: 5, listed: null });
  });

  it('stop at the most left', () => {
    const many = Array.from({ length: TOP_DEPARTMENTS + 3 }, (_, i) =>
      unit(`x-${i}`, `x-${i}`, `${i}`),
    );
    const rows = departmentFigures(
      many.map(({ id }, i) => ({ departmentId: id, employees: 5, left: i + 1 })),
      many,
      many,
    );
    expect(rows).toHaveLength(TOP_DEPARTMENTS);
    expect(rows[0]?.left).toBe(TOP_DEPARTMENTS + 3);
  });
});
