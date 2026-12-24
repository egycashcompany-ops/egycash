// The card of an RFQ's quotations (P3.W2), proven against what it draws: the counts, and who may record
// one told how while there is none; each quotation in the server's order with its supplier, its figures,
// its file and who withdrew it and why; the acts the server lists, each running what it names; and the
// two dialogs on a row — the withdrawal, whose reason is always asked, and the file's replacement. Each
// sends the version its row now has, says a refusal in its own box beside what it is about, says nothing
// of a quotation that moved and waits until the list has been read again, never says the page shows it
// while it could not be, and closes once its act is gone.
//
// The suite runs in node with no DOM, so nothing is pressed in a page. The states of the card's own
// components are kept in `page.held` from one drawing to the next, each known by the component that asks
// for it, which the call's own stack names; and the buttons, the frame, the picker and the reason's box
// are watched: a case runs what a press would run, and draws the card again over what it left.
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
  type AdministrationQuotationDto,
  type AdministrationRfqDetailDto,
} from '@ecms/contracts';
import { directoryKey } from '../../../platform/directory';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatDate, formatMoney } from '../../../shared/lib/format';
import { toast } from '../../../shared/ui/toast/toast-store';
import * as rfqsApi from '../api/rfqs-api';
import { REASON_MAX } from '../lib/purchase-request-form';
import { formatYmd } from '../lib/purchase-request-view';
import { act } from '../purchase-request-fixtures';
import {
  quotation,
  quotationFile,
  quotationSupplier,
  rfqDetail,
  secondSupplier,
} from '../rfq-fixtures';
import { ar, renderScreen, text } from '../screen-fixtures';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
import { ModuleFileViewer } from './ModuleFileViewer';
import { isolatedLabel } from './PurchaseRequestAttachments';
import { QuotationsCard } from './QuotationsCard';
import { ReplaceQuotationFileDialog } from './ReplaceQuotationFileDialog';

const doc = vi.hoisted(() => ({ body: { is: 'body' }, activeElement: null as unknown }));
(globalThis as Record<string, unknown>).document = doc;
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});
const page = vi.hoisted(() => ({
  navigate: vi.fn(),
  /** What each kept component's states hold, in the order a drawing asks for them. */
  held: {} as Record<string, unknown[]>,
  asked: {} as Record<string, number>,
  /** The effects of the last drawing, by the component or the hook whose they are. */
  effects: {} as Record<string, (() => unknown)[]>,
  buttons: [] as Record<string, unknown>[],
  /** The picker and the reason's box, as the last drawing drew them. */
  picker: null as Record<string, unknown> | null,
  box: null as Record<string, unknown> | null,
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  const callerOf = (hook: string): string =>
    /\n\s+at (\w+)/u.exec(
      (new Error().stack ?? '').replace(new RegExp(`^[^]*?${hook}.*`, 'u'), ''),
    )?.[1] ?? '';
  const KEPT = [
    'QuotationRow',
    'WithdrawQuotationDialog',
    'ReplaceQuotationFileDialog',
    'useRefusedPress',
  ];
  /** The place this drawing's next ask of `key` has among what it holds. */
  const slot = (key: string, initial: unknown): [unknown[], number] => {
    const held = (page.held[key] ??= []);
    const at = page.asked[key] ?? 0;
    page.asked[key] = at + 1;
    if (at === held.length) held.push(initial);
    return [held, at];
  };
  return {
    ...actual,
    useRef: (initial: unknown) => {
      const caller = callerOf('useRef');
      if (!['QuotationRow', 'useRefusedPress'].includes(caller)) return actual.useRef(initial);
      const [held, at] = slot(`${caller}:refs`, { current: initial });
      return held[at];
    },
    useState: (initial: unknown) => {
      const caller = callerOf('useState');
      if (!KEPT.includes(caller)) return actual.useState(initial);
      const [held, at] = slot(caller, initial);
      return [
        held[at],
        (next: unknown) =>
          (held[at] =
            typeof next === 'function' ? (next as (was: unknown) => unknown)(held[at]) : next),
      ];
    },
    useEffect: (effect: () => unknown) =>
      void (page.effects[callerOf('useEffect')] ??= []).push(effect),
  };
});
vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useNavigate: () => page.navigate,
}));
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
vi.mock('../../../shared/ui/form', async (importOriginal) => {
  const actual = await importOriginal<typeof FormModule>();
  const { createElement } = await vi.importActual<typeof ReactModule>('react');
  return {
    ...actual,
    Textarea: (props: Parameters<typeof actual.Textarea>[0]) => {
      page.box = { ...props };
      return createElement(actual.Textarea, props);
    },
  };
});
vi.mock('../../../shared/ui/FileUpload', async () => {
  const { createElement } = await vi.importActual<typeof ReactModule>('react');
  return {
    FileUpload: (props: Record<string, unknown>) => {
      page.picker = props;
      return createElement('div', { 'data-picker': '' });
    },
  };
});
vi.mock('./AdministrationDialogFrame', async (importOriginal) => {
  const actual = await importOriginal<{ AdministrationDialogFrame: (props: never) => unknown }>();
  return { ...actual, AdministrationDialogFrame: vi.fn(actual.AdministrationDialogFrame) };
});
vi.mock('./ModuleFileViewer', async (importOriginal) => {
  const actual = await importOriginal<{ ModuleFileViewer: (props: never) => unknown }>();
  return { ...actual, ModuleFileViewer: vi.fn(actual.ModuleFileViewer) };
});
vi.mock('../api/rfqs-api', async (importOriginal) => ({
  ...(await importOriginal<typeof rfqsApi>()),
  withdrawQuotation: vi.fn(),
  replaceQuotationFile: vi.fn(),
  fetchQuotationFile: vi.fn(),
}));

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'QuotationsCard.tsx'), 'utf8');
const REPLACE = readFileSync(join(HERE, 'ReplaceQuotationFileDialog.tsx'), 'utf8');

