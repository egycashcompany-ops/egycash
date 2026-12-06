// `branchChoices` — what a one-branch page offers (docs/12-planning/atm-crew-board.md §7.1, B.2):
// the branches the module says are readable, each with the page's own plan rule asked of it, and
// where the page opens. Pure: the readable list and the plan rule are passed in, as the crew boards
// pass them (CIT: `cashCrewPlansInBranch`; ATM: `keyReachesBranch` on `atmCrew.plan`).
//
// The default follows `resolveWorkBranch`'s order — the top bar's branch when it is offered, else
// the only one, else none — with NO home step: an organization-wide caller placed in a branch is
// asked to choose, as on settlements and the map (re-run Z3).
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
  it('opens on the top bar branch when it is offered', () => {
    const ctx = context({ activeBranchId: BRANCH_B });
    expect(branchChoices(ctx, [BRANCH_A, BRANCH_B, BRANCH_C], everywhere).defaultBranchId).toBe(
      BRANCH_B,
    );
  });

  it('ignores a top bar branch that is not offered, and opens on the only one', () => {
    const ctx = context({ activeBranchId: BRANCH_C });
    expect(branchChoices(ctx, [BRANCH_A], everywhere).defaultBranchId).toBe(BRANCH_A);
  });

  it('opens on the only readable branch when the top bar names none', () => {
    expect(branchChoices(context({}), [BRANCH_B], everywhere).defaultBranchId).toBe(BRANCH_B);
    expect(
      branchChoices(context({ activeBranchId: null }), [BRANCH_B], everywhere).defaultBranchId,
    ).toBe(BRANCH_B);
  });

  it('opens on nothing when several are readable and the top bar names none', () => {
    expect(branchChoices(context({}), [BRANCH_A, BRANCH_B], everywhere).defaultBranchId).toBeNull();
  });

  it('never defaults to the home branch: a caller placed in A, reading A and B, chooses', () => {
    const ctx = context({ branchId: BRANCH_A, activeBranchId: null });
    const choices = branchChoices(ctx, [BRANCH_A, BRANCH_B], everywhere);
    expect(choices.defaultBranchId).toBeNull();
  });

  it('opens on a top bar branch other than home when it is offered', () => {
    const ctx = context({ branchId: BRANCH_A, activeBranchId: BRANCH_B });
    expect(branchChoices(ctx, [BRANCH_A, BRANCH_B], everywhere).defaultBranchId).toBe(BRANCH_B);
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
