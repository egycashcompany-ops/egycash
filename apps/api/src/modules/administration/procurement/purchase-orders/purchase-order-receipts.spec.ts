// "Was a goods receipt ever posted on this order, and is one in draft?" (P5 plan §7.10, §12.1): the
// registry with no registrant, with one, with two and with one that fails. What a receipt answers is
// its own feature's; what the acts do with the answer is `endRefusal`'s (`purchase-order-rules.spec.ts`).
import type { ClientSession } from 'mongoose';
import { describe, expect, it, vi } from 'vitest';

const ORDER = '64a0000000000000000000c1';
const session = { id: 's' } as unknown as ClientSession;
const drafts = [{ warehouseCode: 'CAI-01', writtenBy: 'منى سمير', day: '2026-12-26' }];

/** A fresh copy of the module, so no other case's registrant is in it. */
const fresh = async () => {
  vi.resetModules();
  return import('./purchase-order-receipts');
};

describe('what stands on an order', () => {
  it('is no receipt, posted or in draft, while no feature posts them', async () => {
    const { purchaseOrderReceiptsOf } = await fresh();
    expect(await purchaseOrderReceiptsOf(ORDER)).toEqual({ posted: null, drafts: [] });
    expect(await purchaseOrderReceiptsOf(ORDER, session)).toEqual({ posted: null, drafts: [] });
  });

  it('is what the registrant answers, asked on the session of the act that asks, or on none', async () => {
    const { purchaseOrderReceiptsOf, registerPurchaseOrderReceiptReader } = await fresh();
    const asked = vi.fn(() => Promise.resolve({ posted: 'GRN-2026-000007', drafts }));
    registerPurchaseOrderReceiptReader(asked);
    expect(await purchaseOrderReceiptsOf(ORDER, session)).toEqual({
      posted: 'GRN-2026-000007',
      drafts,
    });
    await purchaseOrderReceiptsOf(ORDER);
    expect(asked.mock.calls).toEqual([
      [ORDER, session],
      [ORDER, undefined],
    ]);
  });

  it('has one reader, the last that registered: two answers could not be told apart', async () => {
    const { purchaseOrderReceiptsOf, registerPurchaseOrderReceiptReader } = await fresh();
    const answers = (posted: string) => vi.fn(() => Promise.resolve({ posted, drafts: [] }));
    const first = answers('GRN-2026-000001');
    registerPurchaseOrderReceiptReader(first);
    registerPurchaseOrderReceiptReader(answers('GRN-2026-000002'));
    expect(await purchaseOrderReceiptsOf(ORDER)).toEqual({ posted: 'GRN-2026-000002', drafts: [] });
    expect(first).not.toHaveBeenCalled();
  });

  it('fails when the reader fails, and is never read as none', async () => {
    const { purchaseOrderReceiptsOf, registerPurchaseOrderReceiptReader } = await fresh();
    registerPurchaseOrderReceiptReader(() => Promise.reject(new Error('the read failed')));
    await expect(purchaseOrderReceiptsOf(ORDER, session)).rejects.toThrow('the read failed');
  });
});
