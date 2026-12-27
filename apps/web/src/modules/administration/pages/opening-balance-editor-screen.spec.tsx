// An opening balance's editor, proven against what it renders (P5 plan §9.4; P5.W2): one form for a new
// opening and a stored draft, and none where the server offers no edit; the plan's two sentences in their
// places; the store chosen once; a count date nobody fills in, and none after today; an item that stands
// once; a cost that may be left out, and goes with the unit it was written in; a hundred lines at most; what
// is missing named box by box; a refusal beside what it names, wherever that line stands by then, until the
// reader has answered it; and a save that no answer came to, or that met a newer draft, never losing what
// was typed.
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
import {
  ErrorCodes,
  cairoYmd,
  type AdministrationItemDto,
  type AdministrationOpeningBalanceDetailDto,
  type AdministrationOpeningBalanceLineDto,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatMoney, formatNumber } from '../../../shared/lib/format';
import { toast } from '../../../shared/ui/toast/toast-store';
import { openingBalanceKey, writableWarehousesKey } from '../api/administration-keys';
import * as openingsApi from '../api/opening-balances-api';
import { isolatedLabel } from '../components/DocumentAttachments';
import { itemPickerLabel } from '../components/ItemPicker';
import { type OrderStore } from '../lib/purchase-order-form';
import { act } from '../purchase-request-fixtures';
import { ar, item, renderScreen, text } from '../screen-fixtures';
import {
  STORE,
  openingCancelled,
  openingDraft,
  openingLine,
  openingPosted,
  writableStore,
} from '../stock-fixtures';
import { OpeningBalanceEditorPage } from './OpeningBalanceEditorPage';

type Detail = AdministrationOpeningBalanceDetailDto;
type Line = AdministrationOpeningBalanceLineDto;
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
  added: { current: 0 },
  here: { current: true },
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  const KEPT = ['StoredOpening', 'EditorForm', 'useRequiredFields'];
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
vi.mock('../api/opening-balances-api', async (importOriginal) => ({
  ...(await importOriginal<typeof openingsApi>()),
  getOpeningBalance: vi.fn(),
  createOpeningBalance: vi.fn(),
  updateOpeningBalance: vi.fn(),
}));

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'OpeningBalanceEditorPage.tsx'), 'utf8');

const P = 'administration.openingBalances';
const E = `${P}.editor`;
const STOCK = 'administration.stockAdjustments';
const REQUEST = 'administration.purchaseRequests';
const REGISTER = '/administration/stock/opening-balances';
const OPEN = 'administrationStock.openBalance';
const HOLDS = ['administrationStock.view', OPEN];

const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
const read = vi.mocked(openingsApi.getOpeningBalance);
const create = vi.mocked(openingsApi.createOpeningBalance);
const update = vi.mocked(openingsApi.updateOpeningBalance);

/** The page as whoever opens it next finds it. */
const afresh = (): void => {
  page.held = {};
  page.added.current = 0;
  page.here.current = true;
};
beforeEach(() => {
  afresh();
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
/** The page of a new opening. */
const creating = ({ keys = HOLDS, ...read }: Read = {}): string => {
  start();
  return renderScreen({
    element: <OpeningBalanceEditorPage />,
    route: `${REGISTER}/new`,
    path: `${REGISTER}/new`,
    keys,
    ...read,
  });
};
const DRAFT = openingDraft();
const [PAPER, BOXES] = [DRAFT.lines[0]!, DRAFT.lines[1]!];
const AT = openingBalanceKey('ob-1');
/** The page of the stored draft, or of nothing read yet. */
const editing = (
  opening: Detail | null = DRAFT,
  { keys = HOLDS, seed = [], ...read }: Read = {},
): string => {
  start();
  return renderScreen({
    element: <OpeningBalanceEditorPage />,
    route: `${REGISTER}/:id/edit`,
    path: `${REGISTER}/ob-1/edit`,
    keys,
    seed: [...(opening === null ? [] : [[AT, opening] as const]), ...seed],
    ...read,
  });
};

const digits = (n: number): string => formatNumber(n, 'ar');
/** The name of one of a line's own boxes. */
const boxOf = (n: number, label: string): string =>
  ar('administration.rfqs.quotations.lines.box', { n: digits(n), label: ar(label) });
const DATE = 'opening-as-of';
const ITEM = (n: number): string => ar(`${REQUEST}.editor.lineItem`, { n: digits(n) });
const QTY = (n: number): string => ar(`${REQUEST}.editor.lineQty`, { n: digits(n) });
const COST = (n: number): string => boxOf(n, 'administration.stock.movements.columns.unitCost');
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
/** Types `value` in the box of this id or name, as the last drawing drew it. */
const type = (name: string, value: string): void => {
  // What an amount's box asks of its element: the caret, and to take back a refusal it had.
  const element = {
    value,
    selectionStart: value.length,
    setSelectionRange: () => undefined,
    setCustomValidity: () => undefined,
  };
  (box(name).onChange as (event: unknown) => void)({ target: element, currentTarget: element });
};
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
  [...html.matchAll(/data-opening-line="([^"]*)"/gu)].map((m) => m[1] ?? '');
/** One line's markup, by its key. */
const cardOf = (html: string, key: string): string =>
  html
    .split('data-opening-line="')
    .find((card) => card.startsWith(`${key}"`))
    ?.split('</ol>')[0] ?? '';
/** What is said under a box, and whether as advice, as a refusal or as a hint. */
const under = (html: string, name: string): [tone: string, words: string] | null => {
  const after = html.split(new RegExp(`(?:aria-label|id)="${name}"`, 'u'))[1] ?? '';
  const said =
    /^[^>]*>\s*<p(?: [a-z-]+="true")? class="text-xs text-(\w+)-[^"]*">([^<]*)<\/p>/u.exec(after);
  return said === null ? null : [said[1] ?? '', said[2] ?? ''];
};
const alertOf = (html: string): string | null =>
  /data-administration-refusal="" class="[^"]*"><p[^>]*>([^<]*)<\/p>/u.exec(html)?.[1] ?? null;
const unreadOf = (html: string): string | null =>
  /data-opening-unread="" class="[^"]*"><p[^>]*>([^<]*)<\/p>/u.exec(html)?.[1] ?? null;
/** What stands over a Save that cannot be pressed. */
const heldBy = (html: string): string | null =>
  /data-opening-held="">([^<]*)<\/p>/u.exec(html)?.[1] ?? null;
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
const CARTON = { unitId: 'u-case', unitName: { ar: 'كرتونة', en: 'Carton' } };
const PENS = item({
  id: 'i-2',
  code: 'ITM-00002',
  name: { ar: 'أقلام جاف', en: 'Ballpoint pens' },
  unitName: { ar: 'علبة', en: 'Box' },
});
const TONER = item({ id: 'i-3', code: 'ITM-00003', unitName: { ar: 'قطعة', en: 'Piece' } });
const CHAIR = item({
  id: 'i-4',
  code: 'ITM-00004',
  name: { ar: 'كرسي مكتب', en: 'Office chair' },
  unitName: { ar: 'قطعة', en: 'Piece' },
});