const P = 'administration.rfqs';
const Q = `${P}.quotations`;
const EDIT = 'administrationRfq.edit';
const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
const withdraw = vi.mocked(rfqsApi.withdrawQuotation);
const replace = vi.mocked(rfqsApi.replaceQuotationFile);
const refetch = vi.fn(() => Promise.resolve());

beforeEach(() => {
  page.held = {};
  vi.clearAllMocks();
});

const personOf = (userId: string, name: string) =>
  [
    directoryKey(userId),
    {
      userId,
      displayName: { ar: name, en: name },
      avatarFileId: null,
      jobTitle: null,
      department: null,
      branch: null,
      active: true,
      workEmail: null,
    },
  ] as const;

const LISTED = [act('edit', EDIT), act('replaceFile', EDIT), act('withdraw', EDIT)];
const FULL = quotation({ availableActions: LISTED });

interface Read {
  error?: unknown;
  isFetching?: boolean;
  rfq?: Partial<AdministrationRfqDetailDto>;
}
const drawn = (
  /** Null before any read of it answered. */
  list: AdministrationQuotationDto[] | null = [FULL],
  { error = null, isFetching = false, rfq = {} }: Read = {},
): string => {
  page.asked = {};
  page.effects = {};
  page.buttons = [];
  page.picker = null;
  page.box = null;
  const html = renderScreen({
    element: (
      <QuotationsCard
        rfq={rfqDetail(rfq)}
        read={{ data: list ?? undefined, error, isFetching, refetch }}
        className="lg:col-span-3"
      />
    ),
    route: '/',
    path: '/',
    keys: [EDIT],
    seed: [personOf('u-buyer', 'مسؤولة المشتريات'), personOf('u-lead', 'مدير المشتريات')],
  });
  // What a dialog holds of a refused press goes as it closes, whatever the case is about.
  page.effects.useRefusedPress?.forEach((run) => run());
  return html;
};

/** Presses the button whose `by` is `value`. */
const press = (by: string, value: unknown): void => {
  const button = page.buttons.find((props) => props[by] === value);
  if (button === undefined) throw new Error(`no button ${by}=${String(value)}`);
  (button.onClick as () => void)();
};
/** What was entered in a row's dialog goes as it closes, by its own effect. */
const settles = (which: string): void => void page.effects[which]?.[0]?.();
/** The frame of the dialog now open. */
const frame = (): Parameters<typeof AdministrationDialogFrame>[0] => {
  const open = vi
    .mocked(AdministrationDialogFrame)
    .mock.calls.map(([props]) => props)
    .filter((props) => props.open);
  const last = open.at(-1);
  if (last === undefined) throw new Error('no dialog is open');
  return last;
};
const isOpen = (html: string): boolean => /<div[^>]*role="dialog"/u.test(html);
const alertOf = (html: string): string | null => {
  const said = /data-administration-refusal=""[^>]*>([\s\S]*?)<\/(?:p|div)>/u.exec(html)?.[1];
  return said === undefined ? null : text(said);
};
const rowsOf = (html: string): string[] => html.split('data-quotation="').slice(1);
const refusedBy = (code: string, field: string, detail: string, status = 422): ApiError =>
  new ApiError(code, 'server english', status, [
    { field, code: detail, message: 'server english' },
  ]);
const stale = new ApiError(ErrorCodes.STALE_DOCUMENT, 'server english', 409);

describe('the card', () => {
  it('counts what was recorded, and what was withdrawn once any was, in the reader’s digits', () => {
    const first = drawn([quotation(), quotation({ id: 'q-2' })]);
    expect(first).toContain(ar(`${Q}.title`));
    expect(first).toContain(ar(`${Q}.count`, { count: '2' }));
    expect(first).not.toContain(ar(`${Q}.countWithdrawn`, { count: '0' }));
    const html = drawn([quotation(), quotation({ id: 'q-2', status: 'withdrawn' })]);
    expect(html).toContain(
      `${ar(`${Q}.count`, { count: '1' })} · ${ar(`${Q}.countWithdrawn`, { count: '1' })}`,
    );
  });

  it('says there is none, and how one is recorded to whom the server lists the act', () => {
    const recorder = drawn([], { rfq: { availableActions: [act('recordQuotation', EDIT)] } });
    expect(recorder).toContain(ar(`${Q}.empty`));
    // The sentence says it: no count of nothing beside the title.
    expect(recorder).not.toContain(ar(`${Q}.count`, { count: '0' }));
    const reader = drawn([]);
    expect(reader).toContain(ar(`${Q}.none`));
    expect(reader).not.toContain(ar(`${Q}.empty`));
    expect(rowsOf(reader)).toHaveLength(0);
  });

  it('waits for its first read, and says one that failed with its retry', () => {
    const waiting = drawn(null, { isFetching: true });
    expect(rowsOf(waiting)).toHaveLength(0);
    expect(waiting).not.toContain(ar('common.retry'));
    expect(page.buttons).toHaveLength(0);
    // The shared panel's own button, which nothing here can press.
    expect(drawn(null, { error: new Error('offline') })).toContain(ar('common.retry'));
    expect(SOURCE).toContain('<ErrorState error={error} onRetry={() => void refetch()} />');
    // What it held stays through a re-read that failed, and goes once one is refused.
    expect(rowsOf(drawn([FULL], { error: new Error('offline') }))).toHaveLength(1);
    expect(rowsOf(drawn([FULL], { error: new ApiError('GONE', 'x', 404) }))).toHaveLength(0);
  });

  it('keeps the server’s order', () => {
    const rows = rowsOf(
      drawn([
        quotation({ id: 'q-2', supplier: quotationSupplier(secondSupplier) }),
        quotation({ id: 'q-1' }),
      ]),
    );
    expect(rows.map((row) => row.slice(0, 3))).toEqual(['q-2', 'q-1']);
    expect(rows[0]).toContain('المورد الثاني');
  });
});

