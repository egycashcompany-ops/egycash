// What a job write does to the job's places (P-ORG-3 §5.2), decided without I/O.
//
// The request sends the WHOLE set. Duplicates are merged (a «نقل إلى» onto a place the job already
// has is a removal of the moved one). What is new must be placeable; what is already stored may stay
// even under a stopped department or section — that is how a form that was sent a «موقوف» row keeps
// it by sending it back.
import { type LocalizedString, type OrgStructure } from '@ecms/contracts';
import { type ChartIndex, type ChartInput } from './org-chart.groups';

export interface PlaceKeyed {
  structure: OrgStructure;
  departmentCatalogId: string;
  sectionCatalogId: string | null;
}

export interface StoredPlace extends PlaceKeyed {
  id: string;
}

export const keyOf = (place: PlaceKeyed): string =>
  `${place.structure}|${place.departmentCatalogId.toLowerCase()}|${place.sectionCatalogId?.toLowerCase() ?? ''}`;

/** One entry per place, first occurrence kept. */
export const mergePlaces = <P extends PlaceKeyed>(places: readonly P[]): P[] => {
  const seen = new Set<string>();
  const out: P[] = [];
  for (const place of places) {
    const key = keyOf(place);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(place);
  }
  return out;
};

/** Why a NEW place cannot be written — or null when it can. */
export const refusePlace = (place: PlaceKeyed, index: ChartIndex): string | null => {
  const department = index.departmentByEntry.get(place.departmentCatalogId.toLowerCase());
  if (department === undefined || !department.shown || !department.editable) {
    return 'the department is not editable here (no active rows, not linked, or stopped)';
  }
  if (!department.runsIn.has(place.structure)) {
    return `the department has no active rows in this structure (${place.structure})`;
  }
  if (place.sectionCatalogId === null) return null;
  const section = index.sectionByEntry.get(place.sectionCatalogId.toLowerCase());
  if (section === undefined || section.department !== department) {
    return 'the section is not a section of this department';
  }
  if (!section.section.runsIn.has(place.structure) || !section.section.editable) {
    return 'the section is stopped';
  }
  return null;
};

export interface PlacePlan {
  toAdd: PlaceKeyed[];
  toRemove: StoredPlace[];
  /**
   * Places that change section inside their department, in one structure (P-ORG-4 §4.1): one of the
   * job's places there goes and one comes. The row stays, with its reporting line and the lines that name it. Any other
   * mix is removals and additions — with two of each there is no saying which became which.
   */
  toMove: { place: StoredPlace; to: PlaceKeyed }[];
  /** The set as it will stand after the write. */
  after: PlaceKeyed[];
}

export interface PlaceRefusal {
  refused: { place: PlaceKeyed; reason: string }[];
}

/**
 * Compare the requested set with what is stored. `jobActiveAfter` is the job's status AFTER this
 * write: a new place is written only for a job that is active then.
 */
export const planPlaces = (
  stored: readonly StoredPlace[],
  requested: readonly PlaceKeyed[],
  index: ChartIndex,
  jobActiveAfter: boolean,
): PlacePlan | PlaceRefusal => {
  const wanted = mergePlaces(requested);
  const storedKeys = new Map(stored.map((place) => [keyOf(place), place]));
  const wantedKeys = new Set(wanted.map(keyOf));
  const toAdd = wanted.filter((place) => !storedKeys.has(keyOf(place)));
  const refused = toAdd
    .map((place) => ({ place, reason: jobActiveAfter ? refusePlace(place, index) : 'the job is not active' }))
    .filter((r): r is { place: PlaceKeyed; reason: string } => r.reason !== null);
  if (refused.length > 0) return { refused };
  const toRemove = stored.filter((place) => !wantedKeys.has(keyOf(place)));

  const departmentKey = (place: PlaceKeyed): string =>
    `${place.structure}|${place.departmentCatalogId.toLowerCase()}`;
  const inDepartment = <P extends PlaceKeyed>(places: readonly P[], department: string): P[] =>
    places.filter((place) => departmentKey(place) === department);
  const toMove = [...new Set(toRemove.map(departmentKey))].flatMap(
    (department) => {
      const [place, ...otherGone] = inDepartment(toRemove, department);
      const [to, ...otherNew] = inDepartment(toAdd, department);
      const one = otherGone.length === 0 && otherNew.length === 0;
      return place === undefined || to === undefined || !one ? [] : [{ place, to }];
    },
  );
  return {
    toAdd: toAdd.filter((place) => !toMove.some((move) => move.to === place)),
    toRemove: toRemove.filter((place) => !toMove.some((move) => move.place === place)),
    toMove,
    after: wanted,
  };
};

/** What each structure is called, on the page and in the history alike. */
export const STRUCTURE_NAMES: Record<OrgStructure, LocalizedString> = {
  headOffice: { ar: 'المقر الرئيسي', en: 'Head office' },
  branches: { ar: 'الفروع', en: 'Branches' },
};

/** « (الفروع)» after a place's name, or nothing while the company has one structure. */
export const structureSuffix = (structure: OrgStructure | null, language: 'ar' | 'en' = 'ar'): string =>
  structure === null ? '' : ` (${STRUCTURE_NAMES[structure][language]})`;

/** «العمليات › الخزينة (الفروع)» — the labels an audit entry records, sorted. */
export const labelPlaces = (places: readonly PlaceKeyed[], input: ChartInput): string[] => {
  const departments = new Map(input.departmentEntries.map((entry) => [entry.id.toLowerCase(), entry.name.ar]));
  const sections = new Map(input.sectionEntries.map((entry) => [entry.id.toLowerCase(), entry.name.ar]));
  return places
    .map((place) => {
      const department = departments.get(place.departmentCatalogId.toLowerCase()) ?? place.departmentCatalogId;
      const where = structureSuffix(input.headOfficeBranchId === null ? null : place.structure);
      if (place.sectionCatalogId === null) return `${department}${where}`;
      return `${department} › ${sections.get(place.sectionCatalogId.toLowerCase()) ?? place.sectionCatalogId}${where}`;
    })
    .sort((a, b) => a.localeCompare(b, 'ar'));
};
