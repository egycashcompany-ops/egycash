// `userService.list`'s `employeeIds` narrowing — the logins linked to these employees, by the link's
// authority (`user.employeeId`, ADR-017). IT's employee tasks offer only the IT staff through it
// (it-employee-tasks design §13.1); the integration spec covers that end to end, and this pins the
// filter the repository is handed, including the two edges a picker never sends.
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ListUsersQuerySchema } from '@ecms/contracts';
import { type ScopeSelector } from '../../shared/types';

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
}));

vi.mock('./user.repository', () => ({
  userRepository: {
    list: mocks.list,
    searchFilter: (search: string) => ({ $or: [{ username: search }] }),
  },
}));

const { userService } = await import('./user.service');

const ORG: ScopeSelector = {
  scope: 'organization',
  userId: '64b000000000000000000009',
  branchId: null,
  departmentId: null,
  sectionId: null,
};
const A = '64b000000000000000000001';
const B = '64b000000000000000000002';

/** The filter the repository was asked with. */
const filterOf = (): Record<string, unknown> =>
  (mocks.list.mock.calls[0]?.[0] as { filter: Record<string, unknown> }).filter;

describe('userService.list — only the logins of these employees', () => {
  beforeEach(() => {
    mocks.list.mockReset();
    mocks.list.mockResolvedValue({
      items: [],
      meta: { page: 1, pageSize: 25, totalItems: 0, totalPages: 1 },
    });
  });

  it('narrows to the employees named, which an employee login is', async () => {
    await userService.list(
      ListUsersQuerySchema.parse({ kind: 'employee', status: 'active' }),
      ORG,
      undefined,
      undefined,
      [A, B],
    );
    expect(filterOf()).toEqual({
      status: 'active',
      employeeId: { $in: [new Types.ObjectId(A), new Types.ObjectId(B)] },
    });
  });

  it('an empty list narrows to nobody; an id that is not one is dropped', async () => {
    await userService.list(ListUsersQuerySchema.parse({}), ORG, undefined, undefined, [
      'not-an-id',
    ]);
    expect(filterOf()).toEqual({ employeeId: { $in: [] } });
  });

  it('beside `kind: system` (no employee at all) it answers nobody', async () => {
    await userService.list(
      ListUsersQuerySchema.parse({ kind: 'system' }),
      ORG,
      undefined,
      undefined,
      [A],
    );
    expect(filterOf()).toEqual({ employeeId: { $in: [] }, externalSubject: null });
  });

  it('left out, nothing changes', async () => {
    await userService.list(ListUsersQuerySchema.parse({ kind: 'employee' }), ORG);
    expect(filterOf()).toEqual({ employeeId: { $ne: null } });
  });
});
