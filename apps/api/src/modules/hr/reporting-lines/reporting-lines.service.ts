// Reporting lines, HR's side (P-ORG-4 §4.4, ADR-047): saving a box's line, previewing what it would
// do, the state of the whole chart, and the manager on a profile.
//
// The chart owns the line and its rules (`platform/organization/org-chart/org-chart.reporting.ts`).
// What is asked here first is the one thing the platform cannot know: whether the save makes the
// caller a manager. Naming who decides other people's requests and deciding them are kept apart
// (E-2), as the status officers' groups keep them.
import {
  ErrorCodes,
  REPORTING_PEOPLE_NAMED,
  type EmployeeReportingDto,
  type OrgChartDto,
  type PreviewReportingLine,
  type ReportingLine,
  type ReportingPeopleDto,
  type ReportingPersonDto,
  type ReportingPreviewDto,
  type ReportingPreviewGroupDto,
  type ReportingStateDto,
  type SetReportingLine,
} from '@ecms/contracts';
import {
  judgeReportingLine,
  orgChartReporting,
  orgChartService,
} from '../../../platform/organization';
import { AppError } from '../../../shared/errors';
import { type AuthContext } from '../../../shared/types';
import { currentOperatingBranch } from '../shared/operating-branch';
import { loadReportingCompany, type ReportingCompany } from './reporting-snapshot';
import {
  resolveReporting,
  type ReportingAnswer,
  type ReportingSnapshot,
  type ReportingTree,
} from './reporting-tree';

const NAMELESS = { ar: '', en: '' };

/** The company as it would be with one box's line changed. */
const withLine = (
  snapshot: ReportingSnapshot,
  placeId: string,
  line: ReportingLine,
): ReportingSnapshot => ({
  ...snapshot,
  boxes: snapshot.boxes.map((box) => (box.id === placeId ? { ...box, line } : box)),
});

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

const sameIds = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((id) => b.includes(id));

/** Names people out of a company already read. */
const naming = ({ chart, employees }: ReportingCompany) => {
  const jobs = new Map(chart.jobs.map((job) => [job.id, job.name]));
  const branches = new Map(chart.branches.map((branch) => [branch.id, branch.name]));
  const person = (id: string): ReportingPersonDto[] => {
    const employee = employees.get(id);
    if (employee === undefined) return [];
    return [
      {
        employeeId: id,
        code: employee.code,
        name: employee.personal.fullNameAr,
        jobTitle: jobs.get(String(employee.employment.jobTitleId)) ?? null,
        branch: branches.get(currentOperatingBranch(employee)) ?? null,
      },
    ];
  };
  const people = (ids: readonly string[]): ReportingPeopleDto => ({
    count: ids.length,
    named: ids.slice(0, REPORTING_PEOPLE_NAMED).flatMap(person),
  });
  return {
    people,
    branch: (id: string) => branches.get(id) ?? NAMELESS,
    /** Null when the managers themselves receive the requests. */
    handledBy: (answer: ReportingAnswer): ReportingPeopleDto | null =>
      answer.direct.length > 0 && sameIds(answer.direct, answer.deciders)
        ? null
        : people(answer.deciders),
  };
};

/** The line judged, and the company before and after it. Throws what the save would refuse. */
const tryLine = async (
  ctx: AuthContext,
  placeId: string,
  input: SetReportingLine,
): Promise<{ company: ReportingCompany; placeId: string; after: ReportingTree }> => {
  const company = await loadReportingCompany();
  const { place, line } = judgeReportingLine(company.chart, company.boxes, placeId, input);
  const after = resolveReporting(withLine(company.snapshot, place.id, line));
  const caller = company.employeeOfLogin(ctx.userId);
  if (caller !== null && newlyUnder(caller, resolveReporting(company.snapshot), after).length > 0) {
    throw new AppError(
      ErrorCodes.REPORTING_SELF_APPOINTMENT,
      403,
      'this line would make you the manager of other employees — somebody else must set it',
    );
  }
  return { company, placeId: place.id, after };
};

class ReportingLinesService {
  /** Set a box's whole line; answers with the fresh chart, as the chart's other writes do. */
  async set(ctx: AuthContext, placeId: string, input: SetReportingLine): Promise<OrgChartDto> {
    await tryLine(ctx, placeId, input);
    await orgChartReporting.set(placeId, input, ctx.userId);
    return orgChartService.chart();
  }

  /** Who the box's people would answer to, grouped by the branch they work in and their managers. */
  async preview(ctx: AuthContext, input: PreviewReportingLine): Promise<ReportingPreviewDto> {
    const { placeId: asked, ...line } = input;
    const { company, placeId, after } = await tryLine(ctx, asked, line);
    const names = naming(company);
    const holders = after.holdersOf(placeId);

    let personalCount = 0;
    const groups = new Map<string, ReportingPreviewGroupDto>();
    for (const id of holders) {
      const employee = company.employees.get(id);
      const answer = after.answerFor(id);
      if (employee === undefined || answer === null) continue;
      if (answer.source === 'personal') {
        personalCount += 1;
        continue;
      }
      const branchId = currentOperatingBranch(employee);
      const key = JSON.stringify([branchId, answer.gap, answer.direct, answer.deciders]);
      const group = groups.get(key);
      if (group !== undefined) {
        group.employeeCount += 1;
        continue;
      }
      groups.set(key, {
        branchId,
        branch: names.branch(branchId),
        employeeCount: 1,
        gap: answer.gap,
        managers: names.people(answer.direct),
        handledBy: names.handledBy(answer),
      });
    }
    return {
      employeeCount: holders.length,
      personalCount,
      groups: [...groups.values()].sort(
        (a, b) => a.branch.ar.localeCompare(b.branch.ar, 'ar') || b.employeeCount - a.employeeCount,
      ),
    };
  }

  /** How far the chart is from complete. */
  async state(): Promise<ReportingStateDto> {
    const company = await loadReportingCompany();
    const tree = resolveReporting(company.snapshot);
    return {
      boxesWithoutLine: company.chart.places.filter(
        ({ id, reporting }) =>
          company.boxes.get(id)?.shown === true &&
          reporting?.isTop !== true &&
          (reporting?.toPlaceId ?? null) === null,
      ).length,
      employeesWithoutManager: company.snapshot.people.filter(({ id }) => {
        const answer = tree.answerFor(id);
        return answer !== null && answer.direct.length === 0 && answer.gap !== 'top';
      }).length,
    };
  }

  /** An employee's manager, for their profile: null once they have left. */
  async profileOf(employeeId: string): Promise<EmployeeReportingDto | null> {
    const company = await loadReportingCompany();
    const answer = resolveReporting(company.snapshot).answerFor(employeeId);
    if (answer === null) return null;
    return {
      source: answer.source,
      gap: answer.gap,
      superiorJob:
        answer.superiorBoxId === null ? null : (company.boxes.get(answer.superiorBoxId) ?? null),
      managers: naming(company).people(answer.direct),
    };
  }
}

export const reportingLinesService = new ReportingLinesService();
