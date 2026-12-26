// A purchase request's editor, proven against what it renders (P2 plan §9.2, §9.5): a page, not a
// dialog, titled for a new request or an edit under the module and the register; the shared form,
// its banner and the module's refusal box above the fields; the request's three fields; the lines
// as cards in the order entered, each with the item box, a whole-number quantity in the item's unit
// and its notes, removable; «Add line» until the hundredth, then disabled with the cap said; Save
// and Cancel at the form's end, Save enabled; the edit of a request whose `edit` is not enabled
// drawing no form; and what a save sends, a stale one rebasing on the request as it now is — or,
// when that re-read fails, saying so with a retry rather than claiming a rebase. One press sends one
// save, and one answered after the reader left is said in a toast, and takes them nowhere.
//
// The suite runs in node with no DOM, so nothing is pressed in a page: as in the RFQ editor's spec,
// React's `useState` is replaced by one that keeps the page's own states in the case (`PageState`),
// and the form, its boxes and buttons and the item boxes are watched. So a case runs what a press
// would run, and draws the page again over what it left.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type * as ButtonModule from '../../../shared/ui/Button';
import type * as FormModule from '../../../shared/ui/form';
import { ErrorCodes, type AdministrationPurchaseRequestDetailDto } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { toast } from '../../../shared/ui/toast/toast-store';
import { purchaseRequestKey } from '../api/administration-keys';
import * as requestsApi from '../api/purchase-requests-api';
import { ItemPicker } from '../components/ItemPicker';
import { isolatedLabel } from '../components/PurchaseRequestAttachments';
import {
  newLine,
  requestFormFrom,
  type RequestForm,
  type RequestLineForm,
} from '../lib/purchase-request-form';
import { ar, renderScreen } from '../screen-fixtures';
import { act, purchaseRequestDetail, requestLine } from '../purchase-request-fixtures';
import { PurchaseRequestEditorPage } from './PurchaseRequestEditorPage';

