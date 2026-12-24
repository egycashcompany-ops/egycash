// Who a status-officer group selects (design §4.1): the AND across criteria, the OR within one, the
// widening of a department to every branch's copy, and (filter ∪ include) − exclude, employed only.
import { EMPLOYED_STATUSES, type OrgUnitOptionDto } from '@ecms/contracts';
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { filterQuery, memberQuery, type GroupSelection, type UnitCatalog } from './members';

const id = (): string => new Types.ObjectId().toHexString();

const unit = (unitId: string, ar: string, catalogId: string | null): OrgUnitOptionDto =>
  ({ id: unitId, name: { ar, en: '' }, catalogId }) as unknown as OrgUnitOptionDto;

const NO_UNITS: UnitCatalog = {
  departments: { all: [], active: [] },
  sections: { all: [], active: [] },
  managedBy: (userIds) => ({ under: userIds }) as Record<string, unknown>,
};

const emptyFilter = (): GroupSelection['filter'] => ({
  branchIds: [],
  departmentIds: [],
  sectionIds: [],
  jobTitleIds: [],
  managerIds: [],
});

const employed = { status: { $in: [...EMPLOYED_STATUSES] } };
const ids = (values: readonly string[]): Types.ObjectId[] =>
  values.map((value) => new Types.ObjectId(value));

describe('filterQuery', () => {
  it('selects nobody for an empty filter — never everybody', () => {
    expect(filterQuery(emptyFilter(), NO_UNITS)).toBeNull();
  });

  it('ANDs the criteria, ORs the values within one, and keeps employed people only', () => {
    const [branchA, branchB, job] = [id(), id(), id()];
    const query = filterQuery(
      { ...emptyFilter(), branchIds: [branchA, branchB], jobTitleIds: [job] },
      NO_UNITS,
    );
    expect(query).toEqual({
      $and: [
        employed,
        { branchId: { $in: ids([branchA, branchB]) } },
        { 'employment.jobTitleId': { $in: ids([job]) } },
      ],
    });
  });

  it('asks the reporting lines who answers to a manager', () => {
    const manager = id();
    expect(filterQuery({ ...emptyFilter(), managerIds: [manager] }, NO_UNITS)).toEqual({
      $and: [employed, { under: [manager] }],
    });
  });

  it('widens a department to the same catalog department in every branch', () => {
    const catalog = id();
    const [inMaadi, inGiza, elsewhere] = [id(), id(), id()];
    const departments = [
      unit(inMaadi, 'العمليات', catalog),
      unit(inGiza, 'العمليات', catalog),
      unit(elsewhere, 'الحسابات', id()),
    ];
    const query = filterQuery(
      { ...emptyFilter(), departmentIds: [inMaadi] },
      { ...NO_UNITS, departments: { all: departments, active: departments } },
    ) as { $and: Record<string, { $in: Types.ObjectId[] }>[] };
    const widened = query.$and[1]?.departmentId?.$in.map(String).sort();
    expect(widened).toEqual([inMaadi, inGiza].sort());
  });
});

describe('memberQuery', () => {
  const group = (overrides: Partial<GroupSelection>): GroupSelection => ({
    filter: emptyFilter(),
    includeEmployeeIds: [],
    excludeEmployeeIds: [],
    ...overrides,
  });

  it('selects nobody with neither a criterion nor a named employee', () => {
    expect(memberQuery(group({}), NO_UNITS)).toBeNull();
  });

  it('reads the include list with the same employed-only rule', () => {
    const named = id();
    expect(memberQuery(group({ includeEmployeeIds: [named] }), NO_UNITS)).toEqual({
      _id: { $in: ids([named]) },
      ...employed,
    });
  });

  it('lets the exclude list win over both the filter and the include list', () => {
    const [branch, named, excluded] = [id(), id(), id()];
    const query = memberQuery(
      group({
        filter: { ...emptyFilter(), branchIds: [branch] },
        includeEmployeeIds: [named, excluded],
        excludeEmployeeIds: [excluded],
      }),
      NO_UNITS,
    );
    expect(query).toEqual({
      $and: [
        {
          $or: [
            { $and: [employed, { branchId: { $in: ids([branch]) } }] },
            { _id: { $in: ids([named]) }, ...employed },
          ],
        },
        { _id: { $nin: ids([excluded]) } },
      ],
    });
  });

  it('narrows to one employee for "is this person a member?"', () => {
    const [branch, person] = [id(), id()];
    const query = memberQuery(
      group({ filter: { ...emptyFilter(), branchIds: [branch] } }),
      NO_UNITS,
      person,
    ) as { $and: unknown[] };
    expect(query.$and.at(-1)).toEqual({ _id: new Types.ObjectId(person) });
  });
});
