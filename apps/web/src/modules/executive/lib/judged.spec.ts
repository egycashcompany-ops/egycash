import { describe, expect, it } from 'vitest';
import { COMPANY_DEPARTMENTS, executiveFigureKeys, type CompanyDepartment } from '@ecms/contracts';
import { companyOf, figureOfBranches } from './figure-fixture';
import { allJudged, answerFor, notJudgedYet, unreadLimits } from './judged';

const attendance = figureOfBranches('attendance', [{ branchId: 'cairo', value: 9, of: 9 }]);

describe('notJudgedYet', () => {
  const at = (runningHour: number | null) => notJudgedYet(companyOf([attendance], { runningHour }));

  it('is true only on a running day, before the figure’s hour', () => {
    expect(at(9)).toBe(true);
    expect(at(11)).toBe(false);
    expect(at(null)).toBe(false);
  });
});

describe('allJudged', () => {
  it('is false while a figure that has a limit could not be read', () => {
    const unread = { ...attendance, state: 'unavailable' as const };
    expect(allJudged(companyOf([attendance]))).toBe(true);
    expect(allJudged(companyOf([unread]))).toBe(false);
    expect(unreadLimits(companyOf([unread]))).toEqual(['attendance']);
  });

  it('is not held back by a figure that has none', () => {
    const vault = figureOfBranches('vaultHeld', null, { state: 'hidden' });
    expect(allJudged(companyOf([attendance, vault]))).toBe(true);
  });
});

describe('answerFor', () => {
  const answer = (department?: CompanyDepartment) =>
    companyOf(executiveFigureKeys(department).map((key) => figureOfBranches(key, null)));

  it('takes only the asked department’s answer, and the whole company’s only for the whole', () => {
    const company = answer();
    expect(answerFor(company, undefined)).toBe(company);
    for (const department of COMPANY_DEPARTMENTS) {
      const own = answer(department);
      expect(answerFor(own, department)).toBe(own);
      expect(answerFor(own, undefined)).toBeUndefined();
      expect(answerFor(company, department)).toBeUndefined();
    }
    expect(answerFor(answer('hr'), 'operations')).toBeUndefined();
    expect(answerFor(undefined, 'hr')).toBeUndefined();
  });
});