const seeds = vi.hoisted(() => ({
  list: [] as {
    when: (initial: unknown) => boolean;
    value: unknown;
    /** Where a press's change goes: nothing is drawn again here by itself. */
    set: (change: unknown) => void;
  }[],
}));
/** What a box or a button of the page was drawn with. */
type Drawn = Record<string, unknown>;
const page = vi.hoisted(() => ({
  submit: null as (() => void) | null,
  navigate: vi.fn(),
  boxes: [] as Drawn[],
  buttons: [] as Drawn[],
  here: { current: true },
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    // Whether the reader is on the page still is the case's to say: no effect runs here.
    useRef: (initial: unknown) => (initial === true ? page.here : actual.useRef(initial)),
    useState: (initial: unknown) => {
      const at = seeds.list.findIndex((seed) => seed.when(initial));
      const [seed] = at === -1 ? [] : seeds.list.splice(at, 1);
      return seed === undefined ? actual.useState(initial) : [seed.value, seed.set];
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
vi.mock('../components/ItemPicker', async (importOriginal) => {
  const actual = await importOriginal<{ ItemPicker: (props: never) => unknown }>();
  return { ...actual, ItemPicker: vi.fn(actual.ItemPicker) };
});
vi.mock('../api/purchase-requests-api', async (importOriginal) => ({
  ...(await importOriginal<typeof requestsApi>()),
  createPurchaseRequest: vi.fn(),
  updatePurchaseRequest: vi.fn(),
  getPurchaseRequest: vi.fn(),
}));

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'PurchaseRequestEditorPage.tsx'), 'utf8');

const VIEW = 'administrationPurchaseRequest.view';
const CREATE = 'administrationPurchaseRequest.create';
const EDIT = 'administrationPurchaseRequest.edit';
const REQUESTER = [VIEW, CREATE, EDIT];
const P = 'administration.purchaseRequests';

const fresh = (keys: string[] = REQUESTER): string =>
  renderScreen({
    element: <PurchaseRequestEditorPage />,
    route: '/administration/purchase-requests/new',
    path: '/administration/purchase-requests/new',
    keys,
  });

const DRAFT = purchaseRequestDetail({
  status: 'draft',
  number: null,
  approvalTrail: null,
  neededBy: '2026-12-10',
  availableActions: [act('edit', EDIT), act('submit', CREATE), act('withdraw', VIEW)],
});

const editing = (request = DRAFT, keys: string[] = REQUESTER): string =>
  renderScreen({
    element: <PurchaseRequestEditorPage />,
    route: '/administration/purchase-requests/:id/edit',
    path: '/administration/purchase-requests/pr-1/edit',
    keys,
    seed: [[purchaseRequestKey('pr-1'), request]],
  });

/** The page's own states, as the presses so far have left them. */
interface PageState {
  /** The request the next Save is judged against; null for a new one. */
  base: AdministrationPurchaseRequestDetailDto | null;
  form: RequestForm;
  failure: unknown;
  rereadFailed: boolean;
  rereading: boolean;
  /** The lines the last Save sent. */
  sent: readonly RequestLineForm[];
  /** The forms of saves that no answer came to. */
  unanswered: readonly RequestForm[];
}
/** The page as it opens on the draft, but for what a case starts it from. */
const pageState = (over: Partial<PageState> = {}): PageState => ({
  base: DRAFT,
  form: requestFormFrom(DRAFT),
  failure: null,
  rereadFailed: false,
  rereading: false,
  sent: [],
  unanswered: [],
  ...over,
});

/** The page `opened` on a request, or on none, drawn over `state`: every press on it then changes that. */
const drawn = (state: PageState, opened: typeof DRAFT | null = DRAFT): string => {
  const held = (key: keyof PageState, when: (initial: unknown) => boolean) => ({
    when,
    value: state[key],
    set: (change: unknown): void => {
      Object.assign(state, {
        [key]:
          typeof change === 'function' ? (change as (was: unknown) => unknown)(state[key]) : change,
      });
    },
  });
  const off = (initial: unknown): boolean => initial === false;
  const none = (initial: unknown): boolean => Array.isArray(initial) && initial.length === 0;
  // In the order the page asks for them: several start alike.
  seeds.list = [
    held('base', (initial) => initial === opened),
    held(
      'form',
      (initial) =>
        typeof initial === 'function' && /requestFormFrom\)?\(opened\)/u.test(String(initial)),
    ),
    held('failure', (initial) => initial === null),
    held('rereadFailed', off),
    held('rereading', off),
    held('sent', none),
    held('unanswered', none),
  ];
  page.boxes = [];
  page.buttons = [];
  vi.mocked(ItemPicker).mockClear();
  const html = opened === null ? fresh() : editing();
  expect(seeds.list, 'a state of the page’s that no hook asked for').toEqual([]);
  return html;
};

const named = (props: Drawn, name: string): boolean =>
  [props.id, props['aria-label'], props.children].includes(name);
/** Types `value` in the box of this id or name, as the last drawing drew it. */
const type = (name: string, value: string): void => {
  const box = page.boxes.find((props) => named(props, name));
  if (box === undefined) throw new Error(`no box «${name}»`);
  (box.onChange as (event: unknown) => void)({ target: { value } });
};
/** Presses the button of this name, as the last drawing drew it. */
const press = (name: string): void => {
  const button = page.buttons.find((props) => named(props, name));
  if (button === undefined) throw new Error(`no button «${name}»`);
  (button.onClick as () => void)();
};
/** Picks another item in line `n`'s box, as the last drawing drew it. */
const pickItem = (n: string, itemId: string): void => {
  const searchLabel = translate('ar', `${P}.editor.lineItem`, { n });
  const box = vi.mocked(ItemPicker).mock.calls.find(([props]) => props.searchLabel === searchLabel);
  if (box === undefined) throw new Error(`no item box «${searchLabel}»`);
  box[0].onChange(itemId, '', null);
};

/** The alert box's words, or null while there is none. */
const alertOf = (html: string): string | null => {
  const box = /data-administration-refusal="" class="[^"]*"><p[^>]*>([^<]*)<\/p>/u.exec(html);
  return box?.[1] ?? null;
};
const cardKeys = (html: string): (string | undefined)[] =>
  [...html.matchAll(/data-request-line="([^"]+)"/gu)].map((m) => m[1]);
/** One line's card, as markup. */
const cardOf = (html: string, key: string): string => {
  const at = html.indexOf(`data-request-line="${key}"`);
  expect(at, key).toBeGreaterThan(-1);
  const next = html.indexOf('data-request-line="', at + 10);
  return html.slice(at, next === -1 ? html.indexOf('</ol>', at) : next);
};

beforeEach(() => {
  page.here.current = true;
});
afterEach(() => {
  seeds.list = [];
});

