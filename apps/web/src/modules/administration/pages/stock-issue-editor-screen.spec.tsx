// A stock issue's editor, proven against what it renders (P6 plan §4.1, §6.6, §9.4; P6.W3b): one form for a
// new issue, which starts from a material request and opens filled, and for a stored draft, and none where
// nothing is left or the server offers no edit; who takes the goods, who starts as whoever asked; what is left
// of the request as its cards, none added and none taken off; what is left that holds Save, and what the store
// holds that does not; the request's other drafts named; what is missing named box by box; a refusal beside
// what it names, found by the line that was sent; a form that no later reading closes; and a save that no
// answer came to, or that met a newer draft, never losing what was typed. The rules of the figures and of the
// merge are proven in `lib/stock-issue-form.spec.ts`.
//
// The suite runs in node with no DOM, so nothing is pressed in a page. The states of the page's own
// components are kept in `page.held` from one drawing to the next, each known by the component that asks
// for it, which the call's own stack names; and the form, its boxes, the people's box and the buttons are
// watched. So a case runs what a press would run, and draws the page again over what it left. Only what needs
// a real element is pinned on the source: what is scrolled to.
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
  type AdministrationIssuableLinesDto,
  type AdministrationStockIssueDetailDto,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatNumber } from '../../../shared/lib/format';
import { toast } from '../../../shared/ui/toast/toast-store';
import { issuableLinesKey, stockIssueKey } from '../api/administration-keys';
import * as issuesApi from '../api/stock-issues-api';
import { useIssuableLines } from '../api/stock-issues-queries';
import { isolatedLabel } from '../components/DocumentAttachments';
import { RecordErrorState } from '../components/RecordErrorState';
import { awaitingIssuePath } from '../lib/material-request-view';
import { act } from '../purchase-request-fixtures';
import { ar, renderScreen, text } from '../screen-fixtures';
import { STORE } from '../stock-fixtures';
import {
  issuableBoxes,
  issuableLine,
  issuableLines,
  issueCancelled,
  issueDraft,
  issueLine,
  issuePosted,
} from '../stock-issue-fixtures';
import { StockIssueEditorPage } from './StockIssueEditorPage';

type Detail = AdministrationStockIssueDetailDto;
type Left = AdministrationIssuableLinesDto;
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
  const KEPT = ['StoredIssue', 'NewIssue', 'EditorForm', 'useRequiredFields'];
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
  return { ...actual, useIssuableLines: vi.fn(actual.useIssuableLines) };
});
vi.mock('../api/stock-issues-api', async (importOriginal) => ({
  ...(await importOriginal<typeof issuesApi>()),
  getIssuableLines: vi.fn(),
  getStockIssue: vi.fn(),
  createStockIssue: vi.fn(),
  updateStockIssue: vi.fn(),
}));

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'StockIssueEditorPage.tsx'), 'utf8');

const P = 'administration.stockIssues';
const E = `${P}.editor`;
const STOCK = 'administration.stockAdjustments';
const REQUEST = 'administration.purchaseRequests';
const REGISTER = '/administration/stock-issues';
const ITS_REQUEST = '/administration/material-requests/mr-1';
const CREATE = 'administrationStockIssue.create';
/** The two keys the page asks, and with them the requests': the storekeeper's. */
const WRITES = ['administrationStockIssue.view', CREATE];
const HOLDS = [...WRITES, 'administrationMaterialRequest.view'];

const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
const read = vi.mocked(issuesApi.getStockIssue);
const readLeft = vi.mocked(issuesApi.getIssuableLines);
const create = vi.mocked(issuesApi.createStockIssue);
const update = vi.mocked(issuesApi.updateStockIssue);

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

/** What is left of the request: 5 reams of 40 there, 10 boxes of 4, and 2 toners of none. */
const PAPER = issuableLine();
const PENS = issuableBoxes({ leftQty: 10, onHandQty: 4 });
const TONER = issuableLine({
  mrLineId: '6500000000000000000000a3',
  itemId: '6500000000000000000000b3',
  itemCode: 'ITM-00003',
  itemName: { ar: 'حبر طابعة', en: 'Toner' },
  unitName: null,
  leftQty: 2,
  onHandQty: 0,
  notes: null,
});
const ALL = [PAPER, PENS, TONER].map(({ mrLineId }) => mrLineId);
const LEFT = issuableLines({ lines: [PAPER, PENS, TONER] });
const NONE = issuableLines({ lines: [] });
const LEFT_AT = issuableLinesKey('mr-1');
/** Three reams, and two boxes with a note. */
const DRAFT = issueDraft();
const DRAFT_AT = stockIssueKey('si-1');

