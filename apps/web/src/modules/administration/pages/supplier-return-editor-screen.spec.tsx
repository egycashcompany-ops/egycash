// A supplier return's editor, proven against what it renders (P5 plan §4.2, §9.4; P5.W4b): one form for a new
// return, which starts from a posted receipt, and for a stored draft, and none where nothing is left or the
// server offers no edit; its one question first, with no answer chosen and no line drawn before it; what the
// posting would do to the order, in the server's word; what is left of the receipt as its cards, none added,
// none taken off and none filled in; a reason of goods asked for and never of a correction; what is missing
// named box by box; a refusal beside what it names, found by the line that was sent; a form that no later
// reading closes; and a save that no answer came to, or that met a newer draft, never losing what was typed.
// The rules of the figures and of the merge are proven in `lib/supplier-return-form.spec.ts`.
//
// The suite runs in node with no DOM, so nothing is pressed in a page. The states of the page's own
// components are kept in `page.held` from one drawing to the next, each known by the component that asks
// for it, which the call's own stack names; and the form, its boxes, its radios and its buttons are watched.
// So a case runs what a press would run, and draws the page again over what it left. Only what needs a real
// element is pinned on the source: what is scrolled to.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type * as JsxRuntime from 'react/jsx-runtime';
import type * as JsxDevRuntime from 'react/jsx-dev-runtime';
import type * as ButtonModule from '../../../shared/ui/Button';
import type * as FormModule from '../../../shared/ui/form';
import type * as ReceiptQueriesModule from '../api/goods-receipts-queries';
import type * as ErrorModule from '../components/RecordErrorState';
import {
  ErrorCodes,
  type AdministrationReturnableLinesDto,
  type AdministrationSupplierReturnDetailDto,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatNumber } from '../../../shared/lib/format';
import { toast } from '../../../shared/ui/toast/toast-store';
import { goodsReceiptKey, returnableLinesKey, supplierReturnKey } from '../api/administration-keys';
import * as receiptsApi from '../api/goods-receipts-api';
import { useGoodsReceipt, useReturnableLines } from '../api/goods-receipts-queries';
import * as returnsApi from '../api/supplier-returns-api';
import { isolatedLabel } from '../components/DocumentAttachments';
import { RecordErrorState } from '../components/RecordErrorState';
import { receiptPosted } from '../goods-receipt-fixtures';
import { act } from '../purchase-request-fixtures';
import { ar, renderScreen, text } from '../screen-fixtures';
import { STORE } from '../stock-fixtures';
import {
  returnableLine,
  returnableLines,
  returnCancelled,
  returnDraft,
  returnLine,
  returnPosted,
} from '../supplier-return-fixtures';
import { SupplierReturnEditorPage } from './SupplierReturnEditorPage';

