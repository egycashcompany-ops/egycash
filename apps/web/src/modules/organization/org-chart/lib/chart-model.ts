// The org chart page's pure logic (P-ORG-3 §2, §5.2): which jobs stand in which column, where a job
// may move, and the job's whole set of places after one change — the set the job's own update takes.
import {
  type JobPlaceInput,
  type Locale,
  type OrgChartBoxDto,
  type OrgChartDepartmentDto,
  type OrgChartDto,
  type OrgChartJobDto,
  type OrgChartJobPlaceDto,
  type OrgStructure,
  structureOfBranch,
} from '@ecms/contracts';
import { translate } from '../../../../platform/localization/i18n';

const lower = (id: string | null): string | null => (id === null ? null : id.toLowerCase());

/**
 * A department as one structure has it (design §12): the head office's, or the one the other branches
 * share. Everything below reads the structure off the department it is given.
 */
export type StructureDepartment = OrgChartDepartmentDto & { structure: OrgStructure };

/** The structure a `?structure=` names. The head office's first; a company with none has one structure. */
export const pickStructure = (
  chart: Pick<OrgChartDto, 'headOfficeBranchId'> | undefined,
  asked: string | null,
): OrgStructure =>
  asked === 'branches' || chart == null || chart.headOfficeBranchId === null
    ? 'branches'
    : 'headOffice';

/** One structure's departments, each with that structure's branches and sections only. */
export const departmentsIn = (
  chart: Pick<OrgChartDto, 'headOfficeBranchId' | 'departments'>,
  structure: OrgStructure,
): StructureDepartment[] => {
  const here = (branch: { id: string }): boolean =>
    structureOfBranch(branch.id, chart.headOfficeBranchId) === structure;
  return chart.departments
    .map((department) => ({
      ...department,
      structure,
      branches: department.branches.filter(here),
      linkedBranchIds: department.linkedBranchIds.filter((id) => here({ id })),
      sections: department.sections
        .map((section) => ({ ...section, branches: section.branches.filter(here) }))
        .filter((section) => section.branches.length > 0),
    }))
    .filter((department) => department.branches.length > 0);
};

/** The tile a `?dept=` key opens: that one, else the first (an unknown key is not an error). */
export const pickDepartment = (
  departments: readonly StructureDepartment[],
  key: string | null,
): StructureDepartment | null => departments.find((d) => d.key === key) ?? departments[0] ?? null;

export interface DepartmentColumns {
  /** Jobs placed directly under the department. */
  direct: OrgChartJobDto[];
  /** Jobs per section entry id. */
  bySection: Map<string, OrgChartJobDto[]>;
  /** Distinct jobs placed anywhere in the department. */
  jobCount: number;
}

/**
 * Each column's jobs, from the jobs' own places — only places that are shown (§4.2) — in the order
 * the column was given (§5.7): by the place's position, unpositioned places after the positioned ones,
 * and among those the order of the chart's job list. The server's reorder sorts by the same rule
 * (`org-chart.order.ts`), so what is dragged is what it compares against.
 */
export const columnsOf = (
  department: StructureDepartment,
  jobs: readonly OrgChartJobDto[],
): DepartmentColumns => {
  type Entry = { job: OrgChartJobDto; position: number | null; at: number };
  const direct: Entry[] = [];
  const bySection = new Map<string, Entry[]>();
  const entryId = lower(department.departmentCatalogId);
  const counted = new Set<string>();
  if (entryId === null) return { direct: [], bySection: new Map(), jobCount: 0 };
  jobs.forEach((job, at) => {
    for (const place of job.places) {
      if (!place.shown || place.structure !== department.structure) continue;
      if (place.departmentCatalogId.toLowerCase() !== entryId) continue;
      counted.add(job.id);
      const entry = { job, position: place.position ?? null, at };
      if (place.sectionCatalogId === null) direct.push(entry);
      else {
        const key = place.sectionCatalogId.toLowerCase();
        const list = bySection.get(key) ?? [];
        list.push(entry);
        bySection.set(key, list);
      }
    }
  });
  const ordered = (list: Entry[]): OrgChartJobDto[] =>
    [...list]
      .sort(
        (a, b) =>
          (a.position ?? Number.POSITIVE_INFINITY) - (b.position ?? Number.POSITIVE_INFINITY) ||
          a.at - b.at,
      )
      .map((entry) => entry.job);
  return {
    direct: ordered(direct),
    bySection: new Map([...bySection].map(([key, list]) => [key, ordered(list)])),
    jobCount: counted.size,
  };
};

