// A29 — the company's facts in the resolver: read from «بيانات الشركة في أوراق التعيين» once per
// resolution, never typed for one person, and a missing first party named as the settings' own.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type HiringPaperSettingsValues } from '@ecms/contracts';
import { type EmployeeDoc } from '../../employee-management/employees/employee.model';
import { hiringPaperSettingsService } from '../paper-settings/hiring-paper-settings.service';
import { resolveContractVariables } from './contract-variables';

vi.mock('../paper-settings/hiring-paper-settings.service', () => ({
  hiringPaperSettingsService: { current: vi.fn() },
}));

const current = vi.mocked(hiringPaperSettingsService.current);

/** Invented facts. */
const FACTS: HiringPaperSettingsValues = {
  headOfficeAddress: 'شارع التجربة، المدينة',
  legalRepresentativeName: 'المستشار التجريبي',
  signatoryName: 'منير سامح التجريبي',
  insuranceNumber: '0000002',
  insuredBasicWage: '0003',
  insuranceAddress: '12 شارع العينة',
  payrollBankName: 'بنك التجربة',
  payrollBankCode: '00004',
};

const input = (overrides: Record<string, string> = {}) => ({
  employee: {} as EmployeeDoc,
  code: 'ECMS-CON-2026-000001',
  startDate: '2026-11-15',
  endDate: null,
  language: 'ar' as const,
  overrides,
  overriddenBy: null,
});

beforeEach(() => {
  current.mockReset();
  current.mockResolvedValue(FACTS);
});

describe("the company's facts in a paper", () => {
  it('print from the settings, read once for every fact the paper carries', async () => {
    const keys = [
      'company.headOfficeAddress',
      'company.signatoryName',
      'company.insuranceNumber',
      'company.payrollBankCode',
      'contract.code',
    ];
    const { values, issues } = await resolveContractVariables(keys, input());
    expect(values).toEqual([
      {
        key: 'company.headOfficeAddress',
        value: FACTS.headOfficeAddress,
        source: 'company',
        overriddenBy: null,
      },
      {
        key: 'company.signatoryName',
        value: FACTS.signatoryName,
        source: 'company',
        overriddenBy: null,
      },
      { key: 'company.insuranceNumber', value: '0000002', source: 'company', overriddenBy: null },
      { key: 'company.payrollBankCode', value: '00004', source: 'company', overriddenBy: null },
      {
        key: 'contract.code',
        value: 'ECMS-CON-2026-000001',
        source: 'contract',
        overriddenBy: null,
      },
    ]);
    expect(issues).toEqual([]);
    expect(current).toHaveBeenCalledTimes(1);
  });

  it('are not read at all for a paper that carries none', async () => {
    await resolveContractVariables(['contract.code'], input());
    expect(current).not.toHaveBeenCalled();
  });

  it('ignore a value typed for one person, and record none as typed', async () => {
    const { values } = await resolveContractVariables(
      ['company.signatoryName', 'contract.code'],
      input({
        'company.signatoryName': 'قيمة مكتوبة لشخص',
        'contract.code': 'ECMS-CON-2026-000002',
      }),
    );
    expect(values[0]).toEqual({
      key: 'company.signatoryName',
      value: FACTS.signatoryName,
      source: 'company',
      overriddenBy: null,
    });
    // Anything else typed still wins, as before.
    expect(values[1]).toMatchObject({ key: 'contract.code', source: 'override' });
  });

  it('refuse a contract whose first party is not set, and say where it is set', async () => {
    current.mockResolvedValue({ ...FACTS, signatoryName: '', insuranceNumber: '' });
    const { issues } = await resolveContractVariables(
      ['company.signatoryName', 'company.insuranceNumber'],
      input(),
    );
    // The signatory is required; the establishment's number is not — it prints empty boxes.
    expect(issues).toEqual([
      {
        placeholder: 'company.signatoryName',
        source: 'company',
        reason:
          'not set yet — set it in «بيانات الشركة في أوراق التعيين» on the «قوالب العقود» page',
      },
    ]);
  });
});
