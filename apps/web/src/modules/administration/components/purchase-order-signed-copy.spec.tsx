// The copy of a purchase order that its supplier signed (P4 plan §8.2, §9.4; P4.W4), proven against what
// its card draws. The card is the RFQ's, whose own spec holds what the two share
// (`rfq-signed-copy.spec.tsx`); here is what is the order's: from when it stands and until when each act
// on it is drawn, a closed order's withdrawal never, which is said to whoever would look for it; its
// words, its calls and its refusals; and a write that no answer came to, told by the copy the re-read
// shows.
//
// The suite runs in node with no DOM. The states and the refs of the card's own components are kept from
// one drawing to the next, and their effects run when what they watch has changed; the buttons, the
// frame, the picker and the viewer are watched. A case runs what the last drawing drew, and draws the
// card again.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type * as ButtonModule from '../../../shared/ui/Button';
import {
  ADMINISTRATION_PURCHASE_ORDER_STATUSES,
  ErrorCodes,
  type AdministrationPurchaseOrderDetailDto,
  type AdministrationRfqDetailDto,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { toast } from '../../../shared/ui/toast/toast-store';
import * as ordersApi from '../api/purchase-orders-api';
import * as rfqsApi from '../api/rfqs-api';
import { act } from '../purchase-request-fixtures';
import { orderDetail } from '../purchase-order-fixtures';
import { awardedRfq, signedCopy } from '../rfq-fixtures';
import { ar, renderScreen, text } from '../screen-fixtures';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
import { ModuleFileViewer } from './ModuleFileViewer';
import { PurchaseOrderSignedCopy, RfqSignedCopy } from './SignedCopyCard';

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
  /** Every button drawn on the way to a settled card, the drawings that did not last included. */
  passed: [] as Record<string, unknown>[],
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
      page.passed.push({ ...props });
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
vi.mock('../api/purchase-orders-api', async (importOriginal) => ({
  ...(await importOriginal<typeof ordersApi>()),
  fetchPurchaseOrderSignedCopy: vi.fn(),
  filePurchaseOrderSignedCopy: vi.fn(),
  removePurchaseOrderSignedCopy: vi.fn(),
}));
vi.mock('../api/rfqs-api', async (importOriginal) => ({
  ...(await importOriginal<typeof rfqsApi>()),
  fileRfqSignedCopy: vi.fn(),
  removeRfqSignedCopy: vi.fn(),
}));

const O = 'administration.purchaseOrders';
/** What names no document is said in the RFQ's words. */
const P = 'administration.rfqs.signedCopy';
const FILES = 'administration.purchaseRequests.attachments';
/** What is said of a press refused after its dialog was closed. */
const LATE = 'administration.purchaseRequests.refusals';
const NUMBER = 'PO-2026-000007';
const ISSUE = 'administrationPurchaseOrder.issue';
const file = vi.mocked(ordersApi.filePurchaseOrderSignedCopy);
const remove = vi.mocked(ordersApi.removePurchaseOrderSignedCopy);
const bytes = vi.mocked(ordersApi.fetchPurchaseOrderSignedCopy);
const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
const told = vi.spyOn(toast, 'info').mockImplementation(() => 'toast');
const onRefused = vi.fn();

const MAY = [act('signedCopy', ISSUE)];
const PAPER = { name: 'signed.pdf', type: 'application/pdf', size: 9 } as File;
/** The copy on the order: filed before, or by the press a case makes. */
const COPY = signedCopy({ fileId: 'f-1', fileName: 'po-signed.pdf' });
const FILED = signedCopy({ fileId: 'f-2', fileName: 'signed.pdf', size: 9 });

/** The record the card is handed now, and how it was last read. */
let now: { order: AdministrationPurchaseOrderDetailDto; unread: boolean; rereading: boolean };
const record = (over: Partial<AdministrationPurchaseOrderDetailDto> = {}, read = {}): void => {
  now = {
    order: orderDetail({ availableActions: MAY, ...over }),
    unread: false,
    rereading: false,
    ...read,
  };
};
/** The order cancelled since, with the copy it had. */
const cancelled = (over: Partial<AdministrationPurchaseOrderDetailDto> = {}): void =>
  record({ status: 'cancelled', version: 8, availableActions: [], ...over });
/** An RFQ handed to its own card, for what the two do not share. */
let rfq: AdministrationRfqDetailDto | null = null;

beforeEach(() => {
  page.held = {};
  page.watched = {};
  doc.activeElement = doc.body;
  rfq = null;
  vi.clearAllMocks();
  file.mockResolvedValue(orderDetail());
  remove.mockResolvedValue(orderDetail());
  record();
});

/** The card as it settles: drawn, its effects run, and drawn over what they left. */
const drawn = (): string => {
  const { order, ...read } = now;
  page.passed = [];
  for (let turn = 0; turn < 10; turn += 1) {
    page.asked = {};
    page.due = [];
    page.dirty = false;
    page.buttons = [];
    page.picker = null;
    const html = renderScreen({
      element:
        rfq === null ? (
          <PurchaseOrderSignedCopy order={order} {...read} onRefused={onRefused} />
        ) : (
          <RfqSignedCopy rfq={rfq} {...read} onRefused={onRefused} />
        ),
      route: '/',
      path: '/',
      keys: [ISSUE],
    });
    for (const effect of page.due) effect();
    if (!page.dirty) return html;
  }
  throw new Error('the card never settles');
};
const button = (word: string): Record<string, unknown> | undefined =>
  page.buttons.find((one) => one['aria-label'] === ar(word) || one.children === ar(word));
/** Whether the confirm waited, in each drawing that had one. */
const waited = (confirm: string): unknown[] =>
  page.passed.filter((one) => one.children === ar(confirm)).map((one) => one.loading);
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
const pick = (picked: File): string => {
  (page.picker?.onFiles as (files: File[]) => void)([picked]);
  return drawn();
};
const save = async (): Promise<string> => {
  let sent: unknown;
  frame().required.guard(() => (sent = frame().onSave()))();
  await sent;
  return drawn();
};
/** The removal's own confirm, which answers nothing to wait for. */
const confirmRemoval = async (): Promise<string> => {
  (button('common.remove')?.onClick as () => void)();
  await vi.waitFor(() => expect(remove).toHaveBeenCalled());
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

const refusal = (code: string, status = 422): ApiError =>
  new ApiError(code, 'server english', status);
const stale = refusal(ErrorCodes.STALE_DOCUMENT, 409);
const moved = refusal(ErrorCodes.ADMINISTRATION_INVALID_TRANSITION);
/** The server broke as it answered: the write may have landed. */
const lost = refusal(ErrorCodes.INTERNAL, 503);
const MOVED = [
  ar('administration.purchaseRequests.refusals.movedTitle'),
  ar(`${O}.refusals.moved`),
];

describe('the card', () => {
  it('stands from the issue on, and on an order that has ended only for the copy it kept', () => {
    const stands = (signed: AdministrationPurchaseOrderDetailDto['signedCopy']): string[] =>
      ADMINISTRATION_PURCHASE_ORDER_STATUSES.filter((status) => {
        record({ status, signedCopy: signed, availableActions: [] });
        const html = drawn();
        expect(html === '', status).toBe(!html.includes('data-order-signed-copy=""'));
        return html !== '';
      });
    // An order cancelled with none is not said to be waiting for one.
    expect(stands(null)).toEqual(['issued', 'closed']);
    expect(stands(COPY)).toEqual([...ADMINISTRATION_PURCHASE_ORDER_STATUSES]);
  });

  it('is the order’s, and says of an issued one with no copy that it has none yet', () => {
    const html = drawn();
    expect(html).toContain(ar(`${O}.signedCopy.title`));
    expect(html).not.toContain(ar(`${P}.title`));
    expect(html).not.toContain('data-rfq-signed-copy');
    expect(html).toContain(ar(`${P}.none`));
    expect(html).toContain(ar(`${P}.caption`, { size: '10' }));
    expect(acts()).toEqual(['add']);
  });

  it('draws each act while the server takes it: a closed order’s copy is replaced, and never taken off', () => {
    const on = (over: Partial<AdministrationPurchaseOrderDetailDto>): string[] => {
      record({ signedCopy: COPY, ...over });
      drawn();
      return acts();
    };
    expect(on({})).toEqual(['open', 'replace', 'remove']);
    // The act is listed on a closed order, whose withdrawal the server refuses.
    expect(on({ status: 'closed' })).toEqual(['open', 'replace']);
    expect(on({ status: 'cancelled', availableActions: [] })).toEqual(['open']);
    // Whoever may read the order may open its copy, and no more.
    expect(on({ availableActions: [] })).toEqual(['open']);
  });

  it('tells whoever may replace a closed order’s copy that it stays, and nobody else (P5.W5a)', () => {
    const kept = (over: Partial<AdministrationPurchaseOrderDetailDto>): string | null => {
      record({ signedCopy: COPY, ...over });
      const said = /data-signed-copy-kept=""[^>]*>([^<]*)</u.exec(drawn());
      return said?.[1] ?? null;
    };
    const closed = { status: 'closed' } as const;
    expect(kept(closed)).toBe(ar(`${O}.signedCopy.kept`));
    // Under the file it speaks of.
    const html = drawn();
    expect(html.indexOf('data-signed-copy-kept')).toBeGreaterThan(html.indexOf(COPY.fileName));
    // Where the bin stands, where no copy was kept, and where another may not be filed: it would promise
    // what the server refuses.
    expect(kept({})).toBeNull();
    expect(kept({ ...closed, signedCopy: null })).toBeNull();
    expect(kept({ status: 'cancelled', availableActions: [] })).toBeNull();
    expect(kept({ ...closed, availableActions: [] })).toBeNull();
    const held = [act('signedCopy', ISSUE, 'outOfReach')];
    expect(kept({ ...closed, availableActions: held })).toBeNull();
  });

  it('holds the acts back where the order is out of the reader’s reach, saying why, once in words', () => {
    const over = { availableActions: [act('signedCopy', ISSUE, 'outOfReach')] };
    const held = { disabled: true, title: ar(`${O}.reasons.outOfReach`) };
    const reasons = (html: string): (string | undefined)[] =>
      [...html.matchAll(/data-act-reason=""[^>]*>([^<]*)</gu)].map(([, said]) => said);
    record({ signedCopy: COPY });
    expect(reasons(drawn())).toEqual([]);
    record(over);
    const none = drawn();
    expect(none).not.toContain(ar(`${P}.caption`, { size: '10' }));
    expect(reasons(none)).toEqual([held.title]);
    expect(button(`${P}.add`)).toMatchObject(held);
    record({ ...over, signedCopy: COPY });
    const html = drawn();
    expect(reasons(html)).toEqual([held.title]);
    // Under the file and its buttons, which it speaks of.
    expect(html.indexOf('data-act-reason')).toBeGreaterThan(html.indexOf(COPY.fileName));
    expect(button(`${P}.replace`)).toMatchObject(held);
    expect(button(`${P}.remove`)).toMatchObject(held);
    expect(button(`${P}.open`)?.disabled).toBeUndefined();
  });

  it('opens the copy by the order’s own route, and reads the order again when it would not open', () => {
    record({ status: 'cancelled', signedCopy: COPY, availableActions: [] });
    drawn();
    expect(viewer().file).toBeNull();
    expect(isOpen(press(`${P}.open`))).toBe(true);
    expect(viewer().file).toMatchObject({ id: 'f-1', label: ar(`${O}.signedCopy.title`) });
    void viewer().load();
    expect(bytes).toHaveBeenCalledExactlyOnceWith('po-1');
    const pending = refusal(ErrorCodes.FILE_SCAN_PENDING);
    expect(viewer().refusal(pending)).toBe(errorMessage(pending, 'ar'));
    expect(viewer().refusal(refusal(ErrorCodes.NOT_FOUND, 404))).toBe(ar(`${FILES}.loadFailed`));
    viewer().onRefused(pending);
    expect(onRefused).toHaveBeenCalledOnce();
  });

  it('does not open a copy that is under scan or blocked, and takes another over it', () => {
    for (const scanStatus of ['pending', 'blocked'] as const) {
      record({ signedCopy: { ...COPY, scanStatus } });
      expect(drawn()).toContain(ar(`${FILES}.scan.${scanStatus}`));
      expect(acts(), scanStatus).toEqual(['replace', 'remove']);
    }
  });
});

/** The dialog open over an issued order with `copy`, a file chosen in it. */
const chosen = (copy: AdministrationPurchaseOrderDetailDto['signedCopy'] = null): void => {
  record({ version: 6, signedCopy: copy });
  drawn();
  press(copy === null ? `${P}.add` : `${P}.replace`);
  pick(PAPER);
};

describe('the filing', () => {
  it('sends the file with the version the order now has, and says so in the order’s words', async () => {
    chosen();
    expect(frame().description).toBe(NUMBER);
    record({ version: 12 });
    drawn();
    expect(isOpen(await save())).toBe(false);
    expect(file.mock.lastCall?.[0]).toEqual({ id: 'po-1', file: PAPER, version: 12 });
    expect(success).toHaveBeenLastCalledWith(ar(`${P}.saved`));
    // A 204: who may issue orders and not read them is told that this one is out of their reach.
    chosen(COPY);
    file.mockResolvedValue(undefined);
    await save();
    expect(success).toHaveBeenLastCalledWith(ar(`${P}.saved`), ar(`${O}.outcomes.gone`));
  });

  it('says of a file it could not save that it was not saved, where no shared word does', async () => {
    chosen();
    for (const [code, words] of [
      // Both would else be said in the server's English.
      [ErrorCodes.FILE_CATEGORY_INACTIVE, ar(`${P}.notSaved`)],
      [ErrorCodes.BUSINESS_RULE_VIOLATION, ar(`${P}.notSaved`)],
      [ErrorCodes.FILE_TYPE_NOT_ALLOWED, null],
      [ErrorCodes.FILE_TOO_LARGE, null],
      [ErrorCodes.FORBIDDEN, null],
    ] as const) {
      const error = refusal(code);
      file.mockRejectedValue(error);
      const html = await save();
      expect(alertOf(html), code).toBe(words ?? errorMessage(error, 'ar'));
      expect(html, code).not.toContain('server english');
    }
    expect(alertOf(pick({ ...PAPER, name: 'again.pdf' }))).toBeNull();
  });

  it('says on its field that the file did not arrive', async () => {
    chosen();
    file.mockRejectedValue(
      new ApiError(ErrorCodes.VALIDATION_FAILED, 'server english', 400, [
        { field: 'file', code: 'INVALID', message: 'server english' },
      ]),
    );
    expect(await save()).toContain(ar('administration.rfqs.refusals.fileMissing'));
  });

  it('waits for an order that moved, says that it did, and keeps the file for the next press', async () => {
    chosen();
    file.mockRejectedValue(stale);
    record({ version: 6 }, { rereading: true });
    expect(alertOf(await save())).toBeNull();
    expect(frame().busy).toBe(true);
    record({ version: 6 }, { unread: true });
    expect(alertOf(drawn())).toBe(ar(`${O}.refusals.staleUnread`));
    record({ version: 8 });
    expect(alertOf(drawn())).toBe(ar(`${O}.refusals.stale`));
    expect(page.picker?.initialFiles).toEqual([PAPER]);
    file.mockResolvedValue(orderDetail());
    await save();
    expect(file.mock.lastCall?.[0]).toEqual({ id: 'po-1', file: PAPER, version: 8 });
  });

  it('closes once the order was cancelled, saying so, whether or not it still has a card', async () => {
    for (const copy of [COPY, null]) {
      vi.clearAllMocks();
      chosen(copy);
      cancelled({ signedCopy: copy });
      // Nothing was pressed: the re-read takes away neither the dialog nor the file in it.
      expect(isOpen(drawn())).toBe(true);
      expect(failed).not.toHaveBeenCalled();
      file.mockRejectedValue(moved);
      expect(isOpen(await save())).toBe(false);
      expect(failed.mock.calls).toEqual([MOVED]);
      expect(told).not.toHaveBeenCalled();
      expect(drawn() === '').toBe(copy === null);
    }
  });

  it('that no answer came to is done once the order holds another copy of the size sent', async () => {
    for (const before of [null, COPY]) {
      vi.clearAllMocks();
      chosen(before);
      file.mockRejectedValue(lost);
      // Not read again yet: nothing says so, and the dialog stays with its words.
      const html = await save();
      expect(isOpen(html)).toBe(true);
      expect(alertOf(html)).toBe(errorMessage(lost, 'ar'));
      record({ version: 7, signedCopy: FILED });
      expect(isOpen(drawn())).toBe(false);
      // Until it has closed, it offers no press that would file it once more.
      expect(waited('common.save')).toEqual([true]);
      // It is claimed for nobody: a copy does not say who filed it.
      expect(told.mock.calls).toEqual([[ar(`${P}.saved`), ar(`${P}.unconfirmed`)]]);
      expect(failed).not.toHaveBeenCalled();
      expect(success).not.toHaveBeenCalled();
    }
    // It is told once: the next one opens, and with no file.
    expect(isOpen(press(`${P}.replace`))).toBe(true);
    expect(page.picker?.initialFiles).toEqual([]);
    expect(told).toHaveBeenCalledOnce();
  });

  it('is not held when it is answered after the dialog was closed', async () => {
    chosen();
    let refuse: (error: Error) => void = () => undefined;
    file.mockReturnValue(new Promise((_, reject) => (refuse = reject)));
    const pressing = save();
    press('common.cancel');
    refuse(lost);
    await pressing;
    // It is told at once, by the act's name: it may have landed.
    expect(failed.mock.calls).toEqual([
      [
        ar(`${LATE}.unconfirmedTitle`, { act: ar(`${P}.add`) }),
        `${NUMBER}: ${ar(`${LATE}.unconfirmed`)}`,
      ],
    ]);
    record({ version: 7, signedCopy: FILED });
    drawn();
    expect(isOpen(press(`${P}.replace`))).toBe(true);
    expect(alertOf(drawn())).toBeNull();
    expect(told).not.toHaveBeenCalled();
  });

  it('refused late for an order that moved, leaves the file for the next opening', async () => {
    for (const [error, kept] of [
      [stale, [PAPER]],
      [refusal(ErrorCodes.FORBIDDEN, 403), []],
    ] as const) {
      chosen();
      let refuse: (why: Error) => void = () => undefined;
      file.mockReturnValue(new Promise((_, reject) => (refuse = reject)));
      const pressing = save();
      press('common.cancel');
      refuse(error);
      await pressing;
      drawn();
      press(`${P}.add`);
      expect(page.picker?.initialFiles).toEqual(kept);
      press('common.cancel');
    }
  });

  it('is done too on an order cancelled since, which kept the copy', async () => {
    chosen();
    file.mockRejectedValue(lost);
    await save();
    cancelled({ signedCopy: FILED });
    expect(isOpen(drawn())).toBe(false);
    expect(told).toHaveBeenCalledOnce();
    expect(failed).not.toHaveBeenCalled();
  });

  it('is not settled by another person’s file, nor by the copy that was there, nor once refused', async () => {
    chosen(FILED);
    file.mockRejectedValue(lost);
    await save();
    // As long as the file sent, and there before it was.
    record({ version: 7, signedCopy: FILED });
    expect(isOpen(drawn())).toBe(true);
    record({ version: 8, signedCopy: { ...FILED, fileId: 'f-9', size: 10 } });
    const html = drawn();
    expect(isOpen(html)).toBe(true);
    expect(alertOf(html)).toBe(errorMessage(lost, 'ar'));
    press('common.cancel');
    // A refusal stored nothing, so what the order holds is another's.
    chosen(FILED);
    file.mockRejectedValue(stale);
    await save();
    record({ version: 9, signedCopy: { ...FILED, fileId: 'f-10' } });
    expect(isOpen(drawn())).toBe(true);
    expect(told).not.toHaveBeenCalled();
  });

  it('is known by the press no answer came to, though the next one was refused for the version it moved', async () => {
    chosen();
    file.mockRejectedValueOnce(lost).mockRejectedValueOnce(stale);
    await save();
    await save();
    expect(file).toHaveBeenCalledTimes(2);
    record({ version: 7, signedCopy: FILED });
    expect(isOpen(drawn())).toBe(false);
    expect(told).toHaveBeenCalledExactlyOnceWith(ar(`${P}.saved`), ar(`${P}.unconfirmed`));
    expect(failed).not.toHaveBeenCalled();
    // And the file is not there to be filed once more.
    press(`${P}.replace`);
    expect(page.picker?.initialFiles ?? []).toEqual([]);
  });
});

describe('an answer that comes after its dialog was closed', () => {
  it('leaves alone the other act opened meanwhile, whichever way it went', async () => {
    for (const answers of ['taken', 'refused'] as const) {
      vi.clearAllMocks();
      chosen(COPY);
      let answer: (how: typeof answers) => void = () => undefined;
      file.mockReturnValue(
        new Promise((resolve, reject) => {
          answer = (how) => {
            if (how === 'taken') resolve(orderDetail());
            else reject(stale);
          };
        }),
      );
      const pressing = save();
      press('common.cancel');
      expect(press(`${P}.remove`), answers).toContain(ar(`${O}.signedCopy.removeBody`));
      answer(answers);
      await pressing;
      expect(drawn(), answers).toContain(ar(`${O}.signedCopy.removeBody`));
      if (answers === 'taken') expect(success).toHaveBeenCalledWith(ar(`${P}.saved`));
      else
        expect(failed).toHaveBeenCalledExactlyOnceWith(
          ar(`${LATE}.notDoneTitle`, { act: ar(`${P}.replace`) }),
          `${NUMBER}: ${ar(`${LATE}.movedBefore`)}`,
        );
      press('common.cancel');
    }
  });

  it('taken, leaves open the same dialog opened again meanwhile: it is for another file', async () => {
    chosen(COPY);
    let land: () => void = () => undefined;
    file.mockReturnValue(new Promise((done) => (land = () => done(orderDetail()))));
    const pressing = save();
    press('common.cancel');
    press(`${P}.replace`);
    land();
    await pressing;
    expect(success).toHaveBeenCalledWith(ar(`${P}.saved`));
    expect(isOpen(drawn())).toBe(true);
  });
});

describe('the removal', () => {
  const HELD = { signedCopy: COPY, version: 9 };
  const asked = (): string => {
    record(HELD);
    drawn();
    return press(`${P}.remove`);
  };

  it('says what it does to the order, and takes the version alone', async () => {
    const html = asked();
    expect(html).toContain(ar(`${O}.signedCopy.removeBody`));
    expect(html).not.toContain(ar(`${P}.removeBody`));
    expect(isOpen(await confirmRemoval())).toBe(false);
    expect(remove.mock.lastCall?.[0]).toEqual({ id: 'po-1', version: 9 });
    expect(success).toHaveBeenCalledWith(ar(`${P}.removed`));
  });

  it('is sent once by a double click', async () => {
    asked();
    const confirm = button('common.remove')?.onClick as () => void;
    confirm();
    confirm();
    await vi.waitFor(() => expect(success).toHaveBeenCalled());
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('says that the order moved, in the order’s words, and carries the version it then has', async () => {
    asked();
    remove.mockRejectedValue(stale);
    await confirmRemoval();
    record({ ...HELD, version: 10 });
    expect(alertOf(drawn())).toBe(ar(`${O}.refusals.stale`));
    await confirmRemoval();
    expect(remove.mock.lastCall?.[0]).toEqual({ id: 'po-1', version: 10 });
  });

  it('closes, saying the order moved on, once there is nothing it may take off', async () => {
    for (const [error, over] of [
      // Taken off by another, who may have been refused nothing here.
      [refusal(ErrorCodes.NOT_FOUND, 404), { signedCopy: null, version: 10 }],
      [moved, { ...HELD, status: 'cancelled', availableActions: [] }],
      // The act is still listed on a closed order, which keeps its copy.
      [moved, { ...HELD, status: 'closed' }],
    ] as const) {
      vi.clearAllMocks();
      asked();
      remove.mockRejectedValue(error);
      expect(isOpen(await confirmRemoval())).toBe(true);
      record({ ...over, availableActions: 'availableActions' in over ? [] : MAY });
      expect(isOpen(drawn())).toBe(false);
      expect(failed.mock.calls).toEqual([MOVED]);
      expect(told).not.toHaveBeenCalled();
    }
  });

  it('that no answer came to is done once the order holds no copy, and not before', async () => {
    asked();
    remove.mockRejectedValue(lost);
    const html = await confirmRemoval();
    expect(alertOf(html)).toBe(errorMessage(lost, 'ar'));
    record({ ...HELD, version: 10 });
    expect(isOpen(drawn())).toBe(true);
    // Pressed again, it is refused for the version it moved: still the one that may have landed.
    remove.mockRejectedValue(stale);
    await confirmRemoval();
    record({ version: 11 });
    expect(isOpen(drawn())).toBe(false);
    expect(waited('common.remove')).toEqual([true]);
    expect(told.mock.calls).toEqual([[ar(`${P}.removed`), ar(`${P}.unconfirmed`)]]);
    expect(failed).not.toHaveBeenCalled();
  });
});

describe('a write that landed and was never confirmed', () => {
  /** The card's own box, holding the button that files. */
  const focused = vi.fn();
  const seat = (): void => {
    const card = { querySelector: vi.fn(() => ({ focus: focused })) };
    ((page.held['SignedCopyCard:refs'] ?? [])[0] as { current: unknown }).current = card;
  };

  it('leaves the focus on the button that files, as a confirmed one does', async () => {
    drawn();
    seat();
    press(`${P}.add`);
    pick(PAPER);
    file.mockRejectedValue(lost);
    await save();
    expect(focused).not.toHaveBeenCalled();
    record({ signedCopy: FILED });
    drawn();
    expect(focused).toHaveBeenCalledOnce();
    press(`${P}.remove`);
    remove.mockRejectedValue(lost);
    await confirmRemoval();
    record();
    drawn();
    expect(focused).toHaveBeenCalledTimes(2);
  });

  it('is said of an RFQ’s too, which is read again for it', async () => {
    const RFQ = { availableActions: [act('signedCopy', 'administrationRfq.award')] };
    rfq = awardedRfq(RFQ);
    expect(drawn()).toContain('data-rfq-signed-copy=""');
    press(`${P}.add`);
    pick(PAPER);
    vi.mocked(rfqsApi.fileRfqSignedCopy).mockRejectedValue(lost);
    await save();
    expect(alertOf(drawn())).toBe(errorMessage(lost, 'ar'));
    rfq = awardedRfq({ ...RFQ, awardSignedCopy: FILED });
    expect(isOpen(drawn())).toBe(false);
    press(`${P}.remove`);
    vi.mocked(rfqsApi.removeRfqSignedCopy).mockRejectedValue(lost);
    (button('common.remove')?.onClick as () => void)();
    await new Promise((done) => setTimeout(done));
    expect(isOpen(drawn())).toBe(true);
    rfq = awardedRfq(RFQ);
    expect(isOpen(drawn())).toBe(false);
    expect(told.mock.calls).toEqual([
      [ar(`${P}.saved`), ar(`${P}.unconfirmed`)],
      [ar(`${P}.removed`), ar(`${P}.unconfirmed`)],
    ]);
    expect(failed).not.toHaveBeenCalled();
  });
});
