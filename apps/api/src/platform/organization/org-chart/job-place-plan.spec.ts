// What a job's save does to its places (P-ORG-3 §5.2, P-ORG-4 §4.1): added, removed, or moved in the
// same row — the difference between keeping a reporting line and losing it.
import { describe, expect, it } from 'vitest';
import { indexOrgChart, type ChartInput } from './org-chart.groups';
import { labelPlaces, planPlaces, type PlaceKeyed, type StoredPlace } from './job-place-plan';

const IT = 'it';
const HR = 'hr';
const at = new Date(0);
const entry = (id: string) => ({
  id,
  code: id,
  name: { ar: id, en: id },
  status: 'active' as const,
  version: 0,
});

/** Two departments, each with three sections, all linked and running. */
const chart = (): ChartInput => {
  const departments = [IT, HR];
  const sections = departments.flatMap((d) => ['a', 'b', 'c'].map((s) => ({ d, id: `${d}-${s}` })));
  return {
    departmentEntries: departments.map(entry),
    sectionEntries: sections.map(({ d, id }) => ({ ...entry(id), departmentCatalogId: d })),
    departmentRows: departments.map((d) => ({
      ...entry(d),
      id: `row-${d}`,
      catalogId: d,
      branchId: 'b1',
      createdAt: at,
    })),
    sectionRows: sections.map(({ d, id }) => ({
      ...entry(id),
      id: `row-${id}`,
      catalogId: id,
      branchId: 'b1',
      departmentId: `row-${d}`,
      createdAt: at,
    })),
    branches: [{ id: 'b1', name: { ar: 'فرع', en: 'Branch' } }],
    headOfficeBranchId: null,
    jobs: [],
    places: [],
  };
};

const place = (departmentCatalogId: string, section: string | null): PlaceKeyed => ({
  structure: 'branches',
  departmentCatalogId,
  sectionCatalogId: section === null ? null : `${departmentCatalogId}-${section}`,
});
const stored = (id: string, department: string, section: string | null): StoredPlace => ({
  id,
  ...place(department, section),
});
const plan = (has: StoredPlace[], wants: PlaceKeyed[]) => {
  const result = planPlaces(has, wants, indexOrgChart(chart()), true);
  if ('refused' in result) throw new Error(JSON.stringify(result.refused));
  return {
    add: result.toAdd,
    remove: result.toRemove.map((p) => p.id),
    move: result.toMove.map((m) => [m.place.id, m.to.sectionCatalogId]),
  };
};

describe('planPlaces — a move inside a department keeps the row', () => {
  it('one place gone and one come in the same department is a move', () => {
    expect(plan([stored('p1', IT, 'a')], [place(IT, 'b')])).toEqual({
      add: [],
      remove: [],
      move: [['p1', 'it-b']],
    });
    expect(plan([stored('p1', IT, 'a')], [place(IT, null)]).move).toEqual([['p1', null]]);
  });

  it('moves in two departments at once, each with its own row', () => {
    expect(
      plan([stored('p1', IT, 'a'), stored('p2', HR, 'a')], [place(HR, 'c'), place(IT, 'b')]).move,
    ).toEqual([
      ['p1', 'it-b'],
      ['p2', 'hr-c'],
    ]);
  });

  it('leaves the places that stay, and says nothing of a set sent back as it was', () => {
    const has = [stored('p1', IT, 'a'), stored('p2', IT, 'b')];
    expect(plan(has, [place(IT, 'b'), place(IT, 'c')])).toEqual({
      add: [],
      remove: [],
      move: [['p1', 'it-c']],
    });
    expect(plan(has, [place(IT, 'b'), place(IT, 'a')])).toEqual({ add: [], remove: [], move: [] });
  });

  it('is a removal and an addition across departments', () => {
    expect(plan([stored('p1', IT, 'a')], [place(HR, 'a')])).toEqual({
      add: [place(HR, 'a')],
      remove: ['p1'],
      move: [],
    });
  });

  it('does not guess when more than one goes or comes', () => {
    const two = [stored('p1', IT, 'a'), stored('p2', IT, 'b')];
    expect(plan(two, [place(IT, 'c')])).toEqual({
      add: [place(IT, 'c')],
      remove: ['p1', 'p2'],
      move: [],
    });
    expect(plan([stored('p1', IT, 'a')], [place(IT, 'b'), place(IT, 'c')])).toMatchObject({
      remove: ['p1'],
      move: [],
    });
  });

  it('is a removal onto a place the job already has', () => {
    // «نقل إلى» sends the set without the moved one: the target is already in it.
    expect(plan([stored('p1', IT, 'a'), stored('p2', IT, 'b')], [place(IT, 'b')])).toEqual({
      add: [],
      remove: ['p1'],
      move: [],
    });
  });
});

describe('planPlaces — two structures (org-chart design §12)', () => {
  /** `b1` is the head office and `b2` a branch, which has IT and its section «a» alone. */
  const two = (): ChartInput => {
    const one = chart();
    return {
      ...one,
      headOfficeBranchId: 'b1',
      branches: [...one.branches, { id: 'b2', name: { ar: 'طنطا', en: 'Tanta' } }],
      departmentRows: [
        ...one.departmentRows,
        { ...one.departmentRows[0], id: 'row-it-2', branchId: 'b2' } as never,
      ],
      sectionRows: [
        ...one.sectionRows,
        {
          ...one.sectionRows[0],
          id: 'row-it-a-2',
          branchId: 'b2',
          departmentId: 'row-it-2',
        } as never,
      ],
    };
  };
  const atHeadOffice = (department: string, section: string | null): PlaceKeyed => ({
    ...place(department, section),
    structure: 'headOffice',
  });
  const planTwo = (has: StoredPlace[], wants: PlaceKeyed[]) =>
    planPlaces(has, wants, indexOrgChart(two()), true);

  it('one place in each structure is two places', () => {
    expect(planTwo([stored('p1', IT, 'a')], [place(IT, 'a'), atHeadOffice(IT, 'a')])).toMatchObject(
      {
        toAdd: [atHeadOffice(IT, 'a')],
        toRemove: [],
        toMove: [],
      },
    );
  });

  it('a place gone in one structure and come in the other is no move: its line is not the other’s', () => {
    expect(planTwo([stored('p1', IT, 'a')], [atHeadOffice(IT, 'b')])).toMatchObject({
      toAdd: [atHeadOffice(IT, 'b')],
      toRemove: [{ id: 'p1' }],
      toMove: [],
    });
  });

  it('refuses a department or a section the structure’s branches do not have', () => {
    expect(planTwo([], [place(HR, null)])).toHaveProperty('refused');
    expect(planTwo([], [place(IT, 'b')])).toHaveProperty('refused');
    expect(planTwo([], [atHeadOffice(HR, 'b'), place(IT, 'a')])).not.toHaveProperty('refused');
  });

  it('says which structure in the history, once there are two', () => {
    const places = [place(IT, 'a'), atHeadOffice(IT, null)];
    expect(labelPlaces(places, two())).toEqual(['it › it-a (الفروع)', 'it (المقر الرئيسي)']);
    expect(labelPlaces([place(IT, 'a')], chart())).toEqual(['it › it-a']);
  });
});
