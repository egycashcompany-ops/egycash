// The org chart's read model, pure (P-ORG-3 §4). Given every department and section row, both
// catalogs, the branches, the active jobs and the live job places, it answers what the page draws:
// one group per company department, the section groups inside each, and every job's places.
//
// FOLDING IS `orgUnitGroupKeys`, UNCHANGED. The crew card already folds branch copies with it, and
// a second rule would let the two screens disagree about what "the same department" is. Sections are
// folded inside each department group, never company-wide: «الإدارة» under Operations and «الإدارة»
// under Security are two sections that share a word.
//
// NO I/O HERE. `org-chart.load.ts` reads; this decides. The writes (§5.2, §5.3) use the same answer to
// know what is shown and what is editable, so a request can never be judged by a different rule than
// the screen that made it.
import {
  ORG_STRUCTURES,
  orgUnitGroupKeys,
  structureOfBranch,
  type LocalizedString,
  type OrgChartBoxDto,
  type OrgChartDepartmentDto,
  type OrgChartDto,
  type OrgChartJobDto,
  type OrgChartSectionDto,
  type OrgStructure,
  type ReportingLine,
  type ReportingLineDto,
} from '@ecms/contracts';

export interface ChartRow {
  id: string;
  code: string;
  name: LocalizedString;
  catalogId: string | null;
  status: 'active' | 'inactive';
  branchId: string;
  createdAt: Date;
}

export interface ChartSectionRow extends ChartRow {
  departmentId: string;
}

export interface ChartEntry {
  id: string;
  code: string;
  name: LocalizedString;
  status: 'active' | 'inactive';
  version: number;
}

export interface ChartSectionEntry extends ChartEntry {
  departmentCatalogId: string;
}

export interface ChartBranch {
  id: string;
  name: LocalizedString;
}

export interface ChartJob {
  id: string;
  code: string;
  name: LocalizedString;
  version: number;
  status: 'active' | 'inactive';
}

export interface ChartPlace {
  id: string;
  jobTitleId: string;
  /** The head office's structure, or the one the other branches share (design §12). */
  structure: OrgStructure;
  departmentCatalogId: string;
  sectionCatalogId: string | null;
  /** Where the job stands in its column; null until the column is ordered (design §5.7). */
  position: number | null;
  /** The place this one answers to (P-ORG-4); null until somebody sets it. */
  reporting: (ReportingLine & { version: number }) | null;
}

export interface ChartInput {
  departmentRows: readonly ChartRow[];
  sectionRows: readonly ChartSectionRow[];
  departmentEntries: readonly ChartEntry[];
  sectionEntries: readonly ChartSectionEntry[];
  branches: readonly ChartBranch[];
  /** The branch with a structure of its own; null while none is marked, and everyone shares one. */
  headOfficeBranchId: string | null;
  /**
   * Every job, stopped ones included — a line may still name one (P-ORG-4). The chart lists only the
   * ACTIVE ones, and each reader here filters on `status`.
   */
  jobs: readonly ChartJob[];
  /** Every live place, of any job. */
  places: readonly ChartPlace[];
}

/** One folded group of rows, with what the page and the writes need to know about it. */
export interface ChartGroup {
  key: string;
  /** The catalog entry the key names, when it names one that exists. */
  entry: ChartEntry | null;
  rows: ChartRow[];
  /** At least one row is active (§4.2). */
  shown: boolean;
  /** The structures with an active row of it (§12): where its places are shown and may be written. */
  runsIn: ReadonlySet<OrgStructure>;
  /** A catalog group whose entry is active (§4.2). */
  editable: boolean;
  name: LocalizedString;
}

export interface ChartSectionGroup extends ChartGroup {
  rows: ChartSectionRow[];
  entry: ChartSectionEntry | null;
}

export interface ChartDepartmentGroup extends ChartGroup {
  sections: ChartSectionGroup[];
}

export interface ChartIndex {
  departments: ChartDepartmentGroup[];
  /** Department groups by their catalog entry id. */
  departmentByEntry: Map<string, ChartDepartmentGroup>;
  /** Section groups by their catalog entry id. */
  sectionByEntry: Map<string, { department: ChartDepartmentGroup; section: ChartSectionGroup }>;
  /** Is this place's department (and section, if any) shown in its own structure? */
  placeShown: (
    place: Pick<ChartPlace, 'structure' | 'departmentCatalogId' | 'sectionCatalogId'>,
  ) => boolean;
}

const byCreatedAt = <T extends { createdAt: Date; id: string }>(a: T, b: T): number =>
  a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id);

const byName = (a: { name: LocalizedString }, b: { name: LocalizedString }): number =>
  a.name.ar.localeCompare(b.name.ar, 'ar');

/** Group `rows` with `orgUnitGroupKeys`, keeping each group's rows oldest first. */
const fold = <R extends ChartRow>(rows: readonly R[]): Map<string, R[]> => {
  const keys = orgUnitGroupKeys(rows);
  const groups = new Map<string, R[]>();
  for (const row of [...rows].sort(byCreatedAt)) {
    const key = keys.get(row.id) ?? `unit:${row.id}`;
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }
  return groups;
};

