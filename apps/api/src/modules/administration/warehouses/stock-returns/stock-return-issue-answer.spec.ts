// What the returns answer an issue that asks what was posted of it (P6 plan §6.6, §12.1): that their reader is
// the one the issues ask, from the moment its file loads; that each return is told by its id, its number, when
// and where it was posted, and whether some of it came back damaged; and that a read which fails, fails the
// record that asked, and is never told as "none". The repository mocked.
import { Types } from 'mongoose';
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ postedOn: vi.fn(), register: vi.fn() }));
vi.mock('./stock-return.repository', () => ({
  administrationStockReturnRepository: { postedOn: mocks.postedOn },
}));
vi.mock('../stock-issues/index', () => ({ registerStockIssueReturnReader: mocks.register }));

const { returnsOfIssue } = await import('./stock-return-issue-answer');
/** Whoever registered as the file loaded, before any case cleared the mocks. */
const registered = mocks.register.mock.calls.map(([reader]) => reader as unknown);

const ISSUE = '64a0000000000000000000f3';
const BRANCH = '64a0000000000000000000b1';
const [FIRST, SECOND] = ['64a0000000000000000000d1', '64a0000000000000000000d2'];
const POSTED_AT = new Date('2027-01-03T10:00:00.000Z');
const posted = (id: string, number: string, conditions: string[]) => ({
  _id: new Types.ObjectId(id),
  number,
  branchId: new Types.ObjectId(BRANCH),
  postedAt: POSTED_AT,
  lines: conditions.map((condition) => ({ condition })),
});

beforeEach(() => {
  vi.resetAllMocks();
});

it('registers itself, once, as its file loads', () => {
  expect(registered).toEqual([returnsOfIssue]);
});

it('tells what was posted of the issue, in the order it is read, and whether any of it came back damaged', async () => {
  mocks.postedOn.mockResolvedValue([
    posted(FIRST, 'RTN-2027-000001', ['good', 'damaged']),
    posted(SECOND, 'RTN-2027-000002', ['good', 'good']),
  ]);
  const told = { postedAt: POSTED_AT, branchId: BRANCH };
  expect(await returnsOfIssue(ISSUE)).toEqual([
    { id: FIRST, number: 'RTN-2027-000001', ...told, hasDamaged: true },
    { id: SECOND, number: 'RTN-2027-000002', ...told, hasDamaged: false },
  ]);
  expect(mocks.postedOn.mock.calls).toEqual([[ISSUE]]);
});

it('fails when its read fails: goods that came back are never told as still out', async () => {
  mocks.postedOn.mockRejectedValue(new Error('the read failed'));
  await expect(returnsOfIssue(ISSUE)).rejects.toThrow('the read failed');
});
