// The purchase orders another document names (P4 plan §9.4), proven against what they render: one row
// per order in the API's order, its number or the words of an order without one as the link to its
// record, its status beside it and never twice; and the card that holds them, which says how many, says
// none in words, and is not drawn for a reader who may open no order.
import { describe, expect, it } from 'vitest';
import { type AdministrationPurchaseOrderRefDto } from '@ecms/contracts';
import { orderRef } from '../purchase-order-fixtures';
import { ar, renderScreen, text } from '../screen-fixtures';
import { OrdersCard } from './OrderCitations';

const P = 'administration.purchaseOrders';
const VIEW = 'administrationPurchaseOrder.view';
const APPROVE = 'administrationPurchaseOrder.approve';

const drawn = (orders: AdministrationPurchaseOrderRefDto[], keys: string[] = [VIEW]): string =>
  renderScreen({
    element: <OrdersCard orders={orders} className="lg:col-span-3" />,
    route: '/',
    path: '/',
    keys,
  });
/** Each row's markup, by the id it carries. */
const rows = (html: string): [id: string, markup: string][] =>
  html
    .split('data-order-citation="')
    .slice(1)
    .map((row) => [row.slice(0, row.indexOf('"')), `<${row}`]);

describe('the orders another document names', () => {
  it('are each a link by number, its status beside it, in the order they were sent', () => {
    const html = drawn([
      orderRef({ id: 'po-3', number: 'PO-2026-000009', status: 'pendingApproval' }),
      orderRef({ id: 'po-1', number: 'PO-2026-000004', status: 'rejected' }),
    ]);
    expect(rows(html).map(([id]) => id)).toEqual(['po-3', 'po-1']);
    const [, first] = rows(html)[0] ?? ['', ''];
    expect(first).toMatch(
      /<a class="[^"]*"[^>]* href="\/administration\/purchase-orders\/po-3"[^>]*><span dir="ltr" class="whitespace-nowrap font-mono text-xs">PO-2026-000009<\/span><\/a>/u,
    );
    expect(first).toContain(ar(`${P}.status.pendingApproval`));
    expect(rows(html)[1]?.[1]).toContain(ar(`${P}.status.rejected`));
  });

  it('say an order without a number in words, and «مسودة» once', () => {
    const html = drawn([
      orderRef({ id: 'po-d', number: null, status: 'draft' }),
      orderRef({ id: 'po-c', number: null, status: 'cancelled' }),
      // Returned to a draft: it kept its number, so its status is still to be said.
      orderRef({ id: 'po-r', number: 'PO-2026-000004', status: 'draft' }),
    ]);
    const [draft, cancelled, returned] = rows(html).map(([, markup]) => markup);
    expect(draft).toContain(`href="/administration/purchase-orders/po-d"`);
    expect(draft?.split(ar(`${P}.unnumbered`))).toHaveLength(2);
    expect(draft).not.toContain('dir="ltr"');
    expect(cancelled).toContain(ar(`${P}.noNumber`));
    expect(cancelled).toContain(ar(`${P}.status.cancelled`));
    expect(returned).toContain('PO-2026-000004');
    expect(returned).toContain(ar(`${P}.status.draft`));
  });
});

describe('the card they stand in', () => {
  it('says how many there are, and that none is within reach where there is none', () => {
    const two = text(drawn([orderRef(), orderRef({ id: 'po-2', number: 'PO-2026-000008' })]));
    expect(two).toContain(`${ar(`${P}.citations.title`)}2`);
    expect(two).not.toContain(ar(`${P}.citations.none`));
    const none = drawn([]);
    expect(text(none)).toBe(`${ar(`${P}.citations.title`)}${ar(`${P}.citations.none`)}`);
    expect(none).toContain('lg:col-span-3');
  });

  it('is drawn for whoever may open an order, by either key, and for nobody else', () => {
    expect(drawn([orderRef()], [APPROVE])).toContain('PO-2026-000007');
    // The API answers them an empty list, which would read as "there are none".
    for (const keys of [[], ['administrationRfq.view', 'administrationPurchaseRequest.view']]) {
      expect(drawn([], keys)).toBe('');
    }
  });
});
