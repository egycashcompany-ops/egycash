// A stock return's editor, proven against what it renders (P6 plan §4.1, §6.6, §9.4; P6.W4b): one form for a
// new return, which starts from a posted issue with no quantity filled in, and for a stored draft, and none
// where nothing is left to come back or the server offers no edit; who brought the goods, who starts as
// whoever received them and may be named again though they left; the issue's lines as its cards, none added
// and none taken off, each asked for its condition and its reason once it is typed on; what may still come
// back, which holds Save where the lines are sent; what is missing named box by box; a refusal beside what it
// names, found by the line that was sent; a form that no later reading closes; and a save that no answer came
// to, or that met a newer draft, never losing what was typed. The rules of the figures and of the merge are
// proven in `lib/stock-return-form.spec.ts`.
//
// The suite runs in node with no DOM, as the stock issue editor's does (`stock-issue-editor-screen.spec.tsx`):
// the states of the page's own components are kept in `page.held` from one drawing to the next, each known by
// the component that asks for it, and the form, its boxes, the people's box and the buttons are watched. So a
// case runs what a press would run, and draws the page again over what it left.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type * as ButtonModule from '../../../shared/ui/Button';
import type * as FormModule from '../../../shared/ui/form';
import type * as QueriesModule from '../api/stock-issues-queries';
import type * as PickerModule from '../components/EmployeePicker';
import type * as ErrorModule from '../components/RecordErrorState';
import {
  ErrorCodes,
  type AdministrationIssueReturnableLinesDto,
  type AdministrationStockReturnDetailDto,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatNumber } from '../../../shared/lib/format';
import { toast } from '../../../shared/ui/toast/toast-store';
import { issueReturnableLinesKey, stockReturnKey } from '../api/administration-keys';
import * as issuesApi from '../api/stock-issues-api';
import { useIssueReturnableLines } from '../api/stock-issues-queries';
import * as returnsApi from '../api/stock-returns-api';
import { isolatedLabel } from '../components/DocumentAttachments';
import { RecordErrorState } from '../components/RecordErrorState';
import { postedIssuesPath } from '../lib/stock-return-view';
import { act } from '../purchase-request-fixtures';
import { ar, renderScreen, text } from '../screen-fixtures';
import { STORE } from '../stock-fixtures';
import {
  comesBack,
  comesBackBox,
  comesBackLine,
  stockReturnCancelled,
  stockReturnDraft,
  stockReturnLine,
  stockReturnPosted,
} from '../stock-return-fixtures';
import { StockReturnEditorPage } from './StockReturnEditorPage';

type Detail = AdministrationStockReturnDetailDto;
type Left = AdministrationIssueReturnableLinesDto;
/** What a box or a button of the page was drawn with. */
type Drawn = Record<string, unknown>;
const page = vi.hoisted(() => ({
  navigate: vi.fn(),
  held: {} as Record<string, unknown[]>,
  asked: {} as Record<string, number>,
  submit: null as (() => void) | null,
  boxes: [] as Drawn[],
  buttons: [] as Drawn[],
  person: null as Drawn | null,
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
vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useNavigate: () => page.navigate,
}));
vi.mock('../components/EmployeePicker', async (importOriginal) => {
  const actual = await importOriginal<typeof PickerModule>();
  return {
    ...actual,
    EmployeePicker: (props: Parameters<typeof actual.EmployeePicker>[0]) => {
      page.person = { ...props };
      return actual.EmployeePicker(props);
    },
  };
});
vi.mock('../components/RecordErrorState', async (importOriginal) => {
  const actual = await importOriginal<typeof ErrorModule>();
  return { ...actual, RecordErrorState: vi.fn(actual.RecordErrorState) };
});
vi.mock('../api/stock-issues-queries', async (importOriginal) => {
  const actual = await importOriginal<typeof QueriesModule>();
  return { ...actual, useIssueReturnableLines: vi.fn(actual.useIssueReturnableLines) };
});
vi.mock('../api/stock-issues-api', async (importOriginal) => ({
  ...(await importOriginal<typeof issuesApi>()),
  getIssueReturnableLines: vi.fn(),
}));
vi.mock('../api/stock-returns-api', async (importOriginal) => ({
  ...(await importOriginal<typeof returnsApi>()),
  getStockReturn: vi.fn(),
  createStockReturn: vi.fn(),
  updateStockReturn: vi.fn(),
}));

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'StockReturnEditorPage.tsx'), 'utf8');

const P = 'administration.stockReturns';
const E = `${P}.editor`;
const BACK = 'administration.supplierReturns';
const STOCK = 'administration.stockAdjustments';
const REQUEST = 'administration.purchaseRequests';
const REGISTER = '/administration/stock-returns';
const ITS_ISSUE = '/administration/stock-issues/si-1';
const CREATE = 'administrationStockReturn.create';
/** The two keys the page asks, and with them the issues': the storekeeper's. */
const WRITES = ['administrationStockReturn.view', CREATE];
const HOLDS = [...WRITES, 'administrationStockIssue.view'];

const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
const read = vi.mocked(returnsApi.getStockReturn);
const readLeft = vi.mocked(issuesApi.getIssueReturnableLines);
const create = vi.mocked(returnsApi.createStockReturn);
const update = vi.mocked(returnsApi.updateStockReturn);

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

/** What may still come back of the issue: 3 reams, 2 boxes and 4 toners. */
const PAPER = comesBackLine();
const PENS = comesBackBox;
const TONER = comesBackLine({
  issueLineId: 'il-3',
  itemId: 'i-3',
  itemCode: 'ITM-00003',
  itemName: { ar: 'حبر طابعة', en: 'Toner' },
  unitName: null,
  issuedQty: 4,
  returnableQty: 4,
});
const ALL = [PAPER, PENS, TONER].map(({ issueLineId }) => issueLineId);
const LEFT = comesBack({ lines: [PAPER, PENS, TONER] });
const NONE = comesBack({ lines: [] });
const LEFT_AT = issueReturnableLinesKey('si-1');
/** Two reams in good order, and a damaged box with words and a note. */
const DRAFT = stockReturnDraft();
const DRAFT_AT = stockReturnKey('rt-1');

interface Read {
  /** What may still come back of the issue, or `unread` where nothing was answered. */
  left?: Left | 'unread';
  keys?: string[];
  failing?: readonly (readonly unknown[])[];
  fetching?: readonly (readonly unknown[])[];
  failure?: Error;
}
const start = (): void => {
  page.asked = {};
  page.boxes = [];
  page.buttons = [];
  page.person = null;
};
const seeded = (left: Left | 'unread') => (left === 'unread' ? [] : [[LEFT_AT, left] as const]);
/** The page of a new return, by what its address asks. */
const creating = (
  { left = LEFT, keys = HOLDS, ...reading }: Read = {},
  asked = '?stockIssueId=si-1',
): string => {
  start();
  return renderScreen({
    element: <StockReturnEditorPage />,
    route: `${REGISTER}/new`,
    path: `${REGISTER}/new${asked}`,
    keys,
    seed: seeded(left),
    ...reading,
  });
};
/** The page of the stored draft, or of nothing read yet. */
const editing = (
  stockReturn: Detail | null = DRAFT,
  { left = LEFT, keys = HOLDS, ...reading }: Read = {},
): string => {
  start();
  return renderScreen({
    element: <StockReturnEditorPage />,
    route: `${REGISTER}/:id/edit`,
    path: `${REGISTER}/rt-1/edit`,
    keys,
    seed: [...(stockReturn === null ? [] : [[DRAFT_AT, stockReturn] as const]), ...seeded(left)],
    ...reading,
  });
};