describe('a quotation’s row', () => {
  const said = (field: string, value: string): string => `${ar(`${Q}.fields.${field}`)}: ${value}`;
  /** Everything the first row says, in the order it says it. */
  const rowOf = (html: string): string => text(`<li data-quotation="${rowsOf(html)[0] ?? ''}`);

  it('says each fact once, under its name, and nothing under a name it has nothing for', () => {
    const file = [
      'offer-first.pdf',
      ar('administration.purchaseRequests.attachments.size.kb', { size: '180' }),
    ];
    const money = said('total', formatMoney(1596, 'EGP', 'ar'));
    const until = said('validUntil', formatYmd('2027-01-15', 'ar'));
    const at = said('receivedAt', formatDate(FULL.receivedAt, 'ar'));
    const squeezed = (parts: string[]): string => parts.join('').replace(/\s+/gu, '');
    const row = (over: Partial<AdministrationQuotationDto>): string =>
      squeezed([rowOf(drawn([quotation(over)]))]);
    expect(row({})).toBe(
      squeezed([
        'المورد الأول',
        ar(`${Q}.status.received`),
        'SUP-00001',
        said('reference', 'Q-118'),
        at,
        said('receivedBy', 'مسؤولة المشتريات'),
        money,
        until,
        ...file,
      ]),
    );
    const bare = {
      supplierQuoteRef: null,
      receivedByUserId: 'u-unknown',
      quotationFile: quotationFile({ scanStatus: 'pending' }),
    };
    expect(row(bare)).toBe(
      squeezed([
        'المورد الأول',
        ar(`${Q}.status.received`),
        'SUP-00001',
        at,
        money,
        until,
        ...file,
        ar('administration.purchaseRequests.attachments.scan.pending'),
      ]),
    );
    const gone = {
      status: 'withdrawn',
      withdrawnAt: '2026-12-08T09:00:00.000Z',
      withdrawnByUserId: 'u-lead',
      withdrawReason: 'طلب المورد سحبه',
    } as const;
    expect(row({ ...bare, ...gone })).toBe(
      squeezed([
        'المورد الأول',
        ar(`${Q}.status.withdrawn`),
        'SUP-00001',
        at,
        money,
        until,
        ...file,
        ar('administration.purchaseRequests.attachments.scan.pending'),
        said('withdrawnAt', formatDate(gone.withdrawnAt, 'ar')),
        said('withdrawnBy', 'مدير المشتريات'),
        said('withdrawReason', gone.withdrawReason),
      ]),
    );
    // A name the directory does not give is left out with its label.
    expect(row({ ...bare, ...gone, withdrawnByUserId: 'u-unknown' })).not.toContain(
      `${ar(`${Q}.fields.withdrawnBy`)}:`,
    );
  });

  it('writes each in its own direction, and its file’s name whole for who asks', () => {
    const html = drawn([quotation({ status: 'withdrawn', withdrawnByUserId: 'u-lead' })]);
    expect(html).toMatch(/<span dir="ltr"[^>]*>SUP-00001<\/span>/u);
    expect(html).toMatch(/<span dir="auto"[^>]*>Q-118<\/span>/u);
    expect(html).toContain('<span dir="auto">مسؤولة المشتريات</span>');
    expect(html).toContain('<span dir="auto">مدير المشتريات</span>');
    // Cut at its own end when it is long: an Arabic one's beginning is at its right.
    expect(html).toMatch(/<span dir="auto"[^>]*title="offer-first\.pdf">offer-first\.pdf<\/span>/u);
    const open = ar(`${Q}.acts.openFile`);
    expect(page.buttons.find((props) => 'data-quotation-file' in props)).toMatchObject({
      'aria-label': `${open} — المورد الأول`,
      title: open,
    });
    // No empty place is kept for acts a reader does not have.
    expect(html).not.toMatch(/<div class="[^"]*"><\/div>/u);
  });

  it('says what its paper says: who, by what reference, when and by whom, how much and until when', () => {
    const html = drawn();
    expect(html).toMatch(/<span[^>]* dir="auto" class="[^"]*truncate[^"]*" title="المورد الأول">/u);
    expect(html).toContain(ar(`${Q}.status.received`));
    expect(html).toContain('>Q-118</span>');
    expect(html).toContain(formatDate(FULL.receivedAt, 'ar'));
    expect(html).toContain('مسؤولة المشتريات');
    // Money in Latin digits, whoever reads it.
    expect(formatMoney(1596, 'EGP', 'ar')).toMatch(/1,596/u);
    expect(html).toContain(formatMoney(1596, 'EGP', 'ar'));
    // No tax stands beside it, and the award's own total is before tax: the word tells the two apart.
    expect(ar(`${P}.quotations.fields.total`)).toContain('شامل الضريبة');
    expect(html).toContain(formatYmd('2027-01-15', 'ar'));
    expect(html).not.toContain(ar(`${P}.comparison.marks.expired`));
    expect(drawn([quotation({ expired: true })])).toContain(ar(`${P}.comparison.marks.expired`));
    expect(drawn([quotation({ supplierQuoteRef: null })])).not.toContain(
      `${ar(`${Q}.fields.reference`)}:`,
    );
  });

  it('withdrawn keeps its figures, says who withdrew it, when and why, and nothing of its validity', () => {
    const html = drawn([
      quotation({
        status: 'withdrawn',
        expired: true,
        withdrawnAt: '2026-12-08T09:00:00.000Z',
        withdrawnByUserId: 'u-lead',
        withdrawReason: 'طلب المورد سحبه',
      }),
    ]);
    expect(html).toContain(formatMoney(1596, 'EGP', 'ar'));
    expect(html).toContain(ar(`${Q}.status.withdrawn`));
    expect(html).toContain(formatDate('2026-12-08T09:00:00.000Z', 'ar'));
    expect(html).toContain('مدير المشتريات');
    expect(html).toContain('<span dir="auto">طلب المورد سحبه</span>');
    expect(html).not.toContain(ar(`${P}.comparison.marks.expired`));
  });

  it('opens a file that opens, and says of one that does not why', () => {
    drawn();
    press('data-quotation-file', '');
    const html = drawn();
    expect(isOpen(html)).toBe(true);
    // Whose it is stands under the title, and a refusal of it is an RFQ's file's.
    const viewer = vi.mocked(ModuleFileViewer).mock.lastCall?.[0];
    expect(viewer).toMatchObject({
      title: ar(`${Q}.acts.openFile`),
      description: isolatedLabel('المورد الأول'),
      newTab: ar('administration.purchaseRequests.attachments.openNewTab'),
    });
    const blocked = new ApiError(ErrorCodes.FILE_BLOCKED, 'x', 422);
    expect(viewer?.refusal(blocked)).toBe(errorMessage(blocked, 'ar'));
    press('children', ar('common.close'));
    expect(isOpen(drawn())).toBe(false);
    for (const [scanStatus, chip] of [
      ['pending', 'pending'],
      ['blocked', 'blocked'],
      [null, 'unavailable'],
    ] as const) {
      page.held = {};
      const row = drawn([quotation({ quotationFile: quotationFile({ scanStatus }) })]);
      expect(row).toContain(ar(`administration.purchaseRequests.attachments.scan.${chip}`));
      expect(row).not.toContain('data-quotation-file');
    }
  });

  it('reads its file by the quotation’s own route, and the list again once it would not open', async () => {
    drawn();
    press('data-quotation-file', '');
    vi.mocked(rfqsApi.fetchQuotationFile).mockRejectedValue(
      new ApiError(ErrorCodes.FILE_BLOCKED, 'x', 422),
    );
    drawn();
    page.effects.StoredFileViewer?.forEach((run) => run());
    expect(rfqsApi.fetchQuotationFile).toHaveBeenCalledExactlyOnceWith('rfq-1', FULL.id);
    await vi.waitFor(() => expect(refetch).toHaveBeenCalledOnce());
  });
});

