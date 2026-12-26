// What a purchase order reads of an RFQ's award, and the one write it makes on the RFQ (P4 plan §7.8,
// §12.1): the winning quotations with the lines each won, whoever may read them, and the version
// raised alone. The registry the RFQ's record asks its orders by is here with them. The repository
// and the quotations are mocked: what a query finds is the integration suite's.
import { Types, type ClientSession } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '../../../../shared/types';

const mocks = vi.hoisted(() => ({
  findById: vi.fn(),
  touch: vi.fn(),
  ensureCollection: vi.fn(),
  ofRfq: vi.fn(),
}));
vi.mock('./rfq.repository', () => ({
  administrationRfqRepository: {
    findById: mocks.findById,
    touch: mocks.touch,
    ensureCollection: mocks.ensureCollection,
  },
}));
vi.mock('../quotations/index', () => ({
  administrationQuotationService: { ofRfq: mocks.ofRfq },
}));

const { awardOf, rfqsReady, touchAwarded } = await import('./rfq-award-reader');

const id = (n: number): Types.ObjectId => new Types.ObjectId(n.toString(16).padStart(24, '0'));
const RFQ = String(id(9));
const reader = {
  userId: String(id(1)),
  permissions: { 'administrationRfq.view': 'organization' },
  roles: [],
  branches: [],
  branchId: null,
} as unknown as AuthContext;

const source = { purchaseRequestId: id(5), purchaseRequestNumber: 'PR-2026-000004', qty: 5 };
const line = (n: number) => ({
  _id: id(n),
  itemId: id(100 + n),
  itemCode: `ITM-000${String(n)}`,
  itemName: { ar: 'صنف', en: 'Item' },
  unitId: id(200),
  unitName: { ar: 'رزمة', en: 'Ream' },
  stockTracked: true,
  qty: 5,
  sources: [{ ...source, prLineId: id(300 + n) }],
});
const award = (rfqLine: number, quotation: number, justification: string | null = null) => ({
  rfqLineId: id(rfqLine),
  quotationId: id(quotation),
  quotationLineId: id(quotation * 100 + rfqLine),
  justification,
});
const rfq = (over: object = {}) => ({
  _id: id(9),
  number: 'RFQ-2026-000003',
  status: 'awarded',
  branchId: id(8),
  lines: [line(11), line(12), line(13)],
  awards: [award(11, 21), award(12, 22, 'أسرع توريدًا'), award(13, 21)],
  awardedByUserId: id(7),
  shortfallReason: 'لم يعرض غيرهما',
  ...over,
});
/** A quotation that offers every line, ten of each. */
const quotation = (n: number) => ({
  _id: id(n),
  supplierId: id(400 + n),
  supplier: { code: `SUP-000${String(n)}`, name: { ar: 'مورد', en: 'Supplier' } },
  supplierQuoteRef: 'Q-7',
  validUntil: new Date('2027-01-31T00:00:00.000Z'),
  deliveryTerms: 'خلال أسبوع',
  paymentTerms: null,
  notes: null,
  currency: 'EGP',
  adjustmentMinor: -500,
  taxMinor: 2800,
  totalMinor: 22_300,
  lines: [11, 12, 13].map((rfqLine) => ({
    _id: id(n * 100 + rfqLine),
    rfqLineId: id(rfqLine),
    offeredQty: 10,
    unitPriceMinor: n * 100,
  })),
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.findById.mockResolvedValue(rfq());
  mocks.ofRfq.mockResolvedValue([quotation(21), quotation(22), quotation(23)]);
});

