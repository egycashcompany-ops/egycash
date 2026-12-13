// Who may be named an officer, or a direct manager in a group's filter: the company's people who
// sign in (design E-4). Read through the platform's user service — a login is a platform record —
// and published as the four facts of `StatusOfficerPersonDto`; nothing about a person is stored on
// a group but their account id.
//
//   • the PICKER — active employee logins, for the text typed: a group never newly names a
//     suspended login, a portal account or a system account;
//   • the NAMES — the people a page of groups lists, in one read, whatever their status now: an
//     officer whose login was suspended since still shows, marked as such.
import {
  ListUsersQuerySchema,
  type ListStatusOfficerPeopleQuery,
  type Paginated,
  type StatusOfficerPersonDto,
} from '@ecms/contracts';
import { userService, type UserDoc } from '../../../../platform/users';
import { type ScopeSelector } from '../../../../shared/types';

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

class StatusOfficerPeopleService {
  /** The picker: one page of active employee logins matching the text typed. */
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
    return { items: page.items.map(toStatusOfficerPerson), meta: page.meta };
  }

  /**
   * The people `userIds` name, by id. With `activeEmployeesOnly` the answer holds only the ids
   * that are active employee logins NOW — what a save checks its officers against.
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
      for (const user of page.items) {
        found.set(String(user._id).toLowerCase(), toStatusOfficerPerson(user));
      }
    }
    return found;
  }
}

export const statusOfficerPeopleService = new StatusOfficerPeopleService();