describe('a new request', () => {
  it('is a page titled for a new request, under the module and the register, «New» last', () => {
    const html = fresh();
    expect(html).toMatch(new RegExp(`<h1[^>]*>${ar(`${P}.editor.newTitle`)}</h1>`, 'u'));
    expect(html).toContain('href="/administration"');
    expect(html).toContain('href="/administration/purchase-requests"');
    expect(html).toContain(ar(`${P}.editor.newCrumb`));
    expect(SOURCE).toContain('<PageContainer>');
    expect(SOURCE).not.toContain('fullHeight');
  });

  it('is the shared form — Save enabled, the banner above, Cancel and Save at its end', () => {
    const html = fresh();
    expect(html).toContain('<form novalidate=""');
    expect(html).toMatch(/<button type="submit"[^>]*>[^<]*حفظ<\/button>/u);
    expect(html).not.toMatch(/<button type="submit"[^>]*disabled=""/u);
    expect(html).toContain(`>${ar('common.cancel')}</button>`);
    expect(SOURCE).toContain('<Form onSubmit={required.guard(save)}>');
    expect(SOURCE).toContain(
      '<MissingFieldsBanner missing={required.missing} attempt={required.attempt} />',
    );
    expect(SOURCE).toContain('<FormActions>');
  });

  it('asks the request’s three fields, none of them required, and no line yet', () => {
    const html = fresh();
    expect(html).toContain(ar(`${P}.fields.neededBy`));
    expect(html).toContain('type="date" dir="ltr"');
    expect(html).toContain(ar(`${P}.fields.justification`));
    expect(html).toContain(ar(`${P}.fields.notes`));
    expect(html.match(/maxLength="2000"/gu)).toHaveLength(2);
    expect(html).toContain(ar(`${P}.editor.noLines`));
    expect(html).toContain(ar(`${P}.editor.addLine`));
  });

  it('never sends the requester, the branch or the department — the server reads them', () => {
    expect(SOURCE).not.toMatch(/requesterUserId|branchId|departmentId/u);
    expect(SOURCE).toContain('await create.mutateAsync(requestCreateBody(form));');
    expect(SOURCE).toContain('navigate(`${REGISTER}/${made.id}`);');
  });
});

