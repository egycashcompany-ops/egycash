// What an action did with the people under the employee, for its line in the history (P-ORG-4 §4.5).
// The answer given and what was done can differ: the person named may have left before the day.
import { type EmployeeActionDto } from '@ecms/contracts';

const OUTCOMES: Readonly<Record<string, string>> = {
  follow: 'employees.history.reports.follow',
  vacant: 'employees.history.reports.vacant',
  failed: 'employees.history.reports.failed',
};

/** The text and what fills it; null for an action that touched nobody, or one from before P-ORG-4. */
export const reportsOutcome = (
  changes: EmployeeActionDto['changes'],
): { key: string; count: number; code: string } | null => {
  const change = changes.find((entry) => entry.field === 'directReports');
  if (change === undefined || !/^\d+$/.test(String(change.from))) return null;
  const count = Number(change.from);
  const to = String(change.to);
  const known = OUTCOMES[to];
  if (known !== undefined) return { key: known, count, code: '' };
  const code = /^employee (.+)$/.exec(to)?.[1];
  return code === undefined ? null : { key: 'employees.history.reports.employee', count, code };
};
