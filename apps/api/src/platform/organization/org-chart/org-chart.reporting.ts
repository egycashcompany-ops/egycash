// Which box answers to which (P-ORG-4 §4.1, ADR-047) — the write, and the rules a line must keep.
//
// «أحدد تبعيه كل مسمي لغيره من خلال زر فى نهاية مربع كل مسمي»: a line lives on the job's PLACE
// (`job_title_places.reporting`) and names the place above it, with exceptions per branch. HR works out
// from the lines who manages whom (`modules/hr/reporting-lines`), so three things must always hold:
//
//   · a line names a box that exists, and never its own;
//   · following the lines up never comes back to where it started, in ANY branch: an exception can
//     close a loop in Alexandria that the company-wide lines do not have;
//   · a new target is a box the chart shows. One already stored may stay after its job or section was
//     stopped, as a stopped place may (`job-place-plan.ts`): a form that was sent it sends it back.
//
// One transaction that loads the chart through its session, like every chart write (§5.4). Two saves
// in the same instant on two boxes do not see each other and could close a loop between them; the
// reader stops at a box it has been to, and the next save of either is refused until it is opened.
//
// Who may write is HR's question, and so is who may not (a caller making themselves a manager):
// `modules/hr/reporting-lines` asks both before it comes here.
import { Types } from 'mongoose';
import {
  ErrorCodes,
  PlatformEvents,
  superiorPlaceOf,
  type ApiErrorDetail,
  type OrgChartBoxDto,
  type ReportingLine,
  type SetReportingLine,
} from '@ecms/contracts';
import { BusinessRuleError, NotFoundError, StaleDocumentError } from '../../../shared/errors';
import { unitOfWork } from '../../kernel/unit-of-work';
import { auditService, type AuditEntry } from '../../audit';
import { emit } from '../../kernel/event-bus';
import { JobPlaceModel } from '../job-places/job-place.model';
import { boxesOf, indexOrgChart, type ChartInput, type ChartPlace } from './org-chart.groups';
import { loadOrgChart } from './org-chart.load';

/** Why a line cannot be saved, as the refusal the screens word. */
export interface LineRefusal {
  code: typeof ErrorCodes.REPORTING_TARGET_INVALID | typeof ErrorCodes.REPORTING_LOOP;
  message: string;
  details?: ApiErrorDetail[];
}

type Lines = ReadonlyMap<string, ReportingLine | null>;

/** Ids as the server holds them. */
export const normalizeLine = (input: ReportingLine): ReportingLine => ({
  toPlaceId: input.toPlaceId === null ? null : input.toPlaceId.toLowerCase(),
  isTop: input.isTop,
  exceptions: input.exceptions.map((exception) => ({
    branchId: exception.branchId.toLowerCase(),
    toPlaceId: exception.toPlaceId.toLowerCase(),
  })),
});

/**
 * The boxes on a loop through `placeId`, in the order they answer to one another, or null when there
 * is none: for the company-wide lines, and for each branch any line makes an exception for.
 */
export const loopThrough = (placeId: string, lines: Lines): string[] | null => {
  const branches = new Set<string | null>([null]);
  for (const line of lines.values()) {
    for (const exception of line?.exceptions ?? []) branches.add(exception.branchId);
  }
  for (const branchId of branches) {
    const path: string[] = [];
    let at: string | null = placeId;
    while (at !== null && !path.includes(at)) {
      path.push(at);
      at = superiorPlaceOf(lines.get(at) ?? null, branchId);
    }
    if (at === placeId) return path;
  }
  return null;
};

const targetsOf = (line: ReportingLine | null): string[] =>
  line === null
    ? []
    : [
        ...(line.toPlaceId === null ? [] : [line.toPlaceId]),
        ...line.exceptions.map((exception) => exception.toPlaceId),
      ];

/** Judge a line against the chart it would join. Pure; `line` is normalized. */
export const refuseLine = (
  place: ChartPlace,
  line: ReportingLine,
  chart: ChartInput,
  boxes: ReadonlyMap<string, OrgChartBoxDto>,
): LineRefusal | null => {
  const invalid = (message: string): LineRefusal => ({
    code: ErrorCodes.REPORTING_TARGET_INVALID,
    message,
  });
  if (line.isTop && targetsOf(line).length > 0) {
    return invalid('a job at the top of the chart answers to nobody');
  }
  const branchIds = line.exceptions.map((exception) => exception.branchId);
  if (new Set(branchIds).size !== branchIds.length) return invalid('each branch once');
  const stored = place.reporting;
  const known = new Set([
    ...chart.branches.map((branch) => branch.id),
    ...(stored?.exceptions ?? []).map((exception) => exception.branchId),
  ]);
  if (branchIds.some((id) => !known.has(id))) return invalid('no such branch');

  const kept = new Set(targetsOf(stored));
  for (const target of targetsOf(line)) {
    if (target === place.id) return invalid('a job cannot answer to itself');
    const box = boxes.get(target);
    if (box === undefined) return invalid('the job above is no longer on the chart');
    if (!box.shown && !kept.has(target)) return invalid('the job above is stopped');
  }

  const lines = new Map<string, ReportingLine | null>(
    chart.places.map((other) => [other.id, other.id === place.id ? line : other.reporting]),
  );
  const loop = loopThrough(place.id, lines);
  if (loop === null) return null;
  return {
    code: ErrorCodes.REPORTING_LOOP,
    message: 'the jobs would answer to one another in a circle',
    details: loop.map((id) => ({ code: 'job', message: boxes.get(id)?.job.ar ?? id })),
  };
};

