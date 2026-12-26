// Nobody makes themselves a manager (P-ORG-4 E-2, §6). Naming who decides other people's requests and
// deciding them are kept apart, as the status officers' groups keep them.
//
// Judged by what a change DOES, not by which screen makes it: a line that names the caller's job, a line
// that reaches them over a vacant one, and a job dragged into the section where the caller holds it all
// put people under them. So the check compares the whole company before and after, and the chart asks it
// for every write that sets a line or moves a place (`platform/organization/org-chart/org-chart.guard`).
import { ErrorCodes } from '@ecms/contracts';
import { setChartGuard, type ChartChange, type ChartInput } from '../../../platform/organization';
import { AppError } from '../../../shared/errors';
import { loadReportingCompany, reportingBoxes, type ReportingCompany } from './reporting-snapshot';
import { resolveReporting, type ReportingSnapshot, type ReportingTree } from './reporting-tree';

/**
 * The people `after` puts under this employee who were not under them `before`: as their direct
 * manager, or as the one who receives their requests because the jobs between them are vacant.
 */
export const newlyUnder = (
  employeeId: string,
  before: ReportingTree,
  after: ReportingTree,
): string[] => {
  const under = (tree: ReportingTree): string[] => [
    ...tree.directReportsOf(employeeId),
    ...tree.decidedBy(employeeId),
  ];
  const had = new Set(under(before));
  return [...new Set(under(after))].filter((id) => !had.has(id));
};

/**
 * Judge a change of the company's lines; answers with the company as the change would leave it.
 * Somebody the author has in `otherwise`, the company without this one choice, is not given by it.
 */
export const judgeAuthorOf = (
  company: ReportingCompany,
  after: ReportingSnapshot,
  by: string,
  otherwise?: ReportingSnapshot,
): ReportingTree => {
  const tree = resolveReporting(after);
  const author = company.employeeOfLogin(by);
  const gainedOver = (before: ReportingSnapshot): string[] =>
    author === null ? [] : newlyUnder(author, resolveReporting(before), tree);
  const gained = gainedOver(company.snapshot);
  const byThis = otherwise === undefined ? gained : gainedOver(otherwise);
  if (gained.some((id) => byThis.includes(id))) {
    throw new AppError(
      ErrorCodes.REPORTING_SELF_APPOINTMENT,
      403,
      'this would make you the manager of other employees — somebody else must do it',
    );
  }
  return tree;
};

/** The same, for a change of the chart. */
export const judgeAuthor = (
  company: ReportingCompany,
  after: ChartInput,
  by: string,
): ReportingTree =>
  judgeAuthorOf(company, { ...company.snapshot, boxes: reportingBoxes(after) }, by);

/** Registered at module load (`hr.module.ts`). */
export const registerReportingGuard = (): void => {
  setChartGuard(async ({ before, after, by }: ChartChange): Promise<void> => {
    judgeAuthor(await loadReportingCompany(before), after, by);
  });
};
