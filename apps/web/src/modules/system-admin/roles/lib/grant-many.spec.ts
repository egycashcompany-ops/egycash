import { describe, expect, it } from 'vitest';
import { grantToEach, missingPlacementFor } from './grant-many';

const describeError = (error: unknown): string =>
  error instanceof Error ? error.message : 'unknown';

describe('granting a role to many accounts, one grant at a time', () => {
  it('grants to every account, in order, one call at a time', async () => {
    const calls: string[] = [];
    let inFlight = 0;
    let most = 0;
    const result = await grantToEach(
      [{ userId: 'a' }, { userId: 'b' }, { userId: 'c' }],
      async (userId) => {
        inFlight += 1;
        most = Math.max(most, inFlight);
        await Promise.resolve();
        calls.push(userId);
        inFlight -= 1;
      },
      describeError,
    );
    expect(calls).toEqual(['a', 'b', 'c']);
    expect(most).toBe(1);
    expect(result).toEqual({ granted: ['a', 'b', 'c'], refused: [] });
  });

  it('reports each refusal with its reason and carries on with the rest', async () => {
    const result = await grantToEach(
      [{ userId: 'a' }, { userId: 'no-branch' }, { userId: 'c' }],
      (userId) =>
        userId === 'no-branch'
          ? Promise.reject(
              new Error('A branch-scoped assignment requires the user to have a branch'),
            )
          : Promise.resolve(),
      describeError,
    );
    expect(result.granted).toEqual(['a', 'c']);
    expect(result.refused).toEqual([
      {
        userId: 'no-branch',
        reason: 'A branch-scoped assignment requires the user to have a branch',
      },
    ]);
  });

  it('grants to an account picked twice only once', async () => {
    const calls: string[] = [];
    const result = await grantToEach(
      [{ userId: 'a' }, { userId: 'a' }, { userId: 'b' }],
      async (userId) => {
        calls.push(userId);
      },
      describeError,
    );
    expect(calls).toEqual(['a', 'b']);
    expect(result.granted).toEqual(['a', 'b']);
  });

  it('tells the screen how far it has got after every account, refused ones included', async () => {
    const progress: string[] = [];
    await grantToEach(
      [{ userId: 'a' }, { userId: 'b' }],
      (userId) => (userId === 'a' ? Promise.reject(new Error('no')) : Promise.resolve()),
      describeError,
      (done, total) => progress.push(`${String(done)}/${String(total)}`),
    );
    expect(progress).toEqual(['1/2', '2/2']);
  });

  it('does nothing for an empty selection', async () => {
    let called = false;
    const result = await grantToEach(
      [],
      async () => {
        called = true;
      },
      describeError,
    );
    expect(called).toBe(false);
    expect(result).toEqual({ granted: [], refused: [] });
  });
});

describe('which accounts a scope cannot reach, before anything is sent', () => {
  const placed = { branchId: 'b1', departmentId: 'd1', sectionId: 's1' };
  const nowhere = { branchId: null, departmentId: null, sectionId: null };

  it('needs nothing for the own and organization scopes', () => {
    expect(missingPlacementFor(nowhere, 'own', false)).toBeNull();
    expect(missingPlacementFor(nowhere, 'organization', false)).toBeNull();
  });

  it('needs the account’s own unit for branch, department and section', () => {
    expect(missingPlacementFor(nowhere, 'branch', false)).toBe('branchId');
    expect(missingPlacementFor(nowhere, 'department', false)).toBe('departmentId');
    expect(missingPlacementFor(nowhere, 'section', false)).toBe('sectionId');
    expect(missingPlacementFor(placed, 'branch', false)).toBeNull();
    expect(missingPlacementFor(placed, 'section', false)).toBeNull();
  });

  it('needs no home department once the company-wide department is named', () => {
    expect(missingPlacementFor(nowhere, 'department', true)).toBeNull();
    // Naming a department changes nothing for the other scopes.
    expect(missingPlacementFor(nowhere, 'branch', true)).toBe('branchId');
  });
});
