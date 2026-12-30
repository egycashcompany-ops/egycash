// The company org chart and where each job sits (P-ORG-3, ADR-038, docs/12-planning/org-chart-design.md).
//
// «عبارة عن شارت بالشركة كلها .. فيه الإدارات والأقسام والمسميات الوظيفية»: one chart of the whole
// company, read from the rows every branch keeps and folded into the company's units, and «الأتنين
// يسمعوا فى بعض»: a job's place in it is one record that the chart and the job form both read and
// write.
//
// A JOB PLACE is a job title's place in the structure: a company department (its catalog entry),
// optionally narrowed to one of that department's section entries. A job may have several. It
// describes; nothing checks a person's registration against it, and it carries no headcount (ADR-030).
import { z } from 'zod';
import { integer, zod3Number } from '../common/zod-compat.js';
import { objectId, LocalizedStringSchema } from '../common/index.js';

/**
 * TWO STRUCTURES (design §12): «المهندسين (المقر الرئيسي) ليه هيكل .. وباقى الأفرع ليهم هيكل مختلف (بس
 * واحد للأفرع)». A place belongs to the head office's structure or to the one every other branch
 * shares: a job in both has a place in each, with its own order and its own reporting line. A company
 * with no head office marked has one structure, `branches`.
 */
export const ORG_STRUCTURES = ['headOffice', 'branches'] as const;
export const OrgStructureSchema = z.enum(ORG_STRUCTURES);
export type OrgStructure = z.infer<typeof OrgStructureSchema>;

/** The structure a branch's people stand in. */
export const structureOfBranch = (
  branchId: string,
  headOfficeBranchId: string | null,
): OrgStructure =>
  headOfficeBranchId !== null && branchId.toLowerCase() === headOfficeBranchId.toLowerCase()
    ? 'headOffice'
    : 'branches';

/** One job place as a write names it: the structure, the department entry, and a section of it or none. */
export const JobPlaceInputSchema = z
  .object({
    structure: OrgStructureSchema,
    departmentCatalogId: objectId(),
    /** null: directly under the department (a department may have no sections at all). */
    sectionCatalogId: objectId().nullable(),
  })
  .strict();
export type JobPlaceInput = z.infer<typeof JobPlaceInputSchema>;

/**
 * A job's WHOLE set of places, as the job form and the chart send it. At most 50 — a job sits in a
 * handful of departments, and the cap is what keeps a request from naming the whole catalog.
 * Duplicates are allowed on the wire and merged by the server: a «نقل إلى» onto a place the job
 * already has is a removal of the moved one, not an error.
 */
/** The most places one job may have — the job's update refuses more, and the one-time fill stores no more. */
export const JOB_PLACES_MAX = 50;
export const JobPlacesInputSchema = z.array(JobPlaceInputSchema).max(JOB_PLACES_MAX);

const distinct = (ids: readonly string[]): boolean =>
  new Set(ids.map((id) => id.toLowerCase())).size === ids.length;

/** «إضافة قسم»: a section entry under the department, with one row in each ticked branch. */
export const AddChartSectionSchema = z
  .object({
    departmentCatalogId: objectId(),
    name: LocalizedStringSchema,
    /** D-ORG3-4: at least one branch — a section with no rows could not be chosen anywhere. */
    branchIds: z
      .array(objectId())
      .min(1)
      .max(50)
      .refine(distinct, { message: 'each branch once' }),
  })
  .strict();
export type AddChartSection = z.infer<typeof AddChartSectionSchema>;

/** «تغيير الاسم»: the section entry and every row of its group, with the entry's version. */
export const RenameChartSectionSchema = z
  .object({ name: LocalizedStringSchema, version: zod3Number().check(integer()).min(0) })
  .strict();
export type RenameChartSection = z.infer<typeof RenameChartSectionSchema>;

