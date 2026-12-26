// A quotation's editor, proven against what it renders (P3 plan §9.4; P3.W2): one form for a new quotation
// and a stored one, and none where the server offers neither; the figures summed as they are typed, the
// difference said and never sent; the file uploaded once, then named by the recording; what an edit
// changed sent with the version it was judged by; a refusal beside what it names until the reader has
// answered it; a save that no answer came to, or that met a newer quotation, never losing what was typed;
// one press sending one save, said in a toast when it is answered after the reader left, whom it takes
// nowhere; and a file's replacement judged by the version the form stands on.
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
  ADMINISTRATION_QUOTATION_FILE_MAX_MB,
  ADMINISTRATION_QUOTATION_FILE_MIMES,
  ErrorCodes,
  MONEY_MAX_AMOUNT,
  type AdministrationQuotationDto,
  type AdministrationRfqDetailDto,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatDate, formatMoney, formatNumber } from '../../../shared/lib/format';
import { withReaderDigits } from '../../../shared/lib/reader-digits-fixture';
import { toast } from '../../../shared/ui/toast/toast-store';
import { rfqKey, rfqQuotationsKey } from '../api/administration-keys';
import * as rfqsApi from '../api/rfqs-api';
import { ModuleFileViewer } from '../components/ModuleFileViewer';
import { isolatedLabel } from '../components/PurchaseRequestAttachments';
import { ReplaceQuotationFileDialog } from '../components/ReplaceQuotationFileDialog';
import { QUOTATION_NOTES_MAX, QUOTATION_REF_MAX, QUOTATION_TERMS_MAX } from '../lib/quotation-form';
import { act } from '../purchase-request-fixtures';
import {
  quotation,
  quotationFile,
  quotationLine,
  quotationSupplier,
  rfqDetail,
  secondSupplier,
} from '../rfq-fixtures';
import { ar, renderScreen, text, withBranchChosen } from '../screen-fixtures';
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
  here: { current: true },
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  const KEPT = ['EditorRoute', 'EditorForm', 'useRequiredFields'];
  return {
    ...actual,
    // Whether the reader is on the page still is the case's to say: no effect runs here.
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
const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
const upload = vi.mocked(rfqsApi.uploadQuotationFile);
const record = vi.mocked(rfqsApi.recordQuotation);
const update = vi.mocked(rfqsApi.updateQuotation);
const list = vi.mocked(rfqsApi.listQuotations);
const dialog = vi.mocked(ReplaceQuotationFileDialog);

beforeEach(() => {
  page.held = {};
  page.here.current = true;
  vi.resetAllMocks();
  success.mockImplementation(() => 'toast');
  failed.mockImplementation(() => 'toast');
});

const OPEN = rfqDetail({ availableActions: [act('recordQuotation', EDIT)] });
const STORED = quotation({ availableActions: [act('edit', EDIT), act('replaceFile', EDIT)] });

interface Read {
  rfq?: AdministrationRfqDetailDto | null;
  /** The RFQ's quotations; null before any read of them answered. */
  quotations?: AdministrationQuotationDto[] | null;
  failing?: boolean;
  /** What a failed read met. */
  failure?: Error;
}
/** The page drawn for a new quotation, or for the stored one of this id. */
const drawn = (
  quotationId: string | null,
  {
    rfq = OPEN,
    quotations = quotationId === null ? [] : [STORED],
    failing = false,
    failure = new Error('boom'),
  }: Read = {},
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
    failure,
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
/** What stands over a Save that cannot be pressed. */
const heldBy = (html: string): string | null =>
  /data-quotation-held="">([^<]*)<\/p>/u.exec(html)?.[1] ?? null;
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

/** A write that met no answer, as the api client hands it back: it may have been stored, if it left. */
const unanswered = async (onLine = true): Promise<Error> => {
  const { updateQuotation } = await vi.importActual<typeof rfqsApi>('../api/rfqs-api');
  vi.stubGlobal('navigator', { onLine });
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
    // Each part of the paper under its own heading, in the paper's order.
    const headings = [...fresh.matchAll(/<h[23][^>]*>([^<]*)<\/h[23]>/gu)].map((m) => m[1]);
    expect(headings).toEqual([
      ar(`${P}.sections.file`),
      ar(`${P}.sections.details`),
      ar(`${R}.sections.lines`),
      ar(`${P}.sections.totals`),
    ]);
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
    // It says the error of the read that is missing, and reads again only what is.
    expect(SOURCE).toMatch(
      /error=\{failed\[0\]\.error\}\s+onRetry=\{\(\) => failed\.forEach\(\(read\) => void read\.refetch\(\)\)\}/u,
    );
    expect(SOURCE).toContain('.filter((read) => read.data === undefined && read.error)');
    // Nor does a form opened on a quotation become a new one's, should the list lose it.
    page.held = {};
    expect(editing()).toContain('<form');
    const lost = editing({ quotations: [] });
    expect(lost).not.toContain('<form');
    expect(lost).toContain(ar(`${P}.editor.notFound`));
  });

  it('not found while the top bar holds one branch says that it may be another branch’s, and how to look', () => {
    const said = ar('administration.refusals.otherBranch');
    const missing = new ApiError(ErrorCodes.NOT_FOUND, 'x', 404);
    const none = { rfq: null, quotations: null, failing: true } as const;
    const elsewhere = withBranchChosen(() => creating({ ...none, failure: missing }));
    expect(elsewhere).toContain(`${errorMessage(missing, 'ar')} ${said}`);
    expect(creating({ ...none, failure: missing })).not.toContain(said);
    const forbidden = new ApiError(ErrorCodes.FORBIDDEN, 'x', 403);
    expect(withBranchChosen(() => creating({ ...none, failure: forbidden }))).not.toContain(said);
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
    expect(closed).toMatch(/role="alert" data-administration-refusal=""/u);
    // The alert is a long form away from Save, whose tooltip a phone never shows: it is written there too,
    // and what the save was waiting for goes.
    expect(heldBy(closed)).toBe(ar(`${P}.editor.closedMeanwhile`));
    expect(closed.indexOf('data-quotation-held')).toBeGreaterThan(
      closed.indexOf('id="quotation-total"'),
    );
    expect(closed).not.toContain('data-quotation-difference');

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
    // The server's own reason, when it gives one.
    const away = editing({
      quotations: [quotation({ availableActions: [act('edit', EDIT, 'outOfReach')] })],
    });
    expect(alertOf(away)).toBe(ar(`${R}.reasons.outOfReach`));
    // Offered again, as a branch in reach again: it is as it was.
    const again = editing();
    expect(alertOf(again)).toBeNull();
    expect(heldBy(again)).toBeNull();
    expect(again).toContain('data-quotation-difference');
    expect(save()).toMatchObject({ disabled: false });
  });

  it('keeps Save and the picker waiting while any of its writes or its re-read is out', () => {
    expect(SOURCE).toContain(
      'const saving = upload.isPending || record.isPending || update.isPending || rereading;',
    );
    expect(SOURCE).toContain('loading={saving}');
    expect(SOURCE).toContain('disabled={saving}');
  });

  it('is left for the RFQ by «إلغاء»', () => {
    creating();
    press(ar('common.cancel'));
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith('/administration/rfqs/rfq-1');
  });
});

