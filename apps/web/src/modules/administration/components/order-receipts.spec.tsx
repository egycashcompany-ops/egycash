// The goods receipts on their order's record (P5.W5a), proven against what the card renders: a read that
// has not come, one that failed or was refused, with a retry and nothing it held, none written, and its
// rows, which outlive a re-read that failed and have it said under them; a posted receipt by its number, its
// status and its day, and a draft by whoever wrote it, never said twice to be one; each with its store and
// what was returned of it; a link only where the reader may open it, and none left out where they may not;
// in the server's order.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ButtonModule from '../../../shared/ui/Button';
import type * as ErrorModule from '../../../shared/ui/states/ErrorState';
import { ErrorCodes, type AdministrationOrderGoodsReceiptDto } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { ApiError } from '../../../shared/lib/api-client';
import { ErrorState, panelMessage } from '../../../shared/ui/states/ErrorState';
import { orderReceipt, receiptReturn } from '../goods-receipt-fixtures';
import { formatYmd } from '../lib/purchase-request-view';
import { ar, renderScreen, text } from '../screen-fixtures';
import { STORE } from '../stock-fixtures';
import { isolatedLabel } from './DocumentAttachments';
import { OrderReceipts, type OrderReceiptsRead } from './OrderReceipts';

const page = vi.hoisted(() => ({
  /** The buttons as the last drawing drew them. */
  buttons: [] as Record<string, unknown>[],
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
vi.mock('../../../shared/ui/states/ErrorState', async (importOriginal) => {
  const actual = await importOriginal<typeof ErrorModule>();
  return { ...actual, ErrorState: vi.fn(actual.ErrorState) };
});

const SOURCE = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), 'OrderReceipts.tsx'),
  'utf8',
);
const P = 'administration.purchaseOrders.receipts';
const G = 'administration.goodsReceipts';
const TITLE = ar('administration.nav.goodsReceipts');
const POSTED = ar('administration.postingStatus.posted');
const DRAFT = ar('administration.postingStatus.draft');
const RETRY = ar('common.retry');
const NONE = ar(`${P}.none`);
const BEHIND = ar(`${P}.behind`);
const STORE_SAYS = `${STORE.name.ar} ${STORE.code}`;

const refetch = vi.fn(() => Promise.resolve());
const drawn = (read: Partial<OrderReceiptsRead> = {}): string => {
  page.buttons = [];
  return renderScreen({
    element: (
      <OrderReceipts
        read={{ data: undefined, error: null, isFetching: false, refetch, ...read }}
        className="lg:col-span-3"
      />
    ),
    route: '/',
    path: '/',
    keys: [],
  });
};
const listed = (...data: AdministrationOrderGoodsReceiptDto[]): string => drawn({ data });
/** Each row's markup. */
const rows = (html: string): string[] =>
  html
    .split('<li class="py-3 text-sm" data-order-receipt="">')
    .slice(1)
    .map((row) => row.split('</ul>')[0] ?? '');
const day = (ymd: string): string => formatYmd(ymd, 'ar');
const press = (label: string): void => {
  const button = page.buttons.find((props) => props.children === label);
  if (button === undefined) throw new Error(`no button «${label}»`);
  (button.onClick as () => void)();
};
const offline = new ApiError(ErrorCodes.INTERNAL, 'x', 503);

beforeEach(() => {
  vi.clearAllMocks();
});

describe('the read of an order’s receipts', () => {
  it('waits, and says nothing of receipts it does not know of', () => {
    const html = drawn({ isFetching: true });
    expect(text(html)).toBe(`${TITLE}${ar('common.loading')}`);
    expect(html).toContain('lg:col-span-3');
  });

  it('says in words one that failed, and one refused with nothing it held, each with a retry', () => {
    const refusals = [
      new ApiError(ErrorCodes.FORBIDDEN, 'x', 403),
      new ApiError(ErrorCodes.NOT_FOUND, 'x', 404),
    ];
    for (const read of [
      { error: offline },
      ...refusals.map((error) => ({ error, data: [orderReceipt()] })),
      ...refusals.map((error) => ({ error, data: [] })),
    ]) {
      const html = drawn(read);
      expect(html).toContain(panelMessage(read.error, 'ar'));
      expect(html).not.toContain('GRN-2026-000001');
      for (const word of [NONE, BEHIND]) expect(html).not.toContain(word);
      // Nor is what it held counted beside the title.
      expect(html).toMatch(new RegExp(`>${TITLE}</h3></div>`, 'u'));
      expect(html.split(RETRY)).toHaveLength(2);
      refetch.mockClear();
      vi.mocked(ErrorState).mock.lastCall?.[0].onRetry?.();
      expect(refetch).toHaveBeenCalledOnce();
    }
  });

  it('says that there is none, and counts them where there are any', () => {
    expect(text(listed())).toBe(`${TITLE}${NONE}`);
    expect(text(listed(orderReceipt(), orderReceipt({ id: 'gr-2' })))).toContain(`${TITLE}2`);
  });

  it('keeps what it held through a re-read that failed, and says so under it with a retry', () => {
    for (const [data, held] of [
      [[orderReceipt()], 'GRN-2026-000001'],
      [[], NONE],
    ] as const) {
      const html = drawn({ data, error: offline });
      expect(html).toContain(held);
      expect(html).toMatch(new RegExp(`<p role="alert"[^>]*>${BEHIND}</p>`, 'u'));
      expect(html.indexOf(BEHIND)).toBeGreaterThan(html.indexOf(held));
      expect(html).not.toContain(panelMessage(offline, 'ar'));
      refetch.mockClear();
      press(RETRY);
      expect(refetch).toHaveBeenCalledOnce();
      // While it is asked again, the button says so.
      expect(page.buttons.at(-1)?.loading).toBe(false);
      drawn({ data, error: offline, isFetching: true });
      expect(page.buttons.at(-1)?.loading).toBe(true);
    }
    const read = listed(orderReceipt());
    expect(read).not.toContain('role="alert"');
    expect(read).not.toContain(RETRY);
  });
});

