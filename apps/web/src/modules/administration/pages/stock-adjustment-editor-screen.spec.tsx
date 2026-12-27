// A stock adjustment's editor, proven against what it renders (P5 plan §9.4; P5.W1c): one form for a new
// adjustment and a stored draft, and none where the server offers no edit; the store chosen once, its
// lines kept when it changes; a line whose kind comes first and decides its reasons; what is on hand said
// as far as it is known, and too much of it only marked; what is missing named box by box; a refusal
// beside what it names, wherever that line stands by then, until the reader has answered it; and a save
// that no answer came to, or that met a newer draft, never losing what was typed.
//
// The suite runs in node with no DOM, so nothing is pressed in a page. The states of the page's own
// components are kept in `page.held` from one drawing to the next, each known by the component that asks
// for it, which the call's own stack names; and the form, its boxes, buttons and pickers are watched. So a
// case runs what a press would run, and draws the page again over what it left. Only what needs a real
// element is pinned on the source: where the focus goes, and what is scrolled to.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type * as ButtonModule from '../../../shared/ui/Button';
import type * as FormModule from '../../../shared/ui/form';
import type * as StockQueriesModule from '../api/stock-queries';
import {
  ADMINISTRATION_STOCK_ADJUSTMENT_KINDS,
  ADMINISTRATION_STOCK_ADJUSTMENT_REASONS,
  ErrorCodes,
  type AdministrationItemDto,
  type AdministrationStockAdjustmentDetailDto,
  type AdministrationStockAdjustmentLineDto,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatNumber } from '../../../shared/lib/format';
import { toast } from '../../../shared/ui/toast/toast-store';
import {
  stockAdjustmentKey,
  stockBalanceListKey,
  writableWarehousesKey,
} from '../api/administration-keys';
import * as adjustmentsApi from '../api/stock-adjustments-api';
import { itemPickerLabel } from '../components/ItemPicker';
import { isolatedLabel } from '../components/PurchaseRequestAttachments';
import { type OrderStore } from '../lib/purchase-order-form';
import { act } from '../purchase-request-fixtures';
import { ar, item, pageOf, renderScreen, text } from '../screen-fixtures';
import {
  STORE,
  adjustmentDetail,
  adjustmentDraft,
  adjustmentPending,
  adjustmentReturned,
  balanceRow,
  lineIn,
  lineOut,
  lineWriteOff,
  writableStore,
} from '../stock-fixtures';
import { StockAdjustmentEditorPage } from './StockAdjustmentEditorPage';

type Detail = AdministrationStockAdjustmentDetailDto;
type Line = AdministrationStockAdjustmentLineDto;
/** What a box, a button or a picker of the page was drawn with. */
type Drawn = Record<string, unknown>;
const page = vi.hoisted(() => ({
  navigate: vi.fn(),
  held: {} as Record<string, unknown[]>,
  asked: {} as Record<string, number>,
  submit: null as (() => void) | null,
  boxes: [] as Drawn[],
  buttons: [] as Drawn[],
  stores: [] as Drawn[],
  items: [] as Drawn[],
  /** What the stock was asked for: the store, the items, and whether it may be. */
  onHand: [] as unknown[],
  added: { current: 0 },
  here: { current: true },
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  const KEPT = ['StoredAdjustment', 'EditorForm', 'useRequiredFields'];
  return {
    ...actual,
    // Two of the page's refs are kept from drawing to drawing here: the count of the lines added, and
    // whether the reader is on the page still.
    useRef: (initial: unknown) =>
      initial === 0 ? page.added : initial === true ? page.here : actual.useRef(initial),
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
    Select: watched(actual.Select),
    Textarea: watched(actual.Textarea),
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
vi.mock('../components/WarehousePicker', async (importOriginal) => {
  const actual = await importOriginal<{ WarehousePicker: (props: never) => unknown }>();
  return {
    ...actual,
    WarehousePicker: (props: Drawn) => {
      page.stores.push(props);
      return actual.WarehousePicker(props as never);
    },
  };
});
vi.mock('../components/ItemPicker', async (importOriginal) => {
  const actual = await importOriginal<{ ItemPicker: (props: never) => unknown }>();
  return {
    ...actual,
    ItemPicker: (props: Drawn) => {
      page.items.push(props);
      return actual.ItemPicker(props as never);
    },
  };
});
vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useNavigate: () => page.navigate,
}));
vi.mock('../api/stock-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof StockQueriesModule>();
  return {
    ...actual,
    useStockOnHand: (...asked: Parameters<typeof actual.useStockOnHand>) => {
      page.onHand = asked;
      return actual.useStockOnHand(...asked);
    },
  };
});
vi.mock('../api/stock-adjustments-api', async (importOriginal) => ({
  ...(await importOriginal<typeof adjustmentsApi>()),
  getStockAdjustment: vi.fn(),
  createStockAdjustment: vi.fn(),
  updateStockAdjustment: vi.fn(),
}));

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'StockAdjustmentEditorPage.tsx'), 'utf8');

const P = 'administration.stockAdjustments';
const E = `${P}.editor`;
const REQUEST = 'administration.purchaseRequests';
const REGISTER = '/administration/stock-adjustments';
const VIEW = 'administrationStockAdjustment.view';
const CREATE = 'administrationStockAdjustment.create';
const STOCK = 'administrationStock.view';
const HOLDS = [VIEW, CREATE, STOCK];

const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
const read = vi.mocked(adjustmentsApi.getStockAdjustment);
const create = vi.mocked(adjustmentsApi.createStockAdjustment);
const update = vi.mocked(adjustmentsApi.updateStockAdjustment);

beforeEach(() => {
  page.held = {};
  page.added.current = 0;
  page.here.current = true;
  vi.resetAllMocks();
  success.mockImplementation(() => 'toast');
  failed.mockImplementation(() => 'toast');
});

type Seed = readonly (readonly [readonly unknown[], unknown])[];
interface Read {
  keys?: readonly string[];
  seed?: Seed;
  failing?: readonly (readonly unknown[])[];
  failure?: Error;
}
const start = (): void => {
  page.asked = {};
  page.boxes = [];
  page.buttons = [];
  page.stores = [];
  page.items = [];
};
/** The page of a new adjustment. */
const creating = ({ keys = HOLDS, ...read }: Read = {}): string => {
  start();
  return renderScreen({
    element: <StockAdjustmentEditorPage />,
    route: `${REGISTER}/new`,
    path: `${REGISTER}/new`,
    keys,
    ...read,
  });
};
const DRAFT = adjustmentDraft();
const AT = stockAdjustmentKey('adj-1');
/** The page of the stored draft, or of nothing read yet. */
const editing = (
  adjustment: Detail | null = DRAFT,
  { keys = HOLDS, seed = [], ...read }: Read = {},
): string => {
  start();
  return renderScreen({
    element: <StockAdjustmentEditorPage />,
    route: `${REGISTER}/:id/edit`,
    path: `${REGISTER}/adj-1/edit`,
    keys,
    seed: [...(adjustment === null ? [] : [[AT, adjustment] as const]), ...seed],
    ...read,
  });
};

const digits = (n: number): string => formatNumber(n, 'ar');
/** The name of one of a line's own boxes. */
const boxOf = (n: number, label: string): string =>
  ar('administration.rfqs.quotations.lines.box', {
    n: digits(n),
    label: ar(`${P}.lines.${label}`),
  });
