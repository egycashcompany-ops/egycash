// «بيانات الشركة في أوراق التعيين» (A29) without a database: what the card reads before anybody
// saved, who may change it, and what a save is allowed to store. The saves themselves — first
// save, 409, audit, the race — are proved over HTTP in `tests/integration/hr-hiring-paper-settings.spec.ts`.
import { describe, expect, it } from 'vitest';
import {
  HIRING_PAPER_SETTING_FIELDS,
  SaveHiringPaperSettingsSchema,
  type DataScope,
} from '@ecms/contracts';
import { type AuthContext } from '../../../../shared/types';
import {
  canEditHiringPaperSettings,
  hiringPaperSettingsValues,
  toHiringPaperSettingsDto,
} from './hiring-paper-settings.service';

const ctxWith = (scope: DataScope | null): AuthContext => ({
  userId: 'u1',
  sessionId: 's1',
  branchId: null,
  departmentId: null,
  sectionId: null,
  locale: 'ar',
  permissions: scope === null ? {} : { 'contractTemplate.manage': scope },
  permissionVersion: 1,
  isPrivileged: false,
});

/** Invented, the reserved synthetic shapes. */
const BODY = {
  headOfficeAddress: 'شارع التجربة، المدينة',
  legalRepresentativeName: 'المستشار التجريبي',
  signatoryName: 'منير سامح التجريبي',
  insuranceNumber: '0000002',
  insuredBasicWage: '0003',
  insuranceAddress: '12 شارع العينة',
  payrollBankName: 'بنك التجربة',
  payrollBankCode: '00004',
};

describe('the card before anybody saved', () => {
  it('reads every fact blank, no version and no save time', () => {
    expect(toHiringPaperSettingsDto(null, ctxWith('organization'), [])).toEqual({
      headOfficeAddress: '',
      legalRepresentativeName: '',
      signatoryName: '',
      insuranceNumber: '',
      insuredBasicWage: '',
      insuranceAddress: '',
      payrollBankName: '',
      payrollBankCode: '',
      version: null,
      canEdit: true,
      updatedAt: null,
      usedBy: [],
    });
    expect(hiringPaperSettingsValues(null)).toEqual(
      Object.fromEntries(HIRING_PAPER_SETTING_FIELDS.map((def) => [def.field, ''])),
    );
  });
});

describe('who may change the facts', () => {
  it('the template grant company-wide only — never at a branch, never without it', () => {
    expect(canEditHiringPaperSettings(ctxWith('organization'))).toBe(true);
    expect(canEditHiringPaperSettings(ctxWith('branch'))).toBe(false);
    expect(canEditHiringPaperSettings(ctxWith('own'))).toBe(false);
    expect(canEditHiringPaperSettings(ctxWith(null))).toBe(false);
    expect(toHiringPaperSettingsDto(null, ctxWith('branch'), []).canEdit).toBe(false);
  });
});

describe('what a save may store', () => {
  it('folds Arabic-Indic figures to Latin before the rule, and trims', () => {
    const parsed = SaveHiringPaperSettingsSchema.parse({
      ...BODY,
      insuranceNumber: ' ٠٠٠٠٠٠٢ ',
      insuredBasicWage: '٠٠٠٣',
      payrollBankCode: '۰۰۰۰۴',
      insuranceAddress: '١٢ شارع العينة',
    });
    expect(parsed).toMatchObject({
      insuranceNumber: '0000002',
      insuredBasicWage: '0003',
      payrollBankCode: '00004',
      insuranceAddress: '12 شارع العينة',
    });
  });

  it("keeps the form's boxes: at most seven digits for the number, exactly four for the wage", () => {
    expect(
      SaveHiringPaperSettingsSchema.safeParse({ ...BODY, insuranceNumber: '00000012' }).success,
    ).toBe(false);
    expect(SaveHiringPaperSettingsSchema.safeParse({ ...BODY, insuranceNumber: '1' }).success).toBe(
      true,
    );
    expect(
      SaveHiringPaperSettingsSchema.safeParse({ ...BODY, insuredBasicWage: '003' }).success,
    ).toBe(false);
    expect(
      SaveHiringPaperSettingsSchema.safeParse({ ...BODY, insuredBasicWage: '00003' }).success,
    ).toBe(false);
    expect(
      SaveHiringPaperSettingsSchema.safeParse({ ...BODY, payrollBankCode: '0000000000012' })
        .success,
    ).toBe(false);
    expect(
      SaveHiringPaperSettingsSchema.safeParse({ ...BODY, payrollBankCode: '00-04' }).success,
    ).toBe(false);
    expect(
      SaveHiringPaperSettingsSchema.safeParse({ ...BODY, insuranceNumber: 'رقم' }).success,
    ).toBe(false);
  });

  it('lets any fact be empty — it prints a blank', () => {
    const empty = Object.fromEntries(Object.keys(BODY).map((key) => [key, '  ']));
    expect(SaveHiringPaperSettingsSchema.parse(empty)).toEqual(
      Object.fromEntries(Object.keys(BODY).map((key) => [key, ''])),
    );
  });

  it('takes the whole set and nothing else', () => {
    expect(SaveHiringPaperSettingsSchema.safeParse({ ...BODY, version: 2 }).success).toBe(true);
    expect(SaveHiringPaperSettingsSchema.safeParse({ ...BODY, extra: 'x' }).success).toBe(false);
    const missing: Record<string, string> = { ...BODY };
    delete missing.signatoryName;
    expect(SaveHiringPaperSettingsSchema.safeParse(missing).success).toBe(false);
    expect(
      SaveHiringPaperSettingsSchema.safeParse({ ...BODY, headOfficeAddress: 'x'.repeat(201) })
        .success,
    ).toBe(false);
  });
});