// ── What is done on it ──────────────────────────────────────────────────────

const digits = (n: number): string => formatNumber(n, 'ar');
const boxOf =
  (key: string) =>
  (n: number): string =>
    ar('administration.rfqs.quotations.lines.box', { n: digits(n), label: ar(key) });
const NOTES = 'stock-return-notes';
const QTY = boxOf(`${STOCK}.lines.qty`);
const CONDITION = boxOf(`${P}.lines.condition`);
const REASON = boxOf(`${BACK}.lines.reasonCode`);
const WORDS = boxOf(`${STOCK}.lines.reason`);
const LINE_NOTES = (n: number): string => ar(`${REQUEST}.editor.lineNotes`, { n: digits(n) });
const RETRY = ar('common.retry');

const named = (props: Drawn, name: string): boolean =>
  [props.id, props['aria-label'], props.children].includes(name);
const drawn = (name: string): Drawn | undefined => page.boxes.find((props) => named(props, name));
const box = (name: string): Drawn => {
  const found = drawn(name);
  if (found === undefined) throw new Error(`no box «${name}»`);
  return found;
};
/** What the quantity of each card says, as last drawn. */
const quantities = (): unknown[] =>
  page.boxes
    .filter((props) => props.rule === 'integer' && props.dir === 'ltr')
    .map((props) => props.value);
/** Types `value` in the box of this id or name, as the last drawing drew it. */
const type = (name: string, value: string): void =>
  (box(name).onChange as (event: unknown) => void)({ target: { value } });
/** Names this person in the people's box, or nobody. */
const name = (id: string, label: string): void =>
  (page.person?.onChange as (id: string, label: string) => void)(id, label);
const press = (button: string): void => {
  const found = page.buttons.find((props) => named(props, button));
  if (found === undefined) throw new Error(`no button «${button}»`);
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
  for (const [at, value] of typed) {
    type(at, value);
    html = draw();
  }
  return html;
};
/** A line said whole: how many, in good order, for they were more than was needed. */
const whole = (n: number, qty: string): readonly (readonly [string, string])[] => [
  [QTY(n), qty],
  [CONDITION(n), 'good'],
  [REASON(n), 'surplus'],
];
const newOf = (typed: readonly (readonly [string, string])[], draw = creating): string =>
  typedOn(draw, typed);

// ── What it says ────────────────────────────────────────────────────────────

const keysOf = (html: string): string[] =>
  [...html.matchAll(/data-stock-return-line="([^"]*)"/gu)].map((m) => m[1] ?? '');
/** One line's markup, by the issue's line. */
const cardOf = (html: string, { issueLineId }: { issueLineId: string }): string =>
  html
    .split('data-stock-return-line="')
    .find((card) => card.startsWith(`${issueLineId}"`))
    ?.split('</li>')[0] ?? '';
/** What is said under a box, and whether as advice, as a refusal or as a hint. */
const under = (html: string, at: string): [tone: string, words: string] | null => {
  const after = html.split(new RegExp(`(?:aria-label|id)="${at}"`, 'u'))[1] ?? '';
  const said = /<p(?: [a-z-]+="true")? class="text-xs text-(\w+)-[^"]*">([^<]*)<\/p>/u.exec(
    after.split(/<label|<\/li>/u)[0] ?? '',
  );
  return said === null ? null : [said[1] ?? '', said[2] ?? ''];
};
/** What is said of a card itself, over its boxes. */
const saidOf = (html: string, line: { issueLineId: string }): string | null =>
  /<\/div><p class="text-xs text-red-[^"]*">([^<]*)<\/p>/u.exec(cardOf(html, line))?.[1] ?? null;
const alertOf = (html: string): string | null =>
  /data-administration-refusal="" class="[^"]*"><p[^>]*>([^<]*)<\/p>/u.exec(html)?.[1] ?? null;
const unreadOf = (html: string): string | null =>
  /data-stock-return-unread="" class="[^"]*"><p[^>]*>([^<]*)<\/p>/u.exec(html)?.[1] ?? null;
/** Whom a button under the emptied box offers, each by what it says of them. */
const againOf = (html: string): string[] =>
  [...html.matchAll(/data-stock-return-again="([^"]*)"/gu)].map((m) => m[1] ?? '');
/** What stands over a Save that cannot be pressed. */
const heldBy = (html: string): string | null =>
  /data-stock-return-held="">([^<]*)<\/p>/u.exec(html)?.[1] ?? null;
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
const absent = new ApiError(ErrorCodes.NOT_FOUND, 'x', 404);
const notPosted = refusedBy([{ field: 'stockIssueId', code: 'notPosted' }]);

const NOTHING_LEFT = 'لم يبقَ في إذن الصرف هذا ما يمكن إرجاعه.';
const OVER_LEFT = (qty: number): string => ar(`${BACK}.lines.overReturnable`, { qty: digits(qty) });
const LINE_NONE = ar(`${BACK}.refusals.qtyNone`);