/** «إيقاف القسم»: every active row of the section in one structure's branches stops. */
export const StopChartSectionSchema = z
  .object({ structure: OrgStructureSchema, version: zod3Number().check(integer()).min(0) })
  .strict();
export type StopChartSection = z.infer<typeof StopChartSectionSchema>;

/**
 * `PUT /platform/org-chart/order` — one column's jobs in the order the chart shows them (design
 * §5.7). «لما باجي أشد حاجة عشان أغير ترتيبها»: the jobs of a department, or of one of its sections,
 * are shown in an order the editor chooses by dragging or with the arrows.
 *
 * The list is the WHOLE column: every active job placed there, each once. A list that names a job the
 * column no longer has, or misses one it gained, was made from an older chart and is refused with
 * `STALE_DOCUMENT`, so a reorder never silently drops or misplaces a job somebody else just added.
 */
export const OrderChartColumnSchema = z
  .object({
    structure: OrgStructureSchema,
    departmentCatalogId: objectId(),
    /** null: the jobs placed directly under the department. */
    sectionCatalogId: objectId().nullable(),
    jobTitleIds: z
      .array(objectId())
      .min(1)
      .max(500)
      .refine((ids) => new Set(ids.map((id) => id.toLowerCase())).size === ids.length, {
        message: 'each job once',
      }),
  })
  .strict();
export type OrderChartColumn = z.infer<typeof OrderChartColumnSchema>;

// ── Reporting lines (P-ORG-4, ADR-047, docs/12-planning/reporting-lines-design.md) ───────────────
//
// «أحدد تبعيه كل مسمي لغيره من خلال زر فى نهاية مربع كل مسمي»: a job's PLACE on the chart — its box —
// may name the boxes it answers to, with exceptions per branch. The box and not the title: one title in
// two sections answers to two different heads.
//
// «يتبع أكثر من مسمى آخر»: the holders of every box named are direct managers alike, and any one of them
// decides, as two holders of one box always have.

/** The most branch exceptions one line may carry. */
export const REPORTING_EXCEPTIONS_MAX = 50;
/** The most boxes a job may answer to, for the whole company or in one branch. */
export const REPORTING_TARGETS_MAX = 10;

const reportingTargets = () =>
  z.array(objectId()).max(REPORTING_TARGETS_MAX).refine(distinct, { message: 'each job once' });

const reportingLineFields = {
  /** The boxes this one answers to; empty when nothing is chosen for the whole company. */
  toPlaceIds: reportingTargets(),
  /** «أعلى الهيكل»: answers to nobody, on purpose. Then no target and no exception. */
  isTop: z.boolean(),
  /** A branch whose people in this box answer to other boxes INSTEAD. Each branch once. */
  exceptions: z
    .array(
      z
        .object({
          branchId: objectId(),
          toPlaceIds: reportingTargets().refine((ids) => ids.length > 0, {
            message: 'at least one job',
          }),
        })
        .strict(),
    )
    .max(REPORTING_EXCEPTIONS_MAX),
  /** The line's version the form was opened on; 0 for a box that has none yet. */
  basedOn: zod3Number().check(integer()).min(0),
};

/** `PUT /hr/reporting-lines/:placeId`: the box's whole line. */
export const SetReportingLineSchema = z.object(reportingLineFields).strict();
export type SetReportingLine = z.infer<typeof SetReportingLineSchema>;

/** A line as the walk up the chart reads it, on the server and in the browser alike. */
export interface ReportingLine {
  toPlaceIds: readonly string[];
  isTop: boolean;
  exceptions: readonly { branchId: string; toPlaceIds: readonly string[] }[];
}

/** The boxes above, for somebody working in `branchId`: that branch's exception, else the line's own. */
export const superiorPlacesOf = (
  line: ReportingLine | null,
  branchId: string | null,
): readonly string[] => {
  if (line === null || line.isTop) return [];
  const exception = line.exceptions.find((entry) => entry.branchId === branchId);
  return exception?.toPlaceIds ?? line.toPlaceIds;
};