/** «رئيس قسم الدعم الفني — تكنولوجيا المعلومات › الدعم الفني», as the audit shows a box. */
const boxLabel = (box: OrgChartBoxDto | undefined): string =>
  box === undefined
    ? '—'
    : `${box.job.ar} — ${box.department.ar}${box.section === null ? '' : ` › ${box.section.ar}`}`;

/** A whole line in words: what the job's history keeps. */
const lineLabels = (
  line: ReportingLine | null,
  chart: ChartInput,
  boxes: ReadonlyMap<string, OrgChartBoxDto>,
): string[] => {
  if (line === null) return [];
  const branchNames = new Map(chart.branches.map((branch) => [branch.id, branch.name.ar]));
  return [
    ...(line.isTop ? ['أعلى الهيكل'] : []),
    ...(line.toPlaceId === null ? [] : [boxLabel(boxes.get(line.toPlaceId))]),
    ...line.exceptions.map(
      (exception) =>
        `${branchNames.get(exception.branchId) ?? exception.branchId}: ${boxLabel(boxes.get(exception.toPlaceId))}`,
    ),
  ];
};

const sameLine = (a: ReportingLine | null, b: ReportingLine): boolean =>
  a !== null &&
  a.toPlaceId === b.toPlaceId &&
  a.isTop === b.isTop &&
  a.exceptions.length === b.exceptions.length &&
  a.exceptions.every(
    (exception) =>
      superiorPlaceOf({ ...b, toPlaceId: null }, exception.branchId) === exception.toPlaceId,
  );

/** The box a request names, at the version its form was opened on — or the refusal. */
const boxAtVersion = (chart: ChartInput, placeId: string, basedOn: number): ChartPlace => {
  const place = chart.places.find((other) => other.id === placeId.toLowerCase());
  if (place === undefined) throw new NotFoundError('this job is no longer in this place');
  if ((place.reporting?.version ?? 0) !== basedOn) {
    throw new StaleDocumentError('The reporting line changed since it was read — reload the chart');
  }
  return place;
};

/**
 * A line somebody asks for, judged against `chart`: the box it is for and the line as it would be
 * stored, or the refusal thrown. The save judges the chart its transaction read; HR's preview, and
 * its check that nobody makes themselves a manager, judge the one they work the managers out from.
 */
export const judgeReportingLine = (
  chart: ChartInput,
  boxes: ReadonlyMap<string, OrgChartBoxDto>,
  placeId: string,
  input: SetReportingLine,
): { place: ChartPlace; line: ReportingLine } => {
  const place = boxAtVersion(chart, placeId, input.basedOn);
  const line = normalizeLine(input);
  const refusal = refuseLine(place, line, chart, boxes);
  if (refusal !== null) throw new BusinessRuleError(refusal.message, refusal.code, refusal.details);
  return { place, line };
};

export const orgChartReporting = {
  /** Set one box's whole line. */
  async set(placeId: string, input: SetReportingLine, by: string): Promise<void> {
    const saved = await unitOfWork(
      async (session): Promise<{ audit: AuditEntry; jobTitleId: string } | null> => {
        const chart = await loadOrgChart({ session });
        const boxes = boxesOf(chart, indexOrgChart(chart));
        const { place, line } = judgeReportingLine(chart, boxes, placeId, input);
        if (sameLine(place.reporting, line)) return null;

        const oid = (id: string): Types.ObjectId => new Types.ObjectId(id);
        await JobPlaceModel.updateOne(
          { _id: oid(place.id), isDeleted: false },
          {
            $set: {
              reporting: {
                toPlaceId: line.toPlaceId === null ? null : oid(line.toPlaceId),
                isTop: line.isTop,
                exceptions: line.exceptions.map((exception) => ({
                  branchId: oid(exception.branchId),
                  toPlaceId: oid(exception.toPlaceId),
                })),
                version: input.basedOn + 1,
              },
              updatedBy: oid(by),
            },
          },
          { session },
        ).exec();
        return {
          jobTitleId: place.jobTitleId,
          audit: {
            entityRef: { moduleId: 'platform', entityType: 'jobTitle', entityId: place.jobTitleId },
            action: 'update',
            changes: [
              {
                field: 'reportsTo',
                old: lineLabels(place.reporting, chart, boxes),
                new: lineLabels(line, chart, boxes),
              },
            ],
          },
        };
      },
    );
    if (saved === null) return;
    // After the commit, as every chart write records (§5.4). The audit row is what refreshes the
    // charts open elsewhere (`platform.jobTitle` in the realtime registry).
    await auditService.recordMany([saved.audit]);
    await emit(PlatformEvents.OrgUnitChanged, {
      unitType: 'jobTitle',
      unitId: saved.jobTitleId,
      change: 'updated',
    });
  },
};