interface Typed {
  item: AdministrationItemDto;
  qty: string;
  cost?: string;
}
const TWELVE: Typed = { item: PENS, qty: '12' };
/** Adds a line to the page `draw` draws, and fills what is given of it. */
const addLine = (n: number, typed: Partial<Typed>, draw: () => string = creating): string => {
  press(ADD);
  draw();
  if (typed.item !== undefined) pickItem(n, typed.item);
  if (typed.qty !== undefined) type(QTY(n), typed.qty);
  if (typed.cost !== undefined) type(COST(n), typed.cost);
  return draw();
};
/** A new opening of the main store counted on the fifteenth, with these lines on it. */
const written = (lines: readonly Partial<Typed>[] = [TWELVE]): string => {
  creating();
  pickStore(STORE);
  type(DATE, '2026-12-15');
  let html = creating();
  lines.forEach((typed, index) => {
    html = addLine(index + 1, typed);
  });
  return html;
};
/** What `written` sends of its one line. */
const SENT = { itemId: 'i-2', unitId: 'u-pcs', qty: 12 };

describe('the page', () => {
  it('is titled for what it does, under the module, the stock and the register', () => {
    const last = (html: string): string | undefined =>
      /<span[^>]*>([^<]*)<\/span>\s*<\/li>\s*<\/ol>/u.exec(html)?.[1];
    const fresh = creating();
    expect(fresh).toMatch(new RegExp(`<h1[^>]*>${ar(`${P}.create`)}</h1>`, 'u'));
    expect(last(fresh)).toBe(ar(`${REQUEST}.editor.newCrumb`));
    afresh();
    const stored = editing();
    expect(stored).toMatch(new RegExp(`<h1[^>]*>${ar(`${E}.editTitle`)}</h1>`, 'u'));
    expect(last(stored)).toBe(ar(`${STOCK}.unnumbered`));
    for (const html of [fresh, stored]) {
      for (const href of ['/administration', '/administration/stock', REGISTER]) {
        expect(html).toContain(`href="${href}"`);
      }
      expect([...html.matchAll(/<h3[^>]*>([^<]*)<\/h3>/gu)].map((m) => m[1])).toEqual([
        ar(`${P}.sections.opening`),
        ar(`${STOCK}.sections.lines`),
      ]);
    }
  });

  it('says who posts it over the form, and what is left out over its lines, on a new one and a draft', () => {
    const PREPARES = 'من يكتب الرصيد الافتتاحي أو يعدّله لا يرحّله — يرحّله شخص آخر.';
    const ON_ORDER =
      'لا تُدرج ما ورد على أمر شراء لم يُرحَّل إذن استلامه بعد، فترحيله يضيفه إلى الرصيد.';
    const noted = (html: string, name: string): string | undefined =>
      new RegExp(`<p role="note" data-opening-note="${name}"[^>]*>([^<]*)</p>`, 'u').exec(
        html,
      )?.[1];
    for (const draw of [creating, editing]) {
      afresh();
      const html = draw();
      expect(noted(html, 'prepares')).toBe(PREPARES);
      expect(noted(html, 'onOrder')).toBe(ON_ORDER);
      const at = [
        'data-opening-note="prepares"',
        ar(`${P}.sections.opening`),
        `</h3>`,
        `>${ar(`${STOCK}.sections.lines`)}</h3>`,
        'data-opening-note="onOrder"',
        ADD,
      ].map((mark) => html.lastIndexOf(mark));
      expect(at).not.toContain(-1);
      expect(at[0]).toBeLessThan(html.indexOf(`>${ar(`${P}.sections.opening`)}</h3>`));
      expect(at[4]).toBeGreaterThan(at[3] ?? 0);
      expect(at[4]).toBeLessThan(at[5] ?? 0);
    }
  });

  it('draws no form where the server offers no edit, and says why with the way back', () => {
    const reason = ar(`${P}.reasons.outOfReach`);
    for (const [opening, name, words] of [
      [openingPosted(), 'OB-2026-000001', false],
      [openingDraft({ availableActions: [act('edit', OPEN, 'outOfReach')] }), 'unnumbered', true],
      [openingCancelled(), 'noNumber', false],
    ] as const) {
      afresh();
      const html = editing(opening);
      expect(html).not.toContain('<form');
      expect(html).toContain(ar(`${E}.notEditable`));
      const label = name.startsWith('OB') ? name : ar(`${STOCK}.${name}`);
      expect(html).toMatch(new RegExp(`href="${REGISTER}/ob-1"[^>]*>${label}</a>`, 'u'));
      expect(html.includes(reason)).toBe(words);
    }
  });

  it('waits for the draft, and says a read that failed, with a retry, only while nothing is held', () => {
    expect(editing(null)).not.toContain(RETRY);
    const unread = editing(null, { failing: [AT], failure: crashed });
    expect(unread).not.toContain('<form');
    expect(unread).toContain(RETRY);
  });

  it('says over the form it keeps that the draft could not be read again, and asks once more', async () => {
    expect(unreadOf(editing())).toBeNull();
    const html = editing(DRAFT, { failing: [AT], failure: crashed });
    expect(html).toContain('<form');
    expect(unreadOf(html)).toBe(ar(`${E}.unread`));
    read.mockResolvedValue(DRAFT);
    press(RETRY);
    await vi.waitFor(() => expect(read).toHaveBeenCalledWith('ob-1'));
  });

  it('is mounted afresh for each opening', () => {
    expect(SOURCE).toContain('return <StoredOpening key={id} id={id} />;');
  });

  it('stays, with what was typed, once the draft is posted or cancelled: Save says why it is held', async () => {
    for (const ended of [openingPosted(), openingCancelled()]) {
      afresh();
      editing();
      type('opening-notes', 'جرد جديد');
      const moved = editing(ended);
      expect(moved).toContain('جرد جديد</textarea>');
      const status = ar(`administration.postingStatus.${ended.status}`);
      expect(alertOf(moved)).toBe(ar(`${E}.movedOn`, { status }));
      // Its record opens in a tab of its own: what was typed is still here to be read.
      expect(moved).toMatch(
        new RegExp(
          `<a (?=[^>]*target="_blank")[^>]*href="${REGISTER}/ob-1"[^>]*>${ar(`${E}.record`)}</a>`,
          'u',
        ),
      );
      // The alert is a long form away from Save, whose tooltip a phone never shows.
      expect(heldBy(moved)).toBe(ar(`${E}.notEditable`));
      expect(moved.indexOf('data-opening-held')).toBeGreaterThan(moved.indexOf(ADD));
      expect(save()).toMatchObject({ disabled: true, title: ar(`${E}.notEditable`) });
      await pressSave();
      expect(update).not.toHaveBeenCalled();
    }
    // The trail over the title names it as it is now: it took its number as it was posted.
    afresh();
    editing();
    expect(editing(openingPosted())).toContain('>OB-2026-000001</');
    const away = editing(
      openingDraft({ version: 4, availableActions: [act('edit', OPEN, 'outOfReach')] }),
    );
    expect(alertOf(away)).toBe(ar(`${P}.reasons.outOfReach`));
    // Offered again, it is as it was.
    const again = editing();
    expect([alertOf(again), heldBy(again)]).toEqual([null, null]);
    expect(save()).toMatchObject({ disabled: false });
  });

  it('is left for the register or for the record by «إلغاء»', () => {
    creating();
    press(ar('common.cancel'));
    expect(page.navigate).toHaveBeenLastCalledWith(REGISTER);
    afresh();
    editing();
    press(ar('common.cancel'));
    expect(page.navigate).toHaveBeenLastCalledWith(`${REGISTER}/ob-1`);
  });
});