describe('a draft’s edit', () => {
  it('is titled for an edit, its crumbs ending in the record it edits, as the project’s editors end theirs', () => {
    const html = editing();
    expect(html).toMatch(new RegExp(`<h1[^>]*>${ar(`${P}.editor.editTitle`)}</h1>`, 'u'));
    expect(html).toContain('href="/administration/purchase-requests"');
    // The last crumb names the record, unlinked; no «Edit» crumb after it.
    expect(html).not.toContain('href="/administration/purchase-requests/pr-1"');
    expect(html).toMatch(
      new RegExp(`<span[^>]*>${ar(`${P}.unnumbered`)}</span>\\s*</li>\\s*</ol>`, 'u'),
    );
    expect(SOURCE).toContain('{ label: title ?? t(`${P}.editor.newCrumb`) },');
    expect(SOURCE).not.toContain('editCrumb');
    expect(html).toContain('value="2026-12-10"');
  });

  it('caps the day box’s width rather than writing `w-auto`, which the box’s own `w-full` beats', () => {
    expect(editing()).toMatch(
      /<input class="[^"]*sm:max-w-xs" id="request-needed-by" type="date"/u,
    );
    expect(SOURCE).not.toContain('className="w-auto"');
  });

  it('names each line’s boxes by their line, for a screen reader among a hundred alike', () => {
    const html = editing();
    for (const n of ['1', '2']) {
      expect(html).toContain(`aria-label="${translate('ar', `${P}.editor.lineQty`, { n })}"`);
      expect(html).toContain(`aria-label="${translate('ar', `${P}.editor.lineNotes`, { n })}"`);
      expect(html).toContain(`aria-label="${translate('ar', `${P}.editor.lineItem`, { n })}"`);
    }
  });

  it('shows each line as a card in its order: the item named from its own snapshot, the quantity in its unit', () => {
    const html = editing();
    const lines = [...html.matchAll(/data-request-line="([^"]+)"/gu)].map((m) => m[1]);
    expect(lines).toEqual(['6500000000000000000000a1', '6500000000000000000000a2']);
    // A stored line names its item from the line's snapshot: a retired item still names itself.
    expect(html).toContain('ورق تصوير (ITM-00001)');
    expect(html).toContain('أقلام جاف (ITM-00002)');
    expect(html).toContain(translate('ar', `${P}.editor.qtyHint`, { unit: 'رزمة' }));
    expect(html).toContain('data-input-rule="integer"');
    expect(html).toContain('value="10"');
    expect(html).toContain(`aria-label="${translate('ar', `${P}.editor.removeLine`, { n: '1' })}"`);
    expect(html.match(/maxLength="500"/gu)).toHaveLength(2);
  });

  it('stops adding at the hundredth line and says why', () => {
    const full = editing({
      ...DRAFT,
      lines: Array.from({ length: 100 }, (_, i) =>
        requestLine({ lineId: `l-${String(i)}`, itemCode: `ITM-${String(i)}` }),
      ),
    });
    expect(full).toContain(ar(`${P}.editor.linesFull`));
    expect(full).toMatch(
      new RegExp(`<button[^>]*disabled=""[^>]*>[\\s\\S]{0,400}${ar(`${P}.editor.addLine`)}`, 'u'),
    );
    expect(editing()).not.toContain(ar(`${P}.editor.linesFull`));
  });

  it('draws no form for a request whose edit the server does not offer, and says why', () => {
    const html = editing({
      ...DRAFT,
      status: 'pendingApproval',
      number: 'PR-2026-000014',
      availableActions: [],
    });
    expect(html).not.toContain('<form');
    expect(html).toContain(ar(`${P}.editor.notEditable`));
    expect(html).toContain('href="/administration/purchase-requests/pr-1"');
    const colleague = editing({ ...DRAFT, availableActions: [act('edit', EDIT, 'notRequester')] });
    expect(colleague).not.toContain('<form');
    expect(colleague).toContain(ar(`${P}.reasons.notRequester`));
  });

  it('says a stale save rebased the form only once it did — a failed re-read says so, and offers it again', () => {
    const stale = new ApiError(ErrorCodes.STALE_DOCUMENT, 'moved', 409);
    const refused = (rereadFailed: boolean): string =>
      drawn(pageState({ failure: stale, rereadFailed }));
    const rebased = refused(false);
    expect(rebased).toContain(ar(`${P}.editor.stale`));
    expect(rebased).not.toContain(ar(`${P}.editor.staleUnread`));
    expect(rebased).not.toContain(`>${ar('common.retry')}</button>`);
    // The re-read failed: nothing was rebased, so nothing claims it was; the shared retry reads
    // the request again, and the page's own reload stays the reader's.
    const unread = refused(true);
    expect(unread).toContain(ar(`${P}.editor.staleUnread`));
    expect(unread).not.toContain(ar(`${P}.editor.stale`));
    expect(unread).toMatch(new RegExp(`role="alert"[\\s\\S]*>${ar('common.retry')}</button>`, 'u'));
    // On a phone the retry stands under the sentence, as the shared panel's does, never beside a
    // sentence squeezed into a narrow column; from `sm` it stands beside it.
    const box =
      /<div role="alert" data-administration-refusal="" class="([^"]*)"><p class="([^"]*)">/u.exec(
        unread,
      );
    expect(box?.[1]?.split(' ')).toEqual(
      expect.arrayContaining(['flex', 'flex-col', 'items-start', 'sm:flex-row', 'sm:items-center']),
    );
    expect(box?.[1]).not.toContain('flex-wrap');
    expect(box?.[2]?.split(' ')).toEqual(['min-w-0', 'sm:flex-1']);
  });

  it('brings each refusal into view: Save is pressed at the foot of up to a hundred lines', () => {
    const effect = SOURCE.slice(
      SOURCE.indexOf('useEffect(() => {'),
      SOURCE.indexOf('}, [failure]);'),
    );
    expect(effect).toContain(
      "if (failure !== null) alertRef.current?.scrollIntoView?.({ block: 'nearest' });",
    );
    expect(SOURCE).toMatch(/<div\s+ref=\{alertRef\}\s+role="alert"/u);
  });

  it('keeps the form, and what was typed, when a re-read underneath fails', () => {
    // The error panel only while no request is held: TanStack keeps `data` on a failed refetch,
    // and `isError` alone would unmount the form.
    const route = SOURCE.slice(SOURCE.indexOf('const EditRoute'));
    expect(route).toContain('if (request === undefined) {');
    expect(route).not.toContain('isError');
  });
});

const [FIRST = '', SECOND = ''] = DRAFT.lines.map((line) => line.lineId);
const update = vi.mocked(requestsApi.updatePurchaseRequest);
const reread = vi.mocked(requestsApi.getPurchaseRequest);

