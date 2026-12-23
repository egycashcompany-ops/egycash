// A quotation's editor, proven against what it renders (P3 plan §9.4; P3.W2): one form for a new quotation
// and a stored one, and none where the server offers neither; the figures summed as they are typed, the
// difference said and never sent; the file uploaded once, then named by the recording; what an edit
// changed sent with the version it was judged by; a refusal beside what it names until the reader has
// answered it; a save that no answer came to, or that met a newer quotation, never losing what was typed;
// and a file's replacement judged by the version the form stands on.
//
// The suite runs in node with no DOM, so nothing is pressed in a page. The states of the page's own
// components are kept in `page.held` from one drawing to the next, each known by the component that asks
// for it, which the call's own stack names; and the form, its boxes and buttons, the picker and the file's
// dialog are watched. So a case runs what a press would run, and draws the page again over what it left.
// Only what needs a real element is pinned on the source: where the focus goes, and what is scrolled to.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type * as ButtonModule from '../../../shared/ui/Button';
import type * as FormModule from '../../../shared/ui/form';
import {
  ADMINISTRATION_QUOTATION_FILE_MIMES,
  ErrorCodes,
  type AdministrationQuotationDto,
  type AdministrationRfqDetailDto,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatMoney, formatNumber } from '../../../shared/lib/format';
