// A job title's places in the company structure (P-ORG-3, ADR-038).
//
// One row per place: a company DEPARTMENT (its catalog entry), optionally narrowed to one of that
// department's SECTION entries. Catalog entries, never a branch's rows — «العمليات» is Operations in
// every branch, including one that opens next year, and a place held against rows would need one row
// per branch and none for a branch added later.
//
// TWO STRUCTURES (design §12): the head office has its own, and every other branch shares one. A place
// belongs to one of them; a job in both has a row in each, with its own order and its own line.
//
// DESCRIPTIVE. Nothing checks a person's registration against these rows, and nothing here counts,
// reserves or limits anything: no headcount, seat or vacancy (ADR-030). A job made inactive keeps its
// places; they are hidden while their department or section is stopped, never deleted for it.
//
// ONE THING IS READ ELSEWHERE: `reporting`, the places this one answers to (P-ORG-4, ADR-047). HR works
// out from it who manages whom (`modules/hr/reporting-lines`). It is why a place moved inside its
// department keeps its row, and why one that others answer to is not removed.
import { Schema, Types, model } from 'mongoose';
import { ORG_STRUCTURES, type OrgStructure } from '@ecms/contracts';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../shared/base/base.model';

/**
 * The places answered to: the first, and any others beside it. They count alike; they are stored
 * apart because a line held one place until 2026-12-24. Rows saved before then have no
 * `alsoToPlaceIds`, and a release rolled back to that day still finds the first where it looks.
 */
export interface JobPlaceTargetsSub {
  toPlaceId: Types.ObjectId | null;
  alsoToPlaceIds?: Types.ObjectId[];
}

export const storedTargets = (placeIds: readonly string[]): Required<JobPlaceTargetsSub> => {
  const [first, ...others] = placeIds.map((id) => new Types.ObjectId(id));
  return { toPlaceId: first ?? null, alsoToPlaceIds: others };
};

export const targetsStored = ({ toPlaceId, alsoToPlaceIds }: JobPlaceTargetsSub): string[] =>
  toPlaceId == null ? [] : [toPlaceId, ...(alsoToPlaceIds ?? [])].map(String);

/** Which places this one answers to, and where a branch differs. */
export interface JobPlaceReportingSub extends JobPlaceTargetsSub {
  /** «أعلى الهيكل»: answers to nobody, on purpose. */
  isTop: boolean;
  exceptions: ({ branchId: Types.ObjectId } & JobPlaceTargetsSub)[];
  /** 1 on the first save; a save names the one it was made on. */
  version: number;
}

export interface JobPlaceDoc extends BaseDocFields {
  jobTitleId: Types.ObjectId;
  /** Whose structure the place is in. The boot step gives rows from before it `branches`. */
  structure: OrgStructure;
  departmentCatalogId: Types.ObjectId;
  /** null: directly under the department. */
  sectionCatalogId: Types.ObjectId | null;
  /**
   * Where the job stands in its column (the department's direct jobs, or one section's), from 0.
   * Written only by the chart's reorder (`PUT /org-chart/order`, design §5.7); null until then, and
   * on a place added later, which then follows the ordered ones. The job's own update never changes
   * it: a place it keeps keeps its position.
   */
  position?: number | null;
  /** Written only by `orgChartReporting.set`; absent or null until somebody sets it. */
  reporting?: JobPlaceReportingSub | null;
}

const reportingSchema = new Schema<JobPlaceReportingSub>(
  {
    toPlaceId: { type: Schema.Types.ObjectId, default: null },
    alsoToPlaceIds: { type: [Schema.Types.ObjectId], default: [] },
    isTop: { type: Boolean, required: true, default: false },
    exceptions: {
      type: [
        new Schema(
          {
            branchId: { type: Schema.Types.ObjectId, required: true },
            toPlaceId: { type: Schema.Types.ObjectId, required: true },
            alsoToPlaceIds: { type: [Schema.Types.ObjectId], default: [] },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    version: { type: Number, required: true },
  },
  { _id: false },
);

const jobPlaceSchema = new Schema<JobPlaceDoc>(
  {
    jobTitleId: { type: Schema.Types.ObjectId, required: true },
    structure: { type: String, enum: ORG_STRUCTURES, required: true },
    departmentCatalogId: { type: Schema.Types.ObjectId, required: true },
    sectionCatalogId: { type: Schema.Types.ObjectId, default: null },
    position: { type: Number, default: null },
    reporting: { type: reportingSchema, default: null },
    ...baseFields,
  },
  baseSchemaOptions,
);

/** A job sits in one place of a structure once. */
jobPlaceSchema.index(
  { jobTitleId: 1, departmentCatalogId: 1, sectionCatalogId: 1, structure: 1 },
  {
    unique: true,
    name: 'ux_jobTitleId_departmentCatalogId_sectionCatalogId_structure',
    partialFilterExpression: { isDeleted: false },
  },
);
jobPlaceSchema.index({ departmentCatalogId: 1 }, { name: 'ix_departmentCatalogId' });
jobPlaceSchema.index({ sectionCatalogId: 1 }, { name: 'ix_sectionCatalogId' });
// «Does another place answer to this one?» — asked before a place is removed.
jobPlaceSchema.index({ 'reporting.toPlaceId': 1 }, { name: 'ix_reporting_to', sparse: true });
jobPlaceSchema.index(
  { 'reporting.exceptions.toPlaceId': 1 },
  { name: 'ix_reporting_exception_to', sparse: true },
);
jobPlaceSchema.index(
  { 'reporting.alsoToPlaceIds': 1 },
  { name: 'ix_reporting_also_to', sparse: true },
);
jobPlaceSchema.index(
  { 'reporting.exceptions.alsoToPlaceIds': 1 },
  { name: 'ix_reporting_exception_also_to', sparse: true },
);

export const JobPlaceModel = model<JobPlaceDoc>('JobPlace', jobPlaceSchema, 'job_title_places');
