// What the history says an action did with a manager's people (P-ORG-4 §4.5).
import { describe, expect, it } from 'vitest';
import { reportsOutcome } from './lib/reports-outcome';

const change = (from: unknown, to: unknown) => [{ field: 'directReports', from, to }];

describe('the reports line of the history', () => {
  it('says how many, and where they went', () => {
    expect(reportsOutcome(change('3', 'follow'))).toEqual({
      key: 'employees.history.reports.follow',
      count: 3,
      code: '',
    });
    expect(reportsOutcome(change('1', 'employee CAI-0012'))).toEqual({
      key: 'employees.history.reports.employee',
      count: 1,
      code: 'CAI-0012',
    });
    expect(reportsOutcome(change('2', 'failed'))?.key).toBe('employees.history.reports.failed');
  });

  it('says nothing of an action that touched nobody, or recorded in the older words', () => {
    expect(reportsOutcome([])).toBeNull();
    expect(reportsOutcome(change('managerId:64b', 'unassigned (2)'))).toBeNull();
  });
});
