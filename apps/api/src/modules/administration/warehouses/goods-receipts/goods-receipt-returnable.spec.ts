// What a supplier return starts from (P5 plan §4.1, §7.9, §9.3, §12.1), over mocked reads: which keys find
// the receipt, each within its own reach and neither lent to the other; a receipt that is not posted; what
// is left of each line, and nothing of one that all went back; what would become of the goods on the order
// as it stands; and that the answer says no price, whoever asks. What a return is for its receipt is there
// too: found within a reach, or, once it is written, by its id alone.
import { type DataScope } from '@ecms/contracts';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InternalError } from '../../../../shared/errors';
import { type AuthContext, type ScopeSelector } from '../../../../shared/types';

const mocks = vi.hoisted(() => ({ findById: vi.fn(), order: vi.fn() }));
vi.mock('./goods-receipt.repository', () => ({
  administrationGoodsReceiptRepository: { findById: mocks.findById },
}));
vi.mock('../../procurement/purchase-orders/index', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  purchaseOrderForReceipt: mocks.order,
}));

const { returnableLinesOf } = await import('./goods-receipt-returnable');
const { goodsReceiptForReturn, goodsReceiptWithin } = await import('./goods-receipt-returning');
const { toAdministrationReturnableLinesDto } = await import('../../administration.mappers');

const VIEW = 'administrationGoodsReceipt.view';
const RETURN = 'administrationSupplierReturn.create';
const id = (hex: string) => new Types.ObjectId(hex);
const [CAIRO, GIZA] = ['64a0000000000000000000b1', '64a0000000000000000000b2'];
const [PENS, PAPER, TONER] = [
  '64a0000000000000000000a1',
  '64a0000000000000000000a2',
  '64a0000000000000000000a3',
];
const [ORDER, RECEIPT] = ['64a0000000000000000000f1', '64a0000000000000000000f2'];
const PIECE = '64a0000000000000000000e1';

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
const line = (hex: string, acceptedQty: number, returnedQty: number, over: object = {}) => ({
  _id: id(hex),
  poLineId: id(`${hex.slice(0, 22)}ee`),
  itemId: id(`${hex.slice(0, 22)}ff`),
  itemCode: 'ITM-00001',
  itemName: names('ورق'),
  unitId: id(PIECE),
  unitName: null,
  qty: acceptedQty + 1,
  acceptedQty,
  rejectedQty: 1,
  reasonCode: 'damaged',
  reason: null,
  notes: null,
  returnedQty,
  unitPriceMinor: 18_550,
  movedStock: true,
  ...over,
});
const receipt = (over: object = {}) => ({
  _id: id(RECEIPT),
  number: 'GRN-2026-000007',
  status: 'posted',
  branchId: id(CAIRO),
  purchaseOrderId: id(ORDER),
  currency: 'EGP',
  lines: [line(TONER, 4, 1), line(PENS, 7, 7), line(PAPER, 5, 0, { unitName: names('رزمة') })],
  ...over,
});
/** The receipt, to a reach over Cairo or over the company: what the repository's own scope does. */
const found = (_id: string, scope: ScopeSelector) =>
  Promise.resolve(
    scope.scope === 'organization' || (scope.scope !== 'own' && scope.branchId === CAIRO)
      ? receipt()
      : null,
  );
/** The keys asked for the receipt, by the reach of each. */
const reaches = () =>
  mocks.findById.mock.calls.map((call) => {
    const { scope, branchId } = call[1] as { scope: DataScope; branchId?: string | null };
    return `${scope} ${branchId ?? ''}`.trim();
  });
const ask = (ctx: AuthContext) => returnableLinesOf({ goodsReceiptId: RECEIPT }, ctx);

beforeEach(() => {
  vi.resetAllMocks();
  mocks.findById.mockImplementation(found);
  mocks.order.mockResolvedValue({ status: 'issued', closeReason: null });
});

