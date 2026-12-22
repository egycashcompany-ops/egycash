// «شاشات الحركة تظهر الداتا على حسب الفرع بتاعه بس» — the browser's reading of a reader's Fleet reach
// (fleet A7), held to the server's `fleet-reach.ts` rule case by case: organization → every branch;
// branch → home + the account's branches; department → the copies' branches (A6: a department grant
// is its whole branch); own / section / not held → none. The command bar's branch only narrows.
import { describe, expect, it } from 'vitest';
import { FLEET_DASHBOARD_SCOPE_KEYS, type DataScope } from '@ecms/contracts';
import {
  dashboardBranchesFor,
  dashboardPermits,
  foldActiveBranch,
  grantBranchesFor,
  holdsOrgWide,
  inReach,
  offersBranchFilter,
  onlyInReach,
  pickedInReach,
  readerBranchesFor,
  readerBranchesForAny,
  type FleetReader,
} from './reader-branches';

const B1 = 'b1';
const B2 = 'b2';
const B3 = 'b3';

const reader = (
  permissions: Record<string, DataScope>,
  branchId: string | null = B1,
  branchIds: string[] = [],
): FleetReader => ({ permissions, branchId, branchIds });

const KEY = 'fleetViolation.view';

describe('grantBranchesFor — the grant before the command bar', () => {
  it.each<[string, FleetReader | null, readonly string[] | null]>([
    ['organization → every branch', reader({ [KEY]: 'organization' }), null],
    ['branch at home → the home branch', reader({ [KEY]: 'branch' }), [B1]],
    ['branch with a second branch → both', reader({ [KEY]: 'branch' }, B1, [B1, B2]), [B1, B2]],
    ['branch, home not listed → home kept', reader({ [KEY]: 'branch' }, B1, [B2]), [B1, B2]],
    ['department at home → the home branch (A6)', reader({ [KEY]: 'department' }), [B1]],
    [
      'department copy elsewhere → its branch only',
      reader({ [KEY]: 'department' }, B1, [B2]),
      [B2],
    ],
    ['section → none', reader({ [KEY]: 'section' }), []],
    ['own → none', reader({ [KEY]: 'own' }), []],
    ['not held → none', reader({ other: 'organization' }), []],
    ['no reader → none', null, []],
    ['branch with no home and no reach → none', reader({ [KEY]: 'branch' }, null), []],
  ])('%s', (_, who, expected) => {
    expect(grantBranchesFor(who, KEY)).toEqual(expected);
  });

  it('a `me` built without `branchIds` (an old fixture) reads as none listed', () => {
    const bare = { permissions: { [KEY]: 'branch' }, branchId: B1 } as unknown as FleetReader;
    expect(grantBranchesFor(bare, KEY)).toEqual([B1]);
  });
});

describe('the command bar only narrows (`foldActive`)', () => {
  it('folds the switcher’s branch exactly as the server does', () => {
    expect(foldActiveBranch(null, null)).toBeNull();
    expect(foldActiveBranch(null, B2)).toEqual([B2]);
    expect(foldActiveBranch([B1, B2], B2)).toEqual([B2]);
    // A choice outside the reach is ignored — never a widening.
    expect(foldActiveBranch([B1, B2], B3)).toEqual([B1, B2]);
    expect(foldActiveBranch([B1], B3)).toEqual([B1]);
    expect(foldActiveBranch([], B1)).toEqual([]);
  });

  it('readerBranchesFor folds it into the grant', () => {
    expect(readerBranchesFor(reader({ [KEY]: 'organization' }), KEY, null)).toBeNull();
    expect(readerBranchesFor(reader({ [KEY]: 'organization' }), KEY, B2)).toEqual([B2]);
    expect(readerBranchesFor(reader({ [KEY]: 'branch' }, B1, [B1, B2]), KEY, B2)).toEqual([B2]);
    expect(readerBranchesFor(reader({ [KEY]: 'branch' }), KEY, B2)).toEqual([B1]);
    expect(readerBranchesFor(reader({ [KEY]: 'own' }), KEY, B1)).toEqual([]);
  });
});

describe('readerBranchesForAny — the union over the keys HELD', () => {
  const keys = ['fleetOdometer.view', 'fleetMaintenance.view'];
  it('a key not held adds nothing; an organization key makes it every branch', () => {
    expect(readerBranchesForAny(reader({ 'fleetOdometer.view': 'branch' }), keys)).toEqual([B1]);
    expect(
      readerBranchesForAny(
        reader({ 'fleetOdometer.view': 'branch', 'fleetMaintenance.view': 'organization' }),
        keys,
      ),
    ).toBeNull();
    expect(readerBranchesForAny(reader({}), keys)).toEqual([]);
    expect(
      readerBranchesForAny(reader({ 'fleetMaintenance.view': 'organization' }), keys, B2),
    ).toEqual([B2]);
  });
});

