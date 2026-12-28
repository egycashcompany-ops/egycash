// The two dialogs of a draft's files — «إرفاق ملف» and a file's removal — once their write is refused
// (P2 plan §4.3, §9.5), proven against what they render: as the act dialogs, each says nothing of a
// request that moved, and waits, until it has been read again, and never says that the page shows the
// request as it now is while it could not be; and «إرفاق ملف» opened again after a moved version still
// holds the label and the file. A write no answer came to is told once the request shows it. That the file
// sent could not be read is said at its box, until another is picked. What each asks and sends is the
// record's spec's.
//
// The suite runs in node with no DOM, so nothing is pressed: React's `useState` is replaced by one
// that starts the card with a dialog open, and that dialog with its refusal, and keeps what is set.
// Each state is known by the component that asks for it, which the call's own stack names; so is each
// effect, which a case runs itself.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type * as DialogModule from '../../../shared/ui/Dialog';
import type * as UploadModule from '../../../shared/ui/FileUpload';
import type * as FormModule from '../../../shared/ui/form';
import type * as ActDialogs from './act-dialogs';
import type * as FrameModule from './AdministrationDialogFrame';
import { ErrorCodes, type AdministrationPurchaseRequestDetailDto } from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { toast } from '../../../shared/ui/toast/toast-store';
import { Dialog } from '../../../shared/ui/Dialog';
import { FileUpload } from '../../../shared/ui/FileUpload';
import { Input } from '../../../shared/ui/form';
import { act, purchaseRequestDetail, requestFile } from '../purchase-request-fixtures';
import { ar, renderScreen, text } from '../screen-fixtures';
import type * as requestsApi from '../api/purchase-requests-api';
import {
  addPurchaseRequestAttachment,
  removePurchaseRequestAttachment,
} from '../api/purchase-requests-api';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
import { PurchaseRequestAttachments, isolatedLabel } from './PurchaseRequestAttachments';
import { useRefusedPress } from './act-dialogs';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});
const page = vi.hoisted(() => ({
  /** What each component's states start at, in the order it asks for them. */
  starts: {} as Record<string, unknown[]>,
  /** The removal's own ref, kept from one drawing to the next. */
  asked: null as { current: unknown } | null,
  /** What the card holds by the time it is set, where another was opened meanwhile. */
  since: undefined as unknown,
  /** What those states were set to since, by the component and the order it asked for them in. */
  set: {} as Record<string, Record<number, unknown>>,
  /** The effects of the last drawing, by the component whose they are, in its order. */
  effects: {} as Record<string, (() => unknown)[]>,
}));
const focus = vi.hoisted(() => ({ leaves: vi.fn() }));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  /** The component that called the hook of this name. */
  const callerOf = (hook: string): string =>
    /\n\s+at (\w+)/u.exec(
      (new Error().stack ?? '').replace(new RegExp(`^[^]*?${hook}.*`, 'u'), ''),
    )?.[1] ?? '';
  return {
    ...actual,
    useState: (initial: unknown) => {
      const caller = callerOf('useState');
      const states = page.starts[caller] ?? [];
      if (states.length === 0) return actual.useState(initial);
      const at = -states.length;
      const value = states.shift();
      const set = (next: unknown): void => {
        (page.set[caller] ??= {})[at] =
          typeof next === 'function'
            ? (next as (was: unknown) => unknown)(page.since ?? value)
            : next;
      };
      return [value, set];
    },
    useRef: (initial: unknown) =>
      callerOf('useRef') === 'RemoveFileDialog'
        ? (page.asked ??= { current: initial })
        : actual.useRef(initial),
    useEffect: (effect: () => unknown) => {
      (page.effects[callerOf('useEffect')] ??= []).push(effect);
    },
  };
});

