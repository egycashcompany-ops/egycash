// One goods receipt's record, proven against what it renders (P5 plan §6.12, §9.4; P5.W3a): its number, or
// the words of one without, as the title under the register; the acts the server lists, the posting and the
// return among them (P5.W4b), and its paper, a preview or one of record, with the copy of it that was signed
// (P5.W6a); what a draft is warned of, each only while it is true, and its reader's own approval of the order
// once; its order, its store and the supplier's paper, who wrote it and how it ended; its files; its lines,
// with what is still to come on a draft alone and what its posting will ask for under it, what went back of
// them once something did, and their prices where the server tells them (P5.W4a); and its returns. A record
// outlives a re-read that failed, says so with a retry, and goes once one is refused.
//
// The suite runs in node with no DOM, so nothing is pressed in a page. React's `useState` is replaced
// by one that keeps which dialog is open in `state.open`, and the buttons and the dialog are watched: a case
// runs what a press would run, and draws the page again over what it left.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type * as ButtonModule from '../../../shared/ui/Button';
import type * as QueriesModule from '../api/goods-receipts-queries';
import type * as FilesModule from '../components/DocumentAttachments';
import type * as DialogsModule from '../components/GoodsReceiptActionDialogs';
import type * as PrintDialogModule from '../components/PrintOrderDialog';
import type * as ErrorModule from '../components/RecordErrorState';
import type * as SignedCopiesModule from '../components/StockDocumentSignedCopies';
import {
  ADMINISTRATION_DELIVERY_DOCUMENT_MAX_MB,
  ADMINISTRATION_DELIVERY_DOCUMENT_MIMES,
  ADMINISTRATION_POSTING_STATUSES,
  ADMINISTRATION_REJECTION_REASONS,
  ErrorCodes,
  type AdministrationGoodsReceiptDetailDto,
  type AdministrationGoodsReceiptNoteDto,
  type AdministrationGoodsReceiptPaperDto,
} from '@ecms/contracts';
import { directoryKey } from '../../../platform/directory';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatDate, formatMoney, formatNumber } from '../../../shared/lib/format';
import { openPrintWindow, writePrintWindow } from '../../../shared/lib/print-window';
import { StatusBadge } from '../../../shared/ui/Badge';
import { toast } from '../../../shared/ui/toast/toast-store';
import { goodsReceiptKey } from '../api/administration-keys';
import * as receiptsApi from '../api/goods-receipts-api';
import { useGoodsReceipt, usePrintGoodsReceipt } from '../api/goods-receipts-queries';
import { DocumentAttachments, isolatedLabel } from '../components/DocumentAttachments';
import {
  CancelGoodsReceiptDialog,
  PostGoodsReceiptDialog,
} from '../components/GoodsReceiptActionDialogs';
import { usePrintsSoFar } from '../components/PrintOrderDialog';
import { RecordErrorState } from '../components/RecordErrorState';
import { GoodsReceiptSignedCopy } from '../components/StockDocumentSignedCopies';
import {
  ENDED_ORDER_ACTS,
  receiptCancelled,
  receiptDraft,
  receiptLine,
  receiptPaper,
  receiptPosted,
  receiptPreview,
  receiptReturn,
} from '../goods-receipt-fixtures';
import { formatYmd } from '../lib/purchase-request-view';
import { STOCK_ADJUSTMENT_STATUS_TONE } from '../lib/stock-adjustment-view';
import { act } from '../purchase-request-fixtures';
import { signedCopy } from '../rfq-fixtures';
import { ar, headings, renderScreen, rowOf, text, withBranchChosen } from '../screen-fixtures';
import { evidenceFile } from '../stock-fixtures';
import { GoodsReceiptDetailPage } from './GoodsReceiptDetailPage';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});
const state = vi.hoisted(() => ({
  /** Which act's dialog the page holds open. */
  open: null as string | null,
  /** The page's own `useState(null)` is the first of a drawing. */
  asked: false,
}));
/** The buttons as the last drawing drew them, and where one of them led. */
const page = vi.hoisted(() => ({
  buttons: [] as Record<string, unknown>[],
  navigate: vi.fn(),
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    useState: (initial: unknown) => {
      if (initial !== null || state.asked) return actual.useState(initial);
      state.asked = true;
      return [
        state.open,
        (next: string | null | ((was: string | null) => string | null)) =>
          (state.open = typeof next === 'function' ? next(state.open) : next),
      ];
    },
  };
});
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
vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useNavigate: () => page.navigate,
}));
vi.mock('../components/GoodsReceiptActionDialogs', async (importOriginal) => {
  const actual = await importOriginal<typeof DialogsModule>();
  return {
    ...actual,
    CancelGoodsReceiptDialog: vi.fn(actual.CancelGoodsReceiptDialog),
    PostGoodsReceiptDialog: vi.fn(actual.PostGoodsReceiptDialog),
  };
});
vi.mock('../components/DocumentAttachments', async (importOriginal) => {
  const actual = await importOriginal<typeof FilesModule>();
  return { ...actual, DocumentAttachments: vi.fn(actual.DocumentAttachments) };
});
vi.mock('../components/PrintOrderDialog', async (importOriginal) => {
  const actual = await importOriginal<typeof PrintDialogModule>();
  return { ...actual, usePrintsSoFar: vi.fn(actual.usePrintsSoFar) };
});
vi.mock('../components/StockDocumentSignedCopies', async (importOriginal) => {
  const actual = await importOriginal<typeof SignedCopiesModule>();
  return { ...actual, GoodsReceiptSignedCopy: vi.fn(actual.GoodsReceiptSignedCopy) };
});
vi.mock('../components/RecordErrorState', async (importOriginal) => {
  const actual = await importOriginal<typeof ErrorModule>();
  return { ...actual, RecordErrorState: vi.fn(actual.RecordErrorState) };
});
vi.mock('../api/goods-receipts-api', async (importOriginal) => ({
  ...(await importOriginal<typeof receiptsApi>()),
  getGoodsReceipt: vi.fn(),
  fetchGoodsReceiptAttachment: vi.fn(),
  addGoodsReceiptAttachment: vi.fn(),
  removeGoodsReceiptAttachment: vi.fn(),
  printGoodsReceipt: vi.fn(),
}));
vi.mock('../api/goods-receipts-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof QueriesModule>();
  return {
    ...actual,
    useGoodsReceipt: vi.fn(actual.useGoodsReceipt),
    usePrintGoodsReceipt: vi.fn(actual.usePrintGoodsReceipt),
  };
});
vi.mock('../../../shared/lib/print-window', () => ({
  openPrintWindow: vi.fn(),
  writePrintWindow: vi.fn(),
}));

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'GoodsReceiptDetailPage.tsx'), 'utf8');

