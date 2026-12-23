// What a module above the platform must agree to before the chart changes (P-ORG-4 §6).
//
// The chart's own rules are judged here in the platform. Whether a change makes its author somebody's
// manager is not one of them: only HR knows who holds a job. HR registers its check at module load, and
// every write that sets a line or moves a place asks it, INSIDE the transaction and on the chart that
// transaction read — a line and a drag of the job's box can each make somebody a manager.
import { type ChartInput } from './org-chart.groups';

export interface ChartChange {
  before: ChartInput;
  after: ChartInput;
  /** The user making the change. */
  by: string;
}

/** Throws to refuse. */
type ChartGuard = (change: ChartChange) => Promise<void>;

let guard: ChartGuard | null = null;

export const setChartGuard = (check: ChartGuard): void => {
  guard = check;
};

export const askChartGuard = async (change: ChartChange): Promise<void> => {
  if (guard !== null) await guard(change);
};
