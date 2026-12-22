// Where a document's creator works (P2 plan §4.2; design §7.5): the one rule both creates share —
// P2.2 wrote it for the purchase request, and P3.2 moved it here, its cases with it, for the RFQ.
// Which problem, in which order; each document words its own refusal in its own rules' spec.
import { describe, expect, it } from 'vitest';
import { placementProblem } from './placement';

const BRANCH = '64a0000000000000000000b1';
const OTHER_BRANCH = '64a0000000000000000000b2';

const employee = (
  over: Partial<{ status: 'active' | 'exited'; branchId: string | null }> = {},
) => ({
  status: 'active' as const,
  branchId: BRANCH,
  ...over,
});

describe('where a creator’s document is filed', () => {
  it('an employee placed in their department copy’s branch has a place', () => {
    expect(
      placementProblem({ employee: employee(), department: { branchId: BRANCH, open: true } }),
    ).toBeNull();
  });

  it('a login that names no employee: noEmployee', () => {
    expect(placementProblem({ employee: null, department: null })).toBe('noEmployee');
  });

  it('an employee with no branch, or no department: unplaced', () => {
    for (const facts of [
      { employee: employee({ branchId: null }), department: { branchId: BRANCH, open: true } },
      { employee: employee(), department: null },
    ]) {
      expect(placementProblem(facts)).toBe('unplaced');
    }
  });

  it('a closed copy, or a copy in a closed branch, is no department to file on: unplaced, before exited and placementMismatch (the owner’s answer of 2026-11-29)', () => {
    for (const facts of [
      { employee: employee(), department: { branchId: BRANCH, open: false } },
      { employee: employee({ status: 'exited' }), department: { branchId: BRANCH, open: false } },
      { employee: employee(), department: { branchId: OTHER_BRANCH, open: false } },
    ]) {
      expect(placementProblem(facts)).toBe('unplaced');
    }
  });

  it('an employee who has left: exited', () => {
    expect(
      placementProblem({
        employee: employee({ status: 'exited' }),
        department: { branchId: BRANCH, open: true },
      }),
    ).toBe('exited');
  });

  it('an employee whose branch is not their copy’s: placementMismatch', () => {
    expect(
      placementProblem({
        employee: employee(),
        department: { branchId: OTHER_BRANCH, open: true },
      }),
    ).toBe('placementMismatch');
  });
});