import { toast } from '../../../shared/ui/toast/toast-store';
import { rfqKey, rfqQuotationsKey } from '../api/administration-keys';
import * as rfqsApi from '../api/rfqs-api';
import { ModuleFileViewer } from '../components/ModuleFileViewer';
import { isolatedLabel } from '../components/PurchaseRequestAttachments';
import { ReplaceQuotationFileDialog } from '../components/ReplaceQuotationFileDialog';
import { act } from '../purchase-request-fixtures';
import {
  quotation,
  quotationFile,
  quotationLine,
  quotationSupplier,
  rfqDetail,
  secondSupplier,
} from '../rfq-fixtures';
import { ar, renderScreen, text } from '../screen-fixtures';
import { QuotationEditorPage } from './QuotationEditorPage';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});
/** What a box or a button of the page was drawn with. */
type Drawn = Record<string, unknown>;
const page = vi.hoisted(() => ({
  navigate: vi.fn(),
  held: {} as Record<string, unknown[]>,
  asked: {} as Record<string, number>,
  submit: null as (() => void) | null,
  boxes: [] as Drawn[],
  buttons: [] as Drawn[],
  picker: null as Drawn | null,
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  const KEPT = ['EditorRoute', 'EditorForm', 'useRequiredFields'];
  return {
    ...actual,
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
// An amount's box hands over what was typed, and not the event: its caret needs a real element.
vi.mock('../../../shared/ui/MoneyInput', async () => {
  const { createElement } = await vi.importActual<typeof ReactModule>('react');
  return {
    MoneyInput: ({
      value,
      onChange,
      ...props
    }: {
      value: string;
      onChange: (v: string) => void;
    }) => {
      page.boxes.push({
        ...props,
        onChange: (event: { target: { value: string } }) => onChange(event.target.value),
      });
      return createElement('input', { ...props, value, readOnly: true });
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
vi.mock('../../../shared/ui/FileUpload', async () => {
  const { createElement } = await vi.importActual<typeof ReactModule>('react');
  return {
    FileUpload: (props: Drawn) => {
      page.picker = props;
      return createElement('div', { 'data-picker': '' });
    },
  };
});
vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useNavigate: () => page.navigate,
}));
vi.mock('../components/ReplaceQuotationFileDialog', async (importOriginal) => {
  const actual = await importOriginal<{ ReplaceQuotationFileDialog: (props: never) => unknown }>();
  return { ...actual, ReplaceQuotationFileDialog: vi.fn(actual.ReplaceQuotationFileDialog) };
});
vi.mock('../components/ModuleFileViewer', async (importOriginal) => {
  const actual = await importOriginal<{ ModuleFileViewer: (props: never) => unknown }>();
  return { ...actual, ModuleFileViewer: vi.fn(actual.ModuleFileViewer) };
});
vi.mock('../api/rfqs-api', async (importOriginal) => ({
  ...(await importOriginal<typeof rfqsApi>()),
  listQuotations: vi.fn(),
  uploadQuotationFile: vi.fn(),
  recordQuotation: vi.fn(),
  updateQuotation: vi.fn(),
}));

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'QuotationEditorPage.tsx'), 'utf8');

const R = 'administration.rfqs';
const P = `${R}.quotations`;
const VIEW = 'administrationRfq.view';
const EDIT = 'administrationRfq.edit';
const [FIRST, SECOND] = ['6500000000000000000000d1', '6500000000000000000000d2'] as const;

const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
const upload = vi.mocked(rfqsApi.uploadQuotationFile);
const record = vi.mocked(rfqsApi.recordQuotation);
const update = vi.mocked(rfqsApi.updateQuotation);
const list = vi.mocked(rfqsApi.listQuotations);
const dialog = vi.mocked(ReplaceQuotationFileDialog);

beforeEach(() => {
  page.held = {};
  vi.resetAllMocks();
  success.mockImplementation(() => 'toast');
});

const OPEN = rfqDetail({ availableActions: [act('recordQuotation', EDIT)] });
const STORED = quotation({ availableActions: [act('edit', EDIT), act('replaceFile', EDIT)] });

interface Read {
  rfq?: AdministrationRfqDetailDto | null;
  /** The RFQ's quotations; null before any read of them answered. */
  quotations?: AdministrationQuotationDto[] | null;
  failing?: boolean;
}
/** The page drawn for a new quotation, or for the stored one of this id. */
const drawn = (
  quotationId: string | null,
  { rfq = OPEN, quotations = quotationId === null ? [] : [STORED], failing = false }: Read = {},
): string => {
  page.asked = {};
  page.boxes = [];
  page.buttons = [];
  page.picker = null;
  const at = '/administration/rfqs/rfq-1/quotations';
  const keys = [rfqKey('rfq-1'), rfqQuotationsKey('rfq-1')];
  return renderScreen({
    element: <QuotationEditorPage />,
    route:
      quotationId === null
        ? '/administration/rfqs/:id/quotations/new'
        : '/administration/rfqs/:id/quotations/:quotationId/edit',
    path: quotationId === null ? `${at}/new` : `${at}/${quotationId}/edit`,
    keys: [VIEW, EDIT],
    seed: [
      ...(rfq === null ? [] : [[keys[0], rfq] as const]),
      ...(quotations === null ? [] : [[keys[1], quotations] as const]),
    ].map(([key, value]) => [key as readonly unknown[], value] as const),
    failing: failing ? (keys as (readonly unknown[])[]) : [],
  });
};
const creating = (read: Read = {}): string => drawn(null, read);
const editing = (read: Read = {}): string => drawn(STORED.id, read);

const named = (props: Drawn, name: string): boolean =>
  [props.id, props['aria-label'], props.children].includes(name);
/** Types `value` in the box of this id or name, as the last drawing drew it. */
const type = (name: string, value: string): void => {
  const box = page.boxes.find((props) => named(props, name));
  if (box === undefined) throw new Error(`no box «${name}»`);
  (box.onChange as (event: unknown) => void)({ target: { value } });
};
const press = (name: string): void => {
  const button = page.buttons.find((props) => named(props, name));
  if (button === undefined) throw new Error(`no button «${name}»`);
  (button.onClick as () => void)();
};
const save = (): Drawn | undefined => page.buttons.find((props) => props.type === 'submit');
const valueOf = (html: string, attribute: string): string | undefined => {
  const tag = [...html.matchAll(/<(?:input|select)\b[^>]*>/gu)]
    .map((m) => m[0])
    .find((one) => one.includes(attribute));
  return / value="([^"]*)"/u.exec(tag ?? '')?.[1];
};
/** The name of one of a line's boxes. */
const boxOf = (n: number, label: 'offeredQty' | 'unitPrice' | 'leadTimeDays'): string =>
  ar(`${P}.lines.box`, { n: formatNumber(n, 'ar'), label: ar(`${P}.lines.${label}`) });
const NOTES_OF_SECOND = ar(`${P}.lines.box`, {
  n: formatNumber(2, 'ar'),
  label: ar(`${R}.lines.notes`),
});
const cardOf = (html: string, lineId: string): string =>
  html
    .split('data-quotation-line="')
    .find((card) => card.startsWith(lineId))
    ?.split('</ol>')[0] ?? '';
const alertOf = (html: string): string | null =>
  /data-administration-refusal="" class="[^"]*"><p[^>]*>([^<]*)<\/p>/u.exec(html)?.[1] ?? null;
const differenceOf = (html: string): string =>
  text(/data-quotation-difference=""[^>]*>([\s\S]*?)<\/p>/u.exec(html)?.[1] ?? '');
const file = (name = 'offer.pdf', type_ = 'application/pdf'): File =>
  new File(['x'], name, { type: type_ });
const pick = (...files: File[]): void => (page.picker?.onFiles as (files: File[]) => void)(files);

const BLOCKED = ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED;
const refusedBy = (
  details: { field: string; code: string }[],
  code: string = BLOCKED,
  status = 422,
): ApiError =>
  new ApiError(
    code,
    'server english',
    status,
    details.map((detail) => ({ message: 'server english', ...detail })),
  );
const stale = new ApiError(ErrorCodes.STALE_DOCUMENT, 'x', 409);

/** A write that met no answer, as the api client hands it back: it may have been stored. */
const unanswered = async (): Promise<Error> => {
  const { updateQuotation } = await vi.importActual<typeof rfqsApi>('../api/rfqs-api');
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
  try {
    await updateQuotation('rfq-1', STORED.id, { version: 1 });
  } catch (error) {
    if (error instanceof Error) return error;
  } finally {
    vi.unstubAllGlobals();
  }
  throw new Error('the write was answered');
};