describe('the store', () => {
  it('is asked of a new opening among those its writer may open, and not filled in for one', () => {
    const html = creating({ seed: [[writableWarehousesKey('openingBalance'), [writableStore()]]] });
    expect(page.stores).toHaveLength(1);
    expect(page.stores[0]).toMatchObject({ writableFor: 'openingBalance', value: null });
    expect(html).not.toContain('CAI-01');
    pickStore(STORE);
    expect(creating()).toContain('مخزن القاهرة الرئيسي (CAI-01)');
  });

  it('keeps every line when another is chosen', () => {
    written([
      { ...TWELVE, cost: '7.5' },
      { item: TONER, qty: '3' },
    ]);
    pickStore(ALEX);
    const after = creating();
    expect(keysOf(after)).toEqual(['new-1', 'new-2']);
    expect([box(QTY(1)).value, box(COST(1)).value, box(QTY(2)).value]).toEqual(['12', '7.5', '3']);
    expect(box(DATE).value).toBe('2026-12-15');
  });

  it('is text on a stored draft, which keeps its own for good', () => {
    const html = editing();
    expect(page.stores).toEqual([]);
    const at = html.split('data-opening-store="">')[1]?.split('</div>')[0] ?? '';
    expect(text(at.replaceAll('<', ' <')).replace(/\s+/gu, ' ')).toBe(
      'المخزن مخزن القاهرة الرئيسي CAI-01 — القاهرة',
    );
    expect(at).toMatch(/<span dir="ltr"[^>]*>CAI-01<\/span>/u);
  });
});