const KIND = (n: number): string => boxOf(n, 'kind');
const REASON = (n: number): string => boxOf(n, 'reasonCode');
const WORDS = (n: number): string => boxOf(n, 'reason');
const ITEM = (n: number): string => ar(`${REQUEST}.editor.lineItem`, { n: digits(n) });
const QTY = (n: number): string => ar(`${REQUEST}.editor.lineQty`, { n: digits(n) });
const NOTES = (n: number): string => ar(`${REQUEST}.editor.lineNotes`, { n: digits(n) });
const REMOVE = (n: number): string => ar(`${REQUEST}.editor.removeLine`, { n: digits(n) });
const ADD = ar(`${REQUEST}.editor.addLine`);
const RETRY = ar('common.retry');

const named = (props: Drawn, name: string): boolean =>
  [props.id, props['aria-label'], props.children].includes(name);
const box = (name: string): Drawn => {
  const found = page.boxes.find((props) => named(props, name));
  if (found === undefined) throw new Error(`no box «${name}»`);
  return found;
};
/** Types or chooses `value` in the box of this id or name, as the last drawing drew it. */
const type = (name: string, value: string): void =>
  (box(name).onChange as (event: unknown) => void)({ target: { value } });
const press = (name: string): void => {
  const found = page.buttons.find((props) => named(props, name));
  if (found === undefined) throw new Error(`no button «${name}»`);
  (found.onClick as () => void)();
};
const save = (): Drawn | undefined => page.buttons.find((props) => props.type === 'submit');
const pickStore = (store: OrderStore | null): void =>
  (page.stores[0]?.onChange as (store: OrderStore | null) => void)(store);
const itemBox = (n: number): Drawn => {
  const found = page.items.find((props) => props.searchLabel === ITEM(n));
  if (found === undefined) throw new Error(`no item box on line ${String(n)}`);
  return found;
};
const pickItem = (n: number, picked: AdministrationItemDto): void =>
  (itemBox(n).onChange as (id: string, label: string, item: AdministrationItemDto) => void)(
    picked.id,
    picked.code,
    picked,
  );
/** Lets every answer already given reach the page. */
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
const pressSave = async (): Promise<void> => {
  page.submit?.();
  await settled();
};

const keysOf = (html: string): string[] =>
  [...html.matchAll(/data-adjustment-line="([^"]*)"/gu)].map((m) => m[1] ?? '');
/** One line's markup, by its key. */
const cardOf = (html: string, key: string): string =>
  html
    .split('data-adjustment-line="')
    .find((card) => card.startsWith(`${key}"`))
    ?.split('</ol>')[0] ?? '';
/** What is said under a line's quantity, and whether as advice, as a refusal or as a hint. */
const underQty = (html: string, n: number): [tone: string, words: string] | null => {
  const after = html.split(`aria-label="${QTY(n)}"`)[1] ?? '';
  const said =
    /^[^>]*>\s*<p(?: [a-z-]+="true")? class="text-xs text-(\w+)-[^"]*">([^<]*)<\/p>/u.exec(after);
  return said === null ? null : [said[1] ?? '', said[2] ?? ''];
};
const alertOf = (html: string): string | null =>
  /data-administration-refusal="" class="[^"]*"><p[^>]*>([^<]*)<\/p>/u.exec(html)?.[1] ?? null;
const unreadOf = (html: string): string | null =>
  /data-adjustment-unread="" class="[^"]*"><p[^>]*>([^<]*)<\/p>/u.exec(html)?.[1] ?? null;
/** What stands over a Save that cannot be pressed. */
const heldBy = (html: string): string | null =>
  /data-adjustment-held="">([^<]*)<\/p>/u.exec(html)?.[1] ?? null;
/** The list of what stopped the save. */
const missing = (html: string): string =>
  text(/data-missing-fields="true"[^>]*>([\s\S]*?)<\/div>/u.exec(html)?.[1] ?? '');
/** How many boxes of the markup are marked as asked for. */
const red = (html: string): number => html.split('data-field-missing="true"').length - 1;
const times = (html: string, words: string): number => html.split(words).length - 1;