describe('a refused save', () => {
  const inactive = ar(`${P}.refusals.itemInactive`);
  /** The page after a save refused for these fields of the lines it sent. */
  const refused = (...fields: string[]): PageState =>
    pageState({
      failure: new ApiError(
        ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE,
        'x',
        422,
        fields.map((field) => ({ message: 'x', field, code: 'inactive' })),
      ),
      sent: requestFormFrom(DRAFT).lines,
    });
  const said = errorMessage(refused().failure, 'ar');

  it('says a line’s refusal beside that line, and the code’s own sentence above', () => {
    const html = drawn(refused('lines.1.itemId'));
    expect(cardOf(html, SECOND)).toContain(inactive);
    expect(cardOf(html, FIRST)).not.toContain(inactive);
    expect(alertOf(html)).toBe(said);
    expect(SOURCE).toContain('error={refusal !== undefined}');
  });

  it('says nothing more of a line removed since: its number is the next line’s now', () => {
    const removeFirst = (state: PageState): string => {
      expect(alertOf(drawn(state))).toBe(said);
      press(ar(`${P}.editor.removeLine`, { n: '1' }));
      return drawn(state);
    };
    // The one refused is gone: nothing is left to say, and no other line is blamed.
    const answered = removeFirst(refused('lines.0.itemId'));
    expect(cardKeys(answered)).toEqual([SECOND]);
    expect(alertOf(answered)).toBeNull();
    expect(answered).not.toContain(inactive);
    // Another one is refused too: it says so itself, under the number it has now.
    const both = removeFirst(refused('lines.0.itemId', 'lines.1.itemId'));
    expect(alertOf(both)).toBe(said);
    expect(both.split(inactive)).toHaveLength(2);
    expect(cardOf(both, SECOND)).toContain(inactive);
  });

  it('says an item is refused only while its line holds that item', () => {
    const state = refused('lines.0.itemId');
    drawn(state);
    // The quantity was not what was refused.
    type(translate('ar', `${P}.editor.lineQty`, { n: '1' }), '7');
    expect(cardOf(drawn(state), FIRST)).toContain(inactive);
    pickItem('1', 'b-9');
    const answered = drawn(state);
    expect(answered).not.toContain(inactive);
    expect(alertOf(answered)).toBeNull();
    // The other line's refusal is its own to answer.
    const other = refused('lines.0.itemId', 'lines.1.itemId');
    drawn(other);
    pickItem('1', 'b-9');
    expect(cardOf(drawn(other), SECOND)).toContain(inactive);
    expect(alertOf(drawn(other))).toBe(said);
  });

  it('keeps the lines it sent, and drops its words on the next press', async () => {
    const state = pageState();
    const failure = refused('lines.1.itemId').failure;
    update.mockReset().mockRejectedValue(failure);
    reread.mockReset().mockResolvedValue(DRAFT);
    drawn(state);
    type(translate('ar', `${P}.editor.lineQty`, { n: '1' }), '7');
    drawn(state);
    page.submit?.();
    await vi.waitFor(() => expect(state.failure).toBe(failure));
    // Only a moved version asks for the request again.
    expect(reread).not.toHaveBeenCalled();
    expect(state.sent.map(({ key, qty }) => [key, qty])).toEqual([
      [FIRST, '7'],
      [SECOND, '5'],
    ]);
    update.mockReturnValue(new Promise(() => undefined));
    page.submit?.();
    expect(state.failure).toBeNull();
  });
});

const stale = new ApiError(ErrorCodes.STALE_DOCUMENT, 'moved', 409);
/** An answer the case gives when it wants to. */
const waiting = <T,>() => {
  const at = {} as { resolve: (value: T) => void; reject: (reason: unknown) => void };
  const promise = new Promise<T>((resolve, reject) => Object.assign(at, { resolve, reject }));
  return { promise, ...at };
};

