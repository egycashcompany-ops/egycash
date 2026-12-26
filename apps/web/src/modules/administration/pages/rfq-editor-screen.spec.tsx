// An RFQ draft's editor, proven against what it renders (P3 plan §9.4): a page titled for an edit
// under the module and the register; the subject, the response time on Cairo's clock and the notes;
// each line with its item as text, its total and one box a source; the invited suppliers as chips
// and the box that adds one; a hundred sources and twenty suppliers at most, said; no form where the
// server offers no edit; Save enabled, a refusal beside what it names until the reader has answered it,
// a stale save rebased, a half-typed time never saved as none, and what a save says once it lands; one
// press sending one save, and one answered after the reader left said in a toast, taking them nowhere.
//
// The suite runs in node with no DOM, so nothing is pressed in a page. React's `useState` is replaced
// by one that keeps the page's own states in the case (`PageState`), and the form, its boxes and
// buttons, the supplier box and the lines' dialog are watched. So a case runs what a press would run,
// and draws the page again over what it left. Only what needs a real element is pinned on the source:
// the focus, a half-typed box, and the plain button on a supplier's chip.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type * as ButtonModule from '../../../shared/ui/Button';
import type * as FormModule from '../../../shared/ui/form';
import { ErrorCodes, type AdministrationRfqDetailDto } from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { rfqKey } from '../api/administration-keys';
import { isolatedLabel } from '../components/PurchaseRequestAttachments';
import { toast } from '../../../shared/ui/toast/toast-store';
import * as rfqsApi from '../api/rfqs-api';
import { SourcingLinesDialog } from '../components/SourcingLinesDialog';
import { SupplierPicker } from '../components/SupplierPicker';
import { rfqFormFrom, sentRfq, type RfqForm, type SentRfq } from '../lib/rfq-form';
import { act } from '../purchase-request-fixtures';
import {
  queueLine,
  queueRequest,
  rfqDraft,
  rfqLine,
  rfqSource,
  rfqSupplier,
} from '../rfq-fixtures';
import { ar, renderScreen, text } from '../screen-fixtures';
import { RfqEditorPage } from './RfqEditorPage';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});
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
vi.mock('../components/SourcingLinesDialog', async (importOriginal) => {
  const actual = await importOriginal<{ SourcingLinesDialog: (props: never) => unknown }>();
  return { ...actual, SourcingLinesDialog: vi.fn(actual.SourcingLinesDialog) };
});
vi.mock('../components/SupplierPicker', async (importOriginal) => {
  const actual = await importOriginal<{ SupplierPicker: (props: never) => unknown }>();
  return { ...actual, SupplierPicker: vi.fn(actual.SupplierPicker) };
});
vi.mock('../api/rfqs-api', async (importOriginal) => ({
  ...(await importOriginal<typeof rfqsApi>()),
  updateRfq: vi.fn(),
  getRfq: vi.fn(),
}));

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'RfqEditorPage.tsx'), 'utf8');

const VIEW = 'administrationRfq.view';
const EDIT = 'administrationRfq.edit';
const PR_VIEW = 'administrationPurchaseRequest.view';
const SUPPLIER_VIEW = 'administrationSupplier.view';
const BUYER = [VIEW, EDIT, PR_VIEW, SUPPLIER_VIEW];
const P = 'administration.rfqs';
const PR = 'administration.purchaseRequests';

const DRAFT = rfqDraft({ availableActions: [act('edit', EDIT)] });

const editing = (rfq: AdministrationRfqDetailDto | null = DRAFT, keys: string[] = BUYER): string =>
  renderScreen({
    element: <RfqEditorPage />,
    route: '/administration/rfqs/:id/edit',
    path: '/administration/rfqs/rfq-1/edit',
    keys,
    seed: rfq === null ? [] : [[rfqKey('rfq-1'), rfq]],
    failing: rfq === null ? [rfqKey('rfq-1')] : [],
  });

/** The page's own states, as the presses so far have left them. */
interface PageState {
  /** The RFQ the next Save is judged against. */
  base: AdministrationRfqDetailDto;
  form: RfqForm;
  failure: unknown;
  rereadFailed: boolean;
  rereading: boolean;
  sent: SentRfq;
  halfTyped: boolean;
  picking: boolean;
}
/** The page as it opens on the draft, but for what a case starts it from. */
const pageState = (over: Partial<PageState> = {}): PageState => ({
  base: DRAFT,
  form: rfqFormFrom(over.base ?? DRAFT),
  failure: null,
  rereadFailed: false,
  rereading: false,
  sent: { lines: [], suppliers: [] },
  halfTyped: false,
  picking: false,
  ...over,
});

/** The page drawn over `state`, which every press on this drawing then changes. */
const drawn = (state: PageState): string => {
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
  const calls = (words: RegExp) => (initial: unknown) =>
    typeof initial === 'function' && words.test(String(initial));
  const off = (initial: unknown): boolean => initial === false;
  // In the order the page asks for them: several start alike.
  seeds.list = [
    held('base', (initial) => initial === DRAFT),
    held('form', calls(/rfqFormFrom\)?\(opened\)/u)),
    held('failure', (initial) => initial === null),
    held('rereadFailed', off),
    held('rereading', off),
    held('sent', calls(/suppliers: \[\]/u)),
    held('halfTyped', off),
    held('picking', off),
  ];
  page.boxes = [];
  page.buttons = [];
  const html = editing();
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

/** What a press on the page makes of the form. */
const formAfter = (run: () => void, state: PageState = pageState()): RfqForm => {
  drawn(state);
  run();
  return state.form;
};

/** The page after a refused save of `sent`, or of the form as it opened. */
const refusedWith = (
  failure: ApiError,
  { sent = sentRfq(rfqFormFrom(DRAFT)), ...over }: Partial<PageState> = {},
): string => drawn(pageState({ failure, sent, ...over }));
const blocked = (
  details: { field: string; code: string }[],
  code: string = ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED,
): ApiError =>
  new ApiError(
    code,
    'x',
    422,
    details.map((d) => ({ message: 'x', ...d })),
  );

