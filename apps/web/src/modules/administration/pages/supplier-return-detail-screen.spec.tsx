// One supplier return's record, proven against what it renders (P5 plan §6.12, §9.4; P5.W4a): its number, or
// the words of one without, as the title under the register; the acts the server lists, the edit on a page of
// its own (P5.W4b), and a posted one's paper, with the copy of it that was signed (P5.W6a); its receipt, its
// order and its store, which of the two it is, who wrote it and how it ended; what becomes of the quantity on
// the order, by the server's word alone and asked only by whoever may ask; its files; and its lines, with
// what is left to return and what the posting would refuse on a draft alone, and prices only where the server
// tells them. A record outlives a re-read that failed, says so with a retry, and goes once one is refused.
//
// The suite runs in node with no DOM, so nothing is pressed in a page. React's `useState` is replaced
// by one that keeps which dialog is open in `state.open`, and the buttons and the dialogs are watched: a case
// runs what a press would run, and draws the page again over what it left.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type * as RouterModule from 'react-router-dom';
import type * as ButtonModule from '../../../shared/ui/Button';
import type * as ReceiptQueriesModule from '../api/goods-receipts-queries';
import type * as QueriesModule from '../api/supplier-returns-queries';
import type * as FilesModule from '../components/DocumentAttachments';
import type * as PrintModule from '../components/paper-print';
import type * as ErrorModule from '../components/RecordErrorState';
import type * as SignedCopiesModule from '../components/StockDocumentSignedCopies';
import type * as DialogsModule from '../components/SupplierReturnActionDialogs';
import {
  ADMINISTRATION_EVIDENCE_MAX_MB,
  ADMINISTRATION_EVIDENCE_MIMES,
  ADMINISTRATION_POSTING_STATUSES,
  ADMINISTRATION_RETURN_OUTCOMES,
  ADMINISTRATION_SUPPLIER_RETURN_REASONS,
  ErrorCodes,
  type AdministrationReturnableLinesDto,
  type AdministrationSupplierReturnDetailDto,
  type Locale,
} from '@ecms/contracts';
import { directoryKey } from '../../../platform/directory';
import { translate } from '../../../platform/localization/i18n';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatDate, formatMoney, formatNumber } from '../../../shared/lib/format';
import { openPrintWindow, writePrintWindow } from '../../../shared/lib/print-window';
import { StatusBadge } from '../../../shared/ui/Badge';
import { toast } from '../../../shared/ui/toast/toast-store';
import { returnableLinesKey, supplierReturnKey } from '../api/administration-keys';
import { useReturnableLines } from '../api/goods-receipts-queries';
import * as returnsApi from '../api/supplier-returns-api';
import { useSupplierReturn } from '../api/supplier-returns-queries';
import { DocumentAttachments, isolatedLabel } from '../components/DocumentAttachments';
import { usePaperPrint } from '../components/paper-print';
import { RecordErrorState } from '../components/RecordErrorState';
import { SupplierReturnSignedCopy } from '../components/StockDocumentSignedCopies';
import {
  CancelSupplierReturnDialog,
  PostSupplierReturnDialog,
} from '../components/SupplierReturnActionDialogs';
import { STOCK_ADJUSTMENT_STATUS_TONE } from '../lib/stock-adjustment-view';
import { act } from '../purchase-request-fixtures';
import { signedCopy } from '../rfq-fixtures';
import { ar, headings, renderScreen, rowOf, text, withBranchChosen } from '../screen-fixtures';
import { STORE } from '../stock-fixtures';
import {
  returnableLines,
  returnCancelled,
  returnDraft,
  returnLine,
  returnPaper,
  returnPosted,
} from '../supplier-return-fixtures';
import { SupplierReturnDetailPage } from './SupplierReturnDetailPage';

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
/** The buttons as the last drawing drew them, and where a press goes. */
const page = vi.hoisted(() => ({
  buttons: [] as Record<string, unknown>[],
  navigate: vi.fn(),
}));
vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<typeof RouterModule>()),
  useNavigate: () => page.navigate,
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
vi.mock('../components/SupplierReturnActionDialogs', async (importOriginal) => {
  const actual = await importOriginal<typeof DialogsModule>();
  return {
    ...actual,
    PostSupplierReturnDialog: vi.fn(actual.PostSupplierReturnDialog),
    CancelSupplierReturnDialog: vi.fn(actual.CancelSupplierReturnDialog),
  };
});
vi.mock('../components/DocumentAttachments', async (importOriginal) => {
  const actual = await importOriginal<typeof FilesModule>();
  return { ...actual, DocumentAttachments: vi.fn(actual.DocumentAttachments) };
});
vi.mock('../components/paper-print', async (importOriginal) => {
  const actual = await importOriginal<typeof PrintModule>();
  return { ...actual, usePaperPrint: vi.fn(actual.usePaperPrint) };
});
vi.mock('../components/StockDocumentSignedCopies', async (importOriginal) => {
  const actual = await importOriginal<typeof SignedCopiesModule>();
  return { ...actual, SupplierReturnSignedCopy: vi.fn(actual.SupplierReturnSignedCopy) };
});
vi.mock('../components/RecordErrorState', async (importOriginal) => {
  const actual = await importOriginal<typeof ErrorModule>();
  return { ...actual, RecordErrorState: vi.fn(actual.RecordErrorState) };
});
vi.mock('../api/supplier-returns-api', async (importOriginal) => ({
  ...(await importOriginal<typeof returnsApi>()),
  getSupplierReturn: vi.fn(),
  fetchSupplierReturnAttachment: vi.fn(),
  addSupplierReturnAttachment: vi.fn(),
  removeSupplierReturnAttachment: vi.fn(),
  printSupplierReturn: vi.fn(),
}));
vi.mock('../api/supplier-returns-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof QueriesModule>();
  return { ...actual, useSupplierReturn: vi.fn(actual.useSupplierReturn) };
});
vi.mock('../api/goods-receipts-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof ReceiptQueriesModule>();
  return { ...actual, useReturnableLines: vi.fn(actual.useReturnableLines) };
});
vi.mock('../../../shared/lib/print-window', () => ({
  openPrintWindow: vi.fn(),
  writePrintWindow: vi.fn(),
}));

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'SupplierReturnDetailPage.tsx'), 'utf8');