vi.mock('./act-dialogs', async (importOriginal) => {
  const actual = await importOriginal<typeof ActDialogs>();
  return { ...actual, useRefusedPress: vi.fn(actual.useRefusedPress) };
});
vi.mock('./AdministrationDialogFrame', async (importOriginal) => {
  const actual = await importOriginal<typeof FrameModule>();
  return {
    ...actual,
    AdministrationDialogFrame: vi.fn(actual.AdministrationDialogFrame),
    useOpenerFocus: () => ({ openerLeaves: focus.leaves }),
  };
});
vi.mock('../api/purchase-requests-api', async (importOriginal) => ({
  ...(await importOriginal<typeof requestsApi>()),
  addPurchaseRequestAttachment: vi.fn(),
  removePurchaseRequestAttachment: vi.fn(),
}));
vi.mock('../../../shared/ui/Dialog', async (importOriginal) => {
  const actual = await importOriginal<typeof DialogModule>();
  return { ...actual, Dialog: vi.fn(actual.Dialog) };
});
vi.mock('../../../shared/ui/FileUpload', async (importOriginal) => {
  const actual = await importOriginal<typeof UploadModule>();
  return { ...actual, FileUpload: vi.fn(actual.FileUpload) };
});
vi.mock('../../../shared/ui/form', async (importOriginal) => {
  const actual = await importOriginal<typeof FormModule>();
  const { createElement } = await vi.importActual<typeof ReactModule>('react');
  return {
    ...actual,
    Input: vi.fn((props: Parameters<typeof actual.Input>[0]) => createElement(actual.Input, props)),
  };
});
const dialog = vi.mocked(Dialog);

const P = 'administration.purchaseRequests';
const EDIT = 'administrationPurchaseRequest.edit';
const FILE = requestFile();
const DRAFT = purchaseRequestDetail({
  status: 'draft',
  version: 3,
  attachments: [FILE],
  availableActions: [act('edit', EDIT)],
});

afterEach(() => {
  page.starts = {};
});

interface Read {
  request?: AdministrationPurchaseRequestDetailDto;
  unread?: boolean;
  rereading?: boolean;
}
/** The files' card on `request`, its dialogs started from `starts`. */
const drawn = (
  starts: Record<string, unknown[]>,
  { request = DRAFT, unread = false, rereading = false }: Read = {},
): string => {
  page.starts = starts;
  page.set = {};
  page.effects = {};
  const html = renderScreen({
    element: (
      <PurchaseRequestAttachments
        request={request}
        unread={unread}
        rereading={rereading}
        onScanPending={() => undefined}
      />
    ),
    route: '/',
    path: '/',
    keys: [EDIT],
  });
  expect(Object.values(page.starts).flat(), 'a state nothing asked for').toEqual([]);
  return html.slice(html.indexOf('role="dialog"'));
};

/** The dialog open on `request`, its write refused with `error` when the request was `DRAFT`. */
const refused = (
  which: 'add' | 'remove',
  error: ApiError,
  read: Read = {},
): { alert: string | null; waits: boolean } => {
  const failure = { error, record: DRAFT };
  const dialog = drawn(
    which === 'add'
      ? {
          DocumentAttachments: [true, null, null],
          AddFileDialog: ['', null, false],
          useRefusedPress: [failure, { on: true }],
        }
      : {
          DocumentAttachments: [false, null, FILE],
          useRefusedPress: [null, { on: false }, failure, { on: FILE.attachmentId }],
        },
    read,
  );
  const alert = /<p role="alert"[^>]*>([\s\S]*?)<\/p>/u.exec(dialog)?.[1];
  const word = which === 'add' ? ar('common.save') : ar('common.remove');
  const confirm = [...dialog.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/gu)].find(
    (button) => text(button[1] ?? '') === word,
  );
  expect(confirm, `${which}: its confirm`).toBeDefined();
  return {
    alert: alert === undefined ? null : text(alert),
    waits: confirm?.[0].includes('disabled=""') === true,
  };
};

