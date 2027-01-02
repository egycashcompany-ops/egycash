// What a stock return starts from (P6 plan §4.1, §7.7, §12.1), over mocked reads: which keys find the issue,
// each within its own reach and neither lent to the other; an issue that is not posted; and what may still
// come back of each line, with nothing of one that all came back. What a return is for its issue is there
// too: found within a reach, or, once it is written, by its id alone.
import { type DataScope } from '@ecms/contracts';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InternalError } from '../../../../shared/errors';
import { type AuthContext, type ScopeSelector } from '../../../../shared/types';

const mocks = vi.hoisted(() => ({ findById: vi.fn() }));
vi.mock('./stock-issue.repository', () => ({
  administrationStockIssueRepository: { findById: mocks.findById },
}));

const { returnableLinesOf, stockIssueForReturn, stockIssueWithin } =
  await import('./stock-issue-returnable');
const { toAdministrationIssueReturnableLinesDto } = await import('../../administration.mappers');

const VIEW = 'administrationStockIssue.view';
const RETURN = 'administrationStockReturn.create';
const id = (hex: string) => new Types.ObjectId(hex);
const [CAIRO, GIZA] = ['64a0000000000000000000b1', '64a0000000000000000000b2'];
const [PENS, PAPER, TONER] = [
  '64a0000000000000000000a1',
  '64a0000000000000000000a2',
  '64a0000000000000000000a3',
];
const [ISSUE, STORE] = ['64a0000000000000000000f3', '64a0000000000000000000d1'];
const PIECE = '64a0000000000000000000e1';
const HALA = '64a0000000000000000000c1';

const caller = (
  permissions: Record<string, DataScope>,
  over: Partial<AuthContext> = {},
): AuthContext => ({
  userId: '64a000000000000000000011',
  sessionId: 's',
  branchId: CAIRO,
  departmentId: null,
  sectionId: null,
  locale: 'ar',
  permissions,
  permissionVersion: 1,
  isPrivileged: false,
  ...over,
});
const names = (ar: string) => ({ ar, en: ar });
const line = (hex: string, qty: number, returnedQty: number, over: object = {}) => ({
  _id: id(hex),
  mrLineId: id(`${hex.slice(0, 22)}ee`),
  itemId: id(`${hex.slice(0, 22)}ff`),
  itemCode: 'ITM-00001',
  itemName: names('ورق'),
  unitId: id(PIECE),
  unitName: null,
  qty,
  returnedQty,
  notes: 'ما كتبه أمين المخزن',
  ...over,
});
const issue = (over: object = {}) => ({
  _id: id(ISSUE),
  number: 'ISS-2027-000007',
  status: 'posted',
  warehouseId: id(STORE),
  warehouse: { code: 'CAI-01', name: names('المخزن'), branchName: names('القاهرة') },
  branchId: id(CAIRO),
  department: { departmentId: id(PIECE), departmentName: names('الحسابات') },
  recipientEmployeeId: id(HALA),
  recipientName: 'هالة عادل',
  lines: [line(TONER, 4, 1), line(PENS, 7, 7), line(PAPER, 5, 0, { unitName: names('رزمة') })],
  ...over,
});
/** The issue, to a reach over Cairo or over the company: what the repository's own scope does. */
const found = (_id: string, scope: ScopeSelector) =>
  Promise.resolve(
    scope.scope === 'organization' || (scope.scope !== 'own' && scope.branchId === CAIRO)
      ? issue()
      : null,
  );
/** The keys asked for the issue, by the reach of each. */
const reaches = () =>
  mocks.findById.mock.calls.map((call) => {
    const { scope, branchId } = call[1] as { scope: DataScope; branchId?: string | null };
    return `${scope} ${branchId ?? ''}`.trim();
  });
const ask = (ctx: AuthContext) => returnableLinesOf({ stockIssueId: ISSUE }, ctx);

beforeEach(() => {
  vi.resetAllMocks();
  mocks.findById.mockImplementation(found);
});

