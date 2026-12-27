// A goods receipt's editor, proven against what it renders (P5 plan §9.4; P5.W3b): one form for a new
// receipt, which starts from an order and a store, and for a stored draft, and none where nothing is due or
// the server offers no edit; what stands above it, each only while it is true; the order's lines as its
// cards, none added and none taken off; an accepted count that follows what came, up to what is still to
// come; a reason asked for and never chosen; what is missing named box by box; a refusal beside what it
// names, found by the line that was sent; a form that no later reading closes; and a save that no answer
// came to, or that met a newer draft, never losing what was typed. The rules of the figures themselves are
// proven in `lib/goods-receipt-form.spec.ts`.
//
// The suite runs in node with no DOM, so nothing is pressed in a page. The states of the page's own
// components are kept in `page.held` from one drawing to the next, each known by the component that asks
// for it, which the call's own stack names; and the form, its boxes and buttons are watched. So a case runs
// what a press would run, and draws the page again over what it left. Only what needs a real element is
// pinned on the source: what is scrolled to.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type * as ButtonModule from '../../../shared/ui/Button';
import type * as FormModule from '../../../shared/ui/form';
import type * as ErrorModule from '../components/RecordErrorState';
import type * as QueriesModule from '../api/goods-receipts-queries';
import {
  ADMINISTRATION_REJECTION_REASONS,
  ErrorCodes,
  type AdministrationGoodsReceiptDetailDto,
  type AdministrationReceivableOrderDto,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatNumber } from '../../../shared/lib/format';
import { toast } from '../../../shared/ui/toast/toast-store';
import { goodsReceiptKey, receivableKey } from '../api/administration-keys';
import * as receiptsApi from '../api/goods-receipts-api';
import { useReceivable } from '../api/goods-receipts-queries';
import { isolatedLabel } from '../components/DocumentAttachments';
import { RecordErrorState } from '../components/RecordErrorState';
import {
  ENDED_ORDER_ACTS,
  receiptCancelled,
  receiptDraft,
  receiptLine,
  receiptPosted,
  receivableLine,
  receivableOrder,
} from '../goods-receipt-fixtures';
import { formatYmd } from '../lib/purchase-request-view';
import { act } from '../purchase-request-fixtures';
import { ar, pageOf, renderScreen, text } from '../screen-fixtures';
import { GoodsReceiptEditorPage } from './GoodsReceiptEditorPage';

type Detail = AdministrationGoodsReceiptDetailDto;
type Due = AdministrationReceivableOrderDto;
/** What a box or a button of the page was drawn with. */
type Drawn = Record<string, unknown>;
const page = vi.hoisted(() => ({
  navigate: vi.fn(),
  held: {} as Record<string, unknown[]>,
  asked: {} as Record<string, number>,
  submit: null as (() => void) | null,
  boxes: [] as Drawn[],
  buttons: [] as Drawn[],
  drawn: { current: null as unknown },
  here: { current: true },
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  const KEPT = ['StoredReceipt', 'NewReceipt', 'EditorForm', 'useRequiredFields'];
  const isForm = (initial: unknown): boolean =>
    typeof initial === 'object' && initial !== null && 'lines' in initial;
  return {
    ...actual,
    // Two of the page's refs are kept from drawing to drawing here: whether the reader is on the page
    // still, and what the last drawing showed.
    useRef: (initial: unknown) =>
      initial === true ? page.here : isForm(initial) ? page.drawn : actual.useRef(initial),
    useState: (initial: unknown) => {
      const caller =
        /\n\s+at (\w+)/u.exec((new Error().stack ?? '').replace(/^[^]*?useState.*/u, ''))?.[1] ??
        '';
      if (!KEPT.includes(caller)) return actual.useState(initial);
      const held = (page.held[caller] ??= []);
      const at = page.asked[caller] ?? 0;
      page.asked[caller] = at + 1;
      if (at === held.length) {
        held.push(typeof initial === 'function' ? (initial as () => unknown)() : initial);
      }
      return [
        held[at],
        (next: unknown) =>
          (held[at] =
            typeof next === 'function' ? (next as (was: unknown) => unknown)(held[at]) : next),
      ];
    },
  };
});
vi.mock('../../../shared/ui/form', async (importOriginal) => {
  const actual = await importOriginal<typeof FormModule>();
  const { createElement, forwardRef } = await vi.importActual<typeof ReactModule>('react');
  const watched = (Which: unknown) =>
    forwardRef<unknown, Drawn>((props, ref) => {
      page.boxes.push(props);
      return createElement(Which as 'input', { ...props, ref } as never);
    });
  return {
    ...actual,
    Input: watched(actual.Input),
    Textarea: watched(actual.Textarea),
    Select: watched(actual.Select),
    Form: (props: Parameters<typeof actual.Form>[0]) => {
      page.submit = props.onSubmit;
      return actual.Form(props);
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
vi.mock('../components/RecordErrorState', async (importOriginal) => {
  const actual = await importOriginal<typeof ErrorModule>();
  return { ...actual, RecordErrorState: vi.fn(actual.RecordErrorState) };
});
vi.mock('../api/goods-receipts-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof QueriesModule>();
  return { ...actual, useReceivable: vi.fn(actual.useReceivable) };
});
vi.mock('../api/goods-receipts-api', async (importOriginal) => ({
  ...(await importOriginal<typeof receiptsApi>()),
  getGoodsReceipt: vi.fn(),
  listReceivable: vi.fn(),
  createGoodsReceipt: vi.fn(),
  updateGoodsReceipt: vi.fn(),
}));

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'GoodsReceiptEditorPage.tsx'), 'utf8');

const P = 'administration.goodsReceipts';
const E = `${P}.editor`;
const STOCK = 'administration.stockAdjustments';
const ORDER = 'administration.purchaseOrders';
const REQUEST = 'administration.purchaseRequests';
const REGISTER = '/administration/goods-receipts';
const LINES_DUE = `${REGISTER}/receivable`;
const CREATE = 'administrationGoodsReceipt.create';
const HOLDS = ['administrationGoodsReceipt.view', CREATE];

const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
const read = vi.mocked(receiptsApi.getGoodsReceipt);
const readDue = vi.mocked(receiptsApi.listReceivable);
const create = vi.mocked(receiptsApi.createGoodsReceipt);
const update = vi.mocked(receiptsApi.updateGoodsReceipt);

/** The page as whoever opens it next finds it. */
const afresh = (): void => {
  page.held = {};
  page.drawn.current = null;
  page.here.current = true;
};
beforeEach(() => {
  afresh();
  vi.resetAllMocks();
  success.mockImplementation(() => 'toast');
  failed.mockImplementation(() => 'toast');
});

// ── What the page reads ─────────────────────────────────────────────────────

/** What the order still brings to the store: 60 reams, 20 boxes and 5 toners. */
const PAPER = receivableLine();
const PENS = receivableLine({
  poLineId: 'pl-2',
  itemId: 'i-2',
  itemCode: 'ITM-00002',
  itemName: { ar: 'أقلام جاف', en: 'Ballpoint pens' },
  unitName: { ar: 'علبة', en: 'Box' },
  toComeQty: 20,
});
const TONER = receivableLine({
  poLineId: 'pl-3',
  itemId: 'i-3',
  itemCode: 'ITM-00003',
  itemName: { ar: 'حبر طابعة', en: 'Toner' },
  unitName: null,
  toComeQty: 5,
});
const DUE = receivableOrder({ lines: [PAPER, PENS, TONER] });
const AT = { purchaseOrderId: 'po-1', warehouseId: 'w-1' };
const DUE_AT = receivableKey({ page: 1, pageSize: 1, ...AT });
/** Fifty reams taken in whole, and twelve boxes of which two were refused in words. */
const DRAFT = receiptDraft();
const DRAFT_AT = goodsReceiptKey('gr-1');

interface Read {
  /** What the order brings, `none` where it was read as nothing, `unread` where nothing was answered. */
  due?: Due | 'none' | 'unread';
  failing?: readonly (readonly unknown[])[];
  fetching?: readonly (readonly unknown[])[];
  failure?: Error;
}
const seededDue = (due: Due | 'none' | 'unread'): (readonly [readonly unknown[], unknown])[] =>
  due === 'unread' ? [] : [[DUE_AT, pageOf(due === 'none' ? [] : [due])]];
const start = (): void => {
  page.asked = {};
  page.boxes = [];
  page.buttons = [];
};
/** The page of a new receipt, by what its address asks. */
const creating = (
  { due = DUE, ...reading }: Read = {},
  asked = '?purchaseOrderId=po-1&warehouseId=w-1',
): string => {
  start();
  return renderScreen({
    element: <GoodsReceiptEditorPage />,
    route: `${REGISTER}/new`,
    path: `${REGISTER}/new${asked}`,
    keys: HOLDS,
    seed: seededDue(due),
    ...reading,
  });
};
/** The page of the stored draft, or of nothing read yet. */
const editing = (receipt: Detail | null = DRAFT, { due = DUE, ...reading }: Read = {}): string => {
  start();
  return renderScreen({
    element: <GoodsReceiptEditorPage />,
    route: `${REGISTER}/:id/edit`,
    path: `${REGISTER}/gr-1/edit`,
    keys: HOLDS,
    seed: [...(receipt === null ? [] : [[DRAFT_AT, receipt] as const]), ...seededDue(due)],
    ...reading,
  });
};

// ── What is done on it ──────────────────────────────────────────────────────

const digits = (n: number): string => formatNumber(n, 'ar');
/** The name of one of a line's own boxes. */
const boxOf = (n: number, label: string): string =>
  ar('administration.rfqs.quotations.lines.box', { n: digits(n), label: ar(label) });
const NOTE_NO = 'receipt-delivery-note';
const NOTES = 'receipt-notes';
const DELIVERED = (n: number): string => boxOf(n, `${P}.lines.delivered`);
const ACCEPTED = (n: number): string => boxOf(n, `${P}.lines.accepted`);
const REASON = (n: number): string => boxOf(n, `${P}.lines.reasonCode`);
const WORDS = (n: number): string => boxOf(n, `${STOCK}.lines.reason`);
const LINE_NOTES = (n: number): string => ar(`${REQUEST}.editor.lineNotes`, { n: digits(n) });
const RETRY = ar('common.retry');

const named = (props: Drawn, name: string): boolean =>
  [props.id, props['aria-label'], props.children].includes(name);
const boxAt = (name: string): Drawn | undefined => page.boxes.find((props) => named(props, name));
const box = (name: string): Drawn => {
  const found = boxAt(name);
  if (found === undefined) throw new Error(`no box «${name}»`);
  return found;
};
/** What the two counts of a card say. */
const counts = (n: number): unknown[] => [box(DELIVERED(n)).value, box(ACCEPTED(n)).value];
/** Types `value` in the box of this id or name, as the last drawing drew it. */
const type = (name: string, value: string): void =>
  (box(name).onChange as (event: unknown) => void)({ target: { value } });
const press = (name: string): void => {
  const found = page.buttons.find((props) => named(props, name));
  if (found === undefined) throw new Error(`no button «${name}»`);
  (found.onClick as () => void)();
};
const save = (): Drawn | undefined => page.buttons.find((props) => props.type === 'submit');
/** Lets every answer already given reach the page. */
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
const pressSave = async (): Promise<void> => {
  page.submit?.();
  await settled();
};
/** Types each of these on the page `draw` draws, and draws it again over them. */
const typedOn = (draw: () => string, typed: readonly (readonly [string, string])[]): string => {
  let html = draw();
  for (const [name, value] of typed) {
    type(name, value);
    html = draw();
  }
  return html;
};

// ── What it says ────────────────────────────────────────────────────────────

const keysOf = (html: string): string[] =>
  [...html.matchAll(/data-receipt-line="([^"]*)"/gu)].map((m) => m[1] ?? '');
/** One line's markup, by the order's line. */
const cardOf = (html: string, key: string): string =>
  html
    .split('data-receipt-line="')
    .find((card) => card.startsWith(`${key}"`))
    ?.split('</li>')[0] ?? '';
/** What is said under a box, and whether as advice, as a refusal or as a hint. */
const under = (html: string, name: string): [tone: string, words: string] | null => {
  const after = html.split(new RegExp(`(?:aria-label|id)="${name}"`, 'u'))[1] ?? '';
  const said = /<p(?: [a-z-]+="true")? class="text-xs text-(\w+)-[^"]*">([^<]*)<\/p>/u.exec(
    after.split(/<label|<\/li>/u)[0] ?? '',
  );
  return said === null ? null : [said[1] ?? '', said[2] ?? ''];
};
/** What is said of a card itself, over its boxes. */
const saidOf = (html: string, key: string): string | null =>
  /<\/div><p class="text-xs text-red-[^"]*">([^<]*)<\/p>/u.exec(cardOf(html, key))?.[1] ?? null;