/** Types the paper of the fixture `quotation()` on a new form, one drawing a box. */
const fillIn = (chosen: File = file()): void => {
  creating();
  pick(chosen);
  for (const [name, value] of [
    ['quotation-supplier', STORED.supplier.supplierId],
    ['quotation-reference', ' Q-118 '],
    ['quotation-valid-until', '2027-01-15'],
    ['quotation-delivery', 'التسليم خلال أسبوع'],
    ['quotation-payment', 'آجل ثلاثون يومًا'],
    [boxOf(1, 'offeredQty'), '10'],
    [boxOf(1, 'unitPrice'), '120'],
    [boxOf(1, 'leadTimeDays'), '7'],
    [boxOf(2, 'offeredQty'), '5'],
    [boxOf(2, 'unitPrice'), '50'],
    [NOTES_OF_SECOND, 'علب من لون واحد'],
    ['quotation-direction', 'takesOff'],
    ['quotation-adjustment', '50'],
    ['quotation-notes', 'خصم على إجمالي العرض'],
    ['quotation-tax', '196'],
    ['quotation-total', '1596'],
  ] as const) {
    creating();
    type(name, value);
  }
  creating();
};
const submitted = async (until: () => void): Promise<void> => {
  page.submit?.();
  await vi.waitFor(until);
};
/** Lets every answer already given reach the page. */
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('the page around the form', () => {
  it('is titled for what it does, under the module, the register and the RFQ', () => {
    const fresh = creating();
    expect(fresh).toMatch(new RegExp(`<h1[^>]*>${ar(`${P}.editor.newTitle`)}</h1>`, 'u'));
    page.held = {};
    const stored = editing();
    expect(stored).toMatch(new RegExp(`<h1[^>]*>${ar(`${P}.editor.editTitle`)}</h1>`, 'u'));
    for (const html of [fresh, stored]) {
      expect(html).toContain('href="/administration/rfqs"');
      expect(html).toContain('href="/administration/rfqs/rfq-1"');
      expect(html).toContain('RFQ-2026-000007');
      expect(html).toContain('<form');
    }
    // It is the supplier's name that tells one stored quotation from the next.
    expect(stored).toMatch(/<span[^>]*>المورد الأول<\/span>\s*<\/li>\s*<\/ol>/u);
  });

  it('draws no form where the server offers none, and says why with the way back', () => {
    for (const [html, words] of [
      [creating({ rfq: rfqDetail() }), `${P}.editor.notRecordable`],
      [
        creating({
          rfq: rfqDetail({ availableActions: [act('recordQuotation', EDIT, 'outOfReach')] }),
        }),
        `${R}.reasons.outOfReach`,
      ],
      [editing({ quotations: [quotation()] }), `${P}.editor.notEditable`],
      [editing({ quotations: [quotation({ id: 'q-9' })] }), `${P}.editor.notFound`],
    ] as const) {
      expect(html).not.toContain('<form');
      expect(html).toContain(ar(words));
      expect(html).toContain('href="/administration/rfqs/rfq-1"');
    }
  });

  it('waits for both reads, and says one that failed, with a retry, only while nothing is held', () => {
    expect(creating({ quotations: null })).not.toContain(ar('common.retry'));
    expect(creating({ quotations: null, failing: true })).toContain(ar('common.retry'));
    expect(creating({ rfq: null, failing: true })).toContain(ar('common.retry'));
    const kept = creating({ failing: true });
    expect(kept).toContain('<form');
    expect(kept).not.toContain(ar('common.error.title'));
  });

  it('is mounted afresh for each quotation of each RFQ', () => {
    expect(SOURCE).toContain(
      "return <EditorRoute key={`${id}.${quotationId ?? ''}`} id={id} quotationId={quotationId} />;",
    );
  });

  it('stays, with what was typed, once the act is gone: Save says why it cannot be pressed', async () => {
    creating();
    type('quotation-reference', 'Q-200');
    const closed = creating({ rfq: rfqDetail({ status: 'evaluating' }) });
    expect(valueOf(closed, 'id="quotation-reference"')).toBe('Q-200');
    expect(alertOf(closed)).toBe(ar(`${P}.editor.closedMeanwhile`));
    expect(save()).toMatchObject({ disabled: true, title: ar(`${P}.editor.closedMeanwhile`) });

    page.held = {};
    editing();
    type('quotation-reference', 'Q-200');
    const withdrawn = editing({ quotations: [quotation({ status: 'withdrawn', version: 5 })] });
    expect(valueOf(withdrawn, 'id="quotation-reference"')).toBe('Q-200');
    expect(alertOf(withdrawn)).toBe(ar(`${P}.editor.withdrawnMeanwhile`));
    expect(save()).toMatchObject({ disabled: true });
    page.submit?.();
    await settled();
    expect(update).not.toHaveBeenCalled();
    // Offered again, as a branch in reach again: it is as it was.
    expect(alertOf(editing())).toBeNull();
    expect(save()).toMatchObject({ disabled: false });
  });

  it('is left for the RFQ by «إلغاء»', () => {
    creating();
    press(ar('common.cancel'));
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith('/administration/rfqs/rfq-1');
  });
});

