// `atmNamedDepartmentIds` — the CIT board's one ATM fact (docs/12-planning/atm-crew-board.md DC-17,
// §5.4): every HR unit, inactive ones included, whose NAME the pure `isAtmDepartmentName` reads as
// ATM. Asked only on the unconfigured fallback, so a person left in a retired ATM department is
// still kept off the cash board. And `resolveCrewDepartmentIds`, beside it, answers as before.
//
// The units are invented; `departmentService.options` is mocked (`vi.mock` of the platform module
// the file imports), and each call records whether it asked for the inactive units too.
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { type OrgUnitOptionDto } from '@ecms/contracts';

const unit = (
  id: string,
  ar: string,
  en: string,
  catalogId: string | null = null,
): OrgUnitOptionDto => ({ id, code: id.slice(-4), name: { ar, en }, parentId: null, catalogId });

// Invented units: two branches' ATM copies, an English-only ATM name, a retired ATM unit, the cash
// department in two branches, and a department whose name merely holds the letters «atm».
const ATM_A = unit('64d000000000000000000a01', 'الصراف الآلي', 'ATM', 'c-atm');
const ATM_B = unit('64d000000000000000000b01', 'إدارة الصرافات الآلية', 'ATM department', 'c-atm');
const ATM_EN = unit('64d000000000000000000a02', 'وحدة المكائن', 'ATMs');
const ATM_RETIRED = unit('64d000000000000000000a03', 'الصراف الالى القديم', 'Old teller');
const CASH_A = unit('64d000000000000000000a04', 'نقل الأموال', 'Cash Transfer', 'c-cash');
const CASH_B = unit('64d000000000000000000b04', 'نقل الأموال', 'Cash Transfer', 'c-cash');
const TECH = unit('64d000000000000000000a05', 'فنيون', 'Treatment technicians');

const calls = vi.hoisted(() => ({ asked: [] as boolean[] }));
vi.mock('../../../platform/organization', () => ({
  departmentService: {
    options: vi.fn(async (opts?: { includeInactive?: boolean }) => {
      const inactive = opts?.includeInactive === true;
      calls.asked.push(inactive);
      const active = [ATM_A, ATM_B, ATM_EN, CASH_A, CASH_B, TECH];
      return inactive ? [...active, ATM_RETIRED] : active;
    }),
  },
}));

const { atmNamedDepartmentIds, resolveCrewDepartmentIds } = await import('./crew-departments');

beforeEach(() => {
  calls.asked = [];
});

describe('atmNamedDepartmentIds — the departments named for ATM (DC-17)', () => {
  it('names every unit read as ATM, in Arabic or in English, a retired one included', async () => {
    const ids = await atmNamedDepartmentIds();
    expect(new Set(ids)).toEqual(new Set([ATM_A.id, ATM_B.id, ATM_EN.id, ATM_RETIRED.id]));
  });

  it('leaves out «نقل الأموال» and «فنيون» (an English "Treatment" is no ATM word)', async () => {
    const ids = await atmNamedDepartmentIds();
    expect(ids).not.toContain(CASH_A.id);
    expect(ids).not.toContain(CASH_B.id);
    expect(ids).not.toContain(TECH.id);
  });

  it('reads the units once, the inactive ones included', async () => {
    await atmNamedDepartmentIds();
    expect(calls.asked).toEqual([true]);
  });
});

describe('resolveCrewDepartmentIds — unchanged', () => {
  it('answers [] for none saved, before any read', async () => {
    expect(await resolveCrewDepartmentIds([])).toEqual([]);
    expect(calls.asked).toEqual([]);
  });

  it('widens a saved id to the same department in every active branch', async () => {
    expect(new Set(await resolveCrewDepartmentIds([CASH_A.id]))).toEqual(
      new Set([CASH_A.id, CASH_B.id]),
    );
    expect(calls.asked.sort()).toEqual([false, true]);
  });
});
