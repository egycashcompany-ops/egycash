// Which placement options a reader may pick from, given what they have already picked — and what
// has to be dropped when they change their mind higher up the tree.
//
// THE THING THIS FILE KNOWS THAT THE SCREEN MUST NOT SHOW: a department is one record PER BRANCH.
// «الأمن» exists eight times in the database, once per site, because each site's security is its
// own unit with its own people. But it is ONE department to the company — one name, one catalog
// entry — and a filter that listed it eight times, identically, was listing the storage rather than
// the organization. So options are FOLDED here: every branch copy of a catalog entry becomes one
// choice, and choosing it means every copy at once (or the one copy in the chosen site).
//
// Pure, and separate from the page, because the interesting behaviour is the CASCADE: choosing
// sites narrows the departments, choosing departments narrows the sections, and a pick that no
// longer belongs under its new parents has to go rather than quietly filtering the list to nothing.
//
// EVERY FILTER TAKES SEVERAL — «هنخلي كل الفلترز multi زي checkbox كدا اقدر اختار اكتر من حاجه». Each
// of the four is a list; an empty list means "not narrowed by this one", and the picks of one
// filter are ORed (any of these sites), the four filters ANDed, as the registry query reads them.
// The three lists are fetched once each and narrowed here, instead of one permission-gated request
// per selection.
import { type OrgUnitGroupChoice, type OrgUnitOptionDto } from '@ecms/contracts';

/**
 * The four placement filters, each a list — `[]` meaning "not narrowed by this one".
 *
 * `departmentKeys` and `sectionKeys` are GROUP keys, not ids — see `groupKeyOf`. The ids a query
 * needs come from `departmentIdsFor` / `sectionIdsFor`, which expand the keys to the branch copies
 * currently in scope.
 */
export interface PlacementSelection {
  branchIds: string[];
  departmentKeys: string[];
  sectionKeys: string[];
  jobTitleIds: string[];
}

export const EMPTY_PLACEMENT: PlacementSelection = {
  branchIds: [],
  departmentKeys: [],
  sectionKeys: [],
  jobTitleIds: [],
};

export const hasPlacementFilter = (sel: PlacementSelection): boolean =>
  sel.branchIds.length > 0 ||
  sel.departmentKeys.length > 0 ||
  sel.sectionKeys.length > 0 ||
  sel.jobTitleIds.length > 0;

/** One choice in a list: a catalog entry, standing for every branch copy of it in scope. */
export interface UnitGroup {
  key: string;
  name: OrgUnitOptionDto['name'];
  /** The branch copies this choice stands for, already narrowed to the selection above it. */
  ids: string[];
}

/**
 * What makes two branch copies the same unit.
 *
 * The catalog entry when there is one — that is what "the same department" means to the company.
 * The Arabic name otherwise: a unit created before the catalog existed, or never linked to it, is
 * still recognisably «الأمن», and folding it by name is what a reader would do by eye. Prefixed so
 * the two key spaces can never collide.
 */
export const groupKeyOf = (unit: OrgUnitOptionDto): string =>
  unit.catalogId === null ? `name:${unit.name.ar.trim()}` : `catalog:${unit.catalogId}`;

/** Every unit as the choice a filter remembers it by — for `useHealedGroupKeys`. */
export const groupChoicesOf = (units: readonly OrgUnitOptionDto[]): OrgUnitGroupChoice[] =>
  units.map((unit) => ({ key: groupKeyOf(unit), name: unit.name }));

const fold = (units: readonly OrgUnitOptionDto[]): UnitGroup[] => {
  const groups = new Map<string, UnitGroup>();
  for (const u of units) {
    const key = groupKeyOf(u);
    const group = groups.get(key);
    if (group === undefined) groups.set(key, { key, name: u.name, ids: [u.id] });
    else group.ids.push(u.id);
  }
  return [...groups.values()].sort((a, b) => a.name.ar.localeCompare(b.name.ar, 'ar'));
};

/** Branch copies of departments in the chosen sites — all of them when no site is chosen. */
const departmentUnitsIn = (
  departments: readonly OrgUnitOptionDto[],
  branchIds: readonly string[],
): OrgUnitOptionDto[] =>
  branchIds.length === 0
    ? [...departments]
    : departments.filter((d) => d.parentId !== null && branchIds.includes(d.parentId));

/** Department choices for the chosen sites: one per catalog entry, not one per branch copy. */
export const departmentGroupsIn = (
  departments: readonly OrgUnitOptionDto[],
  branchIds: readonly string[],
): UnitGroup[] => fold(departmentUnitsIn(departments, branchIds));

/** The department ids a query should carry for the current selection — empty when unnarrowed. */
export const departmentIdsFor = (
  departments: readonly OrgUnitOptionDto[],
  sel: Pick<PlacementSelection, 'branchIds' | 'departmentKeys'>,
): string[] =>
  sel.departmentKeys.length === 0
    ? []
    : departmentGroupsIn(departments, sel.branchIds)
        .filter((g) => sel.departmentKeys.includes(g.key))
        .flatMap((g) => g.ids);