describe('who finds the receipt (P5 plan §4.1)', () => {
  it('whoever reads receipts there, and whoever writes returns there, a department’s key among them', async () => {
    for (const ctx of [
      caller({ [VIEW]: 'branch' }),
      caller({ [RETURN]: 'branch' }),
      caller({ [RETURN]: 'department' }, { departmentId: PIECE }),
    ]) {
      expect(await ask(ctx)).toMatchObject({ number: 'GRN-2026-000007' });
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
      caller({ 'administrationSupplierReturn.view': 'organization' }),
      caller({}),
    ]) {
      await expect(ask(ctx)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    }
    expect(mocks.order).not.toHaveBeenCalled();
  });
});

describe('what is left of it (P5 plan §7.9)', () => {
  const reader = caller({ [VIEW]: 'branch' });

  it('is what was accepted less what went back, of each line with something left, in the receipt’s order, and no price', async () => {
    const answer = toAdministrationReturnableLinesDto(await ask(reader));
    const said = (hex: string, returnableQty: number, unitName: object | null = null) => ({
      grnLineId: hex,
      itemId: `${hex.slice(0, 22)}ff`,
      itemCode: 'ITM-00001',
      itemName: names('ورق'),
      unitId: PIECE,
      unitName,
      returnableQty,
    });
    expect(answer).toEqual({
      goodsReceiptId: RECEIPT,
      goodsReceiptNumber: 'GRN-2026-000007',
      outcome: { goods: 'comesAgain', correction: 'comesAgain' },
      lines: [said(TONER, 3), said(PAPER, 5, names('رزمة'))],
    });
  });

  it('is no line once all of it went back, and the receipt all the same', async () => {
    mocks.findById.mockResolvedValue(receipt({ lines: [line(PENS, 7, 7), line(PAPER, 0, 0)] }));
    expect(await ask(reader)).toMatchObject({ number: 'GRN-2026-000007', lines: [] });
  });

  it('is asked of a posted receipt alone, and says so of any other', async () => {
    for (const status of ['draft', 'cancelled']) {
      mocks.findById.mockResolvedValue(receipt({ status, number: null }));
      await expect(ask(reader), status).rejects.toMatchObject({
        httpStatus: 422,
        code: 'ADMINISTRATION_TRANSITION_BLOCKED',
        details: [expect.objectContaining({ field: 'goodsReceiptId', code: 'notPosted' })],
      });
    }
    expect(mocks.order).not.toHaveBeenCalled();
  });

  it('says what would become of the goods on their order as it stands', async () => {
    const outcomes: unknown[] = [];
    for (const order of [
      { status: 'issued', closeReason: null },
      { status: 'closed', closeReason: null },
      { status: 'closed', closeReason: 'توقف المورد' },
    ]) {
      mocks.order.mockResolvedValue(order);
      outcomes.push((await ask(reader)).outcome);
    }
    expect(mocks.order).toHaveBeenCalledWith(ORDER);
    expect(outcomes).toEqual([
      { goods: 'comesAgain', correction: 'comesAgain' },
      { goods: 'orderUnchanged', correction: 'reopensOrder' },
      { goods: 'orderUnchanged', correction: 'backToRequests' },
    ]);
  });

  it('is our own fault of a posted receipt that has no number, or whose order is gone', async () => {
    mocks.order.mockResolvedValueOnce(null);
    await expect(ask(reader)).rejects.toBeInstanceOf(InternalError);
    mocks.findById.mockResolvedValue(receipt({ number: null }));
    await expect(ask(reader)).rejects.toBeInstanceOf(InternalError);
  });
});

it('a return begins on a receipt that its own reach finds, and is judged again by the receipt’s id alone', async () => {
  const scope = { scope: 'branch', branchId: CAIRO } as unknown as ScopeSelector;
  expect(await goodsReceiptWithin(RECEIPT, scope)).toMatchObject({ number: 'GRN-2026-000007' });
  mocks.findById.mockResolvedValue(receipt());
  expect(await goodsReceiptForReturn(RECEIPT)).toMatchObject({ number: 'GRN-2026-000007' });
  expect(mocks.findById.mock.calls).toEqual([[RECEIPT, scope], [RECEIPT]]);
});