const refusedBy = (
  details: { field: string; code: string }[],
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

const ALEX: OrderStore = {
  warehouseId: 'w-2',
  code: 'ALX-01',
  name: { ar: 'مخزن الإسكندرية', en: 'Alexandria store' },
  branchName: { ar: 'فرع الإسكندرية', en: 'Alexandria branch' },
};
const PENS = item({
  id: 'i-2',
  code: 'ITM-00002',
  name: { ar: 'أقلام جاف', en: 'Ballpoint pens' },
  unitName: { ar: 'علبة', en: 'Box' },
});
const TONER = item({ id: 'i-3', code: 'ITM-00003', unitName: { ar: 'قطعة', en: 'Piece' } });

const balanceKey = (itemId: string, warehouseId = STORE.warehouseId): readonly unknown[] =>
  stockBalanceListKey({ warehouseId, itemId, page: 1, pageSize: 1 });
/** What the stock answers of an item in a store: a row, or none. */
const holding = (itemId: string, onHandQty: number | null, warehouseId?: string): Seed[number] => [
  balanceKey(itemId, warehouseId),
  pageOf(onHandQty === null ? [] : [balanceRow({ itemId, onHandQty })]),
];

interface Typed {
  kind: string;
  item: AdministrationItemDto;
  qty: string;
  reasonCode: string;
}
const OUT: Typed = { kind: 'adjustmentOut', item: PENS, qty: '2', reasonCode: 'issuedOnPaper' };
/** Adds a line to the new adjustment and fills what is given of it, drawing the page again each time. */
const addLine = (n: number, typed: Partial<Typed> = OUT, read: Read = {}): string => {
  press(ADD);
  creating(read);
  if (typed.kind !== undefined) type(KIND(n), typed.kind);
  if (typed.item !== undefined) pickItem(n, typed.item);
  if (typed.qty !== undefined) type(QTY(n), typed.qty);
  creating(read);
  if (typed.reasonCode !== undefined) type(REASON(n), typed.reasonCode);
  return creating(read);
};
/** A new adjustment of the main store, with these lines on it. */
const written = (lines: readonly Partial<Typed>[] = [OUT], read: Read = {}): string => {
  creating(read);
  pickStore(STORE);
  let html = creating(read);
  lines.forEach((typed, index) => {
    html = addLine(index + 1, typed, read);
  });
  return html;
};

describe('the page', () => {
  it('is titled for what it does, under the module and the register', () => {
    const last = (html: string): string | undefined =>
      /<span[^>]*>([^<]*)<\/span>\s*<\/li>\s*<\/ol>/u.exec(html)?.[1];
    const fresh = creating();
    expect(fresh).toMatch(new RegExp(`<h1[^>]*>${ar(`${E}.newTitle`)}</h1>`, 'u'));
    expect(last(fresh)).toBe(ar(`${REQUEST}.editor.newCrumb`));
    page.held = {};
    const stored = editing();
    expect(stored).toMatch(new RegExp(`<h1[^>]*>${ar(`${E}.editTitle`)}</h1>`, 'u'));
    expect(last(stored)).toBe(ar(`${P}.unnumbered`));
    for (const html of [fresh, stored]) {
      expect(html).toContain('href="/administration"');
      expect(html).toContain(`href="${REGISTER}"`);
      expect([...html.matchAll(/<h3[^>]*>([^<]*)<\/h3>/gu)].map((m) => m[1])).toEqual([
        ar(`${P}.sections.adjustment`),
        ar(`${P}.sections.lines`),
      ]);
    }
    // One returned to its writer has taken its number.
    page.held = {};
    expect(last(editing(adjustmentReturned()))).toBe('ADJ-2026-000001');
  });

  it('draws no form where the server offers no edit, and says why with the way back', () => {
    const reason = ar(`${P}.reasons.outOfReach`);
    for (const [adjustment, name, words] of [
      [adjustmentDetail(), 'ADJ-2026-000001', false],
      [adjustmentDraft({ availableActions: [act('edit', CREATE, 'outOfReach')] }), null, true],
      [adjustmentPending(), 'ADJ-2026-000001', false],
    ] as const) {
      page.held = {};
      const html = editing(adjustment);
      expect(html).not.toContain('<form');
      expect(html).toContain(ar(`${E}.notEditable`));
      expect(html).toMatch(
        new RegExp(`href="${REGISTER}/adj-1"[^>]*>${name ?? ar(`${P}.unnumbered`)}</a>`, 'u'),
      );
      expect(html.includes(reason)).toBe(words);
    }
  });

  it('waits for the draft, and says a read that failed, with a retry, only while nothing is held', () => {
    expect(editing(null)).not.toContain(RETRY);
    const failed = editing(null, { failing: [AT], failure: crashed });
    expect(failed).not.toContain('<form');
    expect(failed).toContain(RETRY);
  });

  it('says over the form it keeps that the draft could not be read again, and asks once more', async () => {
    expect(unreadOf(editing())).toBeNull();
    const html = editing(DRAFT, { failing: [AT], failure: crashed });
    expect(html).toContain('<form');
    expect(unreadOf(html)).toBe(ar(`${E}.unread`));
    read.mockResolvedValue(DRAFT);
    press(RETRY);
    await vi.waitFor(() => expect(read).toHaveBeenCalledWith('adj-1'));
  });

  it('is mounted afresh for each adjustment', () => {
    expect(SOURCE).toContain('return <StoredAdjustment key={id} id={id} />;');
  });

  it('stays, with what was typed, once the edit is gone: Save says why it cannot be pressed', async () => {
    editing();
    type('adjustment-notes', 'جرد جديد');
    const moved = editing(adjustmentPending());
    expect(moved).toContain('جرد جديد</textarea>');
    expect(alertOf(moved)).toBe(ar(`${E}.movedOn`, { status: ar(`${P}.status.pendingApproval`) }));
    // The trail over the title names it as it is now: it has a number since.
    expect(moved).toContain(`>${adjustmentPending().number ?? ''}</`);
    // Its record opens in a tab of its own: what was typed is still here to be read.
    expect(moved).toMatch(
      new RegExp(
        `<a (?=[^>]*target="_blank")[^>]*href="${REGISTER}/adj-1"[^>]*>${ar(`${E}.record`)}</a>`,
        'u',
      ),
    );
    // The alert is a long form away from Save, whose tooltip a phone never shows.
    expect(heldBy(moved)).toBe(ar(`${E}.notEditable`));
    expect(moved.indexOf('data-adjustment-held')).toBeGreaterThan(moved.indexOf(ADD));
    expect(save()).toMatchObject({ disabled: true, title: ar(`${E}.notEditable`) });
    await pressSave();
    expect(update).not.toHaveBeenCalled();
    const away = editing(
      adjustmentDraft({ version: 2, availableActions: [act('edit', CREATE, 'outOfReach')] }),
    );
    expect(alertOf(away)).toBe(ar(`${P}.reasons.outOfReach`));
    expect(away).toContain(`>${ar(`${E}.record`)}</a>`);
    // Offered again, as a branch in reach again: it is as it was.
    const again = editing();
    expect([alertOf(again), heldBy(again)]).toEqual([null, null]);
    expect(save()).toMatchObject({ disabled: false });
  });

  it('is left for the register or for the record by «إلغاء»', () => {
    creating();
    press(ar('common.cancel'));
    expect(page.navigate).toHaveBeenLastCalledWith(REGISTER);
    page.held = {};
    editing();
    press(ar('common.cancel'));
    expect(page.navigate).toHaveBeenLastCalledWith(`${REGISTER}/adj-1`);
  });
});

describe('the store', () => {
  it('is asked of a new adjustment among those its writer may write in, and not filled in for one', () => {
    const html = creating({
      seed: [[writableWarehousesKey('stockAdjustment'), [writableStore()]]],
    });
    expect(page.stores).toHaveLength(1);
    expect(page.stores[0]).toMatchObject({ writableFor: 'stockAdjustment', value: null });
    expect(html).not.toContain('CAI-01');
    pickStore(STORE);
    expect(creating()).toContain('مخزن القاهرة الرئيسي (CAI-01)');
  });

  it('keeps every line when another is chosen, and what is on hand is asked of that one', () => {
    const read = { seed: [holding('i-2', 7), holding('i-2', 1, ALEX.warehouseId)] };
    const before = written([OUT, { ...OUT, item: TONER }], read);
    expect(page.onHand).toEqual([STORE.warehouseId, ['i-2', 'i-3'], true]);
    expect(underQty(before, 1)?.[1]).toBe(
      ar(`${P}.lines.onHandNow`, { qty: digits(7), unit: 'علبة' }),
    );
    pickStore(ALEX);
    const after = creating(read);
    expect(keysOf(after)).toEqual(['new-1', 'new-2']);
    expect(box(QTY(1)).value).toBe('2');
    expect(box(REASON(2)).value).toBe('issuedOnPaper');
    expect(page.onHand).toEqual([ALEX.warehouseId, ['i-2', 'i-3'], true]);
    // Two are taken out, and that store holds one.
    expect(underQty(after, 1)).toEqual([
      'amber',
      ar(`${P}.lines.moreThanOnHand`, { qty: digits(1), unit: 'علبة' }),
    ]);
    // Taken off, no store is asked, and the lines stay.
    pickStore(null);
    const none = creating(read);
    expect(page.onHand[0]).toBe('');
    expect(keysOf(none)).toEqual(['new-1', 'new-2']);
    expect(underQty(none, 1)?.[1]).toBe(ar(`${REQUEST}.editor.qtyHint`, { unit: 'علبة' }));
  });

  it('is text on a stored draft, which keeps its own for good', () => {
    const html = editing();
    expect(page.stores).toEqual([]);
    const at = html.split('data-adjustment-store="">')[1]?.split('</div>')[0] ?? '';
    expect(text(at.replaceAll('<', ' <')).replace(/\s+/gu, ' ')).toBe(
      'المخزن مخزن القاهرة الرئيسي CAI-01 — القاهرة',
    );
    expect(at).toMatch(/<span dir="ltr"[^>]*>CAI-01<\/span>/u);
  });
});

describe('a line', () => {
  it('asks for its kind first, with no default, and its reason only then, of that kind’s own', () => {
    expect(creating()).toContain(ar(`${E}.noLines`));
    press(ADD);
    const html = creating();
    expect(html).not.toContain(ar(`${E}.noLines`));
    const card = cardOf(html, 'new-1');
    const order = [KIND(1), ITEM(1), QTY(1), REASON(1), NOTES(1)].map((name) =>
      card.indexOf(`aria-label="${name}"`),
    );
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(box(KIND(1)).value).toBe('');
    expect(box(REASON(1)).disabled).toBe(true);
    const offered = (name: string): string[] =>
      [
        ...(
          new RegExp(`<select[^>]*aria-label="${name}"[^>]*>([\\s\\S]*?)</select>`, 'u').exec(
            creating(),
          )?.[1] ?? ''
        ).matchAll(/<option value="([^"]*)"/gu),
      ].map((m) => m[1] ?? '');
    expect(offered(KIND(1))).toEqual(['', ...ADMINISTRATION_STOCK_ADJUSTMENT_KINDS]);
    expect(offered(REASON(1))).toEqual(['']);
    for (const kind of ADMINISTRATION_STOCK_ADJUSTMENT_KINDS) {
      type(KIND(1), kind);
      expect(offered(REASON(1)), kind).toEqual([
        '',
        ...ADMINISTRATION_STOCK_ADJUSTMENT_REASONS[kind],
      ]);
      expect(box(REASON(1)).disabled, kind).toBe(false);
    }
  });

  it('of another kind keeps a reason that kind takes too, and asks for one again where it does not', async () => {
    written([{ ...OUT, reasonCode: 'entryCorrection' }]);
    type(KIND(1), 'adjustmentIn');
    creating();
    expect([box(KIND(1)).value, box(REASON(1)).value]).toEqual(['adjustmentIn', 'entryCorrection']);
    type(KIND(1), 'writeOff');
    creating();
    expect([box(KIND(1)).value, box(REASON(1)).value]).toEqual(['writeOff', '']);
    await pressSave();
    expect(create).not.toHaveBeenCalled();
    expect(missing(creating())).toContain(REASON(1));
    type(REASON(1), 'expired');
    creating();
    create.mockResolvedValue(DRAFT);
    await pressSave();
    expect(create).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        lines: [
          { itemId: 'i-2', unitId: 'u-pcs', kind: 'writeOff', qty: 2, reasonCode: 'expired' },
        ],
      }),
    );
  });

  it('opens the words of «other», which the submission needs and a save does not', async () => {
    const needed = ar(`${E}.neededToSubmit`);
    expect(written()).not.toContain(`aria-label="${WORDS(1)}"`);
    type(REASON(1), 'other');
    expect(creating()).toContain(needed);
    type(WORDS(1), 'صُرفت لفرع مغلق');
    expect(creating()).not.toContain(needed);
    // Kept under another reason, they are not sent with it, and come back with their own.
    type(REASON(1), 'issuedOnPaper');
    expect(creating()).not.toContain(`aria-label="${WORDS(1)}"`);
    create.mockResolvedValue(DRAFT);
    await pressSave();
    expect(create.mock.lastCall?.[0].lines?.[0]).not.toHaveProperty('reason');
    type(REASON(1), 'other');
    creating();
    expect(box(WORDS(1)).value).toBe('صُرفت لفرع مغلق');
    // Blank, they are left out, and the draft is saved all the same.
    type(WORDS(1), '  ');
    creating();
    await pressSave();
    expect(create.mock.lastCall?.[0].lines).toEqual([
      { itemId: 'i-2', unitId: 'u-pcs', kind: 'adjustmentOut', qty: 2, reasonCode: 'other' },
    ]);
  });

  it('picks its item among the stocked ones, named with its unit once picked', () => {
    creating();
    press(ADD);
    creating();
    expect(itemBox(1)).toMatchObject({ offers: 'stocked', value: '' });
    pickItem(1, PENS);
    const html = creating();
    expect(itemBox(1)).toMatchObject({ value: 'i-2', valueLabel: itemPickerLabel(PENS, 'ar') });
    expect(underQty(html, 1)).toEqual(['slate', ar(`${REQUEST}.editor.qtyHint`, { unit: 'علبة' })]);
  });

  it('is numbered on its card and in the names of its boxes, and is taken off by its own button', () => {
    const html = editing();
    expect(keysOf(html)).toEqual(['ln-1', 'ln-2', 'ln-3']);
    for (const [index, key] of ['ln-1', 'ln-2', 'ln-3'].entries()) {
      const card = cardOf(html, key);
      expect(card).toContain(ar(`${REQUEST}.editor.line`, { n: digits(index + 1) }));
      for (const name of [KIND, ITEM, QTY, REASON, NOTES, REMOVE]) {
        expect(card, name(index + 1)).toContain(name(index + 1));
      }
    }
    press(REMOVE(2));
    const left = editing();
    expect(keysOf(left)).toEqual(['ln-1', 'ln-3']);
    expect(cardOf(left, 'ln-3')).toContain(QTY(2));
  });
});