/** The alert box's words, or null while there is none. */
const alertOf = (html: string): string | null => {
  const box = /data-administration-refusal="" class="[^"]*"><p[^>]*>([^<]*)<\/p>/u.exec(html);
  return box?.[1] ?? null;
};
/** One line's card, as markup. */
const cardOf = (html: string, key: string): string => {
  const at = html.indexOf(`data-rfq-line="${key}"`);
  expect(at, key).toBeGreaterThan(-1);
  const next = html.indexOf('data-rfq-line="', at + 10);
  return html.slice(at, next === -1 ? html.indexOf('</ol>', at) : next);
};
/** The input that carries `attribute`. */
const inputWith = (html: string, attribute: string): string =>
  [...html.matchAll(/<input\b[^>]*>/gu)].map((m) => m[0]).find((tag) => tag.includes(attribute)) ??
  '';

beforeEach(() => {
  page.here.current = true;
});
afterEach(() => {
  seeds.list = [];
});

describe('the page around the form', () => {
  it('is titled for an edit, its crumbs ending in the draft it edits', () => {
    const html = editing();
    expect(html).toMatch(new RegExp(`<h1[^>]*>${ar(`${P}.editor.editTitle`)}</h1>`, 'u'));
    expect(html).toContain('href="/administration/rfqs"');
    expect(html).toMatch(
      new RegExp(`<span[^>]*>${ar(`${P}.unnumbered`)}</span>\\s*</li>\\s*</ol>`, 'u'),
    );
  });

  it('draws no form where the server offers no edit, and says why with a way back', () => {
    const issued = editing(rfqDraft({ status: 'issued', number: 'RFQ-2026-000007' }));
    expect(issued).not.toContain('<form');
    expect(issued).toContain(ar(`${P}.editor.notEditable`));
    expect(issued).toContain('href="/administration/rfqs/rfq-1"');
    const elsewhere = editing(rfqDraft({ availableActions: [act('edit', EDIT, 'outOfReach')] }));
    expect(elsewhere).not.toContain('<form');
    expect(elsewhere).toContain(ar(`${P}.reasons.outOfReach`));
  });

  it('shows the shared error panel only while no RFQ is held, so a failed re-read keeps the typing', () => {
    expect(editing(null)).toContain(ar('common.retry'));
    const route = SOURCE.slice(SOURCE.indexOf('const EditRoute'));
    expect(route).toContain('if (rfq === undefined) {');
    expect(route).not.toContain('isError');
    expect(route).toContain('<ErrorState error={error} onRetry={() => void refetch()} />');
    // A first read still out is waited for, not said to have failed.
    const waiting = renderScreen({
      element: <RfqEditorPage />,
      route: '/administration/rfqs/:id/edit',
      path: '/administration/rfqs/rfq-1/edit',
      keys: BUYER,
    });
    expect(waiting).not.toContain(ar('common.retry'));
    expect(SOURCE).toContain('return <EditRoute key={id} id={id} />;');
  });

  it('is the shared form, Save enabled over a value that cannot be saved', () => {
    const bad = rfqDraft({
      availableActions: [act('edit', EDIT)],
      lines: [rfqLine({ sources: [rfqSource({ qty: 0 })] })],
    });
    for (const html of [editing(), editing(bad)]) {
      expect(html).toContain('<form novalidate=""');
      expect(html).toMatch(/<button type="submit"[^>]*>[^<]*حفظ<\/button>/u);
      expect(html).not.toMatch(/<button type="submit"[^>]*disabled=""/u);
    }
    // The box says it at once; the banner names it on the press.
    expect(editing(bad)).toContain(ar(`${PR}.errors.wholeQty`));
    expect(SOURCE).toContain('<Form onSubmit={required.guard(save)}>');
  });
});