const stale = new ApiError(ErrorCodes.STALE_DOCUMENT, 'x', 409);
/** The request sent meanwhile: the server asks its status before its version. */
const sent = new ApiError(ErrorCodes.ADMINISTRATION_INVALID_TRANSITION, 'x', 422);

describe('a file’s write refused for a request that moved', () => {
  it.each(['add', 'remove'] as const)('waits for the request to be read again — %s', (which) => {
    for (const [error, words] of [
      [stale, 'stale'],
      [sent, 'moved'],
    ] as const) {
      for (const unread of [false, true]) {
        expect(refused(which, error, { rereading: true, unread }), words).toEqual({
          alert: null,
          waits: true,
        });
      }
      // It answered: the page does show the request as it now is, and the confirm carries its
      // version. A later read, for a file's scan, takes neither back, though it fail.
      const now = { ...DRAFT, version: 4 };
      for (const read of [{}, { rereading: true }, { unread: true }]) {
        expect(refused(which, error, { request: now, ...read }), words).toEqual({
          alert: ar(`${P}.refusals.${words}`),
          waits: false,
        });
      }
    }
    // Any other refusal says nothing of the page, so it waits for no read.
    const forbidden = new ApiError(ErrorCodes.FORBIDDEN, 'x', 403);
    expect(refused(which, forbidden, { rereading: true })).toEqual({
      alert: errorMessage(forbidden, 'ar'),
      waits: false,
    });
  });

  it.each(['add', 'remove'] as const)('says that it could not be read again — %s', (which) => {
    const words = { alert: ar(`${P}.refusals.staleUnread`), waits: false };
    expect(refused(which, stale, { unread: true })).toEqual(words);
    expect(refused(which, sent, { unread: true })).toEqual(words);
    expect(refused(which, sent).alert).toBe(ar(`${P}.refusals.moved`));
  });
});