/**
 * A column's job ids after moving one job to `toIndex` — the index it is to have in the NEW list.
 * The same list when the job is not in it or would not move.
 */
export const reorderedIds = (
  ids: readonly string[],
  jobId: string,
  toIndex: number,
): string[] => {
  const from = ids.indexOf(jobId);
  if (from === -1) return [...ids];
  const rest = ids.filter((id) => id !== jobId);
  const at = Math.max(0, Math.min(toIndex, rest.length));
  return [...rest.slice(0, at), jobId, ...rest.slice(at)];
};

/**
 * Where a drop lands, as the index the dragged job will have: before the row it was dropped on, or
 * after it when the pointer was in that row's lower half. `overIndex` is the row's index in the list
 * as it is now, with the dragged job still in it.
 */
export const dropIndex = (
  ids: readonly string[],
  jobId: string,
  overIndex: number,
  after: boolean,
): number => {
  const from = ids.indexOf(jobId);
  const slot = overIndex + (after ? 1 : 0);
  // Removing the dragged job first shifts every later row up by one.
  return from !== -1 && from < slot ? slot - 1 : slot;
};

/** Did the order change? (A drop where the job already was writes nothing.) */
export const sameOrder = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((id, i) => id === b[i]);

/** The places a job may move to inside its department: «directly under» first, then each editable section. */
export const moveTargets = (
  department: OrgChartDepartmentDto,
): { sectionCatalogId: string | null }[] => [
  { sectionCatalogId: null },
  ...department.sections
    .filter((section) => section.editable && section.sectionCatalogId !== null)
    .map((section) => ({ sectionCatalogId: section.sectionCatalogId })),
];

export type PlaceChange = Pick<JobPlaceInput, 'structure' | 'departmentCatalogId'> &
  (
    | { kind: 'add'; sectionCatalogId: string | null }
    | { kind: 'remove'; sectionCatalogId: string | null }
    | { kind: 'move'; from: string | null; to: string | null }
  );

const same = (a: JobPlaceInput, b: JobPlaceInput): boolean =>
  a.structure === b.structure &&
  a.departmentCatalogId.toLowerCase() === b.departmentCatalogId.toLowerCase() &&
  lower(a.sectionCatalogId) === lower(b.sectionCatalogId);

/**
 * The job's WHOLE set after one change — every place it has, stopped ones and the other structure's
 * included (they are kept, never dropped by a gesture elsewhere), with duplicates merged: a move onto a place the job already
 * has leaves one.
 */
export const placesAfter = (job: OrgChartJobDto, change: PlaceChange): JobPlaceInput[] => {
  const { structure, departmentCatalogId } = change;
  const at = (sectionCatalogId: string | null): JobPlaceInput => ({
    structure,
    departmentCatalogId,
    sectionCatalogId,
  });
  const current: JobPlaceInput[] = job.places.map((place) => ({
    structure: place.structure,
    departmentCatalogId: place.departmentCatalogId,
    sectionCatalogId: place.sectionCatalogId,
  }));
  let next: JobPlaceInput[];
  if (change.kind === 'add') {
    next = [...current, at(change.sectionCatalogId)];
  } else if (change.kind === 'remove') {
    next = current.filter((place) => !same(place, at(change.sectionCatalogId)));
  } else {
    next = current.map((place) => (same(place, at(change.from)) ? at(change.to) : place));
  }
  const merged: JobPlaceInput[] = [];
  for (const place of next) if (!merged.some((kept) => same(kept, place))) merged.push(place);
  return merged;
};

/** The job's own entry for one place — its box, with the line on it. */
export const placeAt = (
  job: OrgChartJobDto,
  { structure, departmentCatalogId }: StructureDepartment,
  sectionCatalogId: string | null,
): OrgChartJobPlaceDto | undefined =>
  departmentCatalogId === null
    ? undefined
    : job.places.find((place) => same(place, { structure, departmentCatalogId, sectionCatalogId }));

/** Does nothing on this box say who it answers to, company-wide? «أعلى الهيكل» is an answer. */
export const isWithoutLine = (place: OrgChartJobPlaceDto): boolean =>
  place.reporting == null || (place.reporting.targets.length === 0 && !place.reporting.isTop);