describe('a stale save', () => {
  /** The draft as its requester left it in another tab: other notes, and a line's own. */
  const THEIRS = purchaseRequestDetail({
    ...DRAFT,
    version: DRAFT.version + 1,
    notes: 'من نافذة أخرى',
    lines: DRAFT.lines.map((line, at) => (at === 1 ? { ...line, notes: 'أزرق' } : line)),
  });
  const why = 'لاحتياج قسم الحسابات';
  /** The page once this reader has given the need's reason. */
  const changedHere = (): PageState => {
    const state = pageState();
    drawn(state);
    type('request-justification', why);
    drawn(state);
    return state;
  };
  beforeEach(() => {
    update.mockReset().mockRejectedValue(stale);
    reread.mockReset().mockResolvedValue(THEIRS);
    page.navigate.mockClear();
  });

  it('puts both sides’ changes on the page, and the next Save carries this reader’s at the new version', async () => {
    const state = changedHere();
    page.submit?.();
    await vi.waitFor(() => expect(state.failure).toBe(stale));
    expect(update).toHaveBeenLastCalledWith('pr-1', {
      justification: why,
      version: DRAFT.version,
    });
    expect(state.form).toMatchObject({ justification: why, notes: 'من نافذة أخرى' });
    expect(state.form.lines[1]?.notes).toBe('أزرق');
    expect(alertOf(drawn(state))).toBe(ar(`${P}.editor.stale`));

    update.mockResolvedValue(THEIRS);
    page.submit?.();
    await vi.waitFor(() => expect(page.navigate).toHaveBeenCalledTimes(1));
    expect(update).toHaveBeenLastCalledWith('pr-1', {
      justification: why,
      version: THEIRS.version,
    });
  });

  it('keeps what was typed while the save, then the re-read, was out', async () => {
    const saving = waiting<AdministrationPurchaseRequestDetailDto>();
    const reading = waiting<AdministrationPurchaseRequestDetailDto>();
    update.mockReturnValue(saving.promise);
    reread.mockReturnValue(reading.promise);
    const state = changedHere();
    page.submit?.();
    type('request-justification', `${why} والأرشيف`);
    saving.reject(stale);
    await vi.waitFor(() => expect(reread).toHaveBeenCalledWith('pr-1'));
    // Nothing is said, and Save waits, until the re-read answers.
    expect(state).toMatchObject({ failure: null, rereading: true });
    type(translate('ar', `${P}.editor.lineQty`, { n: '1' }), '7');
    reading.resolve(THEIRS);
    await vi.waitFor(() => expect(state.failure).toBe(stale));
    expect(state.rereading).toBe(false);
    expect(state.form).toMatchObject({
      justification: `${why} والأرشيف`,
      notes: 'من نافذة أخرى',
    });
    expect(state.form.lines[0]?.qty).toBe('7');
  });

  it('undoes nothing the other save did to the lines, whatever is typed on one meanwhile', async () => {
    // The first line's quantity raised in the other window, or the line taken off there; a note typed
    // here on the second while this save is out.
    const [paper, pens] = [DRAFT.lines[0]!, DRAFT.lines[1]!];
    for (const [theirs, sent] of [
      [
        [{ ...paper, qty: 50 }, pens],
        [{ lineId: FIRST, qty: 50 }, { lineId: SECOND }],
      ],
      [[pens], [{ lineId: SECOND }]],
    ] as const) {
      const fresh = { ...THEIRS, lines: [...theirs] };
      update.mockReset().mockRejectedValue(stale);
      reread.mockResolvedValue(fresh);
      const state = changedHere();
      page.submit?.();
      type(translate('ar', `${P}.editor.lineNotes`, { n: '2' }), 'أحمر');
      await vi.waitFor(() => expect(state.failure).toBe(stale));
      expect(cardKeys(drawn(state))).toEqual(theirs.map((line) => line.lineId));
      update.mockReset().mockResolvedValue(fresh);
      page.submit?.();
      await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(1));
      const lines = update.mock.lastCall?.[1].lines;
      expect(lines).toHaveLength(sent.length);
      expect(lines).toMatchObject(sent);
      expect(lines?.at(-1)?.notes).toBe('أحمر');
    }
  });

  it('asks once for a line its own save stored though the answer was lost', async () => {
    const toner = { ...newLine(1), itemId: '6500000000000000000000b8', qty: '4' };
    const stored = requestLine({ lineId: 'c1', itemId: toner.itemId, qty: 4, notes: null });
    const broken = new ApiError(ErrorCodes.INTERNAL, 'x', 500);
    const inactive = new ApiError(ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE, 'x', 422);
    for (const [first, lines] of [
      [broken, [{ lineId: FIRST }, { lineId: SECOND }, { lineId: 'c1', qty: 4 }]],
      // A refused save stored nothing, so a line like it is another window's.
      [
        inactive,
        [{ lineId: FIRST }, { lineId: SECOND }, { lineId: 'c1' }, { itemId: toner.itemId, qty: 4 }],
      ],
    ] as const) {
      const fresh = { ...THEIRS, lines: [...DRAFT.lines, stored] };
      reread.mockResolvedValue(fresh);
      update.mockReset().mockRejectedValueOnce(first).mockRejectedValueOnce(stale);
      const typed = requestFormFrom(DRAFT);
      const form = { ...typed, lines: [...typed.lines, toner] };
      const state = pageState({ form });
      drawn(state);
      page.submit?.();
      await vi.waitFor(() => expect(state.failure).toBe(first));
      expect(state.unanswered).toEqual(first === broken ? [form] : []);
      drawn(state);
      page.submit?.();
      await vi.waitFor(() => expect(state.failure).toBe(stale));
      expect(state.unanswered).toEqual([]);
      drawn(state);
      type('request-justification', why);
      type(translate('ar', `${P}.editor.lineNotes`, { n: '1' }), 'A3');
      drawn(state);
      update.mockResolvedValue(fresh);
      page.submit?.();
      await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(3));
      const sent = update.mock.lastCall?.[1].lines;
      expect(sent).toHaveLength(lines.length);
      expect(sent).toMatchObject(lines);
    }
  });

  it('is not sent again past a hundred lines, which only what each side added can reach', async () => {
    const [line] = requestFormFrom(DRAFT).lines;
    const lines = Array.from({ length: 101 }, (_, i) => ({
      ...line!,
      key: `l-${String(i)}`,
      lineId: `l-${String(i)}`,
    }));
    /** The class of the cap's sentence on a form of this many lines, whose Save is then pressed. */
    const pressedOn = (count: number): string | undefined => {
      const form = { ...requestFormFrom(DRAFT), lines: lines.slice(0, count) };
      const html = drawn(pageState({ form }));
      page.submit?.();
      return new RegExp(
        `<p tabindex="-1" class="([^"]*)">${ar(`${P}.editor.linesFull`)}</p>`,
        'u',
      ).exec(html)?.[1];
    };
    expect(pressedOn(101)).toContain('text-red-600');
    expect(pressedOn(100)).toContain('text-slate-500');
    await vi.waitFor(() => expect(update).toHaveBeenCalled());
    expect(update.mock.calls.map(([, body]) => body.lines?.length)).toEqual([100]);
    // The sentence takes the focus, which no drawing here holds.
    expect(SOURCE).toMatch(/if \(over\) \{\s+capRef\.current\?\.focus\(\);\s+return;/u);
    expect(SOURCE).toContain('<p ref={capRef} ');
  });

  it('keeps the card of every line both sides hold, or the box being typed in is drawn anew', async () => {
    // Whichever side's lines stand: the other save's, or — a quantity typed here — this reader's.
    for (const qty of [null, '7']) {
      const state = changedHere();
      if (qty !== null) type(translate('ar', `${P}.editor.lineQty`, { n: '1' }), qty);
      const before = cardKeys(drawn(state));
      page.submit?.();
      await vi.waitFor(() => expect(state.failure).toBe(stale));
      expect(cardKeys(drawn(state)), String(qty)).toEqual(before);
    }
  });

  it('changes nothing when the re-read fails, says so, and merges on its retry', async () => {
    reread.mockRejectedValue(new ApiError(ErrorCodes.INTERNAL, 'x', 503));
    const state = changedHere();
    const mine = state.form;
    page.submit?.();
    await vi.waitFor(() => expect(state.failure).toBe(stale));
    expect(state.form).toBe(mine);
    expect(state.base).toBe(DRAFT);
    expect(alertOf(drawn(state))).toBe(ar(`${P}.editor.staleUnread`));

    // What is typed while the retry's read is out is kept too.
    const reading = waiting<AdministrationPurchaseRequestDetailDto>();
    reread.mockReset().mockReturnValue(reading.promise);
    press(ar('common.retry'));
    type('request-justification', `${why} والأرشيف`);
    reading.resolve(THEIRS);
    await vi.waitFor(() => expect(state.base).toBe(THEIRS));
    expect(state.form).toMatchObject({
      justification: `${why} والأرشيف`,
      notes: 'من نافذة أخرى',
    });
    expect(alertOf(drawn(state))).toBe(ar(`${P}.editor.stale`));
  });
});

