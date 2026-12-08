// Who may be given a task (design §5.2), read through the platform's user service and never through
// HR — the placement on the login is the one every caller's scope is built from, and the HR
// directory's listing has no section (and its one read that has it also carries the national ID).
//
//   • the PICKER (`GET /people`) — active employee logins the caller's assign key reaches at its
//     HELD scope, without the caller: names and employee codes only. Empty at `own`, without a
//     read: `own` over users would be the accounts the caller created.
//   • CHOOSING ASSIGNEES (create and edit) — the same read with the ids asked for, then five steps
//     in order: `own` covers nobody (403 OUT_OF_SCOPE, no read); the caller among them (422
//     SELF_ASSIGN); an id the read did not return is outside the key's reach (403 OUT_OF_SCOPE); a
//     person who is not an active employee login (422 NOT_ASSIGNABLE); a person without
//     `itEmployeeTask.view` — the accounts the HR-only confinement restricts to HR — (422
//     NOT_ASSIGNABLE). That last check reads each person's effective permissions, at most twenty
//     reads, through RBAC's own cache.
import { Types } from 'mongoose';
import {
  ErrorCodes,
  IT_EMPLOYEE_TASK_VIEW,
  ListUsersQuerySchema,
  type ItEmployeeTaskPersonDto,
  type ListItEmployeeTaskPeopleQuery,
  type LocalizedString,
  type Paginated,
} from '@ecms/contracts';
import { rbacService } from '../../../platform/rbac';
import { userService, type UserDoc } from '../../../platform/users';
import { BusinessRuleError } from '../../../shared/errors';
import { type AuthContext, type ScopeSelector } from '../../../shared/types';
import { heldAssignScope, heldAssignSelector } from './employee-task-coverage';
import { type ItEmployeeTaskAssigneeSub } from './employee-task.model';
import { forbidden } from './employee-task-rules';

const fullName = (first: string, last: string): string => `${first} ${last}`.trim();

/** A login's name in both languages, as its profile holds it. */
export const nameOfUser = (user: Pick<UserDoc, 'profile'>): LocalizedString => ({
  ar: fullName(user.profile.firstName.ar, user.profile.lastName.ar),
  en: fullName(user.profile.firstName.en, user.profile.lastName.en),
});

/** Who is acting, in both languages — the identity the request carries; empty for a synthetic one. */
export const actorNamesOf = (ctx: AuthContext): LocalizedString => ({
  ar: ctx.identity?.displayName.ar ?? '',
  en: ctx.identity?.displayName.en ?? '',
});

export const toItEmployeeTaskPersonDto = (user: UserDoc): ItEmployeeTaskPersonDto => ({
  userId: String(user._id),
  name: nameOfUser(user),
  code: user.username,
});

/** An active employee login: linked to an employee, and active. */
const isEmployeeLogin = (user: Pick<UserDoc, 'employeeId' | 'status'>): boolean =>
  user.employeeId !== null && user.status === 'active';

const coversNobody = (ctx: AuthContext): boolean => {
  const held = heldAssignScope(ctx);
  return held === undefined || held === 'own';
};

/** The names the reads below resolve, company-wide: the ids were decided by the task already. */
const everywhere = (userId: string): ScopeSelector => ({
  scope: 'organization',
  userId,
  branchId: null,
  departmentId: null,
  sectionId: null,
});

/** The picker: one page of the active employee logins the caller's assign key reaches. */
export const pickItEmployeeTaskPeople = async (
  ctx: AuthContext,
  query: ListItEmployeeTaskPeopleQuery,
): Promise<Paginated<ItEmployeeTaskPersonDto>> => {
  if (coversNobody(ctx)) {
    return {
      items: [],
      meta: { page: query.page, pageSize: query.pageSize, totalItems: 0, totalPages: 1 },
    };
  }
  const page = await userService.list(
    ListUsersQuerySchema.parse({
      page: query.page,
      pageSize: query.pageSize,
      status: 'active',
      kind: 'employee',
      ...(query.search === undefined || query.search === '' ? {} : { search: query.search }),
    }),
    heldAssignSelector(ctx),
    undefined,
    [ctx.userId],
  );
  return { items: page.items.map(toItEmployeeTaskPersonDto), meta: page.meta };
};

