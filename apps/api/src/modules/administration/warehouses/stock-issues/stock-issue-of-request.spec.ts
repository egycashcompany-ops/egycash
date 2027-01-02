// The issues of one request (P6 plan §4.1), over mocked reads: that the request is found first, by its own
// reader, and nothing is read of one that it does not find; that no key of issues is asked, and what is told
// all the same of an issue that the reader may not open; which key opens one, and over which branch; and one
// read of the names for any number of issues. Who finds the request is the requests' own, and how one issue
// is told `stock-issue-rules.spec.ts`'s.
import { type DataScope } from '@ecms/contracts';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NotFoundError } from '../../../../shared/errors';
import { type AuthContext } from '../../../../shared/types';

const mocks = vi.hoisted(() => ({ request: vi.fn(), standingOn: vi.fn(), names: vi.fn() }));
vi.mock('../material-requests/index', () => ({ materialRequestWithin: mocks.request }));
vi.mock('./stock-issue.repository', () => ({
  administrationStockIssueRepository: { standingOn: mocks.standingOn },
}));
vi.mock('../../../../platform/directory', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  directoryProfileService: { resolve: mocks.names },
}));

const { issuesOfRequest } = await import('./stock-issue-of-request');

const REQUESTS = 'administrationMaterialRequest.view';
const VIEW = 'administrationStockIssue.view';
const CREATE = 'administrationStockIssue.create';
const id = (hex: string) => new Types.ObjectId(hex);
const REQUEST = '64a0000000000000000000f1';
const [CAIRO, GIZA] = ['64a0000000000000000000b1', '64a0000000000000000000b2'];
const LINE = '64a0000000000000000000a1';
const [MONA, HALA] = ['64a000000000000000000012', '64a000000000000000000013'];
const [DRAFT, POSTED] = ['64a0000000000000000000d1', '64a0000000000000000000d2'];

const reader = (
  permissions: Record<string, DataScope> = {},
  over: Partial<AuthContext> = {},
): AuthContext => ({
  userId: '64a000000000000000000011',
  sessionId: 's',
  branchId: CAIRO,
  departmentId: null,
  sectionId: null,
  locale: 'ar',
  permissions: { [REQUESTS]: 'branch', ...permissions },
  permissionVersion: 1,
  isPrivileged: false,
  ...over,
});
const issue = (issueId: string, over: object = {}) => ({
  _id: id(issueId),
  number: null,
  status: 'draft',
  branchId: id(CAIRO),
  recipientName: 'هالة عادل',
  postedAt: null,
  createdBy: id(MONA),
  createdAt: new Date('2027-01-01T10:00:00.000Z'),
  lines: [{ mrLineId: id(LINE), qty: 3, returnedQty: 0 }],
  ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.request.mockResolvedValue({});
  mocks.standingOn.mockResolvedValue([
    issue(DRAFT),
    issue(POSTED, {
      number: 'ISS-2027-000001',
      status: 'posted',
      createdBy: id(HALA),
      postedAt: new Date('2027-01-02T10:00:00.000Z'),
    }),
  ]);
  mocks.names.mockResolvedValue(new Map([[MONA, { displayName: { ar: 'منى', en: 'Mona' } }]]));
});

describe('the issues of a request', () => {
  it('are of a request its reader finds: of another nothing is read', async () => {
    mocks.request.mockResolvedValue(null);
    const ctx = reader({ [VIEW]: 'organization' });
    await expect(issuesOfRequest(REQUEST, ctx)).rejects.toBeInstanceOf(NotFoundError);
    expect(mocks.request.mock.calls).toEqual([[REQUEST, ctx]]);
    expect(mocks.standingOn).not.toHaveBeenCalled();
  });

  it('are told to whoever holds no key of issues, in their order, their ids held back', async () => {
    const lines = [{ mrLineId: LINE, qty: 3, returnedQty: 0 }];
    expect(await issuesOfRequest(REQUEST, reader())).toEqual([
      {
        opens: false,
        id: null,
        number: null,
        status: 'draft',
        writtenBy: { ar: 'منى', en: 'Mona' },
        day: '2027-01-01',
        recipientName: 'هالة عادل',
        lines,
      },
      {
        opens: false,
        id: null,
        number: 'ISS-2027-000001',
        status: 'posted',
        writtenBy: null,
        day: '2027-01-02',
        recipientName: 'هالة عادل',
        lines,
      },
    ]);
    expect(mocks.names.mock.calls).toEqual([[[MONA, HALA]]]);
  });

  it('open by the key that reads issues, over their branch, and by no other', async () => {
    const opened = async (ctx: AuthContext) =>
      (await issuesOfRequest(REQUEST, ctx)).map(({ id: shown }) => shown);
    expect(await opened(reader({ [VIEW]: 'branch' }))).toEqual([DRAFT, POSTED]);
    expect(await opened(reader({ [VIEW]: 'branch' }, { branchId: GIZA }))).toEqual([null, null]);
    expect(await opened(reader({ [CREATE]: 'organization' }))).toEqual([null, null]);
    // The top bar's choice narrows what its register would show, and so what opens here.
    const elsewhere = reader({ [VIEW]: 'organization' }, { activeBranchId: GIZA });
    expect(await opened(elsewhere)).toEqual([null, null]);
  });
});