describe('the supplier', () => {
  it('is one of those invited, each once: who has a quotation already is said and cannot be chosen', () => {
    const html = creating({
      quotations: [
        STORED,
        quotation({ id: 'q-w', status: 'withdrawn', supplier: quotationSupplier(secondSupplier) }),
      ],
    });
    const options = [...html.matchAll(/<option\b([^>]*)>([^<]*)<\/option>/gu)].slice(0, 3);
    const labelOf = (name: string, code: string): string =>
      `${isolatedLabel(name)} — ${isolatedLabel(code)}`;
    expect(options.map(([, , words]) => words)).toEqual([
      ar(`${P}.fields.supplierNone`),
      ar(`${P}.fields.supplierQuoted`, { name: labelOf('المورد الأول', 'SUP-00001') }),
      // A withdrawn quotation leaves its supplier free to be recorded again.
      labelOf('المورد الثاني', 'SUP-00002'),
    ]);
    expect(options.map(([, attributes]) => attributes?.includes('disabled=""'))).toEqual([
      false,
      true,
      false,
    ]);
    expect(html).not.toContain(ar(`${P}.fields.allQuoted`));
    expect(
      creating({
        quotations: [STORED, quotation({ id: 'q-2', supplier: quotationSupplier(secondSupplier) })],
      }),
    ).toContain(ar(`${P}.fields.allQuoted`));
  });

  it('chosen here and recorded by another buyer meanwhile is said at once, and holds the save back', () => {
    fillIn();
    const html = creating({ quotations: [STORED] });
    expect(html).toContain(ar(`${P}.refusals.supplierTaken`));
    page.submit?.();
    expect(upload).not.toHaveBeenCalled();
    expect(creating({ quotations: [STORED] })).toContain('role="alert"');
  });

  it('is text on a stored quotation, whose supplier no edit changes', () => {
    const html = editing();
    expect(html).not.toContain('id="quotation-supplier"');
    expect(html).toContain('<span dir="auto">المورد الأول</span>');
  });
});

describe('its lines', () => {
  it('are the RFQ’s, each naming its item as text, what was asked for, and a box for what is offered', () => {
    const html = creating();
    const card = cardOf(html, FIRST);
    for (const words of ['ورق تصوير', 'ITM-00001', 'رزمة', ar(`${P}.lines.notOffered`)]) {
      expect(card).toContain(words);
    }
    for (const box of ['offeredQty', 'unitPrice', 'leadTimeDays'] as const) {
      expect(card).toContain(`aria-label="${boxOf(1, box)}"`);
    }
    expect(html).toContain(
      ar(`${P}.lines.offeredCount`, {
        offered: formatNumber(0, 'ar'),
        asked: formatNumber(2, 'ar'),
      }),
    );
    // A price is never read as one that holds the tax.
    expect(ar(`${P}.lines.unitPrice`)).toContain('قبل الضريبة');
  });

  it('come to a total each as they are typed, less than was asked marked and more refused at once', () => {
    creating();
    type(boxOf(1, 'offeredQty'), '4');
    creating();
    type(boxOf(1, 'unitPrice'), '0.1');
    const html = creating();
    expect(cardOf(html, FIRST)).toContain(formatMoney(0.4, 'EGP', 'ar'));
    expect(cardOf(html, FIRST)).toContain(ar(`${R}.comparison.marks.partial`));
    expect(cardOf(html, SECOND)).toContain(ar(`${P}.lines.notOffered`));
    type(boxOf(1, 'offeredQty'), '11');
    expect(cardOf(creating(), FIRST)).toContain(
      ar(`${P}.errors.qty`, { max: formatNumber(10, 'ar') }),
    );
  });

  it('keep the RFQ’s order and numbers whatever the quotation offers of them', () => {
    const html = editing({
      quotations: [{ ...STORED, lines: [quotationLine({ rfqLineId: SECOND, offeredQty: 5 })] }],
    });
    expect(valueOf(html, `aria-label="${boxOf(1, 'offeredQty')}"`)).toBe('');
    expect(valueOf(html, `aria-label="${boxOf(2, 'offeredQty')}"`)).toBe('5');
  });
});