describe('an item counted in another unit since', () => {
  const CARTON = { unitId: 'u-case', unitName: { ar: 'كرتونة', en: 'Carton' } };
  const was = (qty: number, unit: string, now = 'كرتونة'): string =>
    ar(`${P}.lines.qtyWas`, { qty: digits(qty), unit, now });

  it('has its quantity asked for again on a stored line, which says what it was', async () => {
    const recounted = adjustmentDraft({
      lines: [
        { ...lineIn, qty: 1200, unitNow: CARTON },
        { ...lineOut, unitName: null, unitNow: CARTON },
      ],
    });
    const html = editing(recounted);
    expect([box(QTY(1)).value, box(QTY(2)).value]).toEqual(['', '']);
    expect(underQty(html, 1)).toEqual(['amber', was(1200, 'رزمة')]);
    // The unit it was in cannot be read: said without it.
    expect(underQty(html, 2)).toEqual(['amber', ar(`${P}.refusals.unitChanged`)]);
    await pressSave();
    expect(update).not.toHaveBeenCalled();
    const asked = editing(recounted);
    expect(missing(asked)).toContain(QTY(1));
    // It is still said what stood there, where «حقل مطلوب» would be.
    expect(underQty(asked, 1)).toEqual(['red', was(1200, 'رزمة')]);
    type(QTY(1), '5');
    type(QTY(2), '1');
    // Written, it is asked for no more, and what is on hand is said again.
    const both = editing(recounted);
    expect(underQty(both, 1)).toEqual([
      'slate',
      ar(`${REQUEST}.editor.qtyHint`, { unit: 'كرتونة' }),
    ]);
    expect(underQty(both, 2)).toEqual([
      'slate',
      ar(`${P}.lines.onHandNow`, { qty: digits(3), unit: 'كرتونة' }),
    ]);
    update.mockResolvedValue(recounted);
    await pressSave();
    expect(update.mock.lastCall?.[1].lines).toEqual([
      expect.objectContaining({ lineId: 'ln-1', unitId: 'u-case', qty: 5 }),
      expect.objectContaining({ lineId: 'ln-2', unitId: 'u-case', qty: 1 }),
    ]);
  });

  it('is picked again where the save was refused for it, and its quantity written anew', async () => {
    const refusal = refusedBy(
      [{ field: 'lines.0.itemId', code: 'unitChanged' }],
      ErrorCodes.ADMINISTRATION_ITEM_UNIT_CHANGED,
    );
    create.mockRejectedValueOnce(refusal);
    written();
    await pressSave();
    const refused = creating();
    expect(cardOf(refused, 'new-1')).toContain(ar(`${E}.pickAgain`));
    expect(alertOf(refused)).toBe(errorMessage(refusal, 'ar'));
    pickItem(1, { ...PENS, ...CARTON });
    const again = creating();
    expect(cardOf(again, 'new-1')).not.toContain(ar(`${E}.pickAgain`));
    expect(underQty(again, 1)).toEqual(['amber', was(2, 'علبة')]);
    // Of no item, no unit is said, and none has changed.
    (itemBox(1).onChange as (id: string, label: string, item: null) => void)('', '', null);
    const none = creating();
    expect(itemBox(1).value).toBe('');
    expect(underQty(none, 1)).toBeNull();
  });
});

