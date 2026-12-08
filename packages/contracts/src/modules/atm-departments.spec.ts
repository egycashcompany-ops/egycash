// ATM's staff list — WHICH HR departments are ATM's people (docs/12-planning/atm-crew-board.md §16,
// S8). The owner, 2026-12-01: «انا اصلا عاوز ميبقاش ف اوبشن ان نقل اموال تظهرلها اى حاجة منatm
// والعكس». The ATM board offers the list's people; every cash-transfer crew screen takes the same
// list away. So the list is resolved ONCE, here, and both sides call it: two readings would drift.
//
//   · `atm.maintenanceLeaderDepartmentIds` ticked → exactly those units, as saved ('configured');
//   · none ticked → every ACTIVE department `isAtmDepartmentName` reads as ATM ('byName');
//   · none named either → nobody ('none').
// The units are invented.
import { describe, expect, it } from 'vitest';
import {
  atmCrewStaff,
  atmStaffDepartments,
  isAtmDepartmentName,
  isAtmStaffPlacement,
} from './atm-departments.js';

const unit = (id: string, ar: string, en: string) => ({ id, name: { ar, en } });

const ATM_A = unit('64d000000000000000000a01', 'الصراف الآلي', 'ATM');
const ATM_B = unit('64d000000000000000000b01', 'إدارة الصرافات الآلية', 'ATM department');
const ATM_EN = unit('64d000000000000000000a02', 'وحدة المكائن', 'ATMs');
const CASH_A = unit('64d000000000000000000a04', 'نقل الأموال', 'Cash Transfer');
const TECH = unit('64d000000000000000000a05', 'فنيون', 'Treatment technicians');
const ACTIVE = [ATM_A, ATM_B, ATM_EN, CASH_A, TECH];

describe('atmStaffDepartments — the one list both sides read', () => {
  it('ticked: exactly the units as saved — a cash unit too, no name asked', () => {
    const saved = [CASH_A.id, ATM_A.id];
    expect(atmStaffDepartments(saved, ACTIVE)).toEqual({
      effectiveIds: [CASH_A.id, ATM_A.id],
      source: 'configured',
    });
  });

  it('ticked with a unit no longer active: kept as saved (the card may still list it)', () => {
    const gone = '64d000000000000000000f01';
    expect(atmStaffDepartments([gone], ACTIVE)).toEqual({
      effectiveIds: [gone],
      source: 'configured',
    });
  });

  it('none ticked: every active unit named for ATM, in Arabic or English, in the list’s order', () => {
    expect(atmStaffDepartments([], ACTIVE)).toEqual({
      effectiveIds: [ATM_A.id, ATM_B.id, ATM_EN.id],
      source: 'byName',
    });
  });

  it('none ticked and none named: nobody', () => {
    expect(atmStaffDepartments([], [CASH_A, TECH])).toEqual({ effectiveIds: [], source: 'none' });
    expect(atmStaffDepartments([], [])).toEqual({ effectiveIds: [], source: 'none' });
  });

  it('never hands back the array it was given (a caller may keep its own)', () => {
    const saved = [ATM_A.id];
    const { effectiveIds } = atmStaffDepartments(saved, ACTIVE);
    expect(effectiveIds).not.toBe(saved);
  });

  it('reads names with the name test, unchanged («Treatment» is no ATM word)', () => {
    expect(isAtmDepartmentName(TECH.name)).toBe(false);
    expect(isAtmDepartmentName(ATM_B.name)).toBe(true);
  });
});

// §21 (S13, RT-4, RT-15) — the titles axis. The owner, 2026-12-08: «عاوز اى حد الوظيفة بتاعته فى
// الوظايف دى ما عدا مدير القطاع يظهر فى شاشة». While `atm.crewJobTitleIds` holds ids, the ATM crew is
// every holder of one of them; S8 takes away from every cash-transfer screen BOTH the holders and
// the staff list's departments (the union). The ids are invented.
const TITLE_A = '64d000000000000000000c01';
const TITLE_B = '64d000000000000000000c02';
const OTHER_TITLE = '64d000000000000000000c09';

