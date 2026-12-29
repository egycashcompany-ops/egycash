// Where each place goes when the chart is divided between the head office and the branches
// (org-chart design §12): «راجع أنت المسميات اللى فى الأفرع ودى بس اللى تبقي موجوده فى الأفرع».
import { describe, expect, it } from 'vitest';
import { indexOrgChart, type ChartInput, type ChartPlace } from '../org-chart/org-chart.groups';
import { type HeldUnit } from './job-place-fill';
import { divideStructures } from './job-place-split';

const HQ = 'hq';
const TANTA = 'tanta';
const ALEX = 'alex';
const entry = (id: string) => ({
  id,
  code: id,
  name: { ar: id, en: id },
  status: 'active' as const,
  version: 0,
});
const row = (department: string, branchId: string) => ({
  ...entry(department),
  id: `${department}-${branchId}`,
  catalogId: department,
  branchId,
  createdAt: new Date(0),
});

const line = (
  toPlaceIds: string[],
  exceptions: { branchId: string; toPlaceIds: string[] }[] = [],
): ChartPlace['reporting'] => ({ toPlaceIds, isTop: false, exceptions, version: 3 });

const place = (jobTitleId: string, reporting: ChartPlace['reporting'] = null): ChartPlace => ({
  id: `p-${jobTitleId}`,
  jobTitleId,
  structure: 'branches',
  departmentCatalogId: jobTitleId === 'buffet' ? 'services' : 'cash',
  sectionCatalogId: null,
  position: null,
  reporting,
});

/** «cash» is everywhere; «services» is only in Tanta. */
const chart = (places: ChartPlace[]): ChartInput => ({
  departmentEntries: ['cash', 'services'].map(entry),
  sectionEntries: [],
  departmentRows: [row('cash', HQ), row('cash', TANTA), row('cash', ALEX), row('services', TANTA)],
  sectionRows: [],
  branches: [HQ, TANTA, ALEX].map((id) => ({ id, name: { ar: id, en: id } })),
  headOfficeBranchId: HQ,
  jobs: [],
  places,
});

/** Somebody appointed to a branch's department, and working there or, lent, in another branch. */
const held = (jobTitleId: string, branchId: string, appointedTo = branchId): HeldUnit => ({
  jobTitleId,
  branchId,
  departmentId: `${jobTitleId === 'buffet' ? 'services' : 'cash'}-${appointedTo}`,
  sectionId: null,
});

const divide = (places: ChartPlace[], holders: HeldUnit[]) => {
  const input = chart(places);
  let n = 0;
  const divided = divideStructures(input, indexOrgChart(input), holders, () => `new${String(++n)}`);
  return new Map(divided.map((one) => [one.place.jobTitleId, one]));
};

describe('divideStructures', () => {
  it('sends each place where its holders work, and gives one to each when both have the job', () => {
    const divided = divide(
      [place('driver'), place('cfo'), place('branchManager')],
      [held('driver', HQ), held('driver', ALEX), held('cfo', HQ), held('branchManager', TANTA)],
    );
    expect(divided.get('driver')).toMatchObject({ structure: 'headOffice', copy: { id: 'new1' } });
    expect(divided.get('cfo')).toMatchObject({ structure: 'headOffice', copy: null });
    expect(divided.get('branchManager')).toMatchObject({ structure: 'branches', copy: null });
  });

  it('leaves a job nobody holds with the head office, unless its department is only in the branches', () => {
    const divided = divide([place('vacant'), place('buffet')], []);
    expect(divided.get('vacant')).toMatchObject({ structure: 'headOffice', copy: null });
    expect(divided.get('buffet')).toMatchObject({ structure: 'branches', copy: null });
  });

  it('leaves a stopped section’s job where its section was, to come back with it', () => {
    // Stopped everywhere: neither chart shows it. The head office alone had it.
    const input = chart([{ ...place('buffet'), departmentCatalogId: 'archive' }]);
    const stopped = {
      ...input,
      departmentEntries: [...input.departmentEntries, entry('archive')],
      departmentRows: [
        ...input.departmentRows,
        { ...row('archive', HQ), status: 'inactive' as const },
      ],
    };
    const [one] = divideStructures(stopped, indexOrgChart(stopped), [], () => 'new');
    expect(one).toMatchObject({ structure: 'headOffice', copy: null });
  });

  it('leaves alone a job somebody has put in the head office’s structure already', () => {
    // The first run failed, and before the next one the head office’s place was made by hand.
    const divided = divide(
      [
        place('driver'),
        { ...place('driver'), id: 'by-hand', structure: 'headOffice' },
        { ...place('cfo'), structure: 'headOffice' },
        place('teller'),
      ],
      [held('driver', HQ), held('driver', ALEX), held('cfo', ALEX), held('teller', HQ)],
    );
    expect([...divided.keys()]).toEqual(['teller']);
    expect(divided.get('teller')).toMatchObject({ structure: 'headOffice', copy: null });
  });

  it('keeps a job where its department runs, when whoever holds it is lent to where it does not', () => {
    // «services» is only in Tanta: the head office’s row alone would be on neither chart.
    const lent = divide([place('buffet')], [held('buffet', HQ, TANTA)]).get('buffet');
    expect(lent).toMatchObject({ structure: 'headOffice', copy: { id: 'new1' } });
    // Lent to a branch that has the department: they stand where they work, and nowhere else.
    const cashier = divide([place('cashier')], [held('cashier', TANTA, HQ)]).get('cashier');
    expect(cashier).toMatchObject({ structure: 'branches', copy: null });
  });

  it('gives each of the two its line, to the job above in its own structure where that is in both', () => {
    const divided = divide(
      [place('driver', line(['p-head'])), place('head', line(['p-cfo'])), place('cfo')],
      [
        held('driver', HQ),
        held('driver', ALEX),
        held('head', HQ),
        held('head', ALEX),
        held('cfo', HQ),
      ],
    );
    expect(divided.get('driver')?.line).toMatchObject({ toPlaceIds: ['p-head'], version: 3 });
    expect(divided.get('driver')?.copy?.line).toMatchObject({ toPlaceIds: ['new2'], version: 3 });
    // The one above is at the head office alone: both answer to it.
    expect(divided.get('head')?.line).toMatchObject({ toPlaceIds: ['p-cfo'] });
    expect(divided.get('head')?.copy?.line).toMatchObject({ toPlaceIds: ['p-cfo'] });
  });

  it('turns the exception made for the head office into its line, and leaves the others to the branches', () => {
    const exceptions = [
      { branchId: HQ, toPlaceIds: ['p-cfo'] },
      { branchId: ALEX, toPlaceIds: ['p-head'] },
    ];
    const divided = divide(
      [place('driver', line([], exceptions)), place('head'), place('cfo')],
      [held('driver', HQ), held('driver', ALEX), held('head', ALEX), held('cfo', HQ)],
    );
    expect(divided.get('driver')?.line).toMatchObject({ toPlaceIds: ['p-cfo'], exceptions: [] });
    expect(divided.get('driver')?.copy?.line).toMatchObject({
      toPlaceIds: [],
      exceptions: [{ branchId: ALEX, toPlaceIds: ['p-head'] }],
    });
  });

  it('gives a place with no line none', () => {
    const driver = divide([place('driver')], [held('driver', HQ), held('driver', ALEX)]).get(
      'driver',
    );
    expect(driver?.line).toBeNull();
    expect(driver?.copy?.line).toBeNull();
  });
});