describe('a goods receipt of the order', () => {
  it('is said by its number, its status, its day and its store once it is posted', () => {
    const [row] = rows(listed(orderReceipt()));
    expect(text(row ?? '')).toBe(`GRN-2026-000001${POSTED}${day('2026-12-20')}${STORE_SAYS}`);
    for (const whole of ['GRN-2026-000001', STORE.code]) {
      expect(row).toContain(
        `<span dir="ltr" class="whitespace-nowrap font-mono text-xs">${whole}</span>`,
      );
    }
    expect(row).toContain(`<span class="whitespace-nowrap">${day('2026-12-20')}</span>`);
    // Who wrote it is on its own record.
    expect(row).not.toContain('نادر حسني');
  });

  it('is named by whoever wrote it while it is a draft, once, and by its day alone once they are gone', () => {
    const draft = orderReceipt({ status: 'draft', number: null, day: '2026-12-21' });
    const words = translate('ar', `${G}.receivable.draftBy`, {
      name: isolatedLabel('نادر حسني'),
      day: day('2026-12-21'),
    });
    const [by, gone] = rows(listed(draft, { ...draft, writtenBy: null }));
    expect(text(by ?? '')).toBe(`${words}${STORE_SAYS}`);
    const nobody = translate('ar', `${G}.receivable.draftOf`, { day: day('2026-12-21') });
    expect(text(gone ?? '')).toBe(`${nobody}${STORE_SAYS}`);
    // «مسودة» is in the sentence, so no pill says it again.
    for (const row of [by, gone]) expect(row).not.toContain(`>${DRAFT}<`);
  });

  it('opens where the reader may open it, and is said the same where they may not', () => {
    const shut = { opens: false, id: null };
    const draft = { status: 'draft', number: null } as const;
    const all = rows(
      listed(
        orderReceipt(),
        orderReceipt({ ...draft, id: 'gr-2' }),
        // Two out of reach, which nothing tells apart.
        orderReceipt({ ...draft, ...shut }),
        orderReceipt({ ...draft, ...shut }),
        orderReceipt({ ...shut, number: 'GRN-2026-000004' }),
      ),
    );
    expect(all.map((row) => /href="([^"]*)"/u.exec(row)?.[1] ?? null)).toEqual([
      '/administration/goods-receipts/gr-1',
      '/administration/goods-receipts/gr-2',
      null,
      null,
      null,
    ]);
    expect(text(all[2] ?? '')).toBe(text(all[1] ?? ''));
    expect(all[4]).toContain('GRN-2026-000004');
    expect(all[4]).toContain(POSTED);
  });

  it('stands where the server put it, and is told by its place from one that has no id either', () => {
    const numbers = ['GRN-2026-000009', 'GRN-2026-000002', 'GRN-2026-000005'];
    const html = listed(...numbers.map((number) => orderReceipt({ number })));
    expect(rows(html).map((row) => /GRN-2026-\d+/u.exec(row)?.[0])).toEqual(numbers);
    // Two rows under one key would be drawn over each other as the list changes, which no markup shows.
    expect(SOURCE).toContain('<ReceiptRow key={i} receipt={receipt} />');
  });

  it('has its returns under it, and nothing where nothing was returned', () => {
    const returned = orderReceipt({
      returns: [receiptReturn(), receiptReturn({ id: 'sr-2', number: 'SRN-2026-000002' })],
    });
    const [one, two] = rows(listed(returned, orderReceipt({ number: 'GRN-2026-000002' })));
    expect(one?.match(/SRN-2026-\d+</gu)).toEqual(['SRN-2026-000001<', 'SRN-2026-000002<']);
    // Each opens its own record, for whoever may open it (P5.W4a).
    expect(one?.match(/supplier-returns\/[^"]+/gu)).toEqual([
      'supplier-returns/sr-1',
      'supplier-returns/sr-2',
    ]);
    expect(two).not.toContain('SRN-');
    expect(two).not.toContain('<ol');
  });
});