const entryIdOf = (key: string): string | null =>
  key.startsWith('catalog:') ? key.slice(8) : null;

const describe = <R extends ChartRow, E extends ChartEntry>(
  key: string,
  rows: R[],
  entries: ReadonlyMap<string, E>,
  headOfficeBranchId: string | null,
): Pick<ChartGroup, 'shown' | 'runsIn' | 'editable' | 'name'> & { entry: E | null } => {
  const entryId = entryIdOf(key);
  const entry = entryId === null ? null : (entries.get(entryId) ?? null);
  const runsIn = new Set(
    rows
      .filter((row) => row.status === 'active')
      .map((row) => structureOfBranch(row.branchId, headOfficeBranchId)),
  );
  const oldestActive = rows.find((row) => row.status === 'active') ?? rows[0];
  return {
    entry,
    shown: runsIn.size > 0,
    runsIn,
    editable: entry !== null && entry.status === 'active',
    name: entry?.name ?? oldestActive?.name ?? { ar: '', en: '' },
  };
};

/** Fold every row into groups and answer the questions §4 asks of them. */
export const indexOrgChart = (input: ChartInput): ChartIndex => {
  const departmentEntries = new Map(input.departmentEntries.map((e) => [e.id, e]));
  const sectionEntries = new Map(input.sectionEntries.map((e) => [e.id, e]));

  const departments: ChartDepartmentGroup[] = [];
  for (const [key, rows] of fold(input.departmentRows)) {
    const facts = describe(key, rows, departmentEntries, input.headOfficeBranchId);
    const rowIds = new Set(rows.map((row) => row.id));
    const sections: ChartSectionGroup[] = [];
    for (const [sectionKey, sectionRows] of fold(
      input.sectionRows.filter((row) => rowIds.has(row.departmentId)),
    )) {
      const sectionFacts = describe(
        sectionKey,
        sectionRows,
        sectionEntries,
        input.headOfficeBranchId,
      );
      // A section entry that belongs to another department's entry is not this department's section,
      // whatever its rows say — the rule a section row's create already enforces.
      const misfiled =
        sectionFacts.entry !== null &&
        (facts.entry === null || sectionFacts.entry.departmentCatalogId !== facts.entry.id);
      sections.push({
        key: sectionKey,
        rows: sectionRows,
        ...sectionFacts,
        // Writable only where its department is too: a section write names both (§5.3).
        editable: sectionFacts.editable && facts.editable && !misfiled,
      });
    }
    sections.sort(byName);
    departments.push({ key, rows, ...facts, sections });
  }
  departments.sort(byName);

  const departmentByEntry = new Map<string, ChartDepartmentGroup>();
  const sectionByEntry = new Map<
    string,
    { department: ChartDepartmentGroup; section: ChartSectionGroup }
  >();
  for (const department of departments) {
    if (department.entry !== null) departmentByEntry.set(department.entry.id, department);
    for (const section of department.sections) {
      // Only a section entry that belongs to THIS department's entry is its section; a misfiled one
      // (its rows sit here, its entry elsewhere) answers to no department.
      if (section.entry !== null && section.entry.departmentCatalogId === department.entry?.id) {
        sectionByEntry.set(section.entry.id, { department, section });
      }
    }
  }

  const placeShown: ChartIndex['placeShown'] = (place) => {
    const department = departmentByEntry.get(place.departmentCatalogId);
    if (department === undefined || !department.runsIn.has(place.structure)) return false;
    if (place.sectionCatalogId === null) return true;
    const section = sectionByEntry.get(place.sectionCatalogId);
    return (
      section !== undefined &&
      section.department === department &&
      section.section.runsIn.has(place.structure)
    );
  };

  return { departments, departmentByEntry, sectionByEntry, placeShown };
};

/** The catalog entries somebody's own department and section rows stand for on the chart. */
export interface PlacementEntries {
  departmentCatalogId: string;
  /**
   * null: directly under the department — no section, a section row nothing links, or one whose entry
   * belongs to another department. The rule the one-time fill placed the jobs by, so a person and
   * the place made from them agree.
   */
  sectionCatalogId: string | null;
}

/**
 * From a person's own rows to the chart's entries: null for a department the company list does not
 * have. One lookup for the fill and for HR's reporting lines.
 */
export const placementEntries = (
  index: ChartIndex,
): ((departmentId: string, sectionId: string | null) => PlacementEntries | null) => {
  const departmentOfRow = new Map<string, ChartDepartmentGroup>();
  const sectionOfRow = new Map<
    string,
    { department: ChartDepartmentGroup; section: ChartSectionGroup }
  >();
  for (const department of index.departments) {
    for (const row of department.rows) departmentOfRow.set(row.id, department);
    for (const section of department.sections) {
      for (const row of section.rows) sectionOfRow.set(row.id, { department, section });
    }
  }
  return (departmentId, sectionId) => {
    const department = departmentOfRow.get(departmentId.toLowerCase());
    const entryId = department?.entry?.id ?? null;
    if (department === undefined || entryId === null) return null;
    const inSection = sectionId === null ? undefined : sectionOfRow.get(sectionId.toLowerCase());
    const sectionEntry = inSection?.department === department ? inSection.section.entry : null;
    return {
      departmentCatalogId: entryId,
      sectionCatalogId: sectionEntry?.departmentCatalogId === entryId ? sectionEntry.id : null,
    };
  };
};