type Detail = AdministrationGoodsReceiptDetailDto;

const VIEW = 'administrationGoodsReceipt.view';
const CREATE = 'administrationGoodsReceipt.create';
const PRINT = 'administrationGoodsReceipt.print';
const ORDERS = 'administrationPurchaseOrder.view';
const RETURNS = 'administrationSupplierReturn.view';
const RETURN = 'administrationSupplierReturn.create';
const P = 'administration.goodsReceipts';
const STOCK = 'administration.stockAdjustments';
const ORDER = 'administration.purchaseOrders';

const profile = (userId: string, name: string, en: string) =>
  [
    directoryKey(userId),
    {
      userId,
      displayName: { ar: name, en },
      avatarFileId: null,
      jobTitle: null,
      department: null,
      branch: null,
      active: true,
      workEmail: null,
    },
  ] as const;
/** The keeper and the manager as the platform's directory answers for them. */
const PEOPLE = [
  profile('u-keeper', 'سامي ناصر', 'Samy Nasser'),
  profile('u-manager', 'كريم فؤاد', 'Karim Fouad'),
];

const render = (
  receipt: Detail | null = receiptPosted(),
  keys: string[] = [VIEW],
  {
    failure,
    rereading = false,
  }: {
    /** What the last read of the record met, over the one held: a re-read that came to nothing. */
    failure?: Error;
    rereading?: boolean;
  } = {},
): string => {
  state.asked = false;
  page.buttons = [];
  const key = goodsReceiptKey('gr-1');
  return renderScreen({
    element: <GoodsReceiptDetailPage />,
    route: '/administration/goods-receipts/:id',
    path: '/administration/goods-receipts/gr-1',
    keys,
    seed: [...(receipt === null ? [] : [[key, receipt] as const]), ...PEOPLE],
    fetching: rereading ? [key] : [],
    failing: receipt === null || failure !== undefined ? [key] : [],
    failure: failure ?? new Error('boom'),
  });
};

const press = (by: string, value: string): void => {
  const button = page.buttons.find((props) => props[by] === value);
  if (button === undefined) throw new Error(`no button «${value}»`);
  (button.onClick as () => void)();
};

/** The `<dd>` under the `<dt>` that says `label`, as markup. */
const factMarkup = (html: string, label: string): string => {
  const at = html.indexOf(`>${label}</dt>`);
  expect(at, label).toBeGreaterThan(-1);
  return /<dd\b[^>]*>([\s\S]*?)<\/dd>/u.exec(html.slice(at))?.[1] ?? '';
};
const fact = (html: string, label: string): string => text(factMarkup(html, label));
/** How it ended, as label and value. */
const stamps = (html: string): [string, string][] =>
  [
    ...(html.split('data-receipt-stamps')[1]?.split('</dl>')[0] ?? '').matchAll(
      /<dt[^>]*>([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/gu,
    ),
  ].map((m) => [text(m[1] ?? ''), text(m[2] ?? '')]);
const actsIn = (html: string): string[] =>
  [...html.matchAll(/<button[^>]*data-receipt-act="([a-zA-Z]+)"[^>]*>/gu)].map(
    (m) => `${m[1] as string}:${m[0].includes('disabled=""') ? 'off' : 'on'}`,
  );
/** The reasons said in words, in order. */
const reasonsIn = (html: string): string[] =>
  [...html.matchAll(/data-act-reason=""[^>]*>([^<]*)</gu)].map((m) => m[1] ?? '');
/** What is said in amber above a draft: which note, its words, and the receipt it opens. */
const notesIn = (html: string): { of: string; words: string; opens: string | null }[] =>
  [...html.matchAll(/<p role="note" data-receipt-note="([a-zA-Z]+)"[^>]*>([\s\S]*?)<\/p>/gu)].map(
    ([, of = '', inner = '']) => ({
      of,
      words: text(inner),
      opens: /href="([^"]*)"/u.exec(inner)?.[1] ?? null,
    }),
  );
const headerOf = (html: string): string => html.slice(0, html.indexOf('<h3'));
const s = (key: string): string => ar(`${STOCK}.fields.${key}`);
const title = (html: string): string => text(/<h1[^>]*>([\s\S]*?)<\/h1>/u.exec(html)?.[1] ?? '');

beforeEach(() => {
  state.open = null;
  vi.clearAllMocks();
});

describe('the receipt’s record', () => {
  it('is titled with its number, under the register, its status beside it', () => {
    const html = render();
    expect(title(html)).toBe('GRN-2026-000001');
    for (const to of ['/administration', '/administration/goods-receipts']) {
      expect(html, to).toContain(`href="${to}"`);
    }
    expect(title(render(receiptDraft()))).toBe(ar(`${STOCK}.unnumbered`));
    expect(title(render(receiptCancelled()))).toBe(ar(`${STOCK}.noNumber`));
    for (const status of ADMINISTRATION_POSTING_STATUSES) {
      expect(headerOf(render(receiptPosted({ status }))), status).toContain(
        renderToStaticMarkup(
          <StatusBadge
            tone={STOCK_ADJUSTMENT_STATUS_TONE[status]}
            label={ar(`administration.postingStatus.${status}`)}
          />,
        ),
      );
    }
  });

  it('is mounted afresh for each receipt, and stays within a phone', () => {
    expect(SOURCE).toContain('return <GoodsReceiptRecord key={id} id={id} />;');
    expect(SOURCE).toContain('<div className="grid grid-cols-1 gap-4 lg:grid-cols-3">');
  });

  it('says in the shared panel that it could not be read, with a retry, or is out of reach', async () => {
    const read = vi.mocked(receiptsApi.getGoodsReceipt);
    read.mockResolvedValue(receiptPosted());
    expect(render(null)).toContain(ar('common.retry'));
    vi.mocked(RecordErrorState).mock.lastCall?.[0].onRetry();
    await vi.waitFor(() => expect(read).toHaveBeenCalledWith('gr-1'));
    expect(render(null)).not.toContain('<h1');
    for (const status of [403, 404]) {
      const gone = render(receiptPosted(), [VIEW], { failure: new ApiError('X', 'x', status) });
      expect(gone, String(status)).not.toContain('<h1');
      expect(gone, String(status)).toContain(ar('common.retry'));
    }
    const missing = new ApiError(ErrorCodes.NOT_FOUND, 'x', 404);
    expect(withBranchChosen(() => render(null, [VIEW], { failure: missing }))).toContain(
      `${errorMessage(missing, 'ar')} ${ar('administration.refusals.otherBranch')}`,
    );
  });

  it('stays through a re-read that failed, and says so above itself with a retry', async () => {
    const reread = vi.mocked(receiptsApi.getGoodsReceipt);
    reread.mockResolvedValue(receiptPosted());
    const html = render(receiptPosted(), [VIEW], {
      failure: new ApiError(ErrorCodes.INTERNAL, 'x', 503),
    });
    expect(title(html)).toBe('GRN-2026-000001');
    expect(html).toMatch(/<div role="alert" data-receipt-unread=""/u);
    expect(html).toContain(ar(`${P}.unread`));
    press('children', ar('common.retry'));
    await vi.waitFor(() => expect(reread).toHaveBeenCalledWith('gr-1'));
    // Pressed, it shows that it is reading until that answers.
    for (const rereading of [false, true]) {
      render(receiptPosted(), [VIEW], { failure: new Error('boom'), rereading });
      expect(page.buttons.find((one) => one.children === ar('common.retry'))?.loading).toBe(
        rereading,
      );
    }
    expect(render()).not.toContain('data-receipt-unread');
  });
});

