// Who may be named an officer, or a direct manager in a group's filter: the company's people who
// sign in (design E-4). Read through the platform's user service — a login is a platform record —
// and published as the four facts of `StatusOfficerPersonDto`; nothing about a person is stored on
// a group but their account id.
//
//   • the PICKER — active employee logins, for the text typed: a group never newly names a
//     suspended login, a portal account or a system account, nor the login of an employee who is
//     suspended or has left (a suspension can keep the login, `disableLogin: false`);
//   • the NAMES — the people a page of groups lists, in one read, whatever their status now: an
//     officer whose login was suspended since still shows, marked as such;
//   • the SERVING CHECK (`servingUserIds`, `isServingEmployeeLogin`) — who may act as an officer
//     now, asked again on every officer request (design §4.2).
import {
  ListUsersQuerySchema,
  type EmployeeStatus,
  type ListStatusOfficerPeopleQuery,
  type Paginated,
  type StatusOfficerPersonDto,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { userService, type UserDoc } from '../../../../platform/users';
import { type ScopeSelector } from '../../../../shared/types';
import { employeeRepository } from '../../employee-management/employees';

/** The people reads are company-wide: an officer is not limited to the editor's branch. */
const everywhere = (userId: string): ScopeSelector => ({
  scope: 'organization',
  userId,
  branchId: null,
  departmentId: null,
  sectionId: null,
});

const fullName = (first: string, last: string): string => `${first} ${last}`.trim();

export const toStatusOfficerPerson = (user: UserDoc): StatusOfficerPersonDto => ({
  userId: String(user._id),
  name: {
    ar: fullName(user.profile.firstName.ar, user.profile.lastName.ar),
    en: fullName(user.profile.firstName.en, user.profile.lastName.en),
  },
  username: user.username,
  isActive: user.status === 'active',
});

/** The user list takes at most this many ids a page; longer lists are read in pieces. */
const CHUNK = 100;

/**
 * An employee at work, or on leave from it (design E-4). Not `EMPLOYED_STATUSES`, which counts a
 * suspended employee as employed: a suspension may keep the login, and the person still must not
 * settle anybody's days.
 */
const SERVING: ReadonlySet<EmployeeStatus> = new Set<EmployeeStatus>([
  'probation',
  'active',
  'onLeave',
]);

/** Of `users`, those linked to an employee whose file says they are serving now. */
const serving = async (users: readonly UserDoc[]): Promise<UserDoc[]> => {
  const linked = users.flatMap((user) =>
    user.employeeId === null ? [] : [String(user.employeeId)],
  );
  if (linked.length === 0) return [];
  const facts = await employeeRepository.findFactsByIdsSystem(linked);
  const ok = new Set(facts.filter((row) => SERVING.has(row.status)).map((row) => String(row._id)));
  return users.filter((user) => user.employeeId !== null && ok.has(String(user.employeeId)));
};

class StatusOfficerPeopleService {
  /**
   * The picker: one page of active employee logins matching the text typed, less those whose
   * employee is suspended or gone — so a page can hold fewer rows than its size.
   */
  async picker(
    query: ListStatusOfficerPeopleQuery,
    callerId: string,
  ): Promise<Paginated<StatusOfficerPersonDto>> {
    const page = await userService.list(
      ListUsersQuerySchema.parse({
        page: query.page,
        pageSize: query.pageSize,
        status: 'active',
        kind: 'employee',
        ...(query.search === undefined || query.search === '' ? {} : { search: query.search }),
      }),
      everywhere(callerId),
    );
    return { items: (await serving(page.items)).map(toStatusOfficerPerson), meta: page.meta };
  }

  /**
   * The people `userIds` name, by id. With `activeEmployeesOnly` the answer holds only the ids
   * that are active employee logins of serving employees NOW — what a save checks its officers
   * against.
   */
  async byIds(
    userIds: readonly string[],
    callerId: string,
    filters: { activeEmployeesOnly?: boolean } = {},
  ): Promise<Map<string, StatusOfficerPersonDto>> {
    const wanted = [...new Set(userIds.map((id) => id.toLowerCase()))];
    const found = new Map<string, StatusOfficerPersonDto>();
    for (let start = 0; start < wanted.length; start += CHUNK) {
      const slice = wanted.slice(start, start + CHUNK);
      const page = await userService.list(
        ListUsersQuerySchema.parse({
          page: 1,
          pageSize: CHUNK,
          ...(filters.activeEmployeesOnly === true ? { status: 'active', kind: 'employee' } : {}),
        }),
        everywhere(callerId),
        slice,
      );
      const users = filters.activeEmployeesOnly === true ? await serving(page.items) : page.items;
      for (const user of users) {
        found.set(String(user._id).toLowerCase(), toStatusOfficerPerson(user));
      }
    }
    return found;
  }
}

export const statusOfficerPeopleService = new StatusOfficerPeopleService();

/**
 * Of `userIds`, the ones that are serving employee logins NOW (§0): an active account linked to an
 * employee on probation, at work or on leave. The one rule the grant sync, every officer request
 * and the morning reminder ask, so a suspended officer whose login was kept is refused by all
 * three alike. The ids come back lower-case, as `byIds` keys them.
 */
export const servingUserIds = async (userIds: readonly string[]): Promise<Set<string>> => {
  const valid = userIds.filter((id) => Types.ObjectId.isValid(id));
  const [first] = valid;
  if (first === undefined) return new Set();
  // The reads are organization-wide, where the scope's user is never consulted: the first id
  // stands in for a caller, as nobody is asking on anybody's behalf.
  const found = await statusOfficerPeopleService.byIds(valid, first, { activeEmployeesOnly: true });
  return new Set(found.keys());
};

/** The single form of `servingUserIds`: may this login act as an officer right now? */
export const isServingEmployeeLogin = async (userId: string): Promise<boolean> =>
  (await servingUserIds([userId])).has(userId.toLowerCase());
