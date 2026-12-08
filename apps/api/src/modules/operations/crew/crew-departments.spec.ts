// `readAtmStaff` — the ONE fact about ATM the cash-transfer crew screens ask
// (docs/12-planning/atm-crew-board.md §16, S8; §21, RT-15): who is ATM's people. The owner,
// 2026-12-01: «انا اصلا عاوز ميبقاش ف اوبشن ان نقل اموال تظهرلها اى حاجة منatm والعكس». It is the
// SAME list the ATM board offers — `atm.maintenanceLeaderDepartmentIds` as saved, or none ticked,
// every ACTIVE unit named for ATM — resolved by the pure `atmStaffDepartments` of `@ecms/contracts`,
// and since §21 the job titles ticked in `atm.crewJobTitleIds` beside it (`atmCrewStaff`); both read
// through `platform/settings` by their contracts keys, each only after `isSettingDeclared`: with ATM
// not loaded neither key is declared, the name rule answers alone and no title counts. And
// `resolveCrewDepartmentIds`, beside it, answers as before.
//
// The units are invented; `platform/organization` and `platform/settings` are mocked (`vi.mock` of
// the platform modules the file imports), and each call is recorded.
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { AtmSettingKeys, type OrgUnitOptionDto } from '@ecms/contracts';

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

const TITLE = '64d000000000000000000c01';
const OTHER_TITLE = '64d000000000000000000c09';

const calls = vi.hoisted(() => ({
  asked: [] as boolean[],
  declared: true,
  /** The titles key is declared (ATM loaded with §21). */
  titlesDeclared: true,
  atmTicked: [] as string[],
  titlesTicked: [] as string[],
  resolved: [] as { key: string; subject: unknown }[],
  probed: [] as string[],
}));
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
vi.mock('../../../platform/settings', () => ({
  isSettingDeclared: vi.fn((key: string) => {
    calls.probed.push(key);
    return key === 'atm.crewJobTitleIds' ? calls.declared && calls.titlesDeclared : calls.declared;
  }),
  settingsService: {
    resolve: vi.fn(async (key: string, subject: unknown) => {
      calls.resolved.push({ key, subject });
      return key === 'atm.crewJobTitleIds' ? calls.titlesTicked : calls.atmTicked;
    }),
  },
}));

const { isAtmPerson, readAtmStaff, resolveCrewDepartmentIds } = await import('./crew-departments');

/** The staff list's departments, as a set. */
const departmentsOf = async (): Promise<Set<string>> =>
  new Set((await readAtmStaff()).departmentIds);

beforeEach(() => {
  calls.asked = [];
  calls.declared = true;
  calls.titlesDeclared = true;
  calls.atmTicked = [];
  calls.titlesTicked = [];
  calls.resolved = [];
  calls.probed = [];
});

describe('readAtmStaff — ATM’s own list, the one the ATM board offers (S8)', () => {
  it('none ticked on ATM’s card: every ACTIVE unit named for ATM, in Arabic or in English', async () => {
    const ids = await departmentsOf();
    expect(ids).toEqual(new Set([ATM_A.id, ATM_B.id, ATM_EN.id]));
    // The ATM board's own reading: active units only, so a retired one is on neither side.
    expect(ids.has(ATM_RETIRED.id)).toBe(false);
    expect(calls.asked).toEqual([false]);
  });

  it('leaves out «نقل الأموال» and «فنيون» on the name rule (an English "Treatment" is no ATM word)', async () => {
    const ids = await departmentsOf();
    for (const id of [CASH_A.id, CASH_B.id, TECH.id]) expect(ids.has(id)).toBe(false);
  });

  it('ticked on ATM’s card: exactly the ticked units — whatever «إدارات العمليات» says', async () => {
    calls.atmTicked = [ATM_A.id, CASH_B.id];
    expect(await departmentsOf()).toEqual(new Set([ATM_A.id, CASH_B.id]));
    expect(calls.resolved).toEqual([
      {
        key: AtmSettingKeys.MaintenanceLeaderDepartmentIds,
        subject: { userId: null, branchId: null },
      },
      { key: AtmSettingKeys.CrewJobTitleIds, subject: { userId: null, branchId: null } },
    ]);
  });

  it('reads both ATM settings by their contracts keys, each asked first whether declared', async () => {
    await readAtmStaff();
    expect(calls.probed).toEqual([
      AtmSettingKeys.MaintenanceLeaderDepartmentIds,
      AtmSettingKeys.CrewJobTitleIds,
    ]);
    expect(calls.resolved.map((call) => call.key)).toEqual([
      AtmSettingKeys.MaintenanceLeaderDepartmentIds,
      AtmSettingKeys.CrewJobTitleIds,
    ]);
  });

  it('ATM not loaded (the key undeclared): the name rule alone, and the setting never read', async () => {
    calls.declared = false;
    calls.atmTicked = [CASH_A.id];
    calls.titlesTicked = [TITLE];
    const staff = await readAtmStaff();
    expect(new Set(staff.departmentIds)).toEqual(new Set([ATM_A.id, ATM_B.id, ATM_EN.id]));
    expect(staff.jobTitleIds).toEqual([]);
    expect(calls.resolved).toEqual([]);
  });

  // §21 (RT-15): the titles axis.
  it('titles ticked: the titles, lower-cased, beside the departments', async () => {
    calls.titlesTicked = [TITLE.toUpperCase()];
    const staff = await readAtmStaff();
    expect(staff).toMatchObject({ source: 'jobTitles', jobTitleIds: [TITLE] });
    expect(new Set(staff.departmentIds)).toEqual(new Set([ATM_A.id, ATM_B.id, ATM_EN.id]));
  });

  it('the titles key undeclared (ATM before §21): never read, no title counts', async () => {
    calls.titlesDeclared = false;
    calls.titlesTicked = [TITLE];
    const staff = await readAtmStaff();
    expect(staff.jobTitleIds).toEqual([]);
    expect(calls.resolved.map((call) => call.key)).toEqual([
      AtmSettingKeys.MaintenanceLeaderDepartmentIds,
    ]);
  });
});

describe('isAtmPerson — by department or by ticked title (RT-15)', () => {
  it('by department, as before; by a ticked title in a cash department too', async () => {
    calls.titlesTicked = [TITLE];
    const staff = await readAtmStaff();
    expect(isAtmPerson(staff, { departmentId: ATM_A.id, jobTitleId: OTHER_TITLE })).toBe(true);
    expect(isAtmPerson(staff, { departmentId: CASH_A.id, jobTitleId: TITLE })).toBe(true);
    expect(isAtmPerson(staff, { departmentId: CASH_A.id, jobTitleId: OTHER_TITLE })).toBe(false);
    expect(isAtmPerson(staff, { departmentId: null, jobTitleId: null })).toBe(false);
  });

  it('no title ticked: a title never counts', async () => {
    const staff = await readAtmStaff();
    expect(isAtmPerson(staff, { departmentId: CASH_A.id, jobTitleId: TITLE })).toBe(false);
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
