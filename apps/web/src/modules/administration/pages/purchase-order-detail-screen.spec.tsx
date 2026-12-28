// One purchase order's record, proven against what it renders (P4 plan §9.4): its number, or the words
// of an order without one, as the title under the module and the register; the acts drawn, as the
// server listed them, the decision and the return in the approval panel while it offers them, the
// short-close where the server lists it in place of the cancel, and why one is held in words under the
// buttons it stands among; the facts, the totals in the order they add up with what was cancelled and what
// the order then comes to under them, and each step it went through, how often it was printed last; its
// paper, printed at the press and from the second one on behind a dialog, with what is said of a print that
// came to nothing; the copy its supplier signed, for every reader; the award it came from, with the mark of
// an order above its quotation and the award's other orders; each line, closed and opened, with what came
// of it and is still to come, and what each request behind it holds; what of a draft was taken since, asked
// only of a draft its reader may edit; a returned draft's notice; what has arrived of an order that was
// sent: its supply, whether it is late, how it closed and its goods receipts, whose failed read is their
// card's alone; and a record that outlives a re-read which failed, says so with a retry, and goes once one
// is refused.
//
// The suite runs in node with no DOM, so nothing is pressed in a page. React's `useState` is replaced
// by one that keeps which dialog is open in `state.open` and whether the lines are, and the buttons and
// the dialog are watched: a case runs what a press would run, and draws the page again over what it
// left.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type * as ButtonModule from '../../../shared/ui/Button';
import type * as ReceiptsQueriesModule from '../api/goods-receipts-queries';
import type * as QueriesModule from '../api/purchase-orders-queries';
import type * as RemainderDialogModule from '../components/CancelRemainderDialog';
import type * as CloseDialogModule from '../components/ClosePurchaseOrderDialog';
import type * as PrintDialogModule from '../components/PrintOrderDialog';
import type * as DialogsModule from '../components/PurchaseOrderActionDialogs';
import type * as SignedCopyModule from '../components/SignedCopyCard';
import type * as SubmitDialogModule from '../components/SubmitPurchaseOrderDialog';
import {
  ADMINISTRATION_PURCHASE_ORDER_RECEIPT_STATUSES,
  ADMINISTRATION_PURCHASE_ORDER_STATUSES,
  ErrorCodes,
  PO_PRINTS_RECORD,
  type AdministrationOrderGoodsReceiptDto,
  type AdministrationPurchaseOrderAwardDto,
  type AdministrationPurchaseOrderDetailDto,
  type AdministrationPurchaseOrderPaperDto,
  type AdministrationPurchaseOrderStatus,
} from '@ecms/contracts';
import { directoryKey } from '../../../platform/directory';
import { translate } from '../../../platform/localization/i18n';
import { ApiError, post } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatDate, formatMoney, formatNumber } from '../../../shared/lib/format';
import { openPrintWindow, writePrintWindow } from '../../../shared/lib/print-window';
import { toast } from '../../../shared/ui/toast/toast-store';
import {
  orderGoodsReceiptsKey,
  purchaseOrderAwardKey,
  purchaseOrderKey,
} from '../api/administration-keys';
import * as receiptsApi from '../api/goods-receipts-api';
import { useOrderGoodsReceipts } from '../api/goods-receipts-queries';
import * as ordersApi from '../api/purchase-orders-api';
import { usePrintPurchaseOrder } from '../api/purchase-orders-queries';
import { CancelPurchaseOrderRemainderDialog } from '../components/CancelRemainderDialog';
import { ClosePurchaseOrderDialog } from '../components/ClosePurchaseOrderDialog';
import { usePrintsSoFar } from '../components/PrintOrderDialog';
import {
  CancelPurchaseOrderDialog,
  DecidePurchaseOrderDialog,
  IssuePurchaseOrderDialog,
  ReturnPurchaseOrderDialog,
} from '../components/PurchaseOrderActionDialogs';
import { PurchaseOrderSignedCopy } from '../components/SignedCopyCard';
import { SubmitPurchaseOrderDialog } from '../components/SubmitPurchaseOrderDialog';
import { orderReceipt } from '../goods-receipt-fixtures';
import { formatYmd } from '../lib/purchase-request-view';
import { act, pendingTrail } from '../purchase-request-fixtures';
import {
  awardLine,
  awardSource,
  orderAward,
  orderCompleted,
  orderDetail,
  orderDraft,
  orderEnded,
  orderLine,
  orderPaper,
  orderReturned,
  orderSibling,
  orderSource,
  orderableAward,
  returnedRound,
} from '../purchase-order-fixtures';
import { signedCopy } from '../rfq-fixtures';
import { ar, headings, renderScreen, rowOf, text, withBranchChosen } from '../screen-fixtures';
import { PurchaseOrderDetailPage, printOrderAndSay } from './PurchaseOrderDetailPage';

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
  /** Whether each line shows how much it buys for each request. */
  lines: false,
  /** The effects of the last drawing. */
  effects: [] as (() => unknown)[],
}));
const page = vi.hoisted(() => ({
  navigate: vi.fn(),
  /** The buttons as the last drawing drew them. */
  buttons: [] as Record<string, unknown>[],
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    useEffect: (effect: () => unknown) => void state.effects.push(effect),
    useState: (initial: unknown) => {
      if (initial === false) return [state.lines, (next: boolean) => (state.lines = next)];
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
vi.mock('../components/PurchaseOrderActionDialogs', async (importOriginal) => {
  const actual = await importOriginal<typeof DialogsModule>();
  return {
    ...actual,
    DecidePurchaseOrderDialog: vi.fn(actual.DecidePurchaseOrderDialog),
    ReturnPurchaseOrderDialog: vi.fn(actual.ReturnPurchaseOrderDialog),
    IssuePurchaseOrderDialog: vi.fn(actual.IssuePurchaseOrderDialog),
    CancelPurchaseOrderDialog: vi.fn(actual.CancelPurchaseOrderDialog),
  };
});
vi.mock('../components/PrintOrderDialog', async (importOriginal) => {
  const actual = await importOriginal<typeof PrintDialogModule>();
  return { ...actual, usePrintsSoFar: vi.fn(actual.usePrintsSoFar) };
});
vi.mock('../components/CancelRemainderDialog', async (importOriginal) => {
  const actual = await importOriginal<typeof RemainderDialogModule>();
  return {
    ...actual,
    CancelPurchaseOrderRemainderDialog: vi.fn(actual.CancelPurchaseOrderRemainderDialog),
  };
});
vi.mock('../components/ClosePurchaseOrderDialog', async (importOriginal) => {
  const actual = await importOriginal<typeof CloseDialogModule>();
  return { ...actual, ClosePurchaseOrderDialog: vi.fn(actual.ClosePurchaseOrderDialog) };
});
vi.mock('../components/SubmitPurchaseOrderDialog', async (importOriginal) => {
  const actual = await importOriginal<typeof SubmitDialogModule>();
  return {
    ...actual,
    SubmitPurchaseOrderDialog: vi.fn(actual.SubmitPurchaseOrderDialog),
  };
});
vi.mock('../components/SignedCopyCard', async (importOriginal) => {
  const actual = await importOriginal<typeof SignedCopyModule>();
  return {
    ...actual,
    PurchaseOrderSignedCopy: vi.fn(actual.PurchaseOrderSignedCopy),
  };
});
vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useNavigate: () => page.navigate,
}));
vi.mock('../api/purchase-orders-api', async (importOriginal) => ({
  ...(await importOriginal<typeof ordersApi>()),
  getPurchaseOrder: vi.fn(),
  getPurchaseOrderAward: vi.fn(),
  printPurchaseOrder: vi.fn(),
}));
vi.mock('../api/purchase-orders-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof QueriesModule>();
  return { ...actual, usePrintPurchaseOrder: vi.fn(actual.usePrintPurchaseOrder) };
});
vi.mock('../api/goods-receipts-api', async (importOriginal) => ({
  ...(await importOriginal<typeof receiptsApi>()),
  listOrderGoodsReceipts: vi.fn(),
}));
vi.mock('../api/goods-receipts-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof ReceiptsQueriesModule>();
  return { ...actual, useOrderGoodsReceipts: vi.fn(actual.useOrderGoodsReceipts) };
});
vi.mock('../../../shared/lib/print-window', () => ({
  openPrintWindow: vi.fn(),
  writePrintWindow: vi.fn(),
}));

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'PurchaseOrderDetailPage.tsx'), 'utf8');
const QUERIES = readFileSync(join(HERE, '../api/purchase-orders-queries.ts'), 'utf8');

const VIEW = 'administrationPurchaseOrder.view';
const EDIT = 'administrationPurchaseOrder.edit';
const APPROVE = 'administrationPurchaseOrder.approve';
/** One key for the cancel, the short-close and the cancel of a part. */
const CLOSE = 'administrationPurchaseOrder.close';
const PRINT = 'administrationPurchaseOrder.print';
const ISSUE = 'administrationPurchaseOrder.issue';
const RFQ_VIEW = 'administrationRfq.view';
const P = 'administration.purchaseOrders';
const G = 'administration.goodsReceipts';
const R = 'administration.rfqs';
const AWARD_KEY = purchaseOrderAwardKey('rfq-1', 'po-1');
const RECEIPTS_KEY = orderGoodsReceiptsKey('po-1');

type Seed = readonly (readonly [readonly unknown[], unknown])[];
/** A person as the platform's directory answers for them. */
const profileOf = (userId: string, name: { ar: string; en: string }) =>
  [
    directoryKey(userId),
    {
      userId,
      displayName: name,
      avatarFileId: null,
      jobTitle: null,
      department: null,
      branch: null,
      active: true,
      workEmail: null,
    },
  ] as const;
const BUYER = profileOf('u-buyer', { ar: 'هبة سالم', en: 'Heba Salem' });
const MANAGER = profileOf('u-manager', { ar: 'كريم فؤاد', en: 'Karim Fouad' });
const HEAD = profileOf('u-head', { ar: 'ليلى منصور', en: 'Laila Mansour' });