type Detail = AdministrationSupplierReturnDetailDto;

const VIEW = 'administrationSupplierReturn.view';
const CREATE = 'administrationSupplierReturn.create';
const RECEIPTS = 'administrationGoodsReceipt.view';
const ORDERS = 'administrationPurchaseOrder.view';
const P = 'administration.supplierReturns';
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
  supplierReturn: Detail | null = returnPosted(),
  keys: string[] = [VIEW],
  {
    failure,
    rereading = false,
    returnable = returnableLines(),
    returnableFailed = false,
    locale = 'ar',
  }: {
    /** What the last read of the record met, over the one held: a re-read that came to nothing. */
    failure?: Error;
    rereading?: boolean;
    /** What its receipt has left to return, or nothing read of it. */
    returnable?: AdministrationReturnableLinesDto | null;
    /** Whether the last read of that came to nothing. */
    returnableFailed?: boolean;
    locale?: Locale;
  } = {},
): string => {
  state.asked = false;
  page.buttons = [];
  const key = supplierReturnKey('sr-1');
  const left = returnableLinesKey('gr-1');
  return renderScreen({
    element: <SupplierReturnDetailPage />,
    route: '/administration/supplier-returns/:id',
    path: '/administration/supplier-returns/sr-1',
    keys,
    seed: [
      ...(supplierReturn === null ? [] : [[key, supplierReturn] as const]),
      ...(returnable === null ? [] : [[left, returnable] as const]),
      ...PEOPLE,
    ],
    fetching: rereading ? [key] : [],
    failing: [
      ...(supplierReturn === null || failure !== undefined ? [key] : []),
      ...(returnableFailed ? [left] : []),
    ],
    failure: failure ?? new Error('boom'),
    locale,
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
const saysFact = (html: string, label: string): boolean => html.includes(`>${label}</dt>`);
/** How it ended, as label and value. */
const stamps = (html: string): [string, string][] =>
  [
    ...(html.split('data-return-stamps')[1]?.split('</dl>')[0] ?? '').matchAll(
      /<dt[^>]*>([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/gu,
    ),
  ].map((m) => [text(m[1] ?? ''), text(m[2] ?? '')]);
const actsIn = (html: string): string[] =>
  [...html.matchAll(/<button[^>]*data-return-act="([a-zA-Z]+)"[^>]*>/gu)].map(
    (m) => `${m[1] as string}:${m[0].includes('disabled=""') ? 'off' : 'on'}`,
  );
/** The reasons said in words, in order. */
const reasonsIn = (html: string): string[] =>
  [...html.matchAll(/data-act-reason=""[^>]*>([^<]*)</gu)].map((m) => m[1] ?? '');
const headerOf = (html: string): string => html.slice(0, html.indexOf('<h3'));
const s = (key: string): string => ar(`${STOCK}.fields.${key}`);
const f = (key: string): string => ar(`${P}.fields.${key}`);
const title = (html: string): string => text(/<h1[^>]*>([\s\S]*?)<\/h1>/u.exec(html)?.[1] ?? '');

beforeEach(() => {
  state.open = null;
  vi.clearAllMocks();
});

describe('the return’s record', () => {
  it('is titled with its number, under the register, its status beside it', () => {
    const html = render();
    expect(title(html)).toBe('SRN-2026-000001');
    for (const to of ['/administration', '/administration/supplier-returns']) {
      expect(html, to).toContain(`href="${to}"`);
    }
    expect(title(render(returnDraft()))).toBe(ar(`${STOCK}.unnumbered`));
    expect(title(render(returnCancelled()))).toBe(ar(`${STOCK}.noNumber`));
    for (const status of ADMINISTRATION_POSTING_STATUSES) {
      expect(headerOf(render(returnPosted({ status }))), status).toContain(
        renderToStaticMarkup(
          <StatusBadge
            tone={STOCK_ADJUSTMENT_STATUS_TONE[status]}
            label={ar(`administration.postingStatus.${status}`)}
          />,
        ),
      );
    }
  });

  it('is mounted afresh for each return, and stays within a phone', () => {
    expect(SOURCE).toContain('return <SupplierReturnRecord key={id} id={id} />;');
    expect(SOURCE).toContain('<div className="grid grid-cols-1 gap-4 lg:grid-cols-3">');
  });

  it('says in the shared panel that it could not be read, with a retry, or is out of reach', async () => {
    const read = vi.mocked(returnsApi.getSupplierReturn);
    read.mockResolvedValue(returnPosted());
    expect(render(null)).toContain(ar('common.retry'));
    vi.mocked(RecordErrorState).mock.lastCall?.[0].onRetry();
    await vi.waitFor(() => expect(read).toHaveBeenCalledWith('sr-1'));
    expect(render(null)).not.toContain('<h1');
    for (const status of [403, 404]) {
      const gone = render(returnPosted(), [VIEW], { failure: new ApiError('X', 'x', status) });
      expect(gone, String(status)).not.toContain('<h1');
      expect(gone, String(status)).toContain(ar('common.retry'));
    }
    const missing = new ApiError(ErrorCodes.NOT_FOUND, 'x', 404);
    expect(withBranchChosen(() => render(null, [VIEW], { failure: missing }))).toContain(
      `${errorMessage(missing, 'ar')} ${ar('administration.refusals.otherBranch')}`,
    );
  });

  it('stays through a re-read that failed, and says so above itself with a retry', async () => {
    const reread = vi.mocked(returnsApi.getSupplierReturn);
    reread.mockResolvedValue(returnPosted());
    const html = render(returnPosted(), [VIEW], {
      failure: new ApiError(ErrorCodes.INTERNAL, 'x', 503),
    });
    expect(title(html)).toBe('SRN-2026-000001');
    expect(html).toMatch(/<div role="alert" data-return-unread=""/u);
    expect(html).toContain(ar(`${P}.unread`));
    press('children', ar('common.retry'));
    await vi.waitFor(() => expect(reread).toHaveBeenCalledWith('sr-1'));
    // Pressed, it shows that it is reading until that answers.
    for (const rereading of [false, true]) {
      render(returnPosted(), [VIEW], { failure: new Error('boom'), rereading });
      expect(page.buttons.find((one) => one.children === ar('common.retry'))?.loading).toBe(
        rereading,
      );
    }
    expect(render()).not.toContain('data-return-unread');
  });
});

describe('its acts', () => {
  it('are what the server listed of a draft, and none on one that was posted or cancelled', () => {
    expect(actsIn(render(returnDraft(), [VIEW, CREATE]))).toEqual([
      'edit:on',
      'post:on',
      'cancel:on',
    ]);
    for (const [key, variant] of [
      ['edit', 'secondary'],
      ['post', 'primary'],
      ['cancel', 'secondary'],
    ] as const) {
      const button = page.buttons.find((props) => props['data-return-act'] === key);
      expect(button, key).toMatchObject({ variant, children: ar(`${P}.acts.${key}`) });
    }
    // The server's list decides, whatever the reader's keys and the status say.
    for (const ended of [returnPosted(), returnCancelled(), returnDraft({ availableActions: [] })])
      expect(actsIn(render(ended, [VIEW, CREATE])), ended.status).toEqual([]);
  });

  it('open the draft’s own form by the edit, and no dialog', () => {
    render(returnDraft(), [VIEW, CREATE]);
    press('data-return-act', 'edit');
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith(
      '/administration/supplier-returns/sr-1/edit',
    );
    expect(state.open).toBeNull();
  });

  it('say in words, once, why the server holds one', () => {
    const why = ar(`${P}.reasons.outOfReach`);
    const held = render(
      returnDraft({
        availableActions: ['edit', 'post', 'cancel'].map((key) => act(key, CREATE, 'outOfReach')),
      }),
      [VIEW, CREATE],
    );
    expect(actsIn(held)).toEqual(['edit:off', 'post:off', 'cancel:off']);
    expect(reasonsIn(headerOf(held))).toEqual([why]);
    expect(held).toContain(`title="${why}"`);
    // Under them, on a line of its own, which nothing takes up while there is none to say.
    expect(held).toMatch(/<div class="basis-full [^"]*"><p data-act-reason/u);
    const free = render(returnDraft(), [VIEW, CREATE]);
    expect(reasonsIn(free)).toEqual([]);
    expect(free).not.toContain('basis-full');
  });

  it('open each its own dialog on the live record, and close it alone', () => {
    const supplierReturn = returnDraft();
    for (const [key, dialog, other] of [
      ['post', PostSupplierReturnDialog, CancelSupplierReturnDialog],
      ['cancel', CancelSupplierReturnDialog, PostSupplierReturnDialog],
    ] as const) {
      state.open = null;
      render(supplierReturn);
      expect(vi.mocked(dialog).mock.lastCall?.[0].open, key).toBe(false);
      press('data-return-act', key);
      expect(render(supplierReturn), key).toContain('role="dialog"');
      expect(vi.mocked(dialog).mock.lastCall?.[0], key).toMatchObject({
        open: true,
        supplierReturn,
      });
      expect(vi.mocked(other).mock.lastCall?.[0].open, key).toBe(false);
      const close = vi.mocked(dialog).mock.lastCall?.[0].onClose;
      close?.();
      expect(state.open, key).toBeNull();
      // An answer that comes once it was closed leaves alone the one opened since.
      state.open = 'another';
      close?.();
      expect(state.open, key).toBe('another');
    }
  });

  it('are told how the record was last read: failed, being read, or waiting for the connection', () => {
    const told = (): unknown[] =>
      [
        PostSupplierReturnDialog,
        CancelSupplierReturnDialog,
        DocumentAttachments,
        SupplierReturnSignedCopy,
      ].map((watched) => {
        const { unread, rereading } = vi.mocked(watched as typeof CancelSupplierReturnDialog).mock
          .lastCall?.[0] ?? { unread: undefined, rereading: undefined };
        return { unread, rereading };
      });
    const all = (read: unknown): unknown[] => [read, read, read, read];
    render(returnDraft());
    expect(told()).toEqual(all({ unread: false, rereading: false }));
    render(returnDraft(), [VIEW], { failure: new ApiError(ErrorCodes.INTERNAL, 'x', 503) });
    expect(told()).toEqual(all({ unread: true, rereading: false }));
    render(returnDraft(), [VIEW], { rereading: true });
    expect(told()).toEqual(all({ unread: false, rereading: true }));
    // The connection dropped with the answer: the re-read is held until it is back, and read nothing.
    vi.mocked(useSupplierReturn).mockReturnValueOnce({
      data: returnDraft(),
      isPending: false,
      isFetching: false,
      isPaused: true,
      error: null,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof useSupplierReturn>);
    render(returnDraft());
    expect(told()).toEqual(all({ unread: false, rereading: true }));
  });
});

describe('its paper (P5.W6a)', () => {
  const mayPrint = [act('print', VIEW)];
  const open = vi.mocked(openPrintWindow);
  const written = vi.mocked(writePrintWindow);
  const asked = vi.mocked(returnsApi.printSupplierReturn);
  const said = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
  const FAILED = ar('administration.rfqs.paper.failed');
  beforeEach(() => {
    open.mockReset().mockReturnValue({ close: vi.fn() } as unknown as Window);
    written.mockReset();
    asked.mockReset().mockResolvedValue(returnPaper());
  });

  it('is offered of a posted one, in the look of the other acts, and held in words', () => {
    const listed = [...mayPrint, act('signedCopy', CREATE)];
    expect(actsIn(render(returnPosted({ availableActions: listed })))).toEqual(['print:on']);
    expect(page.buttons.find((props) => props['data-return-act'] === 'print')).toMatchObject({
      size: 'sm',
      variant: 'secondary',
      children: 'طباعة مرتجع المشتريات',
    });
    const held = render(returnPosted({ availableActions: [act('print', VIEW, 'outOfReach')] }));
    expect(actsIn(held)).toEqual(['print:off']);
    expect(reasonsIn(headerOf(held))).toEqual([ar(`${P}.reasons.outOfReach`)]);
  });

  it('is printed at the press, and asks nothing however often: the tab first, then the paper', async () => {
    render(returnPosted({ availableActions: mayPrint }));
    for (const time of [1, 2]) {
      press('data-return-act', 'print');
      // Opened within the click, before anything is awaited.
      expect(open).toHaveBeenCalledTimes(time);
      await vi.waitFor(() => expect(written).toHaveBeenCalledTimes(time));
    }
    expect(open).toHaveBeenLastCalledWith(ar('common.loading'));
    expect(open.mock.invocationCallOrder[0]).toBeLessThan(asked.mock.invocationCallOrder[0] ?? 0);
    expect(asked).toHaveBeenLastCalledWith('sr-1');
    expect(written.mock.lastCall?.[1]).toContain('SRN-2026-000001');
    expect(state.open).toBeNull();
    expect(said).not.toHaveBeenCalled();
  });

  it('waits for the one that is out, by a button that is held', () => {
    vi.mocked(usePaperPrint).mockReturnValueOnce({ printing: true, print: vi.fn() });
    const html = render(returnPosted({ availableActions: mayPrint }));
    expect(actsIn(html)).toEqual(['print:off']);
    // No reason is said of it: nothing holds it but the one before.
    expect(reasonsIn(html)).toEqual([]);
  });

  it('says why none came in its own words, and the record is read again once it is refused', async () => {
    const reread = vi.mocked(returnsApi.getSupplierReturn).mockResolvedValue(returnPosted());
    const none = new ApiError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 'x', 422, [
      { field: 'status', code: 'notAvailable', message: 'x' },
    ]);
    const broken = new ApiError(ErrorCodes.INTERNAL, 'x', 503);
    for (const [error, why] of [
      [none, ar(`${P}.refusals.paperNotAvailable`)],
      // Counted by nobody, so the failure is all there is to say of one no answer came to.
      [broken, errorMessage(broken, 'ar')],
    ] as const) {
      said.mockClear();
      reread.mockClear();
      asked.mockRejectedValue(error);
      render(returnPosted({ availableActions: mayPrint }));
      press('data-return-act', 'print');
      await vi.waitFor(() => expect(reread).toHaveBeenCalledExactlyOnceWith('sr-1'));
      expect(said).toHaveBeenCalledExactlyOnceWith(FAILED, why);
    }
    // A tab the browser blocked asked the server nothing, and says nothing of the record.
    said.mockClear();
    reread.mockClear();
    asked.mockClear();
    open.mockReturnValue(null);
    render(returnPosted({ availableActions: mayPrint }));
    press('data-return-act', 'print');
    await vi.waitFor(() =>
      expect(said).toHaveBeenCalledExactlyOnceWith(
        FAILED,
        ar('administration.rfqs.paper.popupBlocked'),
      ),
    );
    expect(asked).not.toHaveBeenCalled();
    expect(reread).not.toHaveBeenCalled();
  });
});

describe('its signed copy (P5.W6a)', () => {
  const watched = vi.mocked(SupplierReturnSignedCopy);
  const titled = (html: string): string[] =>
    [...html.matchAll(/<h3[^>]*>([^<]*)</gu)].map(([, said]) => said ?? '');

  it('has a card once it is posted, between its files and its lines, for whoever opened it', () => {
    const html = render(returnPosted());
    expect(html).toContain('data-return-signed-copy=""');
    const cards = titled(html);
    const at = cards.indexOf(ar(`${P}.signedCopy.title`));
    expect(cards.slice(at - 1, at + 2)).toEqual([
      ar(`${STOCK}.attachments.title`),
      ar(`${P}.signedCopy.title`),
      ar(`${STOCK}.sections.lines`),
    ]);
    expect(html).not.toContain('data-signed-copy-file');
    for (const none of [returnDraft(), returnCancelled()]) {
      expect(render(none), none.status).not.toContain(ar(`${P}.signedCopy.title`));
    }
  });

  it('is filed from its card, and by no button of the header’s', () => {
    const posted = returnPosted({ availableActions: [act('signedCopy', CREATE)] });
    const html = render(posted, [VIEW, CREATE]);
    expect(html).toContain('data-signed-copy-file');
    expect(headerOf(html)).not.toContain('<button');
    expect(watched.mock.lastCall?.[0].supplierReturn).toBe(posted);
  });

  it('reads the record again when the copy would not open', async () => {
    const reread = vi.mocked(returnsApi.getSupplierReturn).mockResolvedValue(returnPosted());
    render(returnPosted({ signedCopy: signedCopy() }));
    expect(reread).not.toHaveBeenCalled();
    watched.mock.lastCall?.[0].onRefused();
    await vi.waitFor(() => expect(reread).toHaveBeenCalledWith('sr-1'));
  });
});

describe('what the return is', () => {
  const RECEIPT = f('receipt');
  const ORDER_LABEL = ar(`${ORDER}.sections.order`);

  it('is of which receipt and order, from which store, to whom, and who wrote it', () => {
    const html = render(returnDraft());
    for (const [label, value] of [
      [RECEIPT, 'GRN-2026-000001'],
      [ORDER_LABEL, 'PO-2026-000001'],
      [ar(`${ORDER}.columns.supplier`), 'المتحدة للتوريدات'],
      [s('warehouse'), STORE.name.ar],
      [s('warehouseCode'), STORE.code],
      [s('branch'), 'فرع القاهرة'],
      [ar('administration.goodsReceipts.fields.writtenBy'), 'سامي ناصر'],
      [s('createdAt'), formatDate('2026-12-22T08:00:00.000Z', 'ar')],
      [s('notes'), 'يستلمها سائق المورد'],
    ] as const) {
      expect(fact(html, label), label).toBe(value);
    }
    // A number and a code run left to right in either language.
    for (const label of [RECEIPT, ORDER_LABEL, s('warehouseCode')])
      expect(factMarkup(html, label), label).toContain('dir="ltr"');
    // An account the directory does not name.
    const unknown = returnDraft({ createdByUserId: 'u-gone', notes: null });
    expect(fact(render(unknown), ar('administration.goodsReceipts.fields.writtenBy'))).toBe('—');
    expect(fact(render(unknown), s('notes'))).toBe('—');
  });

  it('opens its receipt and its order, each only for whoever may open it', () => {
    for (const [keys, receipt, order] of [
      [[VIEW, CREATE], false, false],
      [[VIEW, RECEIPTS], true, false],
      [[VIEW, ORDERS], false, true],
    ] as const) {
      const html = render(returnPosted(), [...keys]);
      expect(factMarkup(html, RECEIPT).includes('/administration/goods-receipts/gr-1"')).toBe(
        receipt,
      );
      expect(factMarkup(html, ORDER_LABEL).includes('/administration/purchase-orders/po-1"')).toBe(
        order,
      );
      expect(
        html.match(/href="[^"]*(?:goods-receipts|purchase-orders)[^"]*"/gu) ?? [],
      ).toHaveLength(Number(receipt) + Number(order));
    }
  });

  it('says which of the two it is once a line gives its reason, and not before', () => {
    const kind = (html: string): string => fact(html, f('kind'));
    expect(kind(render(returnDraft()))).toBe(ar(`${P}.kinds.goods`));
    expect(kind(render(returnDraft({ lines: [returnLine({ reasonCode: 'entryError' })] })))).toBe(
      ar(`${P}.kinds.correction`),
    );
    expect(saysFact(render(returnDraft({ lines: [] })), f('kind'))).toBe(false);
  });

  it('is how it ended, by whom, and nothing of an end it has not reached', () => {
    expect(stamps(render())).toEqual([
      [s('postedAt'), formatDate(returnPosted().postedAt ?? '', 'ar')],
      [ar('administration.openingBalances.fields.postedBy'), 'كريم فؤاد'],
    ]);
    expect(stamps(render(returnCancelled()))).toEqual([
      [s('cancelledAt'), formatDate('2026-12-24T10:00:00.000Z', 'ar')],
      [ar('administration.purchaseRequests.fields.cancelledBy'), 'كريم فؤاد'],
    ]);
    expect(stamps(render(returnPosted({ postedByUserId: 'u-gone' })))[1]?.[1]).toBe('—');
    expect(render(returnDraft())).not.toContain('data-return-stamps');
  });

  it('is told in the reader’s own language', () => {
    const en = (key: string): string => translate('en', key);
    const html = render(returnDraft(), [VIEW, RECEIPTS], { locale: 'en' });
    expect(fact(html, en(`${ORDER}.columns.supplier`))).toBe('United Supplies');
    expect(fact(html, en(`${STOCK}.fields.warehouse`))).toBe(STORE.name.en);
    expect(fact(html, en(`${P}.fields.effect`))).toBe(en(`${P}.effects.reopensOrder`));
    expect(rowOf(html, 'ITM-00001').map(text).slice(1, 3)).toEqual(['Copy paper', 'Ream']);
  });
});

describe('what becomes of the quantity on the order', () => {
  const EFFECT = f('effect');
  const READS = [VIEW, RECEIPTS];
  /** Whether the draft's receipt was asked what is left of it, in the last drawing. */
  const asked = (): unknown => vi.mocked(useReturnableLines).mock.lastCall;

  it('is, once posted, what the server says the posting did, whichever of the two it was', () => {
    for (const reasonCode of ['damaged', 'entryError'] as const) {
      const lines = [returnLine({ reasonCode, returnableQty: null })];
      for (const [gaveBack, words] of [
        [true, 'tookBack'],
        [false, 'unchanged'],
      ] as const) {
        const html = render(returnPosted({ gaveBack, lines }), READS);
        expect(fact(html, EFFECT), `${reasonCode} ${words}`).toBe(ar(`${P}.order.${words}`));
      }
      expect(asked()).toEqual(['gr-1', false]);
    }
  });

  it('is, of a draft, what the server says posting it would do, by which of the two it is', () => {
    const correction = returnDraft({ lines: [returnLine({ reasonCode: 'entryError' })] });
    for (const outcome of ADMINISTRATION_RETURN_OUTCOMES) {
      const other = ADMINISTRATION_RETURN_OUTCOMES.find((one) => one !== outcome);
      if (other === undefined) throw new Error('one outcome alone');
      const goods = returnableLines({ outcome: { goods: outcome, correction: other } });
      expect(fact(render(returnDraft(), READS, { returnable: goods }), EFFECT), outcome).toBe(
        ar(`${P}.effects.${outcome}`),
      );
      const mended = returnableLines({ outcome: { goods: other, correction: outcome } });
      expect(fact(render(correction, READS, { returnable: mended }), EFFECT), outcome).toBe(
        ar(`${P}.effects.${outcome}`),
      );
    }
  });

  it('is said the same in the dialog that posts it', () => {
    render(returnDraft(), READS);
    expect(vi.mocked(PostSupplierReturnDialog).mock.lastCall?.[0].effect).toBe(
      ar(`${P}.effects.reopensOrder`),
    );
    render(returnDraft(), READS, { returnable: null });
    expect(vi.mocked(PostSupplierReturnDialog).mock.lastCall?.[0].effect).toBeNull();
  });

  it('is asked only of a draft with a line, by whoever may read what is left of its receipt', () => {
    for (const [keys, may] of [
      [[VIEW], false],
      [[VIEW, ORDERS], false],
      [[VIEW, RECEIPTS], true],
      [[VIEW, CREATE], true],
    ] as const) {
      render(returnDraft(), [...keys]);
      expect(asked(), keys.join()).toEqual(['gr-1', may]);
    }
    for (const none of [returnDraft({ lines: [] }), returnCancelled()]) {
      expect(saysFact(render(none, READS), EFFECT), none.status).toBe(false);
      expect(asked(), none.status).toEqual(['gr-1', false]);
    }
  });

  it('is not said where it was not read, or where the last read of it failed, and no error is', () => {
    for (const read of [{ returnable: null }, { returnableFailed: true }]) {
      const html = render(returnDraft(), READS, read);
      expect(saysFact(html, EFFECT)).toBe(false);
      expect(html).not.toContain('role="alert"');
      expect(html).not.toContain(ar('common.retry'));
      expect(vi.mocked(PostSupplierReturnDialog).mock.lastCall?.[0].effect).toBeNull();
      // It holds no press either: the server answers it all the same.
      expect(actsIn(html)).toEqual(['edit:on', 'post:on', 'cancel:on']);
    }
  });
});

describe('its lines', () => {
  const l = (key: string): string => ar(`${P}.lines.${key}`);
  const FIRST = ['itemCode', 'item', 'unit'].map((key) => ar(`${STOCK}.lines.${key}`));
  const NOTES = ar(`${STOCK}.lines.notes`);
  const cells = (html: string, itemCode: string): string[] => rowOf(html, itemCode).map(text);
  /** What is said under a line's figure, in amber. */
  const marksIn = (html: string): string[] =>
    [...html.matchAll(/<span role="note" data-return-mark=""[^>]*>([^<]*)</gu)].map(
      (m) => m[1] ?? '',
    );

  it('say what goes back of each and why, and on a draft what is left to return', () => {
    const lines = [returnLine({ qty: 1500, returnableQty: 2000 }), ...returnDraft().lines.slice(1)];
    const html = render(returnDraft({ lines }));
    expect(headings(html)).toEqual([...FIRST, l('qty'), l('reasonCode'), l('returnable'), NOTES]);
    expect(cells(html, 'ITM-00001')).toEqual([
      'ITM-00001',
      'ورق تصوير',
      'رزمة',
      formatNumber(1500, 'ar'),
      ar(`${P}.reasonCodes.damaged`),
      formatNumber(2000, 'ar'),
      '—',
    ]);
    expect(cells(html, 'ITM-00002')).toEqual([
      'ITM-00002',
      'أقلام جاف',
      'علبة',
      formatNumber(3, 'ar'),
      `${ar(`${P}.reasonCodes.offSpec`)}لون غير مطلوب`,
      formatNumber(10, 'ar'),
      'في كرتونة واحدة',
    ]);
    expect(render(returnDraft({ lines: [] }))).toContain(ar(`${P}.noLines`));
    // An item with no unit, and a figure the server did not give.
    const bare = render(
      returnDraft({ lines: [returnLine({ unitName: null, returnableQty: null })] }),
    );
    expect([2, 5].map((cell) => cells(bare, 'ITM-00001')[cell])).toEqual(['—', '—']);
  });

  it('name each reason in the return’s own words', () => {
    for (const reasonCode of ADMINISTRATION_SUPPLIER_RETURN_REASONS) {
      const lines = [returnLine({ reasonCode, returnableQty: null })];
      expect(cells(render(returnPosted({ lines })), 'ITM-00001')[4], reasonCode).toBe(
        ar(`${P}.reasonCodes.${reasonCode}`),
      );
    }
  });

  it('are marked with what the posting would refuse, on a draft alone', () => {
    const lines = [
      returnLine({ qty: 1500, returnableQty: 1200 }),
      returnLine({ lineId: 'rl-3', reasonCode: 'other' }),
      returnLine({ lineId: 'rl-4', returnableQty: 0 }),
    ];
    expect(marksIn(render(returnDraft({ lines })))).toEqual([
      ar(`${P}.lines.overReturnable`, { qty: formatNumber(1200, 'ar') }),
      l('reasonWordsMissing'),
      ar(`${P}.lines.overReturnable`, { qty: formatNumber(0, 'ar') }),
    ]);
    expect(marksIn(render(returnDraft()))).toEqual([]);
    for (const ended of [returnPosted({ lines }), returnCancelled({ lines })]) {
      const html = render(ended);
      expect(marksIn(html), ended.status).toEqual([]);
      expect(headings(html), ended.status).toEqual([...FIRST, l('qty'), l('reasonCode'), NOTES]);
    }
  });

  it('name each its price and its value, in the order’s currency, where the server tells one', () => {
    const priced = returnPosted({
      currency: 'USD',
      lines: returnPosted().lines.map((line, i) => ({
        ...line,
        unitPrice: [187.5, null][i] ?? null,
        lineValue: [1937.5, null][i] ?? null,
      })),
    });
    // Told by the server alone: no key of the reader's is asked for it.
    const html = render(priced);
    expect(headings(html)).toEqual([
      ...FIRST,
      l('qty'),
      l('reasonCode'),
      ar(`${ORDER}.lines.unitPrice`),
      l('value'),
      NOTES,
    ]);
    expect(cells(html, 'ITM-00001').slice(5, 7)).toEqual([
      formatMoney(187.5, 'USD', 'ar'),
      formatMoney(1937.5, 'USD', 'ar'),
    ]);
    // A line the server prices no more is blank: a dash would say that it cost nothing.
    expect(cells(html, 'ITM-00002').slice(5, 7)).toEqual(['', '']);
  });

  it('are never added up, neither what goes back nor what it is worth: each is in its own unit', () => {
    const figures = [
      { qty: 1210, unitPrice: 2, lineValue: 2420 },
      { qty: 1301, unitPrice: 3, lineValue: 3903 },
    ];
    const lines = returnPosted().lines.map((line, i) => ({ ...line, ...figures[i] }));
    for (const record of [
      returnDraft({ lines: lines.map((line) => ({ ...line, unitPrice: null, lineValue: null })) }),
      returnPosted({ currency: 'EGP', lines }),
    ]) {
      const html = render(record);
      expect(html, record.status).toContain(formatNumber(1210, 'ar'));
      expect(html.match(/<tr\b/gu), record.status).toHaveLength(1 + 2);
      expect(html, record.status).not.toContain('<tfoot');
      for (const sum of [2511, 6323])
        expect(html, record.status).not.toContain(formatNumber(sum, 'ar'));
    }
  });

  it('are neither a price’s heading nor a dash for whoever is told none', () => {
    for (const supplierReturn of [returnDraft(), returnPosted(), returnCancelled()]) {
      const html = render(supplierReturn, [VIEW, CREATE, RECEIPTS, ORDERS]);
      for (const key of [`${ORDER}.lines.unitPrice`, `${P}.lines.value`])
        expect(html, `${supplierReturn.status} ${key}`).not.toContain(ar(key));
    }
  });
});

describe('its files', () => {
  const ADD = 'data-return-files-add';
  const handed = () => {
    const props = vi.mocked(DocumentAttachments).mock.lastCall?.[0];
    if (props === undefined) throw new Error('no files card');
    return props;
  };

  it('stand on every record, and change only while the draft may be edited', () => {
    expect(render(returnDraft(), [VIEW, CREATE])).toContain(ADD);
    for (const supplierReturn of [
      returnPosted(),
      returnCancelled(),
      returnDraft({ availableActions: [act('post', CREATE), act('cancel', CREATE)] }),
    ]) {
      const html = render(supplierReturn, [VIEW, CREATE]);
      expect(html, supplierReturn.status).toContain('صورة التلف');
      expect(html, supplierReturn.status).not.toContain(ADD);
    }
    expect(render(returnPosted({ attachments: [] }))).toContain(ar(`${P}.attachments.none`));
  });

  it('are the return’s own: its words, what a file may be, and its calls', async () => {
    render(returnDraft(), [VIEW, CREATE]);
    const { of, name, takes, words, add, remove, load, needs } = handed();
    expect(of).toBe('return');
    // A draft has no number: a refusal told once the dialog is gone goes by its receipt's.
    expect(name).toBe(isolatedLabel('GRN-2026-000001'));
    // A photo of the damage is what it takes, not a delivery paper alone.
    expect(takes).toEqual({
      mimes: ADMINISTRATION_EVIDENCE_MIMES,
      maxMb: ADMINISTRATION_EVIDENCE_MAX_MB,
    });
    // No file is asked before a posting.
    expect(needs).toBeUndefined();
    expect(words).toEqual({
      ...Object.fromEntries(
        ['none', 'full', 'labelHint', 'removeBody'].map((key) => [
          key,
          ar(`${P}.attachments.${key}`),
        ]),
      ),
      ...Object.fromEntries(
        ['title', 'unconfirmed'].map((key) => [key, ar(`${STOCK}.attachments.${key}`)]),
      ),
      ...Object.fromEntries(
        ['stale', 'staleUnread', 'moved'].map((key) => [key, ar(`${P}.refusals.${key}`)]),
      ),
    });
    const file = new File(['x'], 'damage.pdf', { type: 'application/pdf' });
    const added = { id: 'sr-1', file, label: 'صورة التلف', version: 2 };
    await add.mutateAsync(added);
    expect(returnsApi.addSupplierReturnAttachment).toHaveBeenCalledExactlyOnceWith(added);
    const removed = { id: 'sr-1', attachmentId: 'f-1', version: 2 };
    await remove.mutateAsync(removed);
    expect(returnsApi.removeSupplierReturnAttachment).toHaveBeenCalledExactlyOnceWith(removed);
    await load('f-1');
    expect(returnsApi.fetchSupplierReturnAttachment).toHaveBeenCalledExactlyOnceWith('sr-1', 'f-1');
  });

  it('say their outcome with whatever came back, a return out of the reader’s sight too', () => {
    const said = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
    render(returnDraft(), [VIEW, CREATE]);
    handed().say('أُرفق الملف', returnDraft());
    expect(said).toHaveBeenLastCalledWith('أُرفق الملف');
    handed().say('أُرفق الملف', undefined);
    expect(said).toHaveBeenLastCalledWith('أُرفق الملف', ar(`${P}.outcomes.gone`));
    said.mockRestore();
  });

  it('read the record again when one is still being scanned', async () => {
    const read = vi.mocked(returnsApi.getSupplierReturn);
    read.mockResolvedValue(returnDraft());
    render(returnDraft(), [VIEW, CREATE]);
    handed().onScanPending();
    await vi.waitFor(() => expect(read).toHaveBeenCalledWith('sr-1'));
  });
});
