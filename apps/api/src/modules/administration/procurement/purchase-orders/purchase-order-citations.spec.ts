// What the orders answer to the features their lines cite (P4 plan §6.7, §7.7, §12.1): one citation
// per source, what each order holds of it, whether the reader may open the order, which requests an
// order still claims (P5 plan §7.11), and an RFQ's own orders. Each registry and each question's rules
// are its owner's spec's (`purchase-request-orders`, `rfq-orders`). The repository is mocked: which
// rows a query finds is the integration suite's.
import { ADMINISTRATION_PURCHASE_ORDER_STATUSES } from '@ecms/contracts';
import { Types, type ClientSession } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '../../../../shared/types';
import type { PurchaseOrderCitation, PurchaseOrderClaimReader } from '../purchase-requests/index';
import type { PurchaseOrderCitationRow } from './purchase-order.repository';

const mocks = vi.hoisted(() => ({
  citing: vi.fn(),
  ofRfq: vi.fn(),
  forRequests: vi.fn(),
  forClaims: vi.fn(),
  forRfq: vi.fn(),
}));
vi.mock('./purchase-order.repository', () => ({
  administrationPurchaseOrderRepository: { citing: mocks.citing, ofRfq: mocks.ofRfq },
}));
vi.mock('../purchase-requests/index', () => ({
  registerPurchaseOrderCitationReader: mocks.forRequests,
  registerPurchaseOrderClaimReader: mocks.forClaims,
}));
vi.mock('../rfqs/index', () => ({ registerRfqOrderReader: mocks.forRfq }));

const { openClaimsOf, orderCitations } = await import('./purchase-order-citations');
type Reader<T> = (asked: T, reader: AuthContext) => Promise<PurchaseOrderCitation[]>;
const requestReader = mocks.forRequests.mock.calls[0]?.[0] as Reader<string[]>;
const claimReader = mocks.forClaims.mock.calls[0]?.[0] as PurchaseOrderClaimReader;
const rfqReader = mocks.forRfq.mock.calls[0]?.[0] as Reader<string>;

const id = (n: number): Types.ObjectId => new Types.ObjectId(n.toString(16).padStart(24, '0'));
const [REQUEST, OTHER] = [String(id(1)), String(id(2))];
const [HERE, THERE] = [id(71), id(72)];
const reader = {
  permissions: { 'administrationPurchaseOrder.view': 'branch' },
  roles: [],
  branches: [String(HERE)],
  branchId: String(HERE),
} as unknown as AuthContext;

const order = (over: Partial<PurchaseOrderCitationRow> = {}): PurchaseOrderCitationRow =>
  ({
    _id: id(9),
    number: 'PO-2026-000001',
    status: 'issued',
    receiptStatus: 'partiallyReceived',
    branchId: HERE,
    rfqId: id(8),
    lines: [
      {
        cancelledQty: 1,
        sources: [
          { purchaseRequestId: id(1), prLineId: id(11), qty: 5 },
          { purchaseRequestId: id(2), prLineId: id(21), qty: 3 },
        ],
      },
      { cancelledQty: 0, sources: [{ purchaseRequestId: id(1), prLineId: id(12), qty: 2 }] },
    ],
    ...over,
  }) as unknown as PurchaseOrderCitationRow;

beforeEach(() => {
  mocks.citing.mockReset();
  mocks.ofRfq.mockReset();
});