const alertOf = (html: string): string | null =>
  /data-administration-refusal="" class="[^"]*"><p[^>]*>([^<]*)<\/p>/u.exec(html)?.[1] ?? null;
const unreadOf = (html: string): string | null =>
  /data-receipt-unread="" class="[^"]*"><p[^>]*>([^<]*)<\/p>/u.exec(html)?.[1] ?? null;
/** What stands over a Save that cannot be pressed. */
const heldBy = (html: string): string | null =>
  /data-receipt-held="">([^<]*)<\/p>/u.exec(html)?.[1] ?? null;
/** The list of what stopped the save. */
const missing = (html: string): string =>
  text(/data-missing-fields="true"[^>]*>([\s\S]*?)<\/div>/u.exec(html)?.[1] ?? '');
/** How many boxes of the markup are marked as asked for. */
const red = (html: string): number => html.split('data-field-missing="true"').length - 1;
/** What is said in amber above the form: which note, its words, and the receipt it opens. */
const notesIn = (html: string): { of: string; words: string; opens: string | null }[] =>
  [...html.matchAll(/<p role="note" data-receipt-note="([a-zA-Z]+)"[^>]*>([\s\S]*?)<\/p>/gu)].map(
    ([, of = '', inner = '']) => ({
      of,
      words: text(inner),
      opens: /href="([^"]*)"/u.exec(inner)?.[1] ?? null,
    }),
  );
/** A link that opens in a tab of its own, for what was typed stays under it. */
const apart = (to: string, label: string): RegExp =>
  new RegExp(
    `<a (?=[^>]*target="_blank")(?=[^>]*rel="noreferrer")[^>]*href="${to.replace(/[?&]/gu, (c) => (c === '&' ? '&amp;' : `\\${c}`))}"[^>]*>${label}</a>`,
    'u',
  );
const times = (html: string, words: string): number => html.split(words).length - 1;

const refusedBy = (
  details: { field: string; code: string; message?: string }[],
  code: string = ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
): ApiError =>
  new ApiError(
    code,
    'server english',
    422,
    details.map((detail) => ({ message: 'server english', ...detail })),
  );
const stale = new ApiError(ErrorCodes.STALE_DOCUMENT, 'x', 409);
const crashed = new ApiError(ErrorCodes.INTERNAL, 'x', 500);
const forbidden = new ApiError(ErrorCodes.FORBIDDEN, 'x', 403);

const EMPTY_ORDER = ar(`${E}.emptyOrder`);
const DRAFT_ONLY = {
  of: 'draftOnly',
  words:
    'يُحفظ إذن الاستلام مسودة لا تضيف شيئًا إلى رصيد المخزن، ولا يتيح النظام ترحيلها بعد. ولا يُلغى أمر الشراء ما دامت المسودة قائمة.',
  opens: null,
};

