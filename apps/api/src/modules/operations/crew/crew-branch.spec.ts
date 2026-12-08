// The CIT crew board's branch rule (docs/12-planning/atm-crew-board.md §7.1, R-2, DC-1–DC-6;
// App. B.1, B.4):
//   · `cashCrewPlansInBranch` — CIT's plan rule, pure over a synthetic `AuthContext`: the whole
//     branch; or a delegated department copy in it; or a finer grant with no reach list, at home.
//   · `crewReadableBranches` — which branches the board may be read for (DC-3), through the active
//     branches (`branchService.options()`, mocked).
//   · `resolvePlanBranch` — a save that names no branch (a tab opened before the deploy) is filed
//     under the caller's one plannable branch, else 400 `OPERATIONS_CREW_BRANCH_REQUIRED` in the
//     caller's language (DC-1).
// Every id is invented.
import { ErrorCodes, type DataScope, type OrgUnitOptionDto } from '@ecms/contracts';
import { describe, expect, it, vi } from 'vitest';
import { AppError, ForbiddenError, ValidationError } from '../../../shared/errors';
import { type AuthContext, type UnitReach } from '../../../shared/types';

const A = '64f000000000000000000001';
const B = '64f000000000000000000002';
const C = '64f000000000000000000003';
const CLOSED = '64f000000000000000000009';
const DEPT_A = '64f0000000000000000000d1';
const DEPT_B = '64f0000000000000000000d2';

const branch = (id: string, code: string): OrgUnitOptionDto => ({
  id,
  code,
  name: { ar: `فرع ${code}`, en: `Branch ${code}` },
  parentId: null,
  catalogId: null,
});

vi.mock('../../../platform/organization', () => ({
  branchService: {
    // The active branches, by code — CLOSED is not among them.
    options: vi.fn(async () => [branch(A, '01'), branch(B, '02'), branch(C, '03')]),
  },
}));

const {
  cashCrewPlansInBranch,
  crewActiveBranches,
  crewReadableBranches,
  requireCrewPlannable,
  requireCrewReadable,
  resolvePlanBranch,
  seesUnattributed,
} = await import('./crew-branch');

const VIEW = 'operationsCrew.view';
const PLAN = 'operationsCrew.plan';

const context = (over: Partial<AuthContext>): AuthContext => ({
  userId: '64f0000000000000000000aa',
  sessionId: 's',
  branchId: A,
  departmentId: DEPT_A,
  sectionId: null,
  locale: 'en',
  permissions: {},
  permissionVersion: 1,
  isPrivileged: false,
  ...over,
});
/** One key held at one scope, with an optional per-key reach. */
const holding = (
  key: string,
  scope: DataScope,
  reach?: UnitReach,
  over: Partial<AuthContext> = {},
): AuthContext =>
  context({
    permissions: { [key]: scope },
    keyReach: reach === undefined ? {} : { [key]: reach },
    ...over,
  });
const both = (scope: DataScope, reach?: UnitReach, over: Partial<AuthContext> = {}) =>
  context({
    permissions: { [VIEW]: scope, [PLAN]: scope },
    keyReach: reach === undefined ? {} : { [VIEW]: reach, [PLAN]: reach },
    ...over,
  });
const NO_REACH: UnitReach = { branchIds: [], departments: [] };

describe('cashCrewPlansInBranch — CIT’s plan rule (R-2)', () => {
  it('plans any branch with an organization-wide grant', () => {
    const ctx = holding(PLAN, 'organization', undefined, { branchId: null });
    expect([A, B, C].map((id) => cashCrewPlansInBranch(ctx, id))).toEqual([true, true, true]);
  });

  it('plans the whole branch a branch grant reaches, and no other', () => {
    const home = holding(PLAN, 'branch');
    expect(cashCrewPlansInBranch(home, A)).toBe(true);
    expect(cashCrewPlansInBranch(home, B)).toBe(false);
    // A branch grant reaching A, held by somebody placed in B: A, never B.
    const away = holding(PLAN, 'branch', { branchIds: [A], departments: [] }, { branchId: B });
    expect(cashCrewPlansInBranch(away, A)).toBe(true);
    expect(cashCrewPlansInBranch(away, B)).toBe(false);
  });

  it('a delegate holding department copies in A and B plans A and B, never C', () => {
    const ctx = holding(PLAN, 'department', {
      branchIds: [],
      departments: [
        { id: DEPT_A, branchId: A },
        { id: DEPT_B, branchId: B },
      ],
    });
    expect([A, B, C].map((id) => cashCrewPlansInBranch(ctx, id))).toEqual([true, true, false]);
  });

  it('a department, section or own grant with no reach list plans its holder’s home branch only', () => {
    for (const scope of ['department', 'section', 'own'] as const) {
      const ctx = holding(PLAN, scope, NO_REACH);
      expect(cashCrewPlansInBranch(ctx, A), scope).toBe(true);
      expect(cashCrewPlansInBranch(ctx, B), scope).toBe(false);
      // Placed nowhere, it plans nothing.
      expect(cashCrewPlansInBranch(holding(PLAN, scope, NO_REACH, { branchId: null }), A)).toBe(
        false,
      );
    }
  });

  it('plans nothing without the key — even on a synthetic context whose union reach names A', () => {
    expect(cashCrewPlansInBranch(context({}), A)).toBe(false);
    const union = context({
      permissions: { [VIEW]: 'branch' },
      reach: { branchIds: [A], departments: [] },
    });
    expect(cashCrewPlansInBranch(union, A)).toBe(false);
  });
});