/** How many of a department's shown boxes have no line. */
export const boxesWithoutLine = (
  department: StructureDepartment,
  jobs: readonly OrgChartJobDto[],
): number => {
  const entryId = lower(department.departmentCatalogId);
  if (entryId === null) return 0;
  return jobs
    .flatMap((job) => job.places)
    .filter(
      (place) =>
        place.shown &&
        place.structure === department.structure &&
        lower(place.departmentCatalogId) === entryId &&
        isWithoutLine(place),
    ).length;
};

/** «رئيس قسم الدعم الفني — تكنولوجيا المعلومات › الدعم الفني (المقر الرئيسي)»: a box, told from another of its title. */
export const boxLabel = (
  box: Pick<OrgChartBoxDto, 'job' | 'department' | 'section' | 'structure'>,
  locale: Locale,
): string => {
  const name = (value: { ar: string; en: string }): string =>
    locale === 'ar' ? value.ar : value.en;
  const place =
    box.section === null
      ? name(box.department)
      : `${name(box.department)} › ${name(box.section)}`;
  const structure = box.structure === null ? '' : ` (${translate(locale, `organization.chart.structure.${box.structure}`)})`;
  return `${name(box.job)} — ${place}${structure}`;
};

/** Several names in a row, with the language's own comma. */
export const inARow = (names: readonly string[], locale: Locale): string =>
  names.join(locale === 'ar' ? '، ' : ', ');

/**
 * The boxes another may answer to: every one the chart shows but itself, in either structure (a
 * branch's job may answer to one at the head office). Its own structure's first, its own department's
 * first of those, then by name.
 */
export const boxChoices = (
  chart: OrgChartDto,
  own: { placeId: string; structure: OrgStructure; departmentCatalogId: string },
  locale: Locale,
): { placeId: string; label: string }[] => {
  const departments = new Map(
    chart.departments.flatMap((department) =>
      department.departmentCatalogId === null
        ? []
        : [[department.departmentCatalogId, department] as const],
    ),
  );
  return chart.jobs
    .flatMap((job) =>
      job.places
        .filter((place) => place.shown && place.id !== own.placeId)
        .flatMap((place) => {
          const department = departments.get(place.departmentCatalogId);
          if (department === undefined) return [];
          const section =
            place.sectionCatalogId === null
              ? null
              : department.sections.find((s) => s.sectionCatalogId === place.sectionCatalogId);
          return [
            {
              placeId: place.id,
              near:
                (place.structure === own.structure ? 2 : 0) +
                (place.departmentCatalogId === own.departmentCatalogId ? 1 : 0),
              label: boxLabel(
                {
                  job: job.name,
                  department: department.name,
                  section: section?.name ?? null,
                  structure: chart.headOfficeBranchId === null ? null : place.structure,
                },
                locale,
              ),
            },
          ];
        }),
    )
    .sort((a, b) => b.near - a.near || a.label.localeCompare(b.label, locale))
    .map(({ placeId, label }) => ({ placeId, label }));
};

/** Is the job already in this exact place? (The add dialog does not offer it there.) */
export const isPlacedAt = (job: OrgChartJobDto, at: JobPlaceInput): boolean =>
  job.places.some((place) => same(place, at));

/** «العمليات › الخزينة» for each of a job's OTHER places in this structure — the add dialog's «موجودة أيضًا في». */
export const otherPlaceLabels = (
  job: OrgChartJobDto,
  chart: OrgChartDto,
  locale: Locale,
  except: JobPlaceInput,
): string[] => {
  const name = (value: { ar: string; en: string }): string =>
    locale === 'ar' ? value.ar : value.en;
  return job.places
    .filter((place) => place.structure === except.structure && !same(place, except))
    .map((place) => {
      const department = chart.departments.find(
        (d) => d.departmentCatalogId?.toLowerCase() === place.departmentCatalogId.toLowerCase(),
      );
      if (department === undefined) return null;
      if (place.sectionCatalogId === null) return name(department.name);
      const section = department.sections.find(
        (s) => s.sectionCatalogId?.toLowerCase() === place.sectionCatalogId?.toLowerCase(),
      );
      return section === undefined
        ? name(department.name)
        : `${name(department.name)} › ${name(section.name)}`;
    })
    .filter((label): label is string => label !== null);
};