interface Read {
  /** What is left of the request, or `unread` where nothing was answered. */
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
/** The page of a new issue, by what its address asks. */
const creating = (
  { left = LEFT, keys = HOLDS, ...reading }: Read = {},
  asked = '?materialRequestId=mr-1',
): string => {
  start();
  return renderScreen({
    element: <StockIssueEditorPage />,
    route: `${REGISTER}/new`,
    path: `${REGISTER}/new${asked}`,
    keys,
    seed: seeded(left),
    ...reading,
  });
};
/** The page of the stored draft, or of nothing read yet. */
const editing = (
  issue: Detail | null = DRAFT,
  { left = LEFT, keys = HOLDS, ...reading }: Read = {},
): string => {
  start();
  return renderScreen({
    element: <StockIssueEditorPage />,
    route: `${REGISTER}/:id/edit`,
    path: `${REGISTER}/si-1/edit`,
    keys,
    seed: [...(issue === null ? [] : [[DRAFT_AT, issue] as const]), ...seeded(left)],
    ...reading,
  });
};

// ── What is done on it ──────────────────────────────────────────────────────

const digits = (n: number): string => formatNumber(n, 'ar');
const NOTES = 'issue-notes';
const QTY = (n: number): string =>
  ar('administration.rfqs.quotations.lines.box', { n: digits(n), label: ar(`${STOCK}.lines.qty`) });
const LINE_NOTES = (n: number): string => ar(`${REQUEST}.editor.lineNotes`, { n: digits(n) });
const RETRY = ar('common.retry');

const named = (props: Drawn, name: string): boolean =>
  [props.id, props['aria-label'], props.children].includes(name);
const box = (name: string): Drawn => {
  const found = page.boxes.find((props) => named(props, name));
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
/** A new issue with every quantity emptied, and each of these typed on it. */
const newOf = (typed: readonly (readonly [string, string])[], draw = creating): string =>
  typedOn(draw, [[QTY(1), ''], [QTY(2), ''], ...typed]);

// ── What it says ────────────────────────────────────────────────────────────

const keysOf = (html: string): string[] =>
  [...html.matchAll(/data-issue-line="([^"]*)"/gu)].map((m) => m[1] ?? '');
/** One line's markup, by the request's line. */
const cardOf = (html: string, { mrLineId }: { mrLineId: string }): string =>
  html
    .split('data-issue-line="')
    .find((card) => card.startsWith(`${mrLineId}"`))
    ?.split('</li>')[0] ?? '';
/** What is said under a box, and whether as advice, as a refusal or as a hint. */
const under = (html: string, at: string): [tone: string, words: string] | null => {
  const after = html.split(new RegExp(`(?:aria-label|id)="${at}"`, 'u'))[1] ?? '';
  const said = /<p(?: [a-z-]+="true")? class="text-xs text-(\w+)-[^"]*">([^<]*)<\/p>/u.exec(
    after.split(/<label|<\/li>/u)[0] ?? '',
  );
  return said === null ? null : [said[1] ?? '', said[2] ?? ''];
};
/** The recipient's own field. */
const personOf = (html: string): string =>
  html.split(`>${ar(`${P}.fields.recipient`)}<`)[1]?.split(`for="${NOTES}"`)[0] ?? '';
/** What is said under it. */
const underPerson = (html: string): [tone: string, words: string] | null => {
  const said = /<p[^>]*class="text-xs text-(\w+)-[^"]*">([^<]*)<\/p>/u.exec(personOf(html));
  return said === null ? null : [said[1] ?? '', said[2] ?? ''];
};
/** What is said of a card itself, over its boxes. */
const saidOf = (html: string, line: { mrLineId: string }): string | null =>
  /<\/div><p class="text-xs text-red-[^"]*">([^<]*)<\/p>/u.exec(cardOf(html, line))?.[1] ?? null;
const alertOf = (html: string): string | null =>
  /data-administration-refusal="" class="[^"]*"><p[^>]*>([^<]*)<\/p>/u.exec(html)?.[1] ?? null;
const unreadOf = (html: string): string | null =>
  /data-issue-unread="" class="[^"]*"><p[^>]*>([^<]*)<\/p>/u.exec(html)?.[1] ?? null;
/** What stands over a Save that cannot be pressed. */
const heldBy = (html: string): string | null =>
  /data-issue-held="">([^<]*)<\/p>/u.exec(html)?.[1] ?? null;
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
const notIssuable = refusedBy([{ field: 'materialRequestId', code: 'notIssuable' }]);
const exited = refusedBy(
  [{ field: 'recipientEmployeeId', code: 'exited' }],
  ErrorCodes.ADMINISTRATION_EMPLOYEE_EXITED,
);