describe('the request’s own fields', () => {
  it('are the subject, the response time and the notes, within the contracts’ bounds, none required', () => {
    const html = editing(rfqDraft({ ...DRAFT, notes: 'التسليم بالمقر' }));
    expect(html).toMatch(/<input[^>]*id="rfq-subject"[^>]*maxLength="200"/u);
    expect(html).toMatch(/<textarea[^>]*id="rfq-notes"[^>]*maxLength="2000"/u);
    expect(html).toContain('التسليم بالمقر');
    expect(html).not.toContain('<span class="text-red-500"> *</span>');
  });

  it('writes the stored time on Cairo’s clock, whatever clock the browser keeps', () => {
    const zone = process.env.TZ;
    process.env.TZ = 'America/New_York';
    try {
      // Far ahead: a time already past shows its advice where the hint stands.
      const html = editing(rfqDraft({ ...DRAFT, responseDueAt: '2090-12-20T10:00:00.000Z' }));
      expect(inputWith(html, 'id="rfq-response-due"')).toContain('value="2090-12-20T12:00"');
      expect(inputWith(html, 'id="rfq-response-due"')).toContain('type="datetime-local" dir="ltr"');
      expect(html).toContain(ar(`${P}.editor.cairoTime`));
    } finally {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    }
  });

  it('advises on a time already past, and still saves it', () => {
    const past = rfqDraft({
      availableActions: [act('edit', EDIT)],
      responseDueAt: '2020-01-05T10:00:00.000Z',
    });
    expect(editing(past)).toContain(ar(`${P}.editor.pastDue`));
    const ahead = rfqDraft({
      availableActions: [act('edit', EDIT)],
      responseDueAt: '2090-01-05T10:00:00.000Z',
    });
    expect(editing(ahead)).not.toContain(ar(`${P}.editor.pastDue`));
  });

  it('stops a half-typed time, which reads as an empty box and would clear the stored one', () => {
    const save = SOURCE.slice(
      SOURCE.indexOf('const save = async'),
      SOURCE.indexOf('await update.mutateAsync('),
    );
    expect(save).toMatch(
      /if \(dueRef\.current !== null && dueHalfTyped\(dueRef\.current\)\) \{\s+setHalfTyped\(true\);\s+dueRef\.current\.focus\(\);\s+return;\s+\}\s+setHalfTyped\(false\);/u,
    );
    expect(drawn(pageState({ halfTyped: true }))).toContain(ar(`${P}.editor.halfTyped`));
  });

  it('take a half-typed time’s words off once the box is whole or empty, with no change to hear of', () => {
    // Emptying a half-typed box leaves its value '', as it was: no change event comes of it.
    expect(SOURCE).toMatch(
      /const clearHalfTyped = \(box: HTMLInputElement\): void => \{\s+if \(!dueHalfTyped\(box\)\) setHalfTyped\(false\);/u,
    );
    expect(SOURCE).toContain('onKeyUp={(e) => clearHalfTyped(e.currentTarget)}');
    expect(SOURCE).toContain('onBlur={(e) => clearHalfTyped(e.currentTarget)}');
    const state = pageState({ halfTyped: true });
    drawn(state);
    type('rfq-response-due', '2090-01-05T10:00');
    expect(state.halfTyped).toBe(false);
    expect(state.form.responseDueAt).toBe('2090-01-05T10:00');
  });

  it('take what is typed in each', () => {
    const state = pageState();
    drawn(state);
    type('rfq-subject', 'ورق وأقلام');
    type('rfq-notes', 'التسليم بالمقر');
    const html = drawn(state);
    expect(inputWith(html, 'id="rfq-subject"')).toContain('value="ورق وأقلام"');
    expect(html).toMatch(/<textarea[^>]*id="rfq-notes"[^>]*>التسليم بالمقر<\/textarea>/u);
  });
});

describe('the lines and their sources', () => {
  const STORED = rfqDraft({
    availableActions: [act('edit', EDIT)],
    lines: [
      rfqLine({
        stockTracked: false,
        notes: 'مقاس A4',
        sources: [
          rfqSource({ qty: 1200 }),
          rfqSource({
            prLineId: '6500000000000000000000a8',
            purchaseRequestNumber: 'PR-2026-000021',
            qty: 50,
          }),
        ],
      }),
    ],
  });

  it('name the item as text, never a box, with its unit and the total of its sources', () => {
    const html = editing(STORED);
    const card = cardOf(html, '6500000000000000000000d1');
    expect(text(card)).toContain('ورق تصوير');
    expect(card).toContain('ITM-00001');
    expect(card).toContain(ar('administration.items.picker.nonStock'));
    expect(text(card)).toContain(`${ar(`${P}.editor.totalQty`)}: 1,250`);
    expect(text(card)).toContain(`${ar(`${P}.lines.unit`)}: رزمة`);
    expect(SOURCE).not.toContain('ItemPicker');
    // A line's notes take what the RFQ's do, unlike a request's line.
    expect(inputWith(card, `aria-label="${ar(`${PR}.editor.lineNotes`, { n: '1' })}"`)).toContain(
      'maxLength="2000"',
    );
  });

  it('give each source its request’s number as text, a named box and a named remove', () => {
    const card = cardOf(editing(STORED), '6500000000000000000000d1');
    for (const [number, qty] of [
      ['PR-2026-000014', '1200'],
      ['PR-2026-000021', '50'],
    ] as const) {
      const named = { n: '1', number: isolatedLabel(number) };
      expect(
        inputWith(card, `aria-label="${ar(`${P}.editor.sourceQty`, named)}"`),
        number,
      ).toContain(`value="${qty}"`);
      expect(card).toContain(`aria-label="${ar(`${P}.editor.removeSource`, named)}"`);
    }
    // Left to right, in a holder that keeps the page's side: it starts where its box does.
    expect(card).toMatch(
      /<span class="basis-full [^"]*"><span dir="ltr">PR-2026-000014<\/span><\/span>/u,
    );
    // Leaving the editor would drop what was typed: no link in it, but the crumbs.
    expect(card).not.toContain('<a ');
    // A stored source shows its unit: nothing the record holds says what is left of it.
    expect(card).toContain(ar(`${PR}.editor.qtyHint`, { unit: 'رزمة' }));
  });

  it('are changed where they stand: a quantity, a note, a source and a line removed', () => {
    const state = pageState({ base: STORED });
    const from = (number: string) => ({ n: '1', number: isolatedLabel(number) });
    drawn(state);
    type(ar(`${P}.editor.sourceQty`, from('PR-2026-000021')), '7');
    type(ar(`${PR}.editor.lineNotes`, { n: '1' }), 'مقاس A3');
    const [typed] = state.form.lines;
    expect(typed?.sources.map((source) => source.qty)).toEqual(['1200', '7']);
    expect(typed?.notes).toBe('مقاس A3');
    // Drawn from the form, not from what was stored.
    const notes = `aria-label="${ar(`${PR}.editor.lineNotes`, { n: '1' })}"`;
    expect(inputWith(drawn(state), notes)).toContain('value="مقاس A3"');
    press(ar(`${P}.editor.removeSource`, from('PR-2026-000014')));
    expect(state.form.lines[0]?.sources.map((source) => source.qty)).toEqual(['7']);
    drawn(state);
    press(ar(`${PR}.editor.removeLine`, { n: '1' }));
    expect(state.form.lines).toEqual([]);
  });

  it('come from the dialog the button opens, which closes on its own word', () => {
    const state = pageState();
    const shown = () => vi.mocked(SourcingLinesDialog).mock.lastCall?.[0];
    drawn(state);
    expect(shown()?.open).toBe(false);
    press(ar(`${P}.editor.addLines`));
    drawn(state);
    expect(shown()?.open).toBe(true);
    // It is told what the form holds now, and which RFQ to leave out beside a line.
    expect(shown()?.lines).toBe(state.form.lines);
    expect(shown()?.rfqId).toBe('rfq-1');
    shown()?.onClose();
    expect(state.picking).toBe(false);
  });

  it('take what was picked in the queue, each opened line under a key of its own', () => {
    const request = queueRequest({ id: 'c-7', number: 'PR-2026-000021' });
    const form = formAfter(() =>
      vi.mocked(SourcingLinesDialog).mock.lastCall?.[0].onAdd([
        { request, line: queueLine({ lineId: 'a-7' }) },
        { request, line: queueLine({ lineId: 'a-8', itemId: 'b-8' }) },
        { request, line: queueLine({ lineId: 'a-9', itemId: 'b-9' }) },
      ]),
    );
    expect(form.lines.map((line) => [line.key, line.sources.length])).toEqual([
      ['6500000000000000000000d1', 2],
      ['6500000000000000000000d2', 1],
      ['new-1', 1],
      ['new-2', 1],
    ]);
  });

  it('say beside a source picked here what is left to buy, and that more than it was typed', () => {
    const [line, ...rest] = rfqFormFrom(DRAFT).lines;
    if (line === undefined) throw new Error('the draft has two lines');
    const typed = (qty: string): string => {
      const sources = line.sources.map((source) => ({ ...source, qty, stillToBuy: 40 }));
      const form = { ...rfqFormFrom(DRAFT), lines: [{ ...line, sources }, ...rest] };
      return cardOf(drawn(pageState({ form })), line.key);
    };
    expect(typed('40')).toContain(ar(`${P}.editor.stillToBuy`, { qty: '40', unit: 'رزمة' }));
    expect(typed('40')).not.toContain(ar(`${P}.refusals.qtyTooLarge`));
    expect(typed('41')).toContain(ar(`${P}.refusals.qtyTooLarge`));
  });

  it('come from the purchase requests, for whoever may read them; anyone else is told so', () => {
    const add = ar(`${P}.editor.addLines`);
    expect(editing()).toContain(add);
    const closed = editing(DRAFT, [VIEW, EDIT, SUPPLIER_VIEW]);
    expect(closed).toContain(ar(`${P}.editor.addNoAccess`));
    expect(closed).not.toMatch(new RegExp(`<button[^>]*>[\\s\\S]{0,400}${add}</button>`, 'u'));
    // Beside the form, never in it: the dialog's own confirm would save the RFQ.
    expect(SOURCE.indexOf('<SourcingLinesDialog')).toBeGreaterThan(SOURCE.indexOf('</Form>'));
  });

  it('stop at a hundred sources, and say why', () => {
    const sources = Array.from({ length: 100 }, (_, i) =>
      rfqSource({ prLineId: `a-${String(i)}` }),
    );
    const full = editing(rfqDraft({ ...STORED, lines: [rfqLine({ sources })] }));
    expect(full).toContain(ar(`${P}.sourcesFull`));
    expect(full).toMatch(
      new RegExp(`<button[^>]*disabled=""[^>]*>[\\s\\S]{0,400}${ar(`${P}.editor.addLines`)}`, 'u'),
    );
    expect(editing()).not.toContain(ar(`${P}.sourcesFull`));
  });

  it('say a draft with none has none', () => {
    const empty = editing(rfqDraft({ ...DRAFT, lines: [], invitedSuppliers: [] }));
    expect(empty).toContain(ar(`${P}.editor.noLines`));
    expect(empty).toContain(ar(`${P}.noSuppliers`));
  });
});

