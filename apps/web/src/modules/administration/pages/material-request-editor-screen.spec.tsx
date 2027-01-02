// A material request's editor, proven against what it renders (P6 plan §9.4; P6.W2): one form for a new request
// and a stored draft, and none where the server offers no edit, nor before the stores it may ask are read; who
// may begin none told why; the store chosen from that short list, its one store chosen already, and one
// retired since still named and said to be; nothing said of the stock; what is missing named box by box; a
// refusal beside what it names, wherever that line stands by then, until the reader has answered it; and a
// save that no answer came to, or that met a newer draft, never losing what was typed.
//
// The suite runs in node with no DOM, so nothing is pressed in a page, as in
// `stock-adjustment-editor-screen.spec.tsx`: the states of the page's own components are kept in `page.held`
// from one drawing to the next, each known by the component that asks for it, and the form, its boxes, buttons
// and pickers are watched. So a case runs what a press would run, and draws the page again over what it left.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type * as ButtonModule from '../../../shared/ui/Button';
import type * as FormModule from '../../../shared/ui/form';
import type * as ErrorStateModule from '../../../shared/ui/states/ErrorState';
import {
  ErrorCodes,
  type AdministrationItemDto,
  type AdministrationMaterialRequestDetailDto,
  type AdministrationMaterialRequestLineDto,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatNumber } from '../../../shared/lib/format';
import { toast } from '../../../shared/ui/toast/toast-store';
import { materialRequestKey, requestableWarehousesKey } from '../api/administration-keys';
import * as requestsApi from '../api/material-requests-api';
import { isolatedLabel } from '../components/DocumentAttachments';
import { itemPickerLabel } from '../components/ItemPicker';
import { type MaterialStore } from '../lib/material-request-form';
import {
  materialDetail,
  materialDraft,
  materialLine,
  materialPending,
  materialReturned,
  materialUntouched,
} from '../material-request-fixtures';
import { act } from '../purchase-request-fixtures';
import { ar, item, renderScreen, text } from '../screen-fixtures';
import { STORE } from '../stock-fixtures';
import { MaterialRequestEditorPage } from './MaterialRequestEditorPage';

type Detail = AdministrationMaterialRequestDetailDto;
type Line = AdministrationMaterialRequestLineDto;
/** What a box, a button or a picker of the page was drawn with. */
type Drawn = Record<string, unknown>;
const page = vi.hoisted(() => ({
  navigate: vi.fn(),
  held: {} as Record<string, unknown[]>,
  asked: {} as Record<string, number>,
  submit: null as (() => void) | null,
  boxes: [] as Drawn[],
  buttons: [] as Drawn[],
  items: [] as Drawn[],
  added: { current: 0 },
  here: { current: true },
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  const KEPT = ['StoredMaterialRequest', 'NewMaterialRequest', 'EditorForm', 'useRequiredFields'];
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
vi.mock('../../../shared/ui/states/ErrorState', async (importOriginal) => {
  const actual = await importOriginal<typeof ErrorStateModule>();
  return {
    ...actual,
    // Its retry is a button of its own, not the shared one.
    ErrorState: (props: Parameters<typeof actual.ErrorState>[0]) => {
      if (props.onRetry !== undefined) {
        page.buttons.push({ children: ar('common.retry'), onClick: props.onRetry });
      }
      return actual.ErrorState(props);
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
vi.mock('../api/material-requests-api', async (importOriginal) => ({
  ...(await importOriginal<typeof requestsApi>()),
  getMaterialRequest: vi.fn(),
  listRequestableWarehouses: vi.fn(),
  createMaterialRequest: vi.fn(),
  updateMaterialRequest: vi.fn(),
}));

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'MaterialRequestEditorPage.tsx'), 'utf8');

const P = 'administration.materialRequests';
const E = `${P}.editor`;
/** What any request is called by. */
const ANY = 'administration.purchaseRequests';
const STOCK = 'administration.stockAdjustments';
const REGISTER = '/administration/material-requests';
const VIEW = 'administrationMaterialRequest.view';
const CREATE = 'administrationMaterialRequest.create';
const EDIT = 'administrationMaterialRequest.edit';
const HOLDS = [VIEW, CREATE, EDIT];

const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
const read = vi.mocked(requestsApi.getMaterialRequest);
const stores = vi.mocked(requestsApi.listRequestableWarehouses);
const create = vi.mocked(requestsApi.createMaterialRequest);
const update = vi.mocked(requestsApi.updateMaterialRequest);

const MAIN: MaterialStore = {
  warehouseId: STORE.warehouseId,
  code: STORE.code,
  name: STORE.name,
};
const SPARE: MaterialStore = {
  warehouseId: 'w-2',
  code: 'CAI-02',
  name: { ar: 'مخزن القرطاسية', en: 'Stationery store' },
};
/** A store as the document that asks it names it: with its branch. */
const of = (store: MaterialStore): Detail['warehouse'] => ({
  ...store,
  branchName: STORE.branchName,
});
const nameOf = ({ name, code }: MaterialStore): string => `${name.ar} (${code})`;

/** The page is left and opened again: nothing it held is kept. */
const anew = (): void => {
  page.held = {};
  page.added.current = 0;
  page.here.current = true;
};
beforeEach(() => {
  anew();
  vi.resetAllMocks();
  success.mockImplementation(() => 'toast');
  failed.mockImplementation(() => 'toast');
});

type Seed = readonly (readonly [readonly unknown[], unknown])[];
interface Read {
  /** The stores it may ask, as read; null while they are not. */
  offers?: readonly MaterialStore[] | null;
  failing?: readonly (readonly unknown[])[];
  failure?: Error;
}
const start = (): void => {
  page.asked = {};
  page.boxes = [];
  page.buttons = [];
  page.items = [];
};
const seedOf = (key: readonly unknown[], offers: Read['offers']): Seed =>
  offers === null || offers === undefined ? [] : [[key, offers]];
const STORES = requestableWarehousesKey();
/** The page of a new request. */
const creating = ({ offers = [MAIN, SPARE], ...rest }: Read = {}): string => {
  start();
  return renderScreen({
    element: <MaterialRequestEditorPage />,
    route: `${REGISTER}/new`,
    path: `${REGISTER}/new`,
    keys: HOLDS,
    seed: seedOf(STORES, offers),
    ...rest,
  });
};
const PAPER = materialLine({ lineId: 'ln-1', itemId: 'i-1', issuedQty: 0, cancelledQty: 0 });
const PENS_LINE = materialUntouched({ lineId: 'ln-2', itemId: 'i-2' });
const DRAFT = materialDraft({ warehouse: of(MAIN), lines: [PAPER, PENS_LINE] });
const AT = materialRequestKey('mr-1');
const ITS_STORES = requestableWarehousesKey('mr-1');
/** The page of the stored draft, or of nothing read yet. */
const editing = (
  request: Detail | null = DRAFT,
  { offers = [MAIN, SPARE], ...rest }: Read = {},
): string => {
  start();
  return renderScreen({
    element: <MaterialRequestEditorPage />,
    route: `${REGISTER}/:id/edit`,
    path: `${REGISTER}/mr-1/edit`,
    keys: HOLDS,
    seed: [...(request === null ? [] : [[AT, request] as const]), ...seedOf(ITS_STORES, offers)],
    ...rest,
  });
};

const digits = (n: number): string => formatNumber(n, 'ar');
const ITEM = (n: number): string => ar(`${ANY}.editor.lineItem`, { n: digits(n) });
const QTY = (n: number): string => ar(`${ANY}.editor.lineQty`, { n: digits(n) });
const NOTES = (n: number): string => ar(`${ANY}.editor.lineNotes`, { n: digits(n) });
const REMOVE = (n: number): string => ar(`${ANY}.editor.removeLine`, { n: digits(n) });
const ADD = ar(`${ANY}.editor.addLine`);
const RETRY = ar('common.retry');
const WAREHOUSE = 'material-store';
const ITS_NOTES = 'material-notes';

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
  [...html.matchAll(/data-material-line="([^"]*)"/gu)].map((m) => m[1] ?? '');
/** One line's markup, by its key. */
const cardOf = (html: string, key: string): string =>
  html
    .split('data-material-line="')
    .find((card) => card.startsWith(`${key}"`))
    ?.split('</ol>')[0] ?? '';
/** What is said under a line's quantity, and whether as advice, as a refusal or as a hint. */
const underQty = (html: string, n: number): [tone: string, words: string] | null => {
  const after = html.split(`aria-label="${QTY(n)}"`)[1] ?? '';
  const said =
    /^[^>]*>\s*<p(?: [a-z-]+="true")? class="text-xs text-(\w+)-[^"]*">([^<]*)<\/p>/u.exec(after);
  return said === null ? null : [said[1] ?? '', said[2] ?? ''];
};
/** The words of this tone on the page, in its order. */
const inTone = (html: string, tone: 'amber' | 'red'): string[] =>
  [
    ...html.matchAll(
      new RegExp(`<p[^>]*class="text-xs text-${tone}-[^"]*"[^>]*>([^<]*)</p>`, 'gu'),
    ),
  ].map((m) => m[1] ?? '');
/** What is said under the store's box. */
const underStore = (html: string): string | null =>
  /<\/select>(?:(?!<label)[\s\S])*?<p[^>]*class="text-xs text-red-[^"]*"[^>]*>([^<]*)<\/p>/u.exec(
    html,
  )?.[1] ?? null;
/** The store's choices, each as its value and its name. */
const choices = (html: string): [string, string][] =>
  [
    ...(
      /<select[^>]*id="material-store"[^>]*>([\s\S]*?)<\/select>/u.exec(html)?.[1] ?? ''
    ).matchAll(/<option value="([^"]*)"[^>]*>([^<]*)<\/option>/gu),
  ].map((m) => [m[1] ?? '', m[2] ?? '']);
const alertOf = (html: string): string | null =>
  /data-administration-refusal="" class="[^"]*"><p[^>]*>([^<]*)<\/p>/u.exec(html)?.[1] ?? null;
