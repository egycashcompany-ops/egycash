// The chip of the one goods receipt a link asked the returns' register about (P5.W4a), proven against what it
// renders and what it asks: the number by a row of the list, else by the receipt's own record, which is
// asked over an empty list alone and by whoever may open one; else that one was asked about. What the
// register does with its button is its own spec's.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as QueriesModule from '../api/goods-receipts-queries';
import { goodsReceiptKey } from '../api/administration-keys';
import { useGoodsReceipt } from '../api/goods-receipts-queries';
import { receiptPosted } from '../goods-receipt-fixtures';
import { ar, renderScreen, text } from '../screen-fixtures';
import { ReceiptChip } from './ReceiptChip';

vi.mock('../api/goods-receipts-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof QueriesModule>();
  return { ...actual, useGoodsReceipt: vi.fn(actual.useGoodsReceipt) };
});

const P = 'administration.supplierReturns.filters';
const VIEW = 'administrationGoodsReceipt.view';

const chip = (
  over: Partial<Parameters<typeof ReceiptChip>[0]> = {},
  keys: string[] = [],
  number: string | null = 'GRN-2026-000009',
): string =>
  renderScreen({
    element: <ReceiptChip id="gr-1" ofRow={undefined} noRow={false} onClear={vi.fn()} {...over} />,
    route: '/',
    path: '/',
    keys,
    seed: [[goodsReceiptKey('gr-1'), receiptPosted({ number })]],
  });
const asked = (): unknown => vi.mocked(useGoodsReceipt).mock.lastCall?.[0];

beforeEach(() => {
  vi.mocked(useGoodsReceipt).mockClear();
});

describe('the chip of the receipt a link asked about', () => {
  it('is not there while none was asked about', () => {
    expect(chip({ id: '' })).toBe('');
  });

  it('says the number by a row, in its own direction, and asks no record for it', () => {
    const html = chip({ ofRow: 'GRN-2026-000001' }, [VIEW]);
    expect(html).toContain('data-link-chip="receipt"');
    expect(text(html)).toBe(`${ar(`${P}.receiptIs`)} GRN-2026-000001`);
    expect(html).toContain('<span dir="ltr" class="whitespace-nowrap">GRN-2026-000001</span>');
    expect(html).toContain(`aria-label="${ar(`${P}.clearReceipt`)}"`);
    expect(asked()).toBe('');
  });

  it('asks the receipt’s record over an empty list, of whoever may open one', () => {
    expect(text(chip({ noRow: true }, [VIEW]))).toBe(`${ar(`${P}.receiptIs`)} GRN-2026-000009`);
    expect(asked()).toBe('gr-1');
    // Whoever reads the returns alone would be refused, so it is not asked.
    expect(text(chip({ noRow: true }, ['administrationSupplierReturn.view']))).toBe(
      ar(`${P}.receipt`),
    );
    expect(asked()).toBe('');
  });

  it('says that a receipt was asked about, until a number is known or where it has none', () => {
    expect(text(chip({}, [VIEW]))).toBe(ar(`${P}.receipt`));
    expect(text(chip({ noRow: true }, [VIEW], null))).toBe(ar(`${P}.receipt`));
  });
});