describe('a file’s write refused as it is pressed', () => {
  const LABEL = 'صورة العطل';
  const PHOTO = new File([new Uint8Array(2048)], 'printer-fault.jpg', { type: 'image/jpeg' });
  const OTHER = requestFile({ attachmentId: 'a-other', label: 'فاتورة' });
  const LISTED = { ...DRAFT, attachments: [OTHER, FILE] };
  const lost = new ApiError(ErrorCodes.INTERNAL, 'x', 503);
  const CALL = {
    add: vi.mocked(addPurchaseRequestAttachment),
    remove: vi.mocked(removePurchaseRequestAttachment),
  } as const;
  /** The dialog open, over the refusal its last press left, if any. */
  const open = (which: 'add' | 'remove', left: unknown = null): Record<string, unknown[]> =>
    which === 'add'
      ? {
          DocumentAttachments: [true, null, null],
          AddFileDialog: [` ${LABEL} `, PHOTO, false, 1],
          useRefusedPress: [left, { on: true }],
        }
      : {
          DocumentAttachments: [false, null, FILE],
          useRefusedPress: [null, { on: false }, left, { on: FILE.attachmentId }],
        };
  /** Runs the confirm of the dialog drawn last, until its call has been answered. */
  const press = async (which: 'add' | 'remove'): Promise<void> => {
    if (which === 'add') {
      await vi.mocked(AdministrationDialogFrame).mock.lastCall?.[0].onSave();
      return;
    }
    const { props } = dialog.mock.calls.findLast(([given]) => given.open)?.[0].footer as {
      props: { children: { props: { onClick: () => void } }[] };
    };
    props.children[1]?.props.onClick();
    await vi.waitFor(() => expect(CALL.remove).toHaveBeenCalled());
    await new Promise((done) => setTimeout(done));
  };
  /** What the dialog keeps of a press refused with `error` on `LISTED`. */
  const leftBy = async (which: 'add' | 'remove', error: ApiError): Promise<unknown> => {
    CALL[which].mockRejectedValue(error);
    drawn(open(which), { request: LISTED });
    await press(which);
    // It closes over an outcome alone: a refusal is said in it.
    expect(page.set.DocumentAttachments, `${which}: still open`).toBeUndefined();
    return page.set.useRefusedPress?.[-2];
  };
  const alertOf = (html: string): string | null =>
    /<p role="alert"[^>]*>([\s\S]*?)<\/p>/u.exec(html)?.[1] ?? null;
  beforeEach(() => void vi.clearAllMocks());

  it.each(['add', 'remove'] as const)(
    'stays open and says why, of the version it was pressed on — %s',
    async (which) => {
      const forbidden = new ApiError(ErrorCodes.FORBIDDEN, 'x', 403);
      const left = await leftBy(which, forbidden);
      expect(alertOf(drawn(open(which, left), { request: LISTED }))).toBe(
        errorMessage(forbidden, 'ar'),
      );
      const moved = await leftBy(which, stale);
      const again = (read: Read): string | null =>
        alertOf(drawn(open(which, moved), { request: LISTED, ...read }));
      // The page still shows the version that was refused: read again, or not to be read.
      expect(again({ rereading: true })).toBeNull();
      expect(again({ unread: true })).toBe(ar(`${P}.refusals.staleUnread`));
      // And here the one after it, which a later read that fails does not take back.
      expect(again({ request: { ...LISTED, version: 4 }, unread: true })).toBe(
        ar(`${P}.refusals.stale`),
      );
    },
  );

  it('says at the file’s box that it could not be read, and no more once the file is another', async () => {
    const PDF = new File(['x'], 'printer-fault.pdf', { type: 'application/pdf' });
    const words = ar('administration.rfqs.refusals.fileMissing');
    const unread = new ApiError(ErrorCodes.VALIDATION_FAILED, 'server english', 400, [
      { field: 'file', code: 'INVALID', message: 'the file is empty' },
    ]);
    const over = (left: unknown, file: File | null, wrongType = false): string =>
      drawn(
        { ...open('add', left), AddFileDialog: [LABEL, file, wrongType, 1] },
        { request: LISTED },
      );
    const left = await leftBy('add', unread);
    const html = over(left, PHOTO);
    // The alert has the code's own sentence; the box has this one, once, in the place of its hint.
    expect(alertOf(html)).toBe(errorMessage(unread, 'ar'));
    expect(html.split(words)).toHaveLength(2);
    expect(html.indexOf(words)).toBeGreaterThan(html.indexOf(PHOTO.name));
    expect(html).not.toContain(ar(`${P}.attachments.fileHint`));
    // The next press is not held.
    expect(vi.mocked(AdministrationDialogFrame).mock.lastCall?.[0].busy).toBe(false);
    for (const [file, wrongType] of [
      [PDF, false],
      [null, false],
      [null, true],
    ] as const) {
      const another = over(left, file, wrongType);
      expect(alertOf(another)).toBeNull();
      expect(another).not.toContain(words);
      expect(another.includes(ar(`${P}.attachments.wrongType`))).toBe(wrongType);
    }
    // Any other refusal stays, whatever is picked, and says nothing at the box.
    const forbidden = new ApiError(ErrorCodes.FORBIDDEN, 'x', 403);
    const other = await leftBy('add', forbidden);
    for (const file of [PHOTO, PDF]) {
      const kept = over(other, file);
      expect(alertOf(kept)).toBe(errorMessage(forbidden, 'ar'));
      expect(kept).not.toContain(words);
      expect(kept).toContain(ar(`${P}.attachments.fileHint`));
    }
  });

  it('keeps which files were there: one of the same label and size is not the one just sent', async () => {
    const told = vi.spyOn(toast, 'info').mockImplementation(() => 'toast');
    const twin = requestFile({ attachmentId: 'a-twin', label: LABEL, size: PHOTO.size });
    const had = { ...LISTED, attachments: [twin] };
    CALL.add.mockRejectedValue(lost);
    drawn(open('add'), { request: had });
    await press('add');
    const left = page.set.useRefusedPress?.[-2];
    for (const [attachments, landed] of [
      [[twin], 0],
      [[twin, { ...twin, attachmentId: 'a-new' }], 1],
    ] as const) {
      drawn(open('add', left), {
        request: { ...had, version: 4, attachments: [...attachments] },
      });
      for (const run of page.effects.useClosedWhenLanded ?? []) run();
      expect(told).toHaveBeenCalledTimes(landed);
    }
  });

  it.each(['add', 'remove'] as const)(
    'sends the version the page shows by the next press, not the one refused — %s',
    async (which) => {
      const left = await leftBy(which, stale);
      vi.clearAllMocks();
      CALL[which].mockResolvedValue(DRAFT);
      drawn(open(which, left), { request: { ...LISTED, version: 5 } });
      // What was refused is taken back as the next press goes out.
      const pressed = press(which);
      expect(page.set.useRefusedPress?.[-2]).toBeNull();
      await pressed;
      // The file asked about, not the first of the list.
      expect(CALL[which]).toHaveBeenCalledExactlyOnceWith(
        which === 'add'
          ? { id: DRAFT.id, label: LABEL, file: PHOTO, version: 5 }
          : { id: DRAFT.id, attachmentId: FILE.attachmentId, version: 5 },
      );
    },
  );
});