const markOf = (html: string, mark: string): string | null =>
  new RegExp(`${mark}="" class="[^"]*"><p[^>]*>([^<]*)</p>`, 'u').exec(html)?.[1] ?? null;
const unreadOf = (html: string): string | null => markOf(html, 'data-material-unread');
/** What stands over a Save that cannot be pressed. */
const heldBy = (html: string): string | null =>
  /data-material-held="">([^<]*)<\/p>/u.exec(html)?.[1] ?? null;
/** The list of what stopped the save. */
const missing = (html: string): string =>
  text(/data-missing-fields="true"[^>]*>([\s\S]*?)<\/div>/u.exec(html)?.[1] ?? '');
/** How many boxes of the markup are marked as asked for. */
const red = (html: string): number => html.split('data-field-missing="true"').length - 1;
const times = (html: string, words: string): number => html.split(words).length - 1;

const refusedBy = (
  details: { field: string; code: string }[],
  code: string = ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
  status = 422,
): ApiError =>
  new ApiError(
    code,
    'server english',
    status,
    details.map((detail) => ({ message: 'server english', ...detail })),
  );
const stale = new ApiError(ErrorCodes.STALE_DOCUMENT, 'x', 409);
const crashed = new ApiError(ErrorCodes.INTERNAL, 'x', 500);
const notStocked = (line: number): ApiError =>
  refusedBy([{ field: `lines.${String(line)}.itemId`, code: 'notStocked' }]);

const PENS = item({
  id: 'i-2',
  code: 'ITM-00002',
  name: { ar: 'أقلام جاف', en: 'Ballpoint pens' },
  unitName: { ar: 'علبة', en: 'Box' },
});
const TONER = item({ id: 'i-3', code: 'ITM-00003', unitName: { ar: 'قطعة', en: 'Piece' } });

interface Typed {
  item: AdministrationItemDto;
  qty: string;
}
const TWO_PENS: Typed = { item: PENS, qty: '2' };
/** Adds a line to the new request and fills what is given of it, drawing the page again each time. */
const addLine = (n: number, typed: Partial<Typed> = TWO_PENS, read: Read = {}): string => {
  press(ADD);
  creating(read);
  if (typed.item !== undefined) pickItem(n, typed.item);
  if (typed.qty !== undefined) type(QTY(n), typed.qty);
  return creating(read);
};
/** A new request of the main store, with these lines on it. */
const written = (lines: readonly Partial<Typed>[] = [TWO_PENS], read: Read = {}): string => {
  creating(read);
  type(WAREHOUSE, MAIN.warehouseId);
  let html = creating(read);
  lines.forEach((typed, index) => {
    html = addLine(index + 1, typed, read);
  });
  return html;
};
/** The stored draft with this quantity typed on its first line. */
const changed = (request: Detail = DRAFT, qty = '6'): string => {
  editing(request);
  type(QTY(1), qty);
  return editing(request);
};