/** One assignee as stored: their name, code and placement copied from the login now. */
const toAssignee = (user: UserDoc): ItEmployeeTaskAssigneeSub => ({
  userId: user._id,
  name: nameOfUser(user),
  code: user.username,
  branchId: user.organization.branchId,
  departmentId: user.organization.departmentId,
  sectionId: user.organization.sectionId,
  step: 'pending',
  note: null,
  stepAt: null,
});

/**
 * The five-step classification of the people being added, in the order of §5.2. Answers them in
 * the order asked, each starting at «لم تُستلم بعد».
 */
export const chooseItEmployeeTaskAssignees = async (
  ctx: AuthContext,
  userIds: readonly string[],
): Promise<ItEmployeeTaskAssigneeSub[]> => {
  if (userIds.length === 0) return [];
  // 1. `own` covers nobody — and the read is not run.
  if (coversNobody(ctx)) {
    throw forbidden(
      'IT_EMPLOYEE_TASK_OUT_OF_SCOPE',
      'the assign key at this scope covers nobody; it gives tasks from section scope up',
    );
  }
  // 2. Nobody gives a task to themselves.
  if (userIds.includes(ctx.userId)) {
    throw new BusinessRuleError(
      'a task is given to the people under you, never to yourself',
      ErrorCodes.IT_EMPLOYEE_TASK_SELF_ASSIGN,
    );
  }
  const ids = [...new Set(userIds)].filter((id) => Types.ObjectId.isValid(id));
  const page = await userService.list(
    ListUsersQuerySchema.parse({ page: 1, pageSize: Math.max(1, ids.length) }),
    heldAssignSelector(ctx),
    ids,
  );
  const found = new Map(page.items.map((user) => [String(user._id), user]));
  // 3. Outside the key's reach (or no such account): the read did not return them.
  if (userIds.some((id) => !found.has(id))) {
    throw forbidden(
      'IT_EMPLOYEE_TASK_OUT_OF_SCOPE',
      'a person named is outside the reach of your assign key',
    );
  }
  const people = userIds.map((id) => found.get(id) as UserDoc);
  // 4. Only an active employee login can be given a task.
  if (people.some((user) => !isEmployeeLogin(user))) {
    throw new BusinessRuleError(
      'a task is given to an active employee login only',
      ErrorCodes.IT_EMPLOYEE_TASK_NOT_ASSIGNABLE,
    );
  }
  // 5. …who can open it: the view key, which every employee login holds through self-service and
  //    an account confined to HR does not.
  for (const user of people) {
    const effective = await rbacService.getEffectivePermissions(
      String(user._id),
      user.security.permissionVersion,
    );
    if (!Object.hasOwn(effective.permissions, IT_EMPLOYEE_TASK_VIEW)) {
      throw new BusinessRuleError(
        'this person cannot open employee tasks, so a task cannot be given to them',
        ErrorCodes.IT_EMPLOYEE_TASK_NOT_ASSIGNABLE,
      );
    }
  }
  return people.map(toAssignee);
};

/** Whether each login is still active — «الحساب موقوف» marks one that is not. */
export const loginActivity = async (
  ctx: AuthContext,
  userIds: readonly string[],
): Promise<Map<string, boolean>> => {
  const ids = [...new Set(userIds)].filter((id) => Types.ObjectId.isValid(id));
  if (ids.length === 0) return new Map();
  const page = await userService.list(
    ListUsersQuerySchema.parse({ page: 1, pageSize: Math.max(1, ids.length) }),
    everywhere(ctx.userId),
    ids,
  );
  return new Map(page.items.map((user) => [String(user._id), user.status === 'active']));
};