describe('the page', () => {
  it('is titled for what it does, under the module and the register', () => {
    const last = (html: string): string | undefined =>
      /<span[^>]*>([^<]*)<\/span>\s*<\/li>\s*<\/ol>/u.exec(html)?.[1];
    const fresh = creating();
    expect(fresh).toMatch(new RegExp(`<h1[^>]*>${ar(`${E}.newTitle`)}</h1>`, 'u'));
    expect(last(fresh)).toBe(ar(`${REQUEST}.editor.newCrumb`));
    afresh();
    const stored = editing();
    expect(stored).toMatch(new RegExp(`<h1[^>]*>${ar(`${P}.acts.edit`)}</h1>`, 'u'));
    expect(last(stored)).toBe(ar(`${STOCK}.unnumbered`));
    for (const html of [fresh, stored]) {
      for (const href of ['/administration', REGISTER]) {
        expect(html).toContain(`href="${href}"`);
      }
      expect([...html.matchAll(/<h3[^>]*>([^<]*)<\/h3>/gu)].map((m) => m[1])).toEqual([
        ar(`${P}.sections.receipt`),
        ar(`${STOCK}.sections.lines`),
      ]);
    }
  });

  it('starts from an order and a store: with either left out it says so, with the way to the lines due', () => {
    for (const asked of [
      '',
      '?purchaseOrderId=po-1',
      '?warehouseId=w-1',
      '?purchaseOrderId=&warehouseId=',
    ]) {
      afresh();
      const html = creating({}, asked);
      expect(html, asked).not.toContain('<form');
      expect(html, asked).toContain('يبدأ إذن الاستلام من أمر شراء ومخزن');
      expect(html, asked).toMatch(
        new RegExp(`href="${LINES_DUE}"[^>]*>${ar(`${P}.receivable.title`)}</a>`, 'u'),
      );
    }
  });

  it('opens no new form where the order brings the store nothing, once that was read and not before', () => {
    const none = creating({ due: 'none' });
    expect(none).not.toContain('<form');
    expect(none).toContain(EMPTY_ORDER);
    expect(none).toContain(`href="${LINES_DUE}"`);
    // An answer kept from an earlier visit, asked again now: goods may be due since.
    for (const reading of [{ due: 'none', fetching: [DUE_AT] }, { due: 'unread' }] as const) {
      afresh();
      const html = creating(reading);
      expect(html).not.toContain('<form');
      expect(html).not.toContain(EMPTY_ORDER);
      expect(html).not.toContain(RETRY);
    }
    // Nor while it waits for the reader to be online again.
    afresh();
    vi.mocked(useReceivable).mockReturnValueOnce({
      data: pageOf([]),
      error: null,
      isFetching: false,
      isPaused: true,
    } as never);
    expect(creating({ due: 'none' })).not.toContain(EMPTY_ORDER);
  });

  it('says a reading of what is due that failed as a failure, with a retry, and never as nothing due', async () => {
    for (const due of ['unread', 'none'] as const) {
      afresh();
      const html = creating({ due, failing: [DUE_AT], failure: crashed });
      expect(html, due).not.toContain('<form');
      expect(html, due).not.toContain(EMPTY_ORDER);
      expect(html, due).toContain(RETRY);
    }
    readDue.mockResolvedValue(pageOf([DUE]));
    vi.mocked(RecordErrorState).mock.lastCall?.[0].onRetry();
    await vi.waitFor(() => expect(readDue).toHaveBeenCalledWith({ page: 1, pageSize: 1, ...AT }));
  });

  it('draws no form where the server offers no edit, and says why with the way back', () => {
    const shut = (reason: string) =>
      receiptDraft({ availableActions: [act('edit', CREATE, reason)] });
    for (const [receipt, name, held] of [
      [receiptPosted(), 'GRN-2026-000001', null],
      [shut('outOfReach'), 'unnumbered', 'outOfReach'],
      [shut('notReceivable'), 'unnumbered', 'notReceivable'],
      [receiptCancelled(), 'noNumber', null],
    ] as const) {
      afresh();
      const html = editing(receipt);
      expect(html).not.toContain('<form');
      expect(html).toContain(ar(`${E}.notEditable`));
      const label = name.startsWith('GRN') ? name : ar(`${STOCK}.${name}`);
      expect(html).toMatch(new RegExp(`href="${REGISTER}/gr-1"[^>]*>${label}</a>`, 'u'));
      for (const reason of ['outOfReach', 'notReceivable']) {
        expect(html.includes(ar(`${P}.reasons.${reason}`)), `${name} ${reason}`).toBe(
          reason === held,
        );
      }
      // Nor is what is due asked for, which only a form would show.
      expect(vi.mocked(useReceivable).mock.lastCall?.[1]).toBe(false);
    }
    editing();
    expect(vi.mocked(useReceivable).mock.lastCall?.[1]).toBe(true);
  });

  it('waits for the draft and for what is due, and says a draft that could not be read, with a retry', () => {
    for (const html of [editing(null), editing(DRAFT, { due: 'unread' })]) {
      expect(html).not.toContain('<form');
      expect(html).not.toContain(RETRY);
    }
    const unread = editing(null, { failing: [DRAFT_AT], failure: crashed });
    expect(unread).not.toContain('<form');
    expect(unread).toContain(RETRY);
  });

  it('opens a stored draft on its own lines though what is due could not be read, and says so', async () => {
    const never =
      'تعذّرت قراءة بنود أمر الشراء المنتظر توريدها، فلا تظهر هنا إلا بنود هذه المسودة.';
    const html = editing(DRAFT, { due: 'unread', failing: [DUE_AT], failure: crashed });
    expect(keysOf(html)).toEqual(['pl-1', 'pl-2']);
    // No line of the order that the draft has not is on the form, and no figure is of an older reading.
    expect(unreadOf(html)).toBe(never);
    expect(html).not.toContain(EMPTY_ORDER);
    // The record's own figures stand for it.
    expect(text(cardOf(html, 'pl-2'))).toContain(ar(`${P}.lines.toComeIs`, { qty: digits(20) }));
    readDue.mockResolvedValue(pageOf([DUE]));
    press(RETRY);
    await vi.waitFor(() => expect(readDue).toHaveBeenCalledOnce());
    expect(read).not.toHaveBeenCalled();
    // Asked for again, it is still not known: the box waits, and nothing is called nothing.
    const again = editing(DRAFT, { due: 'unread', fetching: [DUE_AT] });
    expect(unreadOf(again)).toBe(never);
    expect(page.buttons.find((props) => named(props, RETRY))?.loading).toBe(true);
    expect(again).not.toContain(EMPTY_ORDER);
    expect(unreadOf(editing())).toBeNull();
    // Read once and not again, every line stays, and it is their figures that may be old.
    const old = editing(DRAFT, { failing: [DUE_AT], failure: crashed });
    expect(keysOf(old)).toEqual(['pl-1', 'pl-2', 'pl-3']);
    expect(unreadOf(old)).toBe(ar(`${E}.dueUnread`));
  });

  it('says of a draft that could not be read again that first, though what is due was never read', () => {
    editing(DRAFT, { due: 'unread', failing: [DUE_AT], failure: crashed });
    const html = editing(DRAFT, {
      due: 'unread',
      failing: [DRAFT_AT, DUE_AT],
      failure: crashed,
    });
    expect(unreadOf(html)).toBe(ar(`${E}.unread`));
  });

  it('says over the form it keeps that the draft could not be read again, and asks once more', async () => {
    expect(unreadOf(editing())).toBeNull();
    const html = editing(DRAFT, { failing: [DRAFT_AT, DUE_AT], failure: crashed });
    expect(html).toContain('<form');
    // One box says both, and its retry asks for both.
    expect(unreadOf(html)).toBe(ar(`${E}.unread`));
    expect(times(html, 'data-receipt-unread')).toBe(1);
    read.mockResolvedValue(DRAFT);
    readDue.mockResolvedValue(pageOf([DUE]));
    press(RETRY);
    await vi.waitFor(() => expect(read).toHaveBeenCalledWith('gr-1'));
    expect(readDue).toHaveBeenCalledOnce();
  });

  it('is mounted afresh for each draft, and for each order and store', () => {
    expect(SOURCE).toContain('return <StoredReceipt key={id} id={id} />;');
    expect(SOURCE).toContain('key={`${purchaseOrderId}.${warehouseId}`}');
  });

  it('is left for the lines due or for the record by «إلغاء»', () => {
    creating();
    press(ar('common.cancel'));
    expect(page.navigate).toHaveBeenLastCalledWith(LINES_DUE);
    afresh();
    editing();
    press(ar('common.cancel'));
    expect(page.navigate).toHaveBeenLastCalledWith(`${REGISTER}/gr-1`);
  });
});

describe('a form once it is open', () => {
  it('is not closed by a reading that brings nothing more, and keeps what was typed', async () => {
    typedOn(creating, [
      [NOTE_NO, 'DN-90'],
      [DELIVERED(2), '12'],
    ]);
    const html = creating({ due: 'none' });
    expect(html).toContain('<form');
    // The line typed on stays, the untouched ones go, and it is said why.
    expect(keysOf(html)).toEqual(['pl-2']);
    expect(box(NOTE_NO).value).toBe('DN-90');
    expect(counts(1)).toEqual(['12', '12']);
    expect(html).toContain(EMPTY_ORDER);
    // Not known is not nothing: no figure is said of it, and Save is not held.
    expect(cardOf(html, 'pl-2')).not.toContain(ar(`${P}.lines.toCome`));
    create.mockResolvedValue(DRAFT);
    await pressSave();
    expect(create.mock.lastCall?.[0]).toMatchObject({ ...AT, lines: [{ poLineId: 'pl-2' }] });
  });

  it('is not closed by one that failed: the last figures stay, said to be old, and hold no save', async () => {
    typedOn(creating, [
      [DELIVERED(3), '9'],
      [ACCEPTED(3), '9'],
    ]);
    const html = creating({ failing: [DUE_AT], failure: crashed });
    expect(keysOf(html)).toEqual(['pl-1', 'pl-2', 'pl-3']);
    expect(unreadOf(html)).toBe(ar(`${E}.dueUnread`));
    expect(html).not.toContain(EMPTY_ORDER);
    // It is advice now, for more may be due since: the server is asked.
    expect(under(html, ACCEPTED(3))).toEqual([
      'amber',
      ar(`${P}.lines.overToCome`, { qty: digits(5) }),
    ]);
    create.mockResolvedValue(DRAFT);
    await pressSave();
    expect(create).toHaveBeenCalledOnce();
  });

  it('follows a newer reading of what is to come, and what the order brings since', () => {
    typedOn(creating, [[DELIVERED(3), '9']]);
    expect(counts(3)).toEqual(['9', '5']);
    const lines = [{ ...TONER, toComeQty: 7 }, PAPER];
    const later = formatYmd('2027-01-15', 'ar');
    expect(creating()).not.toContain(later);
    const html = creating({ due: receivableOrder({ lines, expectedDeliveryAt: '2027-01-15' }) });
    expect(keysOf(html)).toEqual(['pl-3', 'pl-1']);
    expect(counts(1)).toEqual(['9', '7']);
    // The order's own facts are the newest that were read, and stay once it brings nothing more.
    expect(html).toContain(later);
    expect(creating({ due: 'none' })).toContain(later);
  });

  it('stays, with what was typed, once the draft is posted or cancelled: Save says why it is held', async () => {
    for (const ended of [receiptPosted(), receiptCancelled()]) {
      afresh();
      typedOn(editing, [[NOTES, 'وصلت ناقصة']]);
      const moved = editing(ended);
      expect(moved).toContain('وصلت ناقصة</textarea>');
      const status = ar(`administration.postingStatus.${ended.status}`);
      expect(alertOf(moved)).toBe(ar(`${E}.movedOn`, { status }));
      expect(moved).toMatch(apart(`${REGISTER}/gr-1`, ar(`${E}.record`)));
      // The alert is a long form away from Save, whose tooltip a phone never shows.
      expect(heldBy(moved)).toBe(ar(`${E}.notEditable`));
      expect(moved.indexOf('data-receipt-held')).toBeGreaterThan(moved.lastIndexOf('</ol>'));
      expect(save()).toMatchObject({ disabled: true, title: ar(`${E}.notEditable`) });
      await pressSave();
      expect(update).not.toHaveBeenCalled();
    }
    // The trail over the title names it as it is now: it took its number as it was posted.
    afresh();
    editing();
    expect(editing(receiptPosted())).toContain('>GRN-2026-000001</');
    const away = editing(
      receiptDraft({ version: 4, availableActions: [act('edit', CREATE, 'outOfReach')] }),
    );
    expect(alertOf(away)).toBe(ar(`${P}.reasons.outOfReach`));
    // Offered again, it is as it was.
    const again = editing();
    expect([alertOf(again), heldBy(again)]).toEqual([null, null]);
    expect(save()).toMatchObject({ disabled: false });
  });
});