describe('its acts', () => {
  const actsOf = (html: string): string[] =>
    [...html.matchAll(/<button[^>]*data-quotation-act="([a-zA-Z]+)"[^>]*>/gu)].map(
      (m) => `${m[1] as string}:${m[0].includes('disabled=""') ? 'off' : 'on'}`,
    );

  it('are the server’s, in one order, each naming its supplier, and none for a reader', () => {
    const html = drawn([quotation({ availableActions: [...LISTED].reverse() })]);
    expect(actsOf(html)).toEqual(['edit:on', 'replaceFile:on', 'withdraw:on']);
    expect(html).toContain(`aria-label="${ar(`${Q}.acts.withdraw`)} — المورد الأول"`);
    expect(actsOf(drawn([quotation()]))).toEqual([]);
  });

  it('open the editor for the edit and a dialog of its own for each other, which closes', () => {
    drawn();
    press('data-quotation-act', 'edit');
    expect(page.navigate).toHaveBeenCalledExactlyOnceWith(
      `/administration/rfqs/rfq-1/quotations/${FULL.id}/edit`,
    );
    expect(isOpen(drawn())).toBe(false);
    for (const key of ['replaceFile', 'withdraw']) {
      drawn();
      press('data-quotation-act', key);
      drawn();
      expect(frame().title).toBe(ar(`${Q}.acts.${key}`));
      frame().onClose();
      expect(isOpen(drawn())).toBe(false);
    }
  });

  it('held back say why, and a file that cannot be replaced says what can be done, for every device', () => {
    const html = drawn([
      quotation({
        availableActions: [
          act('edit', EDIT, 'outOfReach'),
          act('replaceFile', EDIT, 'fileUnavailable'),
          act('withdraw', EDIT),
        ],
      }),
    ]);
    expect(actsOf(html)).toEqual(['edit:off', 'replaceFile:off', 'withdraw:on']);
    expect(html).toContain(`title="${ar(`${P}.reasons.outOfReach`)}"`);
    expect(drawn()).not.toMatch(/<p class="[^"]*"><\/p>/u);
    expect(html).toContain(`title="${ar(`${Q}.acts.withdraw`)}"`);
    expect(html).toContain(`title="${ar(`${Q}.reasons.fileUnavailable`)}"`);
    expect(html).toContain(`${ar(`${Q}.reasons.fileUnavailable`)} ${ar(`${Q}.fileWayOut`)}`);
    expect(drawn()).not.toContain(ar(`${Q}.fileWayOut`));
  });
});