describe('dashboardBranchesFor — the NARROWEST of the dashboard keys held', () => {
  const [first, second] = FLEET_DASHBOARD_SCOPE_KEYS;
  it('every key organization-wide → the whole company, or the switcher’s branch', () => {
    const org = reader({ [first!]: 'organization', [second!]: 'organization' });
    expect(dashboardBranchesFor(org)).toBeNull();
    expect(dashboardBranchesFor(org, B2)).toEqual([B2]);
  });

  it('one key branch-wide narrows every card to that branch (never the widest)', () => {
    const mixed = reader({ [first!]: 'organization', [second!]: 'branch' });
    expect(dashboardBranchesFor(mixed)).toEqual([B1]);
  });

  it('one key at `own` empties every card', () => {
    const own = reader({ [first!]: 'organization', [second!]: 'own' });
    expect(dashboardBranchesFor(own)).toEqual([]);
  });

  it('the company-wide tools’ keys never narrow the figures', () => {
    const tools = reader({
      [first!]: 'organization',
      'fleetCustody.view': 'branch',
      'fleetLicenseExpense.view': 'own',
    });
    expect(dashboardBranchesFor(tools)).toBeNull();
  });

  it('a reader holding none of them → the whole company (no card is drawn anyway)', () => {
    expect(dashboardBranchesFor(reader({}))).toBeNull();
  });
});

describe('the «الفرع» filter', () => {
  it('is drawn only when there is a choice', () => {
    expect(offersBranchFilter(null)).toBe(true);
    expect(offersBranchFilter([B1, B2])).toBe(true);
    expect(offersBranchFilter([B1])).toBe(false);
    expect(offersBranchFilter([])).toBe(false);
  });

  it('keeps a pick to the reach — a remembered branch outside it is dropped', () => {
    expect(pickedInReach([B1, B2], null)).toEqual([B1, B2]);
    expect(pickedInReach([B2], [B1])).toEqual([]);
    expect(pickedInReach([B1, B3], [B1, B2])).toEqual([B1]);
  });
});

describe('the driver pickers offer his branches’ drivers only (A5)', () => {
  const people = [
    { employeeId: 'e1', branchId: B1 },
    { employeeId: 'e2', branchId: B2 },
    { employeeId: 'e3', branchId: null },
  ];
  it('keeps the people of the reach; a person of no branch is the whole company’s', () => {
    expect(onlyInReach(people, null).map((p) => p.employeeId)).toEqual(['e1', 'e2', 'e3']);
    expect(onlyInReach(people, [B1]).map((p) => p.employeeId)).toEqual(['e1']);
    expect(onlyInReach(people, []).map((p) => p.employeeId)).toEqual([]);
    expect(inReach([B1], null)).toBe(false);
    expect(inReach(null, null)).toBe(true);
  });
});

describe('the company-wide tools (A2)', () => {
  it('open to an organization-wide holder only, whatever the command bar says', () => {
    expect(holdsOrgWide(reader({ 'fleetCustody.view': 'organization' }), 'fleetCustody.view')).toBe(
      true,
    );
    for (const scope of ['branch', 'department', 'section', 'own'] as const) {
      expect(holdsOrgWide(reader({ 'fleetCustody.view': scope }), 'fleetCustody.view')).toBe(false);
    }
    expect(holdsOrgWide(null, 'fleetCustody.view')).toBe(false);
  });

  it('the dashboard draws the custody and licence-expense sections org-wide only', () => {
    const branchHolder = reader({
      'fleetCustody.view': 'branch',
      'fleetLicenseExpense.view': 'branch',
      'fleetVehicle.view': 'branch',
    });
    expect(dashboardPermits(branchHolder, 'fleetCustody.view')).toBe(false);
    expect(dashboardPermits(branchHolder, 'fleetLicenseExpense.view')).toBe(false);
    expect(dashboardPermits(branchHolder, 'fleetVehicle.view')).toBe(true);
    expect(dashboardPermits(branchHolder, 'fleetDriver.view')).toBe(false);
    expect(
      dashboardPermits(reader({ 'fleetCustody.view': 'organization' }), 'fleetCustody.view'),
    ).toBe(true);
  });
});