describe('the page', () => {
  it('is titled for what it does, under the module and the register', () => {
    const last = (html: string): string | undefined =>
      /<span[^>]*>([^<]*)<\/span>\s*<\/li>\s*<\/ol>/u.exec(html)?.[1];
    const fresh = creating();
    expect(fresh).toMatch(/<h1[^>]*>مرتجع صرف جديد<\/h1>/u);
    expect(last(fresh)).toBe(ar(`${REQUEST}.editor.newCrumb`));
    afresh();
    const stored = editing();
    expect(stored).toMatch(new RegExp(`<h1[^>]*>${ar(`${P}.acts.edit`)}</h1>`, 'u'));
    expect(last(stored)).toBe(ar(`${STOCK}.unnumbered`));
    for (const html of [fresh, stored]) {
      for (const href of ['/administration', REGISTER]) expect(html).toContain(`href="${href}"`);
    }
  });

  it('starts from an issue: with none named, it says so and leads to the posted ones', () => {
    for (const asked of ['', '?stockIssueId=']) {
      afresh();
      const html = creating({}, asked);
      expect(html, asked).not.toContain('<form');
      expect(html, asked).toContain('يبدأ مرتجع الصرف من إذن صرف مُرحَّل');
      expect(html, asked).toContain(`href="${postedIssuesPath()}"`);
      expect(html, asked).toContain(`>${ar(`${P}.postedIssues`)}</a>`);
      expect(readLeft).not.toHaveBeenCalled();
    }
    // Whoever may not open the issues is sent to none.
    for (const html of [creating({ keys: WRITES }, ''), creating({ keys: WRITES, left: NONE })]) {
      expect(html).not.toContain('<form');
      expect(html).not.toContain('href="/administration/stock-issues');
    }
  });

  it('opens no new form where nothing may come back, once that was read and not before', () => {
    const none = creating({ left: NONE });
    expect(none).not.toContain('<form');
    expect(none).toContain(NOTHING_LEFT);
    const record = ar('administration.stockIssues.editor.record');
    expect(none).toMatch(new RegExp(`href="${ITS_ISSUE}"[^>]*>${record}</a>`, 'u'));
    for (const reading of [{ left: NONE, fetching: [LEFT_AT] }, { left: 'unread' }] as const) {
      afresh();
      const html = creating(reading);
      expect(html).not.toContain('<form');
      expect(html).not.toContain(NOTHING_LEFT);
      expect(html).not.toContain(RETRY);
    }
    // Nor while it waits for the reader to be online again.
    afresh();
    vi.mocked(useIssueReturnableLines).mockReturnValueOnce({
      data: NONE,
      error: null,
      isFetching: false,
      isPaused: true,
    } as never);
    expect(creating()).not.toContain(NOTHING_LEFT);
  });

  it('says of an issue that is not posted that it takes no return, and offers no retry', () => {
    const shut = (): string => creating({ left: 'unread', failing: [LEFT_AT], failure: notPosted });
    const html = shut();
    expect(html).not.toContain('<form');
    expect(html).toContain('إذن الصرف هذا غير مُرحَّل، فلا يُكتب عليه مرتجع.');
    expect(html).toContain(`href="${ITS_ISSUE}"`);
    expect(html).not.toContain(RETRY);
  });

  it('says a reading that failed as a failure, with a retry, and never as nothing left', async () => {
    for (const left of ['unread', NONE] as const) {
      afresh();
      const html = creating({ left, failing: [LEFT_AT], failure: crashed });
      expect(html).not.toContain('<form');
      expect(html).not.toContain(NOTHING_LEFT);
      expect(html).toContain(RETRY);
    }
    readLeft.mockResolvedValue(LEFT);
    vi.mocked(RecordErrorState).mock.lastCall?.[0].onRetry();
    await vi.waitFor(() => expect(readLeft).toHaveBeenCalledWith('si-1'));
  });

  it('draws no form where the server offers no edit, and says why with the way back', () => {
    const shut = stockReturnDraft({ availableActions: [act('edit', CREATE, 'outOfReach')] });
    for (const [stockReturn, by, why] of [
      [stockReturnPosted(), 'RTN-2027-000001', false],
      [stockReturnCancelled(), ar(`${STOCK}.noNumber`), false],
      [shut, ar(`${STOCK}.unnumbered`), true],
    ] as const) {
      afresh();
      const html = editing(stockReturn);
      expect(html).not.toContain('<form');
      expect(html).toContain(ar(`${E}.notEditable`));
      expect(html).toMatch(new RegExp(`href="${REGISTER}/rt-1"[^>]*>${by}</a>`, 'u'));
      expect(html.includes(ar(`${P}.reasons.outOfReach`)), by).toBe(why);
      // Nor is what may come back asked for, which only a form would show.
      expect(vi.mocked(useIssueReturnableLines).mock.lastCall?.[1]).toBe(false);
    }
    editing();
    expect(vi.mocked(useIssueReturnableLines).mock.lastCall).toEqual(['si-1', true]);
  });

  it('waits for the draft and for what may come back, and says a draft that could not be read', () => {
    for (const html of [editing(null), editing(DRAFT, { left: 'unread' })]) {
      expect(html).not.toContain('<form');
      expect(html).not.toContain(RETRY);
    }
    const unread = editing(null, { failing: [DRAFT_AT], failure: crashed });
    expect(unread).not.toContain('<form');
    expect(unread).toContain(RETRY);
  });

  it('opens a stored draft on its own lines though the issue’s could not be read, and says so', async () => {
    const never = 'تعذّرت قراءة بنود إذن الصرف المتاح إرجاعها، فلا تظهر هنا إلا بنود هذه المسودة.';
    const html = editing(DRAFT, { left: 'unread', failing: [LEFT_AT], failure: crashed });
    expect(keysOf(html)).toEqual(ALL.slice(0, 2));
    expect(unreadOf(html)).toBe(never);
    expect(html).not.toContain(NOTHING_LEFT);
    // The record's own figure stands for it, and nobody is offered as whoever received the goods: whom the
    // draft names is, since that much was read.
    expect(text(cardOf(html, PENS))).toContain(
      ar(`${BACK}.lines.returnableIs`, { qty: digits(2) }),
    );
    name('', '');
    const nobody = editing(DRAFT, { left: 'unread', failing: [LEFT_AT], failure: crashed });
    expect(againOf(nobody)).toEqual(['returnerAgain']);
    readLeft.mockResolvedValue(LEFT);
    press(RETRY);
    await vi.waitFor(() => expect(readLeft).toHaveBeenCalledOnce());
    expect(read).not.toHaveBeenCalled();
    // Asked for again, it is still not known: the box waits, and nothing is called nothing.
    const again = editing(DRAFT, { left: 'unread', fetching: [LEFT_AT] });
    expect(unreadOf(again)).toBe(never);
    expect(page.buttons.find((props) => named(props, RETRY))?.loading).toBe(true);
    expect(again).not.toContain(NOTHING_LEFT);
    // Nor does its record's figure hold a save while that is out, as it holds none once it failed.
    update.mockResolvedValue(DRAFT);
    name('e-1', 'سمير عادل');
    editing(DRAFT, { left: 'unread', fetching: [LEFT_AT] });
    type(QTY(2), '9');
    expect(under(editing(DRAFT, { left: 'unread', fetching: [LEFT_AT] }), QTY(2))).toEqual([
      'amber',
      OVER_LEFT(2),
    ]);
    await pressSave();
    expect(update).toHaveBeenCalledOnce();
    afresh();
    editing();
    expect(unreadOf(editing())).toBeNull();
    // Read once and not again, every line stays, and it is their figures that may be old.
    const old = editing(DRAFT, { failing: [LEFT_AT], failure: crashed });
    expect(keysOf(old)).toEqual(ALL);
    expect(unreadOf(old)).toBe(ar(`${BACK}.editor.returnableUnread`));
  });

  it('says over the form it keeps that the draft could not be read again, and asks once more', async () => {
    expect(unreadOf(editing())).toBeNull();
    const html = editing(DRAFT, { failing: [DRAFT_AT, LEFT_AT], failure: crashed });
    expect(html).toContain('<form');
    // One box says both, and its retry asks for both.
    expect(unreadOf(html)).toBe(ar(`${E}.unread`));
    expect(times(html, 'data-stock-return-unread')).toBe(1);
    read.mockResolvedValue(DRAFT);
    readLeft.mockResolvedValue(LEFT);
    press(RETRY);
    await vi.waitFor(() => expect(read).toHaveBeenCalledWith('rt-1'));
    expect(readLeft).toHaveBeenCalledOnce();
  });

  it('is mounted afresh for each draft, and for each issue', () => {
    expect(SOURCE).toContain('return <StoredReturn key={id} id={id} />;');
    expect(SOURCE).toContain(
      'return <NewReturn key={stockIssueId} stockIssueId={stockIssueId} />;',
    );
  });

  it('is left for the issue or for the record by «إلغاء», and for the register without the issues’ key', () => {
    for (const [draw, to] of [
      [creating, ITS_ISSUE],
      [() => creating({ keys: WRITES }), REGISTER],
      [editing, `${REGISTER}/rt-1`],
    ] as const) {
      afresh();
      draw();
      press(ar('common.cancel'));
      expect(page.navigate).toHaveBeenLastCalledWith(to);
    }
  });
});