describe('what «إرفاق ملف» takes', () => {
  const LABEL = 'صورة العطل';
  const PHOTO = new File([new Uint8Array(2048)], 'printer-fault.jpg', { type: 'image/jpeg' });
  const NOTE = new File(['x'], 'note.txt', { type: 'text/plain' });
  const WRONG = `${P}.attachments.wrongType`;
  const adding = (label: string, file: File | null, wrongType = false): string =>
    drawn({
      DocumentAttachments: [true, null, null],
      AddFileDialog: [label, file, wrongType, 1],
    });

  it('is one file of its types: another is refused in words, and not left in the list or held', () => {
    expect(adding(LABEL, null)).not.toContain(ar(WRONG));
    vi.mocked(FileUpload).mock.lastCall?.[0].onFiles([PHOTO]);
    expect(page.set.AddFileDialog).toEqual({ [-3]: PHOTO, [-2]: false });
    // Dropped over the one picked before: neither is held, and a fresh picker lists neither.
    adding(LABEL, PHOTO);
    vi.mocked(FileUpload).mock.lastCall?.[0].onFiles([NOTE]);
    expect(page.set.AddFileDialog).toEqual({ [-3]: null, [-2]: true, [-1]: 2 });
    expect(adding(LABEL, null, true)).toContain(ar(WRONG));
    // Its ✕ takes the file back, and the words with it.
    vi.mocked(FileUpload).mock.lastCall?.[0].onFiles([]);
    expect(page.set.AddFileDialog).toEqual({ [-3]: null, [-2]: false });
  });

  it('is a label as long as a file’s name may be, kept as it is typed', () => {
    adding('', null);
    const box = vi.mocked(Input).mock.lastCall?.[0];
    expect(box).toMatchObject({ value: '', maxLength: 200 });
    box?.onChange?.({ target: { value: LABEL } } as never);
    expect(page.set.AddFileDialog).toEqual({ [-4]: LABEL });
  });

  it('is never sent without a label or a file: the confirm stops to mark what is missing', () => {
    for (const [label, file, sends] of [
      ['  ', PHOTO, 0],
      [LABEL, null, 0],
      [LABEL, PHOTO, 1],
    ] as const) {
      adding(label, file);
      const send = vi.fn();
      vi.mocked(AdministrationDialogFrame).mock.lastCall?.[0].required.guard(send)();
      expect(send).toHaveBeenCalledTimes(sends);
    }
  });

  it('is asked under the number of a returned draft, which a late refusal names too', () => {
    for (const number of [null, 'PR-2026-000007']) {
      vi.mocked(useRefusedPress).mockClear();
      drawn({ DocumentAttachments: [true, null, null] }, { request: { ...DRAFT, number } });
      expect(vi.mocked(AdministrationDialogFrame).mock.lastCall?.[0].description).toBe(
        number ?? undefined,
      );
      expect(vi.mocked(useRefusedPress).mock.calls[0]?.[1]).toEqual({
        act: ar(`${P}.attachments.add`),
        of: number,
      });
    }
  });
});

