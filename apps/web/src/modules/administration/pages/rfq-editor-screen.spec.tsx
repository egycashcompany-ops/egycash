// An RFQ draft's editor, proven against what it renders (P3 plan §9.4): a page titled for an edit
// under the module and the register; the subject, the response time on Cairo's clock and the notes;
// each line with its item as text, its total and one box a source; the invited suppliers as chips
// and the box that adds one; a hundred sources and twenty suppliers at most, said; no form where the
// server offers no edit; Save enabled, a refusal beside what it names, a stale save rebased, a
// half-typed time never saved as none, and what a save says once it lands.
//
// The suite runs in node with no DOM, so nothing can be pressed: for the refused states React's
// `useState` is replaced by one that starts the first state seeded for a given starting value at
// that value, as the purchase-request editor's spec does. The form, the supplier box and the lines'
// dialog are watched, so that what each is handed can be run as the press would run it; what the
// other boxes and buttons call is pinned on the source, over the pure functions rfq-form.spec.ts
// proves.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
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
    /** What a press hands the state, for a state a case watches: nothing is drawn again here. */
    set?: (change: unknown) => void;
  }[],
}));
const page = vi.hoisted(() => ({ submit: null as (() => void) | null, navigate: vi.fn() }));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    useState: (initial: unknown) => {
      const at = seeds.list.findIndex((seed) => seed.when(initial));
      if (at === -1) return actual.useState(initial);
      const [seed] = seeds.list.splice(at, 1);
      const [value, set] = actual.useState(seed?.value);
      return [value, seed?.set ?? set];
    },
  };
});
vi.mock('../../../shared/ui/form', async (importOriginal) => {
  const actual = await importOriginal<typeof FormModule>();
  return {
    ...actual,
    Form: (props: Parameters<typeof actual.Form>[0]) => {
      page.submit = props.onSubmit;
      return actual.Form(props);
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

const isSent = (initial: unknown): boolean =>
  typeof initial === 'function' && String(initial).includes('suppliers: []');

const isForm = (initial: unknown): boolean =>
  typeof initial === 'function' && /rfqFormFrom\)?\(opened\)/u.test(String(initial));

/** What a press on the page makes of the form: each change it hands the form's state, applied. */
const formAfter = (press: () => void, opened: RfqForm = rfqFormFrom(DRAFT)): RfqForm => {
  let form = opened;
  seeds.list = [
    {
      when: isForm,
      value: opened,
      set: (change) => {
        form = typeof change === 'function' ? (change as (prev: RfqForm) => RfqForm)(form) : form;
      },
    },
  ];
  editing();
  press();
  return form;
};

/** The page after a refused save of `sent`, or of the form as it opened. */
const refusedWith = (
  failure: ApiError,
  {
    sent = sentRfq(rfqFormFrom(DRAFT)),
    rereadFailed = false,
  }: { sent?: SentRfq; rereadFailed?: boolean } = {},
): string => {
  seeds.list = [
    { when: (initial) => initial === null, value: failure },
    { when: (initial) => initial === false, value: rereadFailed },
    { when: isSent, value: sent },
  ];
  return editing();
};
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
    // `rereadFailed` and `rereading` start false before it.
    const none = { when: (initial: unknown) => initial === false, value: false };
    seeds.list = [none, none, { when: (initial) => initial === false, value: true }];
    expect(editing()).toContain(ar(`${P}.editor.halfTyped`));
  });

  it('take a half-typed time’s words off once the box is whole or empty, with no change to hear of', () => {
    // Emptying a half-typed box leaves its value '', as it was: no change event comes of it.
    expect(SOURCE).toMatch(
      /const clearHalfTyped = \(box: HTMLInputElement\): void => \{\s+if \(!dueHalfTyped\(box\)\) setHalfTyped\(false\);/u,
    );
    expect(SOURCE).toContain('onKeyUp={(e) => clearHalfTyped(e.currentTarget)}');
    expect(SOURCE).toContain('onBlur={(e) => clearHalfTyped(e.currentTarget)}');
    expect(SOURCE).toMatch(
      /onChange=\{\(e\) => \{\s+setHalfTyped\(false\);\s+set\('responseDueAt', e\.target\.value\);/u,
    );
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
    // Leaving the editor would drop what was typed: no link in it, but the crumbs.
    expect(card).not.toContain('<a ');
    // A stored source shows its unit: nothing the record holds says what is left of it.
    expect(card).toContain(ar(`${PR}.editor.qtyHint`, { unit: 'رزمة' }));
  });

  it('are changed where they stand: a quantity, a note, a source and a line removed', () => {
    expect(SOURCE).toMatch(
      /const qty = e\.target\.value;\s+setLines\(\(lines\) => withQty\(lines, line\.key, source\.prLineId, qty\)\);/u,
    );
    expect(SOURCE).toMatch(
      /const notes = e\.target\.value;\s+setLines\(\(lines\) => withNotes\(lines, line\.key, notes\)\);/u,
    );
    expect(SOURCE).toContain(
      'onClick={() => setLines((lines) => withoutSource(lines, line.key, source.prLineId))}',
    );
    expect(SOURCE).toContain('onClick={() => setLines((lines) => withoutLine(lines, line.key))}');
    expect(SOURCE).toContain('setForm((prev) => ({ ...prev, lines: change(prev.lines) }));');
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
      seeds.list = [
        { when: isForm, value: { ...rfqFormFrom(DRAFT), lines: [{ ...line, sources }, ...rest] } },
      ];
      return cardOf(editing(), line.key);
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
    const picked = formAfter(() => vi.mocked(SupplierPicker).mock.lastCall?.[0].onPick(third));
    expect(picked.suppliers).toEqual([...rfqFormFrom(DRAFT).suppliers, third]);
    const again = rfqFormFrom(DRAFT).suppliers[0];
    if (again === undefined) throw new Error('the draft invites two');
    expect(
      formAfter(() => vi.mocked(SupplierPicker).mock.lastCall?.[0].onPick(again)).suppliers,
    ).toEqual(rfqFormFrom(DRAFT).suppliers);
    expect(SOURCE).toContain(
      "set('suppliers', withoutSupplier(form.suppliers, supplier.supplierId))",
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

  it('finds a line by what was sent, wherever it stands now, and says one removed since in the alert', () => {
    const [first, second] = sentRfq(rfqFormFrom(DRAFT)).lines;
    if (first === undefined || second === undefined) throw new Error('the draft has two lines');
    const suppliers = rfqFormFrom(DRAFT).suppliers;
    const mixed = blocked([{ field: 'lines.0.sources', code: 'mixedItems' }]);
    // Sent in the other order: index 0 was the form's second line.
    const swapped = refusedWith(mixed, { sent: { lines: [second, first], suppliers } });
    expect(cardOf(swapped, second.key)).toContain(ar(`${P}.refusals.mixedItems`));
    expect(cardOf(swapped, first.key)).not.toContain(ar(`${P}.refusals.mixedItems`));
    const gone = refusedWith(mixed, {
      sent: { lines: [{ key: 'gone', sources: ['x'] }, first, second], suppliers },
    });
    expect(alertOf(gone)).toBe(
      ar(`${PR}.refusals.onLine`, { n: '1', words: ar(`${P}.refusals.mixedItems`) }),
    );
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

  it('says a stale save rebased the form only once it did, and offers a failed re-read again', () => {
    const stale = new ApiError(ErrorCodes.STALE_DOCUMENT, 'moved', 409);
    const rebased = refusedWith(stale);
    expect(alertOf(rebased)).toBe(ar(`${P}.editor.stale`));
    expect(rebased).not.toContain(`>${ar('common.retry')}</button>`);
    const unread = refusedWith(stale, { rereadFailed: true });
    expect(alertOf(unread)).toBe(ar(`${P}.editor.staleUnread`));
    expect(unread).toContain(`>${ar('common.retry')}</button>`);
    expect(SOURCE).toContain('if (isStaleRefusal(error)) await rebase(base, form);');
    expect(SOURCE).toContain('onClick={() => void rebase(base, form)}');
  });
});

describe('a save', () => {
  const update = vi.mocked(rfqsApi.updateRfq);
  const said = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
  /** The page drawn over `form`, saved, and answered with `answer`. */
  const saved = async (
    form: RfqForm,
    answer: AdministrationRfqDetailDto | undefined,
  ): Promise<void> => {
    update.mockReset().mockResolvedValue(answer);
    said.mockClear();
    page.navigate.mockClear();
    seeds.list = [{ when: isForm, value: form }];
    editing();
    page.submit?.();
    await vi.waitFor(() => expect(page.navigate).toHaveBeenCalledTimes(1));
  };
  const typed = { ...rfqFormFrom(DRAFT), subject: 'ورق وأقلام' };

  it('sends what changed with the version it opened at, says so, and opens the record', async () => {
    await saved(typed, DRAFT);
    expect(update).toHaveBeenCalledWith('rfq-1', { subject: 'ورق وأقلام', version: 3 });
    expect(said.mock.calls).toEqual([[ar(`${P}.updated`)]]);
    expect(page.navigate).toHaveBeenCalledWith('/administration/rfqs/rfq-1');
    // A stale save rebased on another version sends that one.
    expect(SOURCE).toContain('body: { ...rfqChanges(form, base), version: base.version },');
    // What the press sent is kept: its refusal names a line, a source or a supplier by index.
    expect(SOURCE).toMatch(/setSent\(sentRfq\(form\)\);\s+try \{/u);
  });

  it('sends nothing while a quantity is empty or no whole number, though Save is enabled', async () => {
    update.mockReset().mockResolvedValue(DRAFT);
    for (const qty of ['', '0']) {
      const lines = typed.lines.map((line, at) =>
        at === 1 ? { ...line, sources: line.sources.map((source) => ({ ...source, qty })) } : line,
      );
      seeds.list = [{ when: isForm, value: { ...typed, lines } }];
      editing();
      page.submit?.();
      // A save that did leave would reach the API a turn later.
      await new Promise((settled) => setTimeout(settled, 0));
      expect(update, `«${qty}»`).not.toHaveBeenCalled();
    }
  });

  it('says, answered with no body, that the RFQ is out of reach now, and does not open it', async () => {
    await saved(typed, undefined);
    expect(said.mock.calls).toEqual([[ar(`${P}.updated`), ar(`${P}.outcomes.gone`)]]);
    expect(page.navigate).toHaveBeenCalledWith('/administration');
  });
});
