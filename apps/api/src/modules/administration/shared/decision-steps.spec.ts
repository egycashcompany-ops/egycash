import { beforeEach, describe, expect, it, vi } from 'vitest';
import { scopeSelector, type AuthContext, type ScopeSelector } from '../../../shared/types';
import { loadOnChain, tellNextRung, type ChainDoor, type NextRung } from './decision-steps';
import { APPROVAL_OVERRIDE } from './chain-acts';

const APPROVE = 'administrationMaterialRequest.approve';
type Status = 'draft' | 'pendingApproval' | 'approved';
interface Doc {
  status: Status;
  __v: number;
}
const WAITING: Doc = { status: 'pendingApproval', __v: 4 };

const holding = (permissions: AuthContext['permissions']): AuthContext => ({
  userId: 'user-1',
  sessionId: 'session-1',
  branchId: 'branch-1',
  departmentId: 'department-1',
  sectionId: null,
  locale: 'ar',
  permissions,
  permissionVersion: 1,
  isPrivileged: false,
});

const find = vi.fn<(id: string, scope: ScopeSelector) => Promise<Doc | null>>();
const door: ChainDoor<Status, Doc> = {
  name: 'material request',
  approve: APPROVE,
  pending: { draft: false, pendingApproval: true, approved: false },
  find: (id, scope) => find(id, scope),
};
const load = (ctx: AuthContext, version = 4) => loadOnChain(door, 'doc-1', { version }, ctx);

beforeEach(() => {
  find.mockReset();
});

describe('how whoever decides a document reaches it', () => {
  const BOTH = holding({ [APPROVE]: 'branch', [APPROVAL_OVERRIDE]: 'organization' });

  it('finds it under the approve key’s scope, and hands that scope on for the write', async () => {
    find.mockResolvedValue(WAITING);
    const { before, scope } = await load(BOTH);
    expect(before).toBe(WAITING);
    expect(find).toHaveBeenCalledTimes(1);
    expect(find).toHaveBeenCalledWith('doc-1', scope);
    expect(scope).toEqual(scopeSelector(BOTH, APPROVE));
    expect(scope).not.toEqual(scopeSelector(BOTH, APPROVAL_OVERRIDE));
  });

  it('asks the override’s scope only when the first found nothing, and hands on the one that found it', async () => {
    find.mockResolvedValueOnce(null).mockResolvedValueOnce(WAITING);
    const { scope } = await load(BOTH);
    expect(find).toHaveBeenCalledTimes(2);
    expect(find.mock.calls[1]?.[1]).toBe(scope);
    expect(find.mock.calls[0]?.[1]).not.toEqual(scope);
  });

  it('skips a key that the caller does not hold', async () => {
    find.mockResolvedValue(WAITING);
    await load(holding({ [APPROVAL_OVERRIDE]: 'organization' }));
    expect(find).toHaveBeenCalledTimes(1);
    await expect(load(holding({}))).rejects.toMatchObject({ httpStatus: 404 });
    expect(find).toHaveBeenCalledTimes(1);
  });

  it('is a 404 in the document’s own name when neither finds it', async () => {
    find.mockResolvedValue(null);
    await expect(load(BOTH)).rejects.toMatchObject({
      httpStatus: 404,
      message: 'material request not found',
    });
  });

  it('answers the status before the version: one that waits on nothing is 422, whatever was sent', async () => {
    find.mockResolvedValue({ status: 'approved', __v: 9 });
    await expect(load(BOTH)).rejects.toMatchObject({ httpStatus: 422 });
    find.mockResolvedValue(WAITING);
    await expect(load(BOTH, 3)).rejects.toMatchObject({ httpStatus: 409 });
  });
});

describe('who hears that a document waits on its next rung', () => {
  const doc = { approvalSteps: [] };
  const awaiting = vi.fn(() => Promise.resolve());
  const stuck = vi.fn<NextRung<typeof doc>['stuck']>(() => Promise.resolve());
  const tell = (approversOf: NextRung<typeof doc>['approversOf']) =>
    tellNextRung(doc, { approversOf, awaiting, stuck });

  beforeEach(() => {
    awaiting.mockClear();
    stuck.mockClear();
  });

  it('the rung’s approvers, and nobody else', async () => {
    await tell(() => Promise.resolve(['user-2', 'user-3']));
    expect(awaiting).toHaveBeenCalledWith(doc, ['user-2', 'user-3']);
    expect(stuck).not.toHaveBeenCalled();
  });

  it('with nobody left to decide it, those who may step in, under the first unsettled rung and the Cairo day', async () => {
    vi.useFakeTimers();
    try {
      // Half past midnight of the next day in Cairo.
      vi.setSystemTime(new Date('2027-01-04T22:30:00Z'));
      await tell(() => Promise.resolve([]));
    } finally {
      vi.useRealTimers();
    }
    expect(awaiting).not.toHaveBeenCalled();
    expect(stuck).toHaveBeenCalledWith(doc, { firstUnsettled: 0, cairoDay: '2027-01-05' });
  });

  it('nobody, when they could not be read or its department’s copy left the branch: that is not «nobody can»', async () => {
    await tell(() => Promise.reject(new Error('the directory did not answer')));
    await tell(() => Promise.resolve(null));
    expect(awaiting).not.toHaveBeenCalled();
    expect(stuck).not.toHaveBeenCalled();
  });
});