const NOTHING_LEFT = 'لا يوجد في طلب الصرف هذا ما يمكن صرفه الآن.';
const OVER_LEFT = (qty: number): string => ar(`${P}.lines.overLeft`, { qty: digits(qty) });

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
      for (const href of ['/administration', REGISTER]) expect(html).toContain(`href="${href}"`);
    }
  });

  it('starts from a request: with none named, it says so and leads to those that wait for an issue', () => {
    for (const asked of ['', '?materialRequestId=']) {
      afresh();
      const html = creating({}, asked);
      expect(html, asked).not.toContain('<form');
      expect(html, asked).toContain('يبدأ إذن الصرف من طلب صرف معتمد');
      const link = awaitingIssuePath().replace('&', '&amp;');
      expect(html, asked).toContain(`href="${link}"`);
      expect(html, asked).toContain(`>${ar('administration.materialRequests.awaitingIssue')}</a>`);
      expect(readLeft).not.toHaveBeenCalled();
    }
    // Whoever may not open the requests is sent to none.
    for (const html of [creating({ keys: WRITES }, ''), creating({ keys: WRITES, left: NONE })]) {
      expect(html).not.toContain('href="/administration/material-requests');
    }
  });

  it('opens no new form where nothing is left of the request, once that was read and not before', () => {
    const none = creating({ left: NONE });
    expect(none).not.toContain('<form');
    expect(none).toContain(NOTHING_LEFT);
    expect(none).toMatch(
      new RegExp(
        `href="${ITS_REQUEST}"[^>]*>${ar('administration.materialRequests.editor.record')}</a>`,
        'u',
      ),
    );
    for (const reading of [{ left: NONE, fetching: [LEFT_AT] }, { left: 'unread' }] as const) {
      afresh();
      const html = creating(reading);
      expect(html).not.toContain('<form');
      expect(html).not.toContain(NOTHING_LEFT);
      expect(html).not.toContain(RETRY);
    }
  });

  it('opens on a reading that is not being asked again, for its quantities are filled in from it', () => {
    // One kept from an earlier visit: another issue may have been posted since.
    expect(creating({ fetching: [LEFT_AT] })).not.toContain('<form');
    // Nor while it waits for the reader to be online again, nor after it failed.
    for (const waits of [{ isPaused: true }, { error: crashed }]) {
      vi.mocked(useIssuableLines).mockReturnValueOnce({
        data: LEFT,
        error: null,
        isFetching: false,
        isPaused: false,
        ...waits,
      } as never);
      expect(creating(), JSON.stringify(waits)).not.toContain('<form');
    }
    // Answered afresh, it fills the boxes; open, no later reading closes the form or moves them.
    creating();
    expect(quantities()).toEqual(['5', '4', '']);
    const fewer = issuableLines({ lines: [{ ...PAPER, leftQty: 2, onHandQty: 3 }, PENS] });
    for (const reading of [{ left: fewer, fetching: [LEFT_AT] }, { left: fewer }]) {
      expect(creating(reading)).toContain('<form');
      expect(quantities()).toEqual(['5', '4']);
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
    await vi.waitFor(() => expect(readLeft).toHaveBeenCalledWith('mr-1'));
  });

  it('draws no form where the server offers no edit, and says why with the way back', () => {
    const shut = (reason: string): Detail =>
      issueDraft({ availableActions: [act('edit', CREATE, reason)] });
    for (const [issue, by, reason] of [
      [issuePosted(), 'ISS-2027-000001', null],
      [issueCancelled(), ar(`${STOCK}.noNumber`), null],
      [shut('outOfReach'), ar(`${STOCK}.unnumbered`), 'outOfReach'],
      [shut('notIssuable'), ar(`${STOCK}.unnumbered`), 'notIssuable'],
    ] as const) {
      afresh();
      const html = editing(issue);
      expect(html).not.toContain('<form');
      expect(html).toContain(ar(`${E}.notEditable`));
      expect(html).toMatch(new RegExp(`href="${REGISTER}/si-1"[^>]*>${by}</a>`, 'u'));
      for (const one of ['outOfReach', 'notIssuable']) {
        expect(html.includes(ar(`${P}.reasons.${one}`)), `${by} ${one}`).toBe(one === reason);
      }
      // Nor is what is left asked for, which only a form would show.
      expect(vi.mocked(useIssuableLines).mock.lastCall?.[1]).toBe(false);
    }
    editing();
    expect(vi.mocked(useIssuableLines).mock.lastCall).toEqual(['mr-1', true]);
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
    const never = 'تعذّرت قراءة بنود طلب الصرف المتبقي صرفها، فلا تظهر هنا إلا بنود هذه المسودة.';
    const html = editing(DRAFT, { left: 'unread', failing: [LEFT_AT], failure: crashed });
    expect(keysOf(html)).toEqual(ALL.slice(0, 2));
    expect(unreadOf(html)).toBe(never);
    expect(html).not.toContain(NOTHING_LEFT);
    // The record's own figures stand for it.
    const pens = text(cardOf(html, PENS));
    expect(pens).toContain(ar(`${P}.lines.leftIs`, { qty: digits(5) }));
    expect(pens).toContain(ar(`${P}.lines.onHandIs`, { qty: digits(12) }));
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
    expect(keysOf(old)).toEqual(ALL);
    expect(unreadOf(old)).toBe(ar(`${E}.issuableUnread`));
  });

  it('says over the form it keeps that the draft could not be read again, and asks once more', async () => {
    expect(unreadOf(editing())).toBeNull();
    const html = editing(DRAFT, { failing: [DRAFT_AT, LEFT_AT], failure: crashed });
    expect(html).toContain('<form');
    // One box says both, and its retry asks for both.
    expect(unreadOf(html)).toBe(ar(`${E}.unread`));
    expect(times(html, 'data-issue-unread')).toBe(1);
    read.mockResolvedValue(DRAFT);
    readLeft.mockResolvedValue(LEFT);
    press(RETRY);
    await vi.waitFor(() => expect(read).toHaveBeenCalledWith('si-1'));
    expect(readLeft).toHaveBeenCalledOnce();
  });

  it('is mounted afresh for each draft, and for each request', () => {
    expect(SOURCE).toContain('return <StoredIssue key={id} id={id} />;');
    expect(SOURCE).toContain(
      'return <NewIssue key={materialRequestId} materialRequestId={materialRequestId} />;',
    );
  });

  it('is left for the request or for the record by «إلغاء», and for the register without the requests’ key', () => {
    for (const [draw, to] of [
      [creating, ITS_REQUEST],
      [() => creating({ keys: WRITES }), REGISTER],
      [editing, `${REGISTER}/si-1`],
    ] as const) {
      afresh();
      draw();
      press(ar('common.cancel'));
      expect(page.navigate).toHaveBeenLastCalledWith(to);
    }
  });
});