describe('what is on hand', () => {
  const now = (qty: number, unit: string): string =>
    ar(`${P}.lines.onHandNow`, { qty: digits(qty), unit });
  const unitAlone = (unit: string): string => ar(`${REQUEST}.editor.qtyHint`, { unit });

  it('is the draft’s own figure beside what it takes out, and asks nothing of the stock', () => {
    const html = editing(DRAFT, { keys: [VIEW, CREATE] });
    expect(underQty(html, 1)).toEqual(['slate', unitAlone('رزمة')]);
    expect(underQty(html, 2)).toEqual(['slate', now(3, 'علبة')]);
    expect(underQty(html, 3)).toEqual(['slate', now(4, 'قطعة')]);
    expect(page.onHand).toEqual([STORE.warehouseId, [], false]);
    // Nothing there is a figure as any other.
    page.held = {};
    const empty = editing(adjustmentDraft({ lines: [{ ...lineOut, qty: 1, onHandQty: 0 }] }));
    expect(underQty(empty, 1)).toEqual([
      'amber',
      ar(`${P}.lines.moreThanOnHand`, { qty: digits(0), unit: 'علبة' }),
    ]);
  });

  it('is the stock’s for an item the draft does not take out yet, asked for once', () => {
    const read = { seed: [holding('i-1', 40)] };
    editing(DRAFT, read);
    expect(page.onHand[1]).toEqual([]);
    // The copy paper, which the draft puts in, is now taken out.
    type(KIND(1), 'adjustmentOut');
    const html = editing(DRAFT, read);
    expect(page.onHand).toEqual([STORE.warehouseId, ['i-1'], true]);
    expect(underQty(html, 1)).toEqual(['slate', now(40, 'رزمة')]);
  });

  it('is said in words where no stock of the item shows, never as 0, and marks nothing', () => {
    const html = written([OUT], { seed: [holding('i-2', null)] });
    // With its unit: the quantity is written in it all the same.
    expect(underQty(html, 1)).toEqual([
      'slate',
      `${unitAlone('علبة')} — ${ar(`${P}.lines.onHandNone`)}`,
    ]);
    expect(html).not.toContain(now(0, 'علبة'));
  });

  it('is not said while it is not known: not to be read, not read yet, or failed', () => {
    const drawn = (read?: Read): string => {
      page.held = {};
      page.added.current = 0;
      return written([OUT], read);
    };
    const notTheirs = drawn({ keys: [VIEW, CREATE] });
    expect(page.onHand).toEqual([STORE.warehouseId, ['i-2'], false]);
    const unread = drawn();
    const failed = drawn({ failing: [balanceKey('i-2')], failure: crashed });
    for (const html of [notTheirs, unread, failed]) {
      expect(underQty(html, 1)).toEqual(['slate', unitAlone('علبة')]);
      expect(html).not.toContain(ar(`${P}.lines.onHandNone`));
    }
  });

  it('of a line that puts in is not said, nor before its kind, though the figure is known', () => {
    const read = { seed: [holding('i-2', 7)] };
    const html = written([{ ...OUT, kind: 'adjustmentIn', reasonCode: 'samples' }], read);
    expect(page.onHand[1]).toEqual([]);
    expect(underQty(html, 1)).toEqual(['slate', unitAlone('علبة')]);
    // Read for the same item on a line that takes out, it is said beside that one alone.
    addLine(2, OUT, read);
    const three = addLine(3, { item: PENS, qty: '1' }, read);
    expect(page.onHand[1]).toEqual(['i-2']);
    expect([1, 2, 3].map((n) => underQty(three, n)?.[1])).toEqual([
      unitAlone('علبة'),
      now(7, 'علبة'),
      unitAlone('علبة'),
    ]);
  });

  it('is counted for an item’s lines together, and one that takes too much is marked and saved', async () => {
    const read = { seed: [holding('i-2', 5)] };
    // Five there: two taken, then four of the three left.
    const html = written([OUT, { ...OUT, qty: '4' }], read);
    expect(underQty(html, 1)).toEqual(['slate', now(5, 'علبة')]);
    expect(underQty(html, 2)).toEqual([
      'amber',
      ar(`${P}.lines.moreThanOnHand`, { qty: digits(3), unit: 'علبة' }),
    ]);
    expect(save()).toMatchObject({ disabled: false });
    create.mockResolvedValue(DRAFT);
    await pressSave();
    expect(create).toHaveBeenCalledOnce();
  });

  it('is a whole sentence for an item whose unit cannot be read', () => {
    const lines: Line[] = [{ ...lineOut, unitName: null }];
    expect(underQty(editing(adjustmentDraft({ lines })), 1)).toEqual([
      'slate',
      `${now(3, '').trim()}`,
    ]);
    type(QTY(1), '9');
    const short = underQty(editing(adjustmentDraft({ lines })), 1)?.[1] ?? '';
    expect(short).toContain(`${digits(3)}. `);
    expect(short).not.toMatch(/ \.| {2}/u);
  });
});