/** A box, named: what «يتبع» says, and what tells two boxes of one title apart. */
export interface OrgChartBoxDto {
  placeId: string;
  jobTitleId: string;
  job: { ar: string; en: string };
  department: { ar: string; en: string };
  section: { ar: string; en: string } | null;
  /** Null while the company has one structure: then there is nothing to tell apart. */
  structure: OrgStructure | null;
  /** False when its job, department or section has been stopped: the line still works. */
  shown: boolean;
}

/** A box's line, its targets named. One that is gone is left out, so `targets` may be empty. */
export interface ReportingLineDto {
  isTop: boolean;
  targets: OrgChartBoxDto[];
  exceptions: {
    branchId: string;
    branch: { ar: string; en: string };
    targets: OrgChartBoxDto[];
  }[];
  /** Sent back as `basedOn`. */
  version: number;
}

/** A branch, named — the branches a department or section exists in. */
export interface OrgChartBranchDto {
  id: string;
  name: { ar: string; en: string };
}

export interface OrgChartSectionDto {
  /** The group key (`catalog:<id>`, `name:<folded>` or `unit:<rowId>`) — see `orgUnitGroupKeys`. */
  key: string;
  /** The section entry, or null for a group with none (a name group, read-only here). */
  sectionCatalogId: string | null;
  /** Writable here: a catalog group whose entry is active (design §4.2). */
  editable: boolean;
  name: { ar: string; en: string };
  /** The branches with an active row of this section. */
  branches: OrgChartBranchDto[];
  /** The section entry's `__v`, sent back by rename and stop; null for a name group. */
  catalogVersion: number | null;
}

export interface OrgChartDepartmentDto {
  key: string;
  departmentCatalogId: string | null;
  editable: boolean;
  /** The entry's name, else the group's oldest row's. */
  name: { ar: string; en: string };
  branches: OrgChartBranchDto[];
  /**
   * The branches «إضافة قسم» may tick: those whose active row of this department is linked to its
   * entry. A branch with only an unlinked row is in `branches` and not here (design §5.3).
   */
  linkedBranchIds: string[];
  sections: OrgChartSectionDto[];
}

/** One place of a job, as the chart reads it. `shown` is false while its group is stopped. */
export interface OrgChartJobPlaceDto {
  id: string;
  structure: OrgStructure;
  departmentCatalogId: string;
  sectionCatalogId: string | null;
  shown: boolean;
  /**
   * Where the job stands in its column, from 0 (`PUT /org-chart/order`). null until the column is
   * first ordered, and for a job placed there after that: such jobs follow the ordered ones.
   */
  position: number | null;
  /** Which boxes this one answers to; null until somebody sets it. */
  reporting: ReportingLineDto | null;
}

export interface OrgChartJobDto {
  id: string;
  code: string;
  name: { ar: string; en: string };
  /** The job's `__v` — a change of places is a job update and sends it back. */
  version: number;
  places: OrgChartJobPlaceDto[];
}

/** `GET /api/v1/platform/org-chart`: the whole company. Each column is derived from `jobs`. */
export interface OrgChartDto {
  /** The branch whose people stand in the head office's structure; null while none is marked. */
  headOfficeBranchId: string | null;
  departments: OrgChartDepartmentDto[];
  /** Every active job, with its places. */
  jobs: OrgChartJobDto[];
}

/** A job place on the job's own DTO, named from the catalog entries. */
export interface JobTitlePlaceDto {
  id: string;
  /** Null while the company has one structure, as on a box. */
  structure: OrgStructure | null;
  department: { departmentCatalogId: string; name: { ar: string; en: string } };
  section: { sectionCatalogId: string; name: { ar: string; en: string } } | null;
  /** False while the place's department or section is stopped — kept, not deleted. */
  shown: boolean;
}
