// Who signs the module's papers (P3 plan §8.3): the six settings read as the organization's own, in
// the order the roles sign, a blank name answered null. The settings service is mocked; what each
// setting takes and ships with is `platform/settings/settings-inventory.spec.ts`'s.
import { AdministrationSettingKeys } from '@ecms/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ resolve: vi.fn() }));
vi.mock('../../../platform/settings', () => ({ settingsService: { resolve: mocks.resolve } }));

const { signatoriesInForce } = await import('./signatories');

const VALUES: Record<string, string> = {
  [AdministrationSettingKeys.ProcurementOfficerTitle]: 'مسؤول المشتريات',
  [AdministrationSettingKeys.ProcurementOfficerName]: '',
  [AdministrationSettingKeys.ProcurementManagerTitle]: 'مدير المشتريات',
  [AdministrationSettingKeys.ProcurementManagerName]: 'مدير تجريبي',
  [AdministrationSettingKeys.AffairsManagerTitle]: 'مدير الشئون الإدارية',
  [AdministrationSettingKeys.AffairsManagerName]: '',
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.resolve.mockImplementation(async (key: string) => Promise.resolve(VALUES[key]));
});

describe('signatoriesInForce', () => {
  it('answers the three roles in the order they sign, a blank name as null', async () => {
    expect(await signatoriesInForce()).toEqual([
      { role: 'procurementOfficer', title: 'مسؤول المشتريات', name: null },
      { role: 'procurementManager', title: 'مدير المشتريات', name: 'مدير تجريبي' },
      { role: 'affairsManager', title: 'مدير الشئون الإدارية', name: null },
    ]);
  });

  it('answers the roles it is asked for alone, reading no other’s settings', async () => {
    expect(await signatoriesInForce(['procurementManager'])).toEqual([
      { role: 'procurementManager', title: 'مدير المشتريات', name: 'مدير تجريبي' },
    ]);
    expect(mocks.resolve).toHaveBeenCalledTimes(2);
  });

  it('reads each setting once, as the organization’s own value', async () => {
    await signatoriesInForce();
    expect(mocks.resolve.mock.calls.map(([key]) => String(key)).sort()).toEqual(
      Object.values(AdministrationSettingKeys).sort(),
    );
    for (const [, subject] of mocks.resolve.mock.calls) {
      expect(subject).toEqual({ userId: null, branchId: null });
    }
  });
});