describe('the figures', () => {
  it('are summed from what is typed, and say how far they are from the paper’s total', () => {
    fillIn();
    expect(differenceOf(creating())).toBe(ar(`${P}.totals.matches`));
    for (const [total, words] of [
      ['1590', 'above'],
      ['1600.50', 'below'],
    ] as const) {
      type('quotation-total', total);
      const away = Math.abs(1596 - Number(total));
      expect(differenceOf(creating())).toBe(
        ar(`${P}.totals.${words}`, { difference: isolatedLabel(formatMoney(away, 'EGP', 'ar')) }),
      );
    }
    type('quotation-total', '');
    expect(differenceOf(creating())).toBe('');
  });

  it('that do not make the total are not sent, and no file is uploaded for them', async () => {
    fillIn();
    type('quotation-total', '1600');
    creating();
    page.submit?.();
    await settled();
    expect(upload).not.toHaveBeenCalled();
    expect(record).not.toHaveBeenCalled();
    // The sentence takes the focus: it has no box of its own.
    expect(SOURCE).toMatch(
      /if \(figures\.difference !== 0\) \{\s+differenceRef\.current\?\.focus\(\);\s+return;/u,
    );
  });

  it('ask for the notes once there is an adjustment, and only then', () => {
    creating();
    expect(creating()).not.toContain(ar(`${P}.fields.notesHint`));
    type('quotation-adjustment', '50');
    expect(creating()).toContain(ar(`${P}.fields.notesHint`));
    type('quotation-adjustment', '0');
    expect(creating()).not.toContain(ar(`${P}.fields.notesHint`));
  });
});

describe('a save with something missing', () => {
  it('sends nothing, Save enabled, and names each thing by its box', () => {
    creating();
    expect(save()).toMatchObject({ disabled: false });
    page.submit?.();
    const html = creating();
    for (const key of [
      'file.label',
      'fields.supplier',
      'fields.validUntil',
      'totals.tax',
      'totals.total',
    ]) {
      expect(html.split(ar(`${P}.${key}`)).length, key).toBeGreaterThan(2);
    }
    expect(html).toContain(ar(`${P}.errors.noLine`));
    // A box of a line is asked for once its line is offered, by the line's number.
    type(boxOf(2, 'offeredQty'), '5');
    const offered = creating();
    expect(offered).toContain(boxOf(2, 'unitPrice'));
    expect(offered).not.toContain(ar(`${P}.errors.noLine`));
    const red = (html: string, lineId: string): number =>
      cardOf(html, lineId).split('data-field-missing="true"').length - 1;
    expect([red(offered, FIRST), red(offered, SECOND)]).toEqual([0, 1]);
    type(boxOf(2, 'leadTimeDays'), '366');
    const late = creating();
    expect(red(late, SECOND)).toBe(2);
    expect(cardOf(late, SECOND)).toContain(ar(`${P}.errors.leadTime`));
    expect(upload).not.toHaveBeenCalled();
  });

  it('sends the focus to «no line is offered» when that is the one thing left', () => {
    expect(SOURCE).toContain(
      "const onlyLines = required.missing.length === 1 && required.isMissing('lines');",
    );
    expect(SOURCE).toMatch(
      /if \(onlyLines\) noLineRef\.current\?\.focus\(\);\s+\}, \[required\.attempt\]\);/u,
    );
  });

  it('refuses a file of another type at its box, and lists it no more', () => {
    creating();
    expect(page.picker?.accept).toBe(ADMINISTRATION_QUOTATION_FILE_MIMES.join(','));
    pick(file('offer.docx', 'application/msword'));
    expect(creating()).toContain(ar('administration.suppliers.papers.wrongType'));
    expect(SOURCE).toContain('if (wrong) setPicker((n) => n + 1);');
    pick(file());
    expect(creating()).not.toContain(ar('administration.suppliers.papers.wrongType'));
  });
});

