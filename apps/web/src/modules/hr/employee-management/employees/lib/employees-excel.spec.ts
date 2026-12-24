// What the employees' Excel file holds. The people are invented.
import { describe, expect, it } from 'vitest';
import {
  EDUCATION_LEVELS,
  EMPLOYEE_ORIGINS,
  EMPLOYEE_STATUSES,
  GENDERS,
  MARITAL_STATUSES,
  MILITARY_STATUSES,
  type EmployeeExportRowDto,
} from '@ecms/contracts';
import { translate } from '../../../../../platform/localization/i18n';
import { excelDaySerial } from '../../../../../shared/lib/xlsx-writer';
import { employeesExcelOf } from './employees-excel';

const ar = (key: string): string => translate('ar', key);
const unit = (name: string) => ({ ar: name, en: `${name}-en` });

const person = (over: Partial<EmployeeExportRowDto> = {}): EmployeeExportRowDto => ({
  code: '0910001',
  fullNameAr: 'أحمد محمد علي',
  branch: unit('طنطا'),
  operatingBranch: unit('المهندسين'),
  department: unit('الأمن'),
  section: null,
  jobTitle: unit('فرد أمن'),
  hiredAt: '2021-11-08',
  status: 'active',
  origin: 'direct',
  nationalId: '29001010100011',
  primaryPhone: '01000000001',
  address: { line1: 'شارع ١', city: 'القاهرة', governorate: 'القاهرة' },
  gender: 'male',
  birthDate: '1990-01-01',
  maritalStatus: 'married',
  educationLevel: 'bachelor',
  militaryStatus: 'completed',
  ...over,
});

const EMPTY = person({
  branch: null,
  operatingBranch: null,
  department: null,
  jobTitle: null,
  nationalId: null,
  primaryPhone: null,
  address: null,
  gender: null,
  birthDate: null,
  maritalStatus: null,
  educationLevel: null,
  militaryStatus: null,
});

describe('employeesExcelOf', () => {
  it('has the list’s columns first, then what the owner asked for beside them', () => {
    expect(employeesExcelOf([], ar, 'ar').header).toEqual([
      'رقم الموظف',
      'الاسم',
      'فرع التعيين',
      'فرع التشغيل',
      'الإدارة',
      'القسم',
      'الوظيفة',
      'تاريخ التعيين',
      'الحالة',
      'مصدر التعيين',
      'الرقم القومي',
      'الهاتف الأساسي',
      'العنوان',
      'النوع',
      'تاريخ الميلاد',
      'الحالة الاجتماعية',
      'التعليم',
      'الخدمة العسكرية',
    ]);
  });

  it('writes a person’s row: numbers kept as text, dates as dates, the enums in words', () => {
    const [row] = employeesExcelOf([person()], ar, 'ar').rows;
    expect(row).toEqual([
      '0910001',
      'أحمد محمد علي',
      'طنطا',
      'المهندسين',
      'الأمن',
      '',
      'فرد أمن',
      excelDaySerial('2021-11-08'),
      ar('employees.status.active'),
      ar('employees.origin.direct'),
      '29001010100011',
      '01000000001',
      'شارع ١، القاهرة',
      ar('applicants.gender.male'),
      excelDaySerial('1990-01-01'),
      ar('applicants.marital.married'),
      ar('applicants.education.bachelor'),
      ar('applicants.military.completed'),
    ]);
  });

  it('leaves what is not on file empty, never a dash or «null»', () => {
    const [row] = employeesExcelOf([EMPTY], ar, 'ar').rows;
    expect(row?.slice(10)).toEqual(['', '', '', '', '', '', '', '']);
  });

  it('writes the units in the reader’s language', () => {
    const en = (key: string): string => translate('en', key);
    expect(employeesExcelOf([person()], en, 'en').rows[0]?.[2]).toBe('طنطا-en');
  });

  it('keeps a day Excel cannot show as text instead of failing the file', () => {
    const [row] = employeesExcelOf([person({ birthDate: '1899-01-01' })], ar, 'ar').rows;
    expect(row?.[14]).toBe('1899-01-01');
  });

  it('marks the two date columns and tints the status alone', () => {
    const sheet = employeesExcelOf([person({ status: 'exited' })], ar, 'ar');
    expect(sheet.look?.dateColumns).toEqual([7, 14]);
    expect(sheet.look?.tones?.[0]?.filter((tone) => tone !== undefined)).toEqual(['danger']);
    expect(sheet.look?.tones?.[0]?.[8]).toBe('danger');
  });

  it('has a word for every value an enum column can hold, in both languages', () => {
    const words: [string, readonly string[]][] = [
      ['employees.status', EMPLOYEE_STATUSES],
      ['employees.origin', EMPLOYEE_ORIGINS],
      ['applicants.gender', GENDERS],
      ['applicants.marital', MARITAL_STATUSES],
      ['applicants.education', EDUCATION_LEVELS],
      ['applicants.military', MILITARY_STATUSES],
    ];
    for (const [prefix, values] of words) {
      for (const value of values) {
        for (const locale of ['ar', 'en'] as const) {
          expect(translate(locale, `${prefix}.${value}`)).not.toBe(`${prefix}.${value}`);
        }
      }
    }
  });
});