describe('what stands above the form', () => {
  const WRITTEN = { writtenBy: { ar: 'هبة سالم', en: 'Heba Salem' }, day: '2026-12-18' };
  const by = { name: isolatedLabel('هبة سالم'), day: formatYmd('2026-12-18', 'ar') };
  const OPEN = ar(`${P}.notes.open`);

  it('is, on a new receipt alone, that it is saved as a draft that puts nothing in the store', () => {
    const html = creating();
    expect(notesIn(html)).toEqual([DRAFT_ONLY]);
    expect(html.indexOf('data-receipt-note')).toBeLessThan(html.indexOf('<h3'));
    afresh();
    expect(notesIn(editing())).toEqual([]);
  });

  it('tells whoever approved the order that they do not post its receipt, and nobody else', () => {
    const approver = { of: 'approver', words: ar(`${P}.notes.approver`), opens: null };
    expect(notesIn(creating({ due: { ...DUE, mayPost: false } }))).toEqual([DRAFT_ONLY, approver]);
    // Read again as nothing, what is known of the reader stays known.
    expect(notesIn(creating({ due: 'none' }))).toEqual([DRAFT_ONLY, approver]);
    afresh();
    expect(notesIn(editing(receiptDraft({ mayPost: false })))).toEqual([approver]);
    afresh();
    expect(notesIn(editing(receiptDraft({ mayPost: null })))).toEqual([]);
  });

  it('names the other drafts, of what is due on a new receipt and of its record on a stored one', () => {
    const other = {
      of: 'otherDraft',
      words: `${ar(`${P}.notes.otherDraft`, by)} ${OPEN}`,
      opens: `${REGISTER}/gr-7`,
    };
    const drafts = [{ id: 'gr-7', ...WRITTEN }];
    const fresh = creating({ due: { ...DUE, drafts } });
    expect(notesIn(fresh)).toEqual([DRAFT_ONLY, other]);
    // The draft edited is one of those due there, and no other than itself.
    afresh();
    const own = { ...DUE, drafts: [{ id: 'gr-1', ...WRITTEN }] };
    expect(notesIn(editing(DRAFT, { due: own }))).toEqual([]);
    afresh();
    const stored = editing(receiptDraft({ otherDrafts: drafts }), { due: own });
    expect(notesIn(stored)).toEqual([other]);
    for (const html of [fresh, stored]) expect(html).toMatch(apart(`${REGISTER}/gr-7`, OPEN));
  });

  it('warns of another receipt with the same note number while the box says that number, and not after', () => {
    const noted = receiptDraft({
      sameNoteReceipts: [
        { id: 'gr-9', number: 'GRN-2026-000009', status: 'posted', opens: true, ...WRITTEN },
        {
          id: null,
          number: 'GRN-2026-000010',
          status: 'posted',
          opens: false,
          writtenBy: null,
          day: null,
        },
      ],
    });
    const drawn = (): string => editing(noted);
    const warned = [
      {
        of: 'sameNote',
        words: `${ar(`${P}.notes.sameNote`, { number: isolatedLabel('GRN-2026-000009'), ...by })} ${OPEN}`,
        opens: `${REGISTER}/gr-9`,
      },
      // One out of the reader's reach is said, and not opened.
      {
        of: 'sameNote',
        words: ar(`${P}.notes.sameNoteClosed`, { number: isolatedLabel('GRN-2026-000010') }),
        opens: null,
      },
    ];
    expect(notesIn(drawn())).toEqual(warned);
    expect(drawn()).toMatch(apart(`${REGISTER}/gr-9`, OPEN));
    expect(notesIn(typedOn(drawn, [[NOTE_NO, 'DN-78/ب']]))).toEqual([]);
    // Said again once it is put back, spaces about it aside.
    expect(notesIn(typedOn(drawn, [[NOTE_NO, ' DN-77/ب ']]))).toEqual(warned);
  });

  it('is under the red box of a refused save, which a note that goes would move out of view', async () => {
    const noted = (): string =>
      editing(receiptDraft({ otherDrafts: [{ id: 'gr-7', ...WRITTEN }] }));
    update.mockRejectedValueOnce(forbidden);
    typedOn(noted, [[NOTE_NO, 'DN-78']]);
    await pressSave();
    const html = noted();
    expect(alertOf(html)).toBe(errorMessage(forbidden, 'ar'));
    expect(notesIn(html).map(({ of }) => of)).toEqual(['otherDraft']);
    expect(html.indexOf('data-administration-refusal')).toBeLessThan(
      html.indexOf('data-receipt-note'),
    );
  });

  it('says of an order that takes no more goods that the draft cannot be saved, and holds Save', async () => {
    for (const status of ['closed', 'cancelled'] as const) {
      afresh();
      const words = ar(`${E}.orderEnded`, { status: ar(`${ORDER}.status.${status}`) });
      // The form was open: of an order that had ended by then the page draws none.
      typedOn(editing, [[NOTES, 'وصلت ناقصة']]);
      const html = editing(
        receiptDraft({ purchaseOrderStatus: status, availableActions: ENDED_ORDER_ACTS }),
        { due: 'none' },
      );
      expect(html, status).toContain('وصلت ناقصة</textarea>');
      expect(notesIn(html), status).toEqual([{ of: 'orderEnded', words, opens: null }]);
      const why = ar(`${P}.reasons.notReceivable`);
      expect(heldBy(html), status).toBe(why);
      expect(save(), status).toMatchObject({ disabled: true, title: why });
      // Its lines stand, and say nothing of what an order that ended still brings.
      expect(keysOf(html), status).toEqual(['pl-1', 'pl-2']);
      expect(html, status).not.toContain(ar(`${P}.lines.toCome`));
      expect(html, status).not.toContain(EMPTY_ORDER);
      expect(alertOf(html), status).toBe(why);
      await pressSave();
      expect(update, status).not.toHaveBeenCalled();
    }
  });

  it('reads an order that was not found as no ended one', async () => {
    const unknown = (): string => editing(receiptDraft({ purchaseOrderStatus: null }));
    const html = typedOn(unknown, [[NOTES, 'وصلت ناقصة']]);
    expect([notesIn(html), heldBy(html)]).toEqual([[], null]);
    update.mockResolvedValue(DRAFT);
    await pressSave();
    expect(update).toHaveBeenCalledOnce();
  });
});