describe('who finds the issue (P6 plan §4.1)', () => {
  it('whoever reads issues there, and whoever writes returns there, a department’s key among them', async () => {
    for (const ctx of [
      caller({ [VIEW]: 'branch' }),
      caller({ [RETURN]: 'branch' }),
      caller({ [RETURN]: 'department' }, { departmentId: PIECE }),
    ]) {
      expect(await ask(ctx)).toMatchObject({ number: 'ISS-2027-000007' });
    }
    // A key that is not held is not asked for at all.
    expect(reaches()).toEqual([`branch ${CAIRO}`, `branch ${CAIRO}`, `department ${CAIRO}`]);
  });

  it('by each key where that key reaches, the second only where the first does not', async () => {
    const away = { branchId: GIZA };
    expect(await ask(caller({ [VIEW]: 'branch', [RETURN]: 'organization' }, away))).toBeDefined();
    expect(reaches()).toEqual([`branch ${GIZA}`, `organization ${GIZA}`]);
    mocks.findById.mockClear();
    expect(await ask(caller({ [VIEW]: 'organization', [RETURN]: 'branch' }, away))).toBeDefined();
    expect(reaches()).toEqual([`organization ${GIZA}`]);
  });

  it('and nobody else: neither key where the other alone would reach, nor one who holds none', async () => {
    const away = { branchId: GIZA };
    for (const ctx of [
      caller({ [VIEW]: 'branch', [RETURN]: 'branch' }, away),
      caller({ [VIEW]: 'organization' }, { activeBranchId: GIZA }),
      caller({ 'administrationStockReturn.view': 'organization' }),
      caller({ 'administrationStockIssue.create': 'organization' }),
      caller({}),
    ]) {
      await expect(ask(ctx)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    }
  });
});

describe('what may still come back of it (P6 plan §7.7)', () => {
  const reader = caller({ [VIEW]: 'branch' });

  it('is what went out less what came back, of each line with something left, in the issue’s order', async () => {
    const answer = toAdministrationIssueReturnableLinesDto(await ask(reader));
    const said = (
      hex: string,
      [issuedQty, returnedQty]: [number, number],
      unitName: object | null = null,
    ) => ({
      issueLineId: hex,
      itemId: `${hex.slice(0, 22)}ff`,
      itemCode: 'ITM-00001',
      itemName: names('ورق'),
      unitId: PIECE,
      unitName,
      issuedQty,
      returnedQty,
      returnableQty: issuedQty - returnedQty,
    });
    expect(answer).toEqual({
      stockIssueId: ISSUE,
      stockIssueNumber: 'ISS-2027-000007',
      departmentName: names('الحسابات'),
      warehouse: {
        warehouseId: STORE,
        code: 'CAI-01',
        name: names('المخزن'),
        branchName: names('القاهرة'),
      },
      // Who received the goods, whom a return offers as bringing them back.
      recipient: { employeeId: HALA, name: 'هالة عادل' },
      lines: [said(TONER, [4, 1]), said(PAPER, [5, 0], names('رزمة'))],
    });
  });

  it('is no line once all of it came back, and the issue all the same', async () => {
    mocks.findById.mockResolvedValue(issue({ lines: [line(PENS, 7, 7)] }));
    expect(await ask(reader)).toMatchObject({ number: 'ISS-2027-000007', lines: [] });
  });

  it('is asked of a posted issue alone, and says so of any other', async () => {
    for (const status of ['draft', 'cancelled']) {
      mocks.findById.mockResolvedValue(issue({ status, number: null }));
      await expect(ask(reader), status).rejects.toMatchObject({
        httpStatus: 422,
        code: 'ADMINISTRATION_TRANSITION_BLOCKED',
        details: [expect.objectContaining({ field: 'stockIssueId', code: 'notPosted' })],
      });
    }
  });

  it('is our own fault of a posted issue that has no number', async () => {
    mocks.findById.mockResolvedValue(issue({ number: null }));
    await expect(ask(reader)).rejects.toBeInstanceOf(InternalError);
  });
});

it('a return begins on an issue that its own reach finds, and is judged again by the issue’s id alone', async () => {
  const scope = { scope: 'branch', branchId: CAIRO } as unknown as ScopeSelector;
  expect(await stockIssueWithin(ISSUE, scope)).toMatchObject({ number: 'ISS-2027-000007' });
  mocks.findById.mockResolvedValue(issue());
  expect(await stockIssueForReturn(ISSUE)).toMatchObject({ number: 'ISS-2027-000007' });
  expect(mocks.findById.mock.calls).toEqual([[ISSUE, scope], [ISSUE]]);
});
