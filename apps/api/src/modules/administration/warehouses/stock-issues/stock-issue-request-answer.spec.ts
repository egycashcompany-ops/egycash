// What the issues answer a request that is about to end (P6 plan §7.5): that their reader is the one the
// requests ask, from the moment its file loads; that it asks on the act's own session, and says each draft in
// the words of a refusal; and that a read which fails, fails the act that asked, and is never told as
// "none". The repository and the directory mocked.
import { Types, type ClientSession } from 'mongoose';
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ draftsOn: vi.fn(), register: vi.fn(), names: vi.fn() }));
vi.mock('./stock-issue.repository', () => ({
  administrationStockIssueRepository: { draftsOn: mocks.draftsOn },
}));
vi.mock('../material-requests/index', () => ({
  registerMaterialRequestIssueReader: mocks.register,
}));
vi.mock('../../../../platform/directory', () => ({
  directoryProfileService: { resolve: mocks.names },
}));

const { draftIssuesOnRequest } = await import('./stock-issue-request-answer');
/** Whoever registered as the file loaded, before any case cleared the mocks. */
const registered = mocks.register.mock.calls.map(([reader]) => reader as unknown);

const REQUEST = '64a0000000000000000000f1';
const [MONA, GONE] = ['64a0000000000000000000c1', '64a0000000000000000000c2'];
const session = {} as ClientSession;
const draft = (createdBy: string, createdAt: string) => ({
  _id: new Types.ObjectId(),
  createdBy: new Types.ObjectId(createdBy),
  createdAt: new Date(createdAt),
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.names.mockResolvedValue(
    new Map([[MONA, { displayName: { ar: 'منى سمير', en: 'Mona Samir' } }]]),
  );
});

it('registers itself, once, as its file loads', () => {
  expect(registered).toEqual([draftIssuesOnRequest]);
});

it('says the drafts in their order, by whoever began each and its Cairo day, read on the act’s session', async () => {
  mocks.draftsOn.mockResolvedValue([
    draft(GONE, '2027-01-01T10:00:00.000Z'),
    draft(MONA, '2027-01-01T22:30:00.000Z'),
  ]);
  expect(await draftIssuesOnRequest(REQUEST, session)).toEqual([
    { writtenBy: '—', day: '2027-01-01' },
    { writtenBy: 'منى سمير', day: '2027-01-02' },
  ]);
  expect(mocks.draftsOn.mock.calls).toEqual([[REQUEST, session]]);
  expect(mocks.names).toHaveBeenCalledWith([GONE, MONA]);
});

it('a read that fails is no answer', async () => {
  mocks.draftsOn.mockRejectedValue(new Error('database unavailable'));
  await expect(draftIssuesOnRequest(REQUEST, session)).rejects.toThrow('database unavailable');
  mocks.draftsOn.mockResolvedValue([]);
  expect(await draftIssuesOnRequest(REQUEST)).toEqual([]);
});