describe('atmCrewStaff — which path the ATM crew is drawn from (RT-4)', () => {
  it('titles ticked: the titles path, the ids lower-cased, the departments still carried', () => {
    const departments = atmStaffDepartments([ATM_A.id], ACTIVE);
    expect(atmCrewStaff([TITLE_A.toUpperCase(), TITLE_B], departments)).toEqual({
      source: 'jobTitles',
      jobTitleIds: [TITLE_A, TITLE_B],
      departmentIds: [ATM_A.id],
    });
  });

  it('titles ticked twice in two cases: each once', () => {
    const departments = atmStaffDepartments([], ACTIVE);
    expect(atmCrewStaff([TITLE_A, TITLE_A.toUpperCase()], departments).jobTitleIds).toEqual([
      TITLE_A,
    ]);
  });

  it('no title: exactly the staff list’s source — configured, byName, none', () => {
    expect(atmCrewStaff([], atmStaffDepartments([CASH_A.id], ACTIVE))).toEqual({
      source: 'configured',
      jobTitleIds: [],
      departmentIds: [CASH_A.id],
    });
    expect(atmCrewStaff([], atmStaffDepartments([], ACTIVE))).toEqual({
      source: 'byName',
      jobTitleIds: [],
      departmentIds: [ATM_A.id, ATM_B.id, ATM_EN.id],
    });
    expect(atmCrewStaff([], atmStaffDepartments([], [CASH_A]))).toEqual({
      source: 'none',
      jobTitleIds: [],
      departmentIds: [],
    });
  });

  it('copies, never the caller’s arrays', () => {
    const titles = [TITLE_A];
    const departments = atmStaffDepartments([ATM_A.id], ACTIVE);
    const staff = atmCrewStaff(titles, departments);
    expect(staff.jobTitleIds).not.toBe(titles);
    expect(staff.departmentIds).not.toBe(departments.effectiveIds);
  });
});

describe('isAtmStaffPlacement — S8 by both axes (RT-15)', () => {
  const titled = atmCrewStaff([TITLE_A], atmStaffDepartments([ATM_A.id], ACTIVE));
  const untitled = atmCrewStaff([], atmStaffDepartments([ATM_A.id], ACTIVE));

  it('a ticked title in a non-ATM department → ATM’s', () => {
    expect(isAtmStaffPlacement(titled, { departmentId: CASH_A.id, jobTitleId: TITLE_A })).toBe(
      true,
    );
  });

  it('a ticked title in capitals → ATM’s (HR answers lower case; a caller may not)', () => {
    expect(
      isAtmStaffPlacement(titled, { departmentId: CASH_A.id, jobTitleId: TITLE_A.toUpperCase() }),
    ).toBe(true);
  });

  it('an ATM department with no ticked title → still ATM’s (the union)', () => {
    expect(isAtmStaffPlacement(titled, { departmentId: ATM_A.id, jobTitleId: OTHER_TITLE })).toBe(
      true,
    );
    expect(isAtmStaffPlacement(titled, { departmentId: ATM_A.id, jobTitleId: null })).toBe(true);
  });

  it('neither → not ATM’s', () => {
    expect(isAtmStaffPlacement(titled, { departmentId: CASH_A.id, jobTitleId: OTHER_TITLE })).toBe(
      false,
    );
  });

  it('no title ticked → a title never counts', () => {
    expect(isAtmStaffPlacement(untitled, { departmentId: CASH_A.id, jobTitleId: TITLE_A })).toBe(
      false,
    );
  });

  it('no department and no title → not ATM’s', () => {
    expect(isAtmStaffPlacement(titled, { departmentId: null, jobTitleId: null })).toBe(false);
    expect(isAtmStaffPlacement(titled, { departmentId: undefined, jobTitleId: undefined })).toBe(
      false,
    );
  });
});
