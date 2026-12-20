// fleet-reach.ts — where a Fleet key reaches (design «Every Fleet screen by the reader's branch»).
// The rule every Fleet controller, file authorizer and the dashboard ask, pinned by itself: the
// branches a grant reaches, the top bar folded in, a department copy as its whole branch (A6), the
// «الفرع» filter narrowed, the 404s, and the organization-wide guard (A2).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type DataScope } from '@ecms/contracts';
import { type AuthContext } from '../../shared/types';

const directory = vi.hoisted(() => ({ getDirectoryEmployees: vi.fn() }));
const vehicles = vi.hoisted(() => ({ branchIdsByIds: vi.fn(), idsInBranches: vi.fn() }));
const cards = vi.hoisted(() => ({ find: vi.fn() }));
const audit = vi.hoisted(() => ({ record: vi.fn() }));

vi.mock('../../platform/directory', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...directory,
}));
vi.mock('./vehicles/vehicle.repository', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  fleetVehicleRepository: vehicles,
}));
vi.mock('./fuel-cards/fuel-card.model', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  FleetFuelCardModel: cards,
}));
vi.mock('../../platform/audit', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  auditService: audit,
}));

const {
  assertCarReach,
  assertCarsWritable,
  assertCardReach,
  assertDriverWritable,
  branchInReach,
  canReadDriver,
  carIdsInReach,
  confineBranchFilter,
  confineQuery,
  departmentGrantBranches,
  driverBranches,
  employeesInReach,
  fleetOrgWideOnly,
  fleetOrgWideOnlyAny,
  fleetReadBranches,
  fleetReadBranchesAny,
  fleetScope,
  fleetWriteBranches,
  fleetWritesBranch,
  rowsInReach,
} = await import('./fleet-reach');
const { ForbiddenError, NotFoundError, UnauthenticatedError } = await import('../../shared/errors');

const B1 = '650000000000000000000101';
const B2 = '650000000000000000000102';
const B3 = '650000000000000000000103';
const CAR1 = '650000000000000000000201';
const CAR2 = '650000000000000000000202';
const EMP1 = '650000000000000000000301';
const EMP2 = '650000000000000000000302';
const CARD1 = '650000000000000000000401';
const KEY = 'fleetViolation.view';
const OTHER = 'fleetDriver.view';