/** Opens `key`'s dialog on the first row of `list`, and draws it. */
const opened = (
  key: 'withdraw' | 'replaceFile',
  list: AdministrationQuotationDto[] = [FULL],
  read: Read = {},
): string => {
  page.held = {};
  drawn(list, read);
  press('data-quotation-act', key);
  return drawn(list, read);
};
const typeReason = (reason: string): void =>
  (page.box?.onChange as (event: unknown) => void)({ target: { value: reason } });
const file = (name = 'offer-new.pdf', type = 'application/pdf'): File =>
  new File(['x'], name, { type });
const pick = (...files: File[]): void => (page.picker?.onFiles as (files: File[]) => void)(files);
/** Whether the confirm sends, or is held back for what is missing. */
const sends = (): boolean => {
  const save = vi.fn(() => Promise.resolve());
  frame().required.guard(save)();
  return save.mock.calls.length === 1;
};

describe('the withdrawal', () => {
  it('names the act and the supplier, and marks its confirm as one that is not taken back', () => {
    const html = opened('withdraw');
    expect(frame()).toMatchObject({
      title: ar(`${Q}.acts.withdraw`),
      description: isolatedLabel('المورد الأول'),
      busy: false,
      saveLabel: ar(`${Q}.acts.withdraw`),
      saveVariant: 'danger',
      dismissLabel: ar('common.close'),
    });
    expect(page.box).toMatchObject({ dir: 'auto', maxLength: REASON_MAX });
    // Its box is named, marked as needed, and says so once a press finds it empty.
    expect(html).toMatch(new RegExp(`<label[^>]*>${ar(`${Q}.fields.withdrawReason`)}<span`, 'u'));
    expect(SOURCE).toContain("missing={required.isMissing('reason')}");
    expect(SOURCE).toContain('busy={withdraw.isPending || waits}');
  });

  it('always asks why, and says that the supplier may be recorded again only while bidding is open', () => {
    const issued = opened('withdraw');
    expect(issued).toContain(ar(`${Q}.withdraw.body`));
    expect(issued).toContain(ar(`${Q}.withdraw.again`));
    expect(sends()).toBe(false);
    typeReason('   ');
    drawn();
    expect(sends()).toBe(false);
    typeReason('طلب المورد سحبه');
    drawn();
    expect(sends()).toBe(true);
    expect(opened('withdraw', [FULL], { rfq: { status: 'evaluating' } })).not.toContain(
      ar(`${Q}.withdraw.again`),
    );
  });

  it('sends the reason and the version its row now has, says it and closes', async () => {
    withdraw.mockResolvedValue(quotation({ status: 'withdrawn' }));
    opened('withdraw');
    typeReason('  طلب المورد سحبه ');
    // Another act moved the quotation while the dialog was open.
    drawn([quotation({ availableActions: LISTED, version: 9 })]);
    await frame().onSave();
    expect(withdraw).toHaveBeenCalledOnce();
    expect(withdraw.mock.lastCall?.[0]).toEqual({
      rfqId: 'rfq-1',
      quotationId: FULL.id,
      body: { version: 9, reason: 'طلب المورد سحبه' },
    });
    expect(success).toHaveBeenCalledExactlyOnceWith(ar(`${P}.outcomes.quotationWithdrawn`));
    expect(isOpen(drawn())).toBe(false);
  });

  it('says what refused it in its own box, and takes it back on the next press', async () => {
    const refusal = new ApiError(ErrorCodes.INTERNAL, 'x', 500);
    withdraw.mockRejectedValueOnce(refusal);
    opened('withdraw');
    typeReason('سبب');
    drawn();
    await frame().onSave();
    expect(alertOf(drawn())).toBe(errorMessage(refusal, 'ar'));
    withdraw.mockReturnValueOnce(new Promise(() => undefined));
    void frame().onSave();
    expect(alertOf(drawn())).toBeNull();
  });

  it('keeps its reason through a moved version, opened again too, and through no other refusal', async () => {
    for (const [error, kept] of [
      [stale, 'سبب'],
      [new ApiError(ErrorCodes.INTERNAL, 'x', 500), ''],
    ] as const) {
      withdraw.mockRejectedValueOnce(error);
      opened('withdraw');
      typeReason('سبب');
      drawn();
      await frame().onSave();
      drawn();
      // It goes as the dialog closes, by what the refusal was.
      const reads = (): void => settles('WithdrawQuotationDialog');
      frame().onClose();
      drawn();
      reads();
      press('data-quotation-act', 'withdraw');
      drawn();
      reads();
      expect(alertOf(drawn())).toBeNull();
      expect(page.box?.value).toBe(kept);
    }
    // And only a close lets it go, not each drawing.
    expect(SOURCE).toMatch(/setReason\(''\);\s+\}, \[open\]\);/u);
  });
});