describe('its acts', () => {
  it('are what the server listed, the posting the first of them to the eye, and none on one that ended', () => {
    const offered = act('return', RETURN);
    expect(actsIn(render(receiptDraft(), [VIEW, CREATE]))).toEqual([
      'edit:on',
      'post:on',
      'cancel:on',
    ]);
    const drawn = [...page.buttons];
    expect(
      actsIn(render(receiptPosted({ availableActions: [offered] }), [VIEW, RETURNS, RETURN])),
    ).toEqual(['return:on']);
    drawn.push(...page.buttons);
    for (const key of ['edit', 'post', 'cancel', 'return']) {
      const button = drawn.find((props) => props['data-receipt-act'] === key);
      expect(button, key).toMatchObject({
        variant: key === 'post' ? 'primary' : 'secondary',
        children: ar(`${P}.acts.${key}`),
      });
    }
    // The server's list decides, whatever the reader's keys and the status say.
    for (const ended of [
      receiptPosted(),
      receiptCancelled(),
      receiptDraft({ availableActions: [] }),
    ])
      expect(actsIn(render(ended, [VIEW, CREATE])), ended.status).toEqual([]);
  });

  it('open the draft’s own form from the edit, and no dialog', () => {
    render(receiptDraft(), [VIEW, CREATE]);
    press('data-receipt-act', 'edit');
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith(
      '/administration/goods-receipts/gr-1/edit',
    );
    expect(state.open).toBeNull();
  });

  it('hold the posting for each reason the server gives, said in words once and not in the title alone', () => {
    for (const reason of ['separationOfDuties', 'notReceivable', 'outOfReach']) {
      const listed = [act('edit', CREATE), act('post', CREATE, reason), act('cancel', CREATE)];
      const html = render(receiptDraft({ availableActions: listed }), [VIEW, CREATE]);
      const why = ar(`${P}.reasons.${reason}`);
      expect(actsIn(html), reason).toEqual(['edit:on', 'post:off', 'cancel:on']);
      expect(reasonsIn(headerOf(html)), reason).toEqual([why]);
      expect(why).not.toContain(P);
    }
    // One whose lines lack a reason is posted all the same: the server says which.
    const reasonless = receiptLine({ acceptedQty: 40, rejectedQty: 10, reasonCode: null });
    expect(actsIn(render(receiptDraft({ lines: [reasonless] }), [VIEW, CREATE]))).toContain(
      'post:on',
    );
  });

  it('open a new return of this very receipt, for whoever may open the page it is written on', () => {
    const posted = receiptPosted({ availableActions: [act('return', RETURN)] });
    render(posted, [VIEW, RETURNS, RETURN]);
    press('data-receipt-act', 'return');
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith(
      '/administration/supplier-returns/new?goodsReceiptId=gr-1',
    );
    expect(state.open).toBeNull();
    // The server lists it by the key that writes one alone; that page asks the key of the returns too.
    const html = render(posted, [VIEW, RETURN]);
    expect(actsIn(html)).toEqual([]);
    expect(reasonsIn(html)).toEqual([]);
    const held = receiptPosted({ availableActions: [act('return', RETURN, 'outOfReach')] });
    expect(actsIn(render(held, [VIEW, RETURNS, RETURN]))).toEqual(['return:off']);
  });

  it('say in words, once, why the server holds one', () => {
    const why = ar(`${P}.reasons.outOfReach`);
    const held = render(
      receiptDraft({
        availableActions: [act('edit', CREATE, 'outOfReach'), act('cancel', CREATE, 'outOfReach')],
      }),
      [VIEW, CREATE],
    );
    expect(actsIn(held)).toEqual(['edit:off', 'cancel:off']);
    expect(reasonsIn(headerOf(held))).toEqual([why]);
    expect(held).toContain(`title="${why}"`);
    expect(reasonsIn(render(receiptDraft(), [VIEW, CREATE]))).toEqual([]);
    // Once its order takes no more goods, two of them are: the cancel is how the draft is let go.
    const ended = render(receiptDraft({ availableActions: ENDED_ORDER_ACTS }), [VIEW, CREATE]);
    expect(actsIn(ended)).toEqual(['edit:off', 'post:off', 'cancel:on']);
    expect(reasonsIn(headerOf(ended))).toEqual([ar(`${P}.reasons.notReceivable`)]);
  });

  it.each([
    ['post', PostGoodsReceiptDialog],
    ['cancel', CancelGoodsReceiptDialog],
  ])('open the dialog of the %s on the live record, and close it alone', (key, watched) => {
    const receipt = receiptDraft();
    const dialog = vi.mocked(watched);
    render(receipt);
    expect(dialog.mock.lastCall?.[0].open).toBe(false);
    press('data-receipt-act', key);
    expect(render(receipt)).toContain('role="dialog"');
    expect(dialog.mock.lastCall?.[0]).toMatchObject({ open: true, receipt });
    const close = dialog.mock.lastCall?.[0].onClose;
    close?.();
    expect(state.open).toBeNull();
    // An answer that comes once it was closed leaves alone the one opened since.
    state.open = 'another';
    close?.();
    expect(state.open).toBe('another');
  });

  it('are told how the record was last read: failed, being read, or waiting for the connection', () => {
    const told = (): unknown[] =>
      [
        PostGoodsReceiptDialog,
        CancelGoodsReceiptDialog,
        DocumentAttachments,
        GoodsReceiptSignedCopy,
      ].map((watched) => {
        const { unread, rereading } = vi.mocked(watched as typeof CancelGoodsReceiptDialog).mock
          .lastCall?.[0] ?? { unread: undefined, rereading: undefined };
        return { unread, rereading };
      });
    const all = (read: unknown): unknown[] => [read, read, read, read];
    render(receiptDraft());
    expect(told()).toEqual(all({ unread: false, rereading: false }));
    render(receiptDraft(), [VIEW], { failure: new ApiError(ErrorCodes.INTERNAL, 'x', 503) });
    expect(told()).toEqual(all({ unread: true, rereading: false }));
    render(receiptDraft(), [VIEW], { rereading: true });
    expect(told()).toEqual(all({ unread: false, rereading: true }));
    // The connection dropped with the answer: the re-read is held until it is back, and read nothing.
    vi.mocked(useGoodsReceipt).mockReturnValueOnce({
      data: receiptDraft(),
      isPending: false,
      isFetching: false,
      isPaused: true,
      error: null,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useGoodsReceipt>);
    render(receiptDraft());
    expect(told()).toEqual(all({ unread: false, rereading: true }));
  });
});

describe('its paper (P5.W6a)', () => {
  const mayPrint = [act('print', PRINT)];
  const open = vi.mocked(openPrintWindow);
  const written = vi.mocked(writePrintWindow);
  const asked = vi.mocked(receiptsApi.printGoodsReceipt);
  const said = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
  const FAILED = ar('administration.rfqs.paper.failed');
  const COUNTED = ar(`${P}.paper.maybeCounted`, { number: 'GRN-2026-000001' });
  const broken = new ApiError(ErrorCodes.INTERNAL, 'x', 503);
  const printed = (count = 1): Detail =>
    receiptPosted({
      availableActions: mayPrint,
      printCount: count,
      lastPrintedAt: '2026-12-21T09:00:00.000Z',
    });
  beforeEach(() => {
    open.mockReset().mockReturnValue({ close: vi.fn() } as unknown as Window);
    written.mockReset();
    asked.mockReset().mockResolvedValue(receiptPaper());
  });

  it('is offered between the other acts, in the look of the others, and held in words', () => {
    const drafted = receiptDraft({
      availableActions: [
        act('edit', CREATE),
        act('post', CREATE),
        act('cancel', CREATE),
        ...mayPrint,
      ],
    });
    expect(actsIn(render(drafted, [VIEW, CREATE, PRINT]))).toEqual([
      'edit:on',
      'post:on',
      'cancel:on',
      'print:on',
    ]);
    expect(page.buttons.find((props) => props['data-receipt-act'] === 'print')).toMatchObject({
      size: 'sm',
      variant: 'secondary',
      children: 'طباعة إذن الاستلام',
    });
    const listed = [act('print', PRINT), act('signedCopy', CREATE), act('return', RETURN)];
    expect(
      actsIn(render(receiptPosted({ availableActions: listed }), [VIEW, RETURNS, RETURN])),
    ).toEqual(['print:on', 'return:on']);
    const held = render(receiptPosted({ availableActions: [act('print', PRINT, 'outOfReach')] }));
    expect(actsIn(held)).toEqual(['print:off']);
    expect(reasonsIn(headerOf(held))).toEqual([ar(`${P}.reasons.outOfReach`)]);
  });

  it('is printed at the press the first time, and so is a preview: no dialog, and the tab first', async () => {
    for (const [receipt, paper, title] of [
      [receiptPosted({ availableActions: mayPrint }), receiptPaper(), 'GRN-2026-000001'],
      [receiptDraft({ availableActions: mayPrint }), receiptPreview(), 'مسودة'],
    ] as const) {
      vi.clearAllMocks();
      asked.mockResolvedValue(paper);
      render(receipt);
      press('data-receipt-act', 'print');
      // Opened within the click, before anything is awaited.
      expect(open, receipt.status).toHaveBeenCalledExactlyOnceWith(ar('common.loading'));
      await vi.waitFor(() => expect(written).toHaveBeenCalledTimes(1));
      expect(written.mock.lastCall?.[1], receipt.status).toContain(title);
      expect(state.open, receipt.status).toBeNull();
      expect(asked, receipt.status).toHaveBeenCalledExactlyOnceWith('gr-1');
      expect(open.mock.invocationCallOrder[0]).toBeLessThan(asked.mock.invocationCallOrder[0] ?? 0);
      expect(said, receipt.status).not.toHaveBeenCalled();
    }
  });

  it('is made one at a time, by a button that says so and keeps the focus', () => {
    vi.mocked(usePrintGoodsReceipt).mockReturnValueOnce({
      isPending: true,
      mutateAsync: asked,
    } as unknown as ReturnType<typeof usePrintGoodsReceipt>);
    // One that was printed before, which would else ask first.
    const html = render(printed());
    expect(actsIn(html)).toEqual(['print:on']);
    expect(/<button[^>]*data-receipt-act="print"[^>]*>/u.exec(html)?.[0]).toContain(
      'aria-disabled="true"',
    );
    press('data-receipt-act', 'print');
    expect(open).not.toHaveBeenCalled();
    expect(state.open).toBeNull();
    expect(render(printed())).not.toContain('aria-disabled="true"');
  });

  it('is asked about once one was printed, and nothing is opened or sent before the confirm', async () => {
    expect(render(printed())).not.toContain('role="dialog"');
    press('data-receipt-act', 'print');
    expect(state.open).toBe('print');
    const html = render(printed());
    const asks = html.slice(html.indexOf('role="dialog"'));
    expect(asks).toContain(ar(`${P}.acts.print`));
    expect(asks).toContain(ar(`${P}.dialogs.print.body`));
    expect(asks).toContain('data-order-prints=""');
    expect(open).not.toHaveBeenCalled();
    expect(asked).not.toHaveBeenCalled();
    press('children', ar('common.print'));
    // The confirm is the click the tab opens in.
    expect(open).toHaveBeenCalledTimes(1);
    expect(state.open).toBeNull();
    await vi.waitFor(() => expect(written).toHaveBeenCalledTimes(1));
    expect(asked).toHaveBeenCalledExactlyOnceWith('gr-1');
  });

  it('asks before the second though the record does not say the first yet, or never may', () => {
    const receipt = receiptPosted({ availableActions: mayPrint });
    const counting = vi.fn();
    for (const known of [
      { count: 1, unsure: false },
      { count: 0, unsure: true },
    ]) {
      state.open = null;
      vi.mocked(usePrintsSoFar).mockReturnValueOnce({ ...known, lastAt: null, counting });
      render(receipt);
      press('data-receipt-act', 'print');
      expect(open).not.toHaveBeenCalled();
      expect(state.open).toBe('print');
    }
  });

  it('sends each print through what counts them, for the receipt as it was last read', async () => {
    const counting = vi.fn((send: () => Promise<AdministrationGoodsReceiptPaperDto>) => send());
    const known = { count: 0, lastAt: null, unsure: false, counting };
    vi.mocked(usePrintsSoFar).mockReturnValueOnce(known);
    const receipt = receiptPosted({ availableActions: mayPrint });
    render(receipt);
    const told = (): unknown[] | undefined => vi.mocked(usePrintsSoFar).mock.lastCall;
    expect(told()).toEqual([receipt, true, expect.any(Number)]);
    expect(told()?.[2]).toBeGreaterThan(0);
    press('data-receipt-act', 'print');
    await vi.waitFor(() => expect(asked).toHaveBeenCalledExactlyOnceWith('gr-1'));
    expect(counting).toHaveBeenCalledOnce();
    // A draft's preview is counted by nobody, and neither is what a cancelled one never prints.
    for (const other of [receiptDraft(), receiptCancelled()]) {
      render(other);
      expect(told(), other.status).toEqual([other, false, expect.any(Number)]);
    }
  });

  it('says why none came: a blocked tab, its refusal in the receipt’s words, or a count in doubt', async () => {
    const none = new ApiError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 'x', 422, [
      { field: 'status', code: 'notAvailable', message: 'x' },
    ]);
    const posted = receiptPosted({ availableActions: mayPrint });
    const drafted = receiptDraft({ availableActions: mayPrint });
    for (const [receipt, error, why] of [
      [posted, none, ar(`${P}.refusals.paperNotAvailable`)],
      [posted, broken, COUNTED],
      [drafted, broken, errorMessage(broken, 'ar')],
    ] as const) {
      said.mockClear();
      asked.mockRejectedValue(error);
      render(receipt);
      press('data-receipt-act', 'print');
      await vi.waitFor(() => expect(said).toHaveBeenCalledExactlyOnceWith(FAILED, why));
    }
    // One posted by somebody since, whose tab was closed before its paper came: a draft has no number.
    said.mockClear();
    asked.mockResolvedValue(receiptPaper());
    open.mockReturnValue({ close: vi.fn(), closed: true } as unknown as Window);
    render(drafted);
    press('data-receipt-act', 'print');
    await vi.waitFor(() => expect(said).toHaveBeenCalledExactlyOnceWith(FAILED, COUNTED));
    said.mockClear();
    asked.mockClear();
    open.mockReturnValue(null);
    render(posted);
    press('data-receipt-act', 'print');
    await vi.waitFor(() =>
      expect(said).toHaveBeenCalledExactlyOnceWith(
        FAILED,
        ar('administration.rfqs.paper.popupBlocked'),
      ),
    );
    expect(asked).not.toHaveBeenCalled();
  });

  it('is counted last among how the receipt ended, and not before the first', () => {
    const counted = [ar(`${ORDER}.fields.printCount`), ar(`${ORDER}.fields.lastPrintedAt`)];
    expect(stamps(render(printed(1250))).slice(-2)).toEqual([
      [counted[0], formatNumber(1250, 'ar')],
      [counted[1], formatDate('2026-12-21T09:00:00.000Z', 'ar')],
    ]);
    const unprinted = render();
    for (const label of counted) expect(unprinted).not.toContain(label);
  });
});

