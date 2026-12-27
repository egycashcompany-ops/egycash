// "Which returns were posted of these receipts?" (P5 plan §6.12, §12.1): the registry with no registrant,
// with one, with two and with one that fails. What a return answers is its own feature's; how a record
// names it is `returnOf`'s (`goods-receipt-rules.spec.ts`).
import { describe, expect, it, vi } from 'vitest';
import type { GoodsReceiptReturnRef } from './goods-receipt-returns';

const [ONE, OTHER] = ['64a0000000000000000000f1', '64a0000000000000000000f2'];
const posted = (number: string): GoodsReceiptReturnRef => ({
  id: '64a0000000000000000000d9',
  number,
  postedAt: new Date('2026-12-26T10:00:00.000Z'),
  branchId: '64a0000000000000000000b1',
  gaveBack: true,
  reasonCodes: ['damaged'],
});

/** A fresh copy of the module, so no other case's registrant is in it. */
const fresh = async () => {
  vi.resetModules();
  return import('./goods-receipt-returns');
};

describe('what was posted of receipts', () => {
  it('is no return while no feature posts them', async () => {
    const { goodsReceiptReturnsOf } = await fresh();
    expect(await goodsReceiptReturnsOf([ONE, OTHER])).toEqual(new Map());
  });

  it('is what the registrant answers, asked of every receipt at once', async () => {
    const { goodsReceiptReturnsOf, registerGoodsReceiptReturnReader } = await fresh();
    const answer = new Map([[OTHER, [posted('SRN-2026-000001'), posted('SRN-2026-000002')]]]);
    const asked = vi.fn(() => Promise.resolve(answer));
    registerGoodsReceiptReturnReader(asked);
    expect(await goodsReceiptReturnsOf([ONE, OTHER])).toBe(answer);
    expect(asked.mock.calls).toEqual([[[ONE, OTHER]]]);
  });

  it('has one reader, the last that registered: two answers could not be told apart', async () => {
    const { goodsReceiptReturnsOf, registerGoodsReceiptReturnReader } = await fresh();
    const answers = (number: string) =>
      vi.fn(() => Promise.resolve(new Map([[ONE, [posted(number)]]])));
    const first = answers('SRN-2026-000001');
    registerGoodsReceiptReturnReader(first);
    registerGoodsReceiptReturnReader(answers('SRN-2026-000002'));
    expect((await goodsReceiptReturnsOf([ONE])).get(ONE)).toEqual([posted('SRN-2026-000002')]);
    expect(first).not.toHaveBeenCalled();
  });

  it('fails when the reader fails, and is never read as none', async () => {
    const { goodsReceiptReturnsOf, registerGoodsReceiptReturnReader } = await fresh();
    registerGoodsReceiptReturnReader(() => Promise.reject(new Error('the read failed')));
    await expect(goodsReceiptReturnsOf([ONE])).rejects.toThrow('the read failed');
  });
});