type Detail = AdministrationSupplierReturnDetailDto;
type Left = AdministrationReturnableLinesDto;
/** What a box or a button of the page was drawn with. */
type Drawn = Record<string, unknown>;
const page = vi.hoisted(() => ({
  navigate: vi.fn(),
  held: {} as Record<string, unknown[]>,
  asked: {} as Record<string, number>,
  submit: null as (() => void) | null,
  boxes: [] as Drawn[],
  radios: [] as Drawn[],
  buttons: [] as Drawn[],
  here: { current: true },
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  const KEPT = ['StoredReturn', 'NewReturn', 'EditorForm', 'useRequiredFields'];
  return {
    ...actual,
    // Whether the reader is on the page still is kept from drawing to drawing here.
    useRef: (initial: unknown) => (initial === true ? page.here : actual.useRef(initial)),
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
/** The question's answers are bare radios: they are seen as they are written. */
const watch = vi.hoisted(() => (type: unknown, props: unknown): void => {
  const own = (props ?? {}) as Drawn;
  if (type === 'input' && own.type === 'radio') page.radios.push(own);
});
vi.mock('react/jsx-dev-runtime', async (importOriginal) => {
  const actual = await importOriginal<typeof JsxDevRuntime>();
  const jsxDEV: typeof actual.jsxDEV = (type, props, ...rest) => {
    watch(type, props);
    return actual.jsxDEV(type, props, ...rest);
  };
  return { ...actual, jsxDEV };
});
vi.mock('react/jsx-runtime', async (importOriginal) => {
  const actual = await importOriginal<typeof JsxRuntime>();
  const jsx: typeof actual.jsx = (type, props, key) => {
    watch(type, props);
    return actual.jsx(type, props, key);
  };
  return { ...actual, jsx };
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
  const actual = await importOriginal<typeof ReceiptQueriesModule>();
  return {
    ...actual,
    useGoodsReceipt: vi.fn(actual.useGoodsReceipt),
    useReturnableLines: vi.fn(actual.useReturnableLines),
  };
});
vi.mock('../api/goods-receipts-api', async (importOriginal) => ({
  ...(await importOriginal<typeof receiptsApi>()),
  getGoodsReceipt: vi.fn(),
  getReturnableLines: vi.fn(),
}));
vi.mock('../api/supplier-returns-api', async (importOriginal) => ({
  ...(await importOriginal<typeof returnsApi>()),
  getSupplierReturn: vi.fn(),
  createSupplierReturn: vi.fn(),
  updateSupplierReturn: vi.fn(),
}));

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'SupplierReturnEditorPage.tsx'), 'utf8');

const P = 'administration.supplierReturns';
const E = `${P}.editor`;
const STOCK = 'administration.stockAdjustments';
const ORDER = 'administration.purchaseOrders';
const REQUEST = 'administration.purchaseRequests';
const REGISTER = '/administration/supplier-returns';
const RECEIPT = '/administration/goods-receipts/gr-1';
const CREATE = 'administrationSupplierReturn.create';
const RECEIPTS = 'administrationGoodsReceipt.view';
/** The two keys the page asks, and with them the receipts': the storekeeper's. */
const WRITES = ['administrationSupplierReturn.view', CREATE];
const HOLDS = [...WRITES, RECEIPTS];

const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
const read = vi.mocked(returnsApi.getSupplierReturn);
const readLeft = vi.mocked(receiptsApi.getReturnableLines);
const create = vi.mocked(returnsApi.createSupplierReturn);
const update = vi.mocked(returnsApi.updateSupplierReturn);

/** The page as whoever opens it next finds it. */
const afresh = (): void => {
  page.held = {};
  page.here.current = true;
};
beforeEach(() => {
  afresh();
  vi.resetAllMocks();
  success.mockImplementation(() => 'toast');
  failed.mockImplementation(() => 'toast');
});

// ── What the page reads ─────────────────────────────────────────────────────

/** What is left of the receipt: 50 reams, 10 boxes and 4 toners. */
const PAPER = returnableLine();
const PENS = returnableLine({
  grnLineId: 'gl-2',
  itemId: 'i-2',
  itemCode: 'ITM-00002',
  itemName: { ar: 'أقلام جاف', en: 'Ballpoint pens' },
  unitName: { ar: 'علبة', en: 'Box' },
  returnableQty: 10,
});
const TONER = returnableLine({
  grnLineId: 'gl-3',
  itemId: 'i-3',
  itemCode: 'ITM-00003',
  itemName: { ar: 'حبر طابعة', en: 'Toner' },
  unitName: null,
  returnableQty: 4,
});
const LEFT = returnableLines({ lines: [PAPER, PENS, TONER] });
const NONE = returnableLines({ lines: [] });
const LEFT_AT = returnableLinesKey('gr-1');
const RECEIPT_AT = goodsReceiptKey('gr-1');
/** Five reams damaged, and three boxes off specification. */
const DRAFT = returnDraft();
const DRAFT_AT = supplierReturnKey('sr-1');
/** The same as a receipt typed wrong. */
const CORRECTION = returnDraft({
  lines: [returnLine({ reasonCode: 'entryError' })],
});
const EMPTY = returnDraft({ lines: [] });

interface Read {
  /** What is left of the receipt, or `unread` where nothing was answered. */
  left?: Left | 'unread';
  keys?: string[];
  /** Whether the receipt's own record was read. */
  receipt?: boolean;
  failing?: readonly (readonly unknown[])[];
  fetching?: readonly (readonly unknown[])[];
  failure?: Error;
}
const seeded = (left: Left | 'unread', receipt = true) => [
  ...(left === 'unread' ? [] : [[LEFT_AT, left] as const]),
  ...(receipt ? [[RECEIPT_AT, receiptPosted()] as const] : []),
];
const start = (): void => {
  page.asked = {};
  page.boxes = [];
  page.radios = [];
  page.buttons = [];
};
/** The page of a new return, by what its address asks. */
const creating = (
  { left = LEFT, keys = HOLDS, receipt = true, ...reading }: Read = {},
  asked = '?goodsReceiptId=gr-1',
): string => {
  start();
  return renderScreen({
    element: <SupplierReturnEditorPage />,
    route: `${REGISTER}/new`,
    path: `${REGISTER}/new${asked}`,
    keys,
    seed: seeded(left, receipt),
    ...reading,
  });
};
/** The page of the stored draft, or of nothing read yet. */
const editing = (
  supplierReturn: Detail | null = DRAFT,
  { left = LEFT, keys = HOLDS, receipt: _receipt, ...reading }: Read = {},
): string => {
  start();
  return renderScreen({
    element: <SupplierReturnEditorPage />,
    route: `${REGISTER}/:id/edit`,
    path: `${REGISTER}/sr-1/edit`,
    keys,
    seed: [
      ...(supplierReturn === null ? [] : [[DRAFT_AT, supplierReturn] as const]),
      ...seeded(left, false),
    ],
    ...reading,
  });
};

// ── What is done on it ──────────────────────────────────────────────────────

const digits = (n: number): string => formatNumber(n, 'ar');
/** The name of one of a line's own boxes. */
const boxOf = (n: number, label: string): string =>
  ar('administration.rfqs.quotations.lines.box', { n: digits(n), label: ar(label) });
const NOTES = 'return-notes';
const QTY = (n: number): string => boxOf(n, `${STOCK}.lines.qty`);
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
/** What the quantity of each card says, as last drawn. */
const quantities = (): unknown[] =>
  page.boxes
    .filter((props) => props.rule === 'integer' && props.dir === 'ltr')
    .map((props) => props.value);
/** Which answer is chosen, as last drawn; null for none. */
const answer = (): unknown => page.radios.find((props) => props.checked === true)?.value ?? null;
/** Gives the answer to the question, as the last drawing drew it. */
const choose = (kind: 'goods' | 'correction'): void => {
  const radio = page.radios.find((props) => props.value === kind);
  if (radio === undefined) throw new Error(`no answer «${kind}»`);
  (radio.onChange as () => void)();
};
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
/** A new return with the question answered, and each of these typed on it. */
const newOf = (
  kind: 'goods' | 'correction',
  typed: readonly (readonly [string, string])[] = [],
  draw: () => string = creating,
): string => {
  draw();
  choose(kind);
  return typedOn(draw, typed);
};

// ── What it says ────────────────────────────────────────────────────────────

const keysOf = (html: string): string[] =>
  [...html.matchAll(/data-return-line="([^"]*)"/gu)].map((m) => m[1] ?? '');
/** One line's markup, by the receipt's line. */
const cardOf = (html: string, key: string): string =>
  html
    .split('data-return-line="')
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
  /data-return-unread="" class="[^"]*"><p[^>]*>([^<]*)<\/p>/u.exec(html)?.[1] ?? null;
/** What stands over a Save that cannot be pressed. */
const heldBy = (html: string): string | null =>
  /data-return-held="">([^<]*)<\/p>/u.exec(html)?.[1] ?? null;
/** What is said under the answer, sentence by sentence. */
const effectOf = (html: string): string[] =>
  [
    ...(html.split('data-return-effect=""')[1]?.split('</div>')[0] ?? '').matchAll(
      /<p[^>]*>([^<]*)<\/p>/gu,
    ),
  ].map((m) => m[1] ?? '');
/** The list of what stopped the save. */
const missing = (html: string): string =>
  text(/data-missing-fields="true"[^>]*>([\s\S]*?)<\/div>/u.exec(html)?.[1] ?? '');
/** How many boxes of the markup are marked as asked for. */
const red = (html: string): number => html.split('data-field-missing="true"').length - 1;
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
const notPosted = refusedBy([{ field: 'goodsReceiptId', code: 'notPosted' }]);

const NOTHING_LEFT = 'لم يبقَ في إذن الاستلام هذا ما يمكن إرجاعه.';
const KIND = ar(`${P}.fields.kind`);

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
    }
  });

  it('starts from a posted receipt: with none named, or one not posted, it says so and how to reach one', () => {
    const startsAt = (html: string, to: string, label: string): void => {
      expect(html).not.toContain('<form');
      expect(html).not.toContain(RETRY);
      expect(html).toMatch(new RegExp(`href="${to}"[^>]*>${label}</a>`, 'u'));
    };
    for (const asked of ['', '?goodsReceiptId=']) {
      afresh();
      const html = creating({}, asked);
      expect(html, asked).toContain('يبدأ مرتجع المشتريات من إذن استلام مُرحَّل');
      startsAt(html, '/administration/goods-receipts', ar('administration.nav.goodsReceipts'));
    }
    afresh();
    const draft = creating({ left: 'unread', failing: [LEFT_AT], failure: notPosted });
    expect(draft).toContain('إذن الاستلام هذا غير مُرحَّل، فلا يُكتب عليه مرتجع.');
    startsAt(draft, RECEIPT, ar('administration.goodsReceipts.editor.record'));
    // Whoever may not open the receipts is sent to none.
    for (const html of [
      creating({ keys: WRITES }, ''),
      creating({ keys: WRITES, left: 'unread', failing: [LEFT_AT], failure: notPosted }),
    ]) {
      expect(html).not.toContain('href="/administration/goods-receipts');
    }
  });

  it('opens no new form where nothing is left of the receipt, once that was read and not before', () => {
    const none = creating({ left: NONE });
    expect(none).not.toContain('<form');
    expect(none).toContain(NOTHING_LEFT);
    expect(none).toContain(`href="${RECEIPT}"`);
    // An answer kept from an earlier visit, asked again now: a return may have been cancelled since.
    for (const reading of [{ left: NONE, fetching: [LEFT_AT] }, { left: 'unread' }] as const) {
      afresh();
      const html = creating(reading);
      expect(html).not.toContain('<form');
      expect(html).not.toContain(NOTHING_LEFT);
      expect(html).not.toContain(RETRY);
    }
    // Nor while it waits for the reader to be online again.
    for (const data of [NONE, undefined]) {
      afresh();
      vi.mocked(useReturnableLines).mockReturnValueOnce({
        data,
        error: null,
        isFetching: false,
        isPaused: true,
      } as never);
      expect(creating({ left: NONE })).not.toContain(NOTHING_LEFT);
    }
  });

  it('says a reading of what is left that failed as a failure, with a retry, and never as nothing left', async () => {
    for (const left of ['unread', NONE] as const) {
      afresh();
      const html = creating({ left, failing: [LEFT_AT], failure: crashed });
      expect(html).not.toContain('<form');
      expect(html).not.toContain(NOTHING_LEFT);
      expect(html).toContain(RETRY);
    }
    readLeft.mockResolvedValue(LEFT);
    vi.mocked(RecordErrorState).mock.lastCall?.[0].onRetry();
    await vi.waitFor(() => expect(readLeft).toHaveBeenCalledWith('gr-1'));
  });

  it('draws no form where the server offers no edit, and says why with the way back', () => {
    const shut = returnDraft({ availableActions: [act('edit', CREATE, 'outOfReach')] });
    for (const [supplierReturn, name, held] of [
      [returnPosted(), 'SRN-2026-000001', false],
      [shut, ar(`${STOCK}.unnumbered`), true],
      [returnCancelled(), ar(`${STOCK}.noNumber`), false],
    ] as const) {
      afresh();
      const html = editing(supplierReturn);
      expect(html).not.toContain('<form');
      expect(html).toContain(ar(`${E}.notEditable`));
      expect(html).toMatch(new RegExp(`href="${REGISTER}/sr-1"[^>]*>${name}</a>`, 'u'));
      expect(html.includes(ar(`${P}.reasons.outOfReach`)), name).toBe(held);
      // Nor is what is left asked for, which only a form would show.
      expect(vi.mocked(useReturnableLines).mock.lastCall?.[1]).toBe(false);
    }
    editing();
    expect(vi.mocked(useReturnableLines).mock.lastCall).toEqual(['gr-1', true]);
  });

  it('waits for the draft and for what is left, and says a draft that could not be read, with a retry', () => {
    for (const html of [editing(null), editing(DRAFT, { left: 'unread' })]) {
      expect(html).not.toContain('<form');
      expect(html).not.toContain(RETRY);
    }
    const unread = editing(null, { failing: [DRAFT_AT], failure: crashed });
    expect(unread).not.toContain('<form');
    expect(unread).toContain(RETRY);
  });

  it('opens a stored draft on its own lines though what is left could not be read, and says so', async () => {
    const never =
      'تعذّرت قراءة بنود إذن الاستلام المتاح إرجاعها، فلا تظهر هنا إلا بنود هذه المسودة.';
    const html = editing(DRAFT, { left: 'unread', failing: [LEFT_AT], failure: crashed });
    expect(keysOf(html)).toEqual(['gl-1', 'gl-2']);
    expect(unreadOf(html)).toBe(never);
    expect(html).not.toContain(NOTHING_LEFT);
    // The record's own figures stand for it, and what the order would do is not known.
    expect(text(cardOf(html, 'gl-2'))).toContain(
      ar(`${P}.lines.returnableIs`, { qty: digits(10) }),
    );
    expect(effectOf(html)).toEqual([]);
    readLeft.mockResolvedValue(LEFT);
    press(RETRY);
    await vi.waitFor(() => expect(readLeft).toHaveBeenCalledOnce());
    expect(read).not.toHaveBeenCalled();
    // Asked for again, it is still not known: the box waits, and nothing is called nothing.
    const again = editing(DRAFT, { left: 'unread', fetching: [LEFT_AT] });
    expect(unreadOf(again)).toBe(never);
    expect(page.buttons.find((props) => named(props, RETRY))?.loading).toBe(true);
    expect(again).not.toContain(NOTHING_LEFT);
    expect(unreadOf(editing())).toBeNull();
    // Read once and not again, every line stays, and it is their figures that may be old.
    const old = editing(DRAFT, { failing: [LEFT_AT], failure: crashed });
    expect(keysOf(old)).toEqual(['gl-1', 'gl-2', 'gl-3']);
    expect(unreadOf(old)).toBe(ar(`${E}.returnableUnread`));
  });

  it('says over the form it keeps that the draft could not be read again, and asks once more', async () => {
    expect(unreadOf(editing())).toBeNull();
    const html = editing(DRAFT, { failing: [DRAFT_AT, LEFT_AT], failure: crashed });
    expect(html).toContain('<form');
    // One box says both, and its retry asks for both.
    expect(unreadOf(html)).toBe(ar(`${E}.unread`));
    expect(times(html, 'data-return-unread')).toBe(1);
    read.mockResolvedValue(DRAFT);
    readLeft.mockResolvedValue(LEFT);
    press(RETRY);
    await vi.waitFor(() => expect(read).toHaveBeenCalledWith('sr-1'));
    expect(readLeft).toHaveBeenCalledOnce();
  });

  it('is mounted afresh for each draft, and for each receipt', () => {
    expect(SOURCE).toContain('return <StoredReturn key={id} id={id} />;');
    expect(SOURCE).toContain(
      'return <NewReturn key={goodsReceiptId} goodsReceiptId={goodsReceiptId} />;',
    );
  });

  it('is left for the receipt or for the record by «إلغاء», and for the register without the receipts’ key', () => {
    for (const [draw, to] of [
      [creating, RECEIPT],
      [() => creating({ keys: WRITES }), REGISTER],
      [editing, `${REGISTER}/sr-1`],
    ] as const) {
      afresh();
      draw();
      press(ar('common.cancel'));
      expect(page.navigate).toHaveBeenLastCalledWith(to);
    }
  });
});