describe('the file’s replacement', () => {
  it('names the act and the supplier, and holds the picker to the paper’s size', () => {
    const html = opened('replaceFile');
    expect(frame()).toMatchObject({
      title: ar(`${Q}.acts.replaceFile`),
      description: isolatedLabel('المورد الأول'),
      busy: false,
    });
    expect(page.picker).toMatchObject({
      maxSizeMb: ADMINISTRATION_QUOTATION_FILE_MAX_MB,
      disabled: false,
    });
    expect(html).toMatch(new RegExp(`<label[^>]*>${ar(`${Q}.replace.file`)}<span`, 'u'));
    expect(html).toContain(ar('administration.purchaseRequests.attachments.fileHint'));
    expect(REPLACE).toContain("missing={required.isMissing('file')}");
    expect(REPLACE).toContain('busy={replace.isPending || waits}');
    expect(REPLACE).toContain('disabled={replace.isPending}');
  });

  it('asks for a file of a type the paper may be, and says one that is not', () => {
    const html = opened('replaceFile');
    expect(html).toContain(ar(`${Q}.replace.body`));
    expect(sends()).toBe(false);
    expect(page.picker?.accept).toBe(ADMINISTRATION_QUOTATION_FILE_MIMES.join(','));
    pick(file('offer.docx', 'application/msword'));
    expect(drawn()).toContain(ar('administration.suppliers.papers.wrongType'));
    expect(sends()).toBe(false);
    pick(file());
    expect(drawn()).not.toContain(ar('administration.suppliers.papers.wrongType'));
    expect(sends()).toBe(true);
    // Taken off again, there is none to send, and a wrong one leaves the picker's own list too.
    pick();
    drawn();
    expect(sends()).toBe(false);
    expect(REPLACE).toContain('if (wrong) setPicker((n) => n + 1);');
    expect(REPLACE).toContain('key={picker}');
    // Nor is the last opening's wrong file said at the next.
    pick(file('offer.docx', 'application/msword'));
    drawn();
    frame().onClose();
    drawn();
    settles('ReplaceQuotationFileDialog');
    press('data-quotation-act', 'replaceFile');
    expect(drawn()).not.toContain(ar('administration.suppliers.papers.wrongType'));
  });

  it('sends the file and the version its row now has, says it and closes', async () => {
    replace.mockResolvedValue(undefined);
    opened('replaceFile');
    const chosen = file();
    pick(chosen);
    drawn([quotation({ availableActions: LISTED, version: 9 })]);
    await frame().onSave();
    expect(replace).toHaveBeenCalledOnce();
    expect(replace.mock.lastCall?.[0]).toEqual({
      rfqId: 'rfq-1',
      quotationId: FULL.id,
      file: chosen,
      version: 9,
    });
    // Written by someone who may no longer read it: a 204, said with what it means.
    expect(success).toHaveBeenCalledExactlyOnceWith(
      ar(`${P}.outcomes.quotationFileReplaced`),
      ar(`${P}.outcomes.gone`),
    );
    expect(isOpen(drawn())).toBe(false);
  });

  it('says what was refused of the file, beside it when it is about the file’s part, until another is chosen', async () => {
    const BLOCKED = ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED;
    const unread = refusedBy(ErrorCodes.VALIDATION_FAILED, 'file', 'REQUIRED', 400);
    const missing = ar(`${P}.refusals.fileMissing`);
    for (const [error, words, atBox] of [
      [refusedBy(BLOCKED, 'quotationFile', 'frozen'), ar(`${Q}.refusals.frozen`), 0],
      // Said once, at the box: the alert has the code's own sentence.
      [unread, errorMessage(unread, 'ar'), 1],
    ] as const) {
      replace.mockRejectedValueOnce(error);
      opened('replaceFile');
      pick(file());
      drawn();
      await frame().onSave();
      const html = drawn();
      expect(alertOf(html)).toBe(words);
      expect(html.split(missing)).toHaveLength(atBox + 1);
      pick(file('offer-other.pdf'));
      const answered = drawn();
      expect(alertOf(answered)).toBeNull();
      expect(answered).not.toContain(missing);
    }
  });

  it('takes a refusal back on the next press of the same file', async () => {
    const refusal = new ApiError(ErrorCodes.INTERNAL, 'x', 500);
    replace.mockRejectedValueOnce(refusal);
    opened('replaceFile');
    pick(file());
    drawn();
    await frame().onSave();
    expect(alertOf(drawn())).toBe(errorMessage(refusal, 'ar'));
    replace.mockReturnValueOnce(new Promise(() => undefined));
    void frame().onSave();
    expect(alertOf(drawn())).toBeNull();
  });

  it('keeps the file through a moved version, opened again too, and through no other refusal', async () => {
    for (const [error, kept] of [
      [stale, 1],
      [new ApiError(ErrorCodes.INTERNAL, 'x', 500), 0],
    ] as const) {
      replace.mockRejectedValueOnce(error);
      opened('replaceFile');
      pick(file());
      drawn();
      await frame().onSave();
      drawn();
      const reads = (): void => settles('ReplaceQuotationFileDialog');
      frame().onClose();
      drawn();
      reads();
      press('data-quotation-act', 'replaceFile');
      drawn();
      reads();
      expect(alertOf(drawn())).toBeNull();
      expect(page.picker?.initialFiles).toHaveLength(kept);
    }
    // And only a close lets it go. An opening that made the picker anew would take away the focus the
    // dialog has just given it, so a file of a wrong type is all that does.
    expect(REPLACE).toMatch(/setFile\(null\);\s+\}, \[open\]\);/u);
    expect(REPLACE.match(/setPicker\(.*/gu)).toEqual(['setPicker((n) => n + 1);']);
  });
});