describe('the count date', () => {
  const FUTURE = ar(`${P}.refusals.future`);

  it('is asked for and filled in by nobody, and is the draft’s own on an edit', () => {
    creating();
    expect(box(DATE)).toMatchObject({ type: 'date', value: '', max: cairoYmd(new Date()) });
    afresh();
    editing();
    expect(box(DATE).value).toBe('2026-12-15');
  });

  it('may be today in Cairo and no later day, which is said before any save and holds it', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-15T23:30:00.000Z') });
    try {
      written();
      // Half past one in the morning of the sixteenth in Cairo.
      expect(box(DATE).max).toBe('2026-12-16');
      type(DATE, '2026-12-16');
      expect(under(creating(), DATE)).toBeNull();
      type(DATE, '2026-12-17');
      expect(under(creating(), DATE)).toEqual(['red', FUTURE]);
      await pressSave();
      const held = creating();
      expect(create).not.toHaveBeenCalled();
      expect(missing(held)).toContain(ar(`${P}.fields.asOfDate`));
      expect(under(held, DATE)).toEqual(['red', FUTURE]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('refused by the server says the same there, until another day is written', async () => {
    const refusal = refusedBy([{ field: 'asOfDate', code: 'future' }]);
    create.mockRejectedValueOnce(refusal);
    written();
    await pressSave();
    const html = creating();
    expect(under(html, DATE)).toEqual(['red', FUTURE]);
    expect(times(html, FUTURE)).toBe(1);
    expect(alertOf(html)).toBe(errorMessage(refusal, 'ar'));
    type(DATE, '2026-12-14');
    const answered = creating();
    expect(answered).not.toContain(FUTURE);
    expect(alertOf(answered)).toBeNull();
  });

  it('holds Save for a year not in four digits, and says that of it, not that no day is there', async () => {
    const SHORT = ar(`${E}.shortYear`);
    for (const day of ['0026-12-15', '0226-12-15']) {
      afresh();
      written();
      type(DATE, day);
      // Each year is a short one while it is typed, so nothing is said before Save asks for it.
      expect(under(creating(), DATE), day).toBeNull();
      await pressSave();
      const held = creating();
      expect(create, day).not.toHaveBeenCalled();
      expect(under(held, DATE), day).toEqual(['red', SHORT]);
      expect(missing(held), day).toContain(ar(`${P}.fields.asOfDate`));
      type(DATE, '2026-12-15');
      expect(under(creating(), DATE), day).toBeNull();
    }
    // An empty one is asked for as any box is.
    type(DATE, '');
    expect(under(creating(), DATE)).toEqual(['red', ar('common.validation.required')]);
  });
});

describe('a line', () => {
  it('asks for its item, its quantity and what one cost, in that order, and may say more', () => {
    expect(creating()).toContain(ar(`${E}.noLines`));
    press(ADD);
    const html = creating();
    expect(html).not.toContain(ar(`${E}.noLines`));
    const card = cardOf(html, 'new-1');
    const order = [ITEM(1), QTY(1), COST(1), NOTES(1)].map((name) =>
      card.indexOf(`aria-label="${name}"`),
    );
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    // The label is the basis of the cost itself, and is not marked as required.
    expect(card).toMatch(/>تكلفة الوحدة قبل الضريبة<\/label>/u);
    // The item and the quantity are, and over the lines the store and the day.
    const REQUIRED = '<span class="text-red-500"> *</span>';
    expect(times(card, REQUIRED)).toBe(2);
    expect(times(html, REQUIRED)).toBe(4);
    expect(under(html, COST(1))).toEqual(['slate', ar(`${P}.lines.costHintNoUnit`)]);
  });

  it('picks its item among the stocked ones not retired, named with its unit once picked', () => {
    creating();
    press(ADD);
    creating();
    expect(itemBox(1)).toMatchObject({ offers: 'stockedActive', value: '' });
    pickItem(1, PENS);
    const html = creating();
    expect(itemBox(1)).toMatchObject({ value: 'i-2', valueLabel: itemPickerLabel(PENS, 'ar') });
    expect(under(html, QTY(1))).toEqual([
      'slate',
      ar(`${REQUEST}.editor.qtyHint`, { unit: 'علبة' }),
    ]);
    expect(under(html, COST(1))).toEqual(['slate', ar(`${P}.lines.costHint`, { unit: 'علبة' })]);
  });

  it('is numbered on its card and in the names of its boxes, and is taken off by its own button', () => {
    const html = editing();
    expect(keysOf(html)).toEqual(['ol-1', 'ol-2']);
    for (const [index, key] of ['ol-1', 'ol-2'].entries()) {
      const card = cardOf(html, key);
      expect(card).toContain(ar(`${REQUEST}.editor.line`, { n: digits(index + 1) }));
      for (const name of [ITEM, QTY, COST, NOTES, REMOVE]) {
        expect(card, name(index + 1)).toContain(name(index + 1));
      }
    }
    press(REMOVE(1));
    const left = editing();
    expect(keysOf(left)).toEqual(['ol-2']);
    expect(cardOf(left, 'ol-2')).toContain(QTY(1));
  });

  it('holds a cost of two decimals, left out when empty and sent when it is 0', async () => {
    create.mockResolvedValue(DRAFT);
    written([{ ...TWELVE, cost: '1200.456' }]);
    // Read as money is, and kept as it is sent.
    expect(creating()).toContain('value="1,200.45"');
    await pressSave();
    expect(create.mock.lastCall?.[0].lines).toEqual([{ ...SENT, unitCost: 1200.45 }]);
    for (const [cost, sent] of [
      ['0', { ...SENT, unitCost: 0 }],
      ['', SENT],
    ] as const) {
      afresh();
      written([{ ...TWELVE, cost }]);
      await pressSave();
      expect(create.mock.lastCall?.[0].lines, cost).toEqual([sent]);
    }
  });

  it('says of a cost larger than an amount may be that it is, and holds Save', async () => {
    const tooLarge = ar('administration.rfqs.quotations.errors.amount');
    const html = written([{ ...TWELVE, cost: '9'.repeat(16) }]);
    expect(under(html, COST(1))).toEqual(['red', tooLarge]);
    await pressSave();
    const held = creating();
    expect(create).not.toHaveBeenCalled();
    expect(missing(held)).toContain(COST(1));
    expect(red(held)).toBe(1);
    type(COST(1), '9');
    expect(under(creating(), COST(1))?.[0]).toBe('slate');
  });

  it('of an item an earlier line has says so before any save, and holds it until one of them goes', async () => {
    const TWICE = ar(`${P}.refusals.duplicateItem`);
    const html = written([TWELVE, { item: TONER, qty: '3' }, { item: PENS, qty: '5' }]);
    expect(times(html, TWICE)).toBe(1);
    expect(cardOf(html, 'new-3')).toContain(TWICE);
    expect([1, 2, 3].map((n) => itemBox(n).error)).toEqual([false, false, true]);
    await pressSave();
    const held = creating();
    expect(create).not.toHaveBeenCalled();
    expect(missing(held)).toContain(boxOf(3, `${STOCK}.lines.item`));
    expect(missing(held)).not.toContain(boxOf(1, `${STOCK}.lines.item`));
    // The first one gone, the one left is the item's only line.
    press(REMOVE(1));
    expect(creating()).not.toContain(TWICE);
    create.mockResolvedValue(DRAFT);
    await pressSave();
    expect(create).toHaveBeenCalledOnce();
  });
});

describe('an item counted in another unit since', () => {
  const qtyWas = (qty: number, unit: string): string =>
    ar(`${STOCK}.lines.qtyWas`, { qty: digits(qty), unit, now: 'كرتونة' });
  const costWas = (cost: number, unit: string): string =>
    ar(`${P}.lines.costWas`, { cost: formatMoney(cost, 'EGP', 'ar'), unit, now: 'كرتونة' });
  /** A save refused for the units of the items sent at these places. */
  const unitChanged = (...lines: number[]): ApiError =>
    refusedBy(
      lines.map((line) => ({ field: `lines.${String(line)}.itemId`, code: 'unitChanged' })),
      ErrorCodes.ADMINISTRATION_ITEM_UNIT_CHANGED,
    );
  /** What the alert says of one of them. */
  const ofUnit = ({ name }: AdministrationItemDto): string =>
    ar('administration.rfqs.refusals.onItem', {
      item: isolatedLabel(name.ar),
      words: ar(`${P}.refusals.unitChanged`),
    });

  it('has both figures asked for again on a stored line, each saying what it was', async () => {
    const recounted = openingDraft({
      lines: [
        { ...PAPER, qty: 1200, unitNow: CARTON },
        { ...BOXES, unitNow: CARTON },
      ],
    });
    const html = editing(recounted);
    expect([QTY(1), COST(1), QTY(2), COST(2)].map((name) => box(name).value)).toEqual(
      Array(4).fill(''),
    );
    expect(under(html, QTY(1))).toEqual(['amber', qtyWas(1200, 'رزمة')]);
    expect(under(html, COST(1))).toEqual(['amber', costWas(180, 'رزمة')]);
    // No cost was written there, so there is none to write again.
    expect(under(html, QTY(2))).toEqual(['amber', qtyWas(12, 'علبة')]);
    const inCartons = ar(`${P}.lines.costHint`, { unit: 'كرتونة' });
    expect(under(html, COST(2))).toEqual(['slate', inCartons]);
    await pressSave();
    expect(update).not.toHaveBeenCalled();
    const asked = editing(recounted);
    expect(missing(asked)).toContain(QTY(1));
    expect(missing(asked)).not.toContain(COST(1));
    // It is still said what stood there, where «حقل مطلوب» would be; the cost is advice alone.
    expect(under(asked, QTY(1))).toEqual(['red', qtyWas(1200, 'رزمة')]);
    expect(under(asked, COST(1))).toEqual(['amber', costWas(180, 'رزمة')]);
    type(QTY(1), '30');
    type(QTY(2), '1');
    const counted = editing(recounted);
    // The quantity written, the cost is said still, until one is typed; and holds nothing.
    expect(under(counted, QTY(1))?.[0]).toBe('slate');
    expect(under(counted, COST(1))).toEqual(['amber', costWas(180, 'رزمة')]);
    type(COST(1), '7000');
    expect(under(editing(recounted), COST(1))).toEqual(['slate', inCartons]);
    update.mockResolvedValue(recounted);
    await pressSave();
    expect(update.mock.lastCall?.[1].lines).toEqual([
      { itemId: PAPER.itemId, unitId: 'u-case', qty: 30, unitCost: 7000 },
      { itemId: 'i-2', unitId: 'u-case', qty: 1, notes: BOXES.notes },
    ]);
  });

  it('says so without the figures where a unit cannot be read', () => {
    const changed = ar(`${P}.refusals.unitChanged`);
    const lines: Line[] = [{ ...PAPER, unitName: null, unitNow: CARTON }];
    const html = editing(openingDraft({ lines }));
    expect(under(html, QTY(1))).toEqual(['amber', changed]);
    expect(under(html, COST(1))).toEqual(['amber', changed]);
  });

  it('is picked again where the save was refused for it, and both are written anew', async () => {
    create.mockRejectedValueOnce(unitChanged(0));
    written([{ ...TWELVE, cost: '7.5' }]);
    await pressSave();
    const refused = creating();
    expect(cardOf(refused, 'new-1')).toContain(ar(`${E}.pickAgain`));
    expect(alertOf(refused)).toBe(ofUnit(PENS));
    pickItem(1, { ...PENS, ...CARTON });
    const again = creating();
    expect(cardOf(again, 'new-1')).not.toContain(ar(`${E}.pickAgain`));
    expect(under(again, QTY(1))).toEqual(['amber', qtyWas(12, 'علبة')]);
    expect(under(again, COST(1))).toEqual(['amber', costWas(7.5, 'علبة')]);
    // Of no item, no unit is said, and none has changed.
    (itemBox(1).onChange as (id: string, label: string, item: null) => void)('', '', null);
    const none = creating();
    expect(itemBox(1).value).toBe('');
    expect(under(none, QTY(1))).toBeNull();
    expect(under(none, COST(1))).toEqual(['slate', ar(`${P}.lines.costHintNoUnit`)]);
    // The first unit's item picked, both figures are back.
    pickItem(1, PENS);
    creating();
    expect([box(QTY(1)).value, box(COST(1)).value]).toEqual(['12', '7.5']);
  });

  it('is named over the form in the opening’s own words, each item until it is picked again', async () => {
    create.mockRejectedValueOnce(unitChanged(0, 2));
    written([TWELVE, { item: TONER, qty: '3' }, { item: CHAIR, qty: '2' }]);
    await pressSave();
    // The code's own sentence is for a document that is approved, and asks for the quantity alone.
    expect(alertOf(creating())).toBe(`${ofUnit(PENS)}\n${ofUnit(CHAIR)}`);
    // A quantity written again answers nothing: the line still holds the unit it was picked in.
    type(QTY(1), '9');
    expect(alertOf(creating())).toBe(`${ofUnit(PENS)}\n${ofUnit(CHAIR)}`);
    pickItem(1, { ...PENS, ...CARTON });
    expect(alertOf(creating())).toBe(ofUnit(CHAIR));
    pickItem(3, { ...CHAIR, ...CARTON });
    expect(alertOf(creating())).toBeNull();
  });

  it('says of a quantity not written yet nothing of what it was, beside a cost that was', () => {
    written([{ ...TWELVE, qty: '', cost: '7.5' }]);
    pickItem(1, { ...PENS, ...CARTON });
    const html = creating();
    expect(under(html, QTY(1))).toEqual([
      'slate',
      ar(`${REQUEST}.editor.qtyHint`, { unit: 'كرتونة' }),
    ]);
    expect(under(html, COST(1))).toEqual(['amber', costWas(7.5, 'علبة')]);
  });

  it('keeps nothing of a cost that was no amount', () => {
    written([{ ...TWELVE, cost: '9'.repeat(16) }]);
    pickItem(1, { ...PENS, ...CARTON });
    const html = creating();
    expect(under(html, COST(1))).toEqual(['slate', ar(`${P}.lines.costHint`, { unit: 'كرتونة' })]);
    expect(html).not.toContain('NaN');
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
    expect(red(html)).toBe(6);
    expect(save()).toMatchObject({ disabled: false });
    const names = [ar(`${STOCK}.fields.warehouse`), ar(`${P}.fields.asOfDate`)];
    for (const n of [1, 2]) names.push(ITEM(n), QTY(n));
    expect(missing(html)).toContain(names.join(ar('common.validation.separator')));
    // Each goes as it is answered.
    pickStore(STORE);
    type(DATE, '2026-12-15');
    type(QTY(1), '4');
    expect(red(creating())).toBe(3);
  });

  it('takes a whole quantity from 1 to a million, and says so under one that is not', async () => {
    const whole = ar(`${REQUEST}.errors.wholeQty`);
    expect(under(written([{ ...TWELVE, qty: '0' }]), QTY(1))).toEqual(['red', whole]);
    await pressSave();
    expect(create).not.toHaveBeenCalled();
    expect(missing(creating())).toContain(QTY(1));
  });

  it('sends the store, the day and the lines of a new opening, says so and opens its record', async () => {
    create.mockResolvedValue(DRAFT);
    written([TWELVE, { item: TONER, qty: '3', cost: '950' }]);
    type('opening-notes', ' بعد الجرد ');
    type(NOTES(2), 'رف ٣');
    creating();
    await pressSave();
    expect(create).toHaveBeenCalledExactlyOnceWith({
      warehouseId: STORE.warehouseId,
      asOfDate: '2026-12-15',
      notes: 'بعد الجرد',
      lines: [SENT, { itemId: 'i-3', unitId: 'u-pcs', qty: 3, unitCost: 950, notes: 'رف ٣' }],
    });
    expect(success).toHaveBeenCalledExactlyOnceWith(ar('administration.rfqs.created'));
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith(`${REGISTER}/ob-1`);
  });

  it('takes a draft of its store and its day alone, whose lines may come later', async () => {
    create.mockResolvedValue(DRAFT);
    written([]);
    await pressSave();
    expect(create).toHaveBeenCalledExactlyOnceWith({
      warehouseId: STORE.warehouseId,
      asOfDate: '2026-12-15',
      lines: [],
    });
  });

  it('sends of a stored draft what changed alone, with its version, and never its store', async () => {
    update.mockResolvedValue(DRAFT);
    editing();
    type('opening-notes', '');
    type(DATE, '2026-12-14');
    editing();
    await pressSave();
    expect(update).toHaveBeenLastCalledWith('ob-1', {
      asOfDate: '2026-12-14',
      notes: null,
      version: 2,
    });
    expect(success).toHaveBeenLastCalledWith(ar(`${P}.updated`));
    expect(page.navigate).toHaveBeenLastCalledWith(`${REGISTER}/ob-1`);
    // Its lines go whole once one of them differs.
    afresh();
    editing();
    type(COST(2), '7.5');
    editing();
    await pressSave();
    expect(update).toHaveBeenLastCalledWith('ob-1', {
      lines: [
        { itemId: PAPER.itemId, unitId: PAPER.unitId, qty: 40, unitCost: 180 },
        { itemId: 'i-2', unitId: 'u-box', qty: 12, unitCost: 7.5, notes: BOXES.notes },
      ],
      version: 2,
    });
  });

  it('sends nothing of a stored draft left as it was, and goes back to its record without a word', async () => {
    editing();
    await pressSave();
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith(`${REGISTER}/ob-1`);
    // What was typed and put back changes nothing either.
    afresh();
    editing();
    type(QTY(1), '45');
    editing();
    type(QTY(1), ' 40');
    editing();
    await pressSave();
    expect(page.navigate).toHaveBeenCalledTimes(2);
    expect(update).not.toHaveBeenCalled();
    expect(success).not.toHaveBeenCalled();
  });

  it('sends one alone of two presses, however soon the second comes', async () => {
    let answer: (opening: Detail) => void = () => undefined;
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
    afresh();
    update.mockRejectedValue(crashed);
    editing();
    type(QTY(1), '6');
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
    afresh();
    page.navigate.mockClear();
    update.mockResolvedValue(undefined);
    editing();
    type(QTY(1), '6');
    editing();
    await pressSave();
    expect(success).toHaveBeenLastCalledWith(ar(`${P}.updated`), gone);
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith('/administration');
  });

  it('adds no line past the hundredth, and says where the rest goes', () => {
    const lines = (count: number): Line[] =>
      Array.from({ length: count }, (_, i) =>
        openingLine({ lineId: `ol-${String(i)}`, itemId: `i-${String(i)}` }),
      );
    const adding = (): unknown => page.buttons.find((props) => named(props, ADD))?.disabled;
    const full = ar(`${E}.linesFull`);
    expect(editing(openingDraft({ lines: lines(99) }))).not.toContain(full);
    expect(adding()).toBe(false);
    afresh();
    expect(editing(openingDraft({ lines: lines(100) }))).toContain(full);
    expect(adding()).toBe(true);
    expect(full).toBe(
      'يتسع الرصيد الافتتاحي لمئة بند على الأكثر — اكتب الباقي في رصيد افتتاحي ثانٍ للمخزن نفسه.',
    );
  });
});

describe('a save answered after the reader left', () => {
  const NOT_STOCKED = `${STOCK}.refusals.notStocked`;
  const notStocked = refusedBy([{ field: 'lines.0.itemId', code: 'notStocked' }]);
  const toastOf = (title: string, act: string): string =>
    ar(`${REQUEST}.refusals.${title}`, { act: ar(act) });
  /** A draft has no number, so it goes by its store. */
  const OF = `${isolatedLabel(STORE.name.ar)}: `;

  it('says that it was taken, and takes them nowhere', async () => {
    let answer: (opening: Detail) => void = () => undefined;
    for (const [draw, out] of [
      [() => written(), create],
      [
        () => {
          editing();
          type(QTY(1), '6');
          editing();
        },
        update,
      ],
    ] as const) {
      afresh();
      success.mockClear();
      out.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
      draw();
      page.submit?.();
      await vi.waitFor(() => expect(out).toHaveBeenCalled());
      page.here.current = false;
      answer(DRAFT);
      await settled();
      expect(success).toHaveBeenCalledOnce();
    }
    expect(page.navigate).not.toHaveBeenCalled();
  });

  it('says why a new one was refused, by its store and its item, or where one unanswered may be', async () => {
    const onItem = ar('administration.rfqs.refusals.onItem', {
      item: isolatedLabel(PENS.name.ar),
      words: ar(NOT_STOCKED),
    });
    for (const [error, title, said] of [
      [notStocked, 'notDoneTitle', onItem],
      [crashed, 'unconfirmedTitle', ar(`${E}.recordUnknown`)],
    ] as const) {
      afresh();
      written();
      create.mockReset().mockRejectedValue(error);
      page.submit?.();
      page.here.current = false;
      await settled();
      expect(failed).toHaveBeenLastCalledWith(toastOf(title, `${P}.create`), OF + said);
      expect(alertOf(creating())).toBeNull();
    }
  });

  it('says why an edit was, whether the draft can be read again by then or not', async () => {
    const onItem = ar('administration.rfqs.refusals.onItem', {
      item: isolatedLabel(PAPER.itemName.ar),
      words: ar(NOT_STOCKED),
    });
    for (const [error, reread, title, said] of [
      [notStocked, null, 'notDoneTitle', onItem],
      [crashed, null, 'unconfirmedTitle', ar(`${REQUEST}.refusals.unconfirmed`)],
      [stale, true, 'notDoneTitle', ar(`${REQUEST}.refusals.movedBefore`)],
      [stale, false, 'notDoneTitle', ar(`${REQUEST}.refusals.movedBefore`)],
    ] as const) {
      let again: () => void = () => undefined;
      afresh();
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
      expect(failed).toHaveBeenCalledExactlyOnceWith(toastOf(title, `${E}.editTitle`), OF + said);
    }
    expect(page.navigate).not.toHaveBeenCalled();
  });

  it('is not called refused where a save before it, never answered, may be what moved the draft', async () => {
    update.mockRejectedValueOnce(crashed).mockRejectedValueOnce(stale);
    editing();
    type(QTY(1), '6');
    editing();
    await pressSave();
    editing();
    page.submit?.();
    page.here.current = false;
    await settled();
    expect(read).not.toHaveBeenCalled();
    expect(failed).toHaveBeenCalledExactlyOnceWith(
      toastOf('unconfirmedTitle', `${E}.editTitle`),
      OF + ar(`${REQUEST}.refusals.unconfirmed`),
    );
  });

  it('is called refused again once the draft was read since, for that settled the one unanswered', async () => {
    update.mockRejectedValueOnce(crashed).mockRejectedValueOnce(stale).mockRejectedValueOnce(stale);
    read.mockResolvedValue(DRAFT);
    editing();
    type(QTY(1), '6');
    editing();
    await pressSave();
    editing();
    await pressSave();
    await vi.waitFor(() => expect(alertOf(editing())).toBe(ar(`${E}.stale`)));
    page.submit?.();
    page.here.current = false;
    await settled();
    expect(failed).toHaveBeenCalledExactlyOnceWith(
      toastOf('notDoneTitle', `${E}.editTitle`),
      OF + ar(`${REQUEST}.refusals.movedBefore`),
    );
  });
});

/** The link of a lost create, to the drafts whatever the register last remembered. */
const DRAFTS_LINK = new RegExp(
  `<a (?=[^>]*target="_blank")[^>]*href="${REGISTER}\\?status=draft"[^>]*>${ar(`${P}.title`)}</a>`,
  'u',
);

describe('a refused save', () => {
  const NOT_STOCKED = ar(`${STOCK}.refusals.notStocked`);
  const MOVED = ar(`${P}.refusals.alreadyMoved`);
  const notStocked = (line: number): ApiError =>
    refusedBy([{ field: `lines.${String(line)}.itemId`, code: 'notStocked' }]);
  const THREE = [TWELVE, { item: TONER, qty: '3' }, { item: CHAIR, qty: '2' }];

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
    pickItem(2, item({ id: 'i-9', code: 'ITM-00009' }));
    const answered = creating();
    expect(answered).not.toContain(NOT_STOCKED);
    expect(alertOf(answered)).toBeNull();
  });

  it('of a stored draft is said beside its line too, by the place it was sent at', async () => {
    const refusal = refusedBy(
      [{ field: 'lines.1.itemId', code: 'alreadyMoved' }],
      ErrorCodes.ADMINISTRATION_OPENING_BALANCE_NOT_FIRST,
    );
    update.mockRejectedValueOnce(refusal);
    editing();
    type(QTY(2), '14');
    editing();
    await pressSave();
    const html = editing();
    expect(cardOf(html, 'ol-2')).toContain(MOVED);
    expect(times(html, MOVED)).toBe(1);
    expect(alertOf(html)).toBe(errorMessage(refusal, 'ar'));
    pickItem(2, CHAIR);
    const answered = editing();
    expect(answered).not.toContain(MOVED);
    expect(alertOf(answered)).toBeNull();
  });

  it('for an item that has moved there is answered by another item, or by another store', async () => {
    const moved = refusedBy(
      [{ field: 'lines.0.itemId', code: 'alreadyMoved' }],
      ErrorCodes.ADMINISTRATION_OPENING_BALANCE_NOT_FIRST,
    );
    create.mockRejectedValueOnce(moved);
    written();
    await pressSave();
    const html = creating();
    expect(cardOf(html, 'new-1')).toContain(MOVED);
    expect(alertOf(html)).toBe(errorMessage(moved, 'ar'));
    pickStore(ALEX);
    const elsewhere = creating();
    expect(elsewhere).not.toContain(MOVED);
    expect(alertOf(elsewhere)).toBeNull();
    // The store it was refused for chosen again, it is refused still.
    pickStore(STORE);
    expect(cardOf(creating(), 'new-1')).toContain(MOVED);
  });

  it('gives way to «مذكور في بند سابق» on a line that is now an item’s second', async () => {
    create.mockRejectedValueOnce(notStocked(1));
    written(THREE);
    await pressSave();
    creating();
    pickItem(1, TONER);
    const html = creating();
    expect(cardOf(html, 'new-2')).toContain(ar(`${P}.refusals.duplicateItem`));
    expect(html).not.toContain(NOT_STOCKED);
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

  it('finds its line by its place as sent, though lines went or changed while the save was out', async () => {
    let refuse: (error: ApiError) => void = () => undefined;
    create.mockImplementation(() => new Promise((_, reject) => (refuse = reject)));
    written(THREE);
    page.submit?.();
    await vi.waitFor(() => expect(create).toHaveBeenCalled());
    press(REMOVE(1));
    creating();
    addLine(3, { item: PENS, qty: '1' });
    refuse(notStocked(1));
    await settled();
    const html = creating();
    expect(keysOf(html)).toEqual(['new-2', 'new-3', 'new-4']);
    expect(cardOf(html, 'new-2')).toContain(NOT_STOCKED);
    expect(times(html, NOT_STOCKED)).toBe(1);
    // Of the line that was given another item while it was out, there is nothing to say.
    afresh();
    written(THREE);
    page.submit?.();
    await vi.waitFor(() => expect(create).toHaveBeenCalledTimes(2));
    pickItem(1, item({ id: 'i-9', code: 'ITM-00009' }));
    refuse(notStocked(0));
    await settled();
    const changed = creating();
    expect(changed).not.toContain(NOT_STOCKED);
    expect(alertOf(changed)).toBeNull();
  });

  it('for the store is said at its box while it is chosen, and above the form where it is text', async () => {
    const retired = refusedBy(
      [{ field: 'warehouseId', code: 'inactive' }],
      ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE,
    );
    const elsewhere = refusedBy(
      [{ field: 'branchId', code: 'OUT_OF_REACH' }],
      ErrorCodes.VALIDATION_FAILED,
    );
    for (const [refusal, key] of [
      [retired, `${P}.refusals.warehouseInactive`],
      [elsewhere, `${STOCK}.refusals.branchOutOfReach`],
    ] as const) {
      afresh();
      create.mockRejectedValueOnce(refusal);
      written();
      await pressSave();
      const html = creating();
      expect(times(html, ar(key)), key).toBe(1);
      expect(alertOf(html), key).toBe(errorMessage(refusal, 'ar'));
      expect(page.stores[0]?.error, key).toBe(true);
      pickStore(ALEX);
      const answered = creating();
      expect(answered, key).not.toContain(ar(key));
      expect(alertOf(answered), key).toBeNull();
    }
    afresh();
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
      afresh();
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
    addLine(3, { item: TONER, qty: '6', cost: '950' }, editing);
    await pressSave();
    const lost = editing();
    expect(alertOf(lost)).toBe(errorMessage(crashed, 'ar'));
    expect(lost).not.toMatch(DRAFTS_LINK);
    // It landed, and the next save is judged against what it made.
    const landed: Detail = {
      ...DRAFT,
      version: 3,
      lines: [
        ...DRAFT.lines,
        openingLine({
          lineId: 'ol-3',
          itemId: 'i-3',
          itemCode: TONER.code,
          itemName: TONER.name,
          unitId: TONER.unitId,
          unitName: TONER.unitName,
          qty: 6,
          unitCost: 950,
        }),
      ],
    };
    type('opening-notes', 'جرد جديد');
    editing();
    update.mockRejectedValueOnce(stale);
    read.mockResolvedValue(landed);
    await pressSave();
    await vi.waitFor(() => expect(alertOf(editing(landed))).toBe(ar(`${E}.stale`)));
    expect(keysOf(editing(landed))).toEqual(['ol-1', 'ol-2', 'new-1']);
    update.mockResolvedValue(landed);
    await pressSave();
    expect(update).toHaveBeenLastCalledWith('ob-1', { notes: 'جرد جديد', version: 3 });
  });

  it('is followed by one that is sent though all was put back since: the first may have landed', async () => {
    update.mockRejectedValueOnce(crashed).mockRejectedValueOnce(stale);
    editing();
    type(QTY(1), '41');
    editing();
    await pressSave();
    editing();
    type(QTY(1), '40');
    editing();
    const landed: Detail = { ...DRAFT, version: 3, lines: [{ ...PAPER, qty: 41 }, BOXES] };
    read.mockResolvedValue(landed);
    await pressSave();
    expect(update).toHaveBeenLastCalledWith('ob-1', { version: 2 });
    await vi.waitFor(() => expect(alertOf(editing(landed))).toBe(ar(`${E}.stale`)));
    expect(box(QTY(1)).value).toBe('40');
    expect(page.navigate).not.toHaveBeenCalled();
    update.mockResolvedValue(landed);
    await pressSave();
    const body = update.mock.lastCall?.[1];
    expect([body?.version, body?.lines?.[0]?.qty]).toEqual([3, 40]);
  });
});

describe('a save judged against a draft that has moved on', () => {
  /** Someone else counted the pens again, took nothing off, moved the day and put a chair in. */
  const NEWER: Detail = {
    ...DRAFT,
    version: 5,
    asOfDate: '2026-12-10',
    notes: 'راجعه المشرف',
    lines: [
      { ...PAPER, unitCost: 175 },
      { ...BOXES, qty: 14 },
      openingLine({ lineId: 'ol-9', itemId: 'i-4', itemCode: CHAIR.code, qty: 8, unitCost: null }),
    ],
  };
  /** The first line's quantity typed and saved, the save refused as stale. */
  const refusedAsStale = (): void => {
    update.mockRejectedValueOnce(stale);
    editing();
    type(QTY(1), '45');
    editing();
    page.submit?.();
  };

  it('puts both sides’ changes on the page, and the next Save carries them at the new version', async () => {
    read.mockResolvedValue(NEWER);
    refusedAsStale();
    await vi.waitFor(() => expect(alertOf(editing())).toBe(ar(`${E}.stale`)));
    const html = editing(NEWER);
    expect(html).toContain('راجعه المشرف</textarea>');
    expect(box(DATE).value).toBe('2026-12-10');
    expect(keysOf(html)).toEqual(['ol-1', 'ol-2', 'ol-9']);
    expect([QTY(1), COST(1), QTY(2), QTY(3)].map((name) => box(name).value)).toEqual([
      '45',
      '175',
      '14',
      '8',
    ]);
    update.mockResolvedValue(NEWER);
    await pressSave();
    expect(read).toHaveBeenCalledOnce();
    const [id, { lines, ...rest }] = update.mock.lastCall ?? ['', {}];
    expect([id, rest]).toEqual(['ob-1', { version: 5 }]);
    expect(lines?.map(({ itemId, qty, unitCost }) => [itemId, qty, unitCost])).toEqual([
      [PAPER.itemId, 45, 175],
      ['i-2', 14, undefined],
      ['i-4', 8, undefined],
    ]);
  });

  it('leaves an item both sides added on both cards, says the second is one, and waits', async () => {
    read.mockResolvedValue(NEWER);
    update.mockRejectedValueOnce(stale);
    editing();
    addLine(3, { item: CHAIR, qty: '6' }, editing);
    await pressSave();
    await vi.waitFor(() => expect(alertOf(editing(NEWER))).toBe(ar(`${E}.stale`)));
    const html = editing(NEWER);
    expect(keysOf(html)).toEqual(['ol-1', 'ol-2', 'ol-9', 'new-1']);
    expect(cardOf(html, 'new-1')).toContain(ar(`${P}.refusals.duplicateItem`));
    expect(times(html, ar(`${P}.refusals.duplicateItem`))).toBe(1);
    await pressSave();
    expect(update).toHaveBeenCalledOnce();
  });

  it('keeps what was typed when the draft was posted or cancelled, and names what it became', async () => {
    for (const ended of [openingPosted({ version: 5 }), openingCancelled({ version: 5 })]) {
      afresh();
      read.mockReset().mockResolvedValue(ended);
      refusedAsStale();
      const status = ar(`administration.postingStatus.${ended.status}`);
      // The page's own reading is the draft still: what is said came with the form's re-read.
      await vi.waitFor(() => expect(alertOf(editing())).toBe(ar(`${E}.movedOn`, { status })));
      expect(box(QTY(1)).value).toBe('45');
      expect(save()).toMatchObject({ disabled: true, title: ar(`${E}.notEditable`) });
    }
  });

  it('says nothing until the re-read has answered, and keeps what was typed while it was out', async () => {
    let answer: (opening: Detail) => void = () => undefined;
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
    expect(keysOf(html)).toEqual(['ol-1', 'ol-2']);
    expect(box(QTY(1)).value).toBe('45');
    let answer: (opening: Detail) => void = () => undefined;
    read.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    press(RETRY);
    editing();
    // Held while it reads, so a second press asks nothing more.
    const retry = (): Drawn | undefined => page.buttons.find((props) => named(props, RETRY));
    expect(retry()).toMatchObject({ loading: true });
    answer(NEWER);
    await vi.waitFor(() => expect(alertOf(editing())).toBe(ar(`${E}.stale`)));
    expect(keysOf(editing(NEWER))).toEqual(['ol-1', 'ol-2', 'ol-9']);
  });

  it('offers that retry no more once the next Save was refused for something else', async () => {
    const forbidden = new ApiError(ErrorCodes.FORBIDDEN, 'x', 403);
    read.mockRejectedValueOnce(crashed);
    refusedAsStale();
    await vi.waitFor(() => expect(alertOf(editing())).toBe(ar(`${E}.staleUnread`)));
    update.mockRejectedValueOnce(forbidden);
    await pressSave();
    expect(alertOf(editing())).toBe(errorMessage(forbidden, 'ar'));
    expect(page.buttons.some((props) => named(props, RETRY))).toBe(false);
  });

  it('is not sent again past a hundred lines, which only what each side added can reach', async () => {
    const lines = Array.from({ length: 99 }, (_, i) =>
      openingLine({ lineId: `ol-${String(i)}`, itemId: `i-${String(i + 10)}` }),
    );
    const full = openingDraft({ lines });
    read.mockResolvedValue({
      ...full,
      version: 5,
      lines: [...lines, openingLine({ lineId: 'ol-other', itemId: 'i-other' })],
    });
    update.mockRejectedValueOnce(stale);
    const draw = (): string => editing(full);
    draw();
    addLine(100, { item: PENS, qty: '6' }, draw);
    await pressSave();
    await vi.waitFor(() => expect(alertOf(draw())).toBe(ar(`${E}.stale`)));
    const html = draw();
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