describe('the invited suppliers', () => {
  it('are chips by name and code, each with a remove that names it, then the box that adds one', () => {
    const html = editing();
    expect([...html.matchAll(/data-rfq-supplier="([^"]+)"/gu)].map((m) => m[1])).toEqual([
      '6500000000000000000000e1',
      '6500000000000000000000e2',
    ]);
    expect(html).toContain('SUP-00002');
    expect(html).toContain(`aria-label="${ar('common.remove')} — المورد الثاني"`);
    expect(html).toContain(`placeholder="${ar(`${P}.suppliers.placeholder`)}"`);
    // The supplier read opens the box; without it, a sentence.
    expect(editing(DRAFT, [VIEW, EDIT])).toContain(ar(`${P}.suppliers.noAccess`));
  });

  it('stop at twenty, and say so in the box’s place', () => {
    const invitedSuppliers = Array.from({ length: 20 }, (_, i) =>
      rfqSupplier({ supplierId: `e-${String(i)}`, code: `SUP-${String(i)}` }),
    );
    const full = editing(rfqDraft({ ...DRAFT, invitedSuppliers }));
    expect(full).toContain(ar(`${P}.suppliers.full`));
    expect(full).not.toContain(`placeholder="${ar(`${P}.suppliers.placeholder`)}"`);
    // The pick that fills the list takes its box away: the sentence takes the focus, and only then.
    expect(full).toMatch(new RegExp(`<p tabindex="-1"[^>]*>${ar(`${P}.suppliers.full`)}</p>`, 'u'));
    expect(SOURCE).toContain('filled.current = suppliers.length >= MAX_SUPPLIERS;');
    expect(SOURCE).toMatch(
      /if \(suppliersFull && filled\.current\) fullRef\.current\?\.focus\(\);\s+filled\.current = false;\s+\}, \[suppliersFull\]\);/u,
    );
  });

  it('take the one picked in the box, and lose the one whose remove was pressed', () => {
    const third = { supplierId: 'e-3', code: 'SUP-00003', name: { ar: 'الثالث', en: 'Third' } };
    const state = pageState();
    const picked = formAfter(
      () => vi.mocked(SupplierPicker).mock.lastCall?.[0].onPick(third),
      state,
    );
    expect(picked.suppliers).toEqual([...rfqFormFrom(DRAFT).suppliers, third]);
    // The box is told whom the form invites now, not whom the record does.
    drawn(state);
    expect(vi.mocked(SupplierPicker).mock.lastCall?.[0].invited).toEqual(
      picked.suppliers.map((supplier) => supplier.supplierId),
    );
    const again = rfqFormFrom(DRAFT).suppliers[0];
    if (again === undefined) throw new Error('the draft invites two');
    expect(
      formAfter(() => vi.mocked(SupplierPicker).mock.lastCall?.[0].onPick(again)).suppliers,
    ).toEqual(rfqFormFrom(DRAFT).suppliers);
    expect(SOURCE).toMatch(
      /onClick=\{\(\) =>\s+set\('suppliers', withoutSupplier\(form\.suppliers, supplier\.supplierId\)\)\s+\}/u,
    );
  });
});