describe('an answer that comes after its dialog was closed', () => {
  const LATE = 'administration.purchaseRequests.refusals';
  const supplier = isolatedLabel('المورد الأول');
  /** What was pressed, by its toast. */
  const about = `${FULL.rfqNumber ?? ''} — ${supplier}`;
  const forbidden = new ApiError(ErrorCodes.FORBIDDEN, 'x', 403);
  /**
   * The act pressed and closed over what was entered, then refused — once it was opened again, or before —
   * and drawn as it then stands open.
   */
  const refusedLate = async (
    key: 'withdraw' | 'replaceFile',
    error: Error,
    reopened: boolean,
  ): Promise<string> => {
    vi.clearAllMocks();
    const which = key === 'withdraw' ? 'WithdrawQuotationDialog' : 'ReplaceQuotationFileDialog';
    let refuse: (why: Error) => void = () => undefined;
    const out = new Promise<undefined>((_, reject) => (refuse = reject));
    (key === 'withdraw' ? withdraw : replace).mockReturnValueOnce(out);
    opened(key);
    if (key === 'withdraw') typeReason('سبب');
    else pick(file());
    drawn();
    const { onSave, onClose } = frame();
    const pressing = onSave();
    onClose();
    drawn();
    settles(which);
    const again = (): string => {
      press('data-quotation-act', key);
      return drawn();
    };
    if (reopened) again();
    refuse(error);
    await pressing;
    return reopened ? drawn() : again();
  };

  it('is told, never held against the same act opened again', async () => {
    for (const key of ['withdraw', 'replaceFile'] as const) {
      const html = await refusedLate(key, forbidden, true);
      expect(isOpen(html), key).toBe(true);
      expect(alertOf(html), key).toBeNull();
      expect(failed, key).toHaveBeenCalledExactlyOnceWith(
        ar(`${LATE}.notDoneTitle`, { act: ar(`${Q}.acts.${key}`) }),
        `${about}: ${errorMessage(forbidden, 'ar')}`,
      );
    }
  });

  it('taken, leaves open the same dialog opened again meanwhile: it is for another file', async () => {
    let land: () => void = () => undefined;
    replace.mockReturnValueOnce(new Promise((done) => (land = () => done(undefined))));
    opened('replaceFile');
    pick(file());
    drawn();
    const { onSave, onClose } = frame();
    const pressing = onSave();
    onClose();
    drawn();
    settles('ReplaceQuotationFileDialog');
    press('data-quotation-act', 'replaceFile');
    drawn();
    land();
    await pressing;
    expect(success).toHaveBeenCalledOnce();
    expect(isOpen(drawn())).toBe(true);
  });

  it('leaves what was entered for the next opening after a moved version, and after no other', async () => {
    for (const [error, kept] of [
      [stale, true],
      [forbidden, false],
    ] as const) {
      await refusedLate('withdraw', error, false);
      expect(page.box?.value).toBe(kept ? 'سبب' : '');
      await refusedLate('replaceFile', error, false);
      expect(page.picker?.initialFiles).toHaveLength(kept ? 1 : 0);
    }
  });

  /** The withdrawal pressed and closed, the replacement opened since, and then the answer. */
  const answered = async (error: Error | null): Promise<string> => {
    vi.clearAllMocks();
    let settle: () => void = () => undefined;
    withdraw.mockReturnValueOnce(
      new Promise((resolve, reject) => {
        settle = () => (error === null ? resolve(undefined) : reject(error));
      }),
    );
    opened('withdraw');
    typeReason('سبب');
    drawn();
    const { onSave, onClose } = frame();
    const pressing = onSave();
    onClose();
    drawn();
    settles('WithdrawQuotationDialog');
    press('data-quotation-act', 'replaceFile');
    drawn();
    settles('ReplaceQuotationFileDialog');
    settle();
    await pressing;
    const html = drawn();
    expect(frame().title).toBe(ar(`${Q}.acts.replaceFile`));
    expect(isOpen(html)).toBe(true);
    frame().onClose();
    expect(isOpen(drawn())).toBe(false);
    settles('ReplaceQuotationFileDialog');
    return html;
  };

  it('leaves the other act’s dialog open, whichever way it went, and is told by the RFQ and the supplier', async () => {
    await answered(null);
    expect(success).toHaveBeenCalledOnce();
    expect(alertOf(await answered(stale))).toBeNull();
    expect(failed).toHaveBeenCalledExactlyOnceWith(
      ar(`${LATE}.notDoneTitle`, { act: ar(`${Q}.acts.withdraw`) }),
      `${about}: ${ar(`${LATE}.movedBefore`)}`,
    );
  });
});