describe('a new quotation', () => {
  it('uploads the file, then records what the paper says under it, says so and opens the RFQ', async () => {
    const chosen = file();
    upload.mockResolvedValue({ ...quotationFile(), fileId: 'f-9' });
    record.mockResolvedValue(quotation());
    fillIn(chosen);
    await submitted(() => expect(page.navigate).toHaveBeenCalled());
    expect(upload).toHaveBeenCalledExactlyOnceWith('rfq-1', chosen);
    expect(record).toHaveBeenCalledExactlyOnceWith('rfq-1', {
      supplierId: STORED.supplier.supplierId,
      supplierQuoteRef: 'Q-118',
      validUntil: '2027-01-15',
      currency: 'EGP',
      deliveryTerms: 'التسليم خلال أسبوع',
      paymentTerms: 'آجل ثلاثون يومًا',
      adjustment: -50,
      tax: 196,
      total: 1596,
      notes: 'خصم على إجمالي العرض',
      fileId: 'f-9',
      lines: [
        { rfqLineId: FIRST, offeredQty: 10, unitPrice: 120, leadTimeDays: 7 },
        { rfqLineId: SECOND, offeredQty: 5, unitPrice: 50, notes: 'علب من لون واحد' },
      ],
    });
    expect(success).toHaveBeenCalledExactlyOnceWith(ar(`${R}.outcomes.quotationRecorded`));
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith('/administration/rfqs/rfq-1');
  });

  it('answered with no body is out of the reader’s reach now: they are told, and go to the home', async () => {
    upload.mockResolvedValue(quotationFile());
    record.mockResolvedValue(undefined);
    fillIn();
    await submitted(() => expect(page.navigate).toHaveBeenCalled());
    expect(success).toHaveBeenCalledExactlyOnceWith(
      ar(`${R}.outcomes.quotationRecorded`),
      ar(`${R}.outcomes.gone`),
    );
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith('/administration');
  });

  it('whose upload failed recorded nothing, and says so at the file until another is chosen', async () => {
    const offline = new TypeError('Failed to fetch');
    const tooBig = new ApiError(ErrorCodes.PAYLOAD_TOO_LARGE, 'x', 413);
    for (const [error, above] of [
      [offline, null],
      [tooBig, errorMessage(tooBig, 'ar')],
    ] as const) {
      page.held = {};
      record.mockClear();
      upload.mockRejectedValueOnce(error);
      fillIn();
      page.submit?.();
      await settled();
      const html = creating();
      expect(html).toContain(ar(`${P}.uploadFailed`));
      expect(alertOf(html)).toBe(above);
      expect(record).not.toHaveBeenCalled();
      pick(file('offer-again.pdf'));
      expect(creating()).not.toContain(ar(`${P}.uploadFailed`));
      expect(alertOf(creating())).toBeNull();
    }
  });

  it('refused for something else names the same upload again; another file, or that one refused, is uploaded', async () => {
    let made = 0;
    upload.mockImplementation(() =>
      Promise.resolve({ ...quotationFile(), fileId: `f-${String((made += 1))}` }),
    );
    fillIn();
    const refusedFor = async (field: string, code: string): Promise<string | undefined> => {
      record.mockClear();
      record.mockRejectedValueOnce(refusedBy([{ field, code }]));
      page.submit?.();
      await settled();
      expect(record).toHaveBeenCalledOnce();
      creating();
      return record.mock.lastCall?.[1].fileId;
    };
    expect(await refusedFor('lines.0.offeredQty', 'qtyTooLarge')).toBe('f-1');
    expect(await refusedFor('supplierId', 'notInvited')).toBe('f-1');
    // The server no longer holds it: the next press uploads the same file again.
    expect(await refusedFor('fileId', 'fileUnavailable')).toBe('f-1');
    expect(await refusedFor('supplierId', 'notInvited')).toBe('f-2');
    pick(file('offer-again.pdf'));
    creating();
    expect(await refusedFor('supplierId', 'notInvited')).toBe('f-3');
    expect(upload).toHaveBeenCalledTimes(3);
  });

  it('of a supplier recorded meanwhile says so above and at the box, with the way to the quotations', async () => {
    upload.mockResolvedValue(quotationFile());
    record.mockRejectedValue(
      refusedBy(
        [{ field: 'supplierId', code: 'duplicate' }],
        ErrorCodes.ADMINISTRATION_DUPLICATE,
        409,
      ),
    );
    fillIn();
    page.submit?.();
    await settled();
    const html = creating();
    expect(alertOf(html)).toBe(ar(`${P}.refusals.supplierTaken`));
    expect(html.split(ar(`${P}.refusals.supplierTaken`))).toHaveLength(3);
    const link = new RegExp(
      `<a [^>]*href="/administration/rfqs/rfq-1"[^>]*>${ar(`${P}.title`)}</a>`,
      'u',
    );
    expect(html).toMatch(link);
    type('quotation-supplier', secondSupplier.supplierId);
    const answered = creating();
    expect(answered).not.toContain(ar(`${P}.refusals.supplierTaken`));
    expect(alertOf(answered)).toBeNull();
  });

  it('that no answer came to may have been stored: it says so, with the way to the quotations', async () => {
    upload.mockResolvedValue(quotationFile());
    const lost = await unanswered();
    record.mockRejectedValue(lost);
    fillIn();
    page.submit?.();
    await settled();
    const html = creating();
    expect(alertOf(html)).toBe(ar(`${P}.recordUnknown`));
    expect(html).toMatch(/<a [^>]*href="\/administration\/rfqs\/rfq-1"[^>]*>[^<]*<\/a><\/div>/u);
    // Everything typed is still there for whoever finds it was not.
    expect(valueOf(html, 'id="quotation-total"')).toBe('1596');
  });

  it('refused for what a box holds says it there until the box is changed, and never of another line', async () => {
    upload.mockResolvedValue(quotationFile());
    record.mockRejectedValue(
      refusedBy([
        { field: 'lines.0.offeredQty', code: 'qtyTooLarge' },
        { field: 'notes', code: 'required' },
      ]),
    );
    // The first line is not offered, so the server's first is the form's second.
    fillIn();
    for (const box of ['offeredQty', 'unitPrice', 'leadTimeDays'] as const) {
      type(boxOf(1, box), '');
      creating();
    }
    type('quotation-total', '396');
    creating();
    page.submit?.();
    await settled();
    const html = creating();
    expect(cardOf(html, SECOND)).toContain(ar(`${P}.refusals.qtyTooLarge`));
    expect(cardOf(html, FIRST)).not.toContain(ar(`${P}.refusals.qtyTooLarge`));
    // Its details stand at their boxes, so the box above says the code's own sentence.
    expect(alertOf(html)).toBe(errorMessage(refusedBy([]), 'ar'));
    type(boxOf(2, 'offeredQty'), '4');
    const answered = creating();
    expect(answered).not.toContain(ar(`${P}.refusals.qtyTooLarge`));
  });
});

