// fleet-full-edit.ts — who edits «السيارات» and «السائقين» in full (owner, 2026-12-22): an
// organization-wide holder, or one whose grant reaches the full-edit branch («المهندسين» by default,
// by name, active only), on all his branches. Anyone else holding the key is refused each full write.
// Pinned here: the truth table, the branch look-up by name, the guard's answers and its denial row.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FleetSettingKeys, type DataScope } from '@ecms/contracts';
import { type AuthContext } from '../../shared/types';

const settings = vi.hoisted(() => ({ resolve: vi.fn() }));
const branches = vi.hoisted(() => ({ findByName: vi.fn() }));
const audit = vi.hoisted(() => ({ record: vi.fn() }));

vi.mock('../../platform/settings', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  settingsService: settings,
}));
vi.mock('../../platform/organization', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  branchRepository: branches,
}));
vi.mock('../../platform/audit', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  auditService: audit,
}));

const {
  fleetEditsFully,
  fleetEditsFullyNow,
  fleetFullEditOnly,
  fleetFullEditRights,
  fleetHomeBranchId,
} = await import('./fleet-full-edit');
const { ForbiddenError, UnauthenticatedError } = await import('../../shared/errors');

const HOME = '650000000000000000000101';
const A = '650000000000000000000102';
const B = '650000000000000000000103';
const EDIT = 'fleetVehicle.edit';
const MANAGE = 'fleetDriver.manage';

const ctxOf = (
  permissions: Record<string, DataScope>,
  extra: Partial<AuthContext> = {},
): AuthContext => ({
  userId: '650000000000000000000999',
  sessionId: 's',
  branchId: A,
  departmentId: null,
  sectionId: null,
  locale: 'ar',
  permissions,
  permissionVersion: 1,
  isPrivileged: false,
  ...extra,
});

const homeIs = (branch: { _id: string; status: string } | null): void => {
  settings.resolve.mockResolvedValue('المهندسين');
  branches.findByName.mockResolvedValue(branch);
};

beforeEach(() => {
  vi.clearAllMocks();
  homeIs({ _id: HOME, status: 'active' });
});

describe('fleetEditsFully — the truth table', () => {
  it('a key not held: never', () => {
    expect(fleetEditsFully(ctxOf({}), EDIT, HOME)).toBe(false);
  });

  it('organization-wide: always, the full-edit branch or none', () => {
    expect(fleetEditsFully(ctxOf({ [EDIT]: 'organization' }), EDIT, HOME)).toBe(true);
    expect(fleetEditsFully(ctxOf({ [EDIT]: 'organization' }), EDIT, null)).toBe(true);
  });

  it('a branch grant at home in the full-edit branch: yes; in another branch: no', () => {
    expect(fleetEditsFully(ctxOf({ [EDIT]: 'branch' }, { branchId: HOME }), EDIT, HOME)).toBe(true);
    expect(fleetEditsFully(ctxOf({ [EDIT]: 'branch' }, { branchId: A }), EDIT, HOME)).toBe(false);
  });

  it('the full-edit branch beside another: yes, on all his branches, whatever the top bar shows', () => {
    const both = ctxOf(
      { [EDIT]: 'branch' },
      { keyReach: { [EDIT]: { branchIds: [HOME, A], departments: [] } } },
    );
    expect(fleetEditsFully(both, EDIT, HOME)).toBe(true);
    expect(fleetEditsFully({ ...both, activeBranchId: A }, EDIT, HOME)).toBe(true);
  });

  it('two branches, neither the full-edit one: no', () => {
    const two = ctxOf(
      { [EDIT]: 'branch' },
      { keyReach: { [EDIT]: { branchIds: [A, B], departments: [] } } },
    );
    expect(fleetEditsFully(two, EDIT, HOME)).toBe(false);
  });

  it('a department grant counts as its branch (A6)', () => {
    const at = (branchId: string) =>
      ctxOf(
        { [EDIT]: 'department' },
        {
          branchId: null,
          keyReach: { [EDIT]: { branchIds: [], departments: [{ id: 'dep', branchId }] } },
        },
      );
    expect(fleetEditsFully(at(HOME), EDIT, HOME)).toBe(true);
    expect(fleetEditsFully(at(A), EDIT, HOME)).toBe(false);
  });

  it('section and own reach no branch: no', () => {
    expect(fleetEditsFully(ctxOf({ [EDIT]: 'section' }, { branchId: HOME }), EDIT, HOME)).toBe(
      false,
    );
    expect(fleetEditsFully(ctxOf({ [EDIT]: 'own' }, { branchId: HOME }), EDIT, HOME)).toBe(false);
  });

  it('no full-edit branch: nobody below organization scope', () => {
    expect(fleetEditsFully(ctxOf({ [EDIT]: 'branch' }, { branchId: HOME }), EDIT, null)).toBe(
      false,
    );
  });

  it('asks the key it is given, never another key the caller holds', () => {
    const ctx = ctxOf(
      { [EDIT]: 'branch', [MANAGE]: 'organization' },
      { keyReach: { [EDIT]: { branchIds: [A], departments: [] } } },
    );
    expect(fleetEditsFully(ctx, EDIT, HOME)).toBe(false);
    expect(fleetEditsFully(ctx, MANAGE, HOME)).toBe(true);
  });
});