const render = (
  order: AdministrationPurchaseOrderDetailDto | null = orderDetail(),
  keys: string[] = [VIEW],
  {
    more = [],
    failure,
    award,
    awardFailure,
    receipts,
    receiptsFailure,
  }: {
    more?: Seed;
    /** What the last read of the order met, over the one held: a re-read that came to nothing. */
    failure?: Error;
    /** What may still be ordered of its award, as the draft's own read answered it. */
    award?: AdministrationPurchaseOrderAwardDto;
    awardFailure?: Error;
    /** The order's goods receipts, as their own read answered them. */
    receipts?: AdministrationOrderGoodsReceiptDto[];
    receiptsFailure?: Error;
  } = {},
): string => {
  state.asked = false;
  state.effects = [];
  page.buttons = [];
  return renderScreen({
    element: <PurchaseOrderDetailPage />,
    route: '/administration/purchase-orders/:id',
    path: '/administration/purchase-orders/po-1',
    keys,
    seed: [
      ...(order === null ? [] : [[purchaseOrderKey('po-1'), order] as const]),
      ...(award === undefined ? [] : [[AWARD_KEY, award] as const]),
      ...(receipts === undefined ? [] : [[RECEIPTS_KEY, receipts] as const]),
      BUYER,
      MANAGER,
      HEAD,
      ...more,
    ],
    failing: [
      ...(order === null || failure !== undefined ? [purchaseOrderKey('po-1')] : []),
      ...(awardFailure === undefined ? [] : [AWARD_KEY]),
      ...(receiptsFailure === undefined ? [] : [RECEIPTS_KEY]),
    ],
    failure: failure ?? awardFailure ?? receiptsFailure ?? new Error('boom'),
  });
};

const press = (by: string, value: string): void => {
  const button = page.buttons.find((props) => props[by] === value);
  if (button === undefined) throw new Error(`no button «${value}»`);
  (button.onClick as () => void)();
};

