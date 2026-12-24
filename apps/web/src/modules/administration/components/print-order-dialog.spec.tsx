// The print of a purchase order that was printed before (P4 plan §8.3), proven against what its dialog
// renders: how many papers there are and when the last one was, on Cairo's clock; and the confirm, which
// closes the dialog and prints within the click, since a tab opened after anything is awaited is one a
// browser refuses.
//
// The suite runs in node with no DOM, so nothing is pressed in a page: the frame is watched, and a case
// runs what its confirm would.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { formatBusinessDateTime, formatNumber } from '../../../shared/lib/format';
import { orderDetail } from '../purchase-order-fixtures';
import { ar, renderScreen, text } from '../screen-fixtures';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
import { PrintOrderDialog } from './PrintOrderDialog';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});
vi.mock('./AdministrationDialogFrame', async (importOriginal) => {
  const actual = await importOriginal<{ AdministrationDialogFrame: (props: never) => unknown }>();
  return {
    ...actual,
    AdministrationDialogFrame: vi.fn((props: never) => actual.AdministrationDialogFrame(props)),
  };
});

const P = 'administration.purchaseOrders';
const frame = vi.mocked(AdministrationDialogFrame);
const onClose = vi.fn();
const onPrint = vi.fn();

const drawn = (open = true, printCount = 3): string =>
  renderScreen({
    element: (
      <PrintOrderDialog
        open={open}
        onClose={onClose}
        // 22:30 in UTC on the 19th is half past midnight on the 20th in Cairo.
        order={orderDetail({ printCount, lastPrintedAt: '2026-12-19T22:30:00.000Z' })}
        onPrint={onPrint}
      />
    ),
    route: '/',
    path: '/',
    keys: ['administrationPurchaseOrder.print'],
  });

beforeEach(() => vi.clearAllMocks());

describe('the print of an order printed before', () => {
  it('says that each new print carries its number, how many there are, and when the last one was', () => {
    const html = drawn(true, 1250);
    expect(html).toContain(ar(`${P}.acts.print`));
    expect(html).toContain(ar(`${P}.dialogs.print.body`));
    const last = formatBusinessDateTime('2026-12-19T22:30:00.000Z', 'ar');
    expect(last).toMatch(/12:30/u);
    const prints = text(html.split('data-order-prints=""')[1]?.split('</dl>')[0] ?? '');
    expect(prints).toContain(`${ar(`${P}.fields.printCount`)}${formatNumber(1250, 'ar')}`);
    expect(prints).toContain(`${ar(`${P}.fields.lastPrintedAt`)}${last}`);
  });

  it('is confirmed by «طباعة», which nothing holds, and is not there until it is asked for', () => {
    drawn();
    expect(frame.mock.lastCall?.[0]).toMatchObject({
      saveLabel: ar('common.print'),
      busy: false,
      error: null,
    });
    expect(frame.mock.lastCall?.[0].saveDisabled).toBeUndefined();
    expect(text(drawn(false))).toBe('');
  });

  it('closes and prints within the click, once, and does neither before it', () => {
    const order: string[] = [];
    onClose.mockImplementation(() => void order.push('close'));
    onPrint.mockImplementation(() => void order.push('print'));
    drawn();
    expect(order).toEqual([]);
    const { required, onSave } = frame.mock.lastCall?.[0] ?? {};
    if (required === undefined || onSave === undefined) throw new Error('no dialog was drawn');
    required.guard(onSave)();
    // Read in the same tick: nothing was awaited.
    expect(order).toEqual(['close', 'print']);
  });
});