describe('fleetHomeBranchId — the full-edit branch, by name, active only', () => {
  it('reads the setting and matches either language', async () => {
    expect(await fleetHomeBranchId()).toBe(HOME);
    expect(settings.resolve).toHaveBeenCalledWith(FleetSettingKeys.FullEditBranchName, {
      userId: null,
      branchId: null,
    });
    expect(branches.findByName).toHaveBeenCalledWith({ ar: 'المهندسين', en: 'المهندسين' });
  });

  it('an inactive branch, or a name nothing matches (deleted rows are not found): none', async () => {
    homeIs({ _id: HOME, status: 'inactive' });
    expect(await fleetHomeBranchId()).toBeNull();
    homeIs(null);
    expect(await fleetHomeBranchId()).toBeNull();
  });
});

describe('fleetEditsFullyNow and the rights the browser reads', () => {
  it('asks for the branch only when the grant needs it, and once per request', async () => {
    expect(await fleetEditsFullyNow(ctxOf({ [EDIT]: 'organization' }), EDIT)).toBe(true);
    expect(await fleetEditsFullyNow(ctxOf({}), EDIT)).toBe(false);
    expect(branches.findByName).not.toHaveBeenCalled();
    const ctx = ctxOf({ [EDIT]: 'branch', [MANAGE]: 'branch' }, { branchId: HOME });
    expect(await fleetEditsFullyNow(ctx, EDIT)).toBe(true);
    expect(await fleetEditsFullyNow(ctx, MANAGE)).toBe(true);
    expect(branches.findByName).toHaveBeenCalledTimes(1);
  });

  it('answers every full-edit key, false where it is not held', async () => {
    const ctx = ctxOf({ [EDIT]: 'branch', [MANAGE]: 'organization' }, { branchId: A });
    expect(await fleetFullEditRights(ctx)).toEqual({
      full: {
        'fleetVehicle.create': false,
        'fleetVehicle.edit': false,
        'fleetVehicle.changeStatus': false,
        'fleetVehicle.delete': false,
        'fleetDriver.manage': true,
      },
    });
  });
});

describe('fleetFullEditOnly — the route guard', () => {
  const run = async (ctx: AuthContext | null): Promise<unknown> => {
    const guard = fleetFullEditOnly(EDIT);
    const req = ctx === null ? {} : { authContext: ctx };
    return new Promise((resolve) => {
      guard(req as never, {} as never, (error?: unknown) => {
        resolve(error);
      });
    });
  };

  it('names its key, for the route census', () => {
    expect(fleetFullEditOnly(EDIT).fleetFullEdit).toEqual({ keys: [EDIT] });
  });

  it('lets a full writer through', async () => {
    expect(await run(ctxOf({ [EDIT]: 'branch' }, { branchId: HOME }))).toBeUndefined();
    expect(await run(ctxOf({ [EDIT]: 'organization' }))).toBeUndefined();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('refuses a restricted writer with 403 and the denial row', async () => {
    const ctx = ctxOf({ [EDIT]: 'branch' }, { branchId: A });
    expect(await run(ctx)).toBeInstanceOf(ForbiddenError);
    expect(audit.record).toHaveBeenCalledWith({
      entityRef: { moduleId: 'platform', entityType: 'user', entityId: ctx.userId },
      action: 'permissionDenied',
      changes: [{ field: 'permission', old: null, new: `${EDIT}@fullEdit` }],
    });
  });

  it('refuses everyone below organization scope when the setting names no active branch', async () => {
    homeIs(null);
    expect(await run(ctxOf({ [EDIT]: 'branch' }, { branchId: HOME }))).toBeInstanceOf(
      ForbiddenError,
    );
    expect(await run(ctxOf({ [EDIT]: 'organization' }))).toBeUndefined();
  });

  it('with no caller: unauthenticated; a failed look-up is passed on, never a pass', async () => {
    expect(await run(null)).toBeInstanceOf(UnauthenticatedError);
    settings.resolve.mockRejectedValueOnce(new Error('cache down'));
    const error = await run(ctxOf({ [EDIT]: 'branch' }, { branchId: HOME }));
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(ForbiddenError);
  });
});