/** The `<dd>` under the `<dt>` that says `label`, in the part of the page given. */
const fact = (html: string, label: string): string => {
  const at = html.indexOf(`>${label}</dt>`);
  expect(at, label).toBeGreaterThan(-1);
  return /<dd\b[^>]*>([\s\S]*?)<\/dd>/u.exec(html.slice(at))?.[1] ?? '';
};
/** What stands under the value of the fact that says `label`: its note, or nothing. */
const noteOf = (html: string, label: string): string => {
  const at = html.indexOf(`>${label}</dt>`);
  expect(at, label).toBeGreaterThan(-1);
  const [, under = ''] = (html.slice(at).split('</div>')[0] ?? '').split('</dd>');
  return text(under);
};
/** The facts of the `<dl>` that carries `marker`, as label and value. */
const factsOf = (html: string, marker: string): [string, string][] =>
  [
    ...(html.split(marker)[1]?.split('</dl>')[0] ?? '').matchAll(
      /<dt[^>]*>([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/gu,
    ),
  ].map((m) => [text(m[1] ?? ''), text(m[2] ?? '')]);
/** The card titled so, up to the next card. */
const card = (html: string, title: string): string => {
  const at = html.indexOf(`>${title}</h3>`);
  expect(at, title).toBeGreaterThan(-1);
  const next = html.indexOf('</h3>', at + title.length + 7);
  return html.slice(at, next === -1 ? undefined : next);
};
const actsDrawn = (html: string): string[] =>
  [...html.matchAll(/<button[^>]*data-order-act="([a-zA-Z]+)"[^>]*>/gu)].map(
    (m) => `${m[1] as string}:${m[0].includes('disabled=""') ? 'off' : 'on'}`,
  );
const money = (amount: number): string => formatMoney(amount, 'EGP', 'ar');
const f = (key: string): string => ar(`${P}.fields.${key}`);
const total = (key: string): string => ar(`${P}.totals.${key}`);

beforeEach(() => {
  state.open = null;
  state.lines = false;
  vi.clearAllMocks();
  // Before the fixtures' delivery day, whatever day it is here.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-28T09:00:00.000Z') });
});
afterEach(() => vi.useRealTimers());

describe('the order’s record', () => {
  it('is titled with its number, under the module and the register, its status beside it', () => {
    const html = render();
    expect(html).toMatch(/<h1[^>]*>PO-2026-000007<\/h1>/u);
    expect(html).toContain('href="/administration"');
    expect(html).toContain('href="/administration/purchase-orders"');
    expect(html).toContain(ar(`${P}.status.issued`));
    // Whoever decides orders opens one, and has no register to go back to.
    const approver = render(orderDetail(), [APPROVE]);
    expect(approver).toMatch(/<h1[^>]*>PO-2026-000007<\/h1>/u);
    expect(approver).not.toContain('href="/administration/purchase-orders"');
  });

  it('calls a draft «مسودة», and one cancelled before it took a number «بلا رقم»', () => {
    expect(render(orderDraft())).toMatch(new RegExp(`<h1[^>]*>${ar(`${P}.unnumbered`)}</h1>`, 'u'));
    const cancelled = orderDraft({ status: 'cancelled', cancelledAt: '2026-12-19T09:00:00.000Z' });
    const html = render(cancelled);
    expect(html).toMatch(new RegExp(`<h1[^>]*>${ar(`${P}.noNumber`)}</h1>`, 'u'));
    // It ended with no reason, so none is said to be missing.
    expect(html).not.toContain(`>${f('cancelReason')}</dt>`);
  });

  it('is mounted afresh for each order, and stays within a phone', () => {
    expect(SOURCE).toContain('return <PurchaseOrderRecord key={id} id={id} />;');
    expect(SOURCE).toContain('<div className="grid grid-cols-1 gap-4 lg:grid-cols-3">');
  });

  it('says in the shared panel that an order could not be read, or is out of reach', () => {
    expect(render(null)).toContain(ar('common.retry'));
    expect(render(null)).not.toContain('<h1');
    for (const status of [403, 404]) {
      const gone = render(orderDetail(), [VIEW], { failure: new ApiError('X', 'x', status) });
      expect(gone, String(status)).not.toContain('<h1');
      expect(gone, String(status)).toContain(ar('common.retry'));
    }
    const missing = new ApiError(ErrorCodes.NOT_FOUND, 'x', 404);
    expect(withBranchChosen(() => render(null, [VIEW], { failure: missing }))).toContain(
      `${errorMessage(missing, 'ar')} ${ar('administration.refusals.otherBranch')}`,
    );
  });

  it('stays through a re-read that failed, and says so above itself with a retry', async () => {
    const reread = vi.mocked(ordersApi.getPurchaseOrder).mockResolvedValue(orderDetail());
    const offline = new ApiError(ErrorCodes.INTERNAL, 'x', 503);
    const html = render(orderDetail(), [VIEW], { failure: offline });
    expect(html).toMatch(/<h1[^>]*>PO-2026-000007<\/h1>/u);
    expect(html).toMatch(/<div role="alert" data-order-unread=""/u);
    expect(html).toContain(ar(`${P}.unread`));
    expect(vi.mocked(CancelPurchaseOrderDialog).mock.lastCall?.[0].unread).toBe(true);
    render(orderDraft(), [VIEW], { failure: offline });
    expect(vi.mocked(SubmitPurchaseOrderDialog).mock.lastCall?.[0].unread).toBe(true);
    press('children', ar('common.retry'));
    await vi.waitFor(() => expect(reread).toHaveBeenCalledWith('po-1'));
    // Each dialog is told so too, and the signed copy's card, and while the order is being read again,
    // which no drawing here holds. The print's dialog is told neither: it goes by no version.
    expect(SOURCE.match(/unread=\{unread\}\s+rereading=\{isFetching\}/gu)).toHaveLength(8);
    expect(SOURCE).toMatch(
      /loading=\{\s+isFetching \|\| behind\?\.isFetching === true \|\| receiptsBehind\?\.isFetching === true\s+\}/u,
    );
    const read = render();
    expect(read).not.toContain('data-order-unread');
    expect(vi.mocked(CancelPurchaseOrderDialog).mock.lastCall?.[0].unread).toBe(false);
  });
});

describe('its acts', () => {
  const ALL = [
    'edit',
    'submit',
    'decide',
    'return',
    'issue',
    'print',
    'cancel',
    'close',
    'cancelRemainder',
  ].map((key) => act(key, CLOSE));
  const DRAWN = [
    'edit',
    'submit',
    'decide',
    'return',
    'print',
    'issue',
    'cancel',
    'close',
    'cancelRemainder',
  ];
  /** The acts drawn in the approval panel, by the key each button carries. */
  const inPanel = (html: string): string[] => {
    const title = html.indexOf(`>${ar('approvals.title')}<`);
    const row = title === -1 ? '' : html.slice(title, html.indexOf('</ol>', title) + 1500);
    return [...row.matchAll(/data-order-act="(\w+)"/gu)].map((m) => m[1] as string);
  };

  it('are what the server listed of those the screen can run, whatever the status', () => {
    for (const status of ADMINISTRATION_PURCHASE_ORDER_STATUSES) {
      const html = render(orderDetail({ status, availableActions: ALL }), [VIEW, CLOSE]);
      expect(actsDrawn(html), status).toEqual(DRAWN.map((key) => `${key}:on`));
      expect(actsDrawn(render(orderDetail({ status }), [VIEW, CLOSE])), status).toEqual([]);
    }
    // What the page is for stands out: the submission, the decision, then the issue; the rest stand
    // beside it.
    render(orderDraft({ availableActions: ALL }));
    const look = (key: string): unknown =>
      page.buttons.find((props) => props['data-order-act'] === key)?.variant ?? 'primary';
    expect(DRAWN.filter((key) => look(key) === 'primary')).toEqual(['submit', 'decide', 'issue']);
    expect(DRAWN.filter((key) => look(key) !== 'primary').map(look)).toEqual(
      Array.from({ length: 6 }, () => 'secondary'),
    );
  });

  it('stand in the approval panel for the decision and the return, while it offers them (P4.W3)', () => {
    const waiting = (over: Parameters<typeof pendingTrail>[0], reason: string | null = null) =>
      orderDetail({
        status: 'pendingApproval',
        approvalTrail: pendingTrail(over),
        availableActions: [
          act('decide', APPROVE, reason),
          act('return', APPROVE, reason),
          act('cancel', CLOSE),
        ],
      });
    const offered = render(waiting({}), [VIEW, APPROVE, CLOSE]);
    expect(inPanel(offered)).toEqual(['decide', 'return']);
    // Each once: the header keeps the cancel alone.
    expect(actsDrawn(offered).sort()).toEqual(['cancel:on', 'decide:on', 'return:on']);
    expect(offered).not.toContain('data-chain-reason');
    // On the step and barred from it: the panel says why under its buttons, as no phone shows a title.
    const held = render(waiting({}, 'separationOfDuties'), [VIEW, APPROVE]);
    expect(inPanel(held)).toEqual(['decide', 'return']);
    expect(held.match(/data-chain-reason=""[^>]*>[^<]*/gu)).toEqual([
      expect.stringContaining(ar(`${P}.reasons.separationOfDuties`)),
    ]);
    // The panel takes no decision from this reader: the header says so, and why.
    const barred = render(waiting({ viewerMayDecide: false }, 'notYourStep'), [VIEW, APPROVE]);
    expect(inPanel(barred)).toEqual([]);
    expect(actsDrawn(barred)).toEqual(['decide:off', 'return:off', 'cancel:on']);
    expect(barred).toContain(`title="${ar(`${P}.reasons.notYourStep`)}"`);
    expect(barred.match(/data-chain-reason=""[^>]*>[^<]*/gu)).toEqual([
      expect.stringContaining(ar(`${P}.reasons.notYourStep`)),
    ]);
  });

  it('open their dialog on the live record, and close it', () => {
    const order = orderDetail({ availableActions: ALL });
    for (const [key, watched] of [
      ['submit', SubmitPurchaseOrderDialog],
      ['decide', DecidePurchaseOrderDialog],
      ['return', ReturnPurchaseOrderDialog],
      ['issue', IssuePurchaseOrderDialog],
      ['cancel', CancelPurchaseOrderDialog],
      ['close', ClosePurchaseOrderDialog],
      ['cancelRemainder', CancelPurchaseOrderRemainderDialog],
    ] as const) {
      const dialog = vi.mocked(watched);
      render(order);
      expect(dialog.mock.lastCall?.[0].open, key).toBe(false);
      press('data-order-act', key);
      expect(render(order), key).toContain('role="dialog"');
      expect(dialog.mock.lastCall?.[0], key).toMatchObject({ open: true, order, unread: false });
      const close = dialog.mock.lastCall?.[0].onClose;
      close?.();
      expect(state.open, key).toBeNull();
      // An answer that comes once it was closed leaves alone the one opened since.
      state.open = 'print';
      close?.();
      expect(state.open, key).toBe('print');
      state.open = null;
    }
  });

  it('take the reader to the editor’s own page for the edit, and open no dialog', () => {
    render(orderDraft({ availableActions: [act('edit', EDIT)] }));
    press('data-order-act', 'edit');
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith(
      '/administration/purchase-orders/po-1/edit',
    );
    expect(state.open).toBeNull();
  });

  it('are disabled with their reason in words, in both languages', () => {
    const html = render(orderDraft({ availableActions: [act('cancel', CLOSE, 'outOfReach')] }), [
      VIEW,
      CLOSE,
    ]);
    expect(actsDrawn(html)).toEqual(['cancel:off']);
    const held = act('submit', EDIT, 'outOfReach');
    expect(actsDrawn(render(orderDraft({ availableActions: [held] })))).toEqual(['submit:off']);
    expect(html).toContain(`title="${ar(`${P}.reasons.outOfReach`)}"`);
    // The edit's opens a page and no dialog, and is held back as they are.
    const edit = render(orderDraft({ availableActions: [act('edit', EDIT, 'outOfReach')] }));
    expect(actsDrawn(edit)).toEqual(['edit:off']);
    expect(edit).toContain(`title="${ar(`${P}.reasons.outOfReach`)}"`);
    // Nor is the print's a dialog's, before the second paper.
    const print = render(orderDraft({ availableActions: [act('print', PRINT, 'outOfReach')] }));
    expect(actsDrawn(print)).toEqual(['print:off']);
    expect(print).toContain(`title="${ar(`${P}.reasons.outOfReach`)}"`);
    expect(translate('en', `${P}.reasons.outOfReach`)).not.toBe(`${P}.reasons.outOfReach`);
  });

  /** The reasons that stand in words under the buttons: the header's own, and the chain's. */
  const inWords = (html: string, mark = 'act'): string[] =>
    [...html.matchAll(new RegExp(`data-${mark}-reason=""[^>]*>([^<]*)<`, 'gu'))].map(
      (m) => m[1] ?? '',
    );
  const why = (reason: string): string => ar(`${P}.reasons.${reason}`);

  it('say why each is held in words under the buttons, once, for no phone shows a title (P5.W5b)', () => {
    const held = render(
      orderDetail({
        availableActions: [
          act('print', PRINT, 'outOfReach'),
          act('close', CLOSE, 'draftReceipt'),
          act('cancelRemainder', CLOSE, 'outOfReach'),
        ],
      }),
    );
    expect(actsDrawn(held)).toEqual(['print:off', 'close:off', 'cancelRemainder:off']);
    expect(inWords(held)).toEqual([why('outOfReach'), why('draftReceipt')]);
    expect(held).toContain(`title="${why('draftReceipt')}"`);
    // Under them, on a line of their own, however few the buttons are.
    expect(held).toMatch(/<div class="basis-full [^"]*"><p data-act-reason/u);
    // One that may be pressed says nothing, even were a reason to come with it, and takes up no line.
    for (const availableActions of [
      ALL,
      [{ ...act('close', CLOSE, 'draftReceipt'), enabled: true }],
    ]) {
      const free = render(orderDetail({ availableActions }));
      expect(inWords(free)).toEqual([]);
      expect(free).not.toContain('basis-full');
      expect(free).not.toContain(why('draftReceipt'));
    }
  });

  it('point, held for the last unit to come, to the act that ends the order (P5.W5b)', () => {
    const last = act('cancelRemainder', CLOSE, 'nothingLeft');
    for (const [ends, reason] of [
      [act('cancel', CLOSE), 'nothingLeft'],
      [act('close', CLOSE), 'nothingLeftClose'],
      [act('close', CLOSE, 'outOfReach'), 'nothingLeftClose'],
    ] as const) {
      const html = render(orderDetail({ availableActions: [ends, last] }));
      expect(inWords(html)).toEqual([...(ends.enabled ? [] : [why('outOfReach')]), why(reason)]);
      expect(html).toContain(`title="${why(reason)}"`);
    }
  });

  it('say so beside their own buttons, whatever the approval panel says, and not twice in one place (P5.W5b)', () => {
    const waiting = (viewerMayDecide: boolean) =>
      render(
        orderDetail({
          status: 'pendingApproval',
          approvalTrail: pendingTrail({ viewerMayDecide }),
          availableActions: [
            act('decide', APPROVE, 'outOfReach'),
            act('return', APPROVE, 'outOfReach'),
            act('print', PRINT, 'outOfReach'),
            act('cancel', CLOSE, 'draftReceipt'),
          ],
        }),
        [VIEW, APPROVE],
      );
    // The panel's two say theirs in it: the header's say their own under the header, the same words too.
    const apart = waiting(true);
    expect(inPanel(apart)).toEqual(['decide', 'return']);
    expect(inWords(apart, 'chain')).toEqual([why('outOfReach')]);
    expect(inWords(apart)).toEqual([why('outOfReach'), why('draftReceipt')]);
    expect(apart.indexOf('data-act-reason')).toBeLessThan(apart.indexOf('data-chain-reason'));
    // All four in the header: what the chain's say there is not said again beside it.
    const together = waiting(false);
    expect(inPanel(together)).toEqual([]);
    expect(inWords(together, 'chain')).toEqual([why('outOfReach')]);
    expect(inWords(together)).toEqual([why('draftReceipt')]);
    expect(together.indexOf('data-chain-reason')).toBeLessThan(together.indexOf('data-act-reason'));
  });
});

describe('its paper (P4.W4)', () => {
  const mayPrint = [act('print', PRINT)];
  const t = (key: string, params?: Record<string, string | number>): string =>
    translate('ar', key, params);
  const open = vi.mocked(openPrintWindow);
  const written = vi.mocked(writePrintWindow);
  const asked = vi.mocked(ordersApi.printPurchaseOrder);
  const said = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
  const FAILED = ar(`${R}.paper.failed`);
  const COUNTED = ar(`${P}.paper.maybeCounted`, { number: 'PO-2026-000007' });
  const broken = new ApiError(ErrorCodes.INTERNAL, 'x', 503);
  /** What a print meets when the network drops, sent with the browser online or not. */
  const dropped = async (onLine: boolean): Promise<Error> => {
    vi.stubGlobal('navigator', { onLine });
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
    try {
      await post('/x', {});
    } catch (error) {
      if (error instanceof Error) return error;
    } finally {
      vi.unstubAllGlobals();
    }
    throw new Error('the print was answered');
  };
  beforeEach(() => {
    open.mockReset().mockReturnValue({ close: vi.fn() } as unknown as Window);
    written.mockReset();
    asked.mockReset().mockResolvedValue(orderPaper());
  });

  it('is printed at the press the first time, and so is a preview: no dialog, and the tab first', async () => {
    for (const order of [
      orderDetail({ status: 'approved', issuedAt: null, availableActions: mayPrint }),
      orderDraft({ availableActions: mayPrint }),
    ]) {
      vi.clearAllMocks();
      const html = render(order);
      expect(html, order.status).toContain(ar(`${P}.acts.print`));
      press('data-order-act', 'print');
      // Opened within the click, before anything is awaited.
      expect(open, order.status).toHaveBeenCalledTimes(1);
      await vi.waitFor(() => expect(written).toHaveBeenCalledTimes(1));
      expect(state.open, order.status).toBeNull();
      expect(asked, order.status).toHaveBeenCalledExactlyOnceWith('po-1');
      expect(open.mock.invocationCallOrder[0]).toBeLessThan(asked.mock.invocationCallOrder[0] ?? 0);
      expect(said, order.status).not.toHaveBeenCalled();
    }
  });

  /** The page's print as it stands: `usePrintPurchaseOrder`'s own answer, but for these. */
  const printing = (state: { isPending?: boolean }): void =>
    void vi.mocked(usePrintPurchaseOrder).mockReturnValueOnce({
      isPending: false,
      mutateAsync: asked,
      ...state,
    } as unknown as ReturnType<typeof usePrintPurchaseOrder>);

  it('is made one at a time, by a button that says so and keeps the focus', () => {
    const order = orderDetail({ availableActions: mayPrint });
    printing({ isPending: true });
    const html = render(order);
    expect(actsDrawn(html)).toEqual(['print:on']);
    expect(html).toMatch(
      /<button[^>]*aria-disabled="true"[^>]*data-order-act="print"|<button[^>]*data-order-act="print"[^>]*aria-disabled="true"/u,
    );
    press('data-order-act', 'print');
    expect(open).not.toHaveBeenCalled();
    expect(state.open).toBeNull();
    expect(render(order)).not.toContain('aria-disabled="true"');
  });

  it('asks before the second though the record does not say the first yet, or never may', () => {
    const order = orderDetail({ status: 'approved', availableActions: mayPrint });
    const counting = vi.fn();
    for (const known of [
      { count: 1, unsure: false },
      { count: 0, unsure: true },
    ]) {
      state.open = null;
      vi.mocked(usePrintsSoFar).mockReturnValueOnce({ ...known, lastAt: null, counting });
      render(order);
      press('data-order-act', 'print');
      expect(open).not.toHaveBeenCalled();
      expect(state.open).toBe('print');
      vi.mocked(usePrintsSoFar).mockReturnValueOnce({ ...known, lastAt: null, counting });
      const html = render(order);
      expect(factsOf(html, 'data-order-prints=""')).toEqual([[f('printCount'), `${known.count}`]]);
      expect(html.includes('data-order-print-unsure')).toBe(known.unsure);
    }
  });

  it('sends each print through what counts them, for the order as it was last read', async () => {
    const counting = vi.fn((send: () => Promise<AdministrationPurchaseOrderPaperDto>) => send());
    vi.mocked(usePrintsSoFar).mockReturnValueOnce({
      count: 0,
      lastAt: null,
      unsure: false,
      counting,
    });
    const order = orderDetail({ status: 'approved', availableActions: mayPrint });
    render(order);
    // Counted, as an approved order's prints are, whose moment is the reading's.
    expect(vi.mocked(usePrintsSoFar).mock.lastCall).toEqual([order, true, expect.any(Number)]);
    expect(vi.mocked(usePrintsSoFar).mock.lastCall?.[2]).toBeGreaterThan(0);
    press('data-order-act', 'print');
    await vi.waitFor(() => expect(asked).toHaveBeenCalledExactlyOnceWith('po-1'));
    expect(counting).toHaveBeenCalledOnce();
  });

  it('is asked about once one was printed, and nothing is opened or sent before the confirm', async () => {
    const order = orderDetail({
      availableActions: mayPrint,
      printCount: 1,
      lastPrintedAt: '2026-12-21T09:00:00.000Z',
    });
    expect(render(order)).not.toContain('data-order-prints');
    press('data-order-act', 'print');
    expect(state.open).toBe('print');
    const html = render(order);
    // In the order's own words: a goods receipt's question is the same dialog (P5.W6a).
    const asks = html.slice(html.indexOf('role="dialog"'));
    expect(asks).toContain(`>${ar(`${P}.acts.print`)}</h2>`);
    expect(asks).toContain(ar(`${P}.dialogs.print.body`));
    expect(asks).toContain('data-order-prints=""');
    expect(open).not.toHaveBeenCalled();
    expect(asked).not.toHaveBeenCalled();
    press('children', ar('common.print'));
    // The confirm is the click the tab opens in.
    expect(open).toHaveBeenCalledTimes(1);
    expect(state.open).toBeNull();
    await vi.waitFor(() => expect(written).toHaveBeenCalledTimes(1));
    expect(asked).toHaveBeenCalledExactlyOnceWith('po-1');
    // Left without printing, it asks for nothing.
    vi.clearAllMocks();
    press('data-order-act', 'print');
    render(order);
    press('children', ar('common.cancel'));
    expect(state.open).toBeNull();
    expect(open).not.toHaveBeenCalled();
  });

  it('says a blocked tab, for which nothing was asked, and nothing over a paper that printed', async () => {
    const load = vi.fn(() => Promise.resolve(orderPaper()));
    open.mockReturnValue(null);
    await printOrderAndSay(load, orderDetail({ status: 'approved' }), 'ar', t);
    expect(load).not.toHaveBeenCalled();
    expect(said).toHaveBeenCalledExactlyOnceWith(FAILED, ar(`${R}.paper.popupBlocked`));
    said.mockClear();
    open.mockReturnValue({ close: vi.fn() } as unknown as Window);
    await printOrderAndSay(load, orderDetail({ status: 'approved' }), 'ar', t);
    expect(load).toHaveBeenCalledTimes(1);
    // The tab's own words, while it waits and once it is written.
    expect(open).toHaveBeenLastCalledWith(ar('common.loading'));
    for (const word of ['common.print', 'common.close']) {
      expect(written.mock.lastCall?.[1], word).toContain(`>${ar(word)}</button>`);
    }
    expect(said).not.toHaveBeenCalled();
  });

  /** What the toast says of a print that failed so, on an order in this status. */
  const reason = async (
    load: () => Promise<AdministrationPurchaseOrderPaperDto>,
    status: AdministrationPurchaseOrderStatus,
  ): Promise<unknown> => {
    said.mockClear();
    await printOrderAndSay(load, orderDetail({ status }), 'ar', t);
    expect(said).toHaveBeenCalledTimes(1);
    expect(said.mock.lastCall?.[0]).toBe(FAILED);
    return said.mock.lastCall?.[1];
  };
  const failing = (error: unknown) => () =>
    Promise.reject<AdministrationPurchaseOrderPaperDto>(error);

  it('says why the server refused it: that the order has no paper now, or the refusal’s own words', async () => {
    const none = new ApiError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 'x', 422, [
      { field: 'status', code: 'notAvailable', message: 'x' },
    ]);
    expect(await reason(failing(none), 'cancelled')).toBe(ar(`${P}.refusals.paperNotAvailable`));
    for (const refused of [
      new ApiError(ErrorCodes.FORBIDDEN, 'x', 403),
      new ApiError(ErrorCodes.NOT_FOUND, 'x', 404),
    ]) {
      expect(await reason(failing(refused), 'approved')).toBe(errorMessage(refused, 'ar'));
    }
  });

  it('says that a paper no answer came to may have been counted, and never so of a preview', async () => {
    const lost = await dropped(true);
    for (const status of ADMINISTRATION_PURCHASE_ORDER_STATUSES) {
      for (const error of [broken, lost]) {
        expect(await reason(failing(error), status), status).toBe(
          PO_PRINTS_RECORD[status] ? COUNTED : errorMessage(error, 'ar'),
        );
      }
    }
    // One that never left the browser was counted by nobody.
    const kept = await dropped(false);
    expect(await reason(failing(kept), 'approved')).toBe(errorMessage(kept, 'ar'));
  });

  it('says so too of one that was answered its number and could not be written, whatever the page showed', async () => {
    const torn = new Error('no tab');
    written.mockImplementation(() => {
      throw torn;
    });
    for (const status of ['approved', 'pendingApproval'] as const) {
      const counted = () => Promise.resolve(orderPaper({ printNumber: 2 }));
      expect(await reason(counted, status), status).toBe(COUNTED);
      const preview = () => Promise.resolve(orderPaper({ status, printNumber: null }));
      expect(await reason(preview, status), status).toBe(errorMessage(torn, 'ar'));
    }
  });

  it('is judged by the order’s own status when its page prints it', async () => {
    asked.mockRejectedValue(broken);
    for (const [order, why] of [
      [orderDetail({ availableActions: mayPrint }), COUNTED],
      [orderDraft({ availableActions: mayPrint }), errorMessage(broken, 'ar')],
    ] as const) {
      said.mockClear();
      render(order);
      press('data-order-act', 'print');
      await vi.waitFor(() => expect(said).toHaveBeenCalledExactlyOnceWith(FAILED, why));
    }
  });

  it('is counted last among the order’s steps, for every reader, and not before the first', () => {
    const printed = orderDetail({ printCount: 1250, lastPrintedAt: '2026-12-21T09:00:00.000Z' });
    for (const key of [VIEW, APPROVE]) {
      expect(factsOf(render(printed, [key]), 'data-order-stamps=""').slice(-2), key).toEqual([
        [f('printCount'), formatNumber(1250, 'ar')],
        [f('lastPrintedAt'), formatDate('2026-12-21T09:00:00.000Z', 'ar')],
      ]);
    }
    const unprinted = render(orderDetail());
    for (const key of ['printCount', 'lastPrintedAt']) expect(unprinted).not.toContain(f(key));
  });
});

describe('the copy its supplier signed (P4.W4)', () => {
  const NONE = ar(`${R}.signedCopy.none`);
  const watched = vi.mocked(PurchaseOrderSignedCopy);

  it('has a card on an issued order, for whoever opened it, an order with neither chain nor rounds too', () => {
    for (const key of [VIEW, APPROVE]) {
      const html = render(orderDetail(), [key]);
      expect(html, key).toContain('data-order-signed-copy=""');
      expect(html, key).toContain(NONE);
      // It stands beside the order and its award, and nobody files who is listed no act.
      expect(html.match(/lg:col-span-2/gu), key).toHaveLength(2);
      expect(html, key).not.toContain('data-signed-copy-file');
      expect(actsDrawn(html), key).toEqual([]);
    }
    // The act is its card's, and no button of the header's.
    const filer = render(orderDetail({ availableActions: [act('signedCopy', ISSUE)] }));
    expect(filer).toContain('data-signed-copy-file');
    expect(actsDrawn(filer)).toEqual([]);
  });

  it('stands under the chain and the earlier rounds, on the live record', () => {
    const order = orderDetail({ approvalTrail: pendingTrail(), approvalRounds: [returnedRound()] });
    const html = render(order);
    const places = [
      `>${ar('approvals.title')}<`,
      'data-approval-round="1"',
      'data-order-signed-copy=""',
      `>${ar(`${R}.sections.award`)}</h3>`,
    ].map((marker) => html.indexOf(marker));
    expect(places).not.toContain(-1);
    expect(places).toEqual([...places].sort((a, b) => a - b));
    expect(watched.mock.lastCall?.[0]).toMatchObject({ order, unread: false, rereading: false });
    const offline = new ApiError(ErrorCodes.INTERNAL, 'x', 503);
    render(order, [VIEW], { failure: offline });
    expect(watched.mock.lastCall?.[0].unread).toBe(true);
  });

  it('is on no order before its issue, and on a cancelled one for the copy it kept alone', () => {
    const CARD = 'data-order-signed-copy';
    const approved = orderDetail({ status: 'approved', issuedAt: null });
    const cancelled = orderDetail({ status: 'cancelled' });
    expect(render(approved)).not.toContain(CARD);
    expect(render(cancelled)).not.toContain(CARD);
    const kept = render({ ...cancelled, signedCopy: signedCopy() });
    expect(kept).toContain(CARD);
    expect(kept).toContain('award-signed.pdf');
  });

  it('keeps its place out of sight where the column holds nothing, so an open filing says why it closes', () => {
    const cancelled = orderDetail({ status: 'cancelled' });
    const html = render(cancelled);
    expect(html).toContain('<div class="hidden"></div>');
    expect(html).not.toContain('lg:row-span-2');
    // Drawn still, by the one element that drew it on the issued order.
    expect(watched.mock.lastCall?.[0].order).toBe(cancelled);
    expect(SOURCE.match(/<PurchaseOrderSignedCopy\b/gu)).toHaveLength(1);
    expect(render()).toContain('<div class="space-y-4 lg:row-span-2">');
  });

  it('reads the order again when the copy would not open', async () => {
    const reread = vi.mocked(ordersApi.getPurchaseOrder).mockResolvedValue(orderDetail());
    render(orderDetail({ signedCopy: signedCopy() }));
    expect(reread).not.toHaveBeenCalled();
    watched.mock.lastCall?.[0].onRefused();
    await vi.waitFor(() => expect(reread).toHaveBeenCalledWith('po-1'));
  });
});

describe('what it says of the order', () => {
  it('names the supplier, the RFQ, the branch, the people and the days', () => {
    const html = render(
      orderDetail({
        deliveryTerms: 'التسليم بالمخزن',
        notes: 'عاجل',
        createdAt: '2026-12-10T09:00:00.000Z',
      }),
    );
    expect(fact(html, f('supplier'))).toBe('<span dir="auto">المورد الأول</span>');
    expect(fact(html, f('supplierCode'))).toBe('<span dir="ltr">SUP-00001</span>');
    expect(fact(html, f('rfq'))).toBe('<span dir="ltr">RFQ-2026-000007</span>');
    expect(fact(html, f('branch'))).toBe('فرع القاهرة');
    expect(text(fact(html, f('buyer')))).toBe('هبة سالم');
    expect(text(fact(html, f('awardedBy')))).toBe('ليلى منصور');
    expect(fact(html, f('businessDate'))).toBe(formatYmd('2026-12-18', 'ar'));
    expect(fact(html, f('createdAt'))).toBe(formatDate('2026-12-10T09:00:00.000Z', 'ar'));
    expect(fact(html, f('delivery'))).toBe(formatYmd('2027-01-10', 'ar'));
    expect(text(fact(html, f('deliveryTerms')))).toBe('التسليم بالمخزن');
    expect(fact(html, f('paymentTerms'))).toBe('—');
    expect(text(fact(render(orderDetail({ paymentTerms: 'آجل' })), f('paymentTerms')))).toBe('آجل');
    expect(text(fact(html, f('notes')))).toBe('عاجل');
    // The RFQ's record opens for whoever may read one.
    expect(html).not.toContain('href="/administration/rfqs/rfq-1"');
    expect(fact(render(orderDetail(), [VIEW, RFQ_VIEW]), f('rfq'))).toContain(
      'href="/administration/rfqs/rfq-1"',
    );
    const early = render(orderDraft({ expectedDeliveryAt: null }));
    expect([f('businessDate'), f('delivery')].map((label) => fact(early, label))).toEqual([
      '—',
      '—',
    ]);
  });

  it('names each person by the act that was theirs, whoever else acted on it', () => {
    const ids = ['u-a', 'u-b', 'u-c', 'u-d', 'u-e'];
    const html = render(
      orderDetail({
        createdByUserId: 'u-a',
        submittedBy: 'u-b',
        approvedByUserId: 'u-c',
        issuedByUserId: 'u-d',
        award: orderAward({ awardedByUserId: 'u-e' }),
      }),
      [VIEW],
      { more: ids.map((id) => profileOf(id, { ar: id, en: id })) },
    );
    expect(
      ['buyer', 'submittedBy', 'decidedBy', 'issuedBy', 'awardedBy'].map((key) =>
        text(fact(html, f(key))),
      ),
    ).toEqual(ids);
  });

  it('adds up in the order it is read, the adjustment in words, its reason after', () => {
    expect(factsOf(render(), 'data-order-totals=""')).toEqual([
      [total('net'), money(1250)],
      [total('adjustment'), ar(`${R}.comparison.addition`, { amount: money(50) })],
      [total('tax'), money(182)],
      [total('final'), money(1482)],
    ]);
    const discount = render(
      orderDetail({ adjustment: -20, adjustmentNote: 'خصم كمية', tax: 0, finalTotal: 1230 }),
    );
    expect(factsOf(discount, 'data-order-totals=""').slice(1)).toEqual([
      [total('adjustment'), ar(`${R}.comparison.discount`, { amount: money(20) })],
      [total('tax'), money(0)],
      [total('final'), money(1230)],
      [total('adjustmentNote'), 'خصم كمية'],
    ]);
    expect(factsOf(render(orderDetail({ adjustment: 0 })), 'data-order-totals=""')[1]).toEqual([
      total('adjustment'),
      '—',
    ]);
  });

  it('keeps the totals as approved, and says what was cancelled and what the order then comes to', () => {
    const cut = orderDetail({ cancelledTotal: 375 });
    const said = (order: AdministrationPurchaseOrderDetailDto): [string, string][] =>
      factsOf(render(order), 'data-order-totals=""').slice(3);
    expect(said(cut)).toEqual([
      [total('final'), money(1482)],
      [total('cancelled'), money(375)],
      [total('remaining'), money(875)],
    ]);
    // Cancelled whole since, the part alone would read as all that was cancelled.
    expect(said({ ...cut, status: 'cancelled' })).toEqual([[total('final'), money(1482)]]);
  });

  it('says each step it went through, by whom and why, and none it did not', () => {
    const at = (day: string): string => `2026-12-${day}T09:00:00.000Z`;
    const day = (one: string): string => formatDate(at(one), 'ar');
    const steps = (order: AdministrationPurchaseOrderDetailDto): [string, string][] =>
      factsOf(render(order), 'data-order-stamps=""');
    expect(render(orderDraft())).not.toContain('data-order-stamps');
    expect(
      steps(orderDetail({ submittedAt: at('18'), approvedAt: at('19'), issuedAt: at('20') })),
    ).toEqual([
      [f('submittedAt'), day('18')],
      [f('submittedBy'), 'هبة سالم'],
      [f('approvedAt'), day('19')],
      [f('decidedBy'), 'كريم فؤاد'],
      [f('issuedAt'), day('20')],
      [f('issuedBy'), 'هبة سالم'],
    ]);
    // Returned once and submitted again: the return stays among them.
    expect(
      steps(
        orderDetail({
          returnedAt: at('19'),
          returnedByUserId: 'u-manager',
          returnReason: 'راجعوا الكمية',
        }),
      ),
    ).toEqual(
      expect.arrayContaining([
        [f('returnedAt'), day('19')],
        [f('returnedBy'), 'كريم فؤاد'],
        [f('returnReason'), 'راجعوا الكمية'],
      ]),
    );
    const whole = orderDetail({
      status: 'cancelled',
      cancelledAt: at('22'),
      cancelledByUserId: 'u-head',
    });
    expect(steps(whole)).toContainEqual([f('cancelledBy'), 'ليلى منصور']);
    // The rest of an approved order cancelled, and then nothing left of it.
    expect(
      steps(
        orderDetail({
          status: 'cancelled',
          submittedAt: null,
          approvedAt: null,
          issuedAt: null,
          remainderCancelledAt: at('21'),
          remainderCancelledByUserId: 'u-manager',
          remainderCancelReason: 'اعتذر المورد عن الباقي',
          cancelledAt: at('22'),
          cancelledByUserId: 'u-gone',
          cancelReason: 'لم يصدر الأمر',
        }),
      ),
    ).toEqual([
      [f('remainderCancelledAt'), day('21')],
      [f('remainderCancelledBy'), 'كريم فؤاد'],
      [f('remainderCancelReason'), 'اعتذر المورد عن الباقي'],
      [f('cancelledAt'), day('22')],
      // An account the directory does not answer for.
      [f('cancelledBy'), '—'],
      [f('cancelReason'), 'لم يصدر الأمر'],
    ]);
    // A rejection's reason is its step's own comment.
    const trail = pendingTrail({
      steps: pendingTrail().steps.map((step, i) =>
        i === 0 ? { ...step, outcome: 'rejected' as const, comment: 'السعر مرتفع' } : step,
      ),
    });
    const rejected = orderDetail({
      status: 'rejected',
      submittedAt: null,
      approvedAt: null,
      approvedByUserId: null,
      issuedAt: null,
      rejectedAt: at('19'),
      rejectedByUserId: 'u-manager',
      approvalTrail: trail,
    });
    expect(steps(rejected)).toEqual([
      [f('rejectedAt'), day('19')],
      [f('decidedBy'), 'كريم فؤاد'],
      [f('rejectionReason'), 'السعر مرتفع'],
    ]);
  });

  it('says last how it closed: ended short, by whom and why, or by a receipt, which is no act of anybody', () => {
    const last = (order: AdministrationPurchaseOrderDetailDto): [string, string][] => {
      const steps = factsOf(render(order), 'data-order-stamps=""');
      return steps.slice(steps.findIndex(([label]) => label === f('closedAt')));
    };
    const closed = formatDate('2026-12-26T10:00:00.000Z', 'ar');
    expect(last(orderEnded())).toEqual([
      [f('closedAt'), closed],
      // As the server names them: the account is another's in the directory of these cases.
      [f('closedBy'), 'ليلى سامي'],
      [f('closeReason'), 'توقف المورد عن التوريد'],
    ]);
    // In the reader's own language, and every drawing here is in Arabic.
    expect(SOURCE).toContain('localized(order.closedByName, locale)');
    // Whoever ended it may be gone; the reason stays, so it is still an order that somebody ended.
    expect(last(orderEnded({ closedByName: null }))[1]).toEqual([f('closedBy'), '—']);
    expect(noteOf(render(orderEnded()), f('closedAt'))).toBe('');
    expect(last(orderCompleted())).toEqual([[f('closedAt'), closed]]);
    expect(noteOf(render(orderCompleted()), f('closedAt'))).toBe(ar(`${P}.closedByReceipt`));
    // The rest of the order cancelled, then all that was left of it received.
    const after = orderCompleted({
      remainderCancelledAt: '2026-12-22T09:00:00.000Z',
      remainderCancelledByUserId: 'u-manager',
      remainderCancelReason: 'اعتذر المورد عن الباقي',
    });
    expect(last(after)).toHaveLength(1);
    expect(render(after)).toContain(`>${f('remainderCancelledAt')}</dt>`);
    // Not closed, or open again since a receipt was corrected.
    for (const order of [orderDetail(), orderDetail({ receiptStatus: 'partiallyReceived' })]) {
      expect(render(order)).not.toContain(`>${f('closedAt')}</dt>`);
    }
  });

  it('puts the chain and the earlier rounds beside it, and takes the row where there is neither', () => {
    // Nor the signed copy's card, which an issued order has.
    const alone = render(orderDetail({ status: 'approved', issuedAt: null }));
    expect(alone).not.toContain(ar('approvals.title'));
    expect(alone).not.toContain('lg:col-span-2');
    const html = render(
      orderDetail({
        status: 'pendingApproval',
        approvalTrail: pendingTrail(),
        approvalRounds: [returnedRound()],
      }),
    );
    expect(html).toContain(ar('approvals.title'));
    expect(html).toContain('data-approval-round="1"');
    expect(html).toContain('السعر مناسب');
    // The order and its award beside them; the lines take the whole row.
    expect(html.match(/lg:col-span-2/gu)).toHaveLength(2);
    // Each stands without the other: a first submission has no round, and a returned draft no chain.
    const first = render(orderDetail({ status: 'pendingApproval', approvalTrail: pendingTrail() }));
    expect(first).toContain(ar('approvals.title'));
    expect(first).not.toContain('data-approval-round');
    const back = render(orderReturned());
    expect(back).toContain('data-approval-round="1"');
    expect(back).not.toContain(ar('approvals.title'));
    for (const one of [first, back]) expect(one.match(/lg:col-span-2/gu)).toHaveLength(2);
  });

  it('says of a returned draft who returned it, why, and that its quantities went back', () => {
    const returned = orderReturned();
    const noticeOf = (order: AdministrationPurchaseOrderDetailDto): string =>
      render(order).split('data-order-returned=""')[1]?.split('</div>')[0] ?? '';
    const notice = noticeOf(returned);
    for (const said of [
      ar(`${P}.returnedNotice`),
      '<span dir="auto">راجعوا الكمية</span>',
      `${f('returnedBy')}: <span dir="auto">كريم فؤاد</span>`,
      ar(`${P}.returnedQuantities`),
    ]) {
      expect(notice).toContain(said);
    }
    // An account the directory does not answer for leaves no label with nobody after it.
    const nobody = noticeOf(orderReturned({ returnedByUserId: 'u-gone' }));
    expect(nobody).toContain(ar(`${P}.returnedNotice`));
    expect(nobody).not.toContain(f('returnedBy'));
    // Submitted again, it is a draft no more; and a draft never returned has nothing to say.
    expect(render({ ...returned, status: 'pendingApproval' })).not.toContain('data-order-returned');
    expect(render(orderDraft())).not.toContain('data-order-returned');
  });
});

describe('the award it came from', () => {
  const title = ar(`${R}.sections.award`);
  const cardOf = (over: Partial<AdministrationPurchaseOrderDetailDto>): string =>
    card(render(orderDetail(over)), title);

  it('stands beside the order in the supplier’s own figures, and is no card where there was none', () => {
    const html = cardOf({});
    expect(html).toContain(ar(`${P}.award.asQuoted`));
    expect(fact(html, ar(`${R}.quotations.fields.reference`))).toBe(
      '<span dir="ltr">Q-88/2026</span>',
    );
    const totals = (key: string): string => fact(html, ar(`${R}.comparison.totals.${key}`));
    // Not the order's own, which took a part of it.
    expect(['lines', 'adjustment', 'tax', 'total'].map(totals)).toEqual([
      money(2000),
      ar(`${R}.comparison.addition`, { amount: money(100) }),
      money(294),
      money(2394),
    ]);
    expect(fact(html, ar(`${R}.quotations.fields.validUntil`))).toBe(formatYmd('2027-01-15', 'ar'));
    // A supplier's own reference is broken where it must be, so it never widens a phone's page.
    expect(html).toMatch(/<dd class="[^"]*break-all[^"]*"><span dir="ltr">Q-88\/2026<\/span>/u);
    expect(html).not.toContain(ar(`${R}.comparison.marks.expired`));
    expect(html).not.toContain(ar(`${R}.comparison.shortfallReason`));
    expect(html).not.toContain(ar(`${P}.award.others`));
    expect(render(orderDetail({ award: null }))).not.toContain(`>${title}</h3>`);
  });

  it('says an expired offer and the buyer’s note on it, and why the award chose as it did', () => {
    const html = cardOf({
      expiredOfferNote: 'أكد المورد السعر هاتفيًا',
      award: orderAward({
        expired: true,
        shortfallReason: 'مورد وحيد معتمد',
        justifications: [
          {
            itemCode: 'ITM-00001',
            itemName: { ar: 'ورق تصوير', en: 'Copy paper' },
            justification: 'أسرع توريدًا',
          },
        ],
      }),
    });
    expect(html).toContain(`>${ar(`${R}.comparison.marks.expired`)}</dd>`);
    expect(text(fact(html, ar(`${P}.award.expiredNote`)))).toBe('أكد المورد السعر هاتفيًا');
    expect(text(fact(html, ar(`${R}.comparison.shortfallReason`)))).toBe('مورد وحيد معتمد');
    expect(html).toContain('<span dir="auto">أسرع توريدًا</span>');
    expect(html).toContain('ITM-00001');
  });

  it('marks each of the two an order may carry above its quotation, and no order that does not', () => {
    const marks = (tax: boolean, adjustment: boolean): string[] =>
      [
        ...cardOf({ aboveQuotation: { tax, adjustment } }).matchAll(
          /role="note" data-order-above="([a-z]+)"[^>]*>([^<]*)</gu,
        ),
      ].map((m) => `${m[1] ?? ''}: ${m[2] ?? ''}`);
    const TAX = `tax: ${ar(`${P}.award.aboveTax`)}`;
    const ADJUSTMENT = `adjustment: ${ar(`${P}.award.aboveAdjustment`)}`;
    expect(marks(false, false)).toEqual([]);
    expect(marks(true, false)).toEqual([TAX]);
    expect(marks(false, true)).toEqual([ADJUSTMENT]);
    expect(marks(true, true)).toEqual([TAX, ADJUSTMENT]);
  });

  it('lists the award’s other orders, each opened by its number, with what each comes to', () => {
    const html = cardOf({
      otherOrders: [
        orderSibling(),
        orderSibling({
          id: 'po-3',
          number: 'PO-2026-000005',
          status: 'rejected',
          adjustment: -10,
          rejectionReason: 'السعر مرتفع',
        }),
      ],
    });
    expect(html).toContain(ar(`${P}.award.others`));
    const [first, second] = html
      .split('data-order-sibling="')
      .slice(1)
      .map((one) => one.split('</li>')[0] ?? '');
    expect(first).toContain('href="/administration/purchase-orders/po-2"');
    expect(first).toContain('PO-2026-000006');
    expect(first).toContain(ar(`${P}.status.approved`));
    expect(first).toContain('المورد الثاني');
    const lines = (one: string | undefined): string[] =>
      [...(one ?? '').matchAll(/<p class="text-slate-600[^>]*>([\s\S]*?)<\/p>/gu)].map((m) =>
        text(m[1] ?? ''),
      );
    expect(lines(first)).toEqual([
      `${total('net')}: ${money(200)}`,
      `${total('tax')}: ${money(28)}`,
      `${total('final')}: ${money(228)}`,
    ]);
    expect(lines(second)).toContain(
      `${total('adjustment')}: ${ar(`${R}.comparison.discount`, { amount: money(10) })}`,
    );
    expect(lines(second).at(-1)).toBe(`${f('rejectionReason')}: السعر مرتفع`);
  });
});

const TWO = orderLine({
  sources: [
    orderSource({ qty: 6 }),
    orderSource({
      purchaseRequestId: 'pr-2',
      purchaseRequestNumber: 'PR-2026-000021',
      prLineId: 'a-2',
      qty: 4,
    }),
  ],
});
/** The parts of a line's cell that name its requests, by the request line each carries. */
const sourcesOf = (html: string): string[] =>
  html
    .split('data-order-source="')
    .slice(1)
    .map((one) => text(`<${one.split('</li>')[0] ?? ''}`));

describe('its lines', () => {
  it('are nine columns, each cell in its own direction', () => {
    const html = render(
      orderDetail({ lines: [orderLine({ stockTracked: false, notes: 'مقاس A4' })] }),
    );
    expect(headings(html)).toEqual(
      [
        'itemCode',
        'item',
        'unit',
        'qty',
        'unitPrice',
        'lineTotal',
        'warehouse',
        'sources',
        'notes',
      ].map((key) => ar(`${P}.lines.${key}`)),
    );
    const cells = rowOf(html, 'ITM-00001');
    expect(cells[0]).toContain('dir="ltr"');
    expect(text(cells[1] ?? '')).toBe(`ورق تصوير${ar('administration.items.picker.nonStock')}`);
    expect(text(cells[2] ?? '')).toBe('رزمة');
    expect(text(cells[3] ?? '')).toBe('10');
    expect(text(cells[4] ?? '')).toBe(money(125));
    expect(text(cells[5] ?? '')).toBe(money(1250));
    expect(text(cells[6] ?? '')).toBe('مخزن القاهرة الرئيسيCAI-01 — القاهرة');
    // The code is kept whole and the branch's name may wrap, so a long one never widens the table.
    expect(cells[6]).toMatch(
      /<span class="block text-xs [^"]*"><span dir="ltr" class="whitespace-nowrap font-mono">CAI-01</u,
    );
    expect(cells[8]).toBe('<span dir="auto">مقاس A4</span>');
    // A draft may not have said where, and an order may keep a warehouse without its branch.
    const nowhere = render(orderDraft({ lines: [orderLine({ deliveryWarehouse: null })] }));
    expect(text(rowOf(nowhere, 'ITM-00001')[6] ?? '')).toBe('—');
    const { deliveryWarehouse } = orderLine();
    const branchless = orderLine({
      deliveryWarehouse: deliveryWarehouse && { ...deliveryWarehouse, branchName: null },
    });
    expect(text(rowOf(render(orderDetail({ lines: [branchless] })), 'ITM-00001')[6] ?? '')).toBe(
      'مخزن القاهرة الرئيسيCAI-01',
    );
  });

  it('say beside a quantity what came of it, what was cancelled, and what is still to come while it may', () => {
    const received = (qty: string): string => ar(`${P}.lines.received`, { qty });
    const cancelled = (qty: string): string => ar(`${P}.lines.cancelled`, { qty });
    const toCome = (qty: string): string => ar(`${G}.lines.toComeIs`, { qty });
    const said = (
      status: AdministrationPurchaseOrderStatus,
      line: Partial<Parameters<typeof orderLine>[0]>,
    ): string[] =>
      [
        ...(
          rowOf(render(orderDetail({ status, lines: [orderLine(line)] })), 'ITM-00001')[3] ?? ''
        ).matchAll(/<span[^>]*>([^<]*)<\/span>/gu),
      ].map((m) => m[1] ?? '');
    // Nothing came and nothing was cancelled: the quantity says it all.
    expect(said('issued', {})).toEqual(['10']);
    expect(said('issued', { cancelledQty: 3 })).toEqual(['10', cancelled('3'), toCome('7')]);
    expect(said('issued', { receivedQty: 4 })).toEqual(['10', received('4'), toCome('6')]);
    const both = { receivedQty: 4, cancelledQty: 3 };
    expect(said('issued', both)).toEqual(['10', received('4'), cancelled('3'), toCome('3')]);
    // One line of several may be whole while the order waits for the others.
    expect(said('issued', { receivedQty: 10 })).toEqual(['10', received('10'), toCome('0')]);
    // In the reader's figures, as the quantity itself.
    expect(said('issued', { qty: 2500, receivedQty: 1250 })).toEqual([
      '2,500',
      received('1,250'),
      toCome('1,250'),
    ]);
    // A part cancelled before the order was sent.
    expect(said('approved', { cancelledQty: 3 })).toEqual(['10', cancelled('3'), toCome('7')]);
    // Of an order that ended nothing is to come, nor of one that closed.
    expect(said('cancelled', { cancelledQty: 3 })).toEqual(['10', cancelled('3')]);
    expect(said('closed', { receivedQty: 4, cancelledQty: 6 })).toEqual([
      '10',
      received('4'),
      cancelled('6'),
    ]);
    expect(said('closed', { receivedQty: 10 })).toEqual(['10', received('10')]);
  });

  it('name each request it buys for, opened by whoever may read one', () => {
    const order = orderDetail({ lines: [TWO] });
    expect(sourcesOf(render(order))).toEqual(['PR-2026-000014', 'PR-2026-000021']);
    expect(render(order)).not.toContain('href="/administration/purchase-requests/');
    for (const key of ['view', 'approve']) {
      const html = render(order, [VIEW, `administrationPurchaseRequest.${key}`]);
      expect(html, key).toContain('href="/administration/purchase-requests/pr-1"');
      expect(html, key).toContain('href="/administration/purchase-requests/pr-2"');
    }
  });

  it('open to say how much is for each, and what it still holds: the newest request loses first', () => {
    const words = ar(`${P}.lines.shares`);
    const order = orderDetail({ lines: [{ ...TWO, cancelledQty: 5 }] });
    render(order);
    const opener = page.buttons.find((one) => one['aria-label'] === `${words} — ورق تصوير`);
    expect(opener?.['aria-expanded']).toBe(false);
    (opener?.onClick as () => void)();
    const held = (qty: string): string => ar(`${P}.lines.held`, { qty });
    const opened = render(order);
    expect(sourcesOf(opened)).toEqual([
      `PR-2026-000014 — 6${held('5')}`,
      `PR-2026-000021 — 4${held('0')}`,
    ]);
    expect(
      page.buttons.find((one) => one['aria-label'] === `${words} — ورق تصوير`)?.['aria-expanded'],
    ).toBe(true);
    // The dash goes with its figure, and the opener keeps to the button's one line.
    expect(opened).toContain('<span class="whitespace-nowrap tabular-nums">— 6</span>');
    expect(opener?.className).toBe('whitespace-nowrap');
    // Nor is what stands under a quantity broken in two.
    expect(opened).toContain(
      `<span class="block text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">${held('5')}</span>`,
    );
    // A draft holds nothing yet, and an order that ended holds nothing any more.
    expect(sourcesOf(render({ ...order, status: 'cancelled' }))).toEqual([
      'PR-2026-000014 — 6',
      'PR-2026-000021 — 4',
    ]);
  });
});

describe('what of a draft was taken since', () => {
  /** The hook that asks it, as written. */
  const HOOK =
    QUERIES.slice(QUERIES.indexOf('export const usePurchaseOrderAward')).split('\n  });')[0] ?? '';
  const mayEdit = [act('edit', EDIT)];
  const draft = orderDraft({ lines: [TWO], availableActions: mayEdit });
  /** Another order took 7 of the offer, and the second request has nothing left to buy. */
  const TAKEN = orderableAward([
    awardLine({
      orderedQty: 7,
      sources: [awardSource({ openQty: 6 }), awardSource({ prLineId: 'a-2', openQty: 0 })],
    }),
  ]);
  const marks = (html: string): string[] =>
    [...html.matchAll(/role="note" data-order-taken="([A-Za-z]+)"[^>]*>([^<]*)</gu)].map(
      (m) => `${m[1] ?? ''}: ${m[2] ?? ''}`,
    );

  it('is marked under the quantity and under the request, without the line being opened', () => {
    const html = render(draft, [VIEW, EDIT], { award: TAKEN });
    expect(marks(html)).toEqual([
      `Offer: ${ar(`${P}.lines.takenOffer`, { qty: '3' })}`,
      `Source: ${ar(`${P}.lines.takenSourceNone`)}`,
    ]);
    expect(rowOf(html, 'ITM-00001')[3]).toContain('data-order-taken="Offer"');
    expect(sourcesOf(html)[1]).toContain(ar(`${P}.lines.takenSourceNone`));
    const some = orderableAward([
      awardLine({ orderedQty: 10, sources: [awardSource({ openQty: 2 })] }),
    ]);
    expect(marks(render(draft, [VIEW, EDIT], { award: some }))).toEqual([
      `Offer: ${ar(`${P}.lines.takenOfferNone`)}`,
      `Source: ${ar(`${P}.lines.takenSource`, { qty: '2' })}`,
    ]);
    const enough = orderableAward([
      awardLine({
        sources: [awardSource({ openQty: 6 }), awardSource({ prLineId: 'a-2', openQty: 4 })],
      }),
    ]);
    expect(marks(render(draft, [VIEW, EDIT], { award: enough }))).toEqual([]);
  });

  it('is asked only of a draft that its reader may edit, and marks nothing else', () => {
    for (const order of [
      { ...draft, availableActions: [] },
      { ...draft, availableActions: [act('edit', EDIT, 'outOfReach')] },
      { ...draft, status: 'pendingApproval' as const },
      { ...draft, rfqId: null },
    ]) {
      expect(marks(render(order, [VIEW, EDIT], { award: TAKEN }))).toEqual([]);
    }
    expect(SOURCE).toContain("const left = usePurchaseOrderAward(order?.rfqId ?? '', id, asks);");
    expect(SOURCE).toMatch(
      /order\.rfqId !== null &&\s+actOf\(order, 'edit'\)\?\.enabled === true;/u,
    );
    // And the hook asks nothing it was not told to.
    expect(HOOK).toMatch(/\n {4}enabled,\n {4}retry: false,\n/u);
  });

  it('is said in the lines’ card to be unread, with a retry of its own, and never of the order', async () => {
    const again = vi.mocked(ordersApi.getPurchaseOrderAward).mockResolvedValue(orderableAward());
    const reread = vi.mocked(ordersApi.getPurchaseOrder);
    const offline = new ApiError(ErrorCodes.INTERNAL, 'x', 503);
    const lines = (html: string): string => card(html, ar(`${P}.sections.lines`));
    const never = render(draft, [VIEW, EDIT], { awardFailure: offline });
    expect(lines(never)).toContain(`<p role="alert"`);
    expect(lines(never)).toContain(ar(`${P}.lines.takenUnread`));
    // Where one was read before, its marks stay, and are said to be of that reading.
    const behind = render(draft, [VIEW, EDIT], { award: TAKEN, awardFailure: offline });
    expect(marks(behind)).toHaveLength(2);
    expect(lines(behind)).toContain(ar(`${P}.lines.takenBehind`));
    expect(behind).not.toContain(ar(`${P}.lines.takenUnread`));
    for (const html of [never, behind]) {
      expect(html).not.toContain('data-order-unread');
      expect(html).not.toContain(ar(`${P}.unread`));
    }
    press('children', ar('common.retry'));
    await vi.waitFor(() =>
      expect(again).toHaveBeenCalledWith({ rfqId: 'rfq-1', purchaseOrderId: 'po-1' }),
    );
    expect(reread).not.toHaveBeenCalled();
    expect(render(draft, [VIEW, EDIT], { award: TAKEN })).not.toContain('data-order-left-unread');
  });

  it('is asked for again by the page’s own retry when neither came: one press reads both', async () => {
    const again = vi.mocked(ordersApi.getPurchaseOrderAward).mockResolvedValue(orderableAward());
    const reread = vi.mocked(ordersApi.getPurchaseOrder).mockResolvedValue(draft);
    const offline = new ApiError(ErrorCodes.INTERNAL, 'x', 503);
    const html = render(draft, [VIEW, EDIT], {
      award: TAKEN,
      failure: offline,
      awardFailure: offline,
    });
    // The page's alert stands first, and the card says its own.
    expect(html.indexOf('data-order-unread')).toBeLessThan(html.indexOf('data-order-left-unread'));
    press('children', ar('common.retry'));
    await vi.waitFor(() => expect(reread).toHaveBeenCalledWith('po-1'));
    await vi.waitFor(() =>
      expect(again).toHaveBeenCalledWith({ rfqId: 'rfq-1', purchaseOrderId: 'po-1' }),
    );
    // With the award read, the press asks for the order alone.
    again.mockClear();
    reread.mockClear();
    render(draft, [VIEW, EDIT], { award: TAKEN, failure: offline });
    press('children', ar('common.retry'));
    await vi.waitFor(() => expect(reread).toHaveBeenCalledWith('po-1'));
    expect(again).not.toHaveBeenCalled();
  });

  // The award is read again beside the order after every write and signal, the draft's own cancel among
  // them: the API refuses it for an order that is a draft no more, and the order's own read says so.
  it('reads the order again when it is refused, and says nothing of it: the draft moved, or is out of reach', async () => {
    const reread = vi.mocked(ordersApi.getPurchaseOrder).mockResolvedValue(orderDetail());
    const settle = (awardFailure: Error, order = draft, held = false): string => {
      const html = render(order, [VIEW, EDIT], {
        awardFailure,
        ...(held ? { award: TAKEN } : {}),
      });
      for (const effect of state.effects) effect();
      return html;
    };
    const moved = new ApiError(ErrorCodes.ADMINISTRATION_INVALID_TRANSITION, 'x', 422);
    settle(new ApiError(ErrorCodes.INTERNAL, 'x', 503));
    settle(moved, { ...draft, availableActions: [] });
    expect(reread).not.toHaveBeenCalled();
    let asked = 0;
    for (const refusal of [moved, new ApiError(ErrorCodes.NOT_FOUND, 'x', 404)]) {
      for (const held of [false, true]) {
        const html = settle(refusal, draft, held);
        asked += 1;
        await vi.waitFor(() => expect(reread).toHaveBeenCalledTimes(asked));
        expect(html).not.toContain('role="alert"');
        expect(html).not.toContain(ar('common.retry'));
      }
    }
    // Nor does the global handler toast it.
    expect(HOOK).toContain('meta: { pageShows: draftMoved },');
  });
});

describe('what has arrived of it (P5.W5a)', () => {
  const TITLE = ar('administration.nav.goodsReceipts');
  const LATE = ar(`${G}.receivable.late`);
  const NONE = ar(`${P}.receipts.none`);
  const BEHIND = ar(`${P}.receipts.behind`);
  const offline = new ApiError(ErrorCodes.INTERNAL, 'x', 503);
  const watched = vi.mocked(useOrderGoodsReceipts);
  const read = vi.mocked(receiptsApi.listOrderGoodsReceipts);
  const reread = vi.mocked(ordersApi.getPurchaseOrder);
  const receipts = [orderReceipt()];
  const SENT: AdministrationPurchaseOrderStatus[] = ['issued', 'closed'];

  it('is said in words of an order that was sent, and of no other', () => {
    for (const status of ADMINISTRATION_PURCHASE_ORDER_STATUSES) {
      for (const receiptStatus of ADMINISTRATION_PURCHASE_ORDER_RECEIPT_STATUSES) {
        const html = render(orderDetail({ status, receiptStatus }), [VIEW], { receipts: [] });
        const name = `${status} ${receiptStatus}`;
        if (SENT.includes(status)) {
          expect(fact(html, f('supply')), name).toBe(ar(`${P}.receiptStatus.${receiptStatus}`));
          // Right after the day it was to come.
          const labels = [...html.matchAll(/<dt[^>]*>([^<]*)<\/dt>/gu)].map((m) => m[1]);
          expect(labels[labels.indexOf(f('delivery')) + 1], name).toBe(f('supply'));
        } else {
          expect(html, name).not.toContain(`>${f('supply')}</dt>`);
          expect(html, name).not.toContain(ar(`${P}.receiptStatus.${receiptStatus}`));
        }
        // The card, and what it asks for, go with it.
        expect(html.includes(`>${TITLE}</h3>`), name).toBe(SENT.includes(status));
        expect(watched, name).toHaveBeenLastCalledWith('po-1', SENT.includes(status));
      }
    }
    // Nor are they asked for before the order is known to have been sent.
    render(null);
    expect(watched).toHaveBeenLastCalledWith('po-1', false);
  });

  it('is late under its delivery day once that day has passed, on an order still to come', () => {
    const said = (now: string, order: AdministrationPurchaseOrderDetailDto): [string, string] => {
      vi.setSystemTime(new Date(now));
      const html = render(order);
      return [text(fact(html, f('delivery'))), noteOf(html, f('delivery'))];
    };
    const day = formatYmd('2027-01-10', 'ar');
    expect(said('2027-01-10T12:00:00.000Z', orderDetail())).toEqual([day, '']);
    // Late by Cairo's day, which has begun by 22:30 UTC.
    expect(said('2027-01-10T22:30:00.000Z', orderDetail())).toEqual([day, LATE]);
    const partly = orderDetail({ receiptStatus: 'partiallyReceived' });
    expect(said('2027-02-01T09:00:00.000Z', partly)).toEqual([day, LATE]);
    for (const order of [orderEnded(), orderCompleted(), orderDetail({ status: 'approved' })]) {
      expect(said('2027-02-01T09:00:00.000Z', order), order.status).toEqual([day, '']);
    }
    const undated = orderDetail({ expectedDeliveryAt: null });
    expect(said('2027-02-01T09:00:00.000Z', undated)).toEqual(['—', '']);
  });

  it('is in a card of its own, last on the page, for whoever may open the order', () => {
    for (const key of [VIEW, APPROVE]) {
      const html = render(orderDetail(), [key], { receipts });
      expect(card(html, TITLE), key).toContain('GRN-2026-000001');
      expect(html.lastIndexOf('</h3>'), key).toBe(
        html.indexOf(`>${TITLE}</h3>`) + TITLE.length + 1,
      );
      expect(html.indexOf(`>${ar(`${P}.sections.lines`)}</h3>`)).toBeLessThan(
        html.indexOf(`>${TITLE}</h3>`),
      );
      // It takes the whole row, as the lines do, and leaves the others where they stood.
      expect(html.match(/lg:col-span-3/gu), key).toHaveLength(2);
      expect(html.match(/lg:col-span-2/gu), key).toHaveLength(2);
    }
    expect(card(render(orderDetail(), [VIEW], { receipts: [] }), TITLE)).toContain(NONE);
  });

  it('is said to be unread by its own card, with a retry of its own, and never of the order or the lines', async () => {
    read.mockResolvedValue(receipts);
    const never = render(orderDetail(), [VIEW], { receiptsFailure: offline });
    expect(card(never, TITLE)).toContain(ar('common.retry'));
    expect(never).not.toContain(BEHIND);
    const behind = render(orderDetail(), [VIEW], { receipts, receiptsFailure: offline });
    expect(card(behind, TITLE)).toContain('GRN-2026-000001');
    expect(card(behind, TITLE)).toContain(BEHIND);
    for (const html of [never, behind]) {
      expect(html).not.toContain('data-order-unread');
      expect(html).not.toContain(ar(`${P}.unread`));
      expect(html).not.toContain('data-order-left-unread');
    }
    // Nor are the dialogs told that the order was not read.
    expect(vi.mocked(CancelPurchaseOrderDialog).mock.lastCall?.[0].unread).toBe(false);
    expect(vi.mocked(PurchaseOrderSignedCopy).mock.lastCall?.[0].unread).toBe(false);
    press('children', ar('common.retry'));
    await vi.waitFor(() => expect(read).toHaveBeenCalledWith('po-1'));
    expect(reread).not.toHaveBeenCalled();
  });

  it('is asked for again by the page’s own retry when neither came, and left alone when it did', async () => {
    read.mockResolvedValue(receipts);
    reread.mockResolvedValue(orderDetail());
    const html = render(orderDetail(), [VIEW], {
      receipts,
      failure: offline,
      receiptsFailure: offline,
    });
    // The page's alert stands first, and the card says its own.
    expect(html.indexOf('data-order-unread')).toBeLessThan(html.indexOf(BEHIND));
    press('children', ar('common.retry'));
    await vi.waitFor(() => expect(reread).toHaveBeenCalledWith('po-1'));
    await vi.waitFor(() => expect(read).toHaveBeenCalledWith('po-1'));
    read.mockClear();
    reread.mockClear();
    render(orderDetail(), [VIEW], { receipts, failure: offline });
    press('children', ar('common.retry'));
    await vi.waitFor(() => expect(reread).toHaveBeenCalledWith('po-1'));
    expect(read).not.toHaveBeenCalled();
    // Nor a list that was refused, which no drawing here holds beside an order that merely failed: refused
    // again, it would have the page ask for the order twice.
    expect(SOURCE).toContain(
      'asksReceipts && receipts.error !== null && !readRefused(receipts.error) ? receipts : null;',
    );
  });

  it('asks for the order again, once for each refusal, and shows nothing the card held', async () => {
    reread.mockResolvedValue(orderDetail());
    const settle = (
      receiptsFailure: Error,
      order: AdministrationPurchaseOrderDetailDto = orderDetail(),
    ): string => {
      const html = render(order, [VIEW], { receipts, receiptsFailure });
      for (const effect of state.effects) effect();
      return html;
    };
    settle(offline);
    // What a draft was once answered is not its own any more.
    settle(new ApiError(ErrorCodes.NOT_FOUND, 'x', 404), orderDraft());
    expect(reread).not.toHaveBeenCalled();
    let asked = 0;
    for (const [code, status] of [
      [ErrorCodes.FORBIDDEN, 403],
      [ErrorCodes.NOT_FOUND, 404],
    ] as const) {
      const html = settle(new ApiError(code, 'x', status));
      asked += 1;
      await vi.waitFor(() => expect(reread).toHaveBeenCalledTimes(asked));
      expect(html).not.toContain('GRN-2026-000001');
      expect(html).not.toContain(BEHIND);
      // The record is still read, so the card says why it is empty.
      expect(card(html, TITLE)).toContain(ar('common.retry'));
    }
    // By its error, so the order's own re-read asks for nothing more.
    expect(SOURCE).toMatch(
      /if \(asksReceipts && readRefused\(receipts\.error\)\) void refetch\(\);\n {2}\}, \[receipts\.error\]\);/u,
    );
  });
});