describe('the focus after a write', () => {
  const name = { focus: vi.fn() };
  const elsewhere = { is: 'elsewhere' };
  /** The list as it is read now, and the row's own effect, with the focus where the last write left it. */
  const reread = (one: AdministrationQuotationDto, active: unknown): void => {
    drawn([one]);
    ((page.held['QuotationRow:refs'] ?? [])[0] as { current: unknown }).current = name;
    doc.activeElement = active;
    page.effects.QuotationRow?.[0]?.();
  };
  const gone = quotation({ status: 'withdrawn', version: FULL.version + 1 });

  it('is the supplier’s name once the list takes the withdrawal’s own button away', async () => {
    withdraw.mockResolvedValue(gone);
    opened('withdraw');
    typeReason('طلب المورد سحبه');
    drawn();
    await frame().onSave();
    // The dialog has handed it back to the button, which the list still draws.
    reread(FULL, { is: 'the button' });
    expect(name.focus).not.toHaveBeenCalled();
    reread(gone, doc.body);
    expect(name.focus).toHaveBeenCalledOnce();
    // It is asked once, for the reader's own write.
    reread({ ...gone, version: gone.version + 1 }, doc.body);
    expect(name.focus).toHaveBeenCalledOnce();
    expect(drawn([gone])).toMatch(/<span tabindex="-1" dir="auto"[^>]*title="المورد الأول">/iu);
    expect(SOURCE).toContain('ref={nameRef}');
    expect(SOURCE).toContain('}, [acting, quotation.version]);');
  });

  it('is so after a file’s replacement too, and stays where the reader has put it since', async () => {
    replace.mockResolvedValue(quotation());
    opened('replaceFile');
    pick(file());
    drawn();
    await frame().onSave();
    const after = quotation({ version: FULL.version + 1 });
    reread(after, elsewhere);
    expect(name.focus).not.toHaveBeenCalled();
    opened('replaceFile');
    pick(file());
    drawn();
    await frame().onSave();
    reread(after, null);
    expect(name.focus).toHaveBeenCalledOnce();
  });

  it('is nobody’s to move while a dialog of the row is open, nor for another’s write', async () => {
    reread(gone, doc.body);
    expect(name.focus).not.toHaveBeenCalled();
    withdraw.mockResolvedValue(gone);
    opened('withdraw');
    typeReason('سبب');
    drawn();
    await frame().onSave();
    drawn();
    press('data-quotation-act', 'replaceFile');
    reread(quotation({ availableActions: LISTED, version: FULL.version + 1 }), doc.body);
    expect(name.focus).not.toHaveBeenCalled();
  });
});

describe('the file’s replacement, as the editor opens it', () => {
  it('hands on the quotation it was answered, or the refusal that says it has moved', async () => {
    const onReplaced = vi.fn();
    const onStale = vi.fn();
    const open = (): void => {
      page.asked = {};
      renderScreen({
        element: (
          <ReplaceQuotationFileDialog
            open
            onClose={() => undefined}
            quotation={FULL}
            unread={false}
            rereading={false}
            onReplaced={onReplaced}
            onStale={onStale}
          />
        ),
        route: '/',
        path: '/',
        keys: [EDIT],
      });
    };
    const answered = quotation({ version: 5 });
    replace.mockResolvedValueOnce(answered);
    open();
    pick(file());
    open();
    await frame().onSave();
    expect(onReplaced).toHaveBeenCalledExactlyOnceWith(answered);
    expect(onStale).not.toHaveBeenCalled();
    for (const error of [new ApiError(ErrorCodes.INTERNAL, 'x', 500), stale]) {
      replace.mockRejectedValueOnce(error);
      open();
      await frame().onSave();
    }
    expect(onReplaced).toHaveBeenCalledOnce();
    expect(onStale).toHaveBeenCalledExactlyOnceWith(stale);
  });
});

describe.each(['withdraw', 'replaceFile'] as const)(
  'a press refused for a moved version — %s',
  (key) => {
    const refusedPress = async (error: ApiError): Promise<void> => {
      (key === 'withdraw' ? withdraw : replace).mockRejectedValueOnce(error);
      opened(key);
      if (key === 'withdraw') typeReason('سبب');
      else pick(file());
      drawn();
      await frame().onSave();
    };
    const NOW = quotation({ availableActions: LISTED, version: FULL.version + 1 });

    it('says nothing, and waits, until the list has been read again', async () => {
      await refusedPress(stale);
      for (const error of [null, new Error('offline')]) {
        expect(alertOf(drawn([FULL], { isFetching: true, error }))).toBeNull();
        expect(frame().busy).toBe(true);
      }
      // It answered: a later read leaves the words where they are, though it fail.
      for (const read of [{}, { isFetching: true }, { error: new Error('offline') }]) {
        expect(alertOf(drawn([NOW], read))).toBe(ar(`${Q}.refusals.stale`));
        expect(frame().busy).toBe(false);
      }
      // It is about the version: another file, or other words, do not answer it.
      if (key === 'withdraw') typeReason('سبب آخر');
      else pick(file('offer-other.pdf'));
      expect(alertOf(drawn([NOW]))).toBe(ar(`${Q}.refusals.stale`));
    });

    it('never says the page shows the quotation as it is now while it could not be read again', async () => {
      await refusedPress(stale);
      expect(alertOf(drawn([FULL], { error: new Error('offline') }))).toBe(
        ar(`${Q}.refusals.staleUnread`),
      );
      expect(frame().busy).toBe(false);
    });

    it('closes once the re-read quotation no longer lists its act, saying so', async () => {
      await refusedPress(new ApiError(ErrorCodes.ADMINISTRATION_INVALID_TRANSITION, 'x', 422));
      const gone = (list: AdministrationQuotationDto[]): void => {
        drawn(list);
        page.effects.useClosedWhenActGone?.forEach((run) => run());
      };
      gone([NOW]);
      expect(failed).not.toHaveBeenCalled();
      gone([quotation({ availableActions: [], version: FULL.version + 1 })]);
      expect(failed).toHaveBeenCalledExactlyOnceWith(
        ar('administration.purchaseRequests.refusals.movedTitle'),
        ar(`${Q}.refusals.moved`),
      );
      expect(isOpen(drawn())).toBe(false);
    });
  },
);