describe('a refused save', () => {
  it('says each detail beside what it names, and the code’s own sentence above', () => {
    const failure = blocked([
      { field: 'lines.0.sources.0', code: 'notSourceable' },
      { field: 'lines.1.sources.0.qty', code: 'qtyTooLarge' },
    ]);
    const html = refusedWith(failure);
    const [first, second] = DRAFT.lines.map((line) => cardOf(html, line.lineId));
    expect(first).toContain(ar(`${P}.refusals.notSourceable`));
    expect(first).not.toContain(ar(`${P}.refusals.qtyTooLarge`));
    expect(second).toContain(ar(`${P}.refusals.qtyTooLarge`));
    expect(alertOf(html)).toBe(errorMessage(failure, 'ar'));
  });

  it('finds a supplier by what was sent, wherever it stands now', () => {
    const { lines, suppliers } = sentRfq(rfqFormFrom(DRAFT));
    const [first, second] = suppliers;
    if (first === undefined || second === undefined) throw new Error('the draft invites two');
    const html = refusedWith(
      blocked(
        [{ field: 'supplierIds.0', code: 'inactive' }],
        ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE,
      ),
      { sent: { lines, suppliers: [second, first] } },
    );
    const chip = (id: string): string =>
      new RegExp(`<li data-rfq-supplier="${id}" class="([^"]*)"`, 'u').exec(html)?.[1] ?? '';
    expect(chip(second.supplierId)).toContain('border-red-300');
    expect(chip(first.supplierId)).toContain('border-brand-200');
  });

  it('finds a line by what was sent, wherever it stands now', () => {
    const [first, second] = sentRfq(rfqFormFrom(DRAFT)).lines;
    if (first === undefined || second === undefined) throw new Error('the draft has two lines');
    const suppliers = rfqFormFrom(DRAFT).suppliers;
    const mixed = blocked([{ field: 'lines.0.sources', code: 'mixedItems' }]);
    // Sent in the other order: index 0 was the form's second line.
    const swapped = refusedWith(mixed, { sent: { lines: [second, first], suppliers } });
    expect(cardOf(swapped, second.key)).toContain(ar(`${P}.refusals.mixedItems`));
    expect(cardOf(swapped, first.key)).not.toContain(ar(`${P}.refusals.mixedItems`));
  });

  it('says nothing more of a line removed since: its number is the next line’s now', () => {
    const inactive = ar(`${P}.refusals.itemInactive`);
    const refused = (...lines: number[]): PageState =>
      pageState({
        failure: blocked(
          lines.map((line) => ({ field: `lines.${String(line)}.itemId`, code: 'inactive' })),
          ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE,
        ),
        sent: sentRfq(rfqFormFrom(DRAFT)),
      });
    const removeFirst = (state: PageState): string => {
      expect(alertOf(drawn(state))).toBe(errorMessage(state.failure, 'ar'));
      press(ar(`${PR}.editor.removeLine`, { n: '1' }));
      return drawn(state);
    };
    // The one refused is gone: nothing is left to say, and no other line is blamed.
    const answered = removeFirst(refused(0));
    expect(alertOf(answered)).toBeNull();
    expect(answered).not.toContain(inactive);
    // Another one is refused too: it says so itself, under the number it has now.
    const both = removeFirst(refused(0, 1));
    expect(alertOf(both)).toBe(
      errorMessage(blocked([], ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE), 'ar'),
    );
    expect(both.split(inactive)).toHaveLength(2);
    expect(cardOf(both, DRAFT.lines[1]?.lineId ?? '')).toContain(inactive);
  });

  it('says nothing more of a supplier taken off since, nor asks for them to be', () => {
    const state = pageState({
      failure: blocked(
        [{ field: 'supplierIds.0', code: 'inactive' }],
        ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE,
      ),
      sent: sentRfq(rfqFormFrom(DRAFT)),
    });
    expect(alertOf(drawn(state))).not.toBeNull();
    state.form = { ...state.form, suppliers: state.form.suppliers.slice(1) };
    expect(alertOf(drawn(state))).toBeNull();
  });

  it('says a quantity is too large only while the box holds the one that was refused', () => {
    const tooLarge = ar(`${P}.refusals.qtyTooLarge`);
    const state = pageState({
      failure: blocked([{ field: 'lines.0.sources.0.qty', code: 'qtyTooLarge' }]),
      sent: sentRfq(rfqFormFrom(DRAFT)),
    });
    const box = ar(`${P}.editor.sourceQty`, { n: '1', number: isolatedLabel('PR-2026-000014') });
    const card = (qty: string): string => {
      drawn(state);
      type(box, qty);
      return cardOf(drawn(state), DRAFT.lines[0]?.lineId ?? '');
    };
    expect(cardOf(drawn(state), DRAFT.lines[0]?.lineId ?? '')).toContain(tooLarge);
    expect(card('7')).not.toContain(tooLarge);
    expect(alertOf(drawn(state))).toBeNull();
    expect(card('10')).toContain(tooLarge);
  });

  it('turns a retired supplier’s chip red and names it under the chips', () => {
    const html = refusedWith(
      blocked(
        [{ field: 'supplierIds.1', code: 'inactive' }],
        ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE,
      ),
    );
    const chip = (id: string): string =>
      new RegExp(`<li data-rfq-supplier="${id}" class="([^"]*)"`, 'u').exec(html)?.[1] ?? '';
    expect(chip('6500000000000000000000e2')).toContain('border-red-300');
    expect(chip('6500000000000000000000e1')).toContain('border-brand-200');
    expect(html).toContain(
      ar(`${P}.refusals.supplierInactive`, { name: isolatedLabel('المورد الثاني') }),
    );
  });
});

const update = vi.mocked(rfqsApi.updateRfq);
const reread = vi.mocked(rfqsApi.getRfq);
const said = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');