describe('Save', () => {
  it('is never disabled for what is missing: it names each box, and sends nothing', async () => {
    creating();
    press(ADD);
    creating();
    press(ADD);
    creating();
    expect(save()).toMatchObject({ disabled: false });
    expect(red(creating())).toBe(0);
    await pressSave();
    const html = creating();
    expect(create).not.toHaveBeenCalled();
    expect(red(html)).toBe(9);
    expect(save()).toMatchObject({ disabled: false });
    const names = [ar(`${P}.fields.warehouse`)];
    for (const n of [1, 2]) names.push(KIND(n), ITEM(n), QTY(n), REASON(n));
    expect(missing(html)).toContain(names.join(ar('common.validation.separator')));
    // Each goes as it is answered.
    pickStore(STORE);
    type(KIND(1), 'writeOff');
    expect(red(creating())).toBe(7);
  });

  it('takes a whole quantity from 1 to a million, and says so under one that is not', async () => {
    const whole = ar(`${REQUEST}.errors.wholeQty`);
    expect(underQty(written([{ ...OUT, qty: '0' }]), 1)).toEqual(['red', whole]);
    await pressSave();
    expect(create).not.toHaveBeenCalled();
    expect(missing(creating())).toContain(QTY(1));
  });

  it('sends the store and the lines of a new adjustment, says so and opens its record', async () => {
    create.mockResolvedValue(DRAFT);
    written([OUT, { kind: 'writeOff', item: TONER, qty: '1', reasonCode: 'damaged' }]);
    type('adjustment-notes', ' بعد الجرد ');
    type(NOTES(2), 'رف ٣');
    creating();
    await pressSave();
    expect(create).toHaveBeenCalledExactlyOnceWith({
      warehouseId: STORE.warehouseId,
      notes: 'بعد الجرد',
      lines: [
        {
          itemId: 'i-2',
          unitId: 'u-pcs',
          kind: 'adjustmentOut',
          qty: 2,
          reasonCode: 'issuedOnPaper',
        },
        {
          itemId: 'i-3',
          unitId: 'u-pcs',
          kind: 'writeOff',
          qty: 1,
          reasonCode: 'damaged',
          notes: 'رف ٣',
        },
      ],
    });
    expect(success).toHaveBeenCalledExactlyOnceWith(ar('administration.rfqs.created'));
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith(`${REGISTER}/adj-1`);
  });

  it('takes a draft of its store alone, whose lines may come later', async () => {
    create.mockResolvedValue(DRAFT);
    written([]);
    await pressSave();
    expect(create).toHaveBeenCalledExactlyOnceWith({ warehouseId: STORE.warehouseId, lines: [] });
  });

  it('sends of a stored draft what changed alone, with its version, and never its store', async () => {
    update.mockResolvedValue(DRAFT);
    editing();
    type('adjustment-notes', '');
    editing();
    await pressSave();
    expect(update).toHaveBeenLastCalledWith('adj-1', { notes: null, version: 1 });
    expect(success).toHaveBeenLastCalledWith(ar(`${P}.updated`));
    expect(page.navigate).toHaveBeenLastCalledWith(`${REGISTER}/adj-1`);
    // Its lines go whole once one of them differs.
    page.held = {};
    editing();
    type(QTY(3), '2');
    editing();
    await pressSave();
    const { lines, ...rest } = update.mock.lastCall?.[1] ?? {};
    expect(rest).toEqual({ version: 1 });
    expect(lines).toHaveLength(3);
    expect(lines?.[2]).toEqual({
      lineId: 'ln-3',
      itemId: 'i-3',
      unitId: 'u-pcs',
      kind: 'writeOff',
      qty: 2,
      reasonCode: 'damaged',
    });
  });

  it('sends one alone of two presses, however soon the second comes', async () => {
    let answer: (adjustment: Detail) => void = () => undefined;
    create.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    written();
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
    create.mockRejectedValue(new ApiError(ErrorCodes.FORBIDDEN, 'x', 403));
    written();
    await pressSave();
    await pressSave();
    expect(create).toHaveBeenCalledTimes(2);
    page.held = {};
    update.mockRejectedValue(crashed);
    editing();
    await pressSave();
    await pressSave();
    expect(update).toHaveBeenCalledTimes(2);
  });

  it('answered with no body is out of the reader’s reach now: they are told, and go to the home', async () => {
    const gone = ar(`${P}.outcomes.gone`);
    create.mockResolvedValue(undefined);
    written();
    await pressSave();
    expect(success).toHaveBeenLastCalledWith(ar('administration.rfqs.created'), gone);
    expect(page.navigate).toHaveBeenLastCalledWith('/administration');
    page.held = {};
    page.navigate.mockClear();
    update.mockResolvedValue(undefined);
    editing();
    await pressSave();
    expect(success).toHaveBeenLastCalledWith(ar(`${P}.updated`), gone);
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith('/administration');
  });

  it('answered after the reader left says what became of it, and takes them nowhere', async () => {
    let answer: (adjustment: Detail) => void = () => undefined;
    for (const [press, out] of [
      [() => written(), create],
      [() => editing(), update],
    ] as const) {
      page.held = {};
      page.added.current = 0;
      page.here.current = true;
      success.mockClear();
      out.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
      press();
      page.submit?.();
      await vi.waitFor(() => expect(out).toHaveBeenCalled());
      page.here.current = false;
      answer(DRAFT);
      await settled();
      expect(success).toHaveBeenCalledOnce();
    }
    expect(page.navigate).not.toHaveBeenCalled();
    // Refused, or not answered, it is said in a toast, whose title says that it was not done or is not
    // known to be: no form is there to say it.
    const toastOf = (title: string, act: string): string =>
      ar(`${REQUEST}.refusals.${title}`, { act: ar(`${E}.${act}`) });
    const refusal = refusedBy([{ field: 'lines.0.itemId', code: 'notStocked' }]);
    for (const [error, title, said] of [
      [refusal, 'notDoneTitle', `${P}.refusals.notStocked`],
      [crashed, 'unconfirmedTitle', `${E}.recordUnknown`],
    ] as const) {
      page.held = {};
      page.added.current = 0;
      page.here.current = true;
      written();
      create.mockReset().mockRejectedValue(error);
      page.submit?.();
      page.here.current = false;
      await settled();
      expect(failed).toHaveBeenLastCalledWith(
        toastOf(title, 'newTitle'),
        expect.stringContaining(ar(said)),
      );
      expect(alertOf(creating())).toBeNull();
    }
    // An edit too: refused at once, or as stale, whether the draft can be read again by then or not.
    for (const [error, reread, title, said] of [
      [refusal, null, 'notDoneTitle', `${P}.refusals.notStocked`],
      [crashed, null, 'unconfirmedTitle', `${REQUEST}.refusals.unconfirmed`],
      [stale, true, 'notDoneTitle', `${REQUEST}.refusals.movedBefore`],
      [stale, false, 'notDoneTitle', `${REQUEST}.refusals.movedBefore`],
    ] as const) {
      let again: () => void = () => undefined;
      page.held = {};
      page.here.current = true;
      failed.mockClear();
      update.mockReset().mockRejectedValue(error);
      read.mockReset().mockImplementation(
        () =>
          new Promise((resolve, reject) => {
            again = () => (reread === true ? resolve(DRAFT) : reject(crashed));
          }),
      );
      editing();
      type(QTY(1), '6');
      editing();
      page.submit?.();
      // Left while the save is out, or while the draft is being read again.
      if (reread !== null) await vi.waitFor(() => expect(read).toHaveBeenCalled());
      page.here.current = false;
      again();
      await vi.waitFor(() => expect(failed).toHaveBeenCalled());
      expect(failed).toHaveBeenCalledExactlyOnceWith(
        toastOf(title, 'editTitle'),
        expect.stringContaining(ar(said)),
      );
    }
    expect(page.navigate).not.toHaveBeenCalled();
    // What knows whether they are there is the module's editors' own hook.
    expect(SOURCE).toContain('const { once, stillHere } = useEditorSave();');
    expect(readFileSync(join(HERE, '../components/editor-save.ts'), 'utf8')).toMatch(
      /here\.current = true;\s+return \(\) => \{\s+here\.current = false;\s+\};\s+\}, \[\]\);/u,
    );
  });

  it('refused after the reader left says which adjustment, and which item of it', async () => {
    const onItem = (name: string): string =>
      ar('administration.rfqs.refusals.onItem', {
        item: isolatedLabel(name),
        words: ar(`${P}.refusals.notStocked`),
      });
    const refusal = refusedBy([{ field: 'lines.0.itemId', code: 'notStocked' }]);
    const toastOf = (title: string, of: string): string =>
      ar(`${REQUEST}.refusals.${title}`, { act: ar(`${E}.${of}`) });
    /** The first line taken off, so the server's first is the stored second. */
    const without = (adjustment: Detail) => (): void => {
      editing(adjustment);
      press(REMOVE(1));
      editing(adjustment);
    };
    const [, second] = DRAFT.lines;
    for (const [draw, out, of, words] of [
      [() => void written(), create, 'newTitle', onItem(PENS.name.ar)],
      [without(DRAFT), update, 'editTitle', onItem(second?.itemName.ar ?? '')],
      // Returned to its writer, it has a number: they may be on another adjustment's page by then.
      [
        without(adjustmentReturned()),
        update,
        'editTitle',
        `ADJ-2026-000001: ${onItem(second?.itemName.ar ?? '')}`,
      ],
    ] as const) {
      page.held = {};
      page.added.current = 0;
      page.here.current = true;
      failed.mockClear();
      draw();
      out.mockReset().mockRejectedValue(refusal);
      page.submit?.();
      page.here.current = false;
      await settled();
      expect(failed).toHaveBeenCalledExactlyOnceWith(toastOf('notDoneTitle', of), words);
    }
    // Refused as stale after one no answer came to, it is not called refused: that one may be what moved it.
    page.held = {};
    page.here.current = true;
    failed.mockClear();
    update.mockReset().mockRejectedValueOnce(crashed).mockRejectedValueOnce(stale);
    editing();
    await pressSave();
    editing();
    page.submit?.();
    page.here.current = false;
    await settled();
    expect(update).toHaveBeenCalledTimes(2);
    expect(failed).toHaveBeenCalledExactlyOnceWith(
      toastOf('unconfirmedTitle', 'editTitle'),
      ar(`${REQUEST}.refusals.unconfirmed`),
    );
  });

  it('adds no line past the hundredth, and says why', () => {
    const lines = (count: number): Line[] =>
      Array.from({ length: count }, (_, i) => ({ ...lineIn, lineId: `ln-${String(i)}` }));
    const adding = (): unknown => page.buttons.find((props) => named(props, ADD))?.disabled;
    expect(editing(adjustmentDraft({ lines: lines(99) }))).not.toContain(ar(`${E}.linesFull`));
    expect(adding()).toBe(false);
    page.held = {};
    expect(editing(adjustmentDraft({ lines: lines(100) }))).toContain(ar(`${E}.linesFull`));
    expect(adding()).toBe(true);
  });
});

