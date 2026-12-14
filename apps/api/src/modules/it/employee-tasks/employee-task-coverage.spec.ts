// Who covers whom, and who manages a task (design §5.2) — every held scope, the fail-closed nulls,
// the stand-in rule, never an assignee, and the command bar never narrowing the held scope.
import { describe, expect, it } from 'vitest';
import { type DataScope, type ItEmployeeTaskCreatorScope } from '@ecms/contracts';
import { type AuthContext } from '../../../shared/types';
import {
  assignCovers,
  creatorScopeOf,
  heldAssignSelector,
  managedFacts,
  managesTask,
  type AssigneePlacement,
} from './employee-task-coverage';

const B1 = '64b000000000000000000001';
const B2 = '64b000000000000000000002';
const D1 = '64d000000000000000000001';
const D2 = '64d000000000000000000002';
const S1 = '64e000000000000000000001';
const S2 = '64e000000000000000000002';
const ME = '64a000000000000000000001';
const CREATOR = '64a000000000000000000002';
const WORKER = '64a000000000000000000003';
const OTHER = '64a000000000000000000004';

/** A caller placed in B1 › D1 › S1, holding the assign key at `scope`. */
const ctxAt = (scope: DataScope | undefined, over: Partial<AuthContext> = {}): AuthContext => ({
  userId: ME,
  sessionId: 'spec',
  branchId: B1,
  departmentId: D1,
  sectionId: S1,
  locale: 'en',
  permissions: scope === undefined ? {} : { 'itEmployeeTask.assign': scope },
  permissionVersion: 1,
  isPrivileged: false,
  ...over,
});

const at = (
  branchId: string | null,
  departmentId: string | null,
  sectionId: string | null,
): AssigneePlacement => ({ branchId, departmentId, sectionId });

const task = (
  creatorScope: ItEmployeeTaskCreatorScope,
  assignees: (AssigneePlacement & { userId: string })[],
  createdBy: string = CREATOR,
) => managedFacts({ createdBy, creatorScope, assignees });

describe('assignCovers — every held scope', () => {
  it('own covers nobody, and neither does a caller without the key', () => {
    expect(assignCovers(ctxAt('own'), at(B1, D1, S1))).toBe(false);
    expect(assignCovers(ctxAt(undefined), at(B1, D1, S1))).toBe(false);
  });

  it('section covers the holder’s own section and nothing else', () => {
    expect(assignCovers(ctxAt('section'), at(B1, D1, S1))).toBe(true);
    expect(assignCovers(ctxAt('section'), at(B1, D1, S2))).toBe(false);
  });

  it('department covers the holder’s department, in any of its sections', () => {
    expect(assignCovers(ctxAt('department'), at(B1, D1, S2))).toBe(true);
    expect(assignCovers(ctxAt('department'), at(B1, D1, null))).toBe(true);
    expect(assignCovers(ctxAt('department'), at(B1, D2, null))).toBe(false);
  });

  it('branch covers the holder’s branch, every department in it', () => {
    expect(assignCovers(ctxAt('branch'), at(B1, D2, null))).toBe(true);
    expect(assignCovers(ctxAt('branch'), at(B2, D2, null))).toBe(false);
  });

  it('organization covers everyone, placed anywhere or nowhere', () => {
    expect(assignCovers(ctxAt('organization'), at(B2, D2, S2))).toBe(true);
    expect(assignCovers(ctxAt('organization'), at(null, null, null))).toBe(true);
  });

  it('a department reach covers its listed copies, a branch reach its whole branches', () => {
    const reached = ctxAt('department', {
      keyReach: {
        'itEmployeeTask.assign': { branchIds: [], departments: [{ id: D2, branchId: B2 }] },
      },
    });
    expect(assignCovers(reached, at(B2, D2, null))).toBe(true);
    // The reach replaces home: the home department is covered only when the reach lists it.
    expect(assignCovers(reached, at(B1, D1, null))).toBe(false);
    const branches = ctxAt('branch', {
      keyReach: { 'itEmployeeTask.assign': { branchIds: [B1, B2], departments: [] } },
    });
    expect(assignCovers(branches, at(B2, D2, null))).toBe(true);
  });
});

