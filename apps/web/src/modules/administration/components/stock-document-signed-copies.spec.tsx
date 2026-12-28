// The signed copies of a goods receipt, a supplier return and a stock adjustment (P5 plan §8.1, §9.4;
// P5.W6a), proven against what their cards draw. The card is the RFQ's and the order's, whose own specs hold
// what they all share (`rfq-signed-copy.spec.tsx`, `purchase-order-signed-copy.spec.tsx`); here is what each
// of the three is handed: from when it stands and until when, its words, its calls and its refusals, and
// what only an adjustment says, that its copy was filed before it was last submitted.
//
// The suite runs in node with no DOM. The states and the refs of the card's own components are kept from
// one drawing to the next, and their effects run when what they watch has changed; the buttons, the
// frame, the picker and the viewer are watched. A case runs what the last drawing drew, and draws the
// card again.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type * as ButtonModule from '../../../shared/ui/Button';
import {
  ADMINISTRATION_POSTING_STATUSES,
  ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES,
  ErrorCodes,
  type AdministrationAvailableActionDto,
  type AdministrationStockAdjustmentStatus,
  type AdministrationStockDocumentSignedCopyDto,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { toast } from '../../../shared/ui/toast/toast-store';
import * as receiptsApi from '../api/goods-receipts-api';
import * as adjustmentsApi from '../api/stock-adjustments-api';
import * as returnsApi from '../api/supplier-returns-api';
import { receiptPosted } from '../goods-receipt-fixtures';
import { act } from '../purchase-request-fixtures';
import { signedCopy } from '../rfq-fixtures';
import { ar, renderScreen, text } from '../screen-fixtures';
import { adjustmentDetail, adjustmentPending, adjustmentReturned } from '../stock-fixtures';
import { returnPosted } from '../supplier-return-fixtures';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
import { ModuleFileViewer } from './ModuleFileViewer';
import {
  GoodsReceiptSignedCopy,
  StockAdjustmentSignedCopy,
  SupplierReturnSignedCopy,
} from './StockDocumentSignedCopies';

const doc = vi.hoisted(() => ({ body: { is: 'body' }, activeElement: null as unknown }));
(globalThis as Record<string, unknown>).document = doc;
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});
const page = vi.hoisted(() => ({
  held: {} as Record<string, unknown[]>,
  asked: {} as Record<string, number>,
  dirty: false,
  watched: {} as Record<string, readonly unknown[]>,
  due: [] as (() => unknown)[],
  buttons: [] as Record<string, unknown>[],
  picker: null as Record<string, unknown> | null,
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  const callerOf = (hook: string): string =>
    /\n\s+at (\w+)/u.exec(
      (new Error().stack ?? '').replace(new RegExp(`^[^]*?${hook}.*`, 'u'), ''),
    )?.[1] ?? '';
  const KEPT = [
    'SignedCopyCard',
    'FileSignedCopyDialog',
    'RemoveSignedCopyDialog',
    'useRefusedPress',
    'useRequiredFields',
  ];
  const CLOSING = ['useClosedWhenActGone', 'useClosedWhenLanded'];
  const slot = (key: string, initial: unknown): [unknown[], number] => {
    const held = (page.held[key] ??= []);
    const at = page.asked[key] ?? 0;
    page.asked[key] = at + 1;
    if (at === held.length) held.push(initial);
    return [held, at];
  };
  return {
    ...actual,
    useState: (initial: unknown) => {
      const caller = callerOf('useState');
      if (!KEPT.includes(caller)) return actual.useState(initial);
      const [held, at] = slot(caller, initial);
      return [
        held[at],
        (next: unknown) => {
          const value =
            typeof next === 'function' ? (next as (was: unknown) => unknown)(held[at]) : next;
          if (!Object.is(value, held[at])) page.dirty = true;
          held[at] = value;
        },
      ];
    },
    useRef: (initial: unknown) => {
      const caller = callerOf('useRef');
      if (!['SignedCopyCard', 'useRefusedPress'].includes(caller)) return actual.useRef(initial);
      const [held, at] = slot(`${caller}:refs`, { current: initial });
      return held[at];
    },
    useEffect: (effect: () => unknown, watched: readonly unknown[] = []) => {
      const caller = callerOf('useEffect');
      if (![...KEPT, ...CLOSING].includes(caller)) return;
      const at = page.asked[`${caller}:effects`] ?? 0;
      page.asked[`${caller}:effects`] = at + 1;
      const key = `${caller}#${String(at)}`;
      const before = page.watched[key];
      if (before?.every((one, index) => Object.is(one, watched[index])) === true) return;
      page.watched[key] = watched;
      page.due.push(effect);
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
vi.mock('../api/goods-receipts-api', async (importOriginal) => ({
  ...(await importOriginal<typeof receiptsApi>()),
  fetchGoodsReceiptSignedCopy: vi.fn(),
  fileGoodsReceiptSignedCopy: vi.fn(),
  removeGoodsReceiptSignedCopy: vi.fn(),
}));
vi.mock('../api/supplier-returns-api', async (importOriginal) => ({
  ...(await importOriginal<typeof returnsApi>()),
  fetchSupplierReturnSignedCopy: vi.fn(),
  fileSupplierReturnSignedCopy: vi.fn(),
  removeSupplierReturnSignedCopy: vi.fn(),
}));
vi.mock('../api/stock-adjustments-api', async (importOriginal) => ({
  ...(await importOriginal<typeof adjustmentsApi>()),
  fetchStockAdjustmentSignedCopy: vi.fn(),
  fileStockAdjustmentSignedCopy: vi.fn(),
  removeStockAdjustmentSignedCopy: vi.fn(),
}));

/** What names no document is said in the RFQ's words. */
const P = 'administration.rfqs.signedCopy';
const FILES = 'administration.purchaseRequests.attachments';
const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
const onRefused = vi.fn();

const COPY = signedCopy({ fileId: 'f-1', fileName: 'paper-signed.pdf' });
const PAPER = { name: 'signed.pdf', type: 'application/pdf', size: 9 } as File;

/** What a case changes on the record a card is handed, whichever document it is of. */
interface Over {
  signedCopy?: AdministrationStockDocumentSignedCopyDto | null;
  version?: number;
  availableActions?: AdministrationAvailableActionDto[];
}
interface Read {
  unread: boolean;
  rereading: boolean;
}

/** Each document while it takes its copy: its words, its key, its card and its three calls. */
const DOCUMENTS = [
  {
    of: 'receipt',
    words: 'administration.goodsReceipts',
    key: 'administrationGoodsReceipt.create',
    id: receiptPosted().id,
    number: 'GRN-2026-000001',
    card: (over: Over, read: Read) => (
      <GoodsReceiptSignedCopy receipt={receiptPosted(over)} {...read} onRefused={onRefused} />
    ),
    bytes: vi.mocked(receiptsApi.fetchGoodsReceiptSignedCopy),
    file: vi.mocked(receiptsApi.fileGoodsReceiptSignedCopy),
    remove: vi.mocked(receiptsApi.removeGoodsReceiptSignedCopy),
  },
  {
    of: 'return',
    words: 'administration.supplierReturns',
    key: 'administrationSupplierReturn.create',
    id: returnPosted().id,
    number: 'SRN-2026-000001',
    card: (over: Over, read: Read) => (
      <SupplierReturnSignedCopy
        supplierReturn={returnPosted(over)}
        {...read}
        onRefused={onRefused}
      />
    ),
    bytes: vi.mocked(returnsApi.fetchSupplierReturnSignedCopy),
    file: vi.mocked(returnsApi.fileSupplierReturnSignedCopy),
    remove: vi.mocked(returnsApi.removeSupplierReturnSignedCopy),
  },
  {
    of: 'adjustment',
    words: 'administration.stockAdjustments',
    key: 'administrationStockAdjustment.create',
    id: adjustmentDetail().id,
    number: 'ADJ-2026-000001',
    card: (over: Over, read: Read) => (
      <StockAdjustmentSignedCopy
        adjustment={adjustmentDetail(over)}
        {...read}
        onRefused={onRefused}
      />
    ),
    bytes: vi.mocked(adjustmentsApi.fetchStockAdjustmentSignedCopy),
    file: vi.mocked(adjustmentsApi.fileStockAdjustmentSignedCopy),
    remove: vi.mocked(adjustmentsApi.removeStockAdjustmentSignedCopy),
  },
] as const;
type Document = (typeof DOCUMENTS)[number];

/** The card on show. */
let now: JSX.Element;
const READ: Read = { unread: false, rereading: false };
/** Hands the card its record: the act is the reader's, unless a case says otherwise. */
const record = ({ card, key }: Document, over: Over = {}, read: Partial<Read> = {}): void => {
  now = card({ availableActions: [act('signedCopy', key)], ...over }, { ...READ, ...read });
};
/** A card made anew: nothing of the one before it is kept. */
const afresh = (): void => {
  page.held = {};
  page.watched = {};
};

beforeEach(() => {
  afresh();
  doc.activeElement = doc.body;
  vi.clearAllMocks();
  for (const { file, remove } of DOCUMENTS) {
    file.mockResolvedValue({} as never);
    remove.mockResolvedValue({} as never);
  }
});

/** The card as it settles: drawn, its effects run, and drawn over what they left. */
const drawn = (): string => {
  for (let turn = 0; turn < 10; turn += 1) {
    page.asked = {};
    page.due = [];
    page.dirty = false;
    page.buttons = [];
    page.picker = null;
    const html = renderScreen({ element: now, route: '/', path: '/', keys: [] });
    for (const effect of page.due) effect();
    if (!page.dirty) return html;
  }
  throw new Error('the card never settles');
};
const button = (word: string): Record<string, unknown> | undefined =>
  page.buttons.find((one) => one['aria-label'] === ar(word) || one.children === ar(word));
const press = (word: string): string => {
  const one = button(word);
  if (one === undefined || one.disabled === true) throw new Error(`no button ${word}`);
  (one.onClick as () => void)();
  return drawn();
};
const frame = (): Parameters<typeof AdministrationDialogFrame>[0] => {
  const last = vi.mocked(AdministrationDialogFrame).mock.lastCall?.[0];
  if (last === undefined) throw new Error('no dialog');
  return last;
};
const viewer = (): Parameters<typeof ModuleFileViewer>[0] => {
  const last = vi.mocked(ModuleFileViewer).mock.lastCall?.[0];
  if (last === undefined) throw new Error('no viewer');
  return last;
};
/** The filing open on `document`, with a file chosen. */
const chosen = (document: Document, over: Over = {}): void => {
  afresh();
  record(document, over);
  drawn();
  press(over.signedCopy == null ? `${P}.add` : `${P}.replace`);
  (page.picker?.onFiles as (files: File[]) => void)([PAPER]);
  drawn();
};
const save = async (): Promise<string> => {
  let sent: unknown;
  frame().required.guard(() => (sent = frame().onSave()))();
  await sent;
  return drawn();
};
/** The removal's own confirm, which answers nothing to wait for. */
const confirmRemoval = async ({ remove }: Document): Promise<string> => {
  const before = remove.mock.calls.length;
  (button('common.remove')?.onClick as () => void)();
  await vi.waitFor(() => expect(remove.mock.calls.length).toBeGreaterThan(before));
  await new Promise((done) => setTimeout(done));
  return drawn();
};
const isOpen = (html: string): boolean => /<div[^>]*role="dialog"/u.test(html);
const alertOf = (html: string): string | null => {
  const said = /data-administration-refusal=""[^>]*>([\s\S]*?)<\/p>/u.exec(html)?.[1];
  return said === undefined ? null : text(said);
};
/** The acts drawn on the copy, or the one that files the first. */
const acts = (): string[] =>
  ['add', 'open', 'replace', 'remove'].filter((key) => button(`${P}.${key}`) !== undefined);
/** Why the act is held, in words: each time the card says it. */
const reasons = (html: string): (string | undefined)[] =>
  [...html.matchAll(/data-act-reason=""[^>]*>([^<]*)</gu)].map(([, said]) => said);

const refusal = (code: string, status = 422, details?: ApiError['details']): ApiError =>
  new ApiError(code, 'server english', status, details);

describe('when the card stands', () => {
  it('of a receipt and of a return, once posted and for every reader, and on nothing else', () => {
    for (const status of ADMINISTRATION_POSTING_STATUSES) {
      for (const [box, card] of [
        [
          'data-receipt-signed-copy=""',
          <GoodsReceiptSignedCopy
            key="receipt"
            receipt={receiptPosted({ status, availableActions: [] })}
            {...READ}
            onRefused={onRefused}
          />,
        ],
        [
          'data-return-signed-copy=""',
          <SupplierReturnSignedCopy
            key="return"
            supplierReturn={returnPosted({ status, availableActions: [] })}
            {...READ}
            onRefused={onRefused}
          />,
        ],
      ] as const) {
        now = card;
        const html = drawn();
        if (status === 'posted') {
          expect(html, box).toContain(box);
          expect(html, box).toContain(ar(`${P}.none`));
        } else expect(html, `${box} ${status}`).toBe('');
      }
    }
  });

  it('of an adjustment, while it takes one, and after that for the one it kept', () => {
    const stands = (
      kept: AdministrationStockDocumentSignedCopyDto | null,
    ): AdministrationStockAdjustmentStatus[] =>
      ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES.filter((status) => {
        now = (
          <StockAdjustmentSignedCopy
            adjustment={adjustmentDetail({ status, signedCopy: kept, availableActions: [] })}
            {...READ}
            onRefused={onRefused}
          />
        );
        const html = drawn();
        expect(html === '', status).toBe(!html.includes('data-adjustment-signed-copy=""'));
        return html !== '';
      });
    expect(stands(null)).toEqual(['pendingApproval', 'posted']);
    expect(stands(COPY)).toEqual([...ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES]);
  });
});

describe.each(DOCUMENTS)('the card of a signed $of', (document) => {
  const { of, words, key, id, number } = document;

  it('is that document’s alone, a row of its own where no column holds it', () => {
    record(document);
    const html = drawn();
    expect(html).toContain(`data-${of}-signed-copy=""`);
    expect(html).toContain(ar(`${words}.signedCopy.title`));
    for (const other of DOCUMENTS) {
      if (other.of === of) continue;
      expect(html, other.of).not.toContain(ar(`${other.words}.signedCopy.title`));
    }
    expect(html).toContain(ar(`${P}.caption`, { size: '10' }));
    expect(html.includes('lg:col-span-3')).toBe(of !== 'adjustment');
  });

  it('files a first copy, then opens it, replaces it and takes it off, by the one act', () => {
    const on = (over: Over): string[] => {
      record(document, over);
      expect(reasons(drawn())).toEqual([]);
      return acts();
    };
    expect(on({})).toEqual(['add']);
    expect(on({ signedCopy: COPY })).toEqual(['open', 'replace', 'remove']);
    // One that is filed may always be taken off, so nothing says that it stays.
    expect(drawn()).not.toContain('data-signed-copy-kept');
    // Whoever may read the record may open its copy, and no more.
    expect(on({ signedCopy: COPY, availableActions: [] })).toEqual(['open']);
    expect(on({ availableActions: [] })).toEqual([]);
  });

  it('held back, says why in the document’s own words, once, and on each button it holds', () => {
    const held = { disabled: true, title: ar(`${words}.reasons.outOfReach`) };
    const availableActions = [act('signedCopy', key, 'outOfReach')];
    record(document, { availableActions });
    const none = drawn();
    expect(reasons(none)).toEqual([held.title]);
    expect(none).not.toContain(ar(`${P}.caption`, { size: '10' }));
    expect(button(`${P}.add`)).toMatchObject(held);
    record(document, { availableActions, signedCopy: COPY });
    expect(reasons(drawn())).toEqual([held.title]);
    expect(button(`${P}.replace`)).toMatchObject(held);
    expect(button(`${P}.remove`)).toMatchObject(held);
    expect(button(`${P}.open`)?.disabled).toBeUndefined();
  });

  it('opens the copy by the document’s own route, and reads the record again when it would not open', () => {
    record(document, { signedCopy: COPY });
    drawn();
    expect(viewer().file).toBeNull();
    press(`${P}.open`);
    expect(viewer().file).toMatchObject({ id: 'f-1', label: ar(`${words}.signedCopy.title`) });
    void viewer().load();
    for (const { of: whose, bytes } of DOCUMENTS) {
      expect(bytes.mock.calls, whose).toEqual(whose === of ? [[id]] : []);
    }
    expect(viewer().refusal(refusal(ErrorCodes.NOT_FOUND, 404))).toBe(ar(`${FILES}.loadFailed`));
    viewer().onRefused(refusal(ErrorCodes.FILE_SCAN_PENDING));
    expect(onRefused).toHaveBeenCalledOnce();
  });

  it('sends the file with the version the record now has, and says so in the document’s words', async () => {
    chosen(document, { version: 6 });
    expect(frame().description).toBe(number);
    record(document, { version: 12 });
    drawn();
    expect(isOpen(await save())).toBe(false);
    for (const { of: whose, file } of DOCUMENTS) {
      expect(
        file.mock.calls.map(([sent]) => sent),
        whose,
      ).toEqual(whose === of ? [{ id, file: PAPER, version: 12 }] : []);
    }
    expect(success).toHaveBeenLastCalledWith(ar(`${P}.saved`));
    // A 204: who may file the copy and not read the record is told that it is out of their reach.
    chosen(document, { signedCopy: COPY });
    document.file.mockResolvedValue(undefined);
    await save();
    expect(success).toHaveBeenLastCalledWith(ar(`${P}.saved`), ar(`${words}.outcomes.gone`));
  });

  it('says why a file was refused in the document’s words, and that it was not saved where none does', async () => {
    chosen(document);
    const notPrinted = [{ field: 'status', code: 'notAvailable', message: 'server english' }];
    for (const [error, said] of [
      // Both would else be said in the server's English.
      [refusal(ErrorCodes.FILE_CATEGORY_INACTIVE), ar(`${P}.notSaved`)],
      [refusal(ErrorCodes.BUSINESS_RULE_VIOLATION), ar(`${P}.notSaved`)],
      // One the three word each in its own way: it says whose refusals the card was handed.
      [
        refusal(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 422, notPrinted),
        ar(`${words}.refusals.paperNotAvailable`),
      ],
      [refusal(ErrorCodes.FORBIDDEN, 403), null],
    ] as const) {
      document.file.mockRejectedValue(error);
      const html = await save();
      expect(alertOf(html), error.code).toBe(said ?? errorMessage(error, 'ar'));
      expect(html, error.code).not.toContain('server english');
    }
  });

  it('refused for a record that moved, says so once it is read again, and carries its new version', async () => {
    chosen(document, { version: 6 });
    document.file.mockRejectedValue(refusal(ErrorCodes.STALE_DOCUMENT, 409));
    record(document, { version: 6 }, { rereading: true });
    expect(alertOf(await save())).toBeNull();
    record(document, { version: 6 }, { unread: true });
    expect(alertOf(drawn())).toBe(ar(`${words}.refusals.staleUnread`));
    record(document, { version: 8 });
    expect(alertOf(drawn())).toBe(ar(`${words}.refusals.stale`));
    document.file.mockResolvedValue({} as never);
    await save();
    expect(document.file.mock.lastCall?.[0]).toEqual({ id, file: PAPER, version: 8 });
  });

  it('takes the copy off by the version alone, saying first what that does to the document', async () => {
    record(document, { signedCopy: COPY, version: 9 });
    drawn();
    expect(press(`${P}.remove`)).toContain(ar(`${words}.signedCopy.removeBody`));
    expect(isOpen(await confirmRemoval(document))).toBe(false);
    for (const { of: whose, remove } of DOCUMENTS) {
      expect(
        remove.mock.calls.map(([sent]) => sent),
        whose,
      ).toEqual(whose === of ? [{ id, version: 9 }] : []);
    }
    expect(success).toHaveBeenLastCalledWith(ar(`${P}.removed`));
  });

  it('closes, saying that the record moved on, where another took the copy off first', async () => {
    record(document, { signedCopy: COPY, version: 9 });
    drawn();
    press(`${P}.remove`);
    document.remove.mockRejectedValue(refusal(ErrorCodes.NOT_FOUND, 404));
    expect(isOpen(await confirmRemoval(document))).toBe(true);
    record(document, { signedCopy: null, version: 10 });
    expect(isOpen(drawn())).toBe(false);
    expect(failed.mock.calls).toEqual([
      [ar('administration.purchaseRequests.refusals.movedTitle'), ar(`${words}.refusals.moved`)],
    ]);
  });
});

describe('an adjustment’s copy filed before it was last submitted', () => {
  const note = (over: Parameters<typeof adjustmentPending>[0]): string | null => {
    now = (
      <StockAdjustmentSignedCopy
        adjustment={adjustmentPending(over)}
        {...READ}
        onRefused={onRefused}
      />
    );
    return /role="note" data-signed-copy-stale=""[^>]*>([^<]*)</u.exec(drawn())?.[1] ?? null;
  };

  it('says so under the file, and holds nothing back', () => {
    const old = { signedCopy: COPY, signedCopyStale: true };
    expect(note(old)).toBe(ar('administration.stockAdjustments.signedCopy.stale'));
    const html = drawn();
    expect(html.indexOf('data-signed-copy-stale')).toBeGreaterThan(html.indexOf(COPY.fileName));
    expect(acts()).toEqual(['open', 'replace', 'remove']);
    expect(page.buttons.filter(({ disabled }) => disabled === true)).toEqual([]);
    // To every reader: whoever decides is one who may file nothing.
    expect(note({ ...old, availableActions: [] })).not.toBeNull();
  });

  it('says nothing of a copy that is of what was submitted, nor where there is none', () => {
    expect(note({ signedCopy: COPY })).toBeNull();
    expect(note({ signedCopy: null, signedCopyStale: true })).toBeNull();
  });
});

describe('an adjustment returned while its first copy is being filed', () => {
  it('keeps the dialog and its file until the press is refused, which closes it and says why', async () => {
    const [, , adjustment] = DOCUMENTS;
    chosen(adjustment);
    now = (
      <StockAdjustmentSignedCopy
        adjustment={adjustmentReturned({ version: 9 })}
        {...READ}
        onRefused={onRefused}
      />
    );
    expect(isOpen(drawn())).toBe(true);
    adjustment.file.mockRejectedValue(refusal(ErrorCodes.ADMINISTRATION_INVALID_TRANSITION));
    expect(await save()).toBe('');
    expect(failed.mock.calls).toEqual([
      [
        ar('administration.purchaseRequests.refusals.movedTitle'),
        ar('administration.stockAdjustments.refusals.moved'),
      ],
    ]);
  });
});
