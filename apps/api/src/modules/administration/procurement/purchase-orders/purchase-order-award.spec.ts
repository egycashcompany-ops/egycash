// What may be ordered of an award now (P4 plan §7.5, §7.8, §12.1): each won line between what was
// offered, what the live orders took and what is still to buy of the requests behind it, and how a
// new draft comes filled in. Pure: the award, the requests' lines and the orders are given.
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import type { SourceableLine } from '../purchase-requests/index';
import type { AwardedLine, RfqAwardView, WinningQuotation } from '../rfqs/index';
import { orderableOffers } from './purchase-order-award';
import type { OrderOfAward } from './purchase-order-progress';

const id = (n: number): Types.ObjectId => new Types.ObjectId(n.toString(16).padStart(24, '0'));
const REQUEST = id(1);
/** A source of the RFQ's line: `n` names the request's line. */
const source = (n: number, qty: number): AwardedLine['sources'][number] => ({
  purchaseRequestId: REQUEST,
  purchaseRequestNumber: 'PR-2026-000004',
  prLineId: id(n),
  qty,
});
const line = (over: Partial<AwardedLine> = {}): AwardedLine => ({
  quotationLineId: id(31),
  rfqLineId: id(41),
  itemId: id(51),
  itemCode: 'ITM-00001',
  itemName: { ar: 'ورق تصوير', en: 'Copy paper' },
  unitId: id(61),
  unitName: { ar: 'رزمة', en: 'Ream' },
  stockTracked: true,
  offeredQty: 10,
  unitPriceMinor: 5000,
  justification: null,
  sources: [source(11, 6), source(12, 4)],
  ...over,
});
const award = (lines: AwardedLine[], linesTotalMinor = 50_000): RfqAwardView => ({
  rfqId: id(2),
  number: 'RFQ-2026-000003',
  branchId: id(3),
  awardedByUserId: id(4),
  shortfallReason: null,
  // Only what the question reads of the quotation.
  quotations: [{ quotationId: id(5), linesTotalMinor, lines } as WinningQuotation],
});
/** The requests' lines as they are now: what is still to buy of each, and when it was approved. */
const requests =
  (lines: Record<string, { open: number; day?: number; sourceable?: boolean }>) =>
  ({ prLineId }: AwardedLine['sources'][number]): SourceableLine | null => {
    const one = lines[String(prLineId)];
    if (one === undefined) return null;
    return {
      sourceableQty: one.open,
      sourceable: one.sourceable ?? true,
      approvedAt: new Date(Date.UTC(2026, 11, one.day ?? 1)),
    } as SourceableLine;
  };
const OPEN = { [String(id(11))]: { open: 6 }, [String(id(12))]: { open: 4, day: 2 } };
const ordered = (qty: number, taken: [number, number][]): OrderOfAward => ({
  status: 'approved',
  lines: [
    {
      quotationLineId: id(31),
      qty,
      cancelledQty: 0,
      sources: taken.map(([n, taken_]) => ({ prLineId: id(n), qty: taken_ })),
    },
  ],
});
const only = (view: RfqAwardView, found = requests(OPEN), orders: OrderOfAward[] = []) => {
  const [offer] = orderableOffers(view, found, orders);
  const [won] = offer?.lines ?? [];
  return {
    takesWhole: offer?.takesWhole,
    orderedQty: won?.orderedQty,
    orderableQty: won?.orderableQty,
    sources: won?.sources.map((one) => ({
      line: Number.parseInt(String(one.source.prLineId), 16),
      openQty: one.openQty,
      defaultQty: one.defaultQty,
    })),
  };
};

describe('what may be ordered of an award now', () => {
  it('is the whole offer while nothing was ordered, each source filled with what it needs', () => {
    expect(only(award([line()]))).toEqual({
      takesWhole: true,
      orderedQty: 0,
      orderableQty: 10,
      sources: [
        { line: 11, openQty: 6, defaultQty: 6 },
        { line: 12, openQty: 4, defaultQty: 4 },
      ],
    });
  });

  it('is what the live orders left, shared to the oldest need first', () => {
    // Four taken, all of them for the first need, whose request now has two still to buy.
    const found = requests({ ...OPEN, [String(id(11))]: { open: 2 } });
    expect(only(award([line()]), found, [ordered(4, [[11, 4]])])).toEqual({
      takesWhole: false,
      orderedQty: 4,
      orderableQty: 6,
      sources: [
        { line: 11, openQty: 2, defaultQty: 2 },
        { line: 12, openQty: 4, defaultQty: 4 },
      ],
    });
  });

  it('is never more than is still to buy: a need cut since the award leaves its offer standing', () => {
    const found = requests({ ...OPEN, [String(id(12))]: { open: 0, day: 2 } });
    expect(only(award([line()]), found)).toMatchObject({
      takesWhole: false,
      orderableQty: 6,
      sources: [
        { line: 11, defaultQty: 6 },
        { line: 12, openQty: 0, defaultQty: 0 },
      ],
    });
  });

  it('lets a supplier who offered more than was asked be bought in full, but fills what was asked', () => {
    // Twenty needed since, of which the RFQ asked for six.
    const found = requests({ [String(id(11))]: { open: 20 } });
    const won = line({ offeredQty: 12, sources: [source(11, 6)] });
    expect(only(award([won], 60_000), found)).toEqual({
      takesWhole: false,
      orderedQty: 0,
      orderableQty: 12,
      sources: [{ line: 11, openQty: 20, defaultQty: 6 }],
    });
  });

  it('puts the request approved first at the head, whatever order the RFQ cited them in', () => {
    const found = requests({
      [String(id(11))]: { open: 6, day: 9 },
      [String(id(12))]: { open: 4, day: 2 },
    });
    expect(only(award([line({ offeredQty: 7 })]), found).sources).toEqual([
      { line: 12, openQty: 4, defaultQty: 4 },
      { line: 11, openQty: 6, defaultQty: 3 },
    ]);
  });

  it('takes nothing of a request that is no longer approved, or that can no longer be read', () => {
    const found = requests({ [String(id(11))]: { open: 6, sourceable: false } });
    expect(only(award([line()]), found)).toEqual({
      takesWhole: false,
      orderedQty: 0,
      orderableQty: 0,
      sources: [
        { line: 11, openQty: 0, defaultQty: 0 },
        { line: 12, openQty: 0, defaultQty: 0 },
      ],
    });
  });

  it('is nothing of an offer bought whole, never less', () => {
    const orders = [ordered(6, [[11, 6]]), ordered(5, [[12, 5]])];
    expect(only(award([line()]), requests(OPEN), orders)).toMatchObject({
      orderedQty: 11,
      orderableQty: 0,
      sources: [{ defaultQty: 0 }, { defaultQty: 0 }],
    });
  });

  it('a quotation that lost a line is not taken whole by the lines it won', () => {
    expect(only(award([line()], 62_000)).takesWhole).toBe(false);
  });
});
