// The parts of an Employee Code (ADR-017): a 3-digit branch prefix, then the employee's number.
import { describe, expect, it } from 'vitest';
import {
  EMPLOYEE_CODE_PATTERN,
  employeeCodeBranchPrefix,
  employeeCodeKey,
  employeeCodeSerial,
  maskEmployeeCodeBranch,
  typedEmployeeCode,
} from './hr-employee.js';

describe('employee code parts', () => {
  it('splits a code into its branch and its number', () => {
    expect(employeeCodeBranchPrefix('9972862')).toBe('997');
    expect(employeeCodeSerial('9972862')).toBe(2862);
    // The number is what the counter counts: the same whatever prefix it wears.
    expect(employeeCodeSerial('9912862')).toBe(employeeCodeSerial('9972862'));
    // It widens past four digits rather than wrapping.
    expect(employeeCodeSerial('01010000')).toBe(10000);
  });

  it('hides the branch when stating the last code: «xxx2862»', () => {
    expect(maskEmployeeCodeBranch('9972862')).toBe('xxx2862');
  });

  it('takes 3 digits of branch and 4 to 9 of number, digits only', () => {
    expect(EMPLOYEE_CODE_PATTERN.test('9972862')).toBe(true);
    expect(EMPLOYEE_CODE_PATTERN.test('070286')).toBe(false);
    expect(EMPLOYEE_CODE_PATTERN.test('07O2862')).toBe(false);
  });
});

describe('a code as people type it', () => {
  it.each([
    ['0102815', 'as it is'],
    [' 0102815 ', 'with spaces around it'],
    ['٠١٠٢٨١٥', 'on an Arabic keyboard'],
    ['۰۱۰۲۸۱۵', 'on a Persian one'],
    ['01-02815', 'after the example the sign-in page used to show'],
    ['٠١٠ ٢٨١٥', 'in two parts'],
    ['102815', 'as a fingerprint machine shows it, without the leading zero'],
    ['\u200f0102815\u200e', 'copied out of a chat'],
  ])('%s is 0102815: %s', (typed) => {
    expect(typedEmployeeCode(typed)).toEqual({ code: '0102815' });
  });

  it('keeps a longer code whole, and gives back two lost zeros', () => {
    expect(typedEmployeeCode('01010000')).toEqual({ code: '01010000' });
    expect(typedEmployeeCode('12815')).toEqual({ code: '0012815' });
  });

  it('reads four digits or fewer as the number, without a branch', () => {
    expect(typedEmployeeCode('2815')).toEqual({ number: '2815' });
    expect(typedEmployeeCode('٨١٥')).toEqual({ number: '0815' });
  });

  it('leaves anything with a letter alone, and an empty one', () => {
    expect(typedEmployeeCode(' EX-2900 ')).toEqual({ code: 'EX-2900' });
    expect(typedEmployeeCode('someone1@company.com')).toEqual({ code: 'someone1@company.com' });
    expect(typedEmployeeCode('  ')).toEqual({ code: '' });
    expect(typedEmployeeCode('--')).toEqual({ code: '--' });
  });

  it('has one key for every spelling, so none of them is another set of attempts', () => {
    const spellings = ['0102815', '102815', '2815', '٠١٠٢٨١٥', '01-02815', '0-1-0-2-8-1-5'];
    expect(new Set(spellings.map(employeeCodeKey))).toEqual(new Set(['2815']));
    expect(employeeCodeKey('EX-7')).toBe(employeeCodeKey('ex-7'));
    expect(employeeCodeKey('0102816')).not.toBe(employeeCodeKey('0102815'));
  });

  it('keeps longer digits apart: two mobile numbers are two usernames', () => {
    expect(employeeCodeKey('01000000001')).not.toBe(employeeCodeKey('01300000001'));
    expect(employeeCodeKey('01000000001')).toBe('01000000001');
  });
});
