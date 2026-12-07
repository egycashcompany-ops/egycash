// «بيانات الشركة في أوراق التعيين» (A29), the contracts pinned: the eight facts, each with its
// placeholder and its rule, folded to Latin figures before the rule, and nothing else accepted.
//
// Every value below is synthetic.
import { describe, expect, it } from 'vitest';
import {
  HIRING_PAPER_SETTING_FIELDS,
  HIRING_PAPER_SETTING_KEYS,
  HIRING_PAPER_SETTING_PLACEHOLDERS,
  SaveHiringPaperSettingsSchema,
  foldHiringPaperSetting,
  hiringPaperSettingDef,
  hiringPaperSettingFits,
  isRequiredHiringPaperSetting,
} from './hr-contract.js';

const BODY = Object.fromEntries(HIRING_PAPER_SETTING_KEYS.map((key) => [key, '']));

describe('the facts the hiring papers print', () => {
  it('are eight, each printed from its own `company.*` placeholder, in three groups', () => {
    expect(HIRING_PAPER_SETTING_FIELDS.map((def) => def.field)).toEqual([
      ...HIRING_PAPER_SETTING_KEYS,
    ]);
    expect(HIRING_PAPER_SETTING_PLACEHOLDERS).toEqual(
      HIRING_PAPER_SETTING_KEYS.map((key) => `company.${key}`),
    );
    const groups = (group: string) =>
      HIRING_PAPER_SETTING_FIELDS.filter((def) => def.group === group).map((def) => def.field);
    expect(groups('contract')).toEqual([
      'headOfficeAddress',
      'legalRepresentativeName',
      'signatoryName',
    ]);
    expect(groups('formOne')).toEqual(['insuranceNumber', 'insuredBasicWage', 'insuranceAddress']);
    expect(groups('bankLetter')).toEqual(['payrollBankName', 'payrollBankCode']);
  });

  it("fit the form's boxes: seven digits for the establishment, four for the wage", () => {
    const number = hiringPaperSettingDef('insuranceNumber');
    expect(hiringPaperSettingFits(number, '0000001')).toBe(true);
    expect(hiringPaperSettingFits(number, '00000001')).toBe(false);
    const wage = hiringPaperSettingDef('insuredBasicWage');
    expect(hiringPaperSettingFits(wage, '0001')).toBe(true);
    expect(hiringPaperSettingFits(wage, '001')).toBe(false);
    expect(hiringPaperSettingFits(hiringPaperSettingDef('payrollBankCode'), '000000000001')).toBe(
      true,
    );
    expect(hiringPaperSettingFits(hiringPaperSettingDef('payrollBankCode'), '0000000000001')).toBe(
      false,
    );
    for (const def of HIRING_PAPER_SETTING_FIELDS)
      expect(hiringPaperSettingFits(def, ''), def.field).toBe(true);
  });

  it('are stored in Latin figures, whatever was typed', () => {
    expect(foldHiringPaperSetting(' ٠٠٠١ ')).toBe('0001');
    expect(foldHiringPaperSetting('۰۰۰۲')).toBe('0002');
    expect(
      SaveHiringPaperSettingsSchema.parse({ ...BODY, insuranceNumber: '٠٠٠٠٠٠٣' }).insuranceNumber,
    ).toBe('0000003');
  });

  it('drop the invisible marks a copied number carries, and keep the joiners of a name', () => {
    // A number copied from a phone: a right-to-left mark first, a left-to-right one inside.
    expect(foldHiringPaperSetting('\u200F0000\u200E002')).toBe('0000002');
    expect(foldHiringPaperSetting('\u202B٠٠٠٣\u202C\uFEFF')).toBe('0003');
    expect(
      SaveHiringPaperSettingsSchema.parse({ ...BODY, payrollBankCode: '\u200F00004' })
        .payrollBankCode,
    ).toBe('00004');
    expect(foldHiringPaperSetting('بنك\u200Cالتجربة')).toBe('بنك\u200Cالتجربة');
  });

  it('keep markup, braces and entities out of a text fact — it goes into the paper as it is', () => {
    const office = hiringPaperSettingDef('headOfficeAddress');
    expect(hiringPaperSettingFits(office, 'شارع التجربة، المدينة')).toBe(true);
    for (const value of [
      'شارع <b>التجربة',
      'شارع > التجربة',
      '{{employee.fullName}}',
      'بنك &amp; العينة',
    ])
      expect(hiringPaperSettingFits(office, value), value).toBe(false);
    expect(
      SaveHiringPaperSettingsSchema.safeParse({ ...BODY, signatoryName: '<script>x</script>' })
        .success,
    ).toBe(false);
  });

  it("mark the contract's first party required, and nothing else", () => {
    expect(
      HIRING_PAPER_SETTING_FIELDS.filter(isRequiredHiringPaperSetting).map((def) => def.field),
    ).toEqual(['headOfficeAddress', 'legalRepresentativeName', 'signatoryName']);
  });

  it('are saved as the whole set, with nothing else', () => {
    expect(SaveHiringPaperSettingsSchema.safeParse(BODY).success).toBe(true);
    expect(SaveHiringPaperSettingsSchema.safeParse({ ...BODY, version: 0 }).success).toBe(true);
    expect(SaveHiringPaperSettingsSchema.safeParse({ ...BODY, name: 'x' }).success).toBe(false);
    const short: Record<string, string> = { ...BODY };
    delete short.payrollBankCode;
    expect(SaveHiringPaperSettingsSchema.safeParse(short).success).toBe(false);
  });
});