describe('the request it is on', () => {
  const factsOf = (html: string): [string, string][] =>
    [
      ...(html.split('<dl')[1]?.split('</dl>')[0] ?? '').matchAll(
        /<dt[^>]*>([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/gu,
      ),
    ].map((m) => [text(m[1] ?? ''), text(m[2] ?? '')]);
  const facts = [
    [ar(`${P}.fields.request`), 'MR-2027-000001'],
    [ar(`${P}.fields.department`), LEFT.departmentName?.ar],
    [ar(`${STOCK}.fields.warehouse`), STORE.name.ar],
    [ar(`${STOCK}.fields.warehouseCode`), STORE.code],
  ];

  it('is told as text, on a new issue and on a stored draft alike: neither is its to change', () => {
    const fresh = creating();
    expect(factsOf(fresh)).toEqual(facts);
    afresh();
    const stored = editing();
    // A draft knows its store's branch too.
    expect(factsOf(stored)).toEqual([
      ...facts,
      [ar(`${STOCK}.fields.branch`), DRAFT.branchName.ar],
    ]);
    for (const html of [fresh, stored]) expect(html).not.toContain(`href="${ITS_REQUEST}"`);
  });

  it('has a dash for a department nobody can name now', () => {
    const html = creating({ left: { ...LEFT, departmentName: null } });
    expect(factsOf(html)[1]).toEqual([ar(`${P}.fields.department`), '—']);
  });

  it('may have other drafts, each named with a link that leaves the form where it is', () => {
    const mona = { id: 'si-7', writtenBy: { ar: 'منى سمير', en: 'Mona Samir' }, day: '2027-01-08' };
    const note = (html: string): string =>
      text(/data-issue-note="otherDraft"[^>]*>([\s\S]*?)<\/p>/u.exec(html)?.[1] ?? '');
    const fresh = creating({ left: { ...LEFT, drafts: [mona] } });
    afresh();
    // On a stored draft they are its record's, which leaves itself out: the reading lists them all.
    const stored = editing(issueDraft({ otherDrafts: [mona] }), {
      left: { ...LEFT, drafts: [mona, { ...mona, id: 'si-1' }] },
    });
    for (const html of [fresh, stored]) {
      expect(note(html)).toContain('منى سمير');
      expect(times(html, 'data-issue-note="otherDraft"')).toBe(1);
      expect(html).toMatch(apart(`${REGISTER}/si-7`, ar(`${P}.notes.open`)));
    }
    afresh();
    expect(creating()).not.toContain('data-issue-note');
  });
});

describe('who takes the goods', () => {
  it('starts as whoever asked, and as nobody, with a word of why, where the server names none', () => {
    const fresh = creating();
    expect(page.person).toMatchObject({ of: 'stockIssue', value: 'e-1', valueLabel: 'سمير عادل' });
    // No label of a form names a picker, so its box is told whom it finds.
    expect(page.person?.searchLabel).toBe(ar(`${P}.fields.recipient`));
    expect(underPerson(fresh)).toBeNull();
    afresh();
    const gone = (): string => creating({ left: { ...LEFT, requester: null } });
    const html = gone();
    expect(page.person).toMatchObject({ value: '', valueLabel: '' });
    expect(underPerson(html)).toEqual([
      'slate',
      'مقدم الطلب ترك العمل، أو هو خارج نطاق صلاحيتك أو خارج الفرع المختار في الشريط العلوي — اختر من يستلم الأصناف.',
    ]);
    name('e-7', 'منى سمير (9910077)');
    expect(underPerson(gone())).toBeNull();
    afresh();
    // A draft has one, whoever asked.
    expect(underPerson(editing(DRAFT, { left: { ...LEFT, requester: null } }))).toBeNull();
    expect(page.person).toMatchObject({ value: 'e-1', valueLabel: 'سمير عادل (9910052)' });
  });

  it('is asked for: taken out of the box, Save names it and sends nothing', async () => {
    creating();
    name('', '');
    const before = creating();
    expect(red(before)).toBe(0);
    // Taken out by the reader, nobody is said to have left.
    expect(underPerson(before)).toBeNull();
    await pressSave();
    const html = creating();
    expect(create).not.toHaveBeenCalled();
    expect(missing(html)).toContain(`: ${ar(`${P}.fields.recipient`)}.`);
    expect(red(html)).toBe(1);
  });

  it('is sent as the person named last, and alone where nothing else of a draft changed', async () => {
    create.mockResolvedValue(DRAFT);
    creating();
    name('e-7', 'منى سمير (9910077)');
    creating();
    expect(page.person).toMatchObject({ value: 'e-7', valueLabel: 'منى سمير (9910077)' });
    await pressSave();
    expect(create.mock.lastCall?.[0].recipientEmployeeId).toBe('e-7');
    afresh();
    update.mockResolvedValue(DRAFT);
    editing();
    name('e-7', 'منى سمير (9910077)');
    editing();
    await pressSave();
    expect(update).toHaveBeenCalledExactlyOnceWith('si-1', {
      version: 2,
      recipientEmployeeId: 'e-7',
    });
  });

  it('refused as having left is said at their box until somebody else is named', async () => {
    const words = ar(`${P}.refusals.recipientExited`);
    create.mockRejectedValue(exited);
    creating();
    await pressSave();
    const html = creating();
    expect([alertOf(html), underPerson(html)]).toEqual([words, ['red', words]]);
    expect(page.person?.error).toBe(true);
    // What is typed elsewhere does not answer it.
    expect(underPerson(typedOn(creating, [[NOTES, 'صباحًا']]))).toEqual(['red', words]);
    name('e-7', 'منى سمير (9910077)');
    const answered = creating();
    expect([alertOf(answered), underPerson(answered)]).toEqual([null, null]);
    expect(page.person?.error).toBe(false);
  });
});

describe('the lines', () => {
  it('are what is left of the request, as the server sent it, each as text: none is added or taken off', () => {
    const html = creating();
    expect(keysOf(html)).toEqual(ALL);
    expect(html).toContain('اترك البند الذي لا يُصرف منه شيء فارغًا، فلا يُحفظ في الإذن.');
    const paper = cardOf(html, PAPER);
    expect(paper).toContain('ورق تصوير');
    expect(paper).toMatch(/<span dir="ltr"[^>]*>ITM-00001<\/span>/u);
    for (const words of [
      `${ar(`${STOCK}.lines.unit`)}: رزمة`,
      ar(`${P}.lines.leftIs`, { qty: digits(5) }),
      ar(`${P}.lines.onHandIs`, { qty: digits(40) }),
      // What the asker wrote beside it.
      `${ar(`${P}.lines.askedNotes`)}: مقاس A4`,
    ])
      expect(text(paper)).toContain(words);
    expect(cardOf(html, PENS)).not.toContain('data-issue-asked');
    expect(text(cardOf(html, TONER))).toContain(`${ar(`${STOCK}.lines.unit`)}: —`);
    // The two at the form's foot are its only buttons.
    expect(page.buttons.map((props) => props.children)).toEqual([
      ar('common.cancel'),
      ar('common.save'),
    ]);
  });

  it('open filled on a new issue with what is left and there, which nothing is wrong with', () => {
    const html = creating();
    expect(quantities()).toEqual(['5', '4', '']);
    expect(red(html)).toBe(0);
    expect(html).not.toMatch(/<p class="text-xs text-(?:amber|red)-/u);
  });

  it('are on a stored draft what is left, with what it holds of lines with nothing left', () => {
    const drawn = (): string => editing(DRAFT, { left: { ...LEFT, lines: [TONER, PENS] } });
    const html = drawn();
    expect(keysOf(html)).toEqual([TONER, PENS, PAPER].map(({ mrLineId }) => mrLineId));
    expect(quantities()).toEqual(['', '2', '3']);
    expect(box(LINE_NOTES(2)).value).toBe('للدور الثاني');
    // Nothing is left of that one: it says so under what the draft holds of it.
    expect(under(html, QTY(3))).toEqual(['amber', ar(`${P}.lines.leftNone`)]);
    // Emptied, such a line keeps its card: the draft holds it until it is saved without it.
    expect(keysOf(typedOn(drawn, [[QTY(3), '']]))).toHaveLength(3);
  });

  it('say what the store is short of in amber, each line in its turn, and it holds no Save', async () => {
    const twice = issueLine({ ...PENS, lineId: 'il-3', mrLineId: TONER.mrLineId });
    const html = newOf([
      [QTY(2), '6'],
      [QTY(3), '1'],
    ]);
    expect(under(html, QTY(2))).toEqual(['amber', ar(`${STOCK}.lines.short`, { qty: digits(4) })]);
    expect(under(html, QTY(3))).toEqual(['amber', ar(`${STOCK}.lines.shortNone`)]);
    create.mockResolvedValue(DRAFT);
    await pressSave();
    expect(create.mock.lastCall?.[0].lines.map(({ qty }) => qty)).toEqual([6, 1]);
    // Two lines of one item: the second is left what the first does not take.
    afresh();
    const both = editing(
      issueDraft({ lines: [issueLine({ ...PENS, qty: 3 }), { ...twice, qty: 3 }] }),
      {
        left: { ...LEFT, lines: [PENS, { ...PENS, mrLineId: TONER.mrLineId }] },
      },
    );
    expect([under(both, QTY(1)), under(both, QTY(2))]).toEqual([
      null,
      ['amber', ar(`${STOCK}.lines.short`, { qty: digits(1) })],
    ]);
  });

  it('name the unit an item changed to since the draft was written', () => {
    const changed = issueLine({
      unitNow: { unitId: 'u-box', unitName: { ar: 'علبة', en: 'Box' } },
    });
    const html = editing(issueDraft({ lines: [changed] }));
    expect(cardOf(html, PAPER)).toContain('data-issue-unit');
    expect(cardOf(html, PENS)).not.toContain('data-issue-unit');
  });

  it('say nothing of what is left or there where that is not known, never that it is 0', () => {
    const lines = DRAFT.lines.map((line) => ({ ...line, leftQty: null, onHandQty: null }));
    const html = editing(issueDraft({ lines }), {
      left: 'unread',
      failing: [LEFT_AT],
      failure: crashed,
    });
    expect(keysOf(html)).toEqual(ALL.slice(0, 2));
    for (const key of ['leftIs', 'onHandIs']) {
      const [words = ''] = ar(`${P}.lines.${key}`, { qty: '|' }).split('|');
      expect(html, key).not.toContain(words);
    }
    expect(html).not.toMatch(/<p class="text-xs text-(?:amber|red)-/u);
  });

  it('are never refused here for an item or a warehouse retired since: the server gives what is there', () => {
    for (const file of [
      'pages/StockIssueEditorPage.tsx',
      'components/StockIssueLineFields.tsx',
      'lib/stock-issue-form.ts',
    ]) {
      const source = readFileSync(join(HERE, '..', file), 'utf8');
      expect(source, file).not.toMatch(/\.active\b|isActive|retired|useWritableWarehouses/u);
    }
  });
});

describe('a form once it is open', () => {
  it('is not closed by a reading that brings nothing more: it says so over the cards kept', async () => {
    newOf([
      [NOTES, 'صباحًا'],
      [QTY(2), '2'],
    ]);
    const html = creating({ left: NONE });
    expect(html).toContain('<form');
    // The line typed on stays, the emptied ones go, and it is said why.
    expect(keysOf(html)).toEqual([PENS.mrLineId]);
    expect(box(NOTES).value).toBe('صباحًا');
    expect(quantities()).toEqual(['2']);
    expect(html).toContain(NOTHING_LEFT);
    expect(html.indexOf(NOTHING_LEFT)).toBeLessThan(html.indexOf('data-issue-line'));
    expect(under(html, QTY(1))).toEqual(['red', ar(`${P}.lines.leftNone`)]);
    await pressSave();
    expect(create).not.toHaveBeenCalled();
    // Left again, it is as it was.
    expect(keysOf(creating())).toEqual(ALL);
  });

  it('says that nothing is left of a request whose cards are all empty, and not only that none is drawn', () => {
    newOf([]);
    const html = creating({ left: NONE });
    expect(keysOf(html)).toEqual([]);
    expect(html).toContain(NOTHING_LEFT);
    expect(html).not.toContain(ar(`${P}.noLines`));
    expect(html).not.toContain(ar(`${E}.linesHint`));
  });

  it('is not closed by one that failed: the last figures stay, said to be old, and hold no save', async () => {
    newOf([[QTY(3), '9']]);
    const html = creating({ failing: [LEFT_AT], failure: crashed });
    expect(keysOf(html)).toEqual(ALL);
    expect(unreadOf(html)).toBe(ar(`${E}.issuableUnread`));
    // It is advice now, for some may have been left since: the server is asked.
    expect(under(html, QTY(3))).toEqual(['amber', OVER_LEFT(2)]);
    readLeft.mockResolvedValue(LEFT);
    press(RETRY);
    await vi.waitFor(() => expect(readLeft).toHaveBeenCalledExactlyOnceWith('mr-1'));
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

  it('follows a newer reading of what is left and there, on a draft too', () => {
    editing();
    const fewer = { ...LEFT, lines: [{ ...PAPER, leftQty: 4, onHandQty: 2 }, PENS] };
    const html = editing(DRAFT, { left: fewer });
    expect(keysOf(html)).toEqual(ALL.slice(0, 2));
    const paper = text(cardOf(html, PAPER));
    expect(paper).toContain(ar(`${P}.lines.leftIs`, { qty: digits(4) }));
    expect(paper).toContain(ar(`${P}.lines.onHandIs`, { qty: digits(2) }));
    expect(under(html, QTY(1))).toEqual(['amber', ar(`${STOCK}.lines.short`, { qty: digits(2) })]);
    expect(quantities()).toEqual(['3', '2']);
  });

  it('follows the draft read again where what is left was never read, and not the draft it opened on', () => {
    const never = { left: 'unread', failing: [LEFT_AT], failure: crashed } as const;
    editing(DRAFT, never);
    // Another issue of the same request was posted meanwhile: two are left of the three written here.
    const [paper, pens] = DRAFT.lines;
    if (paper === undefined || pens === undefined) throw new Error('the draft has two lines');
    const now = issueDraft({ version: 4, lines: [{ ...paper, leftQty: 2 }, pens] });
    const html = editing(now, never);
    expect(under(html, QTY(1))).toEqual(['amber', OVER_LEFT(2)]);
    expect(quantities()).toEqual(['3', '2']);
  });

  it('stays, with what was typed, once its draft or its request ended: Save says why it is held', async () => {
    for (const ended of [issuePosted(), issueCancelled()]) {
      afresh();
      typedOn(editing, [[NOTES, 'يستلمها غيره']]);
      const moved = editing(ended);
      expect(moved).toContain('يستلمها غيره</textarea>');
      const status = ar(`administration.postingStatus.${ended.status}`);
      expect(alertOf(moved)).toBe(ar(`${E}.movedOn`, { status }));
      expect(moved).toMatch(apart(`${REGISTER}/si-1`, ar(`${E}.record`)));
      // The alert is a long form away from Save, whose tooltip a phone never shows.
      expect(heldBy(moved)).toBe(ar(`${E}.notEditable`));
      expect(moved.indexOf('data-issue-held')).toBeGreaterThan(moved.lastIndexOf('</ol>'));
      expect(save()).toMatchObject({ disabled: true, title: ar(`${E}.notEditable`) });
      await pressSave();
      expect(update).not.toHaveBeenCalled();
    }
    // A form that is not saved any more says nothing of a reading that failed, and offers no retry of it.
    afresh();
    const unread = { left: 'unread', failing: [LEFT_AT], failure: crashed } as const;
    expect(unreadOf(editing(DRAFT, unread))).not.toBeNull();
    expect(unreadOf(editing(issuePosted(), unread))).toBeNull();
    afresh();
    editing();
    // The trail over the title names it as it is now: it took its number as it was posted.
    expect(editing(issuePosted())).toContain('>ISS-2027-000001</');
    const shut = editing(
      issueDraft({
        version: 4,
        issuable: false,
        availableActions: [act('edit', CREATE, 'notIssuable')],
      }),
    );
    const why = 'لم يعد يُصرف شيء على طلب الصرف هذا.';
    expect([alertOf(shut), heldBy(shut)]).toEqual([why, why]);
    // Said in the red box, it is not said in an amber one too.
    expect(shut).not.toContain('data-issue-note');
    // Offered again, it is as it was.
    const again = editing();
    expect([alertOf(again), heldBy(again)]).toEqual([null, null]);
    expect(save()).toMatchObject({ disabled: false });
  });
});

describe('Save', () => {
  it('is never disabled for what is missing: it names each box, and sends nothing', async () => {
    let html = newOf([
      [LINE_NOTES(1), 'مقاس A3'],
      [LINE_NOTES(3), 'عند الوصول'],
    ]);
    expect(save()).toMatchObject({ disabled: false });
    // What is not written yet is asked for once Save was pressed, and not before.
    expect([red(html), under(html, QTY(1))]).toEqual([0, null]);
    await pressSave();
    html = creating();
    expect(create).not.toHaveBeenCalled();
    for (const at of [QTY(1), QTY(3)]) expect(missing(html)).toContain(at);
    expect(red(html)).toBe(2);
    expect(under(html, QTY(1))).toEqual(['red', ar(`${P}.errors.qty`)]);
    // Nothing is asked of a line nobody typed on.
    expect(missing(html)).not.toContain(QTY(2));
  });

  it('is held by a quantity that is wrong, which is said as it is typed, with what is left', async () => {
    for (const [typed, words] of [
      ['0', ar(`${P}.errors.qty`)],
      ['1000001', ar(`${P}.errors.qty`)],
      ['6', OVER_LEFT(5)],
    ] as const) {
      afresh();
      const html = newOf([[QTY(1), typed]]);
      expect(under(html, QTY(1)), typed).toEqual(['red', words]);
      await pressSave();
      expect(create, typed).not.toHaveBeenCalled();
      expect(missing(creating()), typed).toContain(QTY(1));
    }
  });

  it('sends a new issue as it opened, says so and opens the draft’s record', async () => {
    create.mockResolvedValue(DRAFT);
    creating();
    await pressSave();
    expect(create).toHaveBeenCalledExactlyOnceWith({
      materialRequestId: 'mr-1',
      recipientEmployeeId: 'e-1',
      lines: [
        { mrLineId: PAPER.mrLineId, qty: 5 },
        { mrLineId: PENS.mrLineId, qty: 4 },
      ],
    });
    expect(success).toHaveBeenCalledExactlyOnceWith(ar('administration.rfqs.created'));
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith(`${REGISTER}/si-1`);
  });

  it('sends what was typed, and no line that was emptied', async () => {
    create.mockResolvedValue(DRAFT);
    newOf([
      [NOTES, ' صباحًا '],
      [QTY(2), '٣'],
      [LINE_NOTES(2), ' للدور الثاني '],
    ]);
    // As long as the contract takes them, and no longer.
    expect(box(NOTES)).toMatchObject({ dir: 'auto', maxLength: 2000 });
    await pressSave();
    expect(create.mock.lastCall?.[0]).toMatchObject({
      notes: 'صباحًا',
      lines: [{ mrLineId: PENS.mrLineId, qty: 3, notes: 'للدور الثاني' }],
    });
    // With no line yet it is a draft too.
    afresh();
    newOf([]);
    await pressSave();
    expect(create.mock.lastCall?.[0].lines).toEqual([]);
  });

  it('sends of a stored draft what changed alone, with its version, and never its request', async () => {
    update.mockResolvedValue(DRAFT);
    typedOn(editing, [[NOTES, '']]);
    await pressSave();
    expect(update).toHaveBeenLastCalledWith('si-1', { version: 2, notes: null });
    expect(success).toHaveBeenLastCalledWith(ar(`${P}.updated`));
    expect(page.navigate).toHaveBeenLastCalledWith(`${REGISTER}/si-1`);
    afresh();
    typedOn(editing, [[QTY(1), '4']]);
    await pressSave();
    expect(update).toHaveBeenLastCalledWith('si-1', {
      version: 2,
      lines: [
        { mrLineId: PAPER.mrLineId, qty: 4 },
        { mrLineId: PENS.mrLineId, qty: 2, notes: 'للدور الثاني' },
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
    expect(page.navigate.mock.calls).toEqual([[`${REGISTER}/si-1`], [`${REGISTER}/si-1`]]);
  });

  it('is not held for a line that others issued of since by whoever mends the notes alone', async () => {
    update.mockResolvedValue(DRAFT);
    const fewer = { ...LEFT, lines: [{ ...PAPER, leftQty: 1 }, PENS] };
    const drawn = (): string => editing(DRAFT, { left: fewer });
    const html = typedOn(drawn, [[NOTES, 'يستلمها غيره']]);
    // It is said all the same, as advice.
    expect(under(html, QTY(1))).toEqual(['amber', OVER_LEFT(1)]);
    await pressSave();
    expect(update).toHaveBeenLastCalledWith('si-1', { version: 2, notes: 'يستلمها غيره' });
    // Once its lines go too, each of them is judged.
    update.mockClear();
    afresh();
    const lines = typedOn(drawn, [[LINE_NOTES(2), 'للدور الثالث']]);
    expect(under(lines, QTY(1))).toEqual(['red', OVER_LEFT(1)]);
    await pressSave();
    expect(update).not.toHaveBeenCalled();
  });

  it('sends one alone of two presses, however soon the second comes', async () => {
    let taken: (issue: Detail) => void = () => undefined;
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
    typedOn(editing, [[NOTES, 'يستلمها غيره']]);
    await pressSave();
    expect(success).toHaveBeenLastCalledWith(ar(`${P}.updated`), gone);
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith('/administration');
  });
});

/** Only three of what was sent at `line` are left to issue. */
const overBy = (line: number, left = '3'): ApiError =>
  refusedBy([{ field: `lines.${String(line)}.qty`, code: 'qtyTooLarge', message: left }]);
const onItem = (item: string, words: string): string =>
  ar('administration.rfqs.refusals.onItem', { item: isolatedLabel(item), words });

describe('a save answered after the reader left', () => {
  const toastOf = (title: string, by: string): string =>
    ar(`${REQUEST}.refusals.${title}`, { act: ar(by) });
  /** A draft has no number, so it goes by its request's. */
  const OF = `${isolatedLabel('MR-2027-000001')}: `;
  const newPens = (): string => newOf([[QTY(2), '8']]);
  const morePens = (): string => typedOn(editing, [[QTY(2), '8']]);

  it('says that it was taken, and takes them nowhere', async () => {
    let taken: (issue: Detail) => void = () => undefined;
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

  it('says why it was refused, by its request and its item, or where an unanswered one may be', async () => {
    const over = onItem(PENS.itemName.ar, OVER_LEFT(3));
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
    // The paper's card is left empty, so the pens' line was the first that was sent.
    create.mockRejectedValue(overBy(0));
    newOf([[QTY(2), '8']]);
    // The boxes stay open while it is out: a card above it is typed on before the answer comes.
    page.submit?.();
    type(QTY(1), '4');
    await settled();
    const html = creating();
    expect(under(html, QTY(2))).toEqual(['red', OVER_LEFT(3)]);
    expect(under(html, QTY(1))).toBeNull();
    // Above it goes by its item, for its number there is not its card's.
    expect(alertOf(html)).toBe(onItem(PENS.itemName.ar, OVER_LEFT(3)));
    const answered = typedOn(creating, [[QTY(2), '3']]);
    expect([alertOf(answered), under(answered, QTY(2))]).toEqual([null, null]);
    expect(page.navigate).not.toHaveBeenCalled();
  });

  it('of several lines says above what still stands alone, once one of them was answered', async () => {
    const pens = onItem(PENS.itemName.ar, OVER_LEFT(7));
    create.mockRejectedValue(
      refusedBy([
        { field: 'lines.0.qty', code: 'qtyTooLarge', message: '0' },
        { field: 'lines.1.qty', code: 'qtyTooLarge', message: '7' },
      ]),
    );
    newOf([
      [QTY(1), '4'],
      [QTY(2), '8'],
    ]);
    await pressSave();
    expect(alertOf(creating())).toBe(
      `${onItem(PAPER.itemName.ar, ar(`${P}.lines.leftNone`))}\n${pens}`,
    );
    const answered = typedOn(creating, [[QTY(1), '3']]);
    expect(alertOf(answered)).toBe(pens);
    expect([under(answered, QTY(1)), under(answered, QTY(2))]).toEqual([
      null,
      ['red', OVER_LEFT(7)],
    ]);
  });

  it('of the line itself is said on its card until that is emptied', async () => {
    update.mockRejectedValueOnce(refusedBy([{ field: 'lines.1.mrLineId', code: 'unknownLine' }]));
    typedOn(editing, [[QTY(2), '8']]);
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

  it('of the request is said above alone, and anything else in its code’s own words', async () => {
    const gone = new ApiError(ErrorCodes.NOT_FOUND, 'x', 404);
    for (const [error, words] of [
      [notIssuable, ar(`${P}.reasons.notIssuable`)],
      [forbidden, errorMessage(forbidden, 'ar')],
      [gone, errorMessage(gone, 'ar')],
    ] as const) {
      afresh();
      create.mockReset().mockRejectedValue(error);
      newOf([[QTY(2), '2']]);
      await pressSave();
      const html = creating();
      expect(alertOf(html)).toBe(words);
      expect(times(html, words)).toBe(1);
      expect(quantities()).toEqual(['', '2', '']);
      expect(save()).toMatchObject({ disabled: false });
    }
  });

  it('stands over the notes and over a box that goes with a newer reading', async () => {
    create.mockRejectedValue(forbidden);
    creating();
    await pressSave();
    const drafts = [{ id: 'si-7', writtenBy: null, day: '2027-01-08' }];
    const html = creating({ left: { ...LEFT, drafts }, failing: [LEFT_AT], failure: crashed });
    const order = [
      'data-administration-refusal',
      'data-issue-note',
      'data-issue-unread',
      '<h3',
    ].map((mark) => html.indexOf(mark));
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
});

describe('a save that no answer came to', () => {
  /** This request's draft issues, whatever the register last remembered. */
  const DRAFTS = apart(`${REGISTER}?status=draft&materialRequestId=mr-1`, ar(`${E}.drafts`));

  it('may have written a new draft: it says so, with the way to the request’s drafts, and stays open', async () => {
    create.mockRejectedValueOnce(crashed);
    newOf([[QTY(2), '2']]);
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
    expect(update).toHaveBeenLastCalledWith('si-1', { version: 2 });
    await vi.waitFor(() => expect(alertOf(editing(landed))).toBe(ar(`${E}.stale`)));
    // What was put back here is a change from what landed.
    expect(box(NOTES).value).toBe(DRAFT.notes);
    expect(page.navigate).not.toHaveBeenCalled();
    update.mockResolvedValue(landed);
    await pressSave();
    expect(update).toHaveBeenLastCalledWith('si-1', { version: 3, notes: DRAFT.notes });
  });

  it('is not one that was refused: all put back since, nothing is sent', async () => {
    update.mockRejectedValueOnce(forbidden);
    typedOn(editing, [[NOTES, 'يستلمها غيره']]);
    await pressSave();
    typedOn(editing, [[NOTES, DRAFT.notes ?? '']]);
    await pressSave();
    expect(update).toHaveBeenCalledOnce();
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith(`${REGISTER}/si-1`);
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
    expect(page.navigate).toHaveBeenLastCalledWith(`${REGISTER}/si-1`);
  });
});

describe('a save judged against a draft that has moved on', () => {
  /** Someone else gave one ream more, wrote a note, named another person and put a toner in. */
  const NEWER: Detail = {
    ...DRAFT,
    version: 5,
    notes: 'راجعه المشرف',
    recipientEmployeeId: 'e-7',
    recipientName: 'منى سمير',
    lines: [
      issueLine({ qty: 4 }),
      DRAFT.lines[1]!,
      issueLine({
        lineId: 'il-3',
        mrLineId: TONER.mrLineId,
        itemId: TONER.itemId,
        itemCode: TONER.itemCode,
        itemName: TONER.itemName,
        unitName: null,
        qty: 1,
        leftQty: 2,
        onHandQty: 0,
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
    expect(quantities()).toEqual(['4', '8', '1']);
    expect(page.person).toMatchObject({ value: 'e-7', valueLabel: 'منى سمير (9910052)' });
    update.mockResolvedValue(NEWER);
    await pressSave();
    expect(read).toHaveBeenCalledOnce();
    const [id, { lines, ...rest }] = update.mock.lastCall ?? ['', { version: 0 }];
    expect([id, rest]).toEqual(['si-1', { version: 5 }]);
    expect(lines?.map(({ mrLineId, qty }) => [mrLineId, qty])).toEqual(
      ALL.map((line, at) => [line, [4, 8, 1][at]]),
    );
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
    expect(quantities()).toEqual(['4', '8', '1']);
  });

  it('says nothing until the re-read has answered, and keeps what was typed while it was out', async () => {
    let taken: (issue: Detail) => void = () => undefined;
    read.mockImplementation(() => new Promise((resolve) => (taken = resolve)));
    refusedAsStale();
    await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
    expect(alertOf(editing())).toBeNull();
    expect(save()).toMatchObject({ loading: true });
    typedOn(editing, [[LINE_NOTES(1), 'مقاس A3']]);
    taken(NEWER);
    await settled();
    expect(alertOf(editing(NEWER))).toBe(ar(`${E}.stale`));
    expect(box(LINE_NOTES(1)).value).toBe('مقاس A3');
    expect(save()).toMatchObject({ loading: false });
  });

  it('changes nothing when the re-read fails, says so once, and merges on its retry', async () => {
    read.mockRejectedValueOnce(crashed);
    refusedAsStale();
    await vi.waitFor(() => expect(alertOf(editing())).toBe(ar(`${E}.staleUnread`)));
    // The alert's own retry stands for it: the page's box does not say it again.
    const html = editing(DRAFT, { failing: [DRAFT_AT] });
    expect(unreadOf(html)).toBeNull();
    expect(quantities()).toEqual(['3', '8', '']);
    let taken: (issue: Detail) => void = () => undefined;
    read.mockImplementation(() => new Promise((resolve) => (taken = resolve)));
    press(RETRY);
    editing();
    // Held while it reads, so a second press asks nothing more.
    expect(page.buttons.find((props) => named(props, RETRY))).toMatchObject({ loading: true });
    taken(NEWER);
    await vi.waitFor(() => expect(alertOf(editing(NEWER))).toBe(ar(`${E}.stale`)));
    expect(quantities()).toEqual(['4', '8', '1']);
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
    read.mockResolvedValue(issuePosted());
    refusedAsStale();
    const moved = ar(`${E}.movedOn`, { status: ar('administration.postingStatus.posted') });
    await vi.waitFor(() => expect(alertOf(editing())).toBe(moved));
    expect(quantities()).toEqual(['3', '8', '']);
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