/**
 * The structures the place somebody holds belongs to: the one they work in and, when they were lent to
 * a branch without their department or section, the one where it runs too. In theirs alone the chart
 * would show it nowhere.
 */
export const structuresHeldIn = (
  index: ChartIndex,
  entries: PlacementEntries,
  working: OrgStructure,
): OrgStructure[] => {
  const runsIn = ORG_STRUCTURES.filter((structure) => index.placeShown({ ...entries, structure }));
  return runsIn.includes(working) ? [working] : [working, ...runsIn];
};

/** Each place as a named box, by its id (P-ORG-4 §4.4) — a stopped job's included. */
export const boxesOf = (
  input: ChartInput,
  index: ChartIndex,
): ReadonlyMap<string, OrgChartBoxDto> => {
  const nameless = { ar: '', en: '' };
  const jobs = new Map(input.jobs.map((job) => [job.id, job]));
  const departments = new Map(input.departmentEntries.map((entry) => [entry.id, entry.name]));
  const sections = new Map(input.sectionEntries.map((entry) => [entry.id, entry.name]));
  return new Map(
    input.places.map((place) => {
      const job = jobs.get(place.jobTitleId);
      return [
        place.id,
        {
          placeId: place.id,
          jobTitleId: place.jobTitleId,
          job: job?.name ?? nameless,
          department: departments.get(place.departmentCatalogId) ?? nameless,
          section:
            place.sectionCatalogId === null
              ? null
              : (sections.get(place.sectionCatalogId) ?? nameless),
          structure: input.headOfficeBranchId === null ? null : place.structure,
          shown: job?.status === 'active' && index.placeShown(place),
        },
      ];
    }),
  );
};

/** The DTO `GET /platform/org-chart` answers with (§4.4). */
export const toOrgChartDto = (
  input: ChartInput,
  index: ChartIndex = indexOrgChart(input),
): OrgChartDto => {
  const branchNames = new Map(input.branches.map((b) => [b.id, b.name]));
  const branchesOf = (rows: readonly ChartRow[]) =>
    [...new Set(rows.filter((row) => row.status === 'active').map((row) => row.branchId))]
      .map((id) => ({ id, name: branchNames.get(id) ?? { ar: '', en: '' } }))
      .sort(byName);

  const departments: OrgChartDepartmentDto[] = index.departments
    .filter((department) => department.shown)
    .map((department) => {
      const sections: OrgChartSectionDto[] = department.sections
        .filter((section) => section.shown)
        .map((section) => ({
          key: section.key,
          sectionCatalogId: section.entry?.id ?? null,
          editable: section.editable,
          name: section.name,
          branches: branchesOf(section.rows),
          catalogVersion: section.entry?.version ?? null,
        }));
      const entryId = department.entry?.id ?? null;
      return {
        key: department.key,
        departmentCatalogId: entryId,
        editable: department.editable,
        name: department.name,
        branches: branchesOf(department.rows),
        linkedBranchIds:
          entryId === null
            ? []
            : [
                ...new Set(
                  department.rows
                    .filter((row) => row.status === 'active' && row.catalogId === entryId)
                    .map((row) => row.branchId),
                ),
              ],
        sections,
      };
    });

  const placesByJob = new Map<string, ChartPlace[]>();
  for (const place of input.places) {
    const list = placesByJob.get(place.jobTitleId) ?? [];
    list.push(place);
    placesByJob.set(place.jobTitleId, list);
  }
  const boxes = boxesOf(input, index);
  const named = (placeIds: readonly string[]): OrgChartBoxDto[] =>
    placeIds.flatMap((id) => boxes.get(id) ?? []);
  const lineOf = (line: ChartPlace['reporting']): ReportingLineDto | null =>
    line === null
      ? null
      : {
          isTop: line.isTop,
          targets: named(line.toPlaceIds),
          exceptions: line.exceptions.map((exception) => ({
            branchId: exception.branchId,
            branch: branchNames.get(exception.branchId) ?? { ar: '', en: '' },
            targets: named(exception.toPlaceIds),
          })),
          version: line.version,
        };
  const jobs: OrgChartJobDto[] = input.jobs
    .filter((job) => job.status === 'active')
    .map((job) => ({
      id: job.id,
      code: job.code,
      name: job.name,
      version: job.version,
      places: (placesByJob.get(job.id) ?? []).map((place) => ({
        id: place.id,
        structure: place.structure,
        departmentCatalogId: place.departmentCatalogId,
        sectionCatalogId: place.sectionCatalogId,
        shown: index.placeShown(place),
        position: place.position,
        reporting: lineOf(place.reporting),
      })),
    }));

  return { headOfficeBranchId: input.headOfficeBranchId, departments, jobs };
};
