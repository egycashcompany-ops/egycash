// "Which orders buy for this purchase request?" (P4 plan §6.7, §7.7, §12.1): the registry with no
// registrant, with one and with one that fails; and what each question keeps of the answer — the
// orders a reader may open, the ones that hold a line, and what became of a line an award chose an
// offer for. And "which of these does an order still claim?" (P5 plan §7.11), which is asked in a
// transaction. What an order answers is its own feature's (`purchase-order-citations.spec.ts`).
import type { ClientSession } from 'mongoose';
import { describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '../../../../shared/types';
import {
  awardedLineOrder,
  holdersOf,
  openOrdersOf,
  type PurchaseOrderCitation,
} from './purchase-request-orders';

const REQUEST = '64a0000000000000000000f1';
const LINE = '64a0000000000000000000e1';
const RFQ = '64a0000000000000000000d1';
const reader = { userId: '64a0000000000000000000a1' } as unknown as AuthContext;

const citation = (over: Partial<PurchaseOrderCitation> = {}): PurchaseOrderCitation => ({
  purchaseRequestId: REQUEST,
  prLineId: LINE,
  orderId: 'order-1',
  number: 'PO-2026-000001',
  status: 'issued',
  receiptStatus: 'partiallyReceived',
  rfqId: RFQ,
  heldQty: 5,
  opens: true,
  ...over,
});

describe('the registry', () => {
  /** A fresh copy of the module, so no other case's registrant is in it. */
  const fresh = async () => {
    vi.resetModules();
    return import('./purchase-request-orders');
  };

  it('answers no order while no feature has registered', async () => {
    const { orderCitationsOf } = await fresh();
    expect(await orderCitationsOf([REQUEST], reader)).toEqual([]);
  });

  it('asks its registrant for the requests it was given and the reader — and nobody for none', async () => {
    const { registerPurchaseOrderCitationReader, orderCitationsOf } = await fresh();
    const asked = vi.fn(() => Promise.resolve([citation()]));
    registerPurchaseOrderCitationReader(asked);
    expect(await orderCitationsOf([REQUEST], reader)).toEqual([citation()]);
    expect(asked).toHaveBeenCalledExactlyOnceWith([REQUEST], reader);
    expect(await orderCitationsOf([], reader)).toEqual([]);
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it('fails when its registrant fails', async () => {
    const { registerPurchaseOrderCitationReader, orderCitationsOf } = await fresh();
    registerPurchaseOrderCitationReader(() => Promise.reject(new Error('the read failed')));
    await expect(orderCitationsOf([REQUEST], reader)).rejects.toThrow('the read failed');
  });
});

describe('the registry of open claims', () => {
  const session = { id: 's' } as unknown as ClientSession;
  const OTHER = '64a0000000000000000000f2';
  const fresh = async () => {
    vi.resetModules();
    return import('./purchase-request-orders');
  };

  it('answers none while no feature has registered', async () => {
    const { openClaimsOf } = await fresh();
    expect([...(await openClaimsOf([REQUEST], session))]).toEqual([]);
  });

  it('hands every registrant the requests and the caller’s session, one after another, and joins what they claim', async () => {
    const { openClaimsOf, registerPurchaseOrderClaimReader } = await fresh();
    let reading = 0;
    const claims = (ids: string[]) =>
      vi.fn(async () => {
        reading += 1;
        // Two reads of one session at a time fail in a transaction.
        expect(reading).toBe(1);
        await Promise.resolve();
        reading -= 1;
        return new Set(ids);
      });
    const [first, second] = [claims([REQUEST]), claims([OTHER, REQUEST])];
    registerPurchaseOrderClaimReader(first);
    registerPurchaseOrderClaimReader(second);
    expect([...(await openClaimsOf([REQUEST, OTHER], session))]).toEqual([REQUEST, OTHER]);
    for (const asked of [first, second]) {
      expect(asked).toHaveBeenCalledExactlyOnceWith([REQUEST, OTHER], session);
    }
  });

  it('fails when a registrant fails: no request is closed on an unread claim', async () => {
    const { openClaimsOf, registerPurchaseOrderClaimReader } = await fresh();
    registerPurchaseOrderClaimReader(() => Promise.reject(new Error('the read failed')));
    await expect(openClaimsOf([REQUEST], session)).rejects.toThrow('the read failed');
  });
});

describe('the orders a reader is shown', () => {
  it('are the ones they may open, each once, by number, status and what has arrived, and never a price (OD-73 A)', () => {
    expect(
      openOrdersOf([
        citation({
          orderId: 'order-2',
          number: null,
          status: 'draft',
          receiptStatus: 'notReceived',
        }),
        citation(),
        citation({ prLineId: 'another line' }),
        citation({ orderId: 'order-3', opens: false }),
      ]),
    ).toEqual([
      { id: 'order-2', number: null, status: 'draft', receiptStatus: 'notReceived' },
      {
        id: 'order-1',
        number: 'PO-2026-000001',
        status: 'issued',
        receiptStatus: 'partiallyReceived',
      },
    ]);
  });
});

describe('the orders that hold a line', () => {
  it('are named by number, each once, whether or not the reader opens them; a draft holds nothing', () => {
    expect(
      holdersOf(
        [
          citation({ opens: false }),
          citation({ heldQty: 2 }),
          citation({ number: 'PO-2026-000002' }),
          citation({ number: 'PO-2026-000003', heldQty: 0, status: 'cancelled' }),
          citation({ number: null, heldQty: 0, status: 'draft' }),
          citation({ number: 'PO-2026-000004', prLineId: 'another line' }),
        ],
        LINE,
      ),
    ).toEqual(['PO-2026-000001', 'PO-2026-000002']);
  });
});

describe('what became of a line an award chose an offer for (P4 plan §7.7)', () => {
  const line = { awarded: true, rfqId: RFQ, prLineId: LINE };
  const draft = citation({ status: 'draft', number: null, heldQty: 0 });

  it('is nothing to say while the award chose none', () => {
    expect(awardedLineOrder({ ...line, awarded: false }, [citation()])).toBeNull();
  });

  it('is ordered, by the newest order that holds it, named to whoever may open it', () => {
    const newest = citation({ number: 'PO-2026-000002' });
    expect(awardedLineOrder(line, [draft, newest, citation()])).toEqual({
      state: 'ordered',
      number: 'PO-2026-000002',
    });
    expect(awardedLineOrder(line, [{ ...newest, opens: false }, citation()])).toEqual({
      state: 'ordered',
      number: null,
    });
  });

  it('is drafted while only a draft names it, whose number it has none of', () => {
    expect(awardedLineOrder(line, [draft])).toEqual({ state: 'drafted', number: null });
  });

  it('is not ordered once its orders ended without buying, or when they are of another award or line', () => {
    for (const orders of [
      [],
      [citation({ status: 'cancelled', heldQty: 0 }), citation({ status: 'rejected', heldQty: 0 })],
      [citation({ rfqId: 'another' }), citation({ rfqId: null })],
      [citation({ prLineId: 'another line' })],
    ]) {
      expect(awardedLineOrder(line, orders)).toEqual({ state: 'notOrdered', number: null });
    }
  });
});
