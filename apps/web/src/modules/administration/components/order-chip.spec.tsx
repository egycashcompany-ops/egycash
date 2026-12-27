// The chip of the one purchase order a link asked a list of deliveries about (P5.W3a), proven against what
// it renders and what it asks: the number by a row of the list, else by the order's own record, which is
// asked over an empty list alone and by whoever may open an order; else that one was asked about. What the
// two lists do with its button is their own specs'.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as QueriesModule from '../api/purchase-orders-queries';
import { purchaseOrderKey } from '../api/administration-keys';
import { usePurchaseOrder } from '../api/purchase-orders-queries';
import { orderDetail } from '../purchase-order-fixtures';
import { ar, renderScreen, text } from '../screen-fixtures';
import { OrderChip } from './OrderChip';

vi.mock('../api/purchase-orders-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof QueriesModule>();
  return { ...actual, usePurchaseOrder: vi.fn(actual.usePurchaseOrder) };
});

const P = 'administration.goodsReceipts.filters';
const VIEW = 'administrationPurchaseOrder.view';
const APPROVE = 'administrationPurchaseOrder.approve';

const chip = (
  over: Partial<Parameters<typeof OrderChip>[0]> = {},
  keys: string[] = [],
  number: string | null = 'PO-2026-000009',
): string =>
  renderScreen({
    element: <OrderChip id="po-1" ofRow={undefined} noRow={false} onClear={vi.fn()} {...over} />,
    route: '/',
    path: '/',
    keys,
    seed: [[purchaseOrderKey('po-1'), orderDetail({ number })]],
  });
const asked = (): unknown => vi.mocked(usePurchaseOrder).mock.lastCall?.[0];

beforeEach(() => {
  vi.mocked(usePurchaseOrder).mockClear();
});

describe('the chip of the order a link asked about', () => {
  it('is not there while none was asked about', () => {
    expect(chip({ id: '' })).toBe('');
  });

  it('says the number by a row, in its own direction, and asks no record for it', () => {
    const html = chip({ ofRow: 'PO-2026-000001' }, [VIEW]);
    expect(html).toContain('data-link-chip="order"');
    expect(text(html)).toBe(`${ar(`${P}.orderIs`)} PO-2026-000001`);
    expect(html).toContain('<span dir="ltr" class="whitespace-nowrap">PO-2026-000001</span>');
    expect(html).toContain(`aria-label="${ar(`${P}.clearOrder`)}"`);
    expect(asked()).toBe('');
  });

  it('asks the order’s record over an empty list, of whoever may open one', () => {
    for (const key of [VIEW, APPROVE]) {
      expect(text(chip({ noRow: true }, [key])), key).toBe(`${ar(`${P}.orderIs`)} PO-2026-000009`);
      expect(asked(), key).toBe('po-1');
    }
    // A keeper holds no key of orders: the read would be refused, so it is not asked.
    expect(text(chip({ noRow: true }))).toBe(ar(`${P}.order`));
    expect(asked()).toBe('');
  });

  it('says that an order was asked about, until a number is known or where it has none', () => {
    expect(text(chip({}, [VIEW]))).toBe(ar(`${P}.order`));
    expect(text(chip({ noRow: true }, [VIEW], null))).toBe(ar(`${P}.order`));
  });
});
