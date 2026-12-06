// The ATM crew board's branch (docs/12-planning/atm-crew-board.md §8.5, App. B.6, R-2, DA-2, DA-23):
//   · «لا تعتمد على إدخال branchId من الـfrontend كحقيقة أمنية» — the branches a caller may read are
//     decided here from his grants (`own` reads nothing), a linked source offered as its target
//     only; a sent source id resolves to its target BEFORE the reach check;
//   · plan = the shared write rule `keyReachesBranch(ctx, 'atmCrew.plan', b)` on the resolved branch:
//     a department-scoped planner placed in A, and a delegate holding department copies in A, are
//     refused A (a copy is not the whole branch), unlike the CIT board's compatibility rule.
// `branchService.options()` and the stored links are mocked; the rest of atm-context.ts is real.
// Every id is invented.
import { type OrgUnitOptionDto } from '@ecms/contracts';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { ForbiddenError, ValidationError } from '../../../shared/errors';
import { type AuthContext, type UnitReach } from '../../../shared/types';

const A = '64f100000000000000000001';
const B = '64f100000000000000000002';
const L = '64f100000000000000000003'; // works as A
const DEPT_A = '64f1000000000000000000d1';

const branch = (id: string, code: string): OrgUnitOptionDto => ({
  id,
  code,
  name: { ar: `فرع ${code}`, en: `Branch ${code}` },
  parentId: null,
  catalogId: null,
});

vi.mock('../../../platform/organization', () => ({
  branchService: {
    options: vi.fn(async () => [branch(A, '01'), branch(B, '02'), branch(L, '03')]),
  },
}));

const links = vi.hoisted(() => ({ map: new Map<string, string>() }));
vi.mock('../shared/atm-context', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  loadAtmBranchLinks: vi.fn(async () => links.map),
}));

const {
  atmCrewActiveBranches,
  atmCrewPlans,
  atmCrewReadableBranches,
  requireAtmCrewPlannable,
  requireAtmCrewReadable,
} = await import('./crew-branch');

const VIEW = 'atmCrew.view';
const PLAN = 'atmCrew.plan';

const context = (over: Partial<AuthContext>): AuthContext => ({
  userId: '64f1000000000000000000aa',
  sessionId: 's',
  branchId: A,
  departmentId: DEPT_A,
  sectionId: null,
  locale: 'ar',
  permissions: {},
  permissionVersion: 1,
  isPrivileged: false,
  ...over,
});
const reach = (over: Partial<UnitReach>): UnitReach => ({
  branchIds: [],
  departments: [],
  ...over,
});

beforeEach(() => {
  links.map = new Map([[L, A]]);
});

describe('atmCrewReadableBranches — App. B.6', () => {
  it('reads every active branch at organization scope, a linked source as its target only', async () => {
    const ctx = context({ branchId: null, permissions: { [VIEW]: 'organization' } });
    expect(await atmCrewReadableBranches(ctx)).toEqual([A, B]);
  });

  it('follows the top bar for an organization-wide reader', async () => {
    const ctx = context({ permissions: { [VIEW]: 'organization' }, activeBranchId: B });
    expect(await atmCrewReadableBranches(ctx)).toEqual([B]);
  });

  it('reads the home branch at branch scope, and the reach list when there is one', async () => {
    expect(await atmCrewReadableBranches(context({ permissions: { [VIEW]: 'branch' } }))).toEqual([
      A,
    ]);
    const delegated = context({
      branchId: B,
      permissions: { [VIEW]: 'branch' },
      reach: reach({ branchIds: [A, B] }),
      keyReach: { [VIEW]: reach({ branchIds: [A, B] }) },
    });
    expect(await atmCrewReadableBranches(delegated)).toEqual([A, B]);
  });

  it('reads nothing at `own` (R-2)', async () => {
    expect(await atmCrewReadableBranches(context({ permissions: { [VIEW]: 'own' } }))).toEqual([]);
  });

  it('reads nothing without the key', async () => {
    expect(await atmCrewReadableBranches(context({ permissions: {} }))).toEqual([]);
  });

  it('names the active branches, by code — the top bar’s own list', async () => {
    expect((await atmCrewActiveBranches()).map((b) => b.id)).toEqual([A, B, L]);
  });
});