describe('the receipt it is of', () => {
  const factsOf = (html: string): [string, string][] =>
    [
      ...(html.split('<dl')[1]?.split('</dl>')[0] ?? '').matchAll(
        /<dt[^>]*>([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/gu,
      ),
    ].map((m) => [text(m[1] ?? ''), text(m[2] ?? '')]);
  const NUMBER: [string, string] = [ar(`${P}.fields.receipt`), 'GRN-2026-000001'];

  it('is told as text, on a new return and on a stored draft alike: neither is its to change', () => {
    const facts = [
      NUMBER,
      [ar(`${ORDER}.columns.supplier`), 'المتحدة للتوريدات'],
      [ar(`${ORDER}.sections.order`), 'PO-2026-000001'],
      [ar(`${STOCK}.fields.warehouse`), STORE.name.ar],
      [ar(`${STOCK}.fields.warehouseCode`), STORE.code],
      [ar(`${STOCK}.fields.branch`), DRAFT.branchName.ar],
    ];
    for (const draw of [creating, editing]) {
      afresh();
      const html = draw();
      expect(factsOf(html)).toEqual(facts);
      expect(html).not.toContain('href="/administration/purchase-orders');
    }
  });

  it('is its number alone where its record is not read, or may not be: no error, and nothing waits on it', () => {
    const read = (): unknown => vi.mocked(useGoodsReceipt).mock.lastCall?.[0];
    const waits = creating({ receipt: false, failing: [RECEIPT_AT], failure: crashed });
    expect(read()).toBe('gr-1');
    afresh();
    const shut = creating({ keys: WRITES, receipt: false });
    // Whoever may not read the receipts does not ask for one.
    expect(read()).toBe('');
    for (const html of [waits, shut]) {
      expect(factsOf(html)).toEqual([NUMBER]);
      expect(html).toContain('<form');
      expect(html).not.toContain('role="alert"');
      expect(html).not.toContain(RETRY);
    }
  });
});

describe('the question', () => {
  it('comes first with no answer chosen, and no line is drawn before one is', () => {
    const open = [creating(), editing(EMPTY)];
    for (const html of open) {
      expect(html).toContain(`role="radiogroup" aria-label="${KIND}"`);
      expect(keysOf(html)).toEqual([]);
      expect(effectOf(html)).toEqual([]);
      expect(html).not.toContain(ar(`${STOCK}.sections.lines`));
      expect(html).not.toContain(ar(`${E}.linesHint`));
      expect(red(html)).toBe(0);
    }
    afresh();
    creating();
    expect(page.radios.map(({ value, checked }) => [value, checked])).toEqual([
      ['goods', false],
      ['correction', false],
    ]);
    // It stands over the notes, under what the return is of.
    const html = creating();
    expect(html.indexOf('</dl>')).toBeLessThan(html.indexOf('role="radiogroup"'));
    expect(html.indexOf('role="radiogroup"')).toBeLessThan(html.indexOf(`id="${NOTES}"`));
    for (const kind of ['goods', 'correction']) {
      expect(html).toContain(ar(`${P}.kinds.${kind}`));
    }
  });

  it('is answered by the lines of a stored draft, and may be answered again', () => {
    editing();
    expect(answer()).toBe('goods');
    choose('correction');
    editing();
    expect(answer()).toBe('correction');
    afresh();
    editing(CORRECTION);
    expect(answer()).toBe('correction');
  });

  it('says under its answer what the posting would do to the order, in the server’s word for that answer', () => {
    const [goods, correction] = [ar(`${P}.effects.reopensOrder`), ar(`${P}.effects.comesAgain`)];
    expect(effectOf(newOf('goods'))).toEqual([goods]);
    // Of a correction first that no goods go back, which is all that sets the two apart.
    expect(effectOf(newOf('correction'))).toEqual([
      'لا تعود بهذا المرتجع بضاعة إلى المورد: يصحح ما كُتب في إذن الاستلام، وينقص رصيد المخزن بما أضافه الإذن من هذه الكمية.',
      correction,
    ]);
    // It follows the newest reading, for the order may end meanwhile.
    const ended = { goods: 'backToRequests', correction: 'orderUnchanged' } as const;
    expect(effectOf(creating({ left: { ...LEFT, outcome: ended } }))).toContain(
      ar(`${P}.effects.orderUnchanged`),
    );
  });

  it('holds Save of a new return, which names it, and no edit of the notes of a draft with no line', async () => {
    creating();
    expect(save()).toMatchObject({ disabled: false });
    await pressSave();
    const html = creating();
    expect(create).not.toHaveBeenCalled();
    expect(missing(html)).toContain(KIND);
    expect(red(html)).toBe(1);
    expect(times(html, 'border-red-400')).toBeGreaterThan(1);
    afresh();
    update.mockResolvedValue(EMPTY);
    typedOn(() => editing(EMPTY), [[NOTES, 'لم يُفحص بعد']]);
    await pressSave();
    expect(update).toHaveBeenCalledExactlyOnceWith('sr-1', { version: 2, notes: 'لم يُفحص بعد' });
  });

  it('answered the other way keeps every quantity, note and reason under it', () => {
    newOf('goods', [
      [QTY(1), '5'],
      [LINE_NOTES(1), 'في كرتونة'],
      [REASON(1), 'other'],
      [WORDS(1), 'لون غير مطلوب'],
    ]);
    choose('correction');
    const corrected = creating();
    expect([box(QTY(1)).value, box(LINE_NOTES(1)).value]).toEqual(['5', 'في كرتونة']);
    expect(cardOf(corrected, 'gl-1')).not.toContain('<select');
    expect(boxAt(WORDS(1))).toBeUndefined();
    choose('goods');
    creating();
    expect([box(REASON(1)).value, box(WORDS(1)).value]).toEqual(['other', 'لون غير مطلوب']);
  });
});

describe('the lines', () => {
  it('are what is left of the receipt, as the server sent it, each as text: none is added or taken off', () => {
    const html = newOf('goods');
    expect(keysOf(html)).toEqual(['gl-1', 'gl-2', 'gl-3']);
    expect(html).toContain('اترك البند الذي لا يُرجَع منه شيء فارغًا، فلا يُحفظ في المرتجع.');
    const paper = cardOf(html, 'gl-1');
    expect(paper).toContain('ورق تصوير');
    expect(paper).toMatch(/<span dir="ltr"[^>]*>ITM-00001<\/span>/u);
    expect(text(paper)).toContain(`${ar(`${STOCK}.lines.unit`)}: رزمة`);
    expect(text(paper)).toContain(ar(`${P}.lines.returnableIs`, { qty: digits(50) }));
    expect(text(cardOf(html, 'gl-3'))).toContain(`${ar(`${STOCK}.lines.unit`)}: —`);
    // The two at the form's foot are its only buttons.
    expect(page.buttons.map((props) => props.children)).toEqual([
      ar('common.cancel'),
      ar('common.save'),
    ]);
  });

  it('open empty: what is left is said, and never filled in as what goes back', () => {
    const html = newOf('goods');
    expect(quantities()).toEqual(['', '', '']);
    expect(red(html)).toBe(0);
    expect(html).not.toMatch(/<p class="text-xs text-(?:amber|red)-/u);
    // Nor is a reason asked of a line nobody typed on.
    expect(html).not.toContain('<select');
  });

  it('are on a stored draft what is left, with what it holds of lines with nothing left', () => {
    const drawn = (): string => editing(DRAFT, { left: { ...LEFT, lines: [TONER, PENS] } });
    const html = drawn();
    expect(keysOf(html)).toEqual(['gl-3', 'gl-2', 'gl-1']);
    expect(quantities()).toEqual(['', '3', '5']);
    expect([box(REASON(2)).value, box(REASON(3)).value]).toEqual(['offSpec', 'damaged']);
    expect(box(LINE_NOTES(2)).value).toBe('في كرتونة واحدة');
    // Nothing is left of that one: it says so under what the draft holds of it.
    expect(under(html, QTY(3))).toEqual([
      'amber',
      ar(`${P}.lines.overReturnable`, { qty: digits(0) }),
    ]);
    // Emptied, such a line keeps its card: the draft holds it until it is saved without it.
    expect(keysOf(typedOn(drawn, [[QTY(3), '']]))).toEqual(['gl-3', 'gl-2', 'gl-1']);
  });

  it('ask why of goods alone, once typed on: the reasons of goods, and words under «أخرى» alone', () => {
    const none = newOf('goods', [[QTY(2), '2']]);
    expect(
      [...cardOf(none, 'gl-2').matchAll(/<option value="([^"]*)"[^>]*>([^<]*)</gu)].map((m) => [
        m[1],
        m[2],
      ]),
    ).toEqual([
      ['', ar('common.select')],
      ...['damaged', 'offSpec', 'expired', 'other'].map((code) => [
        code,
        ar(`${P}.reasonCodes.${code}`),
      ]),
    ]);
    expect(box(REASON(2)).value).toBe('');
    expect([boxAt(REASON(1)), boxAt(WORDS(2))]).toEqual([undefined, undefined]);
    const other = typedOn(creating, [[REASON(2), 'other']]);
    expect(under(other, WORDS(2))).toEqual(['slate', ar(`${E}.neededToPost`)]);
    // As long as the contract takes them, and no longer.
    expect(box(WORDS(2))).toMatchObject({ dir: 'auto', maxLength: 1000 });
    expect(box(NOTES)).toMatchObject({ dir: 'auto', maxLength: 2000 });
    expect(under(typedOn(creating, [[WORDS(2), 'لون غير مطلوب']]), WORDS(2))).toBeNull();
    typedOn(creating, [[REASON(2), 'damaged']]);
    expect(boxAt(WORDS(2))).toBeUndefined();
    // A receipt typed wrong is the answer above, and no reason beside the others.
    expect(newOf('correction', [[QTY(1), '4']])).not.toContain('<select');
  });

  it('say nothing of what is left where that is not known, never that it is 0', () => {
    const lines = DRAFT.lines.map((line) => ({ ...line, returnableQty: null }));
    const html = editing(returnDraft({ lines }), {
      left: 'unread',
      failing: [LEFT_AT],
      failure: crashed,
    });
    expect(keysOf(html)).toEqual(['gl-1', 'gl-2']);
    expect(html).not.toContain(ar(`${P}.lines.returnable`));
    expect(html).not.toMatch(/<p class="text-xs text-(?:amber|red)-/u);
  });

  it('are never refused here for an item or a warehouse retired since: the server takes goods back from both', () => {
    // Neither is told of here, and nothing of the form asks: the save goes, whatever became of them.
    for (const file of [
      'pages/SupplierReturnEditorPage.tsx',
      'components/SupplierReturnLineFields.tsx',
      'lib/supplier-return-form.ts',
    ]) {
      const source = readFileSync(join(HERE, '..', file), 'utf8');
      expect(source, file).not.toMatch(/\.active\b|isActive|retired|useWritableWarehouses/u);
    }
  });
});

describe('a form once it is open', () => {
  it('is not closed by a reading that brings nothing more: it says so over the cards kept', async () => {
    const typed = (): string => creating();
    newOf('goods', [
      [NOTES, 'مع السائق'],
      [QTY(2), '2'],
      [REASON(2), 'damaged'],
    ]);
    const html = creating({ left: NONE });
    expect(html).toContain('<form');
    // The line typed on stays, the untouched ones go, and it is said why.
    expect(keysOf(html)).toEqual(['gl-2']);
    expect(box(NOTES).value).toBe('مع السائق');
    expect(quantities()).toEqual(['2']);
    expect(html).toContain(NOTHING_LEFT);
    expect(html.indexOf(NOTHING_LEFT)).toBeLessThan(html.indexOf('data-return-line'));
    // Nothing of it goes back any more, which the save would only be told by the server.
    expect(under(html, QTY(1))).toEqual(['red', ar(`${P}.refusals.qtyNone`)]);
    await pressSave();
    expect(create).not.toHaveBeenCalled();
    // Left again, it is as it was.
    expect(keysOf(typed())).toEqual(['gl-1', 'gl-2', 'gl-3']);
  });

  it('says that nothing is left of a receipt whose cards are all untouched, and not only that none is drawn', () => {
    newOf('goods');
    const html = creating({ left: NONE });
    expect(keysOf(html)).toEqual([]);
    expect(html).toContain(NOTHING_LEFT);
    expect(html).not.toContain(ar(`${P}.noLines`));
    expect(html).not.toContain(ar(`${E}.linesHint`));
  });

  it('is not closed by one that failed: the last figures stay, said to be old, and hold no save', async () => {
    newOf('goods', [
      [QTY(3), '9'],
      [REASON(3), 'damaged'],
    ]);
    const html = creating({ failing: [LEFT_AT], failure: crashed });
    expect(keysOf(html)).toEqual(['gl-1', 'gl-2', 'gl-3']);
    expect(unreadOf(html)).toBe(ar(`${E}.returnableUnread`));
    expect(html).not.toContain(NOTHING_LEFT);
    // It is advice now, for a return may have been cancelled since: the server is asked.
    expect(under(html, QTY(3))).toEqual([
      'amber',
      ar(`${P}.lines.overReturnable`, { qty: digits(4) }),
    ]);
    readLeft.mockResolvedValue(LEFT);
    press(RETRY);
    await vi.waitFor(() => expect(readLeft).toHaveBeenCalledExactlyOnceWith('gr-1'));
    create.mockResolvedValue(DRAFT);
    await pressSave();
    expect(create).toHaveBeenCalledOnce();
    // Nor is the last reading said to have brought nothing where it brought nothing before it failed.
    afresh();
    newOf('goods', [[QTY(1), '5']]);
    expect(creating({ left: NONE, failing: [LEFT_AT], failure: crashed })).not.toContain(
      NOTHING_LEFT,
    );
  });

  it('follows a newer reading of what is left, on a draft too', () => {
    editing();
    const fewer = { ...LEFT, lines: [{ ...PAPER, returnableQty: 3 }, PENS] };
    const html = editing(DRAFT, { left: fewer });
    expect(keysOf(html)).toEqual(['gl-1', 'gl-2']);
    expect(text(cardOf(html, 'gl-1'))).toContain(ar(`${P}.lines.returnableIs`, { qty: digits(3) }));
    expect(quantities()).toEqual(['5', '3']);
  });

  it('follows the draft read again where what is left was never read, and not the draft it opened on', () => {
    const never = { left: 'unread', failing: [LEFT_AT], failure: crashed } as const;
    editing(DRAFT, never);
    // Another return of the same receipt was posted meanwhile: two are left of the five written here.
    const [paper, pens] = DRAFT.lines;
    if (paper === undefined || pens === undefined) throw new Error('the draft has two lines');
    const now = returnDraft({ version: 4, lines: [{ ...paper, returnableQty: 2 }, pens] });
    const html = editing(now, never);
    expect(text(cardOf(html, 'gl-1'))).toContain(ar(`${P}.lines.returnableIs`, { qty: digits(2) }));
    expect(under(html, QTY(1))).toEqual([
      'amber',
      ar(`${P}.lines.overReturnable`, { qty: digits(2) }),
    ]);
    expect(quantities()).toEqual(['5', '3']);
  });

  it('stays, with what was typed, once the draft is posted or cancelled: Save says why it is held', async () => {
    for (const ended of [returnPosted(), returnCancelled()]) {
      afresh();
      typedOn(editing, [[NOTES, 'يستلمها غيره']]);
      const moved = editing(ended);
      expect(moved).toContain('يستلمها غيره</textarea>');
      const status = ar(`administration.postingStatus.${ended.status}`);
      expect(alertOf(moved)).toBe(ar(`${E}.movedOn`, { status }));
      expect(moved).toMatch(apart(`${REGISTER}/sr-1`, ar(`${E}.record`)));
      // The alert is a long form away from Save, whose tooltip a phone never shows.
      expect(heldBy(moved)).toBe(ar(`${E}.notEditable`));
      expect(moved.indexOf('data-return-held')).toBeGreaterThan(moved.lastIndexOf('</ol>'));
      expect(save()).toMatchObject({ disabled: true, title: ar(`${E}.notEditable`) });
      await pressSave();
      expect(update).not.toHaveBeenCalled();
    }
    // The trail over the title names it as it is now: it took its number as it was posted.
    afresh();
    editing();
    expect(editing(returnPosted())).toContain('>SRN-2026-000001</');
    const away = editing(
      returnDraft({ version: 4, availableActions: [act('edit', CREATE, 'outOfReach')] }),
    );
    expect(alertOf(away)).toBe(ar(`${P}.reasons.outOfReach`));
    // Offered again, it is as it was.
    const again = editing();
    expect([alertOf(again), heldBy(again)]).toEqual([null, null]);
    expect(save()).toMatchObject({ disabled: false });
  });
});

describe('Save', () => {
  it('is never disabled for what is missing: it names each box, and sends nothing', async () => {
    let html = newOf('goods', [
      [LINE_NOTES(1), 'وصلت مبللة'],
      [QTY(3), '3'],
    ]);
    expect(save()).toMatchObject({ disabled: false });
    // What is not written yet is asked for once Save was pressed, and not before.
    expect([red(html), under(html, QTY(1))]).toEqual([0, null]);
    await pressSave();
    html = creating();
    expect(create).not.toHaveBeenCalled();
    for (const name of [QTY(1), REASON(1), REASON(3)]) expect(missing(html)).toContain(name);
    expect(red(html)).toBe(3);
    expect(under(html, QTY(1))).toEqual(['red', ar(`${P}.errors.qty`)]);
    // Nothing is asked of a line nobody typed on.
    expect(missing(html)).not.toContain(QTY(2));
    // A correction has one reason for all of them, and asks for none.
    choose('correction');
    expect(missing(creating())).not.toContain(REASON(3));
  });

  it('is held by a quantity that is wrong, which is said as it is typed, with what is left', async () => {
    for (const [typed, words] of [
      ['0', ar(`${P}.errors.qty`)],
      ['1000001', ar(`${P}.errors.qty`)],
      ['51', ar(`${P}.refusals.qtyTooLarge`, { qty: digits(50) })],
    ] as const) {
      afresh();
      const html = newOf('correction', [[QTY(1), typed]]);
      expect(under(html, QTY(1)), typed).toEqual(['red', words]);
      await pressSave();
      expect(create, typed).not.toHaveBeenCalled();
      expect(missing(creating()), typed).toContain(QTY(1));
    }
  });

  it('sends the lines something was typed on, says so and opens the draft’s record', async () => {
    create.mockResolvedValue(DRAFT);
    newOf('goods', [
      [NOTES, ' مع السائق '],
      [QTY(2), '2'],
      [REASON(2), 'other'],
      [WORDS(2), 'لون غير مطلوب'],
      [LINE_NOTES(2), 'في كرتونة'],
      [QTY(3), '4'],
      [REASON(3), 'other'],
      [WORDS(3), 'ناقص'],
      [REASON(3), 'expired'],
    ]);
    await pressSave();
    expect(create).toHaveBeenCalledExactlyOnceWith({
      goodsReceiptId: 'gr-1',
      notes: 'مع السائق',
      lines: [
        {
          grnLineId: 'gl-2',
          qty: 2,
          reasonCode: 'other',
          reason: 'لون غير مطلوب',
          notes: 'في كرتونة',
        },
        // The words of «أخرى» stay behind once it is not the reason.
        { grnLineId: 'gl-3', qty: 4, reasonCode: 'expired' },
      ],
    });
    expect(success).toHaveBeenCalledExactlyOnceWith(ar('administration.rfqs.created'));
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith(`${REGISTER}/sr-1`);
  });

  it('sends a correction as one on every line, whatever reason its cards keep out of sight', async () => {
    create.mockResolvedValue(CORRECTION);
    newOf('goods', [
      [QTY(1), '5'],
      [REASON(1), 'other'],
      [WORDS(1), 'لون غير مطلوب'],
      [QTY(2), '2'],
    ]);
    choose('correction');
    creating();
    await pressSave();
    expect(create.mock.lastCall?.[0].lines).toEqual([
      { grnLineId: 'gl-1', qty: 5, reasonCode: 'entryError' },
      { grnLineId: 'gl-2', qty: 2, reasonCode: 'entryError' },
    ]);
  });

  it('takes a return with no line yet, once it is known which of the two it is', async () => {
    create.mockResolvedValue(EMPTY);
    newOf('goods');
    await pressSave();
    expect(create).toHaveBeenCalledExactlyOnceWith({ goodsReceiptId: 'gr-1', lines: [] });
  });

  it('sends of a stored draft what changed alone, with its version, and never its receipt', async () => {
    update.mockResolvedValue(DRAFT);
    typedOn(editing, [[NOTES, '']]);
    await pressSave();
    expect(update).toHaveBeenLastCalledWith('sr-1', { version: 2, notes: null });
    expect(success).toHaveBeenLastCalledWith(ar(`${P}.updated`));
    expect(page.navigate).toHaveBeenLastCalledWith(`${REGISTER}/sr-1`);
    afresh();
    typedOn(editing, [[QTY(1), '6']]);
    await pressSave();
    expect(update).toHaveBeenLastCalledWith('sr-1', {
      version: 2,
      lines: [
        { grnLineId: 'gl-1', qty: 6, reasonCode: 'damaged' },
        { grnLineId: 'gl-2', qty: 3, reasonCode: 'offSpec', notes: 'في كرتونة واحدة' },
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
    choose('correction');
    editing();
    choose('goods');
    editing();
    await pressSave();
    expect(update).not.toHaveBeenCalled();
    expect(success).not.toHaveBeenCalled();
    expect(page.navigate.mock.calls).toEqual([[`${REGISTER}/sr-1`], [`${REGISTER}/sr-1`]]);
  });

  it('is not held for a line of an older day by whoever mends the notes alone', async () => {
    update.mockResolvedValue(DRAFT);
    const fewer = { ...LEFT, lines: [{ ...PAPER, returnableQty: 3 }, PENS] };
    const drawn = (): string => editing(DRAFT, { left: fewer });
    const html = typedOn(drawn, [[NOTES, 'يستلمها غيره']]);
    // It is said all the same, as advice.
    expect(under(html, QTY(1))).toEqual([
      'amber',
      ar(`${P}.lines.overReturnable`, { qty: digits(3) }),
    ]);
    await pressSave();
    expect(update).toHaveBeenLastCalledWith('sr-1', { version: 2, notes: 'يستلمها غيره' });
    // Once its lines go too, each of them is judged.
    update.mockClear();
    afresh();
    const lines = typedOn(drawn, [[LINE_NOTES(2), 'على الرف العلوي']]);
    expect(under(lines, QTY(1))).toEqual([
      'red',
      ar(`${P}.refusals.qtyTooLarge`, { qty: digits(3) }),
    ]);
    await pressSave();
    expect(update).not.toHaveBeenCalled();
  });

  it('sends one alone of two presses, however soon the second comes', async () => {
    let taken: (supplierReturn: Detail) => void = () => undefined;
    create.mockImplementation(() => new Promise((resolve) => (taken = resolve)));
    newOf('correction', [[QTY(1), '5']]);
    // Both of the same drawing: the button is not drawn as busy yet.
    page.submit?.();
    page.submit?.();
    await vi.waitFor(() => expect(create).toHaveBeenCalled());
    page.submit?.();
    taken(DRAFT);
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
    newOf('goods');
    await pressSave();
    await pressSave();
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('says no more what the last one was refused for while the next is out', async () => {
    create.mockRejectedValueOnce(forbidden);
    newOf('goods');
    await pressSave();
    expect(alertOf(creating())).toBe(errorMessage(forbidden, 'ar'));
    create.mockImplementation(() => new Promise(() => undefined));
    await pressSave();
    expect(create).toHaveBeenCalledTimes(2);
    expect(alertOf(creating())).toBeNull();
  });

  it('answered with no body is out of the reader’s reach now: they are told, and go to the home', async () => {
    const gone = ar(`${P}.outcomes.gone`);
    create.mockResolvedValue(undefined);
    newOf('goods');
    await pressSave();
    expect(success).toHaveBeenLastCalledWith(ar('administration.rfqs.created'), gone);
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith('/administration');
    afresh();
    page.navigate.mockClear();
    update.mockResolvedValue(undefined);
    typedOn(editing, [[NOTES, 'يستلمها غيره']]);
    await pressSave();
    expect(success).toHaveBeenLastCalledWith(ar(`${P}.updated`), gone);
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith('/administration');
  });
});

/** Only seven of what was sent at `line` is left to return. */
const overBy = (line: number, left = '7'): ApiError =>
  refusedBy([{ field: `lines.${String(line)}.qty`, code: 'qtyTooLarge', message: left }]);
const onItem = (item: string, words: string): string =>
  ar('administration.rfqs.refusals.onItem', { item: isolatedLabel(item), words });

describe('a save answered after the reader left', () => {
  const toastOf = (title: string, act: string): string =>
    ar(`${REQUEST}.refusals.${title}`, { act: ar(act) });
  /** A draft has no number, so it goes by its receipt's. */
  const OF = `${isolatedLabel('GRN-2026-000001')}: `;
  const newPens = (): string =>
    newOf('goods', [
      [QTY(2), '8'],
      [REASON(2), 'damaged'],
    ]);
  const morePens = (): string => typedOn(editing, [[QTY(2), '8']]);

  it('says that it was taken, and takes them nowhere', async () => {
    let taken: (supplierReturn: Detail) => void = () => undefined;
    for (const [typed, out] of [
      [newPens, create],
      [morePens, update],
    ] as const) {
      afresh();
      success.mockClear();
      out.mockImplementation(() => new Promise((resolve) => (taken = resolve)));
      typed();
      page.submit?.();
      await vi.waitFor(() => expect(out).toHaveBeenCalled());
      page.here.current = false;
      taken(DRAFT);
      await settled();
      expect(success).toHaveBeenCalledOnce();
    }
    expect(page.navigate).not.toHaveBeenCalled();
  });

  it('says why it was refused, by its receipt and its item, or where an unanswered one may be', async () => {
    const over = onItem(PENS.itemName.ar, ar(`${P}.refusals.qtyTooLarge`, { qty: digits(7) }));
    const unconfirmed = ar(`${REQUEST}.refusals.unconfirmed`);
    const moved = ar(`${REQUEST}.refusals.movedBefore`);
    const [fresh, stored] = [`${E}.newTitle`, `${P}.acts.edit`];
    for (const [typed, draw, out, error, title, by, said] of [
      [newPens, creating, create, overBy(0), 'notDoneTitle', fresh, over],
      [newPens, creating, create, crashed, 'unconfirmedTitle', fresh, ar(`${E}.recordUnknown`)],
      [morePens, editing, update, overBy(1), 'notDoneTitle', stored, over],
      [morePens, editing, update, crashed, 'unconfirmedTitle', stored, unconfirmed],
      [morePens, editing, update, stale, 'notDoneTitle', stored, moved],
    ] as const) {
      afresh();
      out.mockReset().mockRejectedValue(error);
      typed();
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
    morePens();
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
  it('finds its line by what was sent, not by the card with that number, until the quantity changes', async () => {
    const OVER = ar(`${P}.refusals.qtyTooLarge`, { qty: digits(7) });
    // The paper's card is left empty, so the pens' line was the first that was sent.
    create.mockRejectedValue(overBy(0));
    newOf('correction', [[QTY(2), '8']]);
    // The boxes stay open while it is out: a card above it is typed on before the answer comes.
    page.submit?.();
    type(QTY(1), '4');
    await settled();
    const html = creating();
    expect(under(html, QTY(2))).toEqual(['red', OVER]);
    expect(under(html, QTY(1))).toBeNull();
    // Above it goes by its item, for its number there is not its card's.
    expect(alertOf(html)).toBe(onItem(PENS.itemName.ar, OVER));
    const answered = typedOn(creating, [[QTY(2), '7']]);
    expect([alertOf(answered), under(answered, QTY(2))]).toEqual([null, null]);
    expect(page.navigate).not.toHaveBeenCalled();
  });

  it('of several lines says above what still stands alone, once one of them was answered', async () => {
    const over = (left: number): string => ar(`${P}.refusals.qtyTooLarge`, { qty: digits(left) });
    const [paper, pens] = [onItem(PAPER.itemName.ar, over(3)), onItem(PENS.itemName.ar, over(7))];
    create.mockRejectedValue(
      refusedBy([
        { field: 'lines.0.qty', code: 'qtyTooLarge', message: '3' },
        { field: 'lines.1.qty', code: 'qtyTooLarge', message: '7' },
      ]),
    );
    newOf('correction', [
      [QTY(1), '4'],
      [QTY(2), '8'],
    ]);
    await pressSave();
    expect(alertOf(creating())).toBe(`${paper}\n${pens}`);
    const answered = typedOn(creating, [[QTY(1), '3']]);
    expect(alertOf(answered)).toBe(pens);
    expect([under(answered, QTY(1)), under(answered, QTY(2))]).toEqual([null, ['red', over(7)]]);
  });

  it('says that nothing is left of a line in words of its own, and never that only 0 is', async () => {
    create.mockRejectedValue(overBy(0, '0'));
    newOf('correction', [[QTY(2), '8']]);
    await pressSave();
    const none = 'لم يبقَ من هذا البند ما يُرجَع.';
    expect(under(creating(), QTY(2))).toEqual(['red', none]);
    expect(alertOf(creating())).toBe(onItem(PENS.itemName.ar, none));
  });

  it('of the line itself is said on its card until that is emptied', async () => {
    update.mockRejectedValueOnce(refusedBy([{ field: 'lines.1.grnLineId', code: 'unknownLine' }]));
    typedOn(editing, [[QTY(2), '8']]);
    await pressSave();
    const html = editing();
    const unknown = ar(`${P}.refusals.unknownLine`);
    expect([saidOf(html, 'gl-1'), saidOf(html, 'gl-2')]).toEqual([null, unknown]);
    expect(alertOf(html)).toBe(onItem(PENS.itemName.ar, unknown));
    const emptied = typedOn(editing, [
      [QTY(2), ''],
      [LINE_NOTES(2), ''],
    ]);
    expect([alertOf(emptied), saidOf(emptied, 'gl-2')]).toEqual([null, null]);
  });

  it('for both kinds on one return is said once, at the question that sets it', async () => {
    const mixed = refusedBy(
      [0, 1].map((line) => ({ field: `lines.${String(line)}.reasonCode`, code: 'mixed' })),
    );
    create.mockRejectedValue(mixed);
    newOf('correction', [
      [QTY(1), '4'],
      [QTY(2), '2'],
    ]);
    await pressSave();
    const html = creating();
    const words = ar(`${P}.refusals.mixed`);
    expect(alertOf(html)).toBe(words);
    // Above the form, and beside the question; on neither card.
    expect(times(html, words)).toBe(2);
    const question = html.slice(html.indexOf('role="radiogroup"'), html.indexOf(`id="${NOTES}"`));
    expect(question).toContain(words);
    expect([saidOf(html, 'gl-1'), saidOf(html, 'gl-2')]).toEqual([null, null]);
  });

  it('of the receipt is said above alone, and anything else in its code’s own words', async () => {
    const missingReceipt = new ApiError(ErrorCodes.NOT_FOUND, 'x', 404);
    for (const [error, words] of [
      [notPosted, ar(`${P}.refusals.notPosted`)],
      [forbidden, errorMessage(forbidden, 'ar')],
      [missingReceipt, errorMessage(missingReceipt, 'ar')],
    ] as const) {
      afresh();
      create.mockReset().mockRejectedValue(error);
      newOf('correction', [[QTY(2), '2']]);
      await pressSave();
      const html = creating();
      expect(alertOf(html)).toBe(words);
      expect(times(html, words)).toBe(1);
      expect(quantities()).toEqual(['', '2', '']);
      expect(save()).toMatchObject({ disabled: false });
    }
  });

  it('stands over a note that goes with a newer reading, which would take it out of view', async () => {
    create.mockRejectedValue(forbidden);
    newOf('goods');
    await pressSave();
    const html = creating({ failing: [LEFT_AT], failure: crashed });
    expect(alertOf(html)).not.toBeNull();
    expect(html.indexOf('data-administration-refusal')).toBeLessThan(
      html.indexOf('data-return-unread'),
    );
    expect(html.indexOf('data-return-unread')).toBeLessThan(html.indexOf('<h3'));
  });
});

describe('a save that no answer came to', () => {
  /** This receipt's draft returns, whatever the register last remembered. */
  const DRAFTS = apart(`${REGISTER}?status=draft&goodsReceiptId=gr-1`, ar(`${E}.drafts`));

  it('may have written a new draft: it says so, with the way to the receipt’s drafts, and stays open', async () => {
    create.mockRejectedValueOnce(crashed);
    newOf('correction', [[QTY(2), '2']]);
    await pressSave();
    const html = creating();
    expect(alertOf(html)).toBe(ar(`${E}.recordUnknown`));
    expect(html).toMatch(DRAFTS);
    expect(quantities()).toEqual(['', '2', '']);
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
    typedOn(editing, [[NOTES, 'يستلمها غيره']]);
    await pressSave();
    expect(editing()).not.toMatch(DRAFTS);
    typedOn(editing, [[NOTES, DRAFT.notes ?? '']]);
    const landed: Detail = { ...DRAFT, version: 3, notes: 'يستلمها غيره' };
    read.mockResolvedValue(landed);
    await pressSave();
    expect(update).toHaveBeenLastCalledWith('sr-1', { version: 2 });
    await vi.waitFor(() => expect(alertOf(editing(landed))).toBe(ar(`${E}.stale`)));
    // What was put back here is a change from what landed.
    expect(box(NOTES).value).toBe(DRAFT.notes);
    expect(page.navigate).not.toHaveBeenCalled();
    update.mockResolvedValue(landed);
    await pressSave();
    expect(update).toHaveBeenLastCalledWith('sr-1', { version: 3, notes: DRAFT.notes });
  });

  it('is not one that was refused: all put back since, nothing is sent', async () => {
    update.mockRejectedValueOnce(forbidden);
    typedOn(editing, [[NOTES, 'يستلمها غيره']]);
    await pressSave();
    typedOn(editing, [[NOTES, DRAFT.notes ?? '']]);
    await pressSave();
    expect(update).toHaveBeenCalledOnce();
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith(`${REGISTER}/sr-1`);
  });

  it('may be the one that landed though another came after it: what was put back since is kept', async () => {
    update
      .mockRejectedValueOnce(crashed)
      .mockRejectedValueOnce(crashed)
      .mockRejectedValueOnce(stale);
    for (const notes of ['الأولى', 'الثانية']) {
      typedOn(editing, [[NOTES, notes]]);
      await pressSave();
    }
    typedOn(editing, [[NOTES, DRAFT.notes ?? '']]);
    const landed: Detail = { ...DRAFT, version: 3, notes: 'الأولى' };
    read.mockResolvedValue(landed);
    await pressSave();
    await vi.waitFor(() => expect(alertOf(editing(landed))).toBe(ar(`${E}.stale`)));
    expect(box(NOTES).value).toBe(DRAFT.notes);
  });

  it('is over once the form was laid over what landed: a Save that changes nothing sends nothing again', async () => {
    update.mockRejectedValueOnce(crashed).mockRejectedValueOnce(stale);
    typedOn(editing, [[NOTES, 'يستلمها غيره']]);
    await pressSave();
    editing();
    const landed: Detail = { ...DRAFT, version: 3, notes: 'يستلمها غيره' };
    read.mockResolvedValue(landed);
    await pressSave();
    await vi.waitFor(() => expect(alertOf(editing(landed))).toBe(ar(`${E}.stale`)));
    expect(box(NOTES).value).toBe('يستلمها غيره');
    await pressSave();
    expect(update).toHaveBeenCalledTimes(2);
    expect(page.navigate).toHaveBeenLastCalledWith(`${REGISTER}/sr-1`);
  });
});

describe('a save judged against a draft that has moved on', () => {
  /** Someone else counted the paper again, wrote a note and put the toner in. */
  const NEWER: Detail = {
    ...DRAFT,
    version: 5,
    notes: 'راجعه المشرف',
    lines: [
      returnLine({ qty: 6 }),
      DRAFT.lines[1]!,
      returnLine({
        lineId: 'rl-3',
        grnLineId: 'gl-3',
        itemId: 'i-3',
        itemCode: TONER.itemCode,
        itemName: TONER.itemName,
        unitName: null,
        qty: 1,
        reasonCode: 'expired',
        returnableQty: 4,
      }),
    ],
  };
  /** The second line's quantity typed and saved, the save refused as stale. */
  const refusedAsStale = (): void => {
    update.mockRejectedValueOnce(stale);
    typedOn(editing, [[QTY(2), '8']]);
    page.submit?.();
  };

  it('puts both sides’ changes on the page, and the next Save carries them at the new version', async () => {
    read.mockResolvedValue(NEWER);
    refusedAsStale();
    await vi.waitFor(() => expect(alertOf(editing())).toBe(ar(`${E}.stale`)));
    const html = editing(NEWER);
    expect(html).toContain('راجعه المشرف</textarea>');
    expect(quantities()).toEqual(['6', '8', '1']);
    update.mockResolvedValue(NEWER);
    await pressSave();
    expect(read).toHaveBeenCalledOnce();
    const [id, { lines, ...rest }] = update.mock.lastCall ?? ['', { version: 0 }];
    expect([id, rest]).toEqual(['sr-1', { version: 5 }]);
    expect(lines?.map(({ grnLineId, qty }) => [grnLineId, qty])).toEqual([
      ['gl-1', 6],
      ['gl-2', 8],
      ['gl-3', 1],
    ]);
  });

  it('is judged by the draft it was opened on, however the draft was read since: their save stands', async () => {
    typedOn(editing, [[QTY(2), '8']]);
    // Their save is on the page by the live signal before this one is pressed.
    editing(NEWER);
    update.mockRejectedValueOnce(stale);
    read.mockResolvedValue(NEWER);
    await pressSave();
    expect(update.mock.lastCall?.[1].version).toBe(2);
    await vi.waitFor(() => expect(alertOf(editing(NEWER))).toBe(ar(`${E}.stale`)));
    expect(quantities()).toEqual(['6', '8', '1']);
  });

  it('is one kind after the merge, whichever side changed it: never both on one return', async () => {
    // They turned it into a correction; here a quantity was changed.
    const corrected: Detail = {
      ...DRAFT,
      version: 5,
      lines: DRAFT.lines.map((line) => ({ ...line, reasonCode: 'entryError', reason: null })),
    };
    read.mockResolvedValue(corrected);
    refusedAsStale();
    await vi.waitFor(() => expect(alertOf(editing(corrected))).toBe(ar(`${E}.stale`)));
    expect(answer()).toBe('correction');
    update.mockResolvedValue(corrected);
    await pressSave();
    expect(update.mock.lastCall?.[1].lines?.map(({ reasonCode }) => reasonCode)).toEqual([
      'entryError',
      'entryError',
    ]);
  });

  it('says nothing until the re-read has answered, and keeps what was typed while it was out', async () => {
    let taken: (supplierReturn: Detail) => void = () => undefined;
    read.mockImplementation(() => new Promise((resolve) => (taken = resolve)));
    refusedAsStale();
    await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
    expect(alertOf(editing())).toBeNull();
    expect(save()).toMatchObject({ loading: true });
    typedOn(editing, [[LINE_NOTES(1), 'على الرف العلوي']]);
    taken(NEWER);
    await settled();
    expect(alertOf(editing(NEWER))).toBe(ar(`${E}.stale`));
    expect(box(LINE_NOTES(1)).value).toBe('على الرف العلوي');
    expect(save()).toMatchObject({ loading: false });
  });

  it('changes nothing when the re-read fails, says so once, and merges on its retry', async () => {
    read.mockRejectedValueOnce(crashed);
    refusedAsStale();
    await vi.waitFor(() => expect(alertOf(editing())).toBe(ar(`${E}.staleUnread`)));
    // The alert's own retry stands for it: the page's box does not say it again.
    const html = editing(DRAFT, { failing: [DRAFT_AT] });
    expect(unreadOf(html)).toBeNull();
    expect(quantities()).toEqual(['5', '8', '']);
    let taken: (supplierReturn: Detail) => void = () => undefined;
    read.mockImplementation(() => new Promise((resolve) => (taken = resolve)));
    press(RETRY);
    editing();
    // Held while it reads, so a second press asks nothing more.
    expect(page.buttons.find((props) => named(props, RETRY))).toMatchObject({ loading: true });
    taken(NEWER);
    await vi.waitFor(() => expect(alertOf(editing())).toBe(ar(`${E}.stale`)));
    editing(NEWER);
    expect(quantities()).toEqual(['6', '8', '1']);
  });

  it('offers that retry no more once another save was refused for something else', async () => {
    read.mockRejectedValueOnce(crashed);
    refusedAsStale();
    await vi.waitFor(() => expect(alertOf(editing())).toBe(ar(`${E}.staleUnread`)));
    update.mockRejectedValueOnce(forbidden);
    await pressSave();
    expect(alertOf(editing())).toBe(errorMessage(forbidden, 'ar'));
    expect(page.buttons.some((props) => named(props, RETRY))).toBe(false);
  });

  it('merges on that retry by the draft it was opened on, though the page has read their save since', async () => {
    read.mockRejectedValueOnce(crashed);
    refusedAsStale();
    await vi.waitFor(() => expect(alertOf(editing(NEWER))).toBe(ar(`${E}.staleUnread`)));
    read.mockResolvedValue(NEWER);
    press(RETRY);
    await vi.waitFor(() => expect(alertOf(editing(NEWER))).toBe(ar(`${E}.stale`)));
    expect(quantities()).toEqual(['6', '8', '1']);
  });

  it('keeps what was typed when the draft was posted elsewhere, and names what it became', async () => {
    read.mockResolvedValue(returnPosted());
    refusedAsStale();
    const moved = ar(`${E}.movedOn`, { status: ar('administration.postingStatus.posted') });
    await vi.waitFor(() => expect(alertOf(editing())).toBe(moved));
    expect(quantities()).toEqual(['5', '8', '']);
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