describe('a stored quotation', () => {
  it('opens with its figures and its file, each file’s act the server’s', () => {
    const html = editing();
    expect(page.picker).toBeNull();
    for (const [attribute, value] of [
      ['id="quotation-reference"', 'Q-118'],
      ['id="quotation-valid-until"', '2027-01-15'],
      ['id="quotation-adjustment"', '50'],
      ['id="quotation-total"', '1596'],
      [`aria-label="${boxOf(2, 'unitPrice')}"`, '50'],
    ] as const) {
      expect(valueOf(html, attribute), attribute).toBe(value);
    }
    expect(html).toContain('<span dir="ltr">offer-first.pdf</span>');
    expect(html).toContain(ar(`${P}.acts.openFile`));
    expect(html).toContain(ar(`${P}.acts.replaceFile`));
    const gone = editing({
      quotations: [
        {
          ...STORED,
          quotationFile: quotationFile({ scanStatus: null }),
          availableActions: [act('edit', EDIT), act('replaceFile', EDIT, 'fileUnavailable')],
        },
      ],
    });
    expect(gone).not.toContain(ar(`${P}.acts.openFile`));
    expect(gone).toContain(`${ar(`${P}.reasons.fileUnavailable`)} ${ar(`${P}.fileWayOut`)}`);
  });

  it('shows its file large, and is read again when the server would not open it', async () => {
    editing();
    press(ar(`${P}.acts.openFile`));
    editing();
    const shown = (): Parameters<typeof ModuleFileViewer>[0] | undefined =>
      vi.mocked(ModuleFileViewer).mock.lastCall?.[0];
    expect(shown()?.file).toMatchObject({ id: STORED.quotationFile.fileId, label: 'المورد الأول' });
    list.mockResolvedValue([STORED]);
    shown()?.onRefused(new ApiError(ErrorCodes.FILE_BLOCKED, 'x', 422));
    await vi.waitFor(() => expect(list).toHaveBeenCalledExactlyOnceWith('rfq-1'));
    shown()?.onClose();
    editing();
    expect(shown()?.file).toBeNull();
  });

  it('sends what changed alone, with the version it was judged by, says so and opens the RFQ', async () => {
    update.mockResolvedValue(quotation());
    editing();
    type('quotation-reference', 'Q-119');
    editing();
    type('quotation-tax', '196.00');
    // A signal brought another buyer's edit to the list while this form was open.
    editing({ quotations: [{ ...STORED, version: 9, paymentTerms: 'آجل' }] });
    await submitted(() => expect(page.navigate).toHaveBeenCalled());
    expect(update).toHaveBeenCalledExactlyOnceWith('rfq-1', STORED.id, {
      supplierQuoteRef: 'Q-119',
      version: STORED.version,
    });
    expect(success).toHaveBeenCalledExactlyOnceWith(ar(`${R}.outcomes.quotationSaved`));
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith('/administration/rfqs/rfq-1');
  });
});

