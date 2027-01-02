// "Which returns were posted of this issue?" (P6 plan §6.6, §12.1): the registry with no registrant, with one,
// with two and with one that fails. What a return answers is its own feature's; how a record names it is
// `returnOf`'s (`stock-issue-rules.spec.ts`).
import { describe, expect, it, vi } from 'vitest';
import type { StockIssueReturnRef } from './stock-issue-returns';

const ISSUE = '64a0000000000000000000f3';
const posted = (number: string): StockIssueReturnRef => ({
  id: '64a0000000000000000000d9',
  number,
  postedAt: new Date('2027-01-03T10:00:00.000Z'),
  branchId: '64a0000000000000000000b1',
  hasDamaged: false,
});

/** A fresh copy of the module, so no other case's registrant is in it. */
const fresh = async () => {
  vi.resetModules();
  return import('./stock-issue-returns');
};

describe('what was posted of an issue', () => {
  it('is no return while no feature posts them', async () => {
    const { stockIssueReturnsOf } = await fresh();
    expect(await stockIssueReturnsOf(ISSUE)).toEqual([]);
  });

  it('is what the registrant answers, asked of that issue', async () => {
    const { stockIssueReturnsOf, registerStockIssueReturnReader } = await fresh();
    const answer = [posted('RTN-2027-000001'), posted('RTN-2027-000002')];
    const asked = vi.fn(() => Promise.resolve(answer));
    registerStockIssueReturnReader(asked);
    expect(await stockIssueReturnsOf(ISSUE)).toBe(answer);
    expect(asked.mock.calls).toEqual([[ISSUE]]);
  });

  it('has one reader, the last that registered: two answers could not be told apart', async () => {
    const { stockIssueReturnsOf, registerStockIssueReturnReader } = await fresh();
    const first = vi.fn(() => Promise.resolve([posted('RTN-2027-000001')]));
    registerStockIssueReturnReader(first);
    registerStockIssueReturnReader(() => Promise.resolve([posted('RTN-2027-000002')]));
    expect(await stockIssueReturnsOf(ISSUE)).toEqual([posted('RTN-2027-000002')]);
    expect(first).not.toHaveBeenCalled();
  });

  it('fails when the reader fails, and is never read as none', async () => {
    const { stockIssueReturnsOf, registerStockIssueReturnReader } = await fresh();
    registerStockIssueReturnReader(() => Promise.reject(new Error('the read failed')));
    await expect(stockIssueReturnsOf(ISSUE)).rejects.toThrow('the read failed');
  });
});
