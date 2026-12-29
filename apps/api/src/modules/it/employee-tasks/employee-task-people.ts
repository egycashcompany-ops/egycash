// Who may be given a task (design §5.2, §13.1), read through the platform's user service and never
// through HR — the placement on the login is the one every caller's scope is built from, and the HR
// directory's listing has no section (and its one read that has it also carries the national ID).
//
//   • IT STAFF (§13.1) — only they are given tasks: the current employees (HR status other than
//     «exited») of the departments chosen in «فنيو الدعم الفني» (`it.technicianDepartmentIds`), the
//     list the help desk's technician picker and ticket guard read. Membership is the HR employee
//     record's department, not the login's own placement: the departments' people are read once
//     through the platform directory, and a login counts when its employee (`employeeId`, the
//     link's authority) is among them. Nobody is IT staff while no department is chosen.
//   • the PICKER (`GET /people`) — the active employee logins of IT staff the caller's assign key
//     reaches at its HELD scope, the caller among them when it reaches their own placement (§14: a
//     creator may give a task to themselves; from `section` up a key reaches it, unless it is held
//     for, or narrowed to, other units only): names and employee codes only, one user read per page
//     with the IT staff's employees as a filter. Only the creator adds themselves by an edit
//     (`planAssignees`). `configured: false` and nobody while no department is chosen; empty at
//     `own`, without a user read: `own` over users would be the accounts the caller created.
//   • CHOOSING ASSIGNEES (create, and an edit's additions — people already on a task are not asked
//     again) — the same user read with the ids asked for, then five steps in order: `own` covers
//     nobody (403 OUT_OF_SCOPE, no read); an id the read did not return is outside the key's reach
//     (403 OUT_OF_SCOPE); a person who is not an active employee login (422 NOT_ASSIGNABLE); a
//     person who is not IT staff (422 NOT_IT_STAFF); a person without `itEmployeeTask.view` — the
//     accounts the HR-only confinement restricts to HR — (422 NOT_ASSIGNABLE). That last check
//     reads each person's effective permissions, at most twenty reads, through RBAC's own cache.
import { Types } from 'mongoose';
import {
  ErrorCodes,
  IT_EMPLOYEE_TASK_VIEW,
  ItSettingKeys,
  ListUsersQuerySchema,
  type ItEmployeeTaskPeoplePageDto,
  type ItEmployeeTaskPersonDto,
  type ListItEmployeeTaskPeopleQuery,
  type LocalizedString,
  type Paginated,
} from '@ecms/contracts';
import { listDirectoryEmployeesByDepartment } from '../../../platform/directory';
import { rbacService } from '../../../platform/rbac';
import { settingsService } from '../../../platform/settings';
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

/** IT staff, as employee ids — and whether any department is chosen at all (§13.1). */
interface ItStaff {
  configured: boolean;
  employeeIds: string[];
}

/** «فنيو الدعم الفني» — one company-wide list, the one the help desk reads too. */
const itDepartmentIds = (): Promise<string[]> =>
  settingsService.resolve<string[]>(ItSettingKeys.TechnicianDepartmentIds, {
    userId: null,
    branchId: null,
  });

/**
 * Who works in IT today (§13.1): the current employees of the departments chosen in «إدارات
 * الفنيين», in ONE directory read — the departments' people, which the org chart bounds. The
 * directory answers the employed only (HR status other than «exited»), as the help desk's ticket
 * guard counts them. Nobody while none is chosen.
 */
const itStaff = async (): Promise<ItStaff> => {
  const departmentIds = await itDepartmentIds();
  if (departmentIds.length === 0) return { configured: false, employeeIds: [] };
  const people = await listDirectoryEmployeesByDepartment(departmentIds);
  return { configured: true, employeeIds: people.map((employee) => employee.employeeId) };
};

/** How many employees one read of their logins asks about — the list's largest page. */
const LOGINS_PER_READ = 100;

/**
 * The logins of IT staff, of any account status — who holds the page's key as IT staff
 * (`employee-task-grants.ts`). A company-wide SYSTEM read: ids only, and nobody is shown them.
 */
export const itStaffLogins = async (): Promise<string[]> => {
  const { employeeIds } = await itStaff();
  const logins: string[] = [];
  for (let at = 0; at < employeeIds.length; at += LOGINS_PER_READ) {
    const page = await userService.list(
      ListUsersQuerySchema.parse({ page: 1, pageSize: LOGINS_PER_READ }),
      everywhere(''),
      undefined,
      undefined,
      employeeIds.slice(at, at + LOGINS_PER_READ),
    );
    logins.push(...page.items.map((user) => String(user._id)));
  }
  return logins;
};

/**
 * The picker's read: one page of the active employee logins of `staff` the caller's assign key
 * reaches at its held scope, without the caller — narrowed to `userIds` when given.
 */