describe('its boxes', () => {
  const NOTES_OF_FIRST = ar(`${P}.lines.box`, {
    n: formatNumber(1, 'ar'),
    label: ar(`${R}.lines.notes`),
  });
  const labelOf = (html: string, id: string): string =>
    text(new RegExp(`<label[^>]*for="${id}"[^>]*>[^]*?</label>`, 'u').exec(html)?.[0] ?? '');

  it('are each named, needed or not, capped at what is stored, and written in their own direction', () => {
    const html = creating();
    for (const [id, label, needed, props] of [
      ['quotation-supplier', ar(`${P}.fields.supplier`), true, {}],
      [
        'quotation-reference',
        ar(`${P}.fields.reference`),
        false,
        { dir: 'ltr', maxLength: QUOTATION_REF_MAX },
      ],
      ['quotation-valid-until', ar(`${P}.fields.validUntil`), true, { dir: 'ltr', type: 'date' }],
      [
        'quotation-delivery',
        ar(`${P}.fields.deliveryTerms`),
        false,
        { dir: 'auto', maxLength: QUOTATION_TERMS_MAX },
      ],
      [
        'quotation-payment',
        ar('administration.suppliers.fields.paymentTerms'),
        false,
        { dir: 'auto', maxLength: QUOTATION_TERMS_MAX },
      ],
      ['quotation-direction', ar(`${P}.totals.direction`), false, {}],
      ['quotation-adjustment', ar(`${P}.totals.adjustment`), false, {}],
      [
        'quotation-notes',
        ar(`${P}.fields.notes`),
        false,
        { dir: 'auto', maxLength: QUOTATION_NOTES_MAX },
      ],
      ['quotation-tax', ar(`${P}.totals.tax`), true, {}],
      ['quotation-total', ar(`${P}.totals.total`), true, {}],
    ] as const) {
      expect(labelOf(html, id), id).toMatch(
        new RegExp(`^${label.replace(/[()]/gu, '\\$&')}${needed ? '.+' : ''}$`, 'u'),
      );
      expect(
        page.boxes.find((box) => box.id === id),
        id,
      ).toMatchObject(props);
    }
    // Once there is an adjustment, the notes that explain it are needed too.
    type('quotation-adjustment', '50');
    expect(labelOf(creating(), 'quotation-notes')).not.toBe(ar(`${P}.fields.notes`));
    expect(html).toContain(ar(`${P}.totals.taxHint`));
    expect(html).toContain(ar('administration.purchaseRequests.attachments.fileHint'));
    expect(html).toMatch(
      new RegExp(`<label[^>]*>${ar(`${P}.file.label`)}<span class="text-red-500"> \\*</span>`, 'u'),
    );
    expect(page.picker).toMatchObject({
      maxSizeMb: ADMINISTRATION_QUOTATION_FILE_MAX_MB,
      disabled: false,
    });
  });

  it('of a line are whole numbers, amounts and a note, marked as needed once anything is typed on it', () => {
    creating();
    const box = (name: string): Drawn | undefined => page.boxes.find((props) => named(props, name));
    expect(box(boxOf(1, 'offeredQty'))).toMatchObject({ rule: 'integer', dir: 'ltr' });
    expect(box(boxOf(1, 'leadTimeDays'))).toMatchObject({ rule: 'integer', dir: 'ltr' });
    expect(box(NOTES_OF_FIRST)).toMatchObject({ dir: 'auto', maxLength: QUOTATION_NOTES_MAX });
    const marks = (html: string): number =>
      cardOf(html, FIRST).split('<span class="text-red-500"> *</span>').length - 1;
    expect(marks(creating())).toBe(0);
    type(NOTES_OF_FIRST, 'علب من لون واحد');
    const after = creating();
    expect(marks(after)).toBe(2);
    expect(cardOf(after, FIRST)).not.toContain(ar(`${P}.lines.notOffered`));
  });

  it('of a line say what is wrong with them as they are typed, and nothing before', () => {
    const card = (): string => cardOf(creating(), FIRST);
    const qtyWords = ar(`${P}.errors.qty`, {
      min: formatNumber(1, 'ar'),
      max: formatNumber(10, 'ar'),
    });
    const plain = card();
    for (const label of [
      ...['offeredQty', 'unitPrice', 'leadTimeDays'].map((field) => ar(`${P}.lines.${field}`)),
      ar(`${R}.lines.notes`),
    ]) {
      expect(plain, label).toMatch(
        new RegExp(`<label[^>]*>${label.replace(/[()]/gu, '\\$&')}`, 'u'),
      );
    }
    type(boxOf(1, 'unitPrice'), String(MONEY_MAX_AMOUNT));
    // Offered now, with no quantity yet: that is asked for by Save, not called wrong.
    for (const html of [plain, card()]) {
      for (const words of [
        qtyWords,
        ar(`${P}.errors.amount`),
        ar(`${P}.refusals.lineTooLarge`),
        ar(`${P}.errors.leadTime`),
      ]) {
        expect(html).not.toContain(words);
      }
    }
    page.submit?.();
    expect(card().split('data-field-missing="true"')).toHaveLength(2);
    type(boxOf(1, 'offeredQty'), '10');
    expect(card()).toContain(ar(`${P}.refusals.lineTooLarge`));
    // And no save goes with it.
    expect(card().split('data-field-missing="true"')).toHaveLength(2);
    type(boxOf(1, 'unitPrice'), '1');
    expect(card()).not.toContain(ar(`${P}.refusals.lineTooLarge`));
    // All that was asked is not a part of it.
    expect(card()).not.toContain(ar(`${R}.comparison.marks.partial`));
  });

  it('hold what was chosen, and say of a day that has passed that it has, which refuses nothing', () => {
    fillIn();
    const chosen = (id: string): unknown => page.boxes.find((box) => box.id === id)?.value;
    expect(chosen('quotation-supplier')).toBe(STORED.supplier.supplierId);
    expect(chosen('quotation-direction')).toBe('takesOff');
    for (const direction of ['adds', 'takesOff']) {
      expect(creating()).toMatch(
        new RegExp(
          `<option value="${direction}"[^>]*>${ar(`${P}.totals.${direction}`)}</option>`,
          'u',
        ),
      );
    }
    type('quotation-valid-until', '2999-01-01');
    expect(creating()).not.toContain(ar(`${P}.fields.validPast`));
    type('quotation-valid-until', '2020-01-01');
    expect(creating()).toContain(ar(`${P}.fields.validPast`));
    page.submit?.();
    expect(creating()).not.toContain('data-field-missing="true"');
  });

  it('refuse an amount past the largest at once, each at its own place', () => {
    const most = '99999999999999999999';
    for (const id of [
      'quotation-adjustment',
      'quotation-tax',
      'quotation-total',
      boxOf(1, 'unitPrice'),
    ]) {
      page.held = {};
      expect(creating(), id).not.toContain(ar(`${P}.errors.amount`));
      type(id, most);
      expect(creating().split(ar(`${P}.errors.amount`)), id).toHaveLength(2);
    }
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
    expect(options.map(([, attributes]) => /value="([^"]*)"/u.exec(attributes ?? '')?.[1])).toEqual(
      ['', STORED.supplier.supplierId, secondSupplier.supplierId],
    );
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
    // One thing is said at the box: what is wrong with the one chosen, not that none is left.
    const none = [STORED, quotation({ id: 'q-2', supplier: quotationSupplier(secondSupplier) })];
    expect(creating({ quotations: none })).not.toContain(ar(`${P}.fields.allQuoted`));
    expect(creating({ quotations: [STORED] })).toContain('role="alert"');
  });

  it('is text on a stored quotation, whose supplier no edit changes', () => {
    const html = editing();
    expect(html).not.toContain('id="quotation-supplier"');
    expect(html).toContain('<span dir="auto">المورد الأول</span>');
    expect(html).toMatch(/<span dir="ltr"[^>]*>SUP-00001<\/span>/u);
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

  it('say of each what the RFQ says of it, and nothing under a name it has nothing for', () => {
    const [line, second] = OPEN.lines;
    if (line === undefined || second === undefined) throw new Error('two lines');
    const cards = (over: Partial<typeof line>): string =>
      creating({ rfq: { ...OPEN, lines: [{ ...line, ...over }, second] } });
    /** What stands above the line's boxes, as text. */
    const head = (html: string): string =>
      text(`<li data-quotation-line="${cardOf(html, FIRST).split('<label')[0] ?? ''}`).replace(
        /\s+/gu,
        ' ',
      );
    const asked = `${ar(`${P}.lines.asked`)}: ${formatNumber(10, 'ar')}`;
    const unit = ar(`${R}.lines.unit`);
    const first = ar('administration.purchaseRequests.editor.line', { n: formatNumber(1, 'ar') });
    expect(head(cards({}))).toBe(`${first}ورق تصويرITM-00001${asked}${unit}: رزمة`);
    const full = cards({ unitName: null, stockTracked: false, notes: 'مقاس A4' });
    expect(head(full)).toBe(
      `${first}ورق تصويرITM-00001${ar('administration.items.picker.nonStock')}${asked}${unit}: —${ar(`${R}.lines.notes`)}: مقاس A4`,
    );
    expect(cardOf(full, FIRST)).toMatch(/<span dir="ltr"[^>]*>ITM-00001<\/span>/u);
    expect(cardOf(full, FIRST)).toContain('<span dir="auto">مقاس A4</span>');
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
    expect(cardOf(creating(), FIRST)).toContain(ar(`${P}.errors.qty`, { min: '1', max: '10' }));
    // Its bounds are one kind of digits, whichever the reader chose.
    withReaderDigits('arab', () => {
      expect(cardOf(creating(), FIRST)).toContain('عدد صحيح من ١ إلى ١٠.');
    });
  });

  it('keep the RFQ’s order and numbers whatever the quotation offers of them', () => {
    const html = editing({
      quotations: [{ ...STORED, lines: [quotationLine({ rfqLineId: SECOND, offeredQty: 5 })] }],
    });
    expect(valueOf(html, `aria-label="${boxOf(1, 'offeredQty')}"`)).toBe('');
    expect(valueOf(html, `aria-label="${boxOf(2, 'offeredQty')}"`)).toBe('5');
    page.held = {};
    const noted = quotationLine({ rfqLineId: SECOND, offeredQty: 5, notes: 'علب من لون واحد' });
    expect(
      valueOf(editing({ quotations: [{ ...STORED, lines: [noted] }] }), `"${NOTES_OF_SECOND}"`),
    ).toBe('علب من لون واحد');
  });
});

describe('the figures', () => {
  it('are summed from what is typed, and say how far they are from the paper’s total', () => {
    creating();
    const figure = (label: string): string => {
      const html = creating();
      const at = html.indexOf(`<span>${ar(`${P}.totals.${label}`)}</span>`);
      return at === -1 ? 'none' : text(html.slice(at).split('</p>')[0] ?? '');
    };
    // Nothing is counted while nothing is typed: a dash, and not a zero.
    expect(figure('lines')).toBe(`${ar(`${P}.totals.lines`)}—`);
    expect(figure('computed')).toBe(`${ar(`${P}.totals.computed`)}—`);
    page.held = {};
    fillIn();
    expect(figure('lines')).toBe(`${ar(`${P}.totals.lines`)}${formatMoney(1450, 'EGP', 'ar')}`);
    expect(figure('computed')).toBe(
      `${ar(`${P}.totals.computed`)}${formatMoney(1596, 'EGP', 'ar')}`,
    );
    expect(differenceOf(creating())).toBe(ar(`${P}.totals.matches`));
    // How many lines are offered, and how far the total is, are heard as they change.
    expect(creating().match(/<p[^>]* role="status"|<p role="status"/gu)).toHaveLength(2);
    const coloured = (html: string): boolean =>
      /data-quotation-difference="" class="[^"]*text-amber-600/u.test(html);
    expect(coloured(creating())).toBe(false);
    for (const [total, words] of [
      ['1590', 'above'],
      ['1600.50', 'below'],
    ] as const) {
      type('quotation-total', total);
      const away = Math.abs(1596 - Number(total));
      expect(differenceOf(creating())).toBe(
        ar(`${P}.totals.${words}`, { difference: isolatedLabel(formatMoney(away, 'EGP', 'ar')) }),
      );
      expect(coloured(creating())).toBe(true);
    }
    type('quotation-total', '');
    expect(differenceOf(creating())).toBe('');
    // Past the largest amount together, though each box alone holds one that is allowed.
    type('quotation-tax', String(MONEY_MAX_AMOUNT));
    const html = creating();
    expect(differenceOf(html)).toBe(ar(`${P}.refusals.totalTooLarge`));
    expect(html).not.toContain(ar(`${P}.errors.amount`));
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
    // Those five and no other: neither an adjustment nor its notes are owed while there is none.
    expect(html.split('data-field-missing="true"')).toHaveLength(6);
    type('quotation-adjustment', '50');
    expect(creating().split('data-field-missing="true"')).toHaveLength(7);
    type('quotation-adjustment', '.');
    expect(creating().split('data-field-missing="true"')).toHaveLength(7);
    type('quotation-adjustment', '');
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
      '<MissingFieldsBanner missing={required.missing} attempt={required.attempt} />',
    );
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

  it('holds back a paper filled in whole while its file is of another type, or was taken off', () => {
    fillIn();
    for (const chosen of [[file('offer.docx', 'application/msword')], []]) {
      pick(...chosen);
      creating();
      page.submit?.();
      expect(upload).not.toHaveBeenCalled();
      expect(creating()).toContain('data-field-missing="true"');
      page.held.useRequiredFields = [];
    }
  });
});

/** The alert's way to the RFQ's quotations, at its end. */
const QUOTATIONS_LINK = /<a [^>]*href="\/administration\/rfqs\/rfq-1"[^>]*>[^<]*<\/a><\/div>/u;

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
    const unread = refusedBy(
      [{ field: 'file', code: 'INVALID' }],
      ErrorCodes.VALIDATION_FAILED,
      400,
    );
    // Above the form only what the server said of the file, and only when it is more than its place says.
    for (const [error, above, words] of [
      [offline, null, `${P}.uploadFailed`],
      [new ApiError(ErrorCodes.INTERNAL, 'x', 500), null, `${P}.uploadFailed`],
      [unread, null, `${R}.refusals.fileMissing`],
      [tooBig, errorMessage(tooBig, 'ar'), `${P}.uploadFailed`],
    ] as const) {
      page.held = {};
      record.mockClear();
      upload.mockRejectedValueOnce(error);
      fillIn();
      page.submit?.();
      await settled();
      const html = creating();
      expect(html).toContain(ar(words));
      expect(alertOf(html)).toBe(above);
      expect(record).not.toHaveBeenCalled();
      pick(file('offer-again.pdf'));
      expect(creating()).not.toContain(ar(words));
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
    expect(html).toMatch(QUOTATIONS_LINK);
    // Bidding closed meanwhile is all that is left to say.
    const closed = creating({ rfq: rfqDetail({ status: 'evaluating' }) });
    expect(alertOf(closed)).toBe(ar(`${P}.editor.closedMeanwhile`));
    expect(closed).not.toMatch(QUOTATIONS_LINK);
    // Everything typed is still there for whoever finds it was not.
    expect(valueOf(html, 'id="quotation-total"')).toBe('1596');
    // One that never left was stored by nobody: there is nothing to look for.
    const unsent = await unanswered(false);
    record.mockRejectedValue(unsent);
    creating();
    page.submit?.();
    await settled();
    const kept = creating();
    expect(alertOf(kept)).toBe(errorMessage(unsent, 'ar'));
    expect(kept).not.toMatch(QUOTATIONS_LINK);
  });

  it('that the server failed on may have been stored too: it says so, over the quotation it finds', async () => {
    upload.mockResolvedValue(quotationFile());
    record.mockRejectedValue(new ApiError(ErrorCodes.INTERNAL, 'x', 500));
    fillIn();
    page.submit?.();
    await settled();
    expect(alertOf(creating())).toBe(ar(`${P}.recordUnknown`));
    // The re-read brings the buyer's own quotation: its supplier is taken, and the page says why it may be.
    const html = creating({ quotations: [STORED] });
    expect(html).toContain(ar(`${P}.refusals.supplierTaken`));
    expect(alertOf(html)).toBe(ar(`${P}.recordUnknown`));
    expect(html).toMatch(QUOTATIONS_LINK);
    // Another press sends nothing, and still says it.
    record.mockClear();
    page.submit?.();
    await settled();
    const again = creating({ quotations: [STORED] });
    expect(record).not.toHaveBeenCalled();
    expect(alertOf(again)).toBe(ar(`${P}.recordUnknown`));
    expect(again).toMatch(QUOTATIONS_LINK);
  });

  it('refused for what a box holds says it there until the box is changed, and never of another line', async () => {
    upload.mockResolvedValue(quotationFile());
    record.mockRejectedValue(
      refusedBy([
        { field: 'lines.0.offeredQty', code: 'qtyTooLarge' },
        { field: 'lines.0.unitPrice', code: 'tooLarge' },
        { field: 'lines.0.rfqLineId', code: 'unknownLine' },
        { field: 'notes', code: 'required' },
        { field: 'total', code: 'mismatch' },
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
    for (const refused of ['qtyTooLarge', 'lineTooLarge', 'unknownLine']) {
      expect(cardOf(html, SECOND), refused).toContain(ar(`${P}.refusals.${refused}`));
      expect(cardOf(html, FIRST), refused).not.toContain(ar(`${P}.refusals.${refused}`));
    }
    // Its details stand at their boxes, so the box above says the code's own sentence.
    expect(alertOf(html)).toBe(errorMessage(refusedBy([]), 'ar'));
    expect(html).not.toMatch(QUOTATIONS_LINK);
    expect(html).toContain(ar(`${P}.refusals.mismatch`));
    // The form asks for the notes itself, so their own refusal is drawn and seldom met.
    expect(SOURCE).toContain('error={wordAt({ notes: true })}');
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
      ['id="quotation-tax"', '196'],
      ['id="quotation-total"', '1596'],
      [`aria-label="${boxOf(2, 'unitPrice')}"`, '50'],
      [`aria-label="${boxOf(1, 'leadTimeDays')}"`, '7'],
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

  it('says of its file its name, size, day and scan, and why it cannot be replaced', () => {
    const cardWith = (
      scanStatus: AdministrationQuotationDto['quotationFile']['scanStatus'],
      replaceFile: AdministrationQuotationDto['availableActions'][number] | null,
    ): string => {
      page.held = {};
      const html = editing({
        quotations: [
          quotation({
            quotationFile: quotationFile({ scanStatus }),
            availableActions: [act('edit', EDIT), ...(replaceFile === null ? [] : [replaceFile])],
          }),
        ],
      });
      const from = html.indexOf(ar(`${P}.sections.file`));
      return text(`<p>${html.slice(from, html.indexOf(ar(`${P}.sections.details`)))}`);
    };
    const attachments = 'administration.purchaseRequests.attachments';
    const said = [
      ar(`${P}.sections.file`),
      'offer-first.pdf',
      ar(`${attachments}.size.kb`, { size: formatNumber(180, 'ar') }),
      ar(`${P}.file.uploadedOn`, { date: formatDate(STORED.quotationFile.uploadedAt, 'ar') }),
    ].join('');
    const open = ar(`${P}.acts.openFile`);
    const other = ar(`${P}.acts.replaceFile`);
    const swap = (): Drawn | undefined => page.buttons.find((props) => named(props, other));
    expect(cardWith('clean', act('replaceFile', EDIT))).toBe(`${said}${open}${other}`);
    expect(swap()).toMatchObject({ disabled: false });
    expect(swap()).not.toHaveProperty('title');
    // A file still being scanned does not open, and says so.
    expect(cardWith('pending', act('replaceFile', EDIT, 'outOfReach'))).toBe(
      `${said}${ar(`${attachments}.scan.pending`)}${other}`,
    );
    expect(swap()).toMatchObject({ disabled: true, title: ar(`${R}.reasons.outOfReach`) });
    const gone = ar(`${P}.reasons.fileUnavailable`);
    expect(cardWith(null, act('replaceFile', EDIT, 'fileUnavailable'))).toBe(
      `${said}${ar(`${attachments}.scan.unavailable`)}${gone} ${ar(`${P}.fileWayOut`)}${other}`,
    );
    expect(swap()).toMatchObject({ disabled: true, title: gone });
    expect(cardWith('clean', null)).toBe(`${said}${open}`);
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

describe('a refusal of an edit', () => {
  it('that sent no line is about the stored ones, in the order they were stored', async () => {
    const read = { quotations: [{ ...STORED, lines: [...STORED.lines].reverse() }] };
    update.mockRejectedValueOnce(refusedBy([{ field: 'lines.0.unitPrice', code: 'tooLarge' }]));
    editing(read);
    type('quotation-reference', 'Q-119');
    editing(read);
    page.submit?.();
    await settled();
    const html = editing(read);
    expect(cardOf(html, SECOND)).toContain(ar(`${P}.refusals.lineTooLarge`));
    expect(cardOf(html, FIRST)).not.toContain(ar(`${P}.refusals.lineTooLarge`));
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
    let answer: (quotations: AdministrationQuotationDto[]) => void = () => undefined;
    list.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    press(ar('common.retry'));
    await vi.waitFor(() => expect(list).toHaveBeenCalledTimes(2));
    // The file's dialog is told the same of what the page shows.
    expect(dialog.mock.lastCall?.[0]).toMatchObject({ unread: true, rereading: false });
    editing();
    expect(page.buttons.find((props) => named(props, ar('common.retry')))).toMatchObject({
      loading: true,
    });
    expect(dialog.mock.lastCall?.[0]).toMatchObject({ unread: true, rereading: true });
    answer([NEWER]);
    await vi.waitFor(() => expect(alertOf(editing())).toBe(ar(`${P}.editor.stale`)));
    const html = editing({ quotations: [NEWER] });
    expect(valueOf(html, 'id="quotation-payment"')).toBe('آجل ثلاثون يومًا');
    expect(valueOf(html, 'id="quotation-delivery"')).toBe('التسليم بالمخزن');
    expect(html).not.toContain(ar('common.retry'));
  });

  it('takes the words of the last save back on the next press, the retry with them', async () => {
    list.mockRejectedValueOnce(new ApiError(ErrorCodes.INTERNAL, 'x', 500));
    refusedAsStale();
    await vi.waitFor(() => expect(alertOf(editing())).toBe(ar(`${P}.editor.staleUnread`)));
    update.mockReturnValueOnce(new Promise(() => undefined));
    page.submit?.();
    const html = editing();
    expect(alertOf(html)).toBeNull();
    // Refused for something else now, it offers no re-read of a quotation that did not move.
    const refusal = new ApiError(ErrorCodes.INTERNAL, 'x', 500);
    update.mockRejectedValueOnce(refusal);
    page.submit?.();
    await vi.waitFor(() => expect(alertOf(editing())).toBe(errorMessage(refusal, 'ar')));
    expect(editing()).not.toContain(ar('common.retry'));
  });

  it('of this reader’s own, whose answer was lost, takes a value put back since for a change', async () => {
    const lost = await unanswered();
    update.mockRejectedValueOnce(lost);
    editing();
    type('quotation-reference', 'Q-119');
    editing();
    page.submit?.();
    await settled();
    // An edit adds nothing to the RFQ: its words are the shared ones, which say to check first.
    expect(alertOf(editing())).toBe(errorMessage(lost, 'ar'));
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

  it('takes nothing a refused save sent for its own: the same value from another buyer is theirs', async () => {
    update.mockRejectedValueOnce(refusedBy([{ field: 'notes', code: 'required' }]));
    editing();
    type('quotation-reference', 'Q-119');
    editing();
    page.submit?.();
    await settled();
    editing();
    type('quotation-reference', 'Q-118');
    editing();
    type('quotation-delivery', 'التسليم بالمخزن');
    editing();
    const theirs = { ...STORED, version: 5, supplierQuoteRef: 'Q-119' };
    list.mockResolvedValue([theirs]);
    update.mockRejectedValueOnce(stale);
    page.submit?.();
    await vi.waitFor(() => expect(alertOf(editing())).toBe(ar(`${P}.editor.stale`)));
    expect(valueOf(editing({ quotations: [theirs] }), 'id="quotation-reference"')).toBe('Q-119');
  });

  it('forgets what was sent unanswered once it has merged: the same value from another buyer is theirs', async () => {
    update.mockRejectedValueOnce(await unanswered());
    editing();
    type('quotation-reference', 'Q-119');
    editing();
    page.submit?.();
    await settled();
    editing();
    type('quotation-reference', 'Q-118');
    editing();
    type('quotation-delivery', 'التسليم بالمخزن');
    editing();
    const saveRefused = async (now: AdministrationQuotationDto): Promise<string> => {
      list.mockResolvedValue([now]);
      update.mockRejectedValueOnce(stale);
      page.submit?.();
      await settled();
      return editing({ quotations: [now] });
    };
    // It had not been stored: the other save left the reference as it was, and the next one changed it.
    const first = await saveRefused({ ...STORED, version: 5 });
    expect(valueOf(first, 'id="quotation-reference"')).toBe('Q-118');
    const second = await saveRefused({ ...STORED, version: 6, supplierQuoteRef: 'Q-119' });
    expect(valueOf(second, 'id="quotation-reference"')).toBe('Q-119');
    expect(valueOf(second, 'id="quotation-delivery"')).toBe('التسليم بالمخزن');
  });
});

describe('a save, its press and its page', () => {
  const REFUSALS = 'administration.purchaseRequests.refusals';
  type Answer = AdministrationQuotationDto | undefined;
  type Uploaded = Awaited<ReturnType<typeof rfqsApi.uploadQuotationFile>>;
  /** An answer the case gives when it wants to. */
  const waiting = <T,>() => {
    const at = {} as { resolve: (value: T) => void; reject: (reason: unknown) => void };
    const promise = new Promise<T>((resolve, reject) => Object.assign(at, { resolve, reject }));
    return { promise, ...at };
  };
  /** The page drawn afresh for a reader who is on it, ready to be saved. */
  const opened = (draw: () => unknown): void => {
    page.held = {};
    page.here.current = true;
    draw();
  };
  const changed = (): void => {
    editing();
    type('quotation-reference', 'Q-119');
    editing();
  };
  /** The reader leaves; what the page held then, on which nothing may be put from now on. */
  const leave = (): unknown[] => {
    page.here.current = false;
    return [...(page.held.EditorForm ?? [])];
  };
  const toastOf = (title: 'notDoneTitle' | 'unconfirmedTitle', of: string): string =>
    ar(`${REFUSALS}.${title}`, { act: ar(`${P}.editor.${of}`) });
  /** What names a quotation once its page is gone: the RFQ, and the supplier chosen or stored. */
  const named = (supplier: string): string => `RFQ-2026-000007 — ${isolatedLabel(supplier)}: `;
  const [FIRST_ONE, SECOND_ONE] = [named('المورد الأول'), named('المورد الثاني')];

  it('sends one alone of two presses, however soon the second comes', async () => {
    const uploading = waiting<Uploaded>();
    const saving = waiting<Answer>();
    upload.mockReturnValue(uploading.promise);
    record.mockReturnValue(saving.promise);
    opened(fillIn);
    // Both of the same drawing: the button is not drawn as busy yet.
    page.submit?.();
    page.submit?.();
    await settled();
    uploading.resolve(quotationFile());
    await settled();
    // Its file is up and its record is out: a press now would upload the file again.
    page.submit?.();
    saving.resolve(quotation());
    await settled();
    // Taken, the page is on its way out.
    page.submit?.();
    await settled();
    expect(upload).toHaveBeenCalledOnce();
    expect(record).toHaveBeenCalledOnce();
    expect(page.navigate).toHaveBeenCalledOnce();

    const editSaving = waiting<Answer>();
    update.mockReturnValue(editSaving.promise);
    opened(changed);
    page.submit?.();
    page.submit?.();
    await settled();
    editSaving.resolve(quotation());
    await settled();
    page.submit?.();
    await settled();
    expect(update).toHaveBeenCalledOnce();
    expect(page.navigate).toHaveBeenCalledTimes(2);
  });

  it('taken after the reader left says so, and takes them nowhere', async () => {
    for (const [draw, out, outcome] of [
      [fillIn, record, 'quotationRecorded'],
      [changed, update, 'quotationSaved'],
    ] as const) {
      for (const [answer, words] of [
        [quotation(), [ar(`${R}.outcomes.${outcome}`)]],
        // Out of their reach by then, they are told: the home is not where they were going either.
        [undefined, [ar(`${R}.outcomes.${outcome}`), ar(`${R}.outcomes.gone`)]],
      ] as const) {
        const saving = waiting<Answer>();
        upload.mockResolvedValue(quotationFile());
        out.mockReset().mockReturnValue(saving.promise);
        success.mockClear();
        opened(draw);
        page.submit?.();
        await vi.waitFor(() => expect(out).toHaveBeenCalled());
        leave();
        saving.resolve(answer);
        await settled();
        expect(success.mock.calls).toEqual([words]);
      }
    }
    expect(page.navigate).not.toHaveBeenCalled();
    expect(failed).not.toHaveBeenCalled();
  });

  it('left while its file goes up is recorded all the same, and said', async () => {
    const uploading = waiting<Uploaded>();
    upload.mockReturnValue(uploading.promise);
    record.mockResolvedValue(quotation());
    opened(fillIn);
    page.submit?.();
    await vi.waitFor(() => expect(upload).toHaveBeenCalled());
    const left = leave();
    uploading.resolve({ ...quotationFile(), fileId: 'f-9' });
    await settled();
    expect(record).toHaveBeenCalledExactlyOnceWith(
      'rfq-1',
      expect.objectContaining({ fileId: 'f-9' }),
    );
    expect(success).toHaveBeenCalledExactlyOnceWith(ar(`${R}.outcomes.quotationRecorded`));
    expect(page.held.EditorForm).toEqual(left);
    expect(page.navigate).not.toHaveBeenCalled();
  });

  it('whose upload failed after they left recorded nothing, and says so with why', async () => {
    const tooBig = new ApiError(ErrorCodes.PAYLOAD_TOO_LARGE, 'x', 413);
    const unread = refusedBy(
      [{ field: 'file', code: 'INVALID' }],
      ErrorCodes.VALIDATION_FAILED,
      400,
    );
    const uploadFailed = ar(`${P}.uploadFailed`);
    for (const [error, words] of [
      // No answer came to the upload, and still it is known that nothing was recorded.
      [new TypeError('Failed to fetch'), uploadFailed],
      [new ApiError(ErrorCodes.INTERNAL, 'x', 500), uploadFailed],
      [unread, ar(`${R}.refusals.fileMissing`)],
      [tooBig, `${uploadFailed} ${errorMessage(tooBig, 'ar')}`],
    ] as const) {
      const uploading = waiting<Uploaded>();
      upload.mockReturnValue(uploading.promise);
      failed.mockClear();
      opened(fillIn);
      page.submit?.();
      const left = leave();
      uploading.reject(error);
      await settled();
      expect(failed).toHaveBeenCalledExactlyOnceWith(
        toastOf('notDoneTitle', 'newTitle'),
        `${FIRST_ONE}${words}`,
      );
      expect(page.held.EditorForm).toEqual(left);
    }
    expect(record).not.toHaveBeenCalled();
    expect(page.navigate).not.toHaveBeenCalled();
  });

  it('refused or unanswered after they left is said by its name with why, and put on no page', async () => {
    const onLine = (n: number, words: string): string =>
      ar(`${REFUSALS}.onLine`, { n: formatNumber(n, 'ar'), words: ar(`${P}.refusals.${words}`) });
    /** The second supplier's, whose first line is not offered: the server's first is the form's second. */
    const secondAlone = (): void => {
      fillIn();
      type('quotation-supplier', secondSupplier.supplierId);
      creating();
      for (const box of ['offeredQty', 'unitPrice', 'leadTimeDays'] as const) {
        type(boxOf(1, box), '');
        creating();
      }
      type('quotation-total', '396');
      creating();
    };
    const lost = await unanswered();
    const crashed = new ApiError(ErrorCodes.INTERNAL, 'x', 500);
    const tooMuch = refusedBy([{ field: 'lines.0.offeredQty', code: 'qtyTooLarge' }]);
    const used = refusedBy([{ field: 'fileId', code: 'fileUnavailable' }]);
    for (const [draw, out, of, error, title, words] of [
      [
        secondAlone,
        record,
        'newTitle',
        tooMuch,
        'notDoneTitle',
        `${SECOND_ONE}${onLine(2, 'qtyTooLarge')}`,
      ],
      [
        fillIn,
        record,
        'newTitle',
        used,
        'notDoneTitle',
        `${FIRST_ONE}${ar(`${P}.refusals.fileUnavailable`)}`,
      ],
      [
        fillIn,
        record,
        'newTitle',
        lost,
        'unconfirmedTitle',
        `${FIRST_ONE}${ar(`${P}.recordUnknown`)}`,
      ],
      [
        changed,
        update,
        'editTitle',
        tooMuch,
        'notDoneTitle',
        `${FIRST_ONE}${onLine(1, 'qtyTooLarge')}`,
      ],
      [
        changed,
        update,
        'editTitle',
        crashed,
        'unconfirmedTitle',
        `${FIRST_ONE}${ar(`${REFUSALS}.unconfirmed`)}`,
      ],
    ] as const) {
      const saving = waiting<Answer>();
      upload.mockResolvedValue(quotationFile());
      out.mockReset().mockReturnValue(saving.promise);
      failed.mockClear();
      opened(draw);
      page.submit?.();
      await vi.waitFor(() => expect(out).toHaveBeenCalled());
      const left = leave();
      saving.reject(error);
      await settled();
      expect(failed).toHaveBeenCalledExactlyOnceWith(toastOf(title, of), words);
      expect(page.held.EditorForm).toEqual(left);
    }
    expect(page.navigate).not.toHaveBeenCalled();
    expect(list).not.toHaveBeenCalled();
  });

  it('refused as stale to a reader who left is said once, and the quotation is not read for them', async () => {
    const moved = [
      toastOf('notDoneTitle', 'editTitle'),
      `${FIRST_ONE}${ar(`${REFUSALS}.movedBefore`)}`,
    ] as const;
    const saving = waiting<Answer>();
    update.mockReturnValue(saving.promise);
    opened(changed);
    page.submit?.();
    leave();
    saving.reject(stale);
    await settled();
    expect(failed).toHaveBeenCalledExactlyOnceWith(...moved);
    expect(list).not.toHaveBeenCalled();
    // Left while it was being read again, whether it could be or not: nothing is put on the page.
    for (const answer of ['resolve', 'reject'] as const) {
      const reading = waiting<AdministrationQuotationDto[]>();
      update.mockReset().mockRejectedValue(stale);
      list.mockReset().mockReturnValue(reading.promise);
      failed.mockClear();
      opened(changed);
      page.submit?.();
      await vi.waitFor(() => expect(list).toHaveBeenCalledOnce());
      const left = leave();
      reading[answer]([{ ...STORED, version: 5 }]);
      await settled();
      expect(failed).toHaveBeenCalledExactlyOnceWith(...moved);
      expect(page.held.EditorForm).toEqual(left);
    }
    // Its file's replacement, refused so after they left, is said by its own dialog.
    list.mockClear();
    failed.mockClear();
    opened(editing);
    const left = leave();
    dialog.mock.lastCall?.[0].onStale?.(stale);
    await settled();
    expect(list).not.toHaveBeenCalled();
    expect(failed).not.toHaveBeenCalled();
    expect(page.held.EditorForm).toEqual(left);
    // And one that was taken by then takes them nowhere, out of their reach or not: its dialog has said so.
    for (const answered of [undefined, { ...STORED, version: 5 }]) {
      dialog.mock.lastCall?.[0].onReplaced?.(answered);
    }
    expect(page.held.EditorForm).toEqual(left);
    expect(page.navigate).not.toHaveBeenCalled();
  });

  it('refused as stale after one no answer came to is not called refused: that one may be what moved it', async () => {
    update.mockRejectedValueOnce(await unanswered());
    opened(changed);
    page.submit?.();
    await settled();
    const saving = waiting<Answer>();
    update.mockReturnValue(saving.promise);
    editing();
    page.submit?.();
    leave();
    saving.reject(stale);
    await settled();
    expect(failed).toHaveBeenCalledExactlyOnceWith(
      toastOf('unconfirmedTitle', 'editTitle'),
      `${FIRST_ONE}${ar(`${REFUSALS}.unconfirmed`)}`,
    );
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
    expect(SOURCE).toMatch(
      /if \(failure !== null\) \{\s+\(alertRef\.current \?\? fileRef\.current\)\?\.scrollIntoView\?\.\(\{ block: 'nearest' \}\);\s+\}\s+\}, \[failure\]\);/u,
    );
    // Each is where the page draws what it names.
    for (const place of ['alertRef', 'fileRef', 'noLineRef', 'differenceRef']) {
      expect(SOURCE, place).toContain(`ref={${place}}`);
    }
    // The two sentences that take the focus can hold it.
    expect(
      SOURCE.match(/ref=\{(?:noLineRef|differenceRef)\}\s+(?:role="status"\s+)?tabIndex=\{-1\}/gu),
    ).toHaveLength(2);
  });
});
