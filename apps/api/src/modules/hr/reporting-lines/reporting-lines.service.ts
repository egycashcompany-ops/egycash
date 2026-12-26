// Reporting lines, HR's side (P-ORG-4 §4.4, ADR-047): saving a box's line, previewing what it would
// do, the state of the whole chart, and the manager on a profile.
//
// The chart owns the line and its rules (`platform/organization/org-chart/org-chart.reporting.ts`), and
// asks HR the one thing it cannot know, whether a change makes its author a manager
// (`self-appointment.ts`). The preview asks the same, so it refuses what the save would.
import {
  HrReportingSettingKeys,
  type ClearPersonalLinesDto,
  type EmployeeReportingDto,
  type OrgChartBoxDto,
  type OrgChartDto,
  type PreviewReportingLine,
  type ReportingPreviewDto,
  type ReportingPreviewGroupDto,
  type ReportingStateDto,
  type SetReportingLine,
} from '@ecms/contracts';
import {
  judgeReportingLine,
  orgChartReporting,
  orgChartService,
  withLine,
} from '../../../platform/organization';
import { settingsService } from '../../../platform/settings';
import { NotFoundError } from '../../../shared/errors';
import { type AuthContext } from '../../../shared/types';
import { currentOperatingBranch } from '../shared/operating-branch';
import { namingPeople } from './reporting-people';
import { endPersonalLines } from './personal-lines';
import { loadReportingCompany, type ReportingCompany } from './reporting-snapshot';
import { resolveReporting } from './reporting-tree';
import { linesActive } from './reporting.settings';
import { judgeAuthor } from './self-appointment';

const boxesNamed = ({ boxes }: ReportingCompany, ids: readonly string[]): OrgChartBoxDto[] =>
  ids.flatMap((id) => boxes.get(id) ?? []);

class ReportingLinesService {
  /** Set a box's whole line; answers with the fresh chart, as the chart's other writes do. */
  async set(ctx: AuthContext, placeId: string, input: SetReportingLine): Promise<OrgChartDto> {
    await orgChartReporting.set(placeId, input, ctx.userId);
    return orgChartService.chart();
  }

  /** Who the box's people would answer to, grouped by the branch they work in and their managers. */
  async preview(ctx: AuthContext, input: PreviewReportingLine): Promise<ReportingPreviewDto> {
    const { placeId: asked, ...line } = input;
    const company = await loadReportingCompany();
    const judged = judgeReportingLine(company.chart, company.boxes, asked, line);
    const placeId = judged.place.id;
    const after = judgeAuthor(company, withLine(company.chart, placeId, judged.line), ctx.userId);
    const names = namingPeople(company);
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
        vacantJobs: boxesNamed(
          company,
          answer.superiorBoxIds.filter(
            (box) => !after.holdersOf(box).some((holder) => answer.direct.includes(holder)),
          ),
        ),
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

  /** «إعادتهم إلى الشجرة»: end the personal lines of the people in a box. */
  async clearPersonal(ctx: AuthContext, placeId: string): Promise<ClearPersonalLinesDto> {
    const company = await loadReportingCompany();
    const box = placeId.toLowerCase();
    if (!company.boxes.has(box)) throw new NotFoundError('this job is no longer in this place');
    const people = resolveReporting(company.snapshot).holdersOf(box);
    return { cleared: await endPersonalLines(company, people, ctx.userId) };
  }

  /** Whether requests go by the lines, and how far the chart is from complete. */
  async state(): Promise<ReportingStateDto> {
    const [active, company] = await Promise.all([linesActive(), loadReportingCompany()]);
    const tree = resolveReporting(company.snapshot);
    const belowTheTop = company.snapshot.people.flatMap(({ id }) => {
      const answer = tree.answerFor(id);
      return answer === null || answer.gap === 'top' ? [] : [answer];
    });
    return {
      active,
      boxesWithoutLine: company.chart.places.filter(
        ({ id, reporting }) =>
          company.boxes.get(id)?.shown === true &&
          reporting?.isTop !== true &&
          !(reporting?.toPlaceIds ?? []).some((box) => company.boxes.has(box)),
      ).length,
      employeesWithoutManager: belowTheTop.filter(({ direct }) => direct.length === 0).length,
      employeesToHr: belowTheTop.filter(({ deciders }) => deciders.length === 0).length,
    };
  }

  /**
   * «بدء العمل بالتبعية», or stopping it: from the next request on. Under the chart's own key, which is
   * who fills the chart in and knows when it is ready; `setting.edit` is not asked for this one setting.
   */
  async setState(ctx: AuthContext, active: boolean): Promise<ReportingStateDto> {
    await settingsService.set(
      { ...ctx, permissions: { ...ctx.permissions, 'setting.edit': 'organization' } },
      { key: HrReportingSettingKeys.LinesActive, scope: 'organization', value: active },
    );
    return this.state();
  }

  /** An employee's manager, for their profile: null once they have left. */
  async profileOf(employeeId: string): Promise<EmployeeReportingDto | null> {
    return (await this.profilesOf([employeeId])).get(employeeId) ?? null;
  }

  /** The same for several people, the company read once. Who has left is not in the answer. */
  async profilesOf(employeeIds: readonly string[]): Promise<Map<string, EmployeeReportingDto>> {
    if (employeeIds.length === 0) return new Map();
    const [active, company] = await Promise.all([linesActive(), loadReportingCompany()]);
    const tree = resolveReporting(company.snapshot);
    const names = namingPeople(company);
    return new Map(
      employeeIds.flatMap((id) => {
        const answer = tree.answerFor(id);
        if (answer === null) return [];
        return [
          [
            id,
            {
              source: answer.source,
              gap: answer.gap,
              superiorJobs: boxesNamed(company, answer.superiorBoxIds),
              managers: names.people(answer.direct),
              handledBy: active ? names.handledBy(answer) : null,
            },
          ] as const,
        ];
      }),
    );
  }
}

export const reportingLinesService = new ReportingLinesService();