const readPickable = (
  ctx: AuthContext,
  staff: ItStaff,
  page: { page: number; pageSize: number; search?: string | undefined },
  userIds?: readonly string[],
): Promise<Paginated<UserDoc>> =>
  userService.list(
    ListUsersQuerySchema.parse({
      page: page.page,
      pageSize: page.pageSize,
      status: 'active',
      kind: 'employee',
      ...(page.search === undefined || page.search === '' ? {} : { search: page.search }),
    }),
    heldAssignSelector(ctx),
    userIds,
    [],
    staff.employeeIds,
  );

/**
 * The picker: one page of the IT staff the caller's assign key reaches, as active employee logins.
 * `configured: false`, with nobody, while no department is chosen in «فنيو الدعم الفني».
 */
export const pickItEmployeeTaskPeople = async (
  ctx: AuthContext,
  query: ListItEmployeeTaskPeopleQuery,
): Promise<ItEmployeeTaskPeoplePageDto> => {
  const nobody = (configured: boolean): ItEmployeeTaskPeoplePageDto => ({
    configured,
    items: [],
    meta: { page: query.page, pageSize: query.pageSize, totalItems: 0, totalPages: 1 },
  });
  if (coversNobody(ctx)) return nobody((await itDepartmentIds()).length > 0);
  const staff = await itStaff();
  if (!staff.configured) return nobody(false);
  const page = await readPickable(ctx, staff, query);
  return { configured: true, items: page.items.map(toItEmployeeTaskPersonDto), meta: page.meta };
};

/**
 * Whether the picker would offer this caller the person behind `userId` (§13.1): inside the assign
 * key's reach, IT staff, an active employee login — the caller too (§14). One directory read and one
 * user read of at most one row — the picker's own read, so the two never disagree.
 */
export const pickerOffers = async (ctx: AuthContext, userId: string): Promise<boolean> => {
  if (coversNobody(ctx) || !Types.ObjectId.isValid(userId)) return false;
  const staff = await itStaff();
  if (staff.employeeIds.length === 0) return false;
  const page = await readPickable(ctx, staff, { page: 1, pageSize: 1 }, [userId]);
  return page.items.length === 1;
};

/** The employee behind a login (`employeeId`, the link's authority), or null. */
export const employeeIdOfLogin = async (userId: string): Promise<string | null> => {
  const user = await userService.findByIdSystem(userId);
  return user === null || user.employeeId === null ? null : String(user.employeeId);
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
 * The six-step classification of the people being added, in the order of §5.2 and §13.1. Answers
 * them in the order asked, each starting at «لم تُستلم بعد».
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
  // The caller may be among them (§14): a creator gives a task to themselves under the same rules
  // as anyone else — within their own reach, an active employee login, IT staff, the view key.
  const ids = [...new Set(userIds)].filter((id) => Types.ObjectId.isValid(id));
  const page = await userService.list(
    ListUsersQuerySchema.parse({ page: 1, pageSize: Math.max(1, ids.length) }),
    heldAssignSelector(ctx),
    ids,
  );
  const found = new Map(page.items.map((user) => [String(user._id), user]));
  // 2. Outside the key's reach (or no such account): the read did not return them.
  if (userIds.some((id) => !found.has(id))) {
    throw forbidden(
      'IT_EMPLOYEE_TASK_OUT_OF_SCOPE',
      'a person named is outside the reach of your assign key',
    );
  }
  const people = userIds.map((id) => found.get(id) as UserDoc);
  // 3. Only an active employee login can be given a task.
  if (people.some((user) => !isEmployeeLogin(user))) {
    throw new BusinessRuleError(
      'a task is given to an active employee login only',
      ErrorCodes.IT_EMPLOYEE_TASK_NOT_ASSIGNABLE,
    );
  }
  // 4. …who works in IT today (§13.1): an employee of a department chosen in «فنيو الدعم الفني», not
  //    exited. Nobody is while none is chosen.
  //    The refusal names each person refused (their user id, in `details`), so the page can say
  //    who — a list can lose someone between the pick and the press.
  const staff = new Set((await itStaff()).employeeIds);
  const notStaff = people.filter(
    (user) => user.employeeId === null || !staff.has(String(user.employeeId)),
  );
  if (notStaff.length > 0) {
    throw new BusinessRuleError(
      'a task is given to IT staff only: a current employee of a department chosen in “Help desk technicians” (help desk settings)',
      ErrorCodes.IT_EMPLOYEE_TASK_NOT_IT_STAFF,
      notStaff.map((user) => ({
        field: 'assigneeUserIds',
        code: ErrorCodes.IT_EMPLOYEE_TASK_NOT_IT_STAFF,
        message: String(user._id),
      })),
    );
  }
  // 5. …who can open it: the view key, which IT staff hold through the module's own role (§15) and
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