describe('assignCovers — a missing unit on either side never matches', () => {
  it('a section holder placed in no section covers nobody, not the unsectioned', () => {
    expect(assignCovers(ctxAt('section', { sectionId: null }), at(B1, D1, null))).toBe(false);
    expect(assignCovers(ctxAt('section', { sectionId: null }), at(B1, D1, S1))).toBe(false);
  });

  it('an assignee with no section is covered by no section holder', () => {
    expect(assignCovers(ctxAt('section'), at(B1, D1, null))).toBe(false);
  });

  it('a department holder placed in no department covers nobody', () => {
    expect(assignCovers(ctxAt('department', { departmentId: null }), at(B1, null, null))).toBe(
      false,
    );
    expect(assignCovers(ctxAt('department', { departmentId: null }), at(B1, D1, null))).toBe(false);
  });

  it('an assignee with no department is covered by no department holder', () => {
    expect(assignCovers(ctxAt('department'), at(B1, null, null))).toBe(false);
  });

  it('a branch holder placed in no branch covers nobody', () => {
    expect(assignCovers(ctxAt('branch', { branchId: null }), at(B1, D1, S1))).toBe(false);
  });

  it('an assignee with no branch is covered only at organization', () => {
    for (const scope of ['section', 'department', 'branch'] as const) {
      expect(assignCovers(ctxAt(scope), at(null, D1, S1)), scope).toBe(false);
    }
    expect(assignCovers(ctxAt('department'), at(null, D1, null))).toBe(false);
    expect(assignCovers(ctxAt('branch'), at(null, null, null))).toBe(false);
    expect(assignCovers(ctxAt('organization'), at(null, null, null))).toBe(true);
  });
});

describe('the held scope — the command bar never narrows it', () => {
  it('an organization holder narrowed to one branch still covers another branch', () => {
    const narrowed = ctxAt('organization', { activeBranchId: B1 });
    expect(assignCovers(narrowed, at(B2, D2, null))).toBe(true);
    expect(heldAssignSelector(narrowed).scope).toBe('organization');
  });

  it('a multi-branch holder narrowed to one of them still lists both', () => {
    const narrowed = ctxAt('branch', {
      activeBranchId: B1,
      keyReach: { 'itEmployeeTask.assign': { branchIds: [B1, B2], departments: [] } },
    });
    expect(heldAssignSelector(narrowed).branchIds).toEqual([B1, B2]);
  });

  it('the creator scope is the held one, and there is none at own', () => {
    expect(creatorScopeOf(ctxAt('organization', { activeBranchId: B1 }))).toBe('organization');
    expect(creatorScopeOf(ctxAt('section'))).toBe('section');
    expect(creatorScopeOf(ctxAt('own'))).toBeUndefined();
    expect(creatorScopeOf(ctxAt(undefined))).toBeUndefined();
  });
});

describe('managesTask — the creator, or a stand-in at the creator’s level or wider', () => {
  const worker = { userId: WORKER, ...at(B1, D1, S1) };

  it('the creator manages their task while they hold the key', () => {
    const facts = task('section', [worker], ME);
    expect(managesTask(ctxAt('section'), facts)).toBe(true);
    // Narrowed since, even to `own`: still their task.
    expect(managesTask(ctxAt('own'), facts)).toBe(true);
    expect(managesTask(ctxAt(undefined), facts)).toBe(false);
  });

  it('a department holder stands in over a section head’s task in their department', () => {
    expect(managesTask(ctxAt('department'), task('section', [worker]))).toBe(true);
  });

  it('a section holder never takes over a task their department manager gave', () => {
    expect(managesTask(ctxAt('section'), task('department', [worker]))).toBe(false);
  });

  it('a stand-in must cover EVERY assignee', () => {
    const elsewhere = { userId: OTHER, ...at(B2, D2, null) };
    expect(managesTask(ctxAt('department'), task('section', [worker, elsewhere]))).toBe(false);
    expect(managesTask(ctxAt('organization'), task('section', [worker, elsewhere]))).toBe(true);
  });

  it('the same level is enough; a narrower one is not', () => {
    expect(managesTask(ctxAt('branch'), task('branch', [worker]))).toBe(true);
    expect(managesTask(ctxAt('department'), task('branch', [worker]))).toBe(false);
    expect(managesTask(ctxAt('own'), task('section', [worker]))).toBe(false);
  });

  it('an assignee never stands in on a task they work on, even its widest holder', () => {
    const me = { userId: ME, ...at(B1, D1, S1) };
    expect(managesTask(ctxAt('organization'), task('section', [me, worker]))).toBe(false);
  });

  it('the creator manages a task they also gave to themselves (§14), while they hold the key', () => {
    const me = { userId: ME, ...at(B1, D1, S1) };
    expect(managesTask(ctxAt('section'), task('section', [me], ME))).toBe(true);
    expect(managesTask(ctxAt('section'), task('section', [me, worker], ME))).toBe(true);
    expect(managesTask(ctxAt(undefined), task('section', [me], ME))).toBe(false);
  });

  it('a stand-in at organization manages a task whose assignee sits nowhere', () => {
    const nowhere = { userId: WORKER, ...at(null, null, null) };
    expect(managesTask(ctxAt('organization'), task('organization', [nowhere]))).toBe(true);
    expect(managesTask(ctxAt('branch'), task('section', [nowhere]))).toBe(false);
  });
});
