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
import { QuotationsCard } from './QuotationsCard';
import { ReplaceQuotationFileDialog } from './ReplaceQuotationFileDialog';

(globalThis as Record<string, unknown>).document ??= { body: {} };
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
  const KEPT = ['QuotationRow', 'WithdrawQuotationDialog', 'ReplaceQuotationFileDialog'];
  return {
    ...actual,
    useState: (initial: unknown) => {
      const caller = callerOf('useState');
      if (!KEPT.includes(caller)) return actual.useState(initial);
      const held = (page.held[caller] ??= []);
      const at = page.asked[caller] ?? 0;
      page.asked[caller] = at + 1;
      if (at === held.length) held.push(initial);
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
vi.mock('../api/rfqs-api', async (importOriginal) => ({
  ...(await importOriginal<typeof rfqsApi>()),
  withdrawQuotation: vi.fn(),
  replaceQuotationFile: vi.fn(),
  fetchQuotationFile: vi.fn(),
}));

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'QuotationsCard.tsx'), 'utf8');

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
  return renderScreen({
    element: (
      <QuotationsCard
        rfq={rfqDetail(rfq)}
        read={{ data: list ?? undefined, error, isFetching, refetch }}
      />
    ),
    route: '/',
    path: '/',
    keys: [EDIT],
    seed: [personOf('u-buyer', 'مسؤولة المشتريات'), personOf('u-lead', 'مدير المشتريات')],
  });
};

/** Presses the button whose `by` is `value`. */
const press = (by: string, value: unknown): void => {
  const button = page.buttons.find((props) => props[by] === value);
  if (button === undefined) throw new Error(`no button ${by}=${String(value)}`);
  (button.onClick as () => void)();
};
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
    const reader = drawn([]);
    expect(reader).toContain(ar(`${Q}.none`));
    expect(reader).not.toContain(ar(`${Q}.empty`));
    expect(rowsOf(reader)).toHaveLength(0);
  });

  it('waits for its first read, and says one that failed with its retry', () => {
    expect(rowsOf(drawn(null, { isFetching: true }))).toHaveLength(0);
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
  it('says what its paper says: who, by what reference, when and by whom, how much and until when', () => {
    const html = drawn();
    expect(html).toMatch(/<span dir="auto" class="[^"]*truncate[^"]*" title="المورد الأول">/u);
    expect(html).toContain(ar(`${Q}.status.received`));
    expect(html).toContain('>Q-118</span>');
    expect(html).toContain(formatDate(FULL.receivedAt, 'ar'));
    expect(html).toContain('مسؤولة المشتريات');
    // Money in Latin digits, whoever reads it.
    expect(formatMoney(1596, 'EGP', 'ar')).toMatch(/1,596/u);
    expect(html).toContain(formatMoney(1596, 'EGP', 'ar'));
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
    expect(html).toContain(ar(`${Q}.acts.openFile`));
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
    page.effects.ModuleFileViewer?.forEach((run) => run());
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
      page.effects.WithdrawQuotationDialog?.[0]?.();
      expect(alertOf(drawn())).toBeNull();
      expect(page.box?.value).toBe(kept);
    }
  });
});

describe('the file’s replacement', () => {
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
    for (const [error, words] of [
      [refusedBy(BLOCKED, 'quotationFile', 'frozen'), ar(`${Q}.refusals.frozen`)],
      [refusedBy(ErrorCodes.VALIDATION_FAILED, 'file', 'REQUIRED', 400), null],
    ] as const) {
      replace.mockRejectedValueOnce(error);
      opened('replaceFile');
      pick(file());
      drawn();
      await frame().onSave();
      const html = drawn();
      if (words === null) expect(html).toContain(ar(`${P}.refusals.fileMissing`));
      else expect(alertOf(html)).toBe(words);
      pick(file('offer-other.pdf'));
      const answered = drawn();
      expect(alertOf(answered)).toBeNull();
      expect(answered).not.toContain(ar(`${P}.refusals.fileMissing`));
    }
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
      page.effects.ReplaceQuotationFileDialog?.[0]?.();
      expect(alertOf(drawn())).toBeNull();
      expect(page.picker?.initialFiles).toHaveLength(kept);
    }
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