const ctxOf = (
  permissions: Record<string, DataScope>,
  extra: Partial<AuthContext> = {},
): AuthContext => ({
  userId: '650000000000000000000999',
  sessionId: 's',
  branchId: B1,
  departmentId: null,
  sectionId: null,
  locale: 'ar',
  permissions,
  permissionVersion: 1,
  isPrivileged: false,
  ...extra,
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe('the branches a grant reaches (A1, A6)', () => {
  it('organization-wide is every branch', () => {
    expect(fleetReadBranches(ctxOf({ [KEY]: 'organization' }), KEY)).toBe('all');
  });

  it('a branch grant at home is the home branch; with a reach, the branches it names', () => {
    expect(fleetReadBranches(ctxOf({ [KEY]: 'branch' }), KEY)).toEqual([B1]);
    expect(
      fleetReadBranches(
        ctxOf({ [KEY]: 'branch' }, { reach: { branchIds: [B1, B2], departments: [] } }),
        KEY,
      ),
    ).toEqual([B1, B2]);
  });

  it('a per-key reach is the key’s own, never another key’s', () => {
    const ctx = ctxOf(
      { [KEY]: 'branch', [OTHER]: 'branch' },
      {
        keyReach: {
          [KEY]: { branchIds: [B2], departments: [] },
          [OTHER]: { branchIds: [B3], departments: [] },
        },
      },
    );
    expect(fleetReadBranches(ctx, KEY)).toEqual([B2]);
    expect(fleetReadBranches(ctx, OTHER)).toEqual([B3]);
  });

  it('A6 — a department copy counts as its WHOLE branch, never wider', () => {
    // The production shape: one department-copy delegation in one branch.
    const ctx = ctxOf(
      { [KEY]: 'department' },
      { reach: { branchIds: [], departments: [{ id: 'dep-copy', branchId: B2 }] } },
    );
    expect(departmentGrantBranches(ctx, KEY)).toEqual([B2]);
    expect(fleetReadBranches(ctx, KEY), 'reads: the copy’s branch').toEqual([B2]);
    expect(fleetWriteBranches(ctx, KEY), 'writes: the same branch').toEqual([B2]);
    // Not the home branch, not a third branch: exactly the branch the copy sits in.
    expect(fleetReadBranches(ctx, KEY)).not.toContain(B1);
    expect(fleetWritesBranch(ctx, KEY, B3)).toBe(false);
    // Two copies in two branches are those two branches; a whole branch beside a copy is both.
    const two = ctxOf(
      { [KEY]: 'department' },
      {
        reach: {
          branchIds: [B3],
          departments: [
            { id: 'a', branchId: B2 },
            { id: 'b', branchId: B2 },
          ],
        },
      },
    );
    expect(fleetReadBranches(two, KEY)).toEqual([B3, B2]);
    // A department grant at home only is the home department's branch — and nothing at all for a
    // holder who sits in no department (never wider than the department it names).
    expect(
      fleetReadBranches(ctxOf({ [KEY]: 'department' }, { departmentId: 'dep-home' }), KEY),
    ).toEqual([B1]);
    expect(fleetReadBranches(ctxOf({ [KEY]: 'department' }), KEY)).toEqual([]);
    // …and `departmentGrantBranches` answers nothing for a scope that holds no copy.
    expect(departmentGrantBranches(ctxOf({ [KEY]: 'branch' }), KEY)).toEqual([]);
    expect(departmentGrantBranches(ctxOf({ [KEY]: 'organization' }), KEY)).toEqual([]);
    expect(departmentGrantBranches(ctxOf({ [KEY]: 'own' }), KEY)).toEqual([]);
  });

  it('A6 — a copy still counts when the same key is ALSO held branch-wide (the merge keeps `branch`)', () => {
    // A branch role at home (B1) beside a department-copy delegation in B2, as the snapshot
    // resolves it: the merged scope is `branch`, the home branch listed beside the copy.
    const ctx = ctxOf(
      { [KEY]: 'branch' },
      {
        keyReach: {
          [KEY]: { branchIds: [B1], departments: [{ id: 'dep-copy', branchId: B2 }] },
        },
      },
    );
    expect(departmentGrantBranches(ctx, KEY)).toEqual([B2]);
    expect(fleetReadBranches(ctx, KEY)).toEqual([B1, B2]);
    expect(fleetWriteBranches(ctx, KEY)).toEqual([B1, B2]);
    expect(fleetWritesBranch(ctx, KEY, B2), 'writes the copy’s whole branch').toBe(true);
    expect(fleetWritesBranch(ctx, KEY, B3), 'never a branch neither grant names').toBe(false);
    // The top bar narrows inside both: to the copy's branch, or to home.
    expect(fleetReadBranches({ ...ctx, activeBranchId: B2 }, KEY)).toEqual([B2]);
    expect(fleetReadBranches({ ...ctx, activeBranchId: B3 }, KEY)).toEqual([B1, B2]);
  });

  it('A6 — a branch role at HOME (naming no branch) beside a copy keeps the home branch', () => {
    // The snapshot lists the copy only: a home grant names no branch, so the home is the holder's.
    const ctx = ctxOf(
      { [KEY]: 'branch' },
      { keyReach: { [KEY]: { branchIds: [], departments: [{ id: 'dep-copy', branchId: B2 }] } } },
    );
    expect(fleetReadBranches(ctx, KEY)).toEqual([B1, B2]);
    expect(fleetWritesBranch(ctx, KEY, B1)).toBe(true);
    // A department copy alone never adds the holder's home branch (never wider than the copy).
    const copyOnly = ctxOf(
      { [KEY]: 'department' },
      {
        departmentId: 'dep-home',
        keyReach: { [KEY]: { branchIds: [], departments: [{ id: 'dep-copy', branchId: B2 }] } },
      },
    );
    expect(fleetReadBranches(copyOnly, KEY)).toEqual([B2]);
  });

  it('`own`, `section`, a key not held, or a branch grant with no branch reach no branch', () => {
    expect(fleetReadBranches(ctxOf({ [KEY]: 'own' }), KEY)).toEqual([]);
    expect(fleetReadBranches(ctxOf({ [KEY]: 'section' }), KEY)).toEqual([]);
    expect(fleetReadBranches(ctxOf({}), KEY)).toEqual([]);
    expect(fleetReadBranches(ctxOf({ [KEY]: 'branch' }, { branchId: null }), KEY)).toEqual([]);
  });
});

describe('the top bar narrows inside the reach, never beyond it (A4)', () => {
  it('an organization grant narrows to the chosen branch', () => {
    expect(
      fleetReadBranches(ctxOf({ [KEY]: 'organization' }, { activeBranchId: B2 }), KEY),
    ).toEqual([B2]);
  });

  it('a multi-branch reach narrows to the chosen one among its own; a choice outside is ignored', () => {
    const reach = { branchIds: [B1, B2], departments: [] };
    expect(
      fleetReadBranches(ctxOf({ [KEY]: 'branch' }, { reach, activeBranchId: B2 }), KEY),
    ).toEqual([B2]);
    expect(
      fleetReadBranches(ctxOf({ [KEY]: 'branch' }, { reach, activeBranchId: B3 }), KEY),
    ).toEqual([B1, B2]);
  });

  it('a write is narrowed exactly as the board it is made from', () => {
    const ctx = ctxOf({ [KEY]: 'organization' }, { activeBranchId: B2 });
    expect(fleetWriteBranches(ctx, KEY)).toEqual([B2]);
    expect(fleetWritesBranch(ctx, KEY, B2)).toBe(true);
    expect(fleetWritesBranch(ctx, KEY, B1)).toBe(false);
  });
});

describe('a route several keys open (`authorizeAny`)', () => {
  it('is the union over the keys the reader HOLDS — an unheld key adds nothing', () => {
    const ctx = ctxOf(
      { [KEY]: 'branch', [OTHER]: 'branch' },
      {
        keyReach: {
          [KEY]: { branchIds: [B1], departments: [] },
          [OTHER]: { branchIds: [B2], departments: [] },
        },
      },
    );
    expect(fleetReadBranchesAny(ctx, [KEY, OTHER])).toEqual([B1, B2]);
    expect(fleetReadBranchesAny(ctx, [KEY, 'fleetOdometer.view'])).toEqual([B1]);
    expect(fleetReadBranchesAny(ctxOf({ [KEY]: 'organization' }), [KEY, OTHER])).toBe('all');
  });
});

describe('the repository selector (`fleetScope`)', () => {
  it('organization for every branch, a branch list otherwise, and a list of none matches nothing', () => {
    expect(fleetScope(ctxOf({ [KEY]: 'organization' }), KEY, 'read')).toMatchObject({
      scope: 'organization',
    });
    expect(fleetScope(ctxOf({ [KEY]: 'branch' }), KEY, 'write')).toEqual({
      scope: 'branch',
      userId: '650000000000000000000999',
      branchId: null,
      departmentId: null,
      sectionId: null,
      branchIds: [B1],
    });
    const none = fleetScope(ctxOf({ [KEY]: 'own' }), KEY, 'read');
    expect(none.scope, 'never an `own` selector').toBe('branch');
    expect(none.branchId).toBeNull();
    expect(none.branchIds).toBeUndefined();
  });
});

describe('the «الفرع» filter, narrowed (A3)', () => {
  it('not asked is the reach; asked is what of it is in reach; nothing left is an empty page', () => {
    expect(confineBranchFilter(undefined, [B1, B2])).toEqual([B1, B2]);
    expect(confineBranchFilter([B2, B3], [B1, B2])).toEqual([B2]);
    expect(confineBranchFilter([B3], [B1, B2])).toEqual([]);
    expect(confineBranchFilter([B3], 'all')).toEqual([B3]);
    expect(confineBranchFilter(undefined, 'all')).toBeUndefined();
  });

  it('a query keeps every other field and carries the narrowed branches', () => {
    expect(confineQuery({ page: 2, branchIds: [B3] }, [B1])).toEqual({ page: 2, branchIds: [] });
    const asked: { page: number; branchIds?: string[] } = { page: 1 };
    expect(confineQuery(asked, 'all')).toBe(asked);
  });

  it('a row with no branch is inside `all` only (A2)', () => {
    expect(branchInReach('all', null)).toBe(true);
    expect(branchInReach([B1], null)).toBe(false);
    expect(
      rowsInReach(
        [
          { id: 1, branchId: B1 },
          { id: 2, branchId: B2 },
          { id: 3, branchId: null },
        ],
        [B1],
      ).map((row) => row.id),
    ).toEqual([1]);
  });
});

describe('a car record (CAR)', () => {
  it('the cars of the reach include deleted ones; `all` adds no clause', async () => {
    vehicles.idsInBranches.mockResolvedValue([CAR1]);
    expect(await carIdsInReach([B1])).toEqual([CAR1]);
    expect(vehicles.idsInBranches).toHaveBeenCalledWith([B1]);
    expect(await carIdsInReach('all')).toBeUndefined();
  });

  it('a car outside the reach, or a record on no car, is a 404 — the body a missing id answers', async () => {
    vehicles.branchIdsByIds.mockResolvedValue(new Map([[CAR1, B2]]));
    const ctx = ctxOf({ [KEY]: 'branch' });
    await expect(assertCarReach(ctx, KEY, 'read', CAR1)).rejects.toBeInstanceOf(NotFoundError);
    await expect(assertCarReach(ctx, KEY, 'read', null)).rejects.toBeInstanceOf(NotFoundError);
    vehicles.branchIdsByIds.mockResolvedValue(new Map([[CAR1, B1]]));
    await expect(assertCarReach(ctx, KEY, 'read', CAR1)).resolves.toBeUndefined();
    await expect(
      assertCarReach(ctxOf({ [KEY]: 'organization' }), KEY, 'write', null),
    ).resolves.toBeUndefined();
  });

  it('a write naming two cars needs both — one read for both', async () => {
    vehicles.branchIdsByIds.mockResolvedValue(
      new Map([
        [CAR1, B1],
        [CAR2, B2],
      ]),
    );
    const ctx = ctxOf({ [KEY]: 'branch' });
    await expect(assertCarsWritable(ctx, KEY, [CAR1, CAR2])).rejects.toBeInstanceOf(NotFoundError);
    expect(vehicles.branchIdsByIds).toHaveBeenCalledTimes(1);
    await expect(assertCarsWritable(ctx, KEY, [CAR1])).resolves.toBeUndefined();
    await expect(assertCarsWritable(ctx, KEY, [CAR1, null])).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('a driver record (DRV) — the driver’s HR branch, in one directory call', () => {
  it('asks the directory once for every driver, and an unknown one has no branch', async () => {
    directory.getDirectoryEmployees.mockResolvedValue(new Map([[EMP1, { branchId: B1 }]]));
    expect(await driverBranches([EMP1, EMP2, EMP1])).toEqual(
      new Map([
        [EMP1, B1],
        [EMP2, null],
      ]),
    );
    expect(directory.getDirectoryEmployees).toHaveBeenCalledTimes(1);
    expect(directory.getDirectoryEmployees).toHaveBeenCalledWith([EMP1, EMP2]);
  });

  it('a list keeps the drivers in reach; `all` adds no clause and asks nobody', async () => {
    directory.getDirectoryEmployees.mockResolvedValue(
      new Map([
        [EMP1, { branchId: B1 }],
        [EMP2, { branchId: B2 }],
      ]),
    );
    expect(await employeesInReach([B1], async () => [EMP1, EMP2])).toEqual([EMP1]);
    directory.getDirectoryEmployees.mockClear();
    expect(await employeesInReach('all', async () => [EMP1])).toBeUndefined();
    expect(directory.getDirectoryEmployees).not.toHaveBeenCalled();
  });

  it('reads and writes are 404 / false outside the reach', async () => {
    directory.getDirectoryEmployees.mockResolvedValue(new Map([[EMP2, { branchId: B2 }]]));
    const ctx = ctxOf({ [OTHER]: 'branch' });
    expect(await canReadDriver(ctx, OTHER, EMP2)).toBe(false);
    await expect(assertDriverWritable(ctx, OTHER, EMP2)).rejects.toBeInstanceOf(NotFoundError);
    await expect(assertDriverWritable(ctx, OTHER, null)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('a write asks the WRITE key — a wider read key never lends it its reach', async () => {
    directory.getDirectoryEmployees.mockResolvedValue(new Map([[EMP2, { branchId: B2 }]]));
    const ctx = ctxOf({ [OTHER]: 'organization', 'fleetDriver.manage': 'branch' });
    expect(await canReadDriver(ctx, OTHER, EMP2)).toBe(true);
    await expect(assertDriverWritable(ctx, 'fleetDriver.manage', EMP2)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    // The department-copy reader writes his copy's branch's drivers (A6).
    const copy = ctxOf(
      { 'fleetDriver.manage': 'department' },
      { reach: { branchIds: [], departments: [{ id: 'dep-copy', branchId: B2 }] } },
    );
    await expect(assertDriverWritable(copy, 'fleetDriver.manage', EMP2)).resolves.toBeUndefined();
  });
});

describe('a fuel card (CARD) — its current car’s branch', () => {
  const cardsOn = (vehicleId: string | null) => {
    const lean = { exec: vi.fn().mockResolvedValue([{ _id: CARD1, vehicleId }]) };
    cards.find.mockReturnValue({ select: () => ({ lean: () => lean }) });
  };

  it('a card on a car of another branch, or on no car, is a 404', async () => {
    const ctx = ctxOf({ 'fleetFuelCard.view': 'branch' });
    cardsOn(CAR1);
    vehicles.branchIdsByIds.mockResolvedValue(new Map([[CAR1, B2]]));
    await expect(
      assertCardReach(ctx, 'fleetFuelCard.view', 'read', [CARD1]),
    ).rejects.toBeInstanceOf(NotFoundError);
    cardsOn(null);
    await expect(
      assertCardReach(ctx, 'fleetFuelCard.view', 'read', [CARD1]),
    ).rejects.toBeInstanceOf(NotFoundError);
    cardsOn(CAR1);
    vehicles.branchIdsByIds.mockResolvedValue(new Map([[CAR1, B1]]));
    await expect(
      assertCardReach(ctx, 'fleetFuelCard.view', 'read', [CARD1]),
    ).resolves.toBeUndefined();
  });
});

describe('a company-wide tool — organization-wide holders only (A2)', () => {
  const run = (guard: ReturnType<typeof fleetOrgWideOnly>, ctx: AuthContext | null) => {
    const next = vi.fn();
    guard({ authContext: ctx ?? undefined } as never, {} as never, next);
    return next;
  };

  it('passes an organization-wide holder of every key, and refuses anyone else with 403', () => {
    const guard = fleetOrgWideOnly('fleetCustody.view', 'fleetReceipt.create');
    expect(guard.fleetOrgWide).toEqual({
      keys: ['fleetCustody.view', 'fleetReceipt.create'],
      any: false,
    });
    const wide = ctxOf({
      'fleetCustody.view': 'organization',
      'fleetReceipt.create': 'organization',
    });
    expect(run(guard, wide)).toHaveBeenCalledWith();
    const half = ctxOf({ 'fleetCustody.view': 'organization', 'fleetReceipt.create': 'branch' });
    expect(run(guard, half).mock.calls[0]?.[0]).toBeInstanceOf(ForbiddenError);
    // The denial is audited as `authorize` audits one, naming what was missing.
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'permissionDenied',
        changes: [
          expect.objectContaining({ new: 'fleetCustody.view+fleetReceipt.create@organization' }),
        ],
      }),
    );
  });

  it('the `any` form passes one organization-wide key of several', () => {
    const guard = fleetOrgWideOnlyAny('fleetVehicle.create', 'fleetDriver.manage');
    const one = ctxOf({ 'fleetVehicle.create': 'branch', 'fleetDriver.manage': 'organization' });
    expect(run(guard, one)).toHaveBeenCalledWith();
    const none = ctxOf({ 'fleetVehicle.create': 'branch' });
    expect(run(guard, none).mock.calls[0]?.[0]).toBeInstanceOf(ForbiddenError);
  });

  it('no caller is unauthenticated', () => {
    expect(run(fleetOrgWideOnly(KEY), null).mock.calls[0]?.[0]).toBeInstanceOf(
      UnauthenticatedError,
    );
  });
});