describe('the receipt’s own facts', () => {
  it('are its order’s and its store’s, as text: neither is the writer’s to change', () => {
    for (const draw of [creating, editing]) {
      afresh();
      const html = draw();
      const facts = [
        ...(html.split('<dl')[1]?.split('</dl>')[0] ?? '').matchAll(
          /<dt[^>]*>([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/gu,
        ),
      ].map((m) => [text(m[1] ?? ''), text(m[2] ?? '')]);
      expect(facts).toEqual([
        [ar(`${ORDER}.columns.supplier`), 'المتحدة للتوريدات'],
        [ar(`${ORDER}.sections.order`), 'PO-2026-000001'],
        [ar(`${STOCK}.fields.warehouse`), DUE.warehouse.name.ar],
        [ar(`${STOCK}.fields.warehouseCode`), 'CAI-01'],
        [ar(`${STOCK}.fields.branch`), DUE.warehouse.branchName?.ar],
        [ar(`${ORDER}.columns.delivery`), formatYmd('2026-12-28', 'ar')],
      ]);
      expect(html).not.toContain(`href="/administration/purchase-orders`);
    }
  });

  it('take the supplier’s number of its note and the writer’s words, and ask for neither', () => {
    const html = creating();
    expect([box(NOTE_NO).value, box(NOTES).value]).toEqual(['', '']);
    // Both sides of the paper's number are read in its own direction.
    expect(box(NOTE_NO)).toMatchObject({ dir: 'auto', maxLength: 100 });
    expect(html).toContain(ar(`${P}.fields.deliveryNoteNo`));
    afresh();
    editing();
    expect([box(NOTE_NO).value, box(NOTES).value]).toEqual(['DN-77/ب', 'وصلت مع سائق المورد']);
  });
});

describe('the lines', () => {
  it('are the order’s, as the server sent them, each as text: none is added or taken off', () => {
    const html = creating();
    expect(keysOf(html)).toEqual(['pl-1', 'pl-2', 'pl-3']);
    expect(html).toContain('اترك البند الذي لم يصل منه شيء فارغًا، فلا يُحفظ في الإذن.');
    const paper = cardOf(html, 'pl-1');
    expect(paper).toContain('ورق تصوير');
    expect(paper).toMatch(/<span dir="ltr"[^>]*>ITM-00001<\/span>/u);
    expect(text(paper)).toContain(`${ar(`${STOCK}.lines.unit`)}: رزمة`);
    expect(text(paper)).toContain(ar(`${P}.lines.toComeIs`, { qty: digits(60) }));
    expect(text(cardOf(html, 'pl-3'))).toContain(`${ar(`${STOCK}.lines.unit`)}: —`);
    // The two at the form's foot are its only buttons.
    expect(page.buttons.map((props) => props.children)).toEqual([
      ar('common.cancel'),
      ar('common.save'),
    ]);
  });

  it('are on a stored draft what is due, with what it holds of lines due there no more', () => {
    const drawn = (): string => editing(DRAFT, { due: { ...DUE, lines: [TONER, PENS] } });
    const html = drawn();
    expect(keysOf(html)).toEqual(['pl-3', 'pl-2', 'pl-1']);
    expect([counts(1), counts(2), counts(3)]).toEqual([
      ['', ''],
      ['12', '10'],
      ['50', '50'],
    ]);
    expect(box(REASON(2)).value).toBe('other');
    expect(box(WORDS(2)).value).toBe('لون غير مطلوب');
    expect(box(LINE_NOTES(2)).value).toBe('سُلِّمت على دفعتين');
    // Emptied, such a line keeps its card: the draft holds it until it is saved without it.
    const emptied = typedOn(drawn, [
      [DELIVERED(3), ''],
      [ACCEPTED(3), ''],
    ]);
    expect(keysOf(emptied)).toEqual(['pl-3', 'pl-2', 'pl-1']);
  });

  it('say the unit an item is counted in now, where a stored line says it is another', () => {
    const unitNow = { unitId: 'u-case', unitName: { ar: 'كرتونة', en: 'Carton' } };
    const html = editing(receiptDraft({ lines: [receiptLine({ unitNow })] }));
    expect(cardOf(html, 'pl-1')).toContain(
      ar(`${P}.lines.unitNow`, { unit: isolatedLabel('كرتونة') }),
    );
    expect(cardOf(html, 'pl-2')).not.toContain('data-receipt-unit');
  });

  it('open empty: what is to come is said, and never filled in as what came', () => {
    const html = creating();
    for (const n of [1, 2, 3]) expect(counts(n)).toEqual(['', '']);
    expect(html).not.toContain(ar(`${P}.lines.refused`));
    expect(red(html)).toBe(0);
    for (const n of [1, 2, 3]) {
      for (const name of [DELIVERED(n), ACCEPTED(n)]) {
        expect(box(name)).toMatchObject({ rule: 'integer', dir: 'ltr' });
      }
    }
  });

  it('take in what came up to what is still to come, and say that the rest cannot be', () => {
    const html = typedOn(creating, [[DELIVERED(1), '70']]);
    expect(counts(1)).toEqual(['70', '60']);
    expect(under(html, DELIVERED(1))).toEqual(['amber', ar(`${P}.lines.surplus`)]);
    expect(text(cardOf(html, 'pl-1'))).toContain(`${ar(`${P}.lines.refused`)}${digits(10)}`);
    // The reason that fits is in the list, and is not chosen for the writer.
    expect(box(REASON(1)).value).toBe('');
    expect(under(html, REASON(1))).toEqual(['slate', 'يلزم قبل ترحيل الإذن.']);
    // What is typed as accepted is the writer's from there on.
    typedOn(creating, [
      [ACCEPTED(1), '40'],
      [DELIVERED(1), '50'],
    ]);
    expect(counts(1)).toEqual(['50', '40']);
  });

  it('ask why only while something is refused, in the contracts’ order, with words under «أخرى» alone', () => {
    const none = typedOn(creating, [[DELIVERED(2), '12']]);
    expect(boxAt(REASON(2))).toBeUndefined();
    expect(text(cardOf(none, 'pl-2'))).toContain(`${ar(`${P}.lines.refused`)}${digits(0)}`);
    const some = typedOn(creating, [[ACCEPTED(2), '10']]);
    expect(
      [...cardOf(some, 'pl-2').matchAll(/<option value="([^"]*)"[^>]*>([^<]*)</gu)].map((m) => [
        m[1],
        m[2],
      ]),
    ).toEqual([
      ['', ar('common.select')],
      ...ADMINISTRATION_REJECTION_REASONS.map((code) => [
        code,
        ar(`${P}.rejectionReasons.${code}`),
      ]),
    ]);
    const damaged = typedOn(creating, [[REASON(2), 'damaged']]);
    expect(under(damaged, REASON(2))).toBeNull();
    expect(boxAt(WORDS(2))).toBeUndefined();
    const other = typedOn(creating, [[REASON(2), 'other']]);
    expect(under(other, WORDS(2))).toEqual(['slate', ar(`${E}.neededToPost`)]);
    expect(under(typedOn(creating, [[WORDS(2), 'لون غير مطلوب']]), WORDS(2))).toBeNull();
    // Taken in whole after all, its boxes go; refused again, they come back as they were.
    typedOn(creating, [[ACCEPTED(2), '12']]);
    expect(boxAt(REASON(2))).toBeUndefined();
    typedOn(creating, [[ACCEPTED(2), '10']]);
    expect([box(REASON(2)).value, box(WORDS(2)).value]).toEqual(['other', 'لون غير مطلوب']);
  });

  it('say nothing of what is to come where that is not known, never that it is 0', () => {
    const lines = DRAFT.lines.map((line) => ({ ...line, toComeQty: null }));
    const html = editing(receiptDraft({ lines }), { due: 'none' });
    expect(keysOf(html)).toEqual(['pl-1', 'pl-2']);
    expect(html).not.toContain(ar(`${P}.lines.toCome`));
    expect(html).not.toMatch(/<p class="text-xs text-(?:amber|red)-/u);
  });
});

describe('Save', () => {
  it('is never disabled for what is missing: it names each box, and sends nothing', async () => {
    let html = typedOn(creating, [
      [LINE_NOTES(1), 'وصلت مبللة'],
      [DELIVERED(3), '3'],
      [ACCEPTED(3), ''],
    ]);
    expect(save()).toMatchObject({ disabled: false });
    // What is not written yet is asked for once Save was pressed, and not before.
    expect([red(html), under(html, ACCEPTED(3))]).toEqual([0, null]);
    await pressSave();
    html = creating();
    expect(create).not.toHaveBeenCalled();
    for (const name of [DELIVERED(1), ACCEPTED(3)]) expect(missing(html)).toContain(name);
    expect(red(html)).toBe(2);
    expect(under(html, DELIVERED(1))).toEqual(['red', ar(`${P}.errors.delivered`)]);
    expect(under(html, ACCEPTED(3))).toEqual(['red', ar(`${P}.errors.accepted`)]);
    // Nothing is asked of a line nobody typed on.
    expect(missing(html)).not.toContain(boxOf(2, `${P}.lines.delivered`));
  });

  it('is held by a count that is wrong, which is said as it is typed', async () => {
    for (const [typed, name, words] of [
      [[[DELIVERED(1), '0']], DELIVERED(1), ar(`${P}.errors.delivered`)],
      [
        [
          [DELIVERED(1), '5'],
          [ACCEPTED(1), '6'],
        ],
        ACCEPTED(1),
        ar(`${P}.errors.acceptedOverDelivered`),
      ],
      [
        [
          [DELIVERED(3), '9'],
          [ACCEPTED(3), '6'],
        ],
        ACCEPTED(3),
        ar(`${P}.refusals.qtyTooLarge`, { qty: digits(5) }),
      ],
    ] as const) {
      afresh();
      expect(under(typedOn(creating, typed), name)).toEqual(['red', words]);
      await pressSave();
      expect(create).not.toHaveBeenCalled();
      expect(missing(creating())).toContain(name);
    }
  });

  it('sends the lines something was typed on, says so and opens the draft’s record', async () => {
    create.mockResolvedValue(DRAFT);
    typedOn(creating, [
      [NOTE_NO, ' DN-90 '],
      [DELIVERED(2), '12'],
      [ACCEPTED(2), '10'],
      [REASON(2), 'other'],
      [WORDS(2), 'لون غير مطلوب'],
      [DELIVERED(3), '9'],
    ]);
    await pressSave();
    expect(create).toHaveBeenCalledExactlyOnceWith({
      ...AT,
      deliveryNoteNo: 'DN-90',
      lines: [
        {
          poLineId: 'pl-2',
          deliveredQty: 12,
          acceptedQty: 10,
          reasonCode: 'other',
          reason: 'لون غير مطلوب',
        },
        // Refused with no reason yet, which a draft may lack.
        { poLineId: 'pl-3', deliveredQty: 9, acceptedQty: 5 },
      ],
    });
    expect(success).toHaveBeenCalledExactlyOnceWith(ar('administration.rfqs.created'));
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith(`${REGISTER}/gr-1`);
  });

  it('takes a receipt with no line yet', async () => {
    create.mockResolvedValue(DRAFT);
    creating();
    await pressSave();
    expect(create).toHaveBeenCalledExactlyOnceWith({ ...AT, lines: [] });
  });

  it('sends of a stored draft what changed alone, with its version, and never its order or its store', async () => {
    update.mockResolvedValue(DRAFT);
    typedOn(editing, [[NOTE_NO, '']]);
    await pressSave();
    expect(update).toHaveBeenLastCalledWith('gr-1', { version: 2, deliveryNoteNo: null });
    expect(success).toHaveBeenLastCalledWith(ar(`${P}.updated`));
    expect(page.navigate).toHaveBeenLastCalledWith(`${REGISTER}/gr-1`);
    afresh();
    typedOn(editing, [[DELIVERED(1), '55']]);
    await pressSave();
    expect(update).toHaveBeenLastCalledWith('gr-1', {
      version: 2,
      lines: [
        { poLineId: 'pl-1', deliveredQty: 55, acceptedQty: 50 },
        {
          poLineId: 'pl-2',
          deliveredQty: 12,
          acceptedQty: 10,
          reasonCode: 'other',
          reason: 'لون غير مطلوب',
          notes: 'سُلِّمت على دفعتين',
        },
      ],
    });
  });

  it('sends nothing of a stored draft left as it was, and goes back to its record without a word', async () => {
    editing();
    await pressSave();
    afresh();
    typedOn(editing, [
      [NOTES, 'ثم عاد'],
      [NOTES, DRAFT.notes ?? ''],
    ]);
    await pressSave();
    expect(update).not.toHaveBeenCalled();
    expect(success).not.toHaveBeenCalled();
    expect(page.navigate.mock.calls).toEqual([[`${REGISTER}/gr-1`], [`${REGISTER}/gr-1`]]);
  });

  it('is not held for a line of an older day by whoever mends the note’s number alone', async () => {
    update.mockResolvedValue(DRAFT);
    const fewer = { ...DUE, lines: [{ ...PAPER, toComeQty: 30 }, PENS] };
    const drawn = (): string => editing(DRAFT, { due: fewer });
    const html = typedOn(drawn, [[NOTE_NO, 'DN-78']]);
    // It is said all the same, as advice.
    expect(under(html, ACCEPTED(1))).toEqual([
      'amber',
      ar(`${P}.lines.overToCome`, { qty: digits(30) }),
    ]);
    await pressSave();
    expect(update).toHaveBeenLastCalledWith('gr-1', { version: 2, deliveryNoteNo: 'DN-78' });
    // Once its lines go too, each of them is judged.
    update.mockClear();
    afresh();
    const lines = typedOn(drawn, [[LINE_NOTES(2), 'على الرف العلوي']]);
    expect(under(lines, ACCEPTED(1))).toEqual([
      'red',
      ar(`${P}.refusals.qtyTooLarge`, { qty: digits(30) }),
    ]);
    await pressSave();
    expect(update).not.toHaveBeenCalled();
  });

  it('sends one alone of two presses, however soon the second comes', async () => {
    let answer: (receipt: Detail) => void = () => undefined;
    create.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    typedOn(creating, [[DELIVERED(1), '5']]);
    // Both of the same drawing: the button is not drawn as busy yet.
    page.submit?.();
    page.submit?.();
    await vi.waitFor(() => expect(create).toHaveBeenCalled());
    page.submit?.();
    answer(DRAFT);
    await settled();
    // Taken, the form is on its way out, and a press before it is gone would write a second draft.
    await pressSave();
    expect(create).toHaveBeenCalledOnce();
    expect(page.navigate).toHaveBeenCalledOnce();
    // Drawn again, the button waits by itself.
    expect(SOURCE).toContain('loading={create.isPending || update.isPending || rereading}');
  });

  it('may be pressed again once it was refused, without the page being drawn in between', async () => {
    create.mockRejectedValue(forbidden);
    creating();
    await pressSave();
    await pressSave();
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('answered with no body is out of the reader’s reach now: they are told, and go to the home', async () => {
    const gone = ar(`${P}.outcomes.gone`);
    create.mockResolvedValue(undefined);
    creating();
    await pressSave();
    expect(success).toHaveBeenLastCalledWith(ar('administration.rfqs.created'), gone);
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith('/administration');
    afresh();
    page.navigate.mockClear();
    update.mockResolvedValue(undefined);
    typedOn(editing, [[NOTE_NO, 'DN-78']]);
    await pressSave();
    expect(success).toHaveBeenLastCalledWith(ar(`${P}.updated`), gone);
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith('/administration');
  });
});

/** Only seven of what was sent at `line` is still to come. */
const overBy = (line: number): ApiError =>
  refusedBy([{ field: `lines.${String(line)}.acceptedQty`, code: 'qtyTooLarge', message: '7' }]);
const onItem = (item: string, words: string): string =>
  ar('administration.rfqs.refusals.onItem', { item: isolatedLabel(item), words });

describe('a save answered after the reader left', () => {
  const toastOf = (title: string, act: string): string =>
    ar(`${REQUEST}.refusals.${title}`, { act: ar(act) });
  /** A draft has no number, so it goes by its order's. */
  const OF = `${isolatedLabel('PO-2026-000001')}: `;

  it('says that it was taken, and takes them nowhere', async () => {
    let answer: (receipt: Detail) => void = () => undefined;
    for (const [draw, out] of [
      [creating, create],
      [editing, update],
    ] as const) {
      afresh();
      success.mockClear();
      out.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
      typedOn(draw, [[NOTE_NO, 'DN-78']]);
      page.submit?.();
      await vi.waitFor(() => expect(out).toHaveBeenCalled());
      page.here.current = false;
      answer(DRAFT);
      await settled();
      expect(success).toHaveBeenCalledOnce();
    }
    expect(page.navigate).not.toHaveBeenCalled();
  });

  it('says why it was refused, by its order and its item, or where an unanswered one may be', async () => {
    const over = onItem(PENS.itemName.ar, ar(`${P}.refusals.qtyTooLarge`, { qty: digits(7) }));
    const unconfirmed = ar(`${REQUEST}.refusals.unconfirmed`);
    const moved = ar(`${REQUEST}.refusals.movedBefore`);
    const [fresh, stored] = [`${E}.newTitle`, `${P}.acts.edit`];
    for (const [draw, out, error, title, by, said] of [
      [creating, create, overBy(0), 'notDoneTitle', fresh, over],
      [creating, create, crashed, 'unconfirmedTitle', fresh, ar(`${E}.recordUnknown`)],
      [editing, update, overBy(1), 'notDoneTitle', stored, over],
      [editing, update, crashed, 'unconfirmedTitle', stored, unconfirmed],
      [editing, update, stale, 'notDoneTitle', stored, moved],
    ] as const) {
      afresh();
      out.mockReset().mockRejectedValue(error);
      typedOn(draw, [[DELIVERED(2), '13']]);
      page.submit?.();
      page.here.current = false;
      await settled();
      expect(failed).toHaveBeenLastCalledWith(toastOf(title, by), OF + said);
      expect(alertOf(draw())).toBeNull();
    }
    expect(read).not.toHaveBeenCalled();
    expect(page.navigate).not.toHaveBeenCalled();
  });

  it('is not called refused where a save before it, never answered, may be what moved the draft', async () => {
    update.mockRejectedValueOnce(crashed).mockRejectedValueOnce(stale);
    typedOn(editing, [[NOTE_NO, 'DN-78']]);
    await pressSave();
    editing();
    page.submit?.();
    page.here.current = false;
    await settled();
    expect(failed).toHaveBeenCalledExactlyOnceWith(
      toastOf('unconfirmedTitle', `${P}.acts.edit`),
      OF + ar(`${REQUEST}.refusals.unconfirmed`),
    );
  });
});

describe('a refused save', () => {
  const OVER = ar(`${P}.refusals.qtyTooLarge`, { qty: digits(7) });

  it('finds its line by what was sent, not by the card with that number, until the count changes', async () => {
    // The paper's card is left empty, so the pens' line was the first that was sent.
    create.mockRejectedValue(overBy(0));
    typedOn(creating, [[DELIVERED(2), '12']]);
    // The boxes stay open while it is out: a card above it is typed on before the answer comes.
    page.submit?.();
    type(DELIVERED(1), '4');
    await settled();
    const html = creating();
    expect(under(html, ACCEPTED(2))).toEqual(['red', OVER]);
    expect(under(html, ACCEPTED(1))).toBeNull();
    // Above it goes by its item, for its number there is not its card's.
    expect(alertOf(html)).toBe(onItem(PENS.itemName.ar, OVER));
    const answered = typedOn(creating, [[ACCEPTED(2), '7']]);
    expect([alertOf(answered), under(answered, ACCEPTED(2))]).toEqual([null, null]);
    expect(page.navigate).not.toHaveBeenCalled();
  });

  it('is still said above where the figure put itself right, for nobody has answered it yet', async () => {
    create.mockRejectedValue(overBy(0));
    typedOn(creating, [[DELIVERED(2), '12']]);
    await pressSave();
    // What is due was read again with the answer: seven, and the count that nobody typed follows it.
    const fewer = { ...DUE, lines: [PAPER, { ...PENS, toComeQty: 7 }, TONER] };
    const html = creating({ due: fewer });
    expect(counts(2)).toEqual(['12', '7']);
    expect(under(html, ACCEPTED(2))).toBeNull();
    expect(alertOf(html)).toBe(onItem(PENS.itemName.ar, OVER));
    type(DELIVERED(2), '7');
    expect(alertOf(creating({ due: fewer }))).toBeNull();
  });

  it('of the line itself is said on its card until that is emptied; of its item, under what was accepted', async () => {
    const both = (code: string, field: string): ApiError =>
      refusedBy(
        [{ field: `lines.1.${field}`, code }],
        code === 'inactive'
          ? ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE
          : ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
      );
    update.mockRejectedValueOnce(both('unknownLine', 'poLineId'));
    typedOn(editing, [[DELIVERED(2), '13']]);
    await pressSave();
    let html = editing();
    const unknown = ar(`${P}.refusals.unknownLine`);
    expect(saidOf(html, 'pl-2')).toBe(unknown);
    expect(saidOf(html, 'pl-1')).toBeNull();
    expect(alertOf(html)).toBe(onItem(PENS.itemName.ar, unknown));
    html = typedOn(editing, [
      [DELIVERED(2), ''],
      [ACCEPTED(2), ''],
      [LINE_NOTES(2), ''],
    ]);
    expect([alertOf(html), saidOf(html, 'pl-2')]).toEqual([null, null]);

    afresh();
    update.mockRejectedValueOnce(both('inactive', 'itemId'));
    typedOn(editing, [[DELIVERED(2), '13']]);
    await pressSave();
    const retired = ar(`${P}.refusals.itemInactive`);
    expect(under(editing(), ACCEPTED(2))).toEqual(['red', retired]);
    expect(alertOf(editing())).toBe(onItem(PENS.itemName.ar, retired));
    // Its own words say what answers it: none is taken in.
    expect(alertOf(typedOn(editing, [[ACCEPTED(2), '0']]))).toBeNull();
  });

  it('of the order or the store is said above alone, and anything else in its code’s own words', async () => {
    for (const [error, words] of [
      [
        refusedBy([{ field: 'purchaseOrderId', code: 'notReceivable' }]),
        ar(`${P}.refusals.notReceivable`),
      ],
      [
        refusedBy([{ field: 'warehouseId', code: 'otherWarehouse' }]),
        ar(`${P}.refusals.otherWarehouse`),
      ],
      [forbidden, errorMessage(forbidden, 'ar')],
    ] as const) {
      afresh();
      create.mockReset().mockRejectedValue(error);
      typedOn(creating, [[DELIVERED(2), '12']]);
      await pressSave();
      const html = creating();
      expect(alertOf(html)).toBe(words);
      expect(times(html, words)).toBe(1);
      expect(counts(2)).toEqual(['12', '12']);
      expect(save()).toMatchObject({ disabled: false });
    }
  });
});

describe('a save that no answer came to', () => {
  /** This order's drafts, whatever the register last remembered. */
  const DRAFTS = apart(`${REGISTER}?status=draft&purchaseOrderId=po-1`, ar(`${E}.drafts`));

  it('may have written a new draft: it says so, with the way to the order’s drafts, and stays open', async () => {
    create.mockRejectedValueOnce(crashed);
    typedOn(creating, [[DELIVERED(2), '12']]);
    await pressSave();
    const html = creating();
    expect(alertOf(html)).toBe(ar(`${E}.recordUnknown`));
    expect(html).toMatch(DRAFTS);
    expect(counts(2)).toEqual(['12', '12']);
    expect(page.navigate).not.toHaveBeenCalled();
    expect(save()).toMatchObject({ disabled: false });
    // Refused for something known, there is nothing to look for.
    create.mockRejectedValueOnce(forbidden);
    await pressSave();
    const known = creating();
    expect(alertOf(known)).toBe(errorMessage(forbidden, 'ar'));
    expect(known).not.toMatch(DRAFTS);
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('is followed by one that is sent though all was put back since: the first may have landed', async () => {
    update.mockRejectedValueOnce(crashed).mockRejectedValueOnce(stale);
    typedOn(editing, [[NOTE_NO, 'DN-78']]);
    await pressSave();
    expect(editing()).not.toMatch(DRAFTS);
    typedOn(editing, [[NOTE_NO, 'DN-77/ب']]);
    const landed: Detail = { ...DRAFT, version: 3, deliveryNoteNo: 'DN-78' };
    read.mockResolvedValue(landed);
    await pressSave();
    expect(update).toHaveBeenLastCalledWith('gr-1', { version: 2 });
    await vi.waitFor(() => expect(alertOf(editing(landed))).toBe(ar(`${E}.stale`)));
    // What was put back here is a change from what landed.
    expect(box(NOTE_NO).value).toBe('DN-77/ب');
    expect(page.navigate).not.toHaveBeenCalled();
    update.mockResolvedValue(landed);
    await pressSave();
    expect(update).toHaveBeenLastCalledWith('gr-1', { version: 3, deliveryNoteNo: 'DN-77/ب' });
  });

  it('may be the one that landed though another came after it: what was put back since is kept', async () => {
    update
      .mockRejectedValueOnce(crashed)
      .mockRejectedValueOnce(crashed)
      .mockRejectedValueOnce(stale);
    for (const number of ['DN-78', 'DN-79']) {
      typedOn(editing, [[NOTE_NO, number]]);
      await pressSave();
    }
    typedOn(editing, [[NOTE_NO, 'DN-77/ب']]);
    const landed: Detail = { ...DRAFT, version: 3, deliveryNoteNo: 'DN-78' };
    read.mockResolvedValue(landed);
    await pressSave();
    await vi.waitFor(() => expect(alertOf(editing(landed))).toBe(ar(`${E}.stale`)));
    expect(box(NOTE_NO).value).toBe('DN-77/ب');
  });

  it('is over once the form was laid over what landed: a Save that changes nothing sends nothing again', async () => {
    update.mockRejectedValueOnce(crashed).mockRejectedValueOnce(stale);
    typedOn(editing, [[NOTE_NO, 'DN-78']]);
    await pressSave();
    editing();
    const landed: Detail = { ...DRAFT, version: 3, deliveryNoteNo: 'DN-78' };
    read.mockResolvedValue(landed);
    await pressSave();
    await vi.waitFor(() => expect(alertOf(editing(landed))).toBe(ar(`${E}.stale`)));
    expect(box(NOTE_NO).value).toBe('DN-78');
    await pressSave();
    expect(update).toHaveBeenCalledTimes(2);
    expect(page.navigate).toHaveBeenLastCalledWith(`${REGISTER}/gr-1`);
  });
});

describe('a save judged against a draft that has moved on', () => {
  /** Someone else counted the paper again, wrote a note and put the toner in. */
  const NEWER: Detail = {
    ...DRAFT,
    version: 5,
    notes: 'راجعه المشرف',
    lines: [
      receiptLine({ deliveredQty: 48, acceptedQty: 48 }),
      DRAFT.lines[1]!,
      receiptLine({
        lineId: 'gl-3',
        poLineId: 'pl-3',
        itemId: 'i-3',
        itemCode: TONER.itemCode,
        itemName: TONER.itemName,
        unitName: null,
        deliveredQty: 5,
        acceptedQty: 5,
        toComeQty: 5,
      }),
    ],
  };
  /** The second line's delivered typed and saved, the save refused as stale. */
  const refusedAsStale = (): void => {
    update.mockRejectedValueOnce(stale);
    typedOn(editing, [[DELIVERED(2), '13']]);
    page.submit?.();
  };

  it('puts both sides’ changes on the page, and the next Save carries them at the new version', async () => {
    read.mockResolvedValue(NEWER);
    refusedAsStale();
    await vi.waitFor(() => expect(alertOf(editing())).toBe(ar(`${E}.stale`)));
    const html = editing(NEWER);
    expect(html).toContain('راجعه المشرف</textarea>');
    expect([counts(1), counts(2), counts(3)]).toEqual([
      ['48', '48'],
      ['13', '10'],
      ['5', '5'],
    ]);
    update.mockResolvedValue(NEWER);
    await pressSave();
    expect(read).toHaveBeenCalledOnce();
    const [id, { lines, ...rest }] = update.mock.lastCall ?? ['', { version: 0 }];
    expect([id, rest]).toEqual(['gr-1', { version: 5 }]);
    expect(
      lines?.map(({ poLineId, deliveredQty, acceptedQty }) => [
        poLineId,
        deliveredQty,
        acceptedQty,
      ]),
    ).toEqual([
      ['pl-1', 48, 48],
      ['pl-2', 13, 10],
      ['pl-3', 5, 5],
    ]);
  });

  it('is judged by the draft it was opened on, however the draft was read since: their save stands', async () => {
    typedOn(editing, [[DELIVERED(2), '13']]);
    // Their save is on the page by the live signal before this one is pressed.
    editing(NEWER);
    update.mockRejectedValueOnce(stale);
    read.mockResolvedValue(NEWER);
    await pressSave();
    expect(update.mock.lastCall?.[1].version).toBe(2);
    await vi.waitFor(() => expect(alertOf(editing(NEWER))).toBe(ar(`${E}.stale`)));
    expect([counts(1), counts(2)]).toEqual([
      ['48', '48'],
      ['13', '10'],
    ]);
  });

  it('leaves an accepted that nobody typed following what was delivered, after the merge too', async () => {
    const now: Detail = { ...NEWER, lines: NEWER.lines.slice(0, 2) };
    update.mockRejectedValueOnce(stale);
    read.mockResolvedValue(now);
    typedOn(editing, [[DELIVERED(3), '3']]);
    await pressSave();
    await vi.waitFor(() => expect(alertOf(editing(now))).toBe(ar(`${E}.stale`)));
    expect(counts(3)).toEqual(['3', '3']);
    typedOn(() => editing(now), [[DELIVERED(3), '5']]);
    expect(counts(3)).toEqual(['5', '5']);
    // Less is still to come since: it holds no save by a figure that nobody typed.
    const fewer = { ...DUE, lines: [PAPER, PENS, { ...TONER, toComeQty: 4 }] };
    editing(now, { due: fewer });
    expect(counts(3)).toEqual(['5', '4']);
    update.mockResolvedValue(now);
    await pressSave();
    expect(update.mock.lastCall?.[1]).toMatchObject({
      version: 5,
      lines: [{}, {}, { poLineId: 'pl-3', deliveredQty: 5, acceptedQty: 4 }],
    });
  });

  it('says nothing until the re-read has answered, and keeps what was typed while it was out', async () => {
    let answer: (receipt: Detail) => void = () => undefined;
    read.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    refusedAsStale();
    await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
    expect(alertOf(editing())).toBeNull();
    expect(save()).toMatchObject({ loading: true });
    typedOn(editing, [[LINE_NOTES(1), 'على الرف العلوي']]);
    answer(NEWER);
    await settled();
    expect(alertOf(editing(NEWER))).toBe(ar(`${E}.stale`));
    expect(box(LINE_NOTES(1)).value).toBe('على الرف العلوي');
    expect(save()).toMatchObject({ loading: false });
  });

  it('keeps an accepted that was typed while it was out: the merge asks the form as it is then', async () => {
    let answer: (receipt: Detail) => void = () => undefined;
    read.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    update.mockRejectedValueOnce(stale);
    typedOn(editing, [[DELIVERED(3), '5']]);
    expect(counts(3)).toEqual(['5', '5']);
    page.submit?.();
    await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
    editing();
    typedOn(editing, [[ACCEPTED(3), '2']]);
    answer({ ...DRAFT, version: 5 });
    await settled();
    editing({ ...DRAFT, version: 5 });
    expect(counts(3)).toEqual(['5', '2']);
  });

  it('changes nothing when the re-read fails, says so once, and merges on its retry', async () => {
    read.mockRejectedValueOnce(crashed);
    refusedAsStale();
    await vi.waitFor(() => expect(alertOf(editing())).toBe(ar(`${E}.staleUnread`)));
    // The alert's own retry stands for it: the page's box does not say it again.
    const html = editing(DRAFT, { failing: [DRAFT_AT] });
    expect(unreadOf(html)).toBeNull();
    expect(counts(2)).toEqual(['13', '10']);
    let answer: (receipt: Detail) => void = () => undefined;
    read.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    press(RETRY);
    editing();
    // Held while it reads, so a second press asks nothing more.
    expect(page.buttons.find((props) => named(props, RETRY))).toMatchObject({ loading: true });
    answer(NEWER);
    await vi.waitFor(() => expect(alertOf(editing())).toBe(ar(`${E}.stale`)));
    editing(NEWER);
    expect([counts(1), counts(2)]).toEqual([
      ['48', '48'],
      ['13', '10'],
    ]);
  });

  it('merges on that retry by the draft it was opened on, though the page has read their save since', async () => {
    read.mockRejectedValueOnce(crashed);
    refusedAsStale();
    await vi.waitFor(() => expect(alertOf(editing(NEWER))).toBe(ar(`${E}.staleUnread`)));
    read.mockResolvedValue(NEWER);
    press(RETRY);
    await vi.waitFor(() => expect(alertOf(editing(NEWER))).toBe(ar(`${E}.stale`)));
    expect([counts(1), counts(2)]).toEqual([
      ['48', '48'],
      ['13', '10'],
    ]);
  });

  it('meanwhile says around the form what the newest reading of the draft says', () => {
    editing();
    const by = { writtenBy: { ar: 'هبة سالم', en: 'Heba Salem' }, day: '2026-12-18' };
    const unitNow = { unitId: 'u-case', unitName: { ar: 'كرتونة', en: 'Carton' } };
    const newest = receiptDraft({
      version: 5,
      deliveryNoteNo: 'DN-78',
      otherDrafts: [{ id: 'gr-7', ...by }],
      sameNoteReceipts: [
        { id: 'gr-9', number: 'GRN-2026-000009', status: 'posted', opens: true, ...by },
      ],
      lines: [receiptLine({ toComeQty: 44, unitNow })],
    });
    const drawn = (): string => editing(newest, { due: 'none' });
    const html = drawn();
    // The number that another receipt has is the one saved since, and not the one in the box.
    expect(box(NOTE_NO).value).toBe('DN-77/ب');
    expect(notesIn(html).map(({ of }) => of)).toEqual(['otherDraft']);
    expect(text(cardOf(html, 'pl-1'))).toContain(ar(`${P}.lines.toComeIs`, { qty: digits(44) }));
    expect(cardOf(html, 'pl-1')).toContain('data-receipt-unit');
    expect(notesIn(typedOn(drawn, [[NOTE_NO, 'DN-78']])).map(({ of }) => of)).toEqual([
      'otherDraft',
      'sameNote',
    ]);
    const words = ar(`${E}.orderEnded`, { status: ar(`${ORDER}.status.closed`) });
    const ended = editing(
      { ...newest, purchaseOrderStatus: 'closed', availableActions: ENDED_ORDER_ACTS },
      { due: 'none' },
    );
    expect(notesIn(ended)[0]).toEqual({ of: 'orderEnded', words, opens: null });
    expect(heldBy(ended)).toBe(ar(`${P}.reasons.notReceivable`));
  });

  it('keeps what was typed when the draft was posted elsewhere, and names what it became', async () => {
    read.mockResolvedValue(receiptPosted());
    refusedAsStale();
    const moved = ar(`${E}.movedOn`, { status: ar('administration.postingStatus.posted') });
    await vi.waitFor(() => expect(alertOf(editing())).toBe(moved));
    expect(counts(2)).toEqual(['13', '10']);
    expect(heldBy(editing())).toBe(ar(`${E}.notEditable`));
  });
});

describe('what needs the page itself', () => {
  it('brings the alert into view on each new refusal: Save is pressed under up to a hundred lines', () => {
    expect(SOURCE).toMatch(
      /if \(failure !== null\) alertRef\.current\?\.scrollIntoView\?\.\(\{ block: 'nearest' \}\);\s+\}, \[failure\]\);/u,
    );
    expect(SOURCE).toContain('ref={alertRef}');
  });
});