describe('what an order says of each request it buys for', () => {
  it('is one citation per source naming a request asked about, with what the order holds of it', () => {
    expect(
      orderCitations(order(), new Set([REQUEST]), true).map(({ prLineId, heldQty }) => [
        prLineId,
        heldQty,
      ]),
    ).toEqual([
      [String(id(11)), 5],
      [String(id(12)), 2],
    ]);
    // What was cancelled of the line was the newest need's.
    expect(orderCitations(order(), new Set([OTHER]), false)).toEqual([
      {
        purchaseRequestId: OTHER,
        prLineId: String(id(21)),
        orderId: String(id(9)),
        number: 'PO-2026-000001',
        status: 'issued',
        receiptStatus: 'partiallyReceived',
        rfqId: String(id(8)),
        heldQty: 2,
        opens: false,
      },
    ]);
  });

  it('holds nothing while it is a draft, nor once it gave everything back', () => {
    for (const status of ['draft', 'rejected', 'cancelled'] as const) {
      const held = orderCitations(order({ status }), new Set([REQUEST]), true);
      expect(
        held.map(({ heldQty }) => heldQty),
        status,
      ).toEqual([0, 0]);
    }
  });

  it('of an order written from no RFQ, names none', () => {
    const [citation] = orderCitations(order({ rfqId: null }), new Set([REQUEST]), true);
    expect(citation?.rfqId).toBeNull();
  });
});

describe('which requests an order still claims (P5 plan §7.11)', () => {
  const session = { id: 's' } as unknown as ClientSession;
  const claimed = async (orders: PurchaseOrderCitationRow[], asked = [REQUEST, OTHER]) => {
    mocks.citing.mockResolvedValue(orders);
    return [...(await openClaimsOf(asked, session))].sort();
  };

  it('is the reader it registers, asked once, in the transaction of the act that would close one', async () => {
    expect(mocks.forClaims).toHaveBeenCalledTimes(1);
    expect(claimReader).toBe(openClaimsOf);
    expect(await claimed([order()])).toEqual([REQUEST, OTHER]);
    expect(mocks.citing).toHaveBeenCalledExactlyOnceWith([REQUEST, OTHER], session);
  });

  it('counts an order awaiting approval, approved or issued, and none that ended or was never sent', async () => {
    const open: string[] = [];
    for (const status of ADMINISTRATION_PURCHASE_ORDER_STATUSES) {
      if ((await claimed([order({ status })])).length > 0) open.push(status);
    }
    expect(open).toEqual(['pendingApproval', 'approved', 'issued']);
  });

  it('counts none of which an order holds nothing any more, and answers of those asked about alone', async () => {
    // The second request's three units were all cancelled on the line, the newest need first.
    const [first, second] = order().lines;
    const cut = order({
      lines: [
        { ...first, cancelledQty: 3 },
        second,
      ] as unknown as PurchaseOrderCitationRow['lines'],
    });
    expect(await claimed([cut])).toEqual([REQUEST]);
    expect(await claimed([order()], [OTHER])).toEqual([OTHER]);
    // One order that ended frees nothing that another still holds.
    expect(await claimed([order({ status: 'closed' }), cut])).toEqual([REQUEST]);
    expect(await claimed([])).toEqual([]);
  });
});

describe('the two readers of a record it registers', () => {
  it('a request’s: every order found, in order, each opened or not by this reader', async () => {
    expect(mocks.forRequests).toHaveBeenCalledTimes(1);
    mocks.citing.mockResolvedValue([order({ _id: id(10), branchId: THERE }), order()]);
    const answered = await requestReader([OTHER], reader);
    expect(mocks.citing).toHaveBeenCalledExactlyOnceWith([OTHER]);
    expect(answered.map(({ orderId, opens }) => [orderId, opens])).toEqual([
      [String(id(10)), false],
      [String(id(9)), true],
    ]);
  });

  it('an RFQ’s: only the orders this reader may open, by number and status and never a price', async () => {
    expect(mocks.forRfq).toHaveBeenCalledTimes(1);
    mocks.ofRfq.mockResolvedValue([
      order({ _id: id(10), branchId: THERE }),
      order(),
      order({ _id: id(12), number: null, status: 'draft' }),
    ]);
    expect(await rfqReader(String(id(8)), reader)).toEqual([
      { id: String(id(9)), number: 'PO-2026-000001', status: 'issued' },
      { id: String(id(12)), number: null, status: 'draft' },
    ]);
    expect(mocks.ofRfq).toHaveBeenCalledExactlyOnceWith(String(id(8)));
  });
});