describe('a save judged against a quotation that has moved on', () => {
  const NEWER = {
    ...STORED,
    version: 5,
    paymentTerms: 'آجل ثلاثون يومًا',
    supplierQuoteRef: 'Q-500',
  };
  /** The form's reference changed and saved, the save refused as stale. */
  const refusedAsStale = (): void => {
    update.mockRejectedValueOnce(stale);
    editing();
    type('quotation-delivery', 'التسليم بالمخزن');
    editing();
    page.submit?.();
  };

  it('puts both sides’ changes on the page, and the next Save carries them at the new version', async () => {
    list.mockResolvedValue([NEWER]);
    refusedAsStale();
    await vi.waitFor(() => expect(alertOf(editing())).toBe(ar(`${P}.editor.stale`)));
    const html = editing({ quotations: [NEWER] });
    expect(valueOf(html, 'id="quotation-delivery"')).toBe('التسليم بالمخزن');
    expect(valueOf(html, 'id="quotation-payment"')).toBe('آجل ثلاثون يومًا');
    expect(valueOf(html, 'id="quotation-reference"')).toBe('Q-500');
    update.mockResolvedValue(quotation());
    await submitted(() => expect(page.navigate).toHaveBeenCalled());
    expect(update).toHaveBeenLastCalledWith('rfq-1', STORED.id, {
      deliveryTerms: 'التسليم بالمخزن',
      version: 5,
    });
  });

  it('says nothing until the re-read has answered, and keeps what was typed while it was out', async () => {
    let answer: (quotations: AdministrationQuotationDto[]) => void = () => undefined;
    list.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    refusedAsStale();
    await vi.waitFor(() => expect(list).toHaveBeenCalledOnce());
    expect(alertOf(editing())).toBeNull();
    expect(save()).toMatchObject({ loading: true });
    type('quotation-notes', 'خصم خاص');
    answer([NEWER]);
    await settled();
    const html = editing({ quotations: [NEWER] });
    expect(alertOf(html)).toBe(ar(`${P}.editor.stale`));
    expect(html).toContain('خصم خاص</textarea>');
    expect(valueOf(html, 'id="quotation-payment"')).toBe('آجل ثلاثون يومًا');
    expect(save()).toMatchObject({ loading: false });
  });

  it('changes nothing when the re-read fails, says so, and merges on its retry', async () => {
    list.mockRejectedValueOnce(new ApiError(ErrorCodes.INTERNAL, 'x', 500));
    refusedAsStale();
    await vi.waitFor(() => expect(alertOf(editing())).toBe(ar(`${P}.editor.staleUnread`)));
    expect(valueOf(editing(), 'id="quotation-payment"')).toBe('');
    list.mockResolvedValue([NEWER]);
    press(ar('common.retry'));
    await vi.waitFor(() => expect(alertOf(editing())).toBe(ar(`${P}.editor.stale`)));
    const html = editing({ quotations: [NEWER] });
    expect(valueOf(html, 'id="quotation-payment"')).toBe('آجل ثلاثون يومًا');
    expect(valueOf(html, 'id="quotation-delivery"')).toBe('التسليم بالمخزن');
    expect(html).not.toContain(ar('common.retry'));
  });

  it('of this reader’s own, whose answer was lost, takes a value put back since for a change', async () => {
    const lost = await unanswered();
    update.mockRejectedValueOnce(lost);
    editing();
    type('quotation-reference', 'Q-119');
    editing();
    page.submit?.();
    await settled();
    // It was stored all the same. The reader puts the box back to what it was, and saves again.
    editing();
    type('quotation-reference', 'Q-118');
    editing();
    type('quotation-delivery', 'التسليم بالمخزن');
    editing();
    const own = { ...STORED, version: 5, supplierQuoteRef: 'Q-119' };
    list.mockResolvedValue([own]);
    update.mockRejectedValueOnce(stale);
    page.submit?.();
    await vi.waitFor(() => expect(alertOf(editing())).toBe(ar(`${P}.editor.stale`)));
    expect(valueOf(editing({ quotations: [own] }), 'id="quotation-reference"')).toBe('Q-118');
  });
});

describe('its file’s replacement, from the editor', () => {
  /** The dialog as the last drawing handed it what it needs. */
  const handed = (): NonNullable<typeof dialog.mock.lastCall>[0] => {
    const last = dialog.mock.lastCall;
    if (last === undefined || last === null) throw new Error('no dialog was drawn');
    return last[0];
  };

  it('carries the version the form stands on, never a newer one a signal brought', () => {
    editing();
    expect(handed().open).toBe(false);
    press(ar(`${P}.acts.replaceFile`));
    editing({ quotations: [{ ...STORED, version: 9 }] });
    expect(handed()).toMatchObject({ open: true, quotation: { version: STORED.version } });
    handed().onClose();
    editing();
    expect(handed().open).toBe(false);
  });

  it('is what the next Save is judged by, and changes no box', async () => {
    editing();
    type('quotation-reference', 'Q-119');
    editing();
    const replaced = {
      ...STORED,
      version: 5,
      quotationFile: quotationFile({ fileName: 'offer-new.pdf' }),
    };
    handed().onReplaced?.(replaced);
    const html = editing();
    expect(html).toContain('offer-new.pdf');
    expect(valueOf(html, 'id="quotation-reference"')).toBe('Q-119');
    update.mockResolvedValue(quotation());
    await submitted(() => expect(page.navigate).toHaveBeenCalled());
    expect(update).toHaveBeenCalledExactlyOnceWith('rfq-1', STORED.id, {
      supplierQuoteRef: 'Q-119',
      version: 5,
    });
  });

  it('refused as stale rebases the form, as a save does, and one out of reach goes to the home', async () => {
    list.mockResolvedValue([{ ...STORED, version: 5, paymentTerms: 'آجل' }]);
    editing();
    type('quotation-reference', 'Q-119');
    editing();
    handed().onStale?.(stale);
    await vi.waitFor(() => expect(alertOf(editing())).toBe(ar(`${P}.editor.stale`)));
    const html = editing();
    expect(valueOf(html, 'id="quotation-payment"')).toBe('آجل');
    expect(valueOf(html, 'id="quotation-reference"')).toBe('Q-119');
    expect(handed().quotation.version).toBe(5);
    handed().onReplaced?.(undefined);
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith('/administration');
  });
});

describe('the alert', () => {
  it('is brought into view on each new refusal, or the file’s place when that says it', () => {
    expect(SOURCE).toContain(
      "(alertRef.current ?? fileRef.current)?.scrollIntoView?.({ block: 'nearest' });",
    );
    expect(SOURCE).toMatch(/\}, \[failure\]\);/u);
  });
});