describe('the issue it is on', () => {
  const factsOf = (html: string): [string, string][] =>
    [
      ...(html.split('<dl')[1]?.split('</dl>')[0] ?? '').matchAll(
        /<dt[^>]*>([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/gu,
      ),
    ].map((m) => [text(m[1] ?? ''), text(m[2] ?? '')]);
  const DEPARTMENT = ar('administration.stockIssues.fields.department');
  const facts = [
    [ar(`${P}.fields.issue`), 'ISS-2027-000001'],
    [DEPARTMENT, LEFT.departmentName?.ar],
    [ar(`${STOCK}.fields.warehouse`), STORE.name.ar],
    [ar(`${STOCK}.fields.warehouseCode`), STORE.code],
  ];

  it('is told as text, on a new return and on a stored draft alike: neither is its to change', () => {
    const fresh = creating();
    expect(factsOf(fresh)).toEqual(facts);
    afresh();
    const stored = editing();
    // A draft knows its store's branch too.
    expect(factsOf(stored)).toEqual([
      ...facts,
      [ar(`${STOCK}.fields.branch`), DRAFT.branchName.ar],
    ]);
    for (const html of [fresh, stored]) expect(html).not.toContain(`href="${ITS_ISSUE}"`);
  });

  it('has a dash for a department nobody can name now', () => {
    const html = creating({ left: { ...LEFT, departmentName: null } });
    expect(factsOf(html)[1]).toEqual([DEPARTMENT, '—']);
  });
});

describe('who brought the goods', () => {
  const AGAIN = ar(`${E}.recipientAgain`, { name: isolatedLabel('سمير عادل') });
  /** Who brought them is not who received them. */
  const OTHER = stockReturnDraft({ returnedByEmployeeId: 'e-7', returnedByName: 'منى سمير' });

  it('starts as whoever received them, and on a draft as whom it names', () => {
    const fresh = creating();
    expect(page.person).toMatchObject({ of: 'stockReturn', value: 'e-1', valueLabel: 'سمير عادل' });
    // No label of a form names a picker, so its box is told whom it finds.
    expect(page.person?.searchLabel).toBe(ar(`${P}.fields.returnedBy`));
    expect(againOf(fresh)).toEqual([]);
    afresh();
    expect(againOf(editing(OTHER))).toEqual([]);
    expect(page.person).toMatchObject({ value: 'e-7', valueLabel: 'منى سمير (9910052)' });
  });

  it('taken out of the box, may be whoever received the goods again, whom the box may not find', () => {
    for (const draw of [creating, editing]) {
      afresh();
      draw();
      name('', '');
      const emptied = draw();
      expect(page.person).toMatchObject({ value: '', valueLabel: '' });
      // One person is offered once, though the draft names them too.
      expect(againOf(emptied)).toEqual(['recipientAgain']);
      press(AGAIN);
      expect(againOf(draw())).toEqual([]);
      expect(page.person).toMatchObject({ value: 'e-1', valueLabel: 'سمير عادل' });
    }
  });

  it('taken out of a draft’s box, may be whom the draft names again too, who may have left since', async () => {
    update.mockResolvedValue(DRAFT);
    editing(OTHER);
    name('', '');
    expect(againOf(editing(OTHER))).toEqual(['recipientAgain', 'returnerAgain']);
    press(ar(`${E}.returnerAgain`, { name: isolatedLabel('منى سمير (9910052)') }));
    expect(againOf(editing(OTHER))).toEqual([]);
    expect(page.person).toMatchObject({ value: 'e-7', valueLabel: 'منى سمير (9910052)' });
    // It is who it was: nothing is left to save.
    await pressSave();
    expect(update).not.toHaveBeenCalled();
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith(`${REGISTER}/rt-1`);
  });

  it('is asked for: with nobody in the box, Save names it and sends nothing', async () => {
    creating();
    name('', '');
    expect(red(creating())).toBe(0);
    await pressSave();
    const html = creating();
    expect(create).not.toHaveBeenCalled();
    expect(missing(html)).toContain(`: ${ar(`${P}.fields.returnedBy`)}.`);
    expect(red(html)).toBe(1);
  });

  it('is sent as the person named last, and alone where nothing else of a draft changed', async () => {
    create.mockResolvedValue(DRAFT);
    creating();
    name('e-7', 'منى سمير (9910077)');
    creating();
    expect(page.person).toMatchObject({ value: 'e-7', valueLabel: 'منى سمير (9910077)' });
    await pressSave();
    expect(create.mock.lastCall?.[0].returnedByEmployeeId).toBe('e-7');
    afresh();
    update.mockResolvedValue(DRAFT);
    editing();
    name('e-7', 'منى سمير (9910077)');
    editing();
    await pressSave();
    expect(update).toHaveBeenCalledExactlyOnceWith('rt-1', {
      version: 2,
      returnedByEmployeeId: 'e-7',
    });
  });
});

describe('the lines', () => {
  it('are what may still come back, as the server sent it, each as text: none is added or taken off', () => {
    const html = creating();
    expect(keysOf(html)).toEqual(ALL);
    expect(html).toContain('اترك البند الذي لا يُرجَع منه شيء فارغًا، فلا يُحفظ في المرتجع.');
    const paper = cardOf(html, PAPER);
    expect(paper).toContain('ورق تصوير');
    expect(paper).toMatch(/<span dir="ltr"[^>]*>ITM-00001<\/span>/u);
    expect(text(paper)).toContain(`${ar(`${STOCK}.lines.unit`)}: رزمة`);
    expect(text(paper)).toContain(ar(`${BACK}.lines.returnableIs`, { qty: digits(3) }));
    expect(text(cardOf(html, TONER))).toContain(`${ar(`${STOCK}.lines.unit`)}: —`);
    // The two at the form's foot are its only buttons.
    expect(page.buttons.map((props) => props.children)).toEqual([
      ar('common.cancel'),
      ar('common.save'),
    ]);
  });

  it('open empty on a new return: no quantity, condition or reason is chosen for the writer', () => {
    const html = creating();
    expect(quantities()).toEqual(['', '', '']);
    for (const name of [CONDITION(1), REASON(1), WORDS(1)]) expect(drawn(name)).toBeUndefined();
    expect(red(html)).toBe(0);
    expect(html).not.toMatch(/<p class="text-xs text-(?:amber|red)-/u);
    // Typed on, a card asks for both, and its neighbours for none.
    newOf([[QTY(2), '1']]);
    expect([box(CONDITION(2)).value, box(REASON(2)).value]).toEqual(['', '']);
    for (const name of [CONDITION(1), REASON(3)]) expect(drawn(name)).toBeUndefined();
  });

  it('offer the contract’s conditions and reasons, in the words the movements’ file says them', () => {
    const html = newOf([[QTY(1), '1']]);
    const offered = (at: string): string[] =>
      [
        ...(html.split(`aria-label="${at}"`)[1]?.split('</select>')[0] ?? '').matchAll(
          /<option value="([^"]*)"[^>]*>([^<]*)</gu,
        ),
      ].map((m) => `${m[1] ?? ''}:${m[2] ?? ''}`);
    expect(offered(CONDITION(1)).slice(1)).toEqual(['good:سليم', 'damaged:تالف']);
    expect(offered(REASON(1)).slice(1)).toEqual([
      'surplus:زائد عن الحاجة',
      'issuedInError:صُرف خطأً',
      'defective:عيب في الصنف',
      'other:أخرى',
    ]);
  });

  it('ask for the words of «أخرى» alone, and say that they wait for the posting until they are written', () => {
    const html = newOf([...whole(1, '1'), [REASON(1), 'other']]);
    expect(box(WORDS(1))).toMatchObject({ value: '', maxLength: 1000 });
    expect(under(html, WORDS(1))).toEqual(['slate', ar(`${BACK}.editor.neededToPost`)]);
    const said = typedOn(creating, [[WORDS(1), 'جفّ الحبر']]);
    expect(under(said, WORDS(1))).toBeNull();
    typedOn(creating, [[REASON(1), 'defective']]);
    expect(drawn(WORDS(1))).toBeUndefined();
  });

  it('are on a stored draft what may come back, with what it holds of lines with nothing left', () => {
    const shown = (): string => editing(DRAFT, { left: { ...LEFT, lines: [TONER, PENS] } });
    const html = shown();
    expect(keysOf(html)).toEqual([TONER, PENS, PAPER].map(({ issueLineId }) => issueLineId));
    expect(quantities()).toEqual(['', '1', '2']);
    expect([box(CONDITION(2)).value, box(REASON(2)).value]).toEqual(['damaged', 'other']);
    expect([box(WORDS(2)).value, box(LINE_NOTES(2)).value]).toEqual(['جفّ الحبر', 'العلبة مفتوحة']);
    // Nothing of that one may come back now: it says so under what the draft holds of it.
    expect(under(html, QTY(3))).toEqual(['amber', LINE_NONE]);
    // Emptied, such a line keeps its card: the draft holds it until it is saved without it.
    expect(keysOf(typedOn(shown, [[QTY(3), '']]))).toHaveLength(3);
  });

  it('name the unit an item changed to since the issue was written', () => {
    const changed = stockReturnLine({
      unitNow: { unitId: 'u-box', unitName: { ar: 'علبة', en: 'Box' } },
    });
    const html = editing(stockReturnDraft({ lines: [changed] }));
    expect(cardOf(html, PAPER)).toContain('data-stock-return-unit');
    expect(cardOf(html, PENS)).not.toContain('data-stock-return-unit');
  });

  it('say nothing of what may come back where that is not known, never that it is 0', () => {
    const lines = DRAFT.lines.map((line) => ({ ...line, returnableQty: null }));
    const html = editing(stockReturnDraft({ lines }), {
      left: 'unread',
      failing: [LEFT_AT],
      failure: crashed,
    });
    expect(keysOf(html)).toEqual(ALL.slice(0, 2));
    const [words = ''] = ar(`${BACK}.lines.returnableIs`, { qty: '|' }).split('|');
    expect(html).not.toContain(words);
    expect(html).not.toMatch(/<p class="text-xs text-(?:amber|red)-/u);
  });
});

describe('a form once it is open', () => {
  it('opens on a reading that is being asked again, for nothing is filled in from it', () => {
    expect(creating({ fetching: [LEFT_AT] })).toContain('<form');
  });

  it('is not closed by a reading that brings nothing more: it says so over the cards kept', async () => {
    newOf([[NOTES, 'صباحًا'], ...whole(2, '2')]);
    const html = creating({ left: NONE });
    expect(html).toContain('<form');
    // The line typed on stays, the empty ones go, and it is said why.
    expect(keysOf(html)).toEqual([PENS.issueLineId]);
    expect(box(NOTES).value).toBe('صباحًا');
    expect(quantities()).toEqual(['2']);
    expect(html).toContain(NOTHING_LEFT);
    expect(html.indexOf(NOTHING_LEFT)).toBeLessThan(html.indexOf('data-stock-return-line'));
    expect(under(html, QTY(1))).toEqual(['red', LINE_NONE]);
    await pressSave();
    expect(create).not.toHaveBeenCalled();
    // Left again, it is as it was.
    expect(keysOf(creating())).toEqual(ALL);
  });

  it('says that nothing is left of an issue whose cards are all empty, and not only that none is drawn', () => {
    creating();
    const html = creating({ left: NONE });
    expect(keysOf(html)).toEqual([]);
    expect(html).toContain(NOTHING_LEFT);
    expect(html).not.toContain(ar(`${P}.noLines`));
    expect(html).not.toContain(ar(`${BACK}.editor.linesHint`));
  });

  it('is not closed by one that failed: the last figures stay, said to be old, and hold no save', async () => {
    newOf(whole(3, '9'));
    const html = creating({ failing: [LEFT_AT], failure: crashed });
    expect(keysOf(html)).toEqual(ALL);
    expect(unreadOf(html)).toBe(ar(`${BACK}.editor.returnableUnread`));
    // It is advice now, for the figure may be old: the server is asked.
    expect(under(html, QTY(3))).toEqual(['amber', OVER_LEFT(4)]);
    readLeft.mockResolvedValue(LEFT);
    press(RETRY);
    await vi.waitFor(() => expect(readLeft).toHaveBeenCalledExactlyOnceWith('si-1'));
    create.mockResolvedValue(DRAFT);
    await pressSave();
    expect(create).toHaveBeenCalledOnce();
    // Nor is the last reading said to have brought nothing where it brought nothing before it failed.
    afresh();
    creating();
    expect(creating({ left: NONE, failing: [LEFT_AT], failure: crashed })).not.toContain(
      NOTHING_LEFT,
    );
  });

  it('follows a newer reading of what may come back, on a draft too', () => {
    editing();
    const fewer = { ...LEFT, lines: [{ ...PAPER, returnableQty: 1 }, PENS] };
    const html = editing(DRAFT, { left: fewer });
    expect(keysOf(html)).toEqual(ALL.slice(0, 2));
    expect(text(cardOf(html, PAPER))).toContain(
      ar(`${BACK}.lines.returnableIs`, { qty: digits(1) }),
    );
    expect(under(html, QTY(1))).toEqual(['amber', OVER_LEFT(1)]);
    expect(quantities()).toEqual(['2', '1']);
  });

  it('follows the draft read again where the issue’s lines were never read, and not the one it opened on', () => {
    const never = { left: 'unread', failing: [LEFT_AT], failure: crashed } as const;
    editing(DRAFT, never);
    // Another return of the same issue was posted meanwhile: one may come back of the two written here.
    const [paper, pens] = DRAFT.lines;
    if (paper === undefined || pens === undefined) throw new Error('the draft has two lines');
    const now = stockReturnDraft({ version: 4, lines: [{ ...paper, returnableQty: 1 }, pens] });
    const html = editing(now, never);
    expect(under(html, QTY(1))).toEqual(['amber', OVER_LEFT(1)]);
    expect(quantities()).toEqual(['2', '1']);
  });

  it('stays, with what was typed, once its draft ended: Save says why it is held', async () => {
    for (const ended of [stockReturnPosted(), stockReturnCancelled()]) {
      afresh();
      typedOn(editing, [[NOTES, 'أعادها غيره']]);
      const moved = editing(ended);
      expect(moved).toContain('أعادها غيره</textarea>');
      const status = ar(`administration.postingStatus.${ended.status}`);
      expect(alertOf(moved)).toBe(ar(`${E}.movedOn`, { status }));
      expect(moved).toMatch(apart(`${REGISTER}/rt-1`, ar(`${E}.record`)));
      // The alert is a long form away from Save, whose tooltip a phone never shows.
      expect(heldBy(moved)).toBe(ar(`${E}.notEditable`));
      expect(moved.indexOf('data-stock-return-held')).toBeGreaterThan(moved.lastIndexOf('</ol>'));
      expect(save()).toMatchObject({ disabled: true, title: ar(`${E}.notEditable`) });
      await pressSave();
      expect(update).not.toHaveBeenCalled();
    }
    // A form that is not saved any more says nothing of a reading that failed, and offers no retry of it.
    afresh();
    const unread = { left: 'unread', failing: [LEFT_AT], failure: crashed } as const;
    expect(unreadOf(editing(DRAFT, unread))).not.toBeNull();
    expect(unreadOf(editing(stockReturnPosted(), unread))).toBeNull();
    afresh();
    editing();
    // The trail over the title names it as it is now: it took its number as it was posted.
    expect(editing(stockReturnPosted())).toContain('>RTN-2027-000001</');
    const far = stockReturnDraft({
      version: 4,
      availableActions: [act('edit', CREATE, 'outOfReach')],
    });
    const why = ar(`${P}.reasons.outOfReach`);
    const shut = editing(far);
    expect([alertOf(shut), heldBy(shut)]).toEqual([why, why]);
    // Offered again, it is as it was.
    const again = editing();
    expect([alertOf(again), heldBy(again)]).toEqual([null, null]);
    expect(save()).toMatchObject({ disabled: false });
  });
});

describe('Save', () => {
  it('is never disabled for what is missing: it names each box, and sends nothing', async () => {
    let html = newOf([
      [LINE_NOTES(1), 'مبتلة'],
      [QTY(3), '1'],
    ]);
    expect(save()).toMatchObject({ disabled: false });
    // What is not written yet is asked for once Save was pressed, and not before.
    expect([red(html), under(html, QTY(1))]).toEqual([0, null]);
    await pressSave();
    html = creating();
    expect(create).not.toHaveBeenCalled();
    for (const at of [QTY(1), CONDITION(1), REASON(1), CONDITION(3), REASON(3)]) {
      expect(missing(html), at).toContain(at);
    }
    expect(red(html)).toBe(5);
    expect(under(html, QTY(1))).toEqual(['red', ar(`${BACK}.errors.qty`)]);
    // Nothing is asked of a line nobody typed on, nor again of what was written.
    for (const at of [QTY(2), QTY(3)]) expect(missing(html), at).not.toContain(at);
  });

  it('is held by a quantity that is wrong, which is said as it is typed, with what may come back', async () => {
    for (const [typed, words] of [
      ['0', ar(`${BACK}.errors.qty`)],
      ['1000001', ar(`${BACK}.errors.qty`)],
      ['4', OVER_LEFT(3)],
    ] as const) {
      afresh();
      const html = newOf(whole(1, typed));
      expect(under(html, QTY(1)), typed).toEqual(['red', words]);
      await pressSave();
      expect(create, typed).not.toHaveBeenCalled();
      expect(missing(creating()), typed).toContain(QTY(1));
    }
  });

  it('sends what was typed, and no line left empty, says so and opens the draft’s record', async () => {
    create.mockResolvedValue(DRAFT);
    newOf([
      [NOTES, ' صباحًا '],
      ...whole(2, '٢'),
      [CONDITION(2), 'damaged'],
      [REASON(2), 'other'],
      [WORDS(2), ' جفّ الحبر '],
      [LINE_NOTES(2), ' مفتوحة '],
    ]);
    // As long as the contract takes them, and no longer.
    expect(box(NOTES)).toMatchObject({ dir: 'auto', maxLength: 2000 });
    await pressSave();
    expect(create).toHaveBeenCalledExactlyOnceWith({
      stockIssueId: 'si-1',
      returnedByEmployeeId: 'e-1',
      notes: 'صباحًا',
      lines: [
        {
          issueLineId: PENS.issueLineId,
          qty: 2,
          condition: 'damaged',
          reasonCode: 'other',
          reason: 'جفّ الحبر',
          notes: 'مفتوحة',
        },
      ],
    });
    expect(success).toHaveBeenCalledExactlyOnceWith(ar('administration.rfqs.created'));
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith(`${REGISTER}/rt-1`);
    // With no line yet it is a draft too.
    afresh();
    creating();
    await pressSave();
    expect(create.mock.lastCall?.[0].lines).toEqual([]);
  });

  it('sends of a stored draft what changed alone, with its version, and never its issue', async () => {
    update.mockResolvedValue(DRAFT);
    typedOn(editing, [[NOTES, '']]);
    await pressSave();
    expect(update).toHaveBeenLastCalledWith('rt-1', { version: 2, notes: null });
    expect(success).toHaveBeenLastCalledWith(ar(`${P}.updated`));
    expect(page.navigate).toHaveBeenLastCalledWith(`${REGISTER}/rt-1`);
    afresh();
    typedOn(editing, [[QTY(1), '3']]);
    await pressSave();
    expect(update).toHaveBeenLastCalledWith('rt-1', {
      version: 2,
      lines: [
        { issueLineId: PAPER.issueLineId, qty: 3, condition: 'good', reasonCode: 'surplus' },
        {
          issueLineId: PENS.issueLineId,
          qty: 1,
          condition: 'damaged',
          reasonCode: 'other',
          reason: 'جفّ الحبر',
          notes: 'العلبة مفتوحة',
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
    expect(page.navigate.mock.calls).toEqual([[`${REGISTER}/rt-1`], [`${REGISTER}/rt-1`]]);
  });

  it('is not held for a line that came back since by whoever mends the notes alone', async () => {
    update.mockResolvedValue(DRAFT);
    const fewer = { ...LEFT, lines: [{ ...PAPER, returnableQty: 1 }, PENS] };
    const shown = (): string => editing(DRAFT, { left: fewer });
    const html = typedOn(shown, [[NOTES, 'أعادها غيره']]);
    // It is said all the same, as advice.
    expect(under(html, QTY(1))).toEqual(['amber', OVER_LEFT(1)]);
    await pressSave();
    expect(update).toHaveBeenLastCalledWith('rt-1', { version: 2, notes: 'أعادها غيره' });
    // Once its lines go too, each of them is judged.
    update.mockClear();
    afresh();
    const lines = typedOn(shown, [[LINE_NOTES(2), 'مغلقة']]);
    expect(under(lines, QTY(1))).toEqual(['red', OVER_LEFT(1)]);
    await pressSave();
    expect(update).not.toHaveBeenCalled();
  });

  it('sends one alone of two presses, however soon the second comes', async () => {
    let taken: (stockReturn: Detail) => void = () => undefined;
    create.mockImplementation(() => new Promise((resolve) => (taken = resolve)));
    creating();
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

  it('may be pressed again once it was refused, and says no more what the last was refused for', async () => {
    create.mockRejectedValueOnce(forbidden).mockRejectedValueOnce(forbidden);
    creating();
    await pressSave();
    // Without the page being drawn in between.
    await pressSave();
    expect(create).toHaveBeenCalledTimes(2);
    expect(alertOf(creating())).toBe(errorMessage(forbidden, 'ar'));
    create.mockImplementation(() => new Promise(() => undefined));
    await pressSave();
    expect(create).toHaveBeenCalledTimes(3);
    expect(alertOf(creating())).toBeNull();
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
    typedOn(editing, [[NOTES, 'أعادها غيره']]);
    await pressSave();
    expect(success).toHaveBeenLastCalledWith(ar(`${P}.updated`), gone);
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith('/administration');
  });
});

/** Only one of what was sent at `line` may come back. */
const overBy = (line: number, left = '1'): ApiError =>
  refusedBy([{ field: `lines.${String(line)}.qty`, code: 'qtyTooLarge', message: left }]);
const onItem = (item: string, words: string): string =>
  ar('administration.rfqs.refusals.onItem', { item: isolatedLabel(item), words });

describe('a save answered after the reader left', () => {
  const toastOf = (title: string, by: string): string =>
    ar(`${REQUEST}.refusals.${title}`, { act: ar(by) });
  /** A draft has no number, so it goes by its issue's. */
  const OF = `${isolatedLabel('ISS-2027-000001')}: `;
  const newPens = (): string => newOf(whole(2, '2'));
  const morePens = (): string => typedOn(editing, [[QTY(2), '2']]);

  it('says that it was taken, and takes them nowhere', async () => {
    let taken: (stockReturn: Detail) => void = () => undefined;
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

  it('says why it was refused, by its issue and its item, or where an unanswered one may be', async () => {
    const over = onItem(PENS.itemName.ar, OVER_LEFT(1));
    const unconfirmed = ar(`${REQUEST}.refusals.unconfirmed`);
    const moved = ar(`${REQUEST}.refusals.movedBefore`);
    const [fresh, stored] = [`${E}.newTitle`, `${P}.acts.edit`];
    for (const [typed, draw, out, error, title, by, said] of [
      [newPens, creating, create, overBy(0), 'notDoneTitle', fresh, over],
      [newPens, creating, create, crashed, 'unconfirmedTitle', fresh, ar(`${E}.recordUnknown`)],
      [morePens, editing, update, overBy(1), 'notDoneTitle', stored, over],
      [morePens, editing, update, crashed, 'unconfirmedTitle', stored, unconfirmed],
      [morePens, editing, update, stale, 'notDoneTitle', stored, moved],
      [morePens, editing, update, absent, 'notDoneTitle', stored, ar(`${E}.notFound`)],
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
    // The paper's card is left empty, so the pens' line was the first that was sent.
    create.mockRejectedValue(overBy(0));
    newOf(whole(2, '2'));
    // The boxes stay open while it is out: a card above it is typed on before the answer comes.
    page.submit?.();
    type(QTY(1), '3');
    await settled();
    const html = creating();
    expect(under(html, QTY(2))).toEqual(['red', OVER_LEFT(1)]);
    expect(under(html, QTY(1))).toBeNull();
    // Above it goes by its item, for its number there is not its card's.
    expect(alertOf(html)).toBe(onItem(PENS.itemName.ar, OVER_LEFT(1)));
    const answered = typedOn(creating, [[QTY(2), '1']]);
    expect([alertOf(answered), under(answered, QTY(2))]).toEqual([null, null]);
    expect(page.navigate).not.toHaveBeenCalled();
  });

  it('of several lines says above what still stands alone, once one of them was answered', async () => {
    const pens = onItem(PENS.itemName.ar, OVER_LEFT(1));
    create.mockRejectedValue(
      refusedBy([
        { field: 'lines.0.qty', code: 'qtyTooLarge', message: '0' },
        { field: 'lines.1.qty', code: 'qtyTooLarge', message: '1' },
      ]),
    );
    newOf([...whole(1, '3'), ...whole(2, '2')]);
    await pressSave();
    expect(alertOf(creating())).toBe(`${onItem(PAPER.itemName.ar, LINE_NONE)}\n${pens}`);
    const answered = typedOn(creating, [[QTY(1), '2']]);
    expect(alertOf(answered)).toBe(pens);
    expect([under(answered, QTY(1)), under(answered, QTY(2))]).toEqual([
      null,
      ['red', OVER_LEFT(1)],
    ]);
  });

  it('of the line itself is said on its card until that is emptied', async () => {
    update.mockRejectedValueOnce(
      refusedBy([{ field: 'lines.1.issueLineId', code: 'unknownLine' }]),
    );
    typedOn(editing, [[QTY(2), '2']]);
    await pressSave();
    const html = editing();
    const unknown = ar(`${P}.refusals.unknownLine`);
    expect([saidOf(html, PAPER), saidOf(html, PENS)]).toEqual([null, unknown]);
    expect(alertOf(html)).toBe(onItem(PENS.itemName.ar, unknown));
    const emptied = typedOn(editing, [
      [QTY(2), ''],
      [LINE_NOTES(2), ''],
    ]);
    expect([alertOf(emptied), saidOf(emptied, PENS)]).toEqual([null, null]);
  });

  it('of the issue, or for what was not found, is said above alone, and anything else in its code’s words', async () => {
    for (const [error, words] of [
      [notPosted, ar(`${P}.refusals.notPosted`)],
      // Whoever returned the goods may be who was not found: it says so, and that another may be named.
      [absent, ar(`${E}.notFound`)],
      [forbidden, errorMessage(forbidden, 'ar')],
    ] as const) {
      afresh();
      create.mockReset().mockRejectedValue(error);
      newOf(whole(2, '2'));
      await pressSave();
      const html = creating();
      expect(alertOf(html)).toBe(words);
      expect(times(html, words)).toBe(1);
      expect(quantities()).toEqual(['', '2', '']);
      expect(save()).toMatchObject({ disabled: false });
    }
  });

  it('stands over a box that goes with a newer reading', async () => {
    create.mockRejectedValue(forbidden);
    creating();
    await pressSave();
    const html = creating({ failing: [LEFT_AT], failure: crashed });
    const order = ['data-administration-refusal', 'data-stock-return-unread', '<h3'].map((mark) =>
      html.indexOf(mark),
    );
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
});

describe('a save that no answer came to', () => {
  /** This issue's draft returns, whatever the register last remembered. */
  const DRAFTS = apart(`${REGISTER}?status=draft&stockIssueId=si-1`, ar(`${E}.drafts`));

  it('may have written a new draft: it says so, with the way to the issue’s drafts, and stays open', async () => {
    create.mockRejectedValueOnce(crashed);
    newOf(whole(2, '2'));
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
    typedOn(editing, [[NOTES, 'أعادها غيره']]);
    await pressSave();
    expect(editing()).not.toMatch(DRAFTS);
    typedOn(editing, [[NOTES, DRAFT.notes ?? '']]);
    const landed: Detail = { ...DRAFT, version: 3, notes: 'أعادها غيره' };
    read.mockResolvedValue(landed);
    await pressSave();
    expect(update).toHaveBeenLastCalledWith('rt-1', { version: 2 });
    await vi.waitFor(() => expect(alertOf(editing(landed))).toBe(ar(`${E}.stale`)));
    // What was put back here is a change from what landed.
    expect(box(NOTES).value).toBe(DRAFT.notes);
    expect(page.navigate).not.toHaveBeenCalled();
    update.mockResolvedValue(landed);
    await pressSave();
    expect(update).toHaveBeenLastCalledWith('rt-1', { version: 3, notes: DRAFT.notes });
  });

  it('is not one that was refused: all put back since, nothing is sent', async () => {
    update.mockRejectedValueOnce(forbidden);
    typedOn(editing, [[NOTES, 'أعادها غيره']]);
    await pressSave();
    typedOn(editing, [[NOTES, DRAFT.notes ?? '']]);
    await pressSave();
    expect(update).toHaveBeenCalledOnce();
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith(`${REGISTER}/rt-1`);
  });

  it('is over once the form was laid over what landed: a Save that changes nothing sends nothing again', async () => {
    update
      .mockRejectedValueOnce(crashed)
      .mockRejectedValueOnce(crashed)
      .mockRejectedValueOnce(stale);
    for (const notes of ['الأولى', 'الثانية']) {
      typedOn(editing, [[NOTES, notes]]);
      await pressSave();
    }
    typedOn(editing, [[NOTES, DRAFT.notes ?? '']]);
    // The first of the two is the one that landed: what was put back since is kept all the same.
    const landed: Detail = { ...DRAFT, version: 3, notes: 'الأولى' };
    read.mockResolvedValue(landed);
    await pressSave();
    await vi.waitFor(() => expect(alertOf(editing(landed))).toBe(ar(`${E}.stale`)));
    expect(box(NOTES).value).toBe(DRAFT.notes);
    typedOn(() => editing(landed), [[NOTES, 'الأولى']]);
    await pressSave();
    expect(update).toHaveBeenCalledTimes(3);
    expect(page.navigate).toHaveBeenLastCalledWith(`${REGISTER}/rt-1`);
  });
});

describe('a save judged against a draft that has moved on', () => {
  /** Someone else found one ream more, wrote a note, named another person and put a toner in. */
  const NEWER: Detail = {
    ...DRAFT,
    version: 5,
    notes: 'راجعه المشرف',
    returnedByEmployeeId: 'e-7',
    returnedByName: 'منى سمير',
    lines: [
      stockReturnLine({ qty: 3, condition: 'damaged' }),
      DRAFT.lines[1]!,
      stockReturnLine({
        lineId: 'rt-l3',
        issueLineId: TONER.issueLineId,
        itemId: TONER.itemId,
        itemCode: TONER.itemCode,
        itemName: TONER.itemName,
        unitName: null,
        qty: 1,
        returnableQty: 4,
      }),
    ],
  };
  /** The second line's quantity typed and saved, the save refused as stale. */
  const refusedAsStale = (): void => {
    update.mockRejectedValueOnce(stale);
    typedOn(editing, [[QTY(2), '2']]);
    page.submit?.();
  };

  it('puts both sides’ changes on the page, and the next Save carries them at the new version', async () => {
    read.mockResolvedValue(NEWER);
    refusedAsStale();
    await vi.waitFor(() => expect(alertOf(editing())).toBe(ar(`${E}.stale`)));
    const html = editing(NEWER);
    expect(html).toContain('راجعه المشرف</textarea>');
    expect(quantities()).toEqual(['3', '2', '1']);
    expect(box(CONDITION(1)).value).toBe('damaged');
    expect(page.person).toMatchObject({ value: 'e-7', valueLabel: 'منى سمير (9910052)' });
    update.mockResolvedValue(NEWER);
    await pressSave();
    expect(read).toHaveBeenCalledOnce();
    const [id, { lines, ...rest }] = update.mock.lastCall ?? ['', { version: 0 }];
    expect([id, rest]).toEqual(['rt-1', { version: 5 }]);
    expect(lines?.map(({ issueLineId, qty }) => [issueLineId, qty])).toEqual(
      ALL.map((line, at) => [line, [3, 2, 1][at]]),
    );
  });

  it('is judged by the draft it was opened on, however the draft was read since: their save stands', async () => {
    typedOn(editing, [[QTY(2), '2']]);
    // Their save is on the page by the live signal before this one is pressed.
    editing(NEWER);
    update.mockRejectedValueOnce(stale);
    read.mockResolvedValue(NEWER);
    await pressSave();
    expect(update.mock.lastCall?.[1].version).toBe(2);
    await vi.waitFor(() => expect(alertOf(editing(NEWER))).toBe(ar(`${E}.stale`)));
    expect(quantities()).toEqual(['3', '2', '1']);
  });

  it('says nothing until the re-read has answered, and keeps what was typed while it was out', async () => {
    let taken: (stockReturn: Detail) => void = () => undefined;
    read.mockImplementation(() => new Promise((resolve) => (taken = resolve)));
    refusedAsStale();
    await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
    expect(alertOf(editing())).toBeNull();
    expect(save()).toMatchObject({ loading: true });
    typedOn(editing, [[LINE_NOTES(1), 'مبتلة']]);
    taken(NEWER);
    await settled();
    expect(alertOf(editing(NEWER))).toBe(ar(`${E}.stale`));
    expect(box(LINE_NOTES(1)).value).toBe('مبتلة');
    expect(save()).toMatchObject({ loading: false });
  });

  it('changes nothing when the re-read fails, says so once, and merges on its retry', async () => {
    read.mockRejectedValueOnce(crashed);
    refusedAsStale();
    await vi.waitFor(() => expect(alertOf(editing())).toBe(ar(`${E}.staleUnread`)));
    // The alert's own retry stands for it: the page's box does not say it again.
    const html = editing(DRAFT, { failing: [DRAFT_AT] });
    expect(unreadOf(html)).toBeNull();
    expect(quantities()).toEqual(['2', '2', '']);
    let taken: (stockReturn: Detail) => void = () => undefined;
    read.mockImplementation(() => new Promise((resolve) => (taken = resolve)));
    press(RETRY);
    editing();
    // Held while it reads, so a second press asks nothing more.
    expect(page.buttons.find((props) => named(props, RETRY))).toMatchObject({ loading: true });
    taken(NEWER);
    await vi.waitFor(() => expect(alertOf(editing(NEWER))).toBe(ar(`${E}.stale`)));
    expect(quantities()).toEqual(['3', '2', '1']);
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

  it('keeps what was typed when the draft was posted elsewhere, and names what it became', async () => {
    read.mockResolvedValue(stockReturnPosted());
    refusedAsStale();
    const moved = ar(`${E}.movedOn`, { status: ar('administration.postingStatus.posted') });
    await vi.waitFor(() => expect(alertOf(editing())).toBe(moved));
    expect(quantities()).toEqual(['2', '2', '']);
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