describe('crewReadableBranches — the branches the board may be read for (DC-3)', () => {
  it('organization → every active branch, or the top bar’s one', async () => {
    expect(await crewReadableBranches(holding(VIEW, 'organization'))).toEqual([A, B, C]);
    expect(
      await crewReadableBranches(holding(VIEW, 'organization', undefined, { activeBranchId: B })),
    ).toEqual([B]);
  });

  it('branch → home, or the reach list in code order', async () => {
    expect(await crewReadableBranches(holding(VIEW, 'branch'))).toEqual([A]);
    expect(
      await crewReadableBranches(holding(VIEW, 'branch', { branchIds: [C, A], departments: [] })),
    ).toEqual([A, C]);
  });

  it('department → home when home-only, the copies’ branches when delegated', async () => {
    expect(await crewReadableBranches(holding(VIEW, 'department'))).toEqual([A]);
    expect(
      await crewReadableBranches(
        holding(VIEW, 'department', {
          branchIds: [],
          departments: [
            { id: DEPT_A, branchId: A },
            { id: DEPT_B, branchId: B },
          ],
        }),
      ),
    ).toEqual([A, B]);
  });

  it('section → home; own → home (X-3)', async () => {
    expect(await crewReadableBranches(holding(VIEW, 'section'))).toEqual([A]);
    expect(await crewReadableBranches(holding(VIEW, 'own'))).toEqual([A]);
  });

  it('own placed in an inactive branch, or placed nowhere → none', async () => {
    expect(
      await crewReadableBranches(holding(VIEW, 'own', undefined, { branchId: CLOSED })),
    ).toEqual([]);
    expect(await crewReadableBranches(holding(VIEW, 'own', undefined, { branchId: null }))).toEqual(
      [],
    );
  });

  it('a home branch that is no longer active is not offered', async () => {
    expect(
      await crewReadableBranches(holding(VIEW, 'branch', undefined, { branchId: CLOSED })),
    ).toEqual([]);
  });

  it('names the active branches as the top bar does', async () => {
    expect(await crewActiveBranches()).toEqual([
      { id: A, name: { ar: 'فرع 01', en: 'Branch 01' } },
      { id: B, name: { ar: 'فرع 02', en: 'Branch 02' } },
      { id: C, name: { ar: 'فرع 03', en: 'Branch 03' } },
    ]);
  });
});

describe('requireCrewReadable / requireCrewPlannable (DC-5)', () => {
  it('answers 400 OUT_OF_REACH, under the field the branch came in, outside read reach', async () => {
    const ctx = both('branch');
    await expect(requireCrewReadable(ctx, A, 'query.branchId')).resolves.toBeUndefined();
    const refused = await requireCrewReadable(ctx, B, 'query.branchId').catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(ValidationError);
    expect((refused as ValidationError).details).toEqual([
      expect.objectContaining({ field: 'query.branchId', code: 'OUT_OF_REACH' }),
    ]);
    const body = await requireCrewPlannable(ctx, B).catch((e: unknown) => e);
    expect((body as ValidationError).details?.[0]).toMatchObject({
      field: 'body.branchId',
      code: 'OUT_OF_REACH',
    });
  });

  it('answers 403 where the branch is readable but not plannable', async () => {
    const viewer = holding(VIEW, 'branch');
    expect(await requireCrewPlannable(viewer, A).catch((e: unknown) => e)).toBeInstanceOf(
      ForbiddenError,
    );
    await expect(requireCrewPlannable(both('branch'), A)).resolves.toBeUndefined();
  });

  it('sees the unattributed rows only with an organization-wide view grant (DC-6)', () => {
    expect(seesUnattributed(holding(VIEW, 'organization'))).toBe(true);
    expect(seesUnattributed(holding(VIEW, 'branch'))).toBe(false);
    expect(seesUnattributed(context({}))).toBe(false);
  });
});

describe('resolvePlanBranch — a save that names no branch (DC-1)', () => {
  it('takes the branch the save sends', async () => {
    expect(await resolvePlanBranch(both('branch'), B)).toBe(B);
  });

  it('files it under the caller’s one plannable branch', async () => {
    expect(await resolvePlanBranch(both('branch'), undefined)).toBe(A);
    // A viewer of A and B who plans only A: still one plannable branch.
    const ctx = context({
      permissions: { [VIEW]: 'branch', [PLAN]: 'branch' },
      keyReach: { [VIEW]: { branchIds: [A, B], departments: [] } },
    });
    expect(await resolvePlanBranch(ctx, undefined)).toBe(A);
  });

  it('refuses 400 OPERATIONS_CREW_BRANCH_REQUIRED with none or several, in the caller’s language', async () => {
    const several = await resolvePlanBranch(both('organization'), undefined).catch(
      (e: unknown) => e,
    );
    expect(several).toBeInstanceOf(AppError);
    expect(several).toMatchObject({
      code: ErrorCodes.OPERATIONS_CREW_BRANCH_REQUIRED,
      httpStatus: 400,
      message: 'Refresh the page, choose the branch, then save again.',
    });
    expect((several as AppError).details?.[0]).toMatchObject({ field: 'body.branchId' });

    const none = await resolvePlanBranch(
      both('branch', undefined, { branchId: null, locale: 'ar' }),
      undefined,
    ).catch((e: unknown) => e);
    expect(none).toMatchObject({
      code: ErrorCodes.OPERATIONS_CREW_BRANCH_REQUIRED,
      httpStatus: 400,
      message: 'حدّث الصفحة واختر الفرع، ثم احفظ مرة أخرى.',
    });
  });
});