describe('its signed copy (P5.W6a)', () => {
  const watched = vi.mocked(GoodsReceiptSignedCopy);
  const titled = (html: string): string[] =>
    [...html.matchAll(/<h3[^>]*>([^<]*)</gu)].map(([, said]) => said ?? '');

  it('has a card once it is posted, between its files and its lines, for whoever opened it', () => {
    const html = render(receiptPosted());
    expect(html).toContain('data-receipt-signed-copy=""');
    const cards = titled(html);
    const at = cards.indexOf(ar(`${P}.signedCopy.title`));
    expect(cards.slice(at - 1, at + 2)).toEqual([
      ar(`${P}.attachments.title`),
      ar(`${P}.signedCopy.title`),
      ar(`${STOCK}.sections.lines`),
    ]);
    expect(html).not.toContain('data-signed-copy-file');
    for (const none of [receiptDraft(), receiptCancelled()]) {
      expect(render(none), none.status).not.toContain(ar(`${P}.signedCopy.title`));
    }
  });

  it('is filed from its card, and by no button of the header’s', () => {
    const receipt = receiptPosted({ availableActions: [act('signedCopy', CREATE)] });
    const html = render(receipt, [VIEW, CREATE]);
    expect(html).toContain('data-signed-copy-file');
    expect(headerOf(html)).not.toContain('<button');
    expect(watched.mock.lastCall?.[0].receipt).toBe(receipt);
  });

  it('reads the record again when the copy would not open', async () => {
    const reread = vi.mocked(receiptsApi.getGoodsReceipt).mockResolvedValue(receiptPosted());
    render(receiptPosted({ signedCopy: signedCopy() }));
    expect(reread).not.toHaveBeenCalled();
    watched.mock.lastCall?.[0].onRefused();
    await vi.waitFor(() => expect(reread).toHaveBeenCalledWith('gr-1'));
  });
});

