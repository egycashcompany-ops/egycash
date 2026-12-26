// Reporting lines — «المدير المباشر» from the org chart (P-ORG-4, ADR-047,
// docs/12-planning/reporting-lines-design.md). The line itself belongs to a job's place on the chart
// (`platform/org-chart.ts`); here is what HR makes of the lines: who manages whom.
//
// The lines are shown and previewed whether or not they are in use. They route requests only while
// `hr.reporting.linesActive` is on, once the chart is filled in (design E-1).
import { z } from 'zod';
import { objectId } from '../common/index.js';
import { type LocalizedString } from '../common/localized.js';
import { firstCheckedOption, validBeforeTransform } from '../common/zod-compat.js';
import { type OrgChartBoxDto, SetReportingLineSchema } from '../platform/org-chart.js';

/** `hr.reporting.*` settings, per D-PR-01. */
export const HrReportingSettingKeys = {
  /** Requests go by the org chart's lines. Default OFF: they go to the manager on the employee's file. */
  LinesActive: 'hr.reporting.linesActive',
} as const;

/** The most people a preview or a profile names; the count beside them says how many there are. */
export const REPORTING_PEOPLE_NAMED = 5;

/** `POST /hr/reporting-lines/preview`: a box's line as it would be saved, and nothing saved. */
export const PreviewReportingLineSchema = z
  .object({ placeId: objectId(), ...SetReportingLineSchema.shape })
  .strict();
export type PreviewReportingLine = z.infer<typeof PreviewReportingLineSchema>;

/** An employee, named as another's manager. */
export interface ReportingPersonDto {
  employeeId: string;
  code: string;
  name: string;
  jobTitle: LocalizedString | null;
  /** Where they work: the operating branch. */
  branch: LocalizedString | null;
}

/** Some people, the first few of them named. */
export interface ReportingPeopleDto {
  count: number;
  named: ReportingPersonDto[];
}

/**
 * Where an employee's manager comes from: one named for this employee alone, the chart, the manager
 * typed on their own file, or nowhere (HR decides their requests).
 */
export type ReportingSource = 'personal' | 'chart' | 'file' | 'none';

/**
 * Why the chart names nobody: their job is not in their place on it; it is there more than once and
 * they have no section; no line is set; the line says «أعلى الهيكل»; or every job above is vacant.
 */
export type ReportingGap = 'notOnChart' | 'ambiguous' | 'noLine' | 'top' | 'vacant';

/** The people of a box who work in one branch and would have the same managers. */
export interface ReportingPreviewGroupDto {
  branchId: string;
  branch: LocalizedString;
  employeeCount: number;
  gap: ReportingGap | null;
  managers: ReportingPeopleDto;
  /** The jobs above that nobody holds for them: with several above, some may be and others not. */
  vacantJobs: OrgChartBoxDto[];
  /** Who receives their requests, when it is not the managers; nobody (`count` 0) means HR. */
  handledBy: ReportingPeopleDto | null;
}

export interface ReportingPreviewDto {
  /** Everybody in the box, the ones with a personal line included. */
  employeeCount: number;
  /** Those who answer to somebody named for them alone: the line does not change them. */
  personalCount: number;
  groups: ReportingPreviewGroupDto[];
}

/** `GET /hr/reporting-lines/state`: whether requests go by the lines, and how far the chart is from complete. */
export interface ReportingStateDto {
  active: boolean;
  /** Boxes the chart shows that name no box above them, «أعلى الهيكل» aside. */
  boxesWithoutLine: number;
  /** Employed people nobody manages, those at the top aside. A vacant job passes their requests up. */
  employeesWithoutManager: number;
  /** Employed people whose requests nobody above can act on, those at the top aside: HR decides them. */
  employeesToHr: number;
}

/** `PUT /hr/reporting-lines/state`: «بدء العمل بالتبعية», or stopping it. */
export const SetReportingStateSchema = z.object({ active: z.boolean() }).strict();
export type SetReportingState = z.infer<typeof SetReportingStateSchema>;

/** An employee's own reporting line, on their profile. */
export interface EmployeeReportingDto {
  source: ReportingSource;
  gap: ReportingGap | null;
  /** The boxes above theirs, vacant or not. */
  superiorJobs: OrgChartBoxDto[];
  managers: ReportingPeopleDto;
  /**
   * Who receives their requests, when it is not the managers; nobody (`count` 0) means HR. Null when
   * it is, and while the lines are not in use.
   */
  handledBy: ReportingPeopleDto | null;
}

/** An id, or empty for «none»: no section, or the appointment branch again. */
const idOrNone = z
  .union([objectId(), z.literal('')])
  .check(firstCheckedOption())
  .check(validBeforeTransform())
  .transform((id) => (id === '' ? null : id))
  .optional();

/**
 * `?type=transfer&branchId=…`: the move as the action would name it, since who is concerned depends on
 * where the employee goes. Without a `type` they leave the company.
 */
export const ManagerReportsQuerySchema = z
  .object({
    type: z.enum(['promotion', 'transfer', 'operatingBranchChange']).optional(),
    jobTitleId: objectId().optional(),
    branchId: objectId().optional(),
    departmentId: objectId().optional(),
    sectionId: idOrNone,
    operatingBranchId: idOrNone,
  })
  .strict();
export type ManagerReportsQuery = z.infer<typeof ManagerReportsQuerySchema>;

/**
 * `GET /hr/reporting-lines/employees/:id/reports`: whom moving or losing this employee concerns, and
 * who else could take them.
 */
export interface ManagerReportsDto {
  /**
   * Those the move would leave without a manager, all of them. The ones the employee goes on managing
   * from the new place are not here.
   */
  asked: ReportingPersonDto[];
  /** The ones who answer to this employee alone in the new place too, by the chart. */
  keptCount: number;
  /** The ones another manager shares and keeps: they are not asked about. */
  sharedCount: number;
  /** The other people at work with the same job title, in any branch; empty when nobody is asked about. */
  otherHolders: ReportingPersonDto[];
  /** Who answers for those asked about, if the job is left vacant. */
  ifVacant: {
    /** Their direct managers then: the chart may still name somebody. */
    managers: ReportingPeopleDto;
    /** Who receives the requests of those it names nobody for. */
    receivers: ReportingPeopleDto;
    /** How many of them would have their requests go to HR. */
    toHrCount: number;
  };
  /**
   * How many people under OTHER managers would lose theirs, because the job would then be held in more
   * than one branch: the chart takes a holder in another branch only while one branch has them all.
   */
  elsewhereCount: number;
  /**
   * Whether requests go by the lines yet. While they do not, `receivers` and `toHrCount` say who would
   * receive them and not who does: the file does, or HR.
   */
  isInUse: boolean;
}

/**
 * `GET /hr/reporting-lines/employees/:id/returning`: the people given to somebody else when the job this
 * employee holds now was left, and who would answer to them again on the chart. Empty when nobody is.
 */
export interface ReturningReportsDto {
  people: ReportingPersonDto[];
  /** Whom they answer to meanwhile. */
  managers: ReportingPeopleDto;
}

/** `POST` on the same path: «هل يعودون إليها؟». Either answer is final: the question is not asked again. */
export const AnswerReturningReportsSchema = z.object({ back: z.boolean() }).strict();
export type AnswerReturningReports = z.infer<typeof AnswerReturningReportsSchema>;

/** `POST /hr/reporting-lines/:placeId/clear-personal`. */
export interface ClearPersonalLinesDto {
  cleared: number;
}