describe('the page', () => {
  it('is titled for what it does, under the module and the register', () => {
    const last = (html: string): string | undefined =>
      /<span[^>]*>([^<]*)<\/span>\s*<\/li>\s*<\/ol>/u.exec(html)?.[1];
    const fresh = creating();
    expect(fresh).toMatch(new RegExp(`<h1[^>]*>${ar(`${P}.create`)}</h1>`, 'u'));
    expect(last(fresh)).toBe(ar(`${ANY}.editor.newCrumb`));
    anew();
    const stored = editing();
    expect(stored).toMatch(new RegExp(`<h1[^>]*>${ar(`${E}.editTitle`)}</h1>`, 'u'));
    expect(last(stored)).toBe(ar(`${ANY}.unnumbered`));
    for (const html of [fresh, stored]) {
      expect(html).toContain('href="/administration"');
      expect(html).toContain(`href="${REGISTER}"`);
      expect([...html.matchAll(/<h3[^>]*>([^<]*)<\/h3>/gu)].map((m) => m[1])).toEqual([
        ar(`${ANY}.sections.request`),
        ar(`${ANY}.sections.lines`),
      ]);
    }
    // One returned to its requester has taken its number.
    anew();
    expect(last(editing(materialReturned()))).toBe('MR-2027-000001');
  });

  it('draws no form where the server offers no edit, and says why with the way back', () => {
    const reason = ar(`${ANY}.reasons.outOfReach`);
    for (const [request, name, words] of [
      [materialDetail(), 'MR-2027-000001', false],
      [materialDraft({ availableActions: [act('edit', EDIT, 'outOfReach')] }), null, true],
      [materialPending(), 'MR-2027-000001', false],
    ] as const) {
      anew();
      const html = editing(request);
      expect(html).not.toContain('<form');
      expect(html).toContain(ar(`${ANY}.editor.notEditable`));
      expect(html).toMatch(
        new RegExp(`href="${REGISTER}/mr-1"[^>]*>${name ?? ar(`${ANY}.unnumbered`)}</a>`, 'u'),
      );
      expect(html.includes(reason)).toBe(words);
    }
  });

  it('waits for the draft, and says a read that failed, with a retry, only while nothing is held', async () => {
    expect(editing(null)).not.toContain(RETRY);
    const lost = editing(null, { failing: [AT], failure: crashed });
    expect(lost).not.toContain('<form');
    read.mockResolvedValue(DRAFT);
    press(RETRY);
    await vi.waitFor(() => expect(read).toHaveBeenCalledWith('mr-1'));
  });

  it('says over the form it keeps that the draft could not be read again, and asks once more', async () => {
    expect(unreadOf(editing())).toBeNull();
    const html = editing(DRAFT, { failing: [AT], failure: crashed });
    expect(html).toContain('<form');
    expect(unreadOf(html)).toBe(ar(`${E}.unread`));
    read.mockResolvedValue(DRAFT);
    press(RETRY);
    await vi.waitFor(() => expect(read).toHaveBeenCalledWith('mr-1'));
  });

  it('is mounted afresh for each request', () => {
    expect(SOURCE).toContain('<StoredMaterialRequest key={id} id={id} />');
  });

  it('stays, with what was typed, once the edit is gone: Save says why it cannot be pressed', async () => {
    editing();
    type(ITS_NOTES, 'عاجل لليوم');
    const moved = editing(materialPending());
    expect(moved).toContain('عاجل لليوم</textarea>');
    expect(alertOf(moved)).toBe(
      ar(`${E}.movedOn`, { status: ar(`${ANY}.status.pendingApproval`) }),
    );
    // The trail over the title names it as it is now: it has a number since.
    expect(moved).toContain(`>${materialPending().number ?? ''}</`);
    // Its record opens in a tab of its own: what was typed is still here to be read.
    expect(moved).toMatch(
      new RegExp(
        `<a (?=[^>]*target="_blank")[^>]*href="${REGISTER}/mr-1"[^>]*>${ar(`${E}.record`)}</a>`,
        'u',
      ),
    );
    // The alert is a long form away from Save, whose tooltip a phone never shows.
    const held = ar(`${ANY}.editor.notEditable`);
    expect(heldBy(moved)).toBe(held);
    expect(moved.indexOf('data-material-held')).toBeGreaterThan(moved.indexOf(ADD));
    expect(save()).toMatchObject({ disabled: true, title: held });
    await pressSave();
    expect(update).not.toHaveBeenCalled();
    const away = editing(
      materialDraft({ version: 1, availableActions: [act('edit', EDIT, 'outOfReach')] }),
    );
    expect(alertOf(away)).toBe(ar(`${ANY}.reasons.outOfReach`));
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
    anew();
    editing();
    press(ar('common.cancel'));
    expect(page.navigate).toHaveBeenLastCalledWith(`${REGISTER}/mr-1`);
  });
});

