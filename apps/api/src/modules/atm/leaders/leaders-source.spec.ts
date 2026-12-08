// `AtmLeadersService.source()` — the leader list's departments, which the ATM crew board and
// «القادة والأخصائيون» read too — PINNED (docs/12-planning/atm-crew-board.md §16, S8). Since S8 its
// resolution is the pure `atmStaffDepartments` in `@ecms/contracts`, which the cash-transfer crew
// screens call as well; the answer here must stay exactly what it was: the same reads (the setting
// at the organization subject, the ACTIVE departments) and the same four fields, path by path.
//
// The settings and organization seams are mocked; the units and ids are invented.
import { AtmSettingKeys, type OrgUnitOptionDto } from '@ecms/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const unit = (id: string, ar: string, en: string): OrgUnitOptionDto => ({
  id,
  code: id.slice(-4),
  name: { ar, en },
  parentId: null,
  catalogId: null,
});
const ATM_A = unit('64d000000000000000000a01', 'الصراف الآلي', 'ATM');
const ATM_B = unit('64d000000000000000000b01', 'الصراف الالى', 'Teller machines');
const CASH_A = unit('64d000000000000000000a04', 'نقل الأموال', 'Cash Transfer');

const seams = vi.hoisted(() => ({
  configured: [] as string[],
  departments: [] as OrgUnitOptionDto[],
  resolved: [] as { key: string; subject: unknown }[],
  optionsArgs: [] as unknown[][],
}));
vi.mock('../../../platform/settings', () => ({
  settingsService: {
    resolve: vi.fn(async (key: string, subject: unknown) => {
      seams.resolved.push({ key, subject });
      return seams.configured;
    }),
    set: vi.fn(),
  },
}));
vi.mock('../../../platform/organization', () => ({
  departmentService: {
    options: vi.fn(async (...args: unknown[]) => {
      seams.optionsArgs.push(args);
      return seams.departments;
    }),
  },
  branchService: { options: vi.fn(async () => []) },
}));
vi.mock('../../../platform/directory', () => ({
  listDirectoryEmployeesByDepartment: vi.fn(async () => []),
}));

const { atmLeadersService } = await import('./leaders.service');

beforeEach(() => {
  seams.configured = [];
  seams.departments = [ATM_A, ATM_B, CASH_A];
  seams.resolved = [];
  seams.optionsArgs = [];
});

describe('AtmLeadersService.source() — unchanged by S8', () => {
  it('reads the setting at the organization subject, then the ACTIVE departments, once each', async () => {
    await atmLeadersService.source();
    expect(seams.resolved).toEqual([
      {
        key: AtmSettingKeys.MaintenanceLeaderDepartmentIds,
        subject: { userId: null, branchId: null },
      },
    ]);
    expect(seams.optionsArgs).toEqual([[]]);
  });

  it('ticked: the units as saved, `configured`', async () => {
    seams.configured = [CASH_A.id, ATM_A.id];
    expect(await atmLeadersService.source()).toStrictEqual({
      configuredIds: [CASH_A.id, ATM_A.id],
      departments: [ATM_A, ATM_B, CASH_A],
      effectiveIds: [CASH_A.id, ATM_A.id],
      source: 'configured',
    });
  });

  it('none ticked: every active unit named for ATM, `byName`', async () => {
    const answer = await atmLeadersService.source();
    expect(answer).toStrictEqual({
      configuredIds: [],
      departments: [ATM_A, ATM_B, CASH_A],
      effectiveIds: [ATM_A.id, ATM_B.id],
      source: 'byName',
    });
    // Key order too: the answer serializes byte for byte as before.
    expect(Object.keys(answer)).toEqual(['configuredIds', 'departments', 'effectiveIds', 'source']);
  });

  it('none ticked and none named: nobody, `none`', async () => {
    seams.departments = [CASH_A];
    expect(await atmLeadersService.source()).toStrictEqual({
      configuredIds: [],
      departments: [CASH_A],
      effectiveIds: [],
      source: 'none',
    });
  });
});