/** The link of a lost create, to the drafts whatever the register last remembered. */
const DRAFTS_LINK =
  /<a (?=[^>]*target="_blank")[^>]*href="\/administration\/stock-adjustments\?status=draft"/u;

describe('a refused save', () => {
  const NOT_STOCKED = ar(`${P}.refusals.notStocked`);
  const notStocked = (line: number): ApiError =>
    refusedBy([{ field: `lines.${String(line)}.itemId`, code: 'notStocked' }]);
  const THREE = [OUT, { ...OUT, item: TONER }, { ...OUT, item: TONER, qty: '3' }];

  it('is said above, and beside the item it names, once, until another is picked', async () => {
    const refusal = notStocked(1);
    create.mockRejectedValueOnce(refusal);
    written(THREE);
    await pressSave();
    const html = creating();
    expect(alertOf(html)).toBe(errorMessage(refusal, 'ar'));
    expect(cardOf(html, 'new-2')).toContain(NOT_STOCKED);
    expect(times(html, NOT_STOCKED)).toBe(1);
    expect(itemBox(2).error).toBe(true);
    // Another box of the line changes nothing of it.
    type(QTY(2), '9');
    expect(creating()).toContain(NOT_STOCKED);
    pickItem(2, PENS);
    const answered = creating();
    expect(answered).not.toContain(NOT_STOCKED);
    expect(alertOf(answered)).toBeNull();
  });

  it('follows the line it names when others are taken off, and goes with it', async () => {
    create.mockRejectedValueOnce(notStocked(2));
    written(THREE);
    await pressSave();
    creating();
    press(REMOVE(1));
    const moved = creating();
    expect(keysOf(moved)).toEqual(['new-2', 'new-3']);
    expect(cardOf(moved, 'new-2')).not.toContain(NOT_STOCKED);
    expect(cardOf(moved, 'new-3')).toContain(NOT_STOCKED);
    press(REMOVE(2));
    const gone = creating();
    expect(gone).not.toContain(NOT_STOCKED);
    expect(alertOf(gone)).toBeNull();
  });

  it('finds its line by its place as sent, though a line went and one came while the save was out', async () => {
    let refuse: (error: ApiError) => void = () => undefined;
    create.mockImplementation(() => new Promise((_, reject) => (refuse = reject)));
    written(THREE);
    page.submit?.();
    await vi.waitFor(() => expect(create).toHaveBeenCalled());
    press(REMOVE(1));
    creating();
    addLine(3, OUT);
    refuse(notStocked(1));
    await settled();
    const html = creating();
    expect(keysOf(html)).toEqual(['new-2', 'new-3', 'new-4']);
    expect(cardOf(html, 'new-2')).toContain(NOT_STOCKED);
    expect(times(html, NOT_STOCKED)).toBe(1);
    // Of the line that went while it was out, there is nothing to say.
    page.held = {};
    page.added.current = 0;
    written(THREE);
    page.submit?.();
    await vi.waitFor(() => expect(create).toHaveBeenCalledTimes(2));
    press(REMOVE(1));
    refuse(notStocked(0));
    await settled();
    expect(alertOf(creating())).toBeNull();
  });

  it('says nothing of a line whose item was changed while the save was out', async () => {
    let refuse: (error: ApiError) => void = () => undefined;
    create.mockImplementation(() => new Promise((_, reject) => (refuse = reject)));
    written(THREE);
    page.submit?.();
    await vi.waitFor(() => expect(create).toHaveBeenCalled());
    pickItem(2, PENS);
    refuse(notStocked(1));
    await settled();
    const html = creating();
    expect(html).not.toContain(NOT_STOCKED);
    expect(itemBox(2)).toMatchObject({ value: 'i-2', error: false });
    expect(alertOf(html)).toBeNull();
    // The refused item picked again is refused still.
    pickItem(2, TONER);
    expect(cardOf(creating(), 'new-2')).toContain(NOT_STOCKED);
  });

  it('for a line the draft lost, or holds twice, is said under that line’s number', async () => {
    for (const code of ['unknownLine', 'duplicateLine']) {
      page.held = {};
      update.mockRejectedValueOnce(refusedBy([{ field: 'lines.1.lineId', code }]));
      editing();
      type(QTY(1), '6');
      editing();
      await pressSave();
      const html = editing();
      const words = ar(`${P}.refusals.${code}`);
      expect(cardOf(html, 'ln-2').indexOf(words), code).toBeGreaterThan(-1);
      expect(cardOf(html, 'ln-2').indexOf(words), code).toBeLessThan(
        cardOf(html, 'ln-2').indexOf('<select'),
      );
      expect(times(html, words), code).toBe(1);
    }
  });

  it('for the store is said at its box while it is chosen, and above the form where it is text', async () => {
    const INACTIVE = ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE;
    const retired = refusedBy([{ field: 'warehouseId', code: 'inactive' }], INACTIVE);
    const elsewhere = refusedBy(
      [{ field: 'branchId', code: 'OUT_OF_REACH' }],
      ErrorCodes.VALIDATION_FAILED,
    );
    for (const [refusal, key] of [
      [retired, 'warehouseInactive'],
      [elsewhere, 'branchOutOfReach'],
    ] as const) {
      page.held = {};
      page.added.current = 0;
      create.mockRejectedValueOnce(refusal);
      written();
      await pressSave();
      const html = creating();
      const words = ar(`${P}.refusals.${key}`);
      expect(times(html, words), key).toBe(1);
      expect(alertOf(html), key).toBe(errorMessage(refusal, 'ar'));
      expect(page.stores[0]?.error, key).toBe(true);
      pickStore(ALEX);
      const answered = creating();
      expect(answered, key).not.toContain(words);
      expect(alertOf(answered), key).toBeNull();
    }
    page.held = {};
    update.mockRejectedValueOnce(retired);
    editing();
    type(QTY(1), '6');
    editing();
    await pressSave();
    expect(alertOf(editing())).toBe(ar(`${P}.refusals.warehouseInactive`));
  });

  it('for anything else is said above in its code’s own words, a 409 that is no newer draft too', async () => {
    for (const refusal of [
      new ApiError(ErrorCodes.DUPLICATE, 'x', 409),
      new ApiError(ErrorCodes.ADMINISTRATION_INVALID_TRANSITION, 'x', 422),
      new ApiError(ErrorCodes.NOT_FOUND, 'x', 404),
    ]) {
      page.held = {};
      update.mockRejectedValueOnce(refusal);
      editing();
      type(QTY(1), '6');
      editing();
      await pressSave();
      expect(alertOf(editing()), refusal.code).toBe(errorMessage(refusal, 'ar'));
      expect(read, refusal.code).not.toHaveBeenCalled();
    }
  });
});