/**
 * Sections available under the current narrowing.
 *
 * Chosen departments decide it outright — every branch copy of them. With only sites chosen, the
 * sections of every department in those sites are offered: the reader narrowed to places, not to
 * departments, and offering every section in the company would put units from other sites in the
 * list.
 */
const sectionUnitsIn = (
  sections: readonly OrgUnitOptionDto[],
  departments: readonly OrgUnitOptionDto[],
  sel: Pick<PlacementSelection, 'branchIds' | 'departmentKeys'>,
): OrgUnitOptionDto[] => {
  const departmentIds = departmentIdsFor(departments, sel);
  if (departmentIds.length > 0) {
    const under = new Set(departmentIds);
    return sections.filter((s) => s.parentId !== null && under.has(s.parentId));
  }
  if (sel.branchIds.length === 0) return [...sections];
  const inBranches = new Set(departmentUnitsIn(departments, sel.branchIds).map((d) => d.id));
  return sections.filter((s) => s.parentId !== null && inBranches.has(s.parentId));
};

export const sectionGroupsIn = (
  sections: readonly OrgUnitOptionDto[],
  departments: readonly OrgUnitOptionDto[],
  sel: Pick<PlacementSelection, 'branchIds' | 'departmentKeys'>,
): UnitGroup[] => fold(sectionUnitsIn(sections, departments, sel));

export const sectionIdsFor = (
  sections: readonly OrgUnitOptionDto[],
  departments: readonly OrgUnitOptionDto[],
  sel: PlacementSelection,
): string[] =>
  sel.sectionKeys.length === 0
    ? []
    : sectionGroupsIn(sections, departments, sel)
        .filter((g) => sel.sectionKeys.includes(g.key))
        .flatMap((g) => g.ids);

/** A job with the places the structure gives it (ADR-038): `JobTitleOptionDto` has them. */
export interface PlacedJob {
  id: string;
  places: readonly { departmentCatalogId: string; sectionCatalogId: string | null }[];
}

const CATALOG_KEY = 'catalog:';

/**
 * The catalog entries behind some chosen group keys — or null when one of them has no job placed
 * under it: an unlinked unit's NAME (`groupKeyOf`), which no place can name, or a linked unit that
 * nothing was placed in yet. Such a choice says nothing about its jobs, so the level above decides.
 */
const holdingCatalogIdsOf = (
  keys: readonly string[],
  holding: ReadonlySet<string>,
): Set<string> | null => {
  const ids = new Set<string>();
  for (const key of keys) {
    if (!key.startsWith(CATALOG_KEY)) return null;
    const id = key.slice(CATALOG_KEY.length);
    if (!holding.has(id)) return null;
    ids.add(id);
  }
  return ids;
};

/**
 * Does a job sit under the chosen departments and sections? — null when they narrow nothing.
 *
 * «لما اجي مثلا اعمل فلتر علي الاداره … فالوظيفه مش بيجبلي الحاجات المقتصره علي الاداره او القسم»: the
 * job filter follows the two beside it, as the section filter follows the department one. Chosen
 * sections decide it — the jobs placed in them; else chosen departments — the jobs placed in them,
 * directly or in any of their sections; else every job. A department or section with no job placed
 * under it — never linked to the company list, or linked with nothing placed in it yet — says
 * nothing about its jobs, so a choice that includes one falls back to the level above it rather
 * than hiding every job.
 *
 * The places are where the structure puts a job, not a rule (ADR-038): someone may hold a job that
 * is not placed under their department. A filter narrows to the structure; a form never hides a
 * job for it — see `jobTitlesPlacedFirst`.
 */
export const jobPlacedIn = (
  sel: Pick<PlacementSelection, 'departmentKeys' | 'sectionKeys'>,
  jobs: readonly PlacedJob[],
): ((job: PlacedJob) => boolean) | null => {
  const places = jobs.flatMap((job) => job.places);
  if (sel.sectionKeys.length > 0) {
    const holding = new Set(
      places.flatMap((p) => (p.sectionCatalogId === null ? [] : [p.sectionCatalogId])),
    );
    const sections = holdingCatalogIdsOf(sel.sectionKeys, holding);
    if (sections !== null) {
      return (job) =>
        job.places.some((p) => p.sectionCatalogId !== null && sections.has(p.sectionCatalogId));
    }
  }
  if (sel.departmentKeys.length > 0) {
    const departments = holdingCatalogIdsOf(
      sel.departmentKeys,
      new Set(places.map((p) => p.departmentCatalogId)),
    );
    if (departments !== null)
      return (job) => job.places.some((p) => departments.has(p.departmentCatalogId));
  }
  return null;
};

