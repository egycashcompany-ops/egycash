// `branchChoices` — what a one-branch page offers (docs/12-planning/atm-crew-board.md §7.1, §19, B.2):
// the branches the module says are readable, each with the page's own plan rule asked of it, and
// where the page opens. Pure: the readable list and the plan rule are passed in, as the crew boards
// pass them (CIT: `cashCrewPlansInBranch`; ATM: `keyReachesBranch` on `atmCrew.plan`).
//
// The default (§19, the owner 2026-12-06: «انا عاوز يجيب على طول على حسب الفرع بتاعه مش لما يختار»)
// is the top bar's branch when it is offered, else the caller's own HR branch when it is offered,
// else the FIRST offered branch in the order given (the order «الفرع» lists them) — never none while
// one is offered. It supersedes re-run Z3 (no home step, several and no top bar → none).
import { describe, expect, it, vi } from 'vitest';
import { type AuthContext } from '../types';
import { branchChoices } from './branch-scope';

// Invented ids, one per branch.
const BRANCH_A = '64c000000000000000000001';
const BRANCH_B = '64c000000000000000000002';
const BRANCH_C = '64c000000000000000000003';

const context = (over: Partial<AuthContext>): AuthContext => ({
  userId: '64c0000000000000000000aa',
  sessionId: 's',
  branchId: BRANCH_A,
  departmentId: null,
  sectionId: null,
  locale: 'ar',
  permissions: {},
  permissionVersion: 1,
  isPrivileged: false,
  ...over,
});

const everywhere = () => true;

describe('branchChoices — the default branch', () => {
  it('opens on the top bar branch when it is offered, before the home branch', () => {
    const ctx = context({ branchId: BRANCH_A, activeBranchId: BRANCH_B });
    expect(branchChoices(ctx, [BRANCH_A, BRANCH_B, BRANCH_C], everywhere).defaultBranchId).toBe(
      BRANCH_B,
    );
  });

  it('a top bar branch that is not offered: opens on the home branch when it is offered', () => {
    const ctx = context({ branchId: BRANCH_B, activeBranchId: BRANCH_C });
    expect(branchChoices(ctx, [BRANCH_A, BRANCH_B], everywhere).defaultBranchId).toBe(BRANCH_B);
  });

  it('no top bar branch: opens on the home branch when it is offered, not on the first', () => {
    for (const ctx of [
      context({ branchId: BRANCH_C }),
      context({ branchId: BRANCH_C, activeBranchId: null }),
    ]) {
      expect(branchChoices(ctx, [BRANCH_A, BRANCH_B, BRANCH_C], everywhere).defaultBranchId).toBe(
        BRANCH_C,
      );
    }
  });

  it('the home branch not offered: opens on the first offered, in the order given', () => {
    const ctx = context({ branchId: BRANCH_A, activeBranchId: null });
    expect(branchChoices(ctx, [BRANCH_C, BRANCH_B], everywhere).defaultBranchId).toBe(BRANCH_C);
    const topBarElsewhere = context({ branchId: BRANCH_A, activeBranchId: BRANCH_A });
    expect(branchChoices(topBarElsewhere, [BRANCH_B, BRANCH_C], everywhere).defaultBranchId).toBe(
      BRANCH_B,
    );
  });

  it('a caller placed nowhere: opens on the first offered', () => {
    const ctx = context({ branchId: null, activeBranchId: null });
    expect(branchChoices(ctx, [BRANCH_B, BRANCH_A], everywhere).defaultBranchId).toBe(BRANCH_B);
  });

  it('one branch offered: opens on it, whatever the top bar and the home branch say', () => {
    expect(branchChoices(context({}), [BRANCH_B], everywhere).defaultBranchId).toBe(BRANCH_B);
    const ctx = context({ branchId: BRANCH_A, activeBranchId: BRANCH_C });
    expect(branchChoices(ctx, [BRANCH_B], everywhere).defaultBranchId).toBe(BRANCH_B);
  });

  it('nothing offered: opens on nothing', () => {
    const ctx = context({ branchId: BRANCH_A, activeBranchId: BRANCH_A });
    expect(branchChoices(ctx, [], everywhere).defaultBranchId).toBeNull();
  });

  it('an organization-wide caller reading every active branch opens on his home, else the first', () => {
    const every = [BRANCH_A, BRANCH_B, BRANCH_C];
    const org = { permissions: { 'operationsCrew.view': 'organization' as const } };
    const placedInB = context({ ...org, branchId: BRANCH_B, activeBranchId: null });
    expect(branchChoices(placedInB, every, everywhere).defaultBranchId).toBe(BRANCH_B);
    const placedNowhere = context({ ...org, branchId: null, activeBranchId: null });
    expect(branchChoices(placedNowhere, every, everywhere).defaultBranchId).toBe(BRANCH_A);
  });
});

describe('branchChoices — the branches offered', () => {
  it('offers the readable branches in the order given, each with the plan rule asked of it', () => {
    const canPlan = vi.fn((branchId: string) => branchId === BRANCH_B);
    const choices = branchChoices(context({}), [BRANCH_C, BRANCH_A, BRANCH_B], canPlan);
    expect(choices.branches).toEqual([
      { id: BRANCH_C, canPlan: false },
      { id: BRANCH_A, canPlan: false },
      { id: BRANCH_B, canPlan: true },
    ]);
    expect(canPlan.mock.calls.map(([id]) => id)).toEqual([BRANCH_C, BRANCH_A, BRANCH_B]);
  });

  it('asks the plan rule nothing about the default: a read-only branch can still be the default', () => {
    const choices = branchChoices(context({ activeBranchId: BRANCH_A }), [BRANCH_A], () => false);
    expect(choices).toEqual({
      branches: [{ id: BRANCH_A, canPlan: false }],
      defaultBranchId: BRANCH_A,
    });
  });

  it('offers nothing and opens on nothing when nothing is readable', () => {
    const canPlan = vi.fn(everywhere);
    const ctx = context({ activeBranchId: BRANCH_A });
    expect(branchChoices(ctx, [], canPlan)).toEqual({ branches: [], defaultBranchId: null });
    expect(canPlan).not.toHaveBeenCalled();
  });
});