describe('requireAtmCrewReadable — the branch resolved through the links, then the reach', () => {
  it('answers the branch, and a sent source id as its target', async () => {
    const ctx = context({ permissions: { [VIEW]: 'branch' } });
    expect((await requireAtmCrewReadable(ctx, A, 'query.branchId')).branchId).toBe(A);
    const resolved = await requireAtmCrewReadable(ctx, L, 'query.branchId');
    expect(resolved.branchId).toBe(A);
    expect(resolved.name).toEqual({ ar: 'فرع 01', en: 'Branch 01' });
    // An id sent in capitals is the same branch.
    expect((await requireAtmCrewReadable(ctx, L.toUpperCase(), 'query.branchId')).branchId).toBe(A);
  });

  it('refuses a branch outside the reach 400 OUT_OF_REACH, under the field it came in', async () => {
    const ctx = context({ permissions: { [VIEW]: 'branch' } });
    const refused = await requireAtmCrewReadable(ctx, B, 'body.branchId').catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(ValidationError);
    expect((refused as ValidationError).details).toEqual([
      expect.objectContaining({ field: 'body.branchId', code: 'OUT_OF_REACH' }),
    ]);
  });

  it('refuses every branch to an own-scoped reader', async () => {
    const ctx = context({ permissions: { [VIEW]: 'own' } });
    await expect(requireAtmCrewReadable(ctx, A, 'query.branchId')).rejects.toBeInstanceOf(
      ValidationError,
    );
  });
});

describe('the plan rule — keyReachesBranch on the resolved branch (R-2, DA-23)', () => {
  it('plans a branch the key reaches whole, and its linked source resolved to it', async () => {
    const ctx = context({ permissions: { [VIEW]: 'branch', [PLAN]: 'branch' } });
    expect(atmCrewPlans(ctx, A)).toBe(true);
    expect((await requireAtmCrewPlannable(ctx, L)).branchId).toBe(A);
  });

  it('refuses a department-scoped planner placed in A, with no reach list (403)', async () => {
    const ctx = context({ permissions: { [VIEW]: 'branch', [PLAN]: 'department' } });
    expect(atmCrewPlans(ctx, A)).toBe(false);
    await expect(requireAtmCrewPlannable(ctx, A)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('refuses a delegate holding a department copy in A — a copy is not the whole branch', async () => {
    const copies = reach({ departments: [{ id: DEPT_A, branchId: A }] });
    const ctx = context({
      branchId: B,
      permissions: { [VIEW]: 'department', [PLAN]: 'department' },
      reach: copies,
      keyReach: { [VIEW]: copies, [PLAN]: copies },
    });
    expect(atmCrewPlans(ctx, A)).toBe(false);
    expect(atmCrewPlans(ctx, B)).toBe(false);
  });

  it('reads before it plans: outside the read reach is 400, not 403', async () => {
    const ctx = context({ permissions: { [VIEW]: 'branch', [PLAN]: 'organization' } });
    const refused = await requireAtmCrewPlannable(ctx, B).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(ValidationError);
    expect((refused as ValidationError).details?.[0]).toMatchObject({
      field: 'body.branchId',
      code: 'OUT_OF_REACH',
    });
  });

  it('refuses a viewer who does not hold the plan key (403)', async () => {
    const ctx = context({ permissions: { [VIEW]: 'organization' } });
    expect(atmCrewPlans(ctx, A)).toBe(false);
    await expect(requireAtmCrewPlannable(ctx, A)).rejects.toBeInstanceOf(ForbiddenError);
  });
});