describe('a save that no answer came to', () => {
  it('may have written a new draft: it says so, with the way to the drafts, and stays open', async () => {
    create.mockRejectedValueOnce(crashed);
    const before = written();
    await pressSave();
    const html = creating();
    expect(alertOf(html)).toBe(ar(`${E}.recordUnknown`));
    expect(html).toMatch(DRAFTS_LINK);
    expect(keysOf(html)).toEqual(keysOf(before));
    expect(page.navigate).not.toHaveBeenCalled();
    expect(save()).toMatchObject({ disabled: false });
    // Refused for something known, there is nothing to look for.
    const forbidden = new ApiError(ErrorCodes.FORBIDDEN, 'x', 403);
    create.mockRejectedValueOnce(forbidden);
    await pressSave();
    const known = creating();
    expect(alertOf(known)).toBe(errorMessage(forbidden, 'ar'));
    expect(known).not.toMatch(DRAFTS_LINK);
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('may have changed the draft: the lines it added are found there once, and keep their cards', async () => {
    update.mockRejectedValueOnce(crashed);
    editing();
    press(ADD);
    editing();
    type(KIND(4), 'adjustmentIn');
    pickItem(4, PENS);
    type(QTY(4), '6');
    editing();
    type(REASON(4), 'samples');
    editing();
    await pressSave();
    const lost = editing();
    expect(alertOf(lost)).toBe(errorMessage(crashed, 'ar'));
    expect(lost).not.toMatch(DRAFTS_LINK);
    // It landed, and the next save is judged against what it made.
    const landed: Detail = {
      ...DRAFT,
      version: 2,
      lines: [
        ...DRAFT.lines,
        {
          ...lineIn,
          lineId: 'ln-4',
          itemId: 'i-2',
          itemCode: PENS.code,
          itemName: PENS.name,
          unitId: PENS.unitId,
          unitName: PENS.unitName,
          qty: 6,
        },
      ],
    };
    type('adjustment-notes', 'جرد جديد');
    editing();
    update.mockRejectedValueOnce(stale);
    read.mockResolvedValue(landed);
    await pressSave();
    await vi.waitFor(() => expect(alertOf(editing(landed))).toBe(ar(`${E}.stale`)));
    expect(keysOf(editing(landed))).toEqual(['ln-1', 'ln-2', 'ln-3', 'new-1']);
    update.mockResolvedValue(landed);
    await pressSave();
    expect(update).toHaveBeenLastCalledWith('adj-1', { notes: 'جرد جديد', version: 2 });
  });
});

describe('a save judged against a draft that has moved on', () => {
  /** Someone else made the write-off a loss of three, took the pens off, and put toner in. */
  const NEWER: Detail = {
    ...DRAFT,
    version: 5,
    notes: 'راجعه المشرف',
    lines: [
      lineIn,
      { ...lineWriteOff, qty: 3, reasonCode: 'lost' },
      { ...lineIn, lineId: 'ln-9', itemId: 'i-3', itemCode: 'ITM-00003', qty: 8 },
    ],
  };
  /** The first line's quantity typed and saved, the save refused as stale. */
  const refusedAsStale = (): void => {
    update.mockRejectedValueOnce(stale);
    editing();
    type(QTY(1), '6');
    editing();
    page.submit?.();
  };

  it('puts both sides’ changes on the page, and the next Save carries them at the new version', async () => {
    read.mockResolvedValue(NEWER);
    refusedAsStale();
    await vi.waitFor(() => expect(alertOf(editing())).toBe(ar(`${E}.stale`)));
    const html = editing(NEWER);
    expect(html).toContain('راجعه المشرف</textarea>');
    expect(keysOf(html)).toEqual(['ln-1', 'ln-3', 'ln-9']);
    expect([QTY(1), QTY(2), QTY(3)].map((name) => box(name).value)).toEqual(['6', '3', '8']);
    expect(box(REASON(2)).value).toBe('lost');
    update.mockResolvedValue(NEWER);
    await pressSave();
    expect(read).toHaveBeenCalledOnce();
    const [id, { lines, ...rest }] = update.mock.lastCall ?? ['', {}];
    expect([id, rest]).toEqual(['adj-1', { version: 5 }]);
    expect(lines?.map(({ lineId, qty }) => [lineId, qty])).toEqual([
      ['ln-1', 6],
      ['ln-3', 3],
      ['ln-9', 8],
    ]);
  });

  it('keeps a line’s kind with its reason, whichever side changed them', async () => {
    // The reader makes the write-off an outbound adjustment, whose reasons «lost» is none of.
    read.mockResolvedValue(NEWER);
    update.mockRejectedValueOnce(stale);
    editing();
    type(KIND(3), 'adjustmentOut');
    editing();
    type(REASON(3), 'entryCorrection');
    editing();
    await pressSave();
    await vi.waitFor(() => expect(alertOf(editing(NEWER))).toBe(ar(`${E}.stale`)));
    expect([box(KIND(2)).value, box(REASON(2)).value]).toEqual([
      'adjustmentOut',
      'entryCorrection',
    ]);
    expect(box(QTY(2)).value).toBe('3');
  });

  it('keeps what was typed when the draft has left the drafts, and names what it became', async () => {
    for (const status of ['pendingApproval', 'cancelled', 'posted'] as const) {
      page.held = {};
      const gone: Detail = { ...adjustmentPending(), status, version: 5 };
      read.mockReset().mockResolvedValue(gone);
      refusedAsStale();
      const said = ar(`${E}.movedOn`, { status: ar(`${P}.status.${status}`) });
      // The page's own reading is the draft still: what is said came with the form's re-read.
      await vi.waitFor(() => expect(alertOf(editing())).toBe(said));
      expect(box(QTY(1)).value).toBe('6');
      expect(save()).toMatchObject({ disabled: true, title: ar(`${E}.notEditable`) });
    }
  });

  it('says nothing until the re-read has answered, and keeps what was typed while it was out', async () => {
    let answer: (adjustment: Detail) => void = () => undefined;
    read.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    refusedAsStale();
    await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
    expect(alertOf(editing())).toBeNull();
    expect(save()).toMatchObject({ loading: true });
    type(NOTES(1), 'رف ٣');
    answer(NEWER);
    await settled();
    expect(alertOf(editing(NEWER))).toBe(ar(`${E}.stale`));
    expect(box(NOTES(1)).value).toBe('رف ٣');
    expect(save()).toMatchObject({ loading: false });
  });

  it('changes nothing when the re-read fails, says so once, and merges on its retry', async () => {
    read.mockRejectedValueOnce(crashed);
    refusedAsStale();
    await vi.waitFor(() => expect(alertOf(editing())).toBe(ar(`${E}.staleUnread`)));
    // The alert's own retry stands for it: the page's box does not say it again.
    const html = editing(DRAFT, { failing: [AT] });
    expect(unreadOf(html)).toBeNull();
    expect(keysOf(html)).toEqual(['ln-1', 'ln-2', 'ln-3']);
    expect(box(QTY(1)).value).toBe('6');
    read.mockResolvedValue(NEWER);
    press(RETRY);
    await vi.waitFor(() => expect(alertOf(editing())).toBe(ar(`${E}.stale`)));
    expect(keysOf(editing(NEWER))).toEqual(['ln-1', 'ln-3', 'ln-9']);
  });

  it('is not sent again past a hundred lines, which only what each side added can reach', async () => {
    const lines = Array.from({ length: 99 }, (_, i) => ({ ...lineIn, lineId: `ln-${String(i)}` }));
    const full = adjustmentDraft({ lines });
    read.mockResolvedValue({
      ...full,
      version: 5,
      lines: [...lines, { ...lineIn, lineId: 'ln-other' }],
    });
    update.mockRejectedValueOnce(stale);
    editing(full);
    press(ADD);
    editing(full);
    type(KIND(100), 'adjustmentIn');
    pickItem(100, PENS);
    type(QTY(100), '6');
    editing(full);
    type(REASON(100), 'samples');
    editing(full);
    await pressSave();
    await vi.waitFor(() => expect(alertOf(editing(full))).toBe(ar(`${E}.stale`)));
    const html = editing(full);
    expect(keysOf(html)).toHaveLength(101);
    expect(html).toMatch(
      new RegExp(
        `<p tabindex="-1" class="[^"]*text-red-600[^"]*">${ar(`${E}.linesFull`)}</p>`,
        'u',
      ),
    );
    await pressSave();
    expect(update).toHaveBeenCalledOnce();
    expect(SOURCE).toMatch(/if \(over\) \{\s+capRef\.current\?\.focus\(\);\s+return;/u);
    expect(SOURCE).toContain('ref={capRef} tabIndex={-1}');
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