describe('a save', () => {
  /** The page drawn over `form`, saved, and answered with `answer`. */
  const saved = async (
    form: RfqForm,
    answer: AdministrationRfqDetailDto | undefined,
  ): Promise<void> => {
    update.mockReset().mockResolvedValue(answer);
    said.mockClear();
    page.navigate.mockClear();
    drawn(pageState({ form }));
    page.submit?.();
    await vi.waitFor(() => expect(page.navigate).toHaveBeenCalledTimes(1));
  };
  const typed = { ...rfqFormFrom(DRAFT), subject: 'ورق وأقلام' };

  it('sends what changed with the version it opened at, says so, and opens the record', async () => {
    await saved(typed, DRAFT);
    expect(update).toHaveBeenCalledWith('rfq-1', { subject: 'ورق وأقلام', version: 3 });
    expect(said.mock.calls).toEqual([[ar(`${P}.updated`)]]);
    expect(page.navigate).toHaveBeenCalledWith('/administration/rfqs/rfq-1');
  });

  it('keeps what it sent beside its refusal, and drops both words on the next press', async () => {
    const state = pageState({ form: typed });
    const failure = blocked([{ field: 'lines.1.sources.0', code: 'notSourceable' }]);
    update.mockReset().mockRejectedValue(failure);
    reread.mockReset().mockResolvedValue(DRAFT);
    drawn(state);
    page.submit?.();
    await vi.waitFor(() => expect(state.failure).toBe(failure));
    // Only a moved version asks for the RFQ again.
    expect(reread).not.toHaveBeenCalled();
    // The press is at the form's foot, the alert at its head: each new refusal is brought into view.
    expect(SOURCE).toMatch(
      /if \(failure !== null\) alertRef\.current\?\.scrollIntoView\?\.\(\{ block: 'nearest' \}\);\s+\}, \[failure\]\);/u,
    );
    expect(SOURCE).toContain('ref={alertRef}');
    expect(state.sent).toEqual(sentRfq(typed));
    expect(cardOf(drawn(state), DRAFT.lines[1]?.lineId ?? '')).toContain(
      ar(`${P}.refusals.notSourceable`),
    );
    update.mockReturnValue(new Promise(() => undefined));
    page.submit?.();
    expect(state.failure).toBeNull();
  });

  it('is left for the record by «إلغاء»', () => {
    page.navigate.mockClear();
    drawn(pageState());
    press(ar('common.cancel'));
    expect(page.navigate).toHaveBeenCalledWith('/administration/rfqs/rfq-1');
  });

  it('sends nothing while a quantity is empty or no whole number, though Save is enabled', async () => {
    update.mockReset().mockResolvedValue(DRAFT);
    for (const qty of ['', '0']) {
      const lines = typed.lines.map((line, at) =>
        at === 1 ? { ...line, sources: line.sources.map((source) => ({ ...source, qty })) } : line,
      );
      drawn(pageState({ form: { ...typed, lines } }));
      page.submit?.();
      // A save that did leave would reach the API a turn later.
      await new Promise((settled) => setTimeout(settled, 0));
      expect(update, `«${qty}»`).not.toHaveBeenCalled();
    }
    // Each is marked where it stands, by the one key its box and the list of what is missing share.
    expect(SOURCE).toContain('missing={required.isMissing(`qty-${source.prLineId}`)}');
  });

  it('says, answered with no body, that the RFQ is out of reach now, and does not open it', async () => {
    await saved(typed, undefined);
    expect(said.mock.calls).toEqual([[ar(`${P}.updated`), ar(`${P}.outcomes.gone`)]]);
    expect(page.navigate).toHaveBeenCalledWith('/administration');
  });
});

const stale = new ApiError(ErrorCodes.STALE_DOCUMENT, 'moved', 409);
/** An answer the case gives when it wants to. */
const waiting = <T,>() => {
  const at = {} as { resolve: (value: T) => void; reject: (reason: unknown) => void };
  const promise = new Promise<T>((resolve, reject) => Object.assign(at, { resolve, reject }));
  return { promise, ...at };
};