describe('what a draft says above its cards', () => {
  const WRITTEN = { writtenBy: { ar: 'هبة سالم', en: 'Heba Salem' }, day: '2026-12-18' };
  const on = formatYmd('2026-12-18', 'ar');
  const name = isolatedLabel('هبة سالم');
  const NOTE: AdministrationGoodsReceiptNoteDto = {
    id: 'gr-9',
    number: 'GRN-2026-000009',
    status: 'posted',
    opens: true,
    ...WRITTEN,
  };
  const number = isolatedLabel('GRN-2026-000009');

  it('is nothing at all while nothing is wrong, to every reader and whatever they may do', () => {
    for (const keys of [[VIEW], [VIEW, CREATE], [VIEW, ORDERS]]) {
      expect(notesIn(render(receiptDraft(), keys))).toEqual([]);
      expect(notesIn(render(receiptDraft({ availableActions: [] }), keys))).toEqual([]);
    }
    // An order that was not found is not one that ended.
    expect(notesIn(render(receiptDraft({ purchaseOrderStatus: null })))).toEqual([]);
  });

  it('is first of all, once its order takes no more goods, that it can only be cancelled', () => {
    for (const status of ['closed', 'cancelled'] as const) {
      const draft = receiptDraft({
        purchaseOrderStatus: status,
        availableActions: ENDED_ORDER_ACTS,
      });
      expect(notesIn(render(draft)), status).toEqual([
        {
          of: 'orderEnded',
          words: ar(`${P}.notes.orderEnded`, { status: ar(`${ORDER}.status.${status}`) }),
          opens: null,
        },
      ]);
    }
  });

  it('tells whoever approved the order that they do not post its receipt, once, and nobody else', () => {
    const told = { of: 'approver', words: ar(`${P}.notes.approver`), opens: null };
    const listing = (reason: string | null): Detail =>
      receiptDraft({ mayPost: false, availableActions: [act('post', CREATE, reason)] });
    // Under the button it holds, and not a second time in amber.
    const held = render(listing('separationOfDuties'), [VIEW, CREATE]);
    expect(reasonsIn(held)).toEqual([ar(`${P}.reasons.separationOfDuties`)]);
    expect(notesIn(held)).toEqual([]);
    // Where another reason stands there, or no button does, in amber.
    for (const other of ['outOfReach', 'notReceivable']) {
      const html = render(listing(other), [VIEW, CREATE]);
      expect(reasonsIn(html), other).toEqual([ar(`${P}.reasons.${other}`)]);
      expect(notesIn(html), other).toEqual([told]);
    }
    const html = render(receiptDraft({ mayPost: false, availableActions: [] }));
    expect(notesIn(html)).toEqual([told]);
    expect(html.indexOf('data-receipt-note')).toBeLessThan(html.indexOf('<h3'));
    // The plan's own sentence (§9.4). Who may write the receipt is no part of it: the reader may hold no
    // key that writes one, and an order that has ended takes none.
    expect(ar(`${P}.notes.approver`)).toBe('اعتمدت أمر الشراء هذا، فلا يجوز لك ترحيل إذن استلامه.');
    for (const mayPost of [true, null])
      expect(notesIn(render(receiptDraft({ mayPost }))), String(mayPost)).toEqual([]);
  });

  it('names another draft of the same order and store, by whoever wrote it, and opens it', () => {
    const opens = '/administration/goods-receipts/gr-7';
    const html = render(
      receiptDraft({
        otherDrafts: [
          { id: 'gr-7', ...WRITTEN },
          { id: 'gr-8', writtenBy: null, day: '2026-12-18' },
        ],
      }),
    );
    const open = ar(`${P}.notes.open`);
    expect(notesIn(html)).toEqual([
      {
        of: 'otherDraft',
        words: `${ar(`${P}.notes.otherDraft`, { name, day: on })} ${open}`,
        opens,
      },
      {
        of: 'otherDraft',
        words: `${ar(`${P}.notes.otherDraftOf`, { day: on })} ${open}`,
        opens: '/administration/goods-receipts/gr-8',
      },
    ]);
    // Nothing is typed on a record, so its links stay in the same tab.
    expect(html.match(/<a (?=[^>]*goods-receipts\/gr-[78]")[^>]*>/gu)?.join('')).not.toContain(
      'target=',
    );
  });

  it('names another receipt of the same paper by its number, or as a draft, and opens it', () => {
    const open = ar(`${P}.notes.open`);
    for (const [over, words] of [
      [{}, ar(`${P}.notes.sameNote`, { number, name, day: on })],
      [{ writtenBy: null }, ar(`${P}.notes.sameNoteOf`, { number, day: on })],
      [{ number: null, status: 'draft' }, ar(`${P}.notes.sameNoteDraft`, { name, day: on })],
      [
        { number: null, status: 'draft', writtenBy: null },
        ar(`${P}.notes.sameNoteDraftOf`, { day: on }),
      ],
    ] as const) {
      expect(notesIn(render(receiptDraft({ sameNoteReceipts: [{ ...NOTE, ...over }] })))).toEqual([
        {
          of: 'sameNote',
          words: `${words} ${open}`,
          opens: '/administration/goods-receipts/gr-9',
        },
      ]);
    }
  });

  it('says of one out of the reader’s reach that it is, with no link to it', () => {
    const closed = { ...NOTE, opens: false, id: null, writtenBy: null, day: null };
    for (const [other, words] of [
      [closed, ar(`${P}.notes.sameNoteClosed`, { number })],
      [{ ...closed, number: null, status: 'draft' as const }, ar(`${P}.notes.sameNoteDraftClosed`)],
      // What the server says of the reader's reach decides, whatever else it sent.
      [{ ...NOTE, opens: false }, ar(`${P}.notes.sameNoteClosed`, { number })],
    ] as const) {
      expect(notesIn(render(receiptDraft({ sameNoteReceipts: [other] })))).toEqual([
        { of: 'sameNote', words, opens: null },
      ]);
    }
  });

  it('is said of a draft alone', () => {
    for (const ended of [receiptPosted(), receiptCancelled()]) {
      expect(notesIn(render(ended, [VIEW, CREATE])), ended.status).toEqual([]);
    }
  });
});

describe('what it says of the receipt', () => {
  it('is its order, its supplier, its store, the supplier’s paper, who wrote it and the notes', () => {
    const html = render();
    expect(fact(html, ar(`${ORDER}.sections.order`))).toBe('PO-2026-000001');
    expect(fact(html, ar(`${ORDER}.columns.supplier`))).toBe('المتحدة للتوريدات');
    expect(fact(html, s('warehouse'))).toBe('مخزن القاهرة الرئيسي');
    expect(html).toContain('<span dir="ltr">CAI-01</span>');
    expect(fact(html, s('branch'))).toBe('فرع القاهرة');
    expect(fact(html, ar(`${P}.fields.deliveryNoteNo`))).toBe('DN-77/ب');
    expect(fact(html, ar(`${P}.fields.writtenBy`))).toBe('سامي ناصر');
    expect(fact(html, s('createdAt'))).toBe(formatDate('2026-12-19T08:00:00.000Z', 'ar'));
    expect(fact(html, s('notes'))).toBe('وصلت مع سائق المورد');
    const bare = render(
      receiptDraft({ deliveryNoteNo: null, notes: null, createdByUserId: 'u-gone' }),
    );
    for (const label of [
      ar(`${P}.fields.deliveryNoteNo`),
      s('notes'),
      ar(`${P}.fields.writtenBy`),
    ]) {
      expect(fact(bare, label), label).toBe('—');
    }
  });

  it('opens the order for whoever may read orders, and names it to everyone else', () => {
    const label = ar(`${ORDER}.sections.order`);
    expect(factMarkup(render(receiptDraft(), [VIEW, ORDERS]), label)).toContain(
      'href="/administration/purchase-orders/po-1"',
    );
    const named = factMarkup(render(receiptDraft(), [VIEW, CREATE]), label);
    expect(named).not.toContain('<a');
    expect(text(named)).toBe('PO-2026-000001');
  });

  it('is the day the goods are due on a draft alone, a dash where the order names none', () => {
    const label = ar(`${ORDER}.columns.delivery`);
    expect(fact(render(receiptDraft()), label)).toBe(formatYmd('2026-12-28', 'ar'));
    expect(fact(render(receiptDraft({ expectedDeliveryAt: null })), label)).toBe('—');
    for (const ended of [receiptPosted(), receiptCancelled()])
      expect(render(ended), ended.status).not.toContain(`>${label}</dt>`);
  });

  it('is how it ended, by whom, and nothing of an end it has not reached', () => {
    expect(stamps(render())).toEqual([
      [s('postedAt'), formatDate(receiptPosted().postedAt ?? '', 'ar')],
      [ar('administration.openingBalances.fields.postedBy'), 'كريم فؤاد'],
    ]);
    expect(stamps(render(receiptCancelled()))).toEqual([
      [s('cancelledAt'), formatDate('2026-12-21T10:00:00.000Z', 'ar')],
      [ar('administration.purchaseRequests.fields.cancelledBy'), 'كريم فؤاد'],
    ]);
    expect(stamps(render(receiptCancelled({ cancelledByUserId: 'u-gone' })))[1]?.[1]).toBe('—');
    expect(render(receiptDraft())).not.toContain('data-receipt-stamps');
  });
});

describe('its lines', () => {
  const l = (key: string): string => ar(`${P}.lines.${key}`);
  const FIRST = ['itemCode', 'item', 'unit'].map((key) => ar(`${STOCK}.lines.${key}`));
  const CAME = ['delivered', 'accepted', 'refused', 'reasonCode'].map(l);
  const NOTES = ar(`${STOCK}.lines.notes`);
  const cells = (html: string, itemCode: string): string[] => rowOf(html, itemCode).map(text);
  /** What is said under a line's figure, in amber. */
  const marksIn = (html: string): string[] =>
    [...html.matchAll(/<span role="note" data-receipt-mark=""[^>]*>([^<]*)</gu)].map(
      (m) => m[1] ?? '',
    );
  /** The cell of what is still to come, on a draft. */
  const TO_COME = 7;

  it('say what came, what was taken in and what was refused, and why', () => {
    const html = render(receiptDraft());
    expect(headings(html)).toEqual([...FIRST, ...CAME, l('toCome'), NOTES]);
    expect(cells(html, 'ITM-00001')).toEqual([
      'ITM-00001',
      'ورق تصوير',
      'رزمة',
      formatNumber(50, 'ar'),
      formatNumber(50, 'ar'),
      formatNumber(0, 'ar'),
      '—',
      formatNumber(60, 'ar'),
      '—',
    ]);
    expect(cells(html, 'ITM-00002')).toEqual([
      'ITM-00002',
      'أقلام جاف',
      'علبة',
      formatNumber(12, 'ar'),
      formatNumber(10, 'ar'),
      formatNumber(2, 'ar'),
      `${ar(`${P}.rejectionReasons.other`)}لون غير مطلوب`,
      formatNumber(20, 'ar'),
      'سُلِّمت على دفعتين',
    ]);
    expect(render(receiptDraft({ lines: [] }))).toContain(ar(`${P}.noLines`));
  });

  it('take what was refused from the server, and work out nothing', () => {
    const html = render(
      receiptDraft({
        lines: [receiptLine({ deliveredQty: 50, acceptedQty: 40, rejectedQty: 7 })],
      }),
    );
    expect(cells(html, 'ITM-00001')[5]).toBe(formatNumber(7, 'ar'));
  });

  it('name each reason in its own words', () => {
    for (const reasonCode of ADMINISTRATION_REJECTION_REASONS) {
      const lines = [receiptLine({ acceptedQty: 45, rejectedQty: 5, reasonCode })];
      expect(cells(render(receiptPosted({ lines })), 'ITM-00001')[6], reasonCode).toBe(
        ar(`${P}.rejectionReasons.${reasonCode}`),
      );
    }
  });

  it('say what is still to come on a draft alone, and a dash where it is not known', () => {
    for (const ended of [receiptPosted(), receiptCancelled()]) {
      expect(headings(render(ended)), ended.status).toEqual([...FIRST, ...CAME, NOTES]);
    }
    const unknown = render(receiptDraft({ lines: [receiptLine({ toComeQty: null })] }));
    expect(cells(unknown, 'ITM-00001')[TO_COME]).toBe('—');
    const none = render(receiptDraft({ lines: [receiptLine({ acceptedQty: 0, toComeQty: 0 })] }));
    expect(cells(none, 'ITM-00001')[TO_COME]).toBe(formatNumber(0, 'ar'));
  });

  it('are marked with what the posting will ask for, on a draft alone', () => {
    const lines = [
      receiptLine({ toComeQty: 30 }),
      receiptLine({ lineId: 'gl-2', acceptedQty: 45, rejectedQty: 5 }),
      receiptLine({ lineId: 'gl-3', acceptedQty: 45, rejectedQty: 5, reasonCode: 'other' }),
    ];
    const over = ar(`${P}.lines.overToCome`, { qty: formatNumber(30, 'ar') });
    expect(marksIn(render(receiptDraft({ lines })))).toEqual([
      over,
      l('reasonMissing'),
      l('reasonWordsMissing'),
    ]);
    // Once the order takes no more, the note above the cards says it once.
    expect(marksIn(render(receiptDraft({ lines, purchaseOrderStatus: 'closed' })))).toEqual([
      l('reasonMissing'),
      l('reasonWordsMissing'),
    ]);
    expect(marksIn(render(receiptDraft()))).toEqual([]);
    for (const ended of [receiptPosted({ lines }), receiptCancelled({ lines })])
      expect(marksIn(render(ended)), ended.status).toEqual([]);
  });

  it('say under its unit what an item is counted in since the order was written', () => {
    const now = { unitId: 'u-case', unitName: { ar: 'كرتونة', en: 'Case' } };
    const html = render(
      receiptDraft({
        lines: [
          receiptLine({ unitNow: now }),
          receiptLine({ lineId: 'gl-2', unitNow: { ...now, unitName: null } }),
        ],
      }),
    );
    expect([...html.matchAll(/data-receipt-unit="">([^<]*)</gu)].map(([, words]) => words)).toEqual(
      [
        ar(`${P}.lines.unitNow`, { unit: isolatedLabel('كرتونة') }),
        ar(`${P}.refusals.unitChanged`),
      ],
    );
    expect(render()).not.toContain('data-receipt-unit');
  });

  /** Posted, both items in the store: what went back of each, by the server's word. */
  const posted = (...returned: (number | null)[]) =>
    receiptPosted().lines.map((line, i) => ({ ...line, returnedQty: returned[i] ?? null }));

  it('say what went back of each once something did, after what was refused, and nothing before', () => {
    const html = render(receiptPosted({ lines: posted(1500, 0) }));
    expect(headings(html)).toEqual([
      ...FIRST,
      ...CAME.slice(0, 3),
      l('returned'),
      l('reasonCode'),
      NOTES,
    ]);
    expect(cells(html, 'ITM-00001')[6]).toBe(formatNumber(1500, 'ar'));
    expect(cells(html, 'ITM-00002')[6]).toBe(formatNumber(0, 'ar'));
    for (const lines of [posted(0, 0), posted(null, null)])
      expect(headings(render(receiptPosted({ lines })))).not.toContain(l('returned'));
    // What is left to return is asked where a return is written, and not said here.
    expect(cells(render(receiptPosted({ lines: posted(20, 0) })), 'ITM-00001')).not.toContain(
      formatNumber(50 - 20, 'ar'),
    );
  });

  it('name each its price and its value, in the order’s currency, where the server tells one', () => {
    const [first, second] = receiptPosted().lines.map((line, i) => ({
      ...line,
      unitPrice: [187.5, 40][i] ?? null,
      lineValue: [9375, 400][i] ?? null,
    }));
    if (first === undefined || second === undefined) throw new Error('no lines');
    // Told by the server alone: no key of the reader's is asked for it.
    const html = render(receiptPosted({ currency: 'USD', lines: [first, second] }));
    expect(headings(html)).toEqual([
      ...FIRST,
      ...CAME,
      ar(`${ORDER}.lines.unitPrice`),
      l('value'),
      NOTES,
    ]);
    expect(cells(html, 'ITM-00001').slice(7, 9)).toEqual([
      formatMoney(187.5, 'USD', 'ar'),
      formatMoney(9375, 'USD', 'ar'),
    ]);
    // Neither is added up: a receipt has no total to show.
    expect(html).not.toContain(formatNumber(9775, 'ar'));
    // A line the server prices no more is blank: a dash would say that it cost nothing.
    const unpriced = { ...second, unitPrice: null, lineValue: null };
    const partly = render(receiptPosted({ currency: 'USD', lines: [first, unpriced] }));
    expect(cells(partly, 'ITM-00002').slice(7, 9)).toEqual(['', '']);
  });

  it('are neither a price’s heading nor a dash for whoever is told none', () => {
    for (const receipt of [receiptDraft(), receiptPosted(), receiptCancelled()]) {
      const html = render(receipt, [VIEW, CREATE, ORDERS]);
      for (const key of [`${ORDER}.lines.unitPrice`, `${P}.lines.value`])
        expect(html, `${receipt.status} ${key}`).not.toContain(ar(key));
    }
  });
});

describe('its returns', () => {
  const TITLE = ar(`${P}.returns.title`);

  it('stand after its lines once it has one, each opened by its number where the reader may', () => {
    const html = render(
      receiptPosted({
        returns: [
          receiptReturn({ id: 'sr-7', number: 'SRN-2026-000007' }),
          receiptReturn({ opens: false, id: null, number: 'SRN-2026-000002' }),
        ],
      }),
    );
    const at = html.indexOf(`>${TITLE}</h3>`);
    expect(at).toBeGreaterThan(html.lastIndexOf('</table>'));
    const card = html.slice(at);
    expect(card.match(/SRN-2026-\d+(?=<)/gu)).toEqual(['SRN-2026-000007', 'SRN-2026-000002']);
    expect(card.match(/href="[^"]*"/gu)).toEqual(['href="/administration/supplier-returns/sr-7"']);
  });

  it('are no card while it has none', () => {
    for (const receipt of [receiptPosted(), receiptDraft(), receiptCancelled()])
      expect(render(receipt), receipt.status).not.toContain(`>${TITLE}</h3>`);
  });
});

describe('its files', () => {
  const ADD = 'data-receipt-files-add';
  const handed = () => {
    const props = vi.mocked(DocumentAttachments).mock.lastCall?.[0];
    if (props === undefined) throw new Error('no files card');
    return props;
  };

  it('stand on every record, and change only while the draft may be edited', () => {
    expect(render(receiptDraft(), [VIEW, CREATE])).toContain(ADD);
    for (const receipt of [
      receiptPosted(),
      receiptCancelled(),
      receiptDraft({ availableActions: [act('cancel', CREATE)] }),
    ]) {
      const html = render(receipt, [VIEW, CREATE]);
      expect(html, receipt.status).toContain('إذن تسليم المورد');
      expect(html, receipt.status).not.toContain(ADD);
    }
    expect(render(receiptPosted({ attachments: [] }))).toContain(ar(`${P}.attachments.none`));
  });

  it('are the receipt’s own: its words, what a file may be, and its calls', async () => {
    render(receiptDraft(), [VIEW, CREATE]);
    const { of, name, takes, words, add, remove, load } = handed();
    expect(of).toBe('receipt');
    // A draft has no number: a refusal told once the dialog is gone goes by its order's.
    expect(name).toBe(isolatedLabel('PO-2026-000001'));
    expect(takes).toEqual({
      mimes: ADMINISTRATION_DELIVERY_DOCUMENT_MIMES,
      maxMb: ADMINISTRATION_DELIVERY_DOCUMENT_MAX_MB,
    });
    expect(words).toEqual({
      ...Object.fromEntries(
        ['title', 'none', 'full', 'labelHint', 'removeBody', 'unconfirmed'].map((key) => [
          key,
          ar(`${P}.attachments.${key}`),
        ]),
      ),
      ...Object.fromEntries(
        ['stale', 'staleUnread', 'moved'].map((key) => [key, ar(`${P}.refusals.${key}`)]),
      ),
    });
    const file = new File(['x'], 'note.pdf', { type: 'application/pdf' });
    const added = { id: 'gr-1', file, label: 'إذن تسليم المورد', version: 2 };
    await add.mutateAsync(added);
    expect(receiptsApi.addGoodsReceiptAttachment).toHaveBeenCalledExactlyOnceWith(added);
    const removed = { id: 'gr-1', attachmentId: 'f-1', version: 2 };
    await remove.mutateAsync(removed);
    expect(receiptsApi.removeGoodsReceiptAttachment).toHaveBeenCalledExactlyOnceWith(removed);
    void load('f-1');
    expect(receiptsApi.fetchGoodsReceiptAttachment).toHaveBeenCalledExactlyOnceWith('gr-1', 'f-1');
  });

  it('say on a 204 that the receipt is out of reach, and read it again for a scan', async () => {
    const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
    const reread = vi.mocked(receiptsApi.getGoodsReceipt);
    reread.mockResolvedValue(receiptDraft());
    render(receiptDraft({ attachments: [evidenceFile({ scanStatus: 'pending' })] }), [
      VIEW,
      CREATE,
    ]);
    const { say, onScanPending } = handed();
    say('the outcome', receiptDraft());
    expect(success).toHaveBeenLastCalledWith('the outcome');
    say('the outcome', undefined);
    expect(success).toHaveBeenLastCalledWith('the outcome', ar(`${P}.outcomes.gone`));
    onScanPending();
    await vi.waitFor(() => expect(reread).toHaveBeenCalledWith('gr-1'));
  });
});