describe('a new request, before its form', () => {
  const back = new RegExp(
    `href="${REGISTER}"[^>]*>${ar('administration.nav.materialRequests')}</a>`,
    'u',
  );

  it('waits for the stores it may ask, which is where the server says who may begin none', () => {
    const html = creating({ offers: null });
    expect(html).not.toContain('<form');
    expect(html).not.toContain(RETRY);
    expect(html).not.toContain(ar(`${E}.noStore`));
  });

  it('is not opened for who may begin none, who is told why, with the way back', () => {
    const { ADMINISTRATION_EMPLOYEE_EXITED: EXITED, VALIDATION_FAILED: INVALID } = ErrorCodes;
    for (const [failure, words] of [
      [
        refusedBy([{ field: 'requester', code: 'noEmployee' }]),
        `${ANY}.refusals.requester.noEmployee`,
      ],
      [refusedBy([{ field: 'requester', code: 'unplaced' }]), `${ANY}.refusals.requester.unplaced`],
      [
        refusedBy([{ field: 'requester', code: 'exited' }], EXITED),
        `${ANY}.refusals.requester.exited`,
      ],
      [
        refusedBy([{ field: 'branchId', code: 'OUT_OF_REACH' }], INVALID, 400),
        `${E}.branchOutOfReach`,
      ],
    ] as const) {
      const html = creating({ offers: null, failing: [STORES], failure });
      expect(html, words).not.toContain('<form');
      expect(html, words).toContain(ar(`${E}.notStarted`));
      expect(html, words).toContain(ar(words));
      expect(html, words).toMatch(back);
      // Asking again would be answered the same.
      expect(html, words).not.toContain(RETRY);
    }
  });

  it('says any other failure as a read’s, and asks again', async () => {
    const html = creating({ offers: null, failing: [STORES], failure: crashed });
    expect(html).not.toContain(ar(`${E}.notStarted`));
    expect(html).not.toContain('<form');
    stores.mockResolvedValue([MAIN]);
    press(RETRY);
    await vi.waitFor(() => expect(stores).toHaveBeenCalledExactlyOnceWith(undefined));
  });

  it('is not opened in a branch with no store to ask, and is kept once it was', () => {
    const none = creating({ offers: [] });
    expect(none).not.toContain('<form');
    expect(none).toContain(ar(`${E}.noStore`));
    expect(none).toContain(ar(`${E}.noStoreWhy`));
    expect(none).toMatch(back);
    // Read again while it is written, with the one it asks retired: nothing typed is lost.
    written();
    const kept = creating({ offers: [] });
    expect(keysOf(kept)).toEqual(['new-1']);
    expect(kept).not.toContain(ar(`${E}.noStore`));
    expect(underStore(kept)).toBe(ar(`${E}.noStoreLeft`));
    // So too where they can no longer be read.
    const unread = creating({ failing: [STORES], failure: crashed });
    expect(keysOf(unread)).toEqual(['new-1']);
  });
});

describe('the store', () => {
  const RETIRED = ar('administration.purchaseOrders.refusals.warehouseInactive');
  const retiredName = `${nameOf(MAIN)} — ${ar('administration.status.inactive')}`;
  const NONE: [string, string] = ['', ar('common.select')];

  it('is chosen from every one of the branch, each by its name and its code', () => {
    const html = creating();
    expect(choices(html)).toEqual([NONE, ['w-1', nameOf(MAIN)], ['w-2', nameOf(SPARE)]]);
    expect(box(WAREHOUSE)).toMatchObject({ value: '', error: false });
    type(WAREHOUSE, 'w-2');
    creating();
    expect(box(WAREHOUSE).value).toBe('w-2');
    type(WAREHOUSE, '');
    creating();
    expect(box(WAREHOUSE).value).toBe('');
    // It is the one box a draft's own form asks of it too, with its label.
    expect(html).toMatch(
      new RegExp(`<label for="material-store"[^>]*>${ar(`${STOCK}.fields.warehouse`)}<`, 'u'),
    );
  });

  it('is chosen already where the branch has one, and may be read by nobody’s register of stores', async () => {
    creating({ offers: [MAIN] });
    expect(box(WAREHOUSE).value).toBe('w-1');
    create.mockResolvedValue(DRAFT);
    await pressSave();
    expect(create).toHaveBeenCalledExactlyOnceWith({ warehouseId: 'w-1', lines: [] });
    // Nothing of the stores' register nor of the stock is read for it.
    expect(SOURCE).not.toMatch(/WarehousePicker \}|useStockOnHand|stock-queries/u);
  });

  it('of a draft may be changed for another of its branch, and its lines stay', async () => {
    const html = editing();
    expect(box(WAREHOUSE).value).toBe('w-1');
    expect(underStore(html)).toBeNull();
    type(WAREHOUSE, 'w-2');
    const after = editing();
    expect(keysOf(after)).toEqual(['ln-1', 'ln-2']);
    update.mockResolvedValue(DRAFT);
    await pressSave();
    expect(update).toHaveBeenCalledExactlyOnceWith('mr-1', { warehouseId: 'w-2', version: 0 });
  });

  it('retired since stays named, and said to be so, until another is chosen', () => {
    const html = editing(DRAFT, { offers: [SPARE] });
    expect(choices(html)).toEqual([NONE, ['w-2', nameOf(SPARE)], ['w-1', retiredName]]);
    expect(box(WAREHOUSE)).toMatchObject({ value: 'w-1', error: true });
    expect(underStore(html)).toBe(RETIRED);
    type(WAREHOUSE, 'w-2');
    const after = editing(DRAFT, { offers: [SPARE] });
    expect(choices(after)).toEqual([NONE, ['w-2', nameOf(SPARE)]]);
    expect(underStore(after)).toBeNull();
  });

  it('of a new request that is offered no more stays named, and is not called retired', () => {
    // It may be in use: its writer may have been moved to another branch, whose stores are offered now.
    written();
    const html = creating({ offers: [SPARE] });
    expect(choices(html)).toEqual([NONE, ['w-2', nameOf(SPARE)], ['w-1', nameOf(MAIN)]]);
    expect(box(WAREHOUSE)).toMatchObject({ value: 'w-1', error: true });
    expect(underStore(html)).toBe(ar(`${E}.storeNotOffered`));
    type(WAREHOUSE, 'w-2');
    expect(underStore(creating({ offers: [SPARE] }))).toBeNull();
  });

  it('says whom to ask, where the branch has none to choose in its place', () => {
    const gone = editing(DRAFT, { offers: [] });
    expect(choices(gone)).toEqual([NONE, ['w-1', retiredName]]);
    expect(underStore(gone)).toBe(ar(`${E}.noStoreLeft`));
    anew();
    written();
    expect(underStore(creating({ offers: [] }))).toBe(ar(`${E}.noStoreLeft`));
    type(WAREHOUSE, '');
    expect(underStore(creating({ offers: [] }))).toBe(ar(`${E}.noStoreLeft`));
  });

  it.each(['inactive', 'otherBranch'])(
    'refused as %s, where the branch has none left, says so too, and never to choose another',
    async (code) => {
      create.mockRejectedValueOnce(refusedBy([{ field: 'warehouseId', code }]));
      written();
      await pressSave();
      expect(underStore(creating({ offers: [] }))).toBe(ar(`${E}.noStoreLeft`));
    },
  );

  it('refused as another branch’s is said once, its writer having been moved there', async () => {
    create.mockRejectedValueOnce(refusedBy([{ field: 'warehouseId', code: 'otherBranch' }]));
    written();
    await pressSave();
    const html = creating({ offers: [SPARE] });
    expect(underStore(html)).toBe(ar(`${E}.otherBranch`));
    expect(choices(html)).toEqual([NONE, ['w-2', nameOf(SPARE)], ['w-1', nameOf(MAIN)]]);
  });

  it('of a draft whose stores are not read is named alone, and said to be so only when they cannot be', async () => {
    const waiting = editing(DRAFT, { offers: null });
    expect(choices(waiting)).toEqual([NONE, ['w-1', nameOf(MAIN)]]);
    expect([underStore(waiting), markOf(waiting, 'data-material-stores-unread')]).toEqual([
      null,
      null,
    ]);
    const lost = editing(DRAFT, { offers: null, failing: [ITS_STORES], failure: crashed });
    expect(choices(lost)).toEqual([NONE, ['w-1', nameOf(MAIN)]]);
    expect(underStore(lost)).toBeNull();
    expect(markOf(lost, 'data-material-stores-unread')).toBe(ar(`${E}.storesUnread`));
    expect(unreadOf(lost)).toBeNull();
    stores.mockResolvedValue([MAIN, SPARE]);
    press(RETRY);
    await vi.waitFor(() => expect(stores).toHaveBeenCalledExactlyOnceWith('mr-1'));
    // Read once, and not again since: what was read still serves.
    const held = editing(DRAFT, { failing: [ITS_STORES], failure: crashed });
    expect(choices(held)).toHaveLength(3);
    expect(markOf(held, 'data-material-stores-unread')).toBeNull();
  });
});