describe('the question about one file, answered late', () => {
  afterEach(() => {
    page.since = undefined;
  });

  it('is told by that file, and not held against the next one asked about', () => {
    vi.mocked(useRefusedPress).mockClear();
    drawn({ DocumentAttachments: [false, null, FILE] });
    expect(vi.mocked(useRefusedPress).mock.calls[1]?.slice(0, 2)).toEqual([
      FILE.attachmentId,
      { act: ar(`${P}.attachments.remove`), of: isolatedLabel(FILE.label) },
    ]);
  });

  it('is closed, and never one asked since about another', () => {
    const other = { ...FILE, attachmentId: 'a-other' };
    for (const [since, left] of [
      [FILE, null],
      [other, other],
    ]) {
      dialog.mockClear();
      drawn({ DocumentAttachments: [false, null, FILE] });
      page.since = since;
      dialog.mock.calls.find(([props]) => props.open)?.[0].onClose();
      expect(page.set.DocumentAttachments?.[-1]).toBe(left);
      page.since = undefined;
    }
  });
});

describe('«إرفاق ملف» opened again', () => {
  const LABEL = 'صورة العطل';
  const PHOTO = new File([new Uint8Array(2048)], 'printer-fault.jpg', { type: 'image/jpeg' });
  /** What the dialog lets go of as it closes over a write refused with `error`, and then opened again. */
  const opened = (error: ApiError | null, unanswered = false) => {
    const failure = error === null ? null : { error, record: DRAFT, unanswered };
    drawn({
      DocumentAttachments: [false, null, null],
      AddFileDialog: [LABEL, PHOTO, true, 1],
      useRefusedPress: [failure, { on: false }],
    });
    page.effects.useRefusedPress?.[0]?.();
    page.effects.AddFileDialog?.[0]?.();
    const [label, file, wrongType, opening] = [-4, -3, -2, -1].map(
      (at) => page.set.AddFileDialog?.[at],
    );
    expect({ wrongType, failed: page.set.useRefusedPress?.[-2] }).toEqual({
      wrongType: false,
      failed: null,
    });
    const html = drawn({
      DocumentAttachments: [true, null, null],
      AddFileDialog: [label ?? LABEL, file === undefined ? PHOTO : file, false, 1],
    });
    // Opening it changes nothing: a picker made anew then would take away the focus it was given.
    page.effects.AddFileDialog?.[0]?.();
    expect(page.set.AddFileDialog).toBeUndefined();
    return { html, label, file, opening };
  };

  it('still holds the label and the file after a moved version, which sends the reader to the page', () => {
    const { html, ...set } = opened(stale);
    expect(set).toEqual({ label: undefined, file: undefined, opening: undefined });
    // The picker lists the file: one held and not named would be sent unseen.
    expect(html).toContain(`value="${LABEL}"`);
    expect(html).toContain(PHOTO.name);
  });

  it('has them put back where the moved version is answered once it has closed', () => {
    vi.mocked(useRefusedPress).mockClear();
    drawn({
      DocumentAttachments: [true, null, null],
      AddFileDialog: [LABEL, PHOTO, false, 1],
    });
    expect(page.set.AddFileDialog).toBeUndefined();
    vi.mocked(useRefusedPress).mock.calls[0]?.[3]?.();
    expect(page.set.AddFileDialog).toEqual({ [-4]: LABEL, [-3]: PHOTO });
  });

  it('is empty after any other refusal, and after none', () => {
    for (const [error, unanswered] of [
      [new ApiError(ErrorCodes.FORBIDDEN, 'x', 403), false],
      [null, false],
      // Moved, it may be, by the press before it: the file may be on the request already.
      [stale, true],
    ] as const) {
      const { label, file, opening } = opened(error, unanswered);
      // A fresh picker with them, or it would go on listing the file.
      expect({ label, file, opening }).toEqual({ label: '', file: null, opening: 2 });
    }
  });
});

