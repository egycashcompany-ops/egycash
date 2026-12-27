// The print of a purchase order (P4 plan §8.3) or of a goods receipt (P5 plan §8.1) that was printed before,
// proven against what its dialog renders: each document's own title and words; how many papers there are and
// when the last one was, on Cairo's clock; and the confirm, which closes the dialog and prints within the
// click, since a tab opened after anything is awaited is one a browser refuses. How the page knows them is
// `act-dialog-hooks.spec.ts`'s.
//
// The suite runs in node with no DOM, so nothing is pressed in a page: the frame is watched, and a case
// runs what its confirm would.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { formatBusinessDateTime, formatNumber } from '../../../shared/lib/format';
import { ar, renderScreen, text } from '../screen-fixtures';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
import { PrintOrderDialog, type PrintsSoFar } from './PrintOrderDialog';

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
const G = 'administration.goodsReceipts';
const frame = vi.mocked(AdministrationDialogFrame);
const onClose = vi.fn();
const onPrint = vi.fn();

const drawn = (open = true, prints: Partial<PrintsSoFar> = {}, of = P): string =>
  renderScreen({
    element: (
      <PrintOrderDialog
        open={open}
        onClose={onClose}
        title={ar(`${of}.acts.print`)}
        body={ar(`${of}.dialogs.print.body`)}
        // 22:30 in UTC on the 19th is half past midnight on the 20th in Cairo.
        prints={{ count: 3, lastAt: '2026-12-19T22:30:00.000Z', unsure: false, ...prints }}
        onPrint={onPrint}
      />
    ),
    route: '/',
    path: '/',
    keys: ['administrationPurchaseOrder.print'],
  });

beforeEach(() => vi.clearAllMocks());

describe('the print of a document printed before', () => {
  it('says that each new print carries its number, how many there are, and when the last one was', () => {
    const html = drawn(true, { count: 1250 });
    expect(html).toContain(ar(`${P}.acts.print`));
    expect(html).toContain(ar(`${P}.dialogs.print.body`));
    const last = formatBusinessDateTime('2026-12-19T22:30:00.000Z', 'ar');
    expect(last).toMatch(/12:30/u);
    const prints = text(html.split('data-order-prints=""')[1]?.split('</dl>')[0] ?? '');
    expect(prints).toContain(`${ar(`${P}.fields.printCount`)}${formatNumber(1250, 'ar')}`);
    expect(prints).toContain(`${ar(`${P}.fields.lastPrintedAt`)}${last}`);
    expect(html).not.toContain('data-order-print-unsure');
  });

  it('speaks of a goods receipt in its own words, over the same count', () => {
    const html = drawn(true, {}, G);
    expect(frame.mock.lastCall?.[0].title).toBe('طباعة إذن الاستلام');
    expect(html).toContain('طُبع إذن الاستلام هذا من قبل، وتحمل كل طباعة جديدة رقم نسختها.');
    expect(html).not.toContain('أمر الشراء');
    expect(text(html.split('data-order-prints=""')[1] ?? '')).toContain(
      `${ar(`${P}.fields.printCount`)}${formatNumber(3, 'ar')}`,
    );
  });

  it('leaves out a last day that is not known yet', () => {
    const html = drawn(true, { count: 2, lastAt: null });
    expect(html).toContain(ar(`${P}.dialogs.print.body`));
    expect(html).not.toContain(ar(`${P}.fields.lastPrintedAt`));
  });

  it('says that one more may have been counted, and never that the order was printed when it may not be', () => {
    const unsure = ar(`${P}.dialogs.print.unsure`);
    const again = drawn(true, { unsure: true });
    expect(again).toContain(unsure);
    expect(again).toContain(ar(`${P}.dialogs.print.body`));
    const first = drawn(true, { count: 0, lastAt: null, unsure: true });
    expect(first).toContain(unsure);
    expect(first).not.toContain(ar(`${P}.dialogs.print.body`));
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