describe('a save, its press and its page', () => {
  const create = vi.mocked(requestsApi.createPurchaseRequest);
  const crashed = new ApiError(ErrorCodes.INTERNAL, 'x', 500);
  const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
  const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
  /** Lets every answer already given reach the page. */
  const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
  /** A new request of one line, as typed. */
  const typed = (): PageState =>
    pageState({
      base: null,
      form: {
        ...requestFormFrom(null),
        lines: [
          {
            ...newLine(1),
            itemId: '6500000000000000000000b8',
            itemName: { ar: 'دبابيس', en: 'Staples' },
            qty: '4',
          },
        ],
      },
    });
  /** The two pages: what each sends by, and what it is called. */
  const PAGES = [
    { opened: null, state: typed, out: create, act: 'newTitle', taken: 'created' },
    { opened: DRAFT, state: pageState, out: update, act: 'editTitle', taken: 'updated' },
  ] as const;
  const toastOf = (title: 'notDoneTitle' | 'unconfirmedTitle', act: string): string =>
    ar(`${P}.refusals.${title}`, { act: ar(`${P}.editor.${act}`) });
  beforeEach(() => {
    for (const mock of [create, update, reread]) mock.mockReset();
    for (const mock of [success, failed, page.navigate]) mock.mockClear();
  });

  it('sends one alone of two presses, however soon the second comes', async () => {
    for (const { opened, state, out } of PAGES) {
      const saving = waiting<AdministrationPurchaseRequestDetailDto>();
      out.mockReturnValue(saving.promise);
      page.navigate.mockClear();
      drawn(state(), opened);
      // Both of the same drawing: the button is not drawn as busy yet.
      page.submit?.();
      page.submit?.();
      await settled();
      page.submit?.();
      saving.resolve(DRAFT);
      await settled();
      // Taken, the page is on its way out, and a press before it is gone would write a second request.
      page.submit?.();
      await settled();
      expect(out).toHaveBeenCalledOnce();
      expect(page.navigate).toHaveBeenCalledExactlyOnceWith(
        '/administration/purchase-requests/pr-1',
      );
    }
    // Drawn again, the button waits by itself.
    expect(SOURCE).toContain('loading={create.isPending || update.isPending || rereading}');
  });

  it('taken after the reader left says so, and takes them nowhere', async () => {
    for (const { opened, state, out, taken } of PAGES) {
      const saving = waiting<AdministrationPurchaseRequestDetailDto>();
      out.mockReturnValue(saving.promise);
      page.here.current = true;
      drawn(state(), opened);
      page.submit?.();
      page.here.current = false;
      saving.resolve(DRAFT);
      await settled();
      expect(success).toHaveBeenLastCalledWith(ar(`${P}.${taken}`));
    }
    expect(success).toHaveBeenCalledTimes(2);
    expect(page.navigate).not.toHaveBeenCalled();
    expect(failed).not.toHaveBeenCalled();
  });

  it('refused or unanswered after they left is said by its name with why, and put on no page', async () => {
    const refusal = new ApiError(ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE, 'x', 422, [
      { message: 'x', field: 'lines.0.itemId', code: 'inactive' },
    ]);
    /** The draft without its first line, so the server's first is its second: it is said by its item. */
    const without = (base = DRAFT) =>
      pageState({
        base,
        form: { ...requestFormFrom(base), lines: requestFormFrom(base).lines.slice(1) },
      });
    const inactive = (item: string): string =>
      ar('administration.rfqs.refusals.onItem', {
        item: isolatedLabel(item),
        words: ar(`${P}.refusals.itemInactive`),
      });
    const number = 'PR-2026-000014';
    for (const [opened, state, out, of, named, item] of [
      [null, typed, create, 'newTitle', '', 'دبابيس'],
      [DRAFT, without, update, 'editTitle', '', 'أقلام جاف'],
      // Returned to its requester, it has a number: they may be on another request's page by then.
      [DRAFT, () => without({ ...DRAFT, number }), update, 'editTitle', `${number}: `, 'أقلام جاف'],
    ] as const) {
      for (const [error, title, words] of [
        [refusal, 'notDoneTitle', `${named}${inactive(item)}`],
        [crashed, 'unconfirmedTitle', `${named}${ar(`${P}.refusals.unconfirmed`)}`],
      ] as const) {
        const saving = waiting<AdministrationPurchaseRequestDetailDto>();
        out.mockReturnValue(saving.promise);
        failed.mockClear();
        page.here.current = true;
        const held = state();
        drawn(held, opened);
        page.submit?.();
        page.here.current = false;
        const left = { ...held };
        saving.reject(error);
        await settled();
        expect(failed).toHaveBeenCalledExactlyOnceWith(toastOf(title, of), words);
        expect(held).toEqual(left);
      }
    }
    expect(page.navigate).not.toHaveBeenCalled();
    expect(reread).not.toHaveBeenCalled();
  });

  it('refused as stale to a reader who left is said once, and the request is not read for them', async () => {
    const moved = [toastOf('notDoneTitle', 'editTitle'), ar(`${P}.refusals.movedBefore`)] as const;
    const saving = waiting<AdministrationPurchaseRequestDetailDto>();
    update.mockReturnValue(saving.promise);
    drawn(pageState());
    page.submit?.();
    page.here.current = false;
    saving.reject(stale);
    await settled();
    expect(failed).toHaveBeenCalledExactlyOnceWith(...moved);
    expect(reread).not.toHaveBeenCalled();
    // Left while it was being read again, whether it could be or not: nothing is put on the page.
    for (const answer of ['resolve', 'reject'] as const) {
      const reading = waiting<AdministrationPurchaseRequestDetailDto>();
      update.mockReset().mockRejectedValue(stale);
      reread.mockReset().mockReturnValue(reading.promise);
      failed.mockClear();
      page.here.current = true;
      const held = pageState();
      drawn(held);
      page.submit?.();
      await vi.waitFor(() => expect(reread).toHaveBeenCalledOnce());
      page.here.current = false;
      const left = { ...held };
      reading[answer]({ ...DRAFT, version: DRAFT.version + 1 });
      await settled();
      expect(failed).toHaveBeenCalledExactlyOnceWith(...moved);
      expect(held).toEqual(left);
    }
    expect(page.navigate).not.toHaveBeenCalled();
  });

  it('refused as stale after one no answer came to is not called refused: that one may be what moved it', async () => {
    const state = pageState();
    update.mockRejectedValueOnce(crashed);
    drawn(state);
    page.submit?.();
    await settled();
    const saving = waiting<AdministrationPurchaseRequestDetailDto>();
    update.mockReturnValue(saving.promise);
    drawn(state);
    page.submit?.();
    page.here.current = false;
    saving.reject(stale);
    await settled();
    expect(failed).toHaveBeenCalledExactlyOnceWith(
      toastOf('unconfirmedTitle', 'editTitle'),
      ar(`${P}.refusals.unconfirmed`),
    );
  });
});