describe('a save, its press and its page', () => {
  const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
  /** Lets every answer already given reach the page. */
  const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
  const toastOf = (title: 'notDoneTitle' | 'unconfirmedTitle'): string =>
    ar(`${PR}.refusals.${title}`, { act: ar(`${P}.editor.editTitle`) });
  /** A draft has no number: its subject names it. */
  const NAMED = `${isolatedLabel(DRAFT.subject ?? '')}: `;
  const crashed = new ApiError(ErrorCodes.INTERNAL, 'x', 500);
  beforeEach(() => {
    for (const mock of [update, reread]) mock.mockReset();
    for (const mock of [said, failed, page.navigate]) mock.mockClear();
  });

  it('sends one alone of two presses, however soon the second comes', async () => {
    const saving = waiting<AdministrationRfqDetailDto | undefined>();
    update.mockReturnValue(saving.promise);
    drawn(pageState());
    // Both of the same drawing: the button is not drawn as busy yet.
    page.submit?.();
    page.submit?.();
    await settled();
    page.submit?.();
    saving.resolve(DRAFT);
    await settled();
    // Taken, the page is on its way out: a press before it is gone would be judged by an old version.
    page.submit?.();
    await settled();
    expect(update).toHaveBeenCalledOnce();
    expect(page.navigate).toHaveBeenCalledOnce();
    // Drawn again, the button waits by itself.
    expect(SOURCE).toContain('loading={update.isPending || rereading}');
  });

  it('taken after the reader left says so, and takes them nowhere', async () => {
    for (const [answer, words] of [
      [DRAFT, [ar(`${P}.updated`)]],
      // Out of their reach by then, they are told: the home is not where they were going either.
      [undefined, [ar(`${P}.updated`), ar(`${P}.outcomes.gone`)]],
    ] as const) {
      const saving = waiting<AdministrationRfqDetailDto | undefined>();
      update.mockReturnValue(saving.promise);
      said.mockClear();
      page.here.current = true;
      drawn(pageState());
      page.submit?.();
      page.here.current = false;
      saving.resolve(answer);
      await settled();
      expect(said.mock.calls).toEqual([words]);
    }
    expect(page.navigate).not.toHaveBeenCalled();
    expect(failed).not.toHaveBeenCalled();
  });

  it('refused or unanswered after they left is said by its name with why, and put on no page', async () => {
    // Its second line is of another request than its first.
    const base = rfqDraft({
      ...DRAFT,
      lines: DRAFT.lines.map((line, at) =>
        at === 0
          ? line
          : {
              ...line,
              sources: line.sources.map((source) => ({
                ...source,
                purchaseRequestNumber: 'PR-2026-000021',
              })),
            },
      ),
    });
    const stored = rfqFormFrom(base);
    // The first line and the first supplier are taken off, so the server's first are the draft's second.
    const form = {
      ...stored,
      lines: stored.lines.slice(1),
      suppliers: stored.suppliers.slice(1),
    };
    const item = isolatedLabel('أقلام جاف');
    const number = isolatedLabel('PR-2026-000021');
    const word = (key: string, params?: Record<string, string>): string =>
      ar(`${P}.refusals.${key}`, params);
    const refusal = blocked([{ field: 'lines.0.sources.0', code: 'notSourceable' }]);
    const notSourceable = word('onSource', { item, number, words: word('notSourceable') });
    for (const [opened, error, title, words] of [
      // Nothing it sent can be seen any more, so each is said by its name.
      [
        base,
        blocked(
          [
            { field: 'supplierIds.0', code: 'inactive' },
            { field: 'lines.0.itemId', code: 'inactive' },
          ],
          ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE,
        ),
        'notDoneTitle',
        [
          `${NAMED}${word('supplierInactive', { name: isolatedLabel('المورد الثاني') })}`,
          word('onItem', { item, words: word('itemInactive') }),
        ].join(' '),
      ],
      [base, refusal, 'notDoneTitle', `${NAMED}${notSourceable}`],
      // Nothing names a draft of no subject.
      [{ ...base, subject: null }, refusal, 'notDoneTitle', notSourceable],
      [base, crashed, 'unconfirmedTitle', `${NAMED}${ar(`${PR}.refusals.unconfirmed`)}`],
    ] as const) {
      const saving = waiting<AdministrationRfqDetailDto | undefined>();
      update.mockReturnValue(saving.promise);
      failed.mockClear();
      page.here.current = true;
      const held = pageState({ base: opened, form });
      drawn(held);
      page.submit?.();
      page.here.current = false;
      const left = { ...held };
      saving.reject(error);
      await settled();
      expect(failed).toHaveBeenCalledExactlyOnceWith(toastOf(title), words);
      expect(held).toEqual(left);
    }
    expect(page.navigate).not.toHaveBeenCalled();
    expect(reread).not.toHaveBeenCalled();
  });

  it('refused as stale to a reader who left is said once, and the RFQ is not read for them', async () => {
    const moved = [toastOf('notDoneTitle'), `${NAMED}${ar(`${PR}.refusals.movedBefore`)}`] as const;
    const saving = waiting<AdministrationRfqDetailDto | undefined>();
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
      const reading = waiting<AdministrationRfqDetailDto>();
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
    const saving = waiting<AdministrationRfqDetailDto | undefined>();
    update.mockReturnValue(saving.promise);
    drawn(state);
    page.submit?.();
    page.here.current = false;
    saving.reject(stale);
    await settled();
    expect(failed).toHaveBeenCalledExactlyOnceWith(
      toastOf('unconfirmedTitle'),
      `${NAMED}${ar(`${PR}.refusals.unconfirmed`)}`,
    );
  });
});