describe('a file’s write answered', () => {
  const PHOTO = new File([new Uint8Array(2048)], 'printer-fault.jpg', { type: 'image/jpeg' });
  const LABEL = 'صورة العطل';
  const FILES = `${P}.attachments`;
  const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
  const failed = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
  const told = vi.spyOn(toast, 'info').mockImplementation(() => 'toast');
  const lost = new ApiError(ErrorCodes.INTERNAL, 'x', 503);
  const OPEN = {
    add: () => ({
      DocumentAttachments: [true, null, null],
      AddFileDialog: [`  ${LABEL} `, PHOTO, false, 1],
    }),
    remove: () => ({ DocumentAttachments: [false, null, FILE] }),
  };
  /** Which state of the card a dialog's close sets, and what it opens the dialog with. */
  const CARD = { add: -3, remove: -1 } as const;
  beforeEach(() => void vi.clearAllMocks());

  const closed = (which: 'add' | 'remove'): boolean =>
    CARD[which] in (page.set.DocumentAttachments ?? {});

  it('closes its own dialog, and never «إرفاق ملف» opened since for another file', async () => {
    vi.mocked(addPurchaseRequestAttachment).mockResolvedValue(DRAFT);
    for (const [meanwhile, closes] of [
      [false, true],
      [true, false],
    ] as const) {
      drawn(OPEN.add());
      // Closed and opened again before the answer: another opening.
      if (meanwhile) for (const run of page.effects.useRefusedPress ?? []) (run() as () => void)();
      await vi.mocked(AdministrationDialogFrame).mock.lastCall?.[0].onSave();
      expect(vi.mocked(addPurchaseRequestAttachment).mock.lastCall?.[0]).toMatchObject({
        label: LABEL,
        version: 3,
      });
      expect(closed('add')).toBe(closes);
    }
    expect(success.mock.calls).toEqual([[ar(`${FILES}.added`)], [ar(`${FILES}.added`)]]);
  });

  it('sends the focus past the removed file’s button, asked of again or not, and never past another’s', async () => {
    const request = { ...DRAFT, attachments: [FILE, { ...FILE, attachmentId: 'a-other' }] };
    const asking = (file: (typeof request.attachments)[number] | null): void => {
      drawn({ DocumentAttachments: [false, null, file] }, { request });
      for (const run of page.effects.RemoveFileDialog ?? []) run();
    };
    for (const [since, leaves] of [
      [[], 1],
      [[null, FILE], 1],
      [[null, request.attachments[1] ?? null], 0],
      [[null], 0],
    ] as const) {
      vi.clearAllMocks();
      let land: () => void = () => undefined;
      vi.mocked(removePurchaseRequestAttachment).mockReturnValue(
        new Promise((done) => (land = () => done(DRAFT))),
      );
      asking(FILE);
      const buttons = dialog.mock.calls.find(([props]) => props.open)?.[0].footer as {
        props: { children: { props: { onClick: () => void } }[] };
      };
      buttons.props.children[1]?.props.onClick();
      await vi.waitFor(() => expect(removePurchaseRequestAttachment).toHaveBeenCalled());
      for (const file of since) asking(file);
      land();
      await vi.waitFor(() => expect(success).toHaveBeenCalledOnce());
      await new Promise((done) => setTimeout(done));
      expect(focus.leaves).toHaveBeenCalledTimes(leaves);
    }
  });

  /** The dialog over the request as it is read again, after a press refused with `error`. */
  const reread = (
    which: 'add' | 'remove',
    error: ApiError,
    over: Partial<AdministrationPurchaseRequestDetailDto>,
    /** No answer came to a press before it. */
    unanswered = false,
  ): void => {
    vi.clearAllMocks();
    const failure = { error, record: DRAFT, label: LABEL, file: PHOTO, unanswered };
    drawn(
      {
        ...OPEN[which](),
        useRefusedPress:
          which === 'add'
            ? [failure, { on: true }]
            : [null, { on: false }, failure, { on: FILE.attachmentId }],
      },
      { request: { ...DRAFT, version: 4, ...over } },
    );
    for (const hook of ['useClosedWhenWriteGone', 'useClosedWhenLanded'])
      for (const run of page.effects[hook] ?? []) run();
  };
  const NEW = requestFile({ attachmentId: 'a-new', label: LABEL, size: PHOTO.size });

  it('is told by the request read again where no answer came: attached once, not twice', () => {
    reread('add', lost, { attachments: [FILE, NEW] });
    expect(told).toHaveBeenCalledExactlyOnceWith(ar(`${FILES}.added`), ar(`${FILES}.unconfirmed`));
    expect(closed('add')).toBe(true);
    // Pressed again before the request was read, and refused for the version the first one moved.
    reread('add', stale, { attachments: [FILE, NEW] }, true);
    expect(told).toHaveBeenCalledOnce();
    expect(closed('add')).toBe(true);
    // The last of the twenty: done, not refused for a full list.
    const rest = Array.from({ length: 18 }, (_, i) =>
      requestFile({ attachmentId: `a-${String(i)}` }),
    );
    reread('add', lost, { attachments: [FILE, ...rest, NEW] });
    expect(told).toHaveBeenCalledOnce();
    expect(failed).not.toHaveBeenCalled();
    // Not by a file that was there, nor another's label or size, nor once it was refused.
    for (const [error, one] of [
      [lost, { ...FILE, label: LABEL, size: PHOTO.size }],
      [lost, { ...NEW, label: 'فاتورة' }],
      [lost, { ...NEW, size: 1 }],
      [stale, NEW],
    ] as const) {
      reread('add', error, { attachments: [FILE, one] });
      expect(closed('add')).toBe(false);
      expect(told).not.toHaveBeenCalled();
    }
  });

  it('is told of a removal by the file gone, and only of the one no answer came to', () => {
    reread('remove', lost, { attachments: [] });
    expect(told).toHaveBeenCalledExactlyOnceWith(
      ar(`${FILES}.removed`),
      ar(`${FILES}.unconfirmed`),
    );
    expect(focus.leaves).toHaveBeenCalledOnce();
    expect(closed('remove')).toBe(true);
    reread('remove', stale, { attachments: [] }, true);
    expect(told).toHaveBeenCalledExactlyOnceWith(
      ar(`${FILES}.removed`),
      ar(`${FILES}.unconfirmed`),
    );
    expect(failed).not.toHaveBeenCalled();
    reread('remove', stale, { attachments: [] });
    expect(told).not.toHaveBeenCalled();
    expect(failed).toHaveBeenCalledExactlyOnceWith(
      ar(`${P}.refusals.movedTitle`),
      ar(`${P}.refusals.moved`),
    );
  });

  it('that no answer came to says so where the request was sent since', () => {
    const sentSince = { availableActions: [] };
    for (const which of ['add', 'remove'] as const) {
      reread(which, lost, sentSince);
      expect(told, which).toHaveBeenCalledExactlyOnceWith(
        ar(`${P}.refusals.movedTitle`),
        ar(`${P}.refusals.unconfirmed`),
      );
      expect(failed, which).not.toHaveBeenCalled();
      expect(closed(which), which).toBe(true);
    }
  });
});
