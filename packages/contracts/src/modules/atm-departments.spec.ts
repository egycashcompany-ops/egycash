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
import { atmStaffDepartments, isAtmDepartmentName } from './atm-departments.js';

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