describe('a stale save', () => {
  /** The draft as another buyer left it: a line, a supplier and the notes of their own. */
  const THEIRS = rfqDraft({
    ...DRAFT,
    version: 4,
    notes: 'ملاحظة غيري',
    lines: [
      ...DRAFT.lines,
      rfqLine({ lineId: 'd-3', itemId: 'b-3', sources: [rfqSource({ prLineId: 'a-3', qty: 7 })] }),
    ],
    invitedSuppliers: [...DRAFT.invitedSuppliers, rfqSupplier({ supplierId: 'e-3' })],
  });
  const [A1, A2] = DRAFT.lines.map((line) => line.sources[0]?.prLineId);
  const [E1, E2] = DRAFT.invitedSuppliers.map((supplier) => supplier.supplierId);
  const sourcesOf = (form: RfqForm): string[] =>
    form.lines.flatMap((line) => line.sources.map((source) => source.prLineId));
  const suppliersOf = (form: RfqForm): string[] => form.suppliers.map((one) => one.supplierId);
  /** The page once this reader has changed the subject, invited a supplier and added a line. */
  const changedHere = (): PageState => {
    const state = pageState();
    drawn(state);
    type('rfq-subject', 'ورق وأقلام');
    vi.mocked(SupplierPicker).mock.lastCall?.[0].onPick({
      supplierId: 'e-4',
      code: 'SUP-00004',
      name: { ar: 'الرابع', en: 'Fourth' },
    });
    vi.mocked(SourcingLinesDialog).mock.lastCall?.[0].onAdd([
      { request: queueRequest(), line: queueLine({ lineId: 'a-4', itemId: 'b-4' }) },
    ]);
    drawn(state);
    return state;
  };
  beforeEach(() => {
    update.mockReset().mockRejectedValue(stale);
    reread.mockReset().mockResolvedValue(THEIRS);
    page.navigate.mockClear();
  });

  it('puts both sides’ changes on the page, and the next Save carries them at the new version', async () => {
    const state = changedHere();
    page.submit?.();
    await vi.waitFor(() => expect(state.failure).toBe(stale));
    expect(update).toHaveBeenLastCalledWith('rfq-1', expect.objectContaining({ version: 3 }));
    expect(state.form.subject).toBe('ورق وأقلام');
    expect(state.form.notes).toBe('ملاحظة غيري');
    expect(sourcesOf(state.form)).toEqual([A1, A2, 'a-3', 'a-4']);
    expect(suppliersOf(state.form)).toEqual([E1, E2, 'e-3', 'e-4']);
    const html = drawn(state);
    expect(alertOf(html)).toBe(ar(`${P}.editor.stale`));
    expect(html).not.toContain(`>${ar('common.retry')}</button>`);

    update.mockResolvedValue(THEIRS);
    page.submit?.();
    await vi.waitFor(() => expect(page.navigate).toHaveBeenCalledTimes(1));
    const [, body] = update.mock.lastCall ?? [];
    expect(body).toMatchObject({
      version: 4,
      subject: 'ورق وأقلام',
      supplierIds: [E1, E2, 'e-3', 'e-4'],
    });
    expect(body?.lines?.flatMap((line) => line.sources.map((one) => one.prLineId))).toEqual([
      A1,
      A2,
      'a-3',
      'a-4',
    ]);
    // The other buyer's notes were never this reader's change.
    expect(body).not.toHaveProperty('notes');
  });

  it('keeps what was typed while the save, then the re-read, was out', async () => {
    const saving = waiting<AdministrationRfqDetailDto>();
    const reading = waiting<AdministrationRfqDetailDto>();
    update.mockReturnValue(saving.promise);
    reread.mockReturnValue(reading.promise);
    const state = changedHere();
    page.submit?.();
    type('rfq-notes', 'التسليم بالمقر');
    saving.reject(stale);
    await vi.waitFor(() => expect(reread).toHaveBeenCalledWith('rfq-1'));
    // Nothing is said, and Save waits, until the re-read answers.
    expect(state).toMatchObject({ failure: null, rereading: true });
    type('rfq-subject', 'ورق');
    reading.resolve(THEIRS);
    await vi.waitFor(() => expect(state.failure).toBe(stale));
    expect(state.rereading).toBe(false);
    expect(state.form).toMatchObject({ subject: 'ورق', notes: 'التسليم بالمقر' });
    expect(sourcesOf(state.form)).toEqual([A1, A2, 'a-3', 'a-4']);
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
    const reading = waiting<AdministrationRfqDetailDto>();
    reread.mockReset().mockReturnValue(reading.promise);
    press(ar('common.retry'));
    type('rfq-notes', 'التسليم بالمقر');
    reading.resolve(THEIRS);
    await vi.waitFor(() => expect(state.base.version).toBe(4));
    expect(state.form.notes).toBe('التسليم بالمقر');
    expect(suppliersOf(state.form)).toEqual([E1, E2, 'e-3', 'e-4']);
    expect(alertOf(drawn(state))).toBe(ar(`${P}.editor.stale`));
  });

  it('takes its retry back once a later save is refused for another reason', async () => {
    const refused = blocked([{ field: 'lines.0.itemId', code: 'inactive' }]);
    const state = pageState({ failure: stale, rereadFailed: true });
    expect(drawn(state)).toContain(`>${ar('common.retry')}</button>`);
    // One read at a time: it waits while its own is out.
    const waits = () => page.buttons.find((props) => named(props, ar('common.retry')))?.loading;
    expect(waits()).toBe(false);
    drawn({ ...state, rereading: true });
    expect(waits()).toBe(true);
    // And so does Save, which would be judged against the version just refused.
    expect(page.buttons.find((props) => props.type === 'submit')?.loading).toBe(true);
    expect(SOURCE).toContain('loading={update.isPending || rereading}');
    drawn(state);
    update.mockRejectedValue(refused);
    page.submit?.();
    await vi.waitFor(() => expect(state.failure).toBe(refused));
    expect(drawn(state)).not.toContain(`>${ar('common.retry')}</button>`);
  });

  it('is not sent again past twenty suppliers: it says how many to take off, then saves', async () => {
    const invited = (from: number, to: number) =>
      Array.from({ length: to - from }, (_, i) =>
        rfqSupplier({ supplierId: `s-${String(from + i)}`, code: `SUP-${String(from + i)}` }),
      );
    // Eighteen when this reader opened it; the other buyer invited two more, and this one a third.
    const eighteen = rfqDraft({ ...DRAFT, invitedSuppliers: invited(0, 18) });
    const [mine] = invited(20, 21);
    if (mine === undefined) throw new Error('one is invited here');
    const state = pageState({ base: eighteen });
    state.form = { ...state.form, suppliers: [...state.form.suppliers, mine] };
    reread.mockResolvedValue(
      rfqDraft({ ...eighteen, version: 4, invitedSuppliers: invited(0, 20) }),
    );
    drawn(state);
    page.submit?.();
    await vi.waitFor(() => expect(state.failure).toBe(stale));
    expect(state.form.suppliers).toHaveLength(21);
    const over = ar(`${P}.editor.suppliersOver`, { over: '1' });
    const html = drawn(state);
    expect(html).toMatch(new RegExp(`<p tabindex="-1"[^>]*>${over}</p>`, 'u'));
    // In place of the sentence that says the list is full, and of the box that adds to it.
    expect(html).not.toContain(`>${ar(`${P}.suppliers.full`)}</p>`);
    expect(html).not.toContain(`placeholder="${ar(`${P}.suppliers.placeholder`)}"`);

    update.mockReset().mockResolvedValue(THEIRS);
    page.submit?.();
    await new Promise((settled) => setTimeout(settled, 0));
    expect(update).not.toHaveBeenCalled();
    state.form = { ...state.form, suppliers: state.form.suppliers.slice(1) };
    expect(drawn(state)).not.toContain(over);
    page.submit?.();
    await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(1));
  });

  it('is not sent past a hundred purchase request lines either', async () => {
    const sources = Array.from({ length: 120 }, (_, i) =>
      rfqSource({ prLineId: `p-${String(i)}` }),
    );
    const state = pageState({ base: rfqDraft({ ...DRAFT, lines: [rfqLine({ sources })] }) });
    const html = drawn(state);
    expect(html).toMatch(
      new RegExp(`<p tabindex="-1"[^>]*>${ar(`${P}.editor.sourcesOver`, { over: '20' })}</p>`, 'u'),
    );
    expect(html).not.toContain(`>${ar(`${P}.sourcesFull`)}</p>`);
    page.submit?.();
    await new Promise((settled) => setTimeout(settled, 0));
    expect(update).not.toHaveBeenCalled();
    // The press is at the form's foot: it sends the focus to what stopped it, the first of the two.
    expect(SOURCE).toContain(
      '(over.sources > 0 ? sourcesOverRef : suppliersOverRef).current?.focus();',
    );
    expect(SOURCE).toMatch(/ref=\{sourcesOverRef\}[^>]*>\s+\{t\(`\$\{P\}\.editor\.sourcesOver`/u);
    expect(SOURCE).toMatch(
      /ref=\{suppliersOverRef\}[^>]*>\s+\{t\(`\$\{P\}\.editor\.suppliersOver`/u,
    );
  });
});