describe('a line', () => {
  it('asks for its item, how many and its notes, in that order', () => {
    expect(creating()).toContain(ar(`${ANY}.editor.noLines`));
    press(ADD);
    const html = creating();
    expect(html).not.toContain(ar(`${ANY}.editor.noLines`));
    const card = cardOf(html, 'new-1');
    const order = [ITEM(1), QTY(1), NOTES(1)].map((name) => card.indexOf(`aria-label="${name}"`));
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    // A store's other documents ask which way it goes and why: this asks for nothing of the kind.
    expect(card).not.toContain('<select');
  });

  it('picks its item among the stocked ones in use, named with its unit once picked', () => {
    creating();
    press(ADD);
    creating();
    expect(itemBox(1)).toMatchObject({ offers: 'stockedActive', value: '' });
    expect(underQty(creating(), 1)).toBeNull();
    pickItem(1, PENS);
    const html = creating();
    expect(itemBox(1)).toMatchObject({ value: 'i-2', valueLabel: itemPickerLabel(PENS, 'ar') });
    expect(underQty(html, 1)).toEqual(['slate', ar(`${ANY}.editor.qtyHint`, { unit: 'علبة' })]);
  });

  it('is numbered on its card and in the names of its boxes, and is taken off by its own button', () => {
    const html = editing();
    expect(keysOf(html)).toEqual(['ln-1', 'ln-2']);
    for (const [index, key] of ['ln-1', 'ln-2'].entries()) {
      const card = cardOf(html, key);
      expect(card).toContain(ar(`${ANY}.editor.line`, { n: digits(index + 1) }));
      for (const name of [ITEM, QTY, NOTES, REMOVE]) {
        expect(card, name(index + 1)).toContain(name(index + 1));
      }
    }
    press(REMOVE(1));
    const left = editing();
    expect(keysOf(left)).toEqual(['ln-2']);
    expect(cardOf(left, 'ln-2')).toContain(QTY(1));
  });

  it('whose item was retired since says so as advice, for a save takes it, until another is picked', async () => {
    const words = ar(`${ANY}.refusals.itemInactive`);
    const retired = materialDraft({
      warehouse: of(MAIN),
      lines: [{ ...PAPER, itemInactive: true }, PENS_LINE],
    });
    const html = editing(retired);
    expect(inTone(cardOf(html, 'ln-1'), 'amber')).toEqual([words]);
    expect(inTone(cardOf(html, 'ln-2'), 'amber')).toEqual([]);
    expect(itemBox(1).error).toBe(false);
    expect(alertOf(html)).toBeNull();
    type(QTY(1), '6');
    editing(retired);
    update.mockResolvedValue(retired);
    await pressSave();
    expect(update).toHaveBeenCalledOnce();
    pickItem(1, TONER);
    expect(editing(retired)).not.toContain(words);
  });

  it('whose item is counted in another unit since has its quantity asked for again, and says what it was', async () => {
    const CARTON = { unitId: 'u-case', unitName: { ar: 'كرتونة', en: 'Carton' } };
    const was = (qty: number, unit: string): string =>
      ar(`${STOCK}.lines.qtyWas`, { qty: digits(qty), unit, now: 'كرتونة' });
    const recounted = materialDraft({
      warehouse: of(MAIN),
      lines: [
        { ...PAPER, qty: 1200, unitNow: CARTON },
        { ...PENS_LINE, unitName: null, unitNow: CARTON },
      ],
    });
    const html = editing(recounted);
    expect([box(QTY(1)).value, box(QTY(2)).value]).toEqual(['', '']);
    expect(underQty(html, 1)).toEqual(['amber', was(1200, 'رزمة')]);
    // The unit it was in cannot be read: said without it.
    expect(underQty(html, 2)).toEqual(['amber', ar(`${P}.lines.unitChanged`)]);
    await pressSave();
    expect(update).not.toHaveBeenCalled();
    expect(underQty(editing(recounted), 1)).toEqual(['red', was(1200, 'رزمة')]);
    type(QTY(1), '5');
    type(QTY(2), '1');
    expect(underQty(editing(recounted), 1)).toEqual([
      'slate',
      ar(`${ANY}.editor.qtyHint`, { unit: 'كرتونة' }),
    ]);
    update.mockResolvedValue(recounted);
    await pressSave();
    expect(update.mock.lastCall?.[1].lines).toEqual([
      expect.objectContaining({ lineId: 'ln-1', unitId: 'u-case', qty: 5 }),
      expect.objectContaining({ lineId: 'ln-2', unitId: 'u-case', qty: 1 }),
    ]);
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
    expect(red(html)).toBe(5);
    expect(save()).toMatchObject({ disabled: false });
    const names = [ar(`${STOCK}.fields.warehouse`), ITEM(1), QTY(1), ITEM(2), QTY(2)];
    expect(missing(html)).toContain(names.join(ar('common.validation.separator')));
    // Each goes as it is answered.
    type(WAREHOUSE, 'w-1');
    type(QTY(2), '3');
    expect(red(creating())).toBe(3);
  });

  it('takes a whole quantity from 1 to a million, and says so under one that is not', async () => {
    const whole = ar(`${ANY}.errors.wholeQty`);
    expect(underQty(written([{ ...TWO_PENS, qty: '0' }]), 1)).toEqual(['red', whole]);
    await pressSave();
    expect(create).not.toHaveBeenCalled();
    expect(missing(creating())).toContain(QTY(1));
  });

  it('sends the store and the lines of a new request, says so and opens its record', async () => {
    create.mockResolvedValue(DRAFT);
    written([TWO_PENS, { item: TONER, qty: '1' }, TWO_PENS]);
    type(ITS_NOTES, ' لمكتب الاستقبال ');
    type(NOTES(2), 'للطابعة الجديدة');
    creating();
    await pressSave();
    // One item on two lines is two things asked for.
    expect(create).toHaveBeenCalledExactlyOnceWith({
      warehouseId: 'w-1',
      notes: 'لمكتب الاستقبال',
      lines: [
        { itemId: 'i-2', unitId: 'u-pcs', qty: 2 },
        { itemId: 'i-3', unitId: 'u-pcs', qty: 1, notes: 'للطابعة الجديدة' },
        { itemId: 'i-2', unitId: 'u-pcs', qty: 2 },
      ],
    });
    expect(success).toHaveBeenCalledExactlyOnceWith(ar(`${ANY}.created`));
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith(`${REGISTER}/mr-1`);
  });

  it('sends of a stored draft what changed alone, with its version', async () => {
    update.mockResolvedValue(DRAFT);
    editing();
    type(ITS_NOTES, '');
    editing();
    await pressSave();
    expect(update).toHaveBeenLastCalledWith('mr-1', { notes: null, version: 0 });
    expect(success).toHaveBeenLastCalledWith(ar(`${ANY}.updated`));
    expect(page.navigate).toHaveBeenLastCalledWith(`${REGISTER}/mr-1`);
    // Its lines go whole once one of them differs.
    anew();
    editing();
    type(QTY(2), '7');
    editing();
    await pressSave();
    expect(update).toHaveBeenLastCalledWith('mr-1', {
      version: 0,
      lines: [
        { lineId: 'ln-1', itemId: 'i-1', unitId: 'u-ream', qty: 10, notes: 'مقاس A4' },
        { lineId: 'ln-2', itemId: 'i-2', unitId: 'u-box', qty: 7 },
      ],
    });
  });

  it('sends one alone of two presses, however soon the second comes', async () => {
    let answer: (request: Detail) => void = () => undefined;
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
    anew();
    update.mockRejectedValue(crashed);
    editing();
    await pressSave();
    await pressSave();
    expect(update).toHaveBeenCalledTimes(2);
  });

  it('answered with no body is out of the reader’s reach now: they are told, and go to the home', async () => {
    const gone = ar(`${ANY}.outcomes.gone`);
    create.mockResolvedValue(undefined);
    written();
    await pressSave();
    expect(success).toHaveBeenLastCalledWith(ar(`${ANY}.created`), gone);
    expect(page.navigate).toHaveBeenLastCalledWith('/administration');
    anew();
    page.navigate.mockClear();
    update.mockResolvedValue(undefined);
    editing();
    await pressSave();
    expect(success).toHaveBeenLastCalledWith(ar(`${ANY}.updated`), gone);
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith('/administration');
  });

  it('answered after the reader left says what became of it, and takes them nowhere', async () => {
    let answer: (request: Detail) => void = () => undefined;
    for (const [draw, out] of [
      [() => written(), create],
      [() => editing(), update],
    ] as const) {
      anew();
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

  it('refused after the reader left is said in a toast: which request, and which item of it', async () => {
    const onItem = (name: string): string =>
      ar('administration.rfqs.refusals.onItem', {
        item: isolatedLabel(name),
        words: ar(`${STOCK}.refusals.notStocked`),
      });
    const toastOf = (title: string, doing: string): string =>
      ar(`${ANY}.refusals.${title}`, { act: ar(doing) });
    const NEW = `${P}.create`;
    const CHANGE = `${E}.editTitle`;
    /** The first line taken off, so the server's first is the stored second. */
    const without = (request: Detail) => (): void => {
      editing(request);
      press(REMOVE(1));
      editing(request);
    };
    const returned = materialReturned({ warehouse: of(MAIN), lines: [PAPER, PENS_LINE] });
    const second = PENS_LINE.itemName.ar;
    for (const [draw, out, error, title, doing, words] of [
      [() => void written(), create, notStocked(0), 'notDoneTitle', NEW, onItem(PENS.name.ar)],
      // One that may be saved is not called refused.
      [() => void written(), create, crashed, 'unconfirmedTitle', NEW, ar(`${E}.recordUnknown`)],
      [without(DRAFT), update, notStocked(0), 'notDoneTitle', CHANGE, onItem(second)],
      [
        without(DRAFT),
        update,
        crashed,
        'unconfirmedTitle',
        CHANGE,
        ar(`${ANY}.refusals.unconfirmed`),
      ],
      // Returned to its requester, it has a number: they may be on another request's page by then.
      [
        without(returned),
        update,
        notStocked(0),
        'notDoneTitle',
        CHANGE,
        `MR-2027-000001: ${onItem(second)}`,
      ],
    ] as const) {
      anew();
      failed.mockClear();
      draw();
      out.mockReset().mockRejectedValue(error);
      page.submit?.();
      page.here.current = false;
      await settled();
      expect(failed).toHaveBeenCalledExactlyOnceWith(toastOf(title, doing), words);
    }
    expect(page.navigate).not.toHaveBeenCalled();
  });

  it('refused as stale after the reader left says so, whether the draft can be read again or not', async () => {
    const said = ar(`${ANY}.refusals.notDoneTitle`, { act: ar(`${E}.editTitle`) });
    for (const readable of [true, false]) {
      let again: () => void = () => undefined;
      anew();
      failed.mockClear();
      update.mockReset().mockRejectedValue(stale);
      read.mockReset().mockImplementation(
        () =>
          new Promise((resolve, reject) => {
            again = () => (readable ? resolve(DRAFT) : reject(crashed));
          }),
      );
      changed();
      page.submit?.();
      await vi.waitFor(() => expect(read).toHaveBeenCalled());
      page.here.current = false;
      again();
      await vi.waitFor(() => expect(failed).toHaveBeenCalled());
      expect(failed).toHaveBeenCalledExactlyOnceWith(said, ar(`${ANY}.refusals.movedBefore`));
    }
    // After one no answer came to, it is not called refused: that one may be what moved it.
    anew();
    failed.mockClear();
    update.mockReset().mockRejectedValueOnce(crashed).mockRejectedValueOnce(stale);
    changed();
    await pressSave();
    editing();
    page.submit?.();
    page.here.current = false;
    await settled();
    expect(update).toHaveBeenCalledTimes(2);
    expect(failed).toHaveBeenCalledExactlyOnceWith(
      ar(`${ANY}.refusals.unconfirmedTitle`, { act: ar(`${E}.editTitle`) }),
      ar(`${ANY}.refusals.unconfirmed`),
    );
  });

  it('adds no line past the hundredth, and says why', () => {
    const lines = (count: number): Line[] =>
      Array.from({ length: count }, (_, i) => ({ ...PAPER, lineId: `ln-${String(i)}` }));
    const adding = (): unknown => page.buttons.find((props) => named(props, ADD))?.disabled;
    const full = ar(`${ANY}.editor.linesFull`);
    expect(editing(materialDraft({ warehouse: of(MAIN), lines: lines(99) }))).not.toContain(full);
    expect(adding()).toBe(false);
    anew();
    expect(editing(materialDraft({ warehouse: of(MAIN), lines: lines(100) }))).toContain(full);
    expect(adding()).toBe(true);
  });
});

/** The link of a lost create, to the drafts whatever the register last remembered. */
const DRAFTS_LINK =
  /<a (?=[^>]*target="_blank")[^>]*href="\/administration\/material-requests\?status=draft"/u;

describe('a refused save', () => {
  const NOT_STOCKED = ar(`${STOCK}.refusals.notStocked`);
  const THREE = [TWO_PENS, { item: TONER, qty: '2' }, { item: TONER, qty: '3' }];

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
    addLine(3);
    refuse(notStocked(1));
    await settled();
    const html = creating();
    expect(keysOf(html)).toEqual(['new-2', 'new-3', 'new-4']);
    expect(cardOf(html, 'new-2')).toContain(NOT_STOCKED);
    expect(times(html, NOT_STOCKED)).toBe(1);
  });

  it('names no line of an edit that sent none', async () => {
    update.mockRejectedValueOnce(notStocked(0));
    editing();
    type(ITS_NOTES, 'عاجل لليوم');
    editing();
    await pressSave();
    const html = editing();
    expect(cardOf(html, 'ln-1')).not.toContain(NOT_STOCKED);
  });

  it('for a line the draft lost, or holds twice, is said under that line’s number', async () => {
    for (const [code, key] of [
      ['unknownLine', `${ANY}.refusals.unknownLine`],
      ['duplicateLine', `${P}.refusals.duplicateLine`],
    ] as const) {
      anew();
      update.mockRejectedValueOnce(refusedBy([{ field: 'lines.1.lineId', code }]));
      changed();
      await pressSave();
      const html = editing();
      const words = ar(key);
      const at = cardOf(html, 'ln-2').indexOf(words);
      expect(at, code).toBeGreaterThan(-1);
      expect(at, code).toBeLessThan(cardOf(html, 'ln-2').indexOf(`aria-label="${ITEM(2)}"`));
      expect(times(html, words), code).toBe(1);
    }
  });

  it('for a unit that changed asks for the item again beside it, and for its quantity once it is picked', async () => {
    const pickAgain = ar(`${STOCK}.editor.pickAgain`);
    create.mockRejectedValueOnce(
      refusedBy(
        [{ field: 'lines.0.itemId', code: 'unitChanged' }],
        ErrorCodes.ADMINISTRATION_ITEM_UNIT_CHANGED,
        409,
      ),
    );
    written();
    await pressSave();
    expect(cardOf(creating(), 'new-1')).toContain(pickAgain);
    pickItem(1, { ...PENS, unitId: 'u-case', unitName: { ar: 'كرتونة', en: 'Carton' } });
    const again = creating();
    expect(again).not.toContain(pickAgain);
    expect(alertOf(again)).toBeNull();
    expect(box(QTY(1)).value).toBe('');
  });

  it('for its store is said at its box while that store is chosen, in what to change there', async () => {
    const { ADMINISTRATION_REFERENCE_INACTIVE: INACTIVE } = ErrorCodes;
    for (const [refusal, key] of [
      [refusedBy([{ field: 'warehouseId', code: 'otherBranch' }]), `${E}.otherBranch`],
      [
        refusedBy([{ field: 'warehouseId', code: 'inactive' }], INACTIVE),
        'administration.purchaseOrders.refusals.warehouseInactive',
      ],
    ] as const) {
      const words = ar(key);
      for (const [draw, redraw, out] of [
        [() => written(), creating, create],
        [() => changed(), editing, update],
      ] as const) {
        anew();
        out.mockRejectedValueOnce(refusal);
        draw();
        await pressSave();
        const html = redraw();
        expect(underStore(html), key).toBe(words);
        expect(times(html, words), key).toBe(1);
        expect(box(WAREHOUSE).error, key).toBe(true);
        expect(alertOf(html), key).toBe(errorMessage(refusal, 'ar'));
        type(WAREHOUSE, 'w-2');
        const answered = redraw();
        expect(answered, key).not.toContain(words);
        expect(alertOf(answered), key).toBeNull();
      }
    }
  });

  it('for anything else is said above, in its own words or its code’s', async () => {
    const elsewhere = refusedBy(
      [{ field: 'branchId', code: 'OUT_OF_REACH' }],
      ErrorCodes.VALIDATION_FAILED,
      400,
    );
    create.mockRejectedValueOnce(elsewhere);
    written();
    await pressSave();
    // There is a form to save again by now, which these words ask for.
    expect(alertOf(creating())).toBe(ar(`${ANY}.refusals.branchOutOfReach`));
    for (const refusal of [
      new ApiError(ErrorCodes.DUPLICATE, 'x', 409),
      new ApiError(ErrorCodes.ADMINISTRATION_INVALID_TRANSITION, 'x', 422),
      new ApiError(ErrorCodes.NOT_FOUND, 'x', 404),
    ]) {
      anew();
      update.mockRejectedValueOnce(refusal);
      changed();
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
  });

  it('may have changed the draft: the line it added is found there once, and keeps its card', async () => {
    update.mockRejectedValueOnce(crashed);
    editing();
    press(ADD);
    editing();
    pickItem(3, TONER);
    type(QTY(3), '6');
    editing();
    await pressSave();
    const lost = editing();
    expect(alertOf(lost)).toBe(errorMessage(crashed, 'ar'));
    expect(lost).not.toMatch(DRAFTS_LINK);
    // It landed, and the next save is judged against what it made.
    const landed: Detail = {
      ...DRAFT,
      version: 1,
      lines: [
        ...DRAFT.lines,
        {
          ...PENS_LINE,
          lineId: 'ln-3',
          itemId: TONER.id,
          itemCode: TONER.code,
          itemName: TONER.name,
          unitId: TONER.unitId,
          unitName: TONER.unitName,
          qty: 6,
        },
      ],
    };
    type(ITS_NOTES, 'عاجل لليوم');
    editing();
    update.mockRejectedValueOnce(stale);
    read.mockResolvedValue(landed);
    await pressSave();
    await vi.waitFor(() => expect(alertOf(editing(landed))).toBe(ar(`${ANY}.editor.stale`)));
    expect(keysOf(editing(landed))).toEqual(['ln-1', 'ln-2', 'new-1']);
    update.mockResolvedValue(landed);
    await pressSave();
    expect(update).toHaveBeenLastCalledWith('mr-1', { notes: 'عاجل لليوم', version: 1 });
  });
});

describe('a save judged against a draft that has moved on', () => {
  /** Someone else moved it to the other store, took the pens off and asked for toner. */
  const NEWER: Detail = {
    ...DRAFT,
    version: 5,
    warehouse: of(SPARE),
    notes: 'راجعه المدير',
    lines: [PAPER, { ...PAPER, lineId: 'ln-9', itemId: 'i-3', itemCode: 'ITM-00003', qty: 8 }],
  };
  /** The first line's quantity typed and saved, the save refused as stale. */
  const refusedAsStale = (): void => {
    update.mockRejectedValueOnce(stale);
    changed();
    page.submit?.();
  };
  const STALE = ar(`${ANY}.editor.stale`);

  it('puts both sides’ changes on the page, and the next Save carries them at the new version', async () => {
    read.mockResolvedValue(NEWER);
    refusedAsStale();
    await vi.waitFor(() => expect(alertOf(editing())).toBe(STALE));
    const html = editing(NEWER);
    expect(html).toContain('راجعه المدير</textarea>');
    expect(box(WAREHOUSE).value).toBe('w-2');
    expect(keysOf(html)).toEqual(['ln-1', 'ln-9']);
    expect([QTY(1), QTY(2)].map((name) => box(name).value)).toEqual(['6', '8']);
    update.mockResolvedValue(NEWER);
    await pressSave();
    expect(read).toHaveBeenCalledOnce();
    const [id, { lines, ...rest }] = update.mock.lastCall ?? ['', {}];
    expect([id, rest]).toEqual(['mr-1', { version: 5 }]);
    expect(lines?.map(({ lineId, qty }) => [lineId, qty])).toEqual([
      ['ln-1', 6],
      ['ln-9', 8],
    ]);
  });

  it('keeps what was typed when the draft has left the drafts, and names what it became', async () => {
    for (const status of ['pendingApproval', 'cancelled', 'approved'] as const) {
      anew();
      const gone: Detail = { ...materialPending({ lines: DRAFT.lines }), status, version: 5 };
      read.mockReset().mockResolvedValue(gone);
      refusedAsStale();
      const said = ar(`${E}.movedOn`, { status: ar(`${ANY}.status.${status}`) });
      // The page's own reading is the draft still: what is said came with the form's re-read.
      await vi.waitFor(() => expect(alertOf(editing())).toBe(said));
      expect(box(QTY(1)).value).toBe('6');
      expect(save()).toMatchObject({ disabled: true, title: ar(`${ANY}.editor.notEditable`) });
    }
  });

  it('says nothing until the re-read has answered, and keeps what was typed while it was out', async () => {
    let answer: (request: Detail) => void = () => undefined;
    read.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    refusedAsStale();
    await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
    expect(alertOf(editing())).toBeNull();
    expect(save()).toMatchObject({ loading: true });
    type(NOTES(1), 'رف ٣');
    answer(NEWER);
    await settled();
    expect(alertOf(editing(NEWER))).toBe(STALE);
    expect(box(NOTES(1)).value).toBe('رف ٣');
    expect(save()).toMatchObject({ loading: false });
  });

  it('changes nothing when the re-read fails, says so once, and merges on its retry', async () => {
    read.mockRejectedValueOnce(crashed);
    refusedAsStale();
    await vi.waitFor(() => expect(alertOf(editing())).toBe(ar(`${ANY}.editor.staleUnread`)));
    // The alert's own retry stands for it: the page's box does not say it again.
    const html = editing(DRAFT, { failing: [AT] });
    expect(unreadOf(html)).toBeNull();
    expect(keysOf(html)).toEqual(['ln-1', 'ln-2']);
    expect(box(QTY(1)).value).toBe('6');
    read.mockResolvedValue(NEWER);
    press(RETRY);
    await vi.waitFor(() => expect(alertOf(editing())).toBe(STALE));
    expect(keysOf(editing(NEWER))).toEqual(['ln-1', 'ln-9']);
  });

  it('is not sent again past a hundred lines, which only what each side added can reach', async () => {
    const lines = Array.from({ length: 99 }, (_, i) => ({ ...PAPER, lineId: `ln-${String(i)}` }));
    const full = materialDraft({ warehouse: of(MAIN), lines });
    read.mockResolvedValue({
      ...full,
      version: 5,
      lines: [...lines, { ...PAPER, lineId: 'ln-other' }],
    });
    update.mockRejectedValueOnce(stale);
    editing(full);
    press(ADD);
    editing(full);
    pickItem(100, PENS);
    type(QTY(100), '6');
    editing(full);
    await pressSave();
    await vi.waitFor(() => expect(alertOf(editing(full))).toBe(STALE));
    const html = editing(full);
    expect(keysOf(html)).toHaveLength(101);
    expect(html).toMatch(
      new RegExp(
        `<p tabindex="-1" class="[^"]*text-red-600[^"]*">${ar(`${ANY}.editor.linesFull`)}</p>`,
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
    // What knows whether the reader is there still is the module's editors' own hook.
    expect(SOURCE).toContain('const { once, stillHere } = useEditorSave();');
  });
});