describe('the award an order is written from', () => {
  it('is each quotation that won, with the lines it won in the RFQ’s order, and no other', async () => {
    const view = await awardOf(RFQ, reader);
    expect(view).toMatchObject({
      rfqId: id(9),
      number: 'RFQ-2026-000003',
      branchId: id(8),
      awardedByUserId: id(7),
      shortfallReason: 'لم يعرض غيرهما',
    });
    expect(
      view?.quotations.map((one) => [
        String(one.quotationId),
        one.lines.map(({ rfqLineId, quotationLineId }) => [rfqLineId, quotationLineId].map(String)),
      ]),
    ).toEqual([
      [
        String(id(21)),
        [
          [String(id(11)), String(id(2111))],
          [String(id(13)), String(id(2113))],
        ],
      ],
      [String(id(22)), [[String(id(12)), String(id(2212))]]],
    ]);
  });

  it('is each line as the RFQ asked and the supplier offered it, and what the quotation comes to', async () => {
    const view = await awardOf(RFQ, reader);
    const [, second] = view?.quotations ?? [];
    expect(second?.lines).toEqual([
      {
        quotationLineId: id(2212),
        rfqLineId: id(12),
        itemId: id(112),
        itemCode: 'ITM-00012',
        itemName: { ar: 'صنف', en: 'Item' },
        unitId: id(200),
        unitName: { ar: 'رزمة', en: 'Ream' },
        stockTracked: true,
        offeredQty: 10,
        unitPriceMinor: 2200,
        justification: 'أسرع توريدًا',
        sources: [{ ...source, prLineId: id(312) }],
      },
    ]);
    // What every line it offered comes to, the ones it did not win included.
    expect(second).toMatchObject({ linesTotalMinor: 20_000, taxMinor: 2800, totalMinor: 22_300 });
  });

  it('is none while the RFQ is not awarded, its quotations left unread', async () => {
    for (const status of ['draft', 'issued', 'evaluating', 'cancelled']) {
      mocks.findById.mockResolvedValue(rfq({ status, awards: [] }));
      expect(await awardOf(RFQ, reader), status).toBeNull();
    }
    expect(mocks.ofRfq).not.toHaveBeenCalled();
  });

  it('is read under the reader’s `.view`, 404 where it finds none, and without a scope for an order that cites it', async () => {
    await awardOf(RFQ, reader);
    expect(mocks.findById).toHaveBeenLastCalledWith(
      RFQ,
      expect.objectContaining({ scope: 'organization' }),
    );
    await awardOf(RFQ, null);
    expect(mocks.findById).toHaveBeenLastCalledWith(RFQ, undefined);
    mocks.findById.mockResolvedValue(null);
    await expect(awardOf(RFQ, reader)).rejects.toMatchObject({ httpStatus: 404 });
  });
});

describe('the touch two submissions of one award meet on', () => {
  const session = {} as ClientSession;

  it('asks for an awarded RFQ, in the act’s transaction and without a scope', async () => {
    mocks.touch.mockResolvedValue(true);
    await touchAwarded(RFQ, session);
    expect(mocks.touch).toHaveBeenCalledExactlyOnceWith(RFQ, ['awarded'], undefined, session);
  });

  it('fails the transaction when it touched none: an order never cites an RFQ that is not awarded', async () => {
    mocks.touch.mockResolvedValue(false);
    await expect(touchAwarded(RFQ, session)).rejects.toMatchObject({ httpStatus: 500 });
  });

  it('waits for the RFQs’ own indexes, which a transaction cannot raise', async () => {
    await rfqsReady();
    expect(mocks.ensureCollection).toHaveBeenCalledTimes(1);
  });
});

describe('which orders were written from this award (P4 plan §6.7)', () => {
  it('is asked of whoever registered, with the reader; none while nobody has', async () => {
    vi.resetModules();
    const { ordersOfRfq, registerRfqOrderReader } = await import('./rfq-orders');
    expect(await ordersOfRfq(RFQ, reader)).toEqual([]);
    const order = { id: 'order-1', number: 'PO-2026-000001', status: 'issued' as const };
    const asked = vi.fn(() => Promise.resolve([order]));
    registerRfqOrderReader(asked);
    expect(await ordersOfRfq(RFQ, reader)).toEqual([order]);
    expect(asked).toHaveBeenCalledExactlyOnceWith(RFQ, reader);
  });
});
