// «هل يعودون إليها؟» — who comes back when a job is filled again (P-ORG-4 §4.5).
import { describe, expect, it } from 'vitest';
import { type ReportingPerson, type ReportingSnapshot } from './reporting-tree';
import { returningTo, type GivenAway } from './returning';

const HEAD = 'box-head';
const person = (id: string, over: Partial<ReportingPerson> = {}): ReportingPerson => ({
  id,
  code: id,
  jobTitleId: 'tech',
  departmentCatalogId: 'it',
  sectionCatalogId: null,
  hasSection: false,
  branchId: 'cairo',
  canAct: true,
  personalManagerId: null,
  fileManagerId: null,
  ...over,
});
const box = (id: string, jobTitleId: string, toPlaceId: string | null) => ({
  id,
  jobTitleId,
  structure: 'branches',
  departmentCatalogId: 'it',
  sectionCatalogId: null,
  line: toPlaceId === null ? null : { isTop: false, toPlaceIds: [toPlaceId], exceptions: [] },
});
/** Two technicians given to a stand-in when the head left, and somebody holding the head's job now. */
const company = (...people: ReportingPerson[]): ReportingSnapshot =>
  ({
    headOfficeBranchId: null,
    boxes: [box(HEAD, 'head', null), box('box-tech', 'tech', HEAD), box('box-aide', 'aide', null)],
    people,
  }) as unknown as ReportingSnapshot;
const AWAY = { personalManagerId: 'stand-in' };
const PEOPLE = [
  person('new-head', { jobTitleId: 'head' }),
  person('stand-in', { jobTitleId: 'aide' }),
  person('t1', AWAY),
  person('t2', AWAY),
];
const from = (employeeId: string, over: Partial<GivenAway> = {}): GivenAway => ({
  employeeId,
  placeId: HEAD,
  branchId: 'cairo',
  ...over,
});

describe('who comes back to a job filled again', () => {
  it('is whoever it left behind, and nobody named for a reason of their own', () => {
    expect(returningTo(company(...PEOPLE), [from('t1'), from('t2')], 'new-head')).toEqual([
      't1',
      't2',
    ]);
    expect(returningTo(company(...PEOPLE), [from('t1')], 'new-head')).toEqual(['t1']);
    expect(returningTo(company(...PEOPLE), [], 'new-head')).toEqual([]);
  });

  it('asks nobody but the one who holds that job in that branch', () => {
    const given = [from('t1'), from('t2')];
    expect(returningTo(company(...PEOPLE), given, 'stand-in')).toEqual([]);
    expect(returningTo(company(...PEOPLE), given, 'gone')).toEqual([]);
    const elsewhere = PEOPLE.map((entry) =>
      entry.id === 'new-head' ? { ...entry, branchId: 'alex' } : entry,
    );
    expect(returningTo(company(...elsewhere), given, 'new-head')).toEqual([]);
  });

  it('leaves out whoever the chart would give to another by now', () => {
    const moved = PEOPLE.map((entry) =>
      entry.id === 't2' ? { ...entry, jobTitleId: 'aide' } : entry,
    );
    expect(returningTo(company(...moved), [from('t1'), from('t2')], 'new-head')).toEqual(['t1']);
  });

  it('is nobody when the one they were given to takes the job', () => {
    const promoted = PEOPLE.filter(({ id }) => id !== 'new-head').map((entry) =>
      entry.id === 'stand-in' ? { ...entry, jobTitleId: 'head' } : entry,
    );
    expect(returningTo(company(...promoted), [from('t1'), from('t2')], 'stand-in')).toEqual([]);
  });
});