/**
 * The jobs a job filter offers under the chosen departments and sections — every one when unnarrowed.
 *
 * A job already `picked` stays on the list wherever it is placed: a pick restored from a link, or
 * saved in a group before its department was chosen, must never be ticked out of sight where nobody
 * can untick it. In a table filter a change of department or section drops it (`keepJobTitlesIn`); a
 * saved status-officer group keeps it.
 */
export const jobTitlesIn = <J extends PlacedJob>(
  jobs: readonly J[],
  sel: Pick<PlacementSelection, 'departmentKeys' | 'sectionKeys'>,
  picked: readonly string[] = [],
): J[] => {
  const placed = jobPlacedIn(sel, jobs);
  if (placed === null) return [...jobs];
  const kept = new Set(picked);
  return jobs.filter((job) => placed(job) || kept.has(job.id));
};

/**
 * The picked jobs that still sit under the chosen departments and sections — for a table filter's
 * change of department or section. Kept as they are while the job list has not loaded: an empty
 * list says nothing about where a job sits.
 */
export const keepJobTitlesIn = (
  jobTitleIds: readonly string[],
  jobs: readonly PlacedJob[],
  sel: Pick<PlacementSelection, 'departmentKeys' | 'sectionKeys'>,
): string[] => {
  const placed = jobPlacedIn(sel, jobs);
  if (placed === null) return [...jobTitleIds];
  const here = new Set(jobs.filter(placed).map((job) => job.id));
  return jobTitleIds.filter((id) => here.has(id));
};

/**
 * A form's jobs, the ones placed under its department or section first, and which of them are the
 * `others` — those placed elsewhere, or nowhere — to go under their own heading.
 *
 * A form HIDES nothing: the places describe the structure and do not gate a hire or a move
 * (ADR-038), so a job placed elsewhere stays on the list, after the placed ones. A section with no
 * job placed in it leaves its department to decide (`jobPlacedIn`). The list comes back as it was,
 * with no others, while the form has no department, or chose one with no job placed under it —
 * never linked to the company list, or nothing placed in it — a heading over the whole list would
 * call every job «other». Each part keeps the order it came in.
 */
export const jobTitlesPlacedFirst = <J extends PlacedJob>(
  jobs: readonly J[],
  department: OrgUnitOptionDto | undefined,
  section: OrgUnitOptionDto | undefined,
): { jobs: J[]; others: ReadonlySet<string> } => {
  const placedIn = jobPlacedIn(
    {
      departmentKeys: department === undefined ? [] : [groupKeyOf(department)],
      sectionKeys: section === undefined ? [] : [groupKeyOf(section)],
    },
    jobs,
  );
  if (placedIn === null) return { jobs: [...jobs], others: new Set() };
  const placed = jobs.filter(placedIn);
  const others = jobs.filter((job) => !placedIn(job));
  return { jobs: [...placed, ...others], others: new Set(others.map((job) => job.id)) };
};

/**
 * The selection after a change, with every pick that no longer belongs under its parents dropped.
 *
 * Called ONLY from a change handler, never on render: the option lists arrive asynchronously, and
 * pruning against a list that has not loaded yet would erase a perfectly good selection restored
 * from the URL the instant the page opened.
 */
export const prunePlacement = (
  sel: PlacementSelection,
  departments: readonly OrgUnitOptionDto[],
  sections: readonly OrgUnitOptionDto[],
): PlacementSelection => {
  const departmentsHere = new Set(departmentGroupsIn(departments, sel.branchIds).map((g) => g.key));
  const departmentKeys = sel.departmentKeys.filter((key) => departmentsHere.has(key));
  const narrowed = { branchIds: sel.branchIds, departmentKeys };
  const sectionsHere = new Set(sectionGroupsIn(sections, departments, narrowed).map((g) => g.key));
  const sectionKeys = sel.sectionKeys.filter((key) => sectionsHere.has(key));
  return { ...sel, departmentKeys, sectionKeys };
};

/**
 * The job picks after a table filter's change, `before` → `next` (both already pruned): dropped only
 * when the change moved the departments or sections. Ticking another job, or a branch that leaves
 * them as they were, keeps every pick — the list keeps a picked job in sight (`jobTitlesIn`).
 */
export const keepJobTitlesAfter = (
  before: Pick<PlacementSelection, 'departmentKeys' | 'sectionKeys'>,
  next: PlacementSelection,
  jobs: readonly PlacedJob[],
): string[] => {
  const same = (a: readonly string[], b: readonly string[]): boolean =>
    a.length === b.length && a.every((key) => b.includes(key));
  return same(before.departmentKeys, next.departmentKeys) &&
    same(before.sectionKeys, next.sectionKeys)
    ? [...next.jobTitleIds]
    : keepJobTitlesIn(next.jobTitleIds, jobs, next);
};
