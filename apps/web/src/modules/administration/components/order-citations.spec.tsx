// The purchase orders another document names (P4 plan §9.4), proven against what they render: one row
// per order in the API's order, its number or the words of an order without one as the link to its
// record, its status beside it and never twice, and what has arrived of one that was sent, where the row
// carries it (P5.W5a); the card that holds them, which says how many, says none in words, and is not drawn
// for a reader who may open no order; and, on an RFQ, the suppliers its award still has something to order
// from, each with the way to write its order (P4.W2).
import { describe, expect, it, vi } from 'vitest';
import type * as ButtonModule from '../../../shared/ui/Button';
import {
  ADMINISTRATION_PURCHASE_ORDER_RECEIPT_STATUSES,
  ADMINISTRATION_PURCHASE_ORDER_STATUSES,
  type AdministrationPurchaseOrderRefDto,
  type AdministrationPurchaseRequestOrderDto,
} from '@ecms/contracts';
import { awardLine, orderRef, orderableAward } from '../purchase-order-fixtures';
import { ar, renderScreen, text } from '../screen-fixtures';
import { OrdersCard, SuppliersToOrder } from './OrderCitations';

const page = vi.hoisted(() => ({
  navigate: vi.fn(),
  /** The buttons as the last drawing drew them. */
  buttons: [] as Record<string, unknown>[],
}));
vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useNavigate: () => page.navigate,
}));
vi.mock('../../../shared/ui/Button', async (importOriginal) => {
  const actual = await importOriginal<typeof ButtonModule>();
  return {
    ...actual,
    Button: (props: Parameters<typeof actual.Button>[0]) => {
      page.buttons.push({ ...props });
      return actual.Button(props);
    },
  };
});

const P = 'administration.purchaseOrders';
const VIEW = 'administrationPurchaseOrder.view';
const APPROVE = 'administrationPurchaseOrder.approve';

const drawn = (
  orders: (AdministrationPurchaseOrderRefDto | AdministrationPurchaseRequestOrderDto)[],
  keys: string[] = [VIEW],
): string =>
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

  it('say beside its status what has arrived of an order that was sent, and of no other (P5.W5a)', () => {
    const NUMBER = 'PO-2026-000007';
    const saysOf = (order: Parameters<typeof drawn>[0][number]): string =>
      text(rows(drawn([order]))[0]?.[1] ?? '');
    for (const status of ADMINISTRATION_PURCHASE_ORDER_STATUSES) {
      const pill = ar(`${P}.status.${status}`);
      for (const receiptStatus of ADMINISTRATION_PURCHASE_ORDER_RECEIPT_STATUSES) {
        const supply =
          status === 'issued' || status === 'closed'
            ? ar(`${P}.receiptStatus.${receiptStatus}`)
            : '';
        expect(
          saysOf({ ...orderRef({ status }), receiptStatus }),
          `${status} ${receiptStatus}`,
        ).toBe(`${NUMBER}${pill}${supply}`);
      }
      // An RFQ's orders carry none, and none is made up for them.
      expect(saysOf(orderRef({ status })), status).toBe(`${NUMBER}${pill}`);
    }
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

  it('has what its page puts under the orders, once and last, whether there are any or none', () => {
    for (const orders of [[], [orderRef()]]) {
      const html = renderScreen({
        element: (
          <OrdersCard orders={orders} className="x">
            <p data-under="" />
          </OrdersCard>
        ),
        route: '/',
        path: '/',
        keys: [VIEW],
      });
      expect(html.split('data-under')).toHaveLength(2);
      const said = orders.length === 0 ? ar(`${P}.citations.none`) : 'PO-2026-000007';
      expect(html.indexOf('data-under')).toBeGreaterThan(html.indexOf(said));
    }
  });
});

describe('the suppliers with something left to order (P4.W2)', () => {
  const [first] = orderableAward([awardLine()]).offers;
  if (first === undefined) throw new Error('no offer');
  const nothing = { ...awardLine(), orderedQty: 10, orderableQty: 0 };
  const second = {
    ...first,
    quotationId: 'q-2',
    supplier: { supplierId: 's-2', code: 'SUP-00002', name: { ar: 'مورد ثانٍ', en: 'Second' } },
  };
  const offered = (offers: (typeof first)[]): string => {
    page.buttons = [];
    return renderScreen({
      element: <SuppliersToOrder rfqId="rfq-1" offers={offers} />,
      route: '/',
      path: '/',
      keys: [VIEW],
    });
  };
  const listed = (html: string): string[] =>
    [...html.matchAll(/data-order-supplier="([^"]*)"/gu)].map((m) => m[1] ?? '');

  it('are named, each by its name and its code, and one whose lines are all on orders is not', () => {
    const html = offered([first, second, { ...second, quotationId: 'q-3', lines: [nothing] }]);
    expect(listed(html)).toEqual(['q-1', 'q-2']);
    expect(html).toMatch(new RegExp(`<h4[^>]*>${ar(`${P}.toOrder.title`)}</h4>`, 'u'));
    // Whole, however long: it wraps, for a phone has no way to a tooltip.
    expect(html).toContain('<span dir="auto">المورد الأول</span>');
    expect(html).toMatch(/<span dir="ltr" class="whitespace-nowrap font-mono">SUP-00002<\/span>/u);
    // One of its lines has some left.
    expect(listed(offered([{ ...first, lines: [nothing, awardLine()] }]))).toEqual(['q-1']);
  });

  it('open the editor on that supplier’s offer, by a button that says whose order it writes', () => {
    offered([first, second]);
    const write = ar(`${P}.acts.write`);
    const button = page.buttons.find((props) => props['aria-label'] === `${write} — مورد ثانٍ`);
    expect(button?.children).toBe(write);
    (button?.onClick as () => void)();
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith(
      '/administration/purchase-orders/new?rfqId=rfq-1&quotationId=q-2',
    );
  });

  it('are nothing at all, their heading included, once nothing is left of anyone’s', () => {
    expect(offered([{ ...first, lines: [nothing] }])).toBe('');
    expect(offered([])).toBe('');
  });
});
