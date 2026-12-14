// Who covers whom, and who manages a task (design §5.2) — pure, over the caller's context and the
// task as stored.
//
// THE SCOPE HERE IS THE ONE THE KEY IS HELD AT (`scopeOf`), never the command bar's narrowing: an
// organization-wide assigner who narrowed the board to one branch still covers every branch, so
// the picker, the assignee check and `assignCovers` give one answer. `creatorScope` records the held
// scope too.
//
// A missing unit on either side never matches — the fail-closed direction `orgScopeMatch` takes.
import {
  DATA_SCOPE_RANK,
  IT_EMPLOYEE_TASK_ASSIGN,
  type DataScope,
  type ItEmployeeTaskCreatorScope,
} from '@ecms/contracts';
import {
  hasPermission,
  keyCoversUnit,
  scopeOf,
  scopeSelector,
  type AuthContext,
  type ScopeSelector,
} from '../../../shared/types';

/** Where one assignee sat when assigned — ids as strings, null where they had no unit. */
export interface AssigneePlacement {
  branchId: string | null;
  departmentId: string | null;
  sectionId: string | null;
}

/** What `managesTask` reads of a task. */
export interface ManagedTaskFacts {
  createdBy: string | null;
  creatorScope: ItEmployeeTaskCreatorScope;
  assignees: readonly (AssigneePlacement & { userId: string })[];
}

const idOrNull = (id: unknown): string | null =>
  id === null || id === undefined ? null : String(id);

/** The facts `managesTask` reads, from a task as stored (ObjectIds or strings). */
export const managedFacts = (task: {
  createdBy: unknown;
  creatorScope: ItEmployeeTaskCreatorScope;
  assignees: readonly {
    userId: unknown;
    branchId: unknown;
    departmentId: unknown;
    sectionId: unknown;
  }[];
}): ManagedTaskFacts => ({
  createdBy: idOrNull(task.createdBy),
  creatorScope: task.creatorScope,
  assignees: task.assignees.map((assignee) => ({
    userId: String(assignee.userId),
    branchId: idOrNull(assignee.branchId),
    departmentId: idOrNull(assignee.departmentId),
    sectionId: idOrNull(assignee.sectionId),
  })),
});

/** The assign key's HELD scope, or undefined when the caller does not hold it. */
export const heldAssignScope = (ctx: AuthContext): DataScope | undefined =>
  scopeOf(ctx, IT_EMPLOYEE_TASK_ASSIGN);

/**
 * The selector for the assign key at its held scope — the command bar's branch left out, so an
 * organization-wide holder is never narrowed to one branch here (and a branch or department reach
 * is never narrowed to one of its branches).
 */
export const heldAssignSelector = (ctx: AuthContext): ScopeSelector =>
  scopeSelector({ ...ctx, activeBranchId: null }, IT_EMPLOYEE_TASK_ASSIGN);

/**
 * The creator scope a new task records: the held assign scope. Undefined at `own` (or without the
 * key), which covers nobody — a create there is refused before this is asked.
 */
export const creatorScopeOf = (ctx: AuthContext): ItEmployeeTaskCreatorScope | undefined => {
  const held = heldAssignScope(ctx);
  return held === undefined || held === 'own' ? undefined : held;
};

/**
 * Does the caller's assign key reach this assignee's stored placement?
 *
 *   `section` — the holder's section and the assignee's are both set and equal (`keyCoversUnit`
 *               answers false for `section`, which is why this case is spelled out);
 *   `department`, `branch`, `organization` — `keyCoversUnit` with the assignee's branch AND
 *               department, the function behind `keyReachesBranch`;
 *   `own`     — never;
 *   an assignee with no branch is covered only at `organization`.
 */
export const assignCovers = (ctx: AuthContext, assignee: AssigneePlacement): boolean => {
  const held = heldAssignScope(ctx);
  if (held === undefined || held === 'own') return false;
  if (assignee.branchId === null) return held === 'organization';
  if (held === 'section') {
    return (
      ctx.sectionId !== null && assignee.sectionId !== null && ctx.sectionId === assignee.sectionId
    );
  }
  return keyCoversUnit(ctx, IT_EMPLOYEE_TASK_ASSIGN, assignee.branchId, assignee.departmentId);
};

/** Whether the caller is one of the task's current assignees. */
export const isAssigneeOf = (
  ctx: AuthContext,
  task: Pick<ManagedTaskFacts, 'assignees'>,
): boolean => task.assignees.some((assignee) => assignee.userId === ctx.userId);

/**
 * A reader manages a task when they hold the assign key and are its creator — even when they gave
 * it to themselves too (§14: the one who gives a task confirms it) — or, not being one of its
 * assignees, hold the key at `creatorScope` or wider with `assignCovers` true for EVERY assignee.
 * So a department manager stands in for a section head who is away, a section head never takes over
 * a task their department manager gave, and an assignee never stands in on a task they work on.
 */
export const managesTask = (ctx: AuthContext, task: ManagedTaskFacts): boolean => {
  if (!hasPermission(ctx, IT_EMPLOYEE_TASK_ASSIGN)) return false;
  if (task.createdBy !== null && task.createdBy === ctx.userId) return true;
  if (isAssigneeOf(ctx, task)) return false;
  const held = heldAssignScope(ctx);
  if (held === undefined || held === 'own') return false;
  if (DATA_SCOPE_RANK[held] < DATA_SCOPE_RANK[task.creatorScope]) return false;
  return (
    task.assignees.length > 0 && task.assignees.every((assignee) => assignCovers(ctx, assignee))
  );
};
