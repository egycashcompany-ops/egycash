// The card of a document's files, proven where it is not the purchase request's own (P5 plan §9.4; P5.W1b):
// given an adjustment, an opening balance (P5.W2), a goods receipt (P5.W3a), a supplier return (P5.W4a) or a
// material request (P6.W1a), its marks, its words, its limits and its calls; what the files still lack, first in the card and said only
// to whoever may attach it; and a write's outcome handed on with its answer, which a request's card says
// alone. Who may change the files, and a write refused or never answered, are the request's specs'
// (`purchase-request-detail-screen.spec.tsx`, `purchase-request-file-dialogs.spec.tsx`): one card draws them
// all.
//
// The suite runs in node with no DOM, so nothing is pressed: React's `useState` is replaced by one that
// starts the card with a dialog open and that dialog with what was entered, each state known by the
// component that asks for it, which the call's own stack names.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type * as ButtonModule from '../../../shared/ui/Button';
import type * as DialogModule from '../../../shared/ui/Dialog';
import type * as UploadModule from '../../../shared/ui/FileUpload';
import type * as FrameModule from './AdministrationDialogFrame';
import type * as ViewerModule from './ModuleFileViewer';
import type * as requestsApi from '../api/purchase-requests-api';
import { ErrorCodes } from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { formatDate, formatNumber } from '../../../shared/lib/format';
import { Dialog } from '../../../shared/ui/Dialog';
import { FileUpload } from '../../../shared/ui/FileUpload';
import { toast } from '../../../shared/ui/toast/toast-store';
import {
  addPurchaseRequestAttachment,
  fetchPurchaseRequestAttachment,
} from '../api/purchase-requests-api';
import { receiptCancelled, receiptDraft, receiptPosted } from '../goods-receipt-fixtures';
import { materialDetail, materialDraft, materialPending } from '../material-request-fixtures';
import { act, purchaseRequestDetail, requestFile } from '../purchase-request-fixtures';
import { ar, renderScreen, text } from '../screen-fixtures';
import { adjustmentDraft, evidenceFile, openingDraft } from '../stock-fixtures';
import { returnCancelled, returnDraft, returnPosted } from '../supplier-return-fixtures';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
import { DocumentAttachments, type DocumentAttachmentsProps } from './DocumentAttachments';
import { ModuleFileViewer } from './ModuleFileViewer';
import { PurchaseRequestAttachments } from './PurchaseRequestAttachments';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});
const page = vi.hoisted(() => ({
  /** What each component's states start at, in the order it asks for them. */
  starts: {} as Record<string, unknown[]>,
  /** What the card's own were set to since, by how many it asked for after them. */
  set: {} as Record<number, unknown>,
  /** The buttons as the last drawing drew them. */
  buttons: [] as Record<string, unknown>[],
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    useState: (initial: unknown) => {
      const stack = (new Error().stack ?? '').replace(/^[^]*?useState.*/u, '');
      const caller = /\n\s+at (\w+)/u.exec(stack)?.[1] ?? '';
      const states = page.starts[caller] ?? [];
      if (states.length === 0) return actual.useState(initial);
      const at = -states.length;
      const set = (next: unknown): void => {
        if (caller === 'DocumentAttachments') page.set[at] = next;
      };
      return [states.shift(), set];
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
vi.mock('../../../shared/ui/FileUpload', async (importOriginal) => {
  const actual = await importOriginal<typeof UploadModule>();
  return { ...actual, FileUpload: vi.fn(actual.FileUpload) };
});
vi.mock('./ModuleFileViewer', async (importOriginal) => {
  const actual = await importOriginal<typeof ViewerModule>();
  return { ...actual, ModuleFileViewer: vi.fn(actual.ModuleFileViewer) };
});
vi.mock('./AdministrationDialogFrame', async (importOriginal) => {
  const actual = await importOriginal<typeof FrameModule>();
  return {
    ...actual,
    AdministrationDialogFrame: vi.fn(actual.AdministrationDialogFrame),
    useOpenerFocus: () => ({ openerLeaves: () => undefined }),
  };
});
vi.mock('../../../shared/ui/Dialog', async (importOriginal) => {
  const actual = await importOriginal<typeof DialogModule>();
  return { ...actual, Dialog: vi.fn(actual.Dialog) };
});
vi.mock('../api/purchase-requests-api', async (importOriginal) => ({
  ...(await importOriginal<typeof requestsApi>()),
  addPurchaseRequestAttachment: vi.fn(),
  fetchPurchaseRequestAttachment: vi.fn(),
}));

const FILES = 'administration.purchaseRequests.attachments';
const FILE = evidenceFile();
const DRAFT = adjustmentDraft({ version: 3 });
const PHOTO = new File([new Uint8Array(2048)], 'damage.jpg', { type: 'image/jpeg' });
const LABEL = 'صورة التلف';

/** Words no other card says. */
const WORDS: DocumentAttachmentsProps['words'] = {
  title: 'عنوان البطاقة',
  none: 'لا مرفقات',
  full: 'القائمة ممتلئة',
  labelHint: 'ما هذا الملف',
  removeBody: 'يُزال من المستند',
  unconfirmed: 'لم يؤكد الخادم',
  stale: 'تغيّر المستند',
  staleUnread: 'تعذّرت قراءته',
  moved: 'لم يعد متاحًا',
};
const add = { mutateAsync: vi.fn(), isPending: false };
const remove = { mutateAsync: vi.fn(), isPending: false };
const say = vi.fn();

const drawn = (
  over: Partial<DocumentAttachmentsProps> = {},
  starts: Record<string, unknown[]> = {},
): string => {
  page.starts = starts;
  page.set = {};
  page.buttons = [];
  const html = renderScreen({
    element: (
      <DocumentAttachments
        of="adjustment"
        record={DRAFT}
        takes={{ mimes: ['image/png'], maxMb: 7 }}
        words={WORDS}
        add={add}
        remove={remove}
        load={() => Promise.resolve(new Blob())}
        say={say}
        unread={false}
        rereading={false}
        onScanPending={() => undefined}
        {...over}
      />
    ),
    route: '/',
    path: '/',
    keys: [],
  });
  expect(Object.values(page.starts).flat(), 'a state nothing asked for').toEqual([]);
  return html;
};
/** «إرفاق ملف» open, its label typed and its file picked. */
const adding = () => ({
  DocumentAttachments: [true, null, null],
  AddFileDialog: [` ${LABEL} `, PHOTO, false, 1],
});
const saveIt = async (): Promise<void> => {
  await vi.mocked(AdministrationDialogFrame).mock.lastCall?.[0].onSave();
};

beforeEach(() => vi.clearAllMocks());

describe('the files’ card on an opening balance (P5.W2)', () => {
  it('stands under its own marks, and is open to whoever may edit the draft', () => {
    const record = openingDraft();
    const [file] = record.attachments;
    const html = drawn({ of: 'opening', record });
    expect(html).toContain('data-opening-files-add=""');
    expect(html).toContain(`data-opening-file="${file?.attachmentId ?? ''}"`);
    expect(html).not.toMatch(/data-(adjustment|request)-|files-needed/u);
    const posting = record.availableActions.filter(({ key }) => key === 'post');
    expect(
      drawn({ of: 'opening', record: { ...record, availableActions: posting } }),
    ).not.toContain('files-add');
  });
});

describe('the files’ card on a goods receipt (P5.W3a)', () => {
  it('stands under its own marks, and is open to whoever may edit the draft, not who may cancel it alone', () => {
    const record = receiptDraft();
    const [file] = record.attachments;
    const html = drawn({ of: 'receipt', record });
    expect(html).toContain('data-receipt-files-add=""');
    expect(html).toContain(`data-receipt-file="${file?.attachmentId ?? ''}"`);
    expect(html).not.toMatch(/data-(adjustment|opening|request)-|files-needed/u);
    const cancelling = record.availableActions.filter(({ key }) => key === 'cancel');
    expect(
      drawn({ of: 'receipt', record: { ...record, availableActions: cancelling } }),
    ).not.toContain('files-add');
  });

  it('offers no change of the files once the receipt ended, and still opens them', () => {
    const titled = (): unknown[] => page.buttons.map(({ title }) => title);
    drawn({ of: 'receipt', record: receiptDraft() });
    expect(titled()).toEqual([undefined, ar(`${FILES}.open`), ar(`${FILES}.remove`)]);
    for (const record of [receiptPosted(), receiptCancelled()]) {
      const html = drawn({ of: 'receipt', record });
      expect(html, record.status).not.toContain('files-add');
      expect(titled(), record.status).toEqual([ar(`${FILES}.open`)]);
    }
  });
});

describe('the files’ card on a supplier return (P5.W4a)', () => {
  it('stands under its own marks, and is open to whoever may edit the draft, not who may post or cancel it alone', () => {
    const record = returnDraft();
    const [file] = record.attachments;
    const html = drawn({ of: 'return', record });
    expect(html).toContain('data-return-files-add=""');
    expect(html).toContain(`data-return-file="${file?.attachmentId ?? ''}"`);
    expect(html).not.toMatch(/data-(adjustment|opening|receipt|request)-|files-needed/u);
    const others = record.availableActions.filter(({ key }) => key !== 'edit');
    expect(others).toHaveLength(2);
    expect(drawn({ of: 'return', record: { ...record, availableActions: others } })).not.toContain(
      'files-add',
    );
  });

  it('offers no change of the files once the return ended, and still opens them', () => {
    for (const record of [returnPosted(), returnCancelled()]) {
      expect(drawn({ of: 'return', record }), record.status).not.toContain('files-add');
      expect(
        page.buttons.map(({ title }) => title),
        record.status,
      ).toEqual([ar(`${FILES}.open`)]);
    }
  });
});

describe('the files’ card on a material request (P6.W1a)', () => {
  it('stands under its own marks, and is open to whoever may edit the draft or submit it, not who may cancel it alone', () => {
    const record = materialDraft();
    const [file] = record.attachments;
    const offered = (...keys: string[]): string =>
      drawn({
        of: 'material',
        record: {
          ...record,
          availableActions: record.availableActions.filter(({ key }) => keys.includes(key)),
        },
      });
    const html = offered('edit');
    expect(html).toContain('data-material-files-add=""');
    expect(html).toContain(`data-material-file="${file?.attachmentId ?? ''}"`);
    expect(html).not.toMatch(/data-(adjustment|opening|receipt|request|return)-|files-needed/u);
    expect(offered('submit')).toContain('files-add');
    expect(offered('cancel')).not.toContain('files-add');
  });

  it('offers no change of the files once it is submitted, and still opens them', () => {
    for (const record of [materialPending(), materialDetail()]) {
      expect(drawn({ of: 'material', record }), record.status).not.toContain('files-add');
      expect(
        page.buttons.map(({ title }) => title),
        record.status,
      ).toEqual([ar(`${FILES}.open`)]);
    }
  });
});

describe('the files’ card on an adjustment', () => {
  it('says the adjustment’s words, and what a file of it may be, under its own marks', () => {
    const html = drawn();
    expect(html).toContain(`>${WORDS.title}</h3>`);
    expect(html).toContain(ar(`${FILES}.caption`, { size: formatNumber(7, 'ar') }));
    expect(html).toContain('data-adjustment-files-add=""');
    expect(html).toContain(`data-adjustment-file="${FILE.attachmentId}"`);
    expect(html).not.toContain('data-request-');
    expect(drawn({ record: { ...DRAFT, attachments: [], availableActions: [] } })).toContain(
      `>${WORDS.none}</p>`,
    );
    const twenty = Array.from({ length: 20 }, (_, i) =>
      evidenceFile({ attachmentId: `f-${String(i)}` }),
    );
    const full = drawn({ record: { ...DRAFT, attachments: twenty } });
    expect(full).toContain(`>${WORDS.full}</p>`);
    expect(full).not.toContain('data-adjustment-files-add');
    // It says to take one off, so only whoever may is told.
    expect(
      drawn({ record: { ...DRAFT, attachments: twenty, availableActions: [] } }),
    ).not.toContain(WORDS.full);
    const open = drawn({}, adding());
    expect(open).toContain(WORDS.labelHint);
    expect(open).toContain('accept="image/png"');
    expect(open).toContain(ar('common.upload.max', { size: 7 }));
    expect(drawn({}, { DocumentAttachments: [false, null, FILE] })).toContain(WORDS.removeBody);
  });

  it('says first what the files still lack, and only while they can change', () => {
    const NEEDS = 'أرفق ملفًا يثبت الإعدام';
    const html = drawn({ needs: NEEDS });
    const at = html.indexOf('data-adjustment-files-needed=""');
    expect(at).toBeGreaterThan(-1);
    expect(at).toBeLessThan(html.indexOf('data-adjustment-file="'));
    expect(html).toMatch(new RegExp(`<p role="note"[^>]*>${NEEDS}</p>`, 'u'));
    const twenty = Array.from({ length: 20 }, (_, i) =>
      evidenceFile({ attachmentId: `f-${String(i)}`, scanStatus: 'blocked' }),
    );
    const full = drawn({ needs: NEEDS, record: { ...DRAFT, attachments: twenty } });
    expect(full.indexOf(NEEDS)).toBeLessThan(full.indexOf(WORDS.full));
    for (const needs of [null, undefined]) {
      expect(drawn(needs === undefined ? {} : { needs })).not.toContain('files-needed');
    }
    expect(drawn({ needs: NEEDS, record: { ...DRAFT, availableActions: [] } })).not.toContain(
      NEEDS,
    );
  });

  it('attaches and removes by the document’s own calls, and hands each answer on, a 204 too', async () => {
    for (const answered of [DRAFT, undefined]) {
      vi.clearAllMocks();
      add.mutateAsync.mockResolvedValue(answered);
      drawn({}, adding());
      await saveIt();
      expect(add.mutateAsync).toHaveBeenCalledExactlyOnceWith({
        id: 'adj-1',
        file: PHOTO,
        label: LABEL,
        version: 3,
      });
      expect(say).toHaveBeenCalledExactlyOnceWith(ar(`${FILES}.added`), answered);
      remove.mutateAsync.mockResolvedValue(answered);
      drawn({}, { DocumentAttachments: [false, null, FILE] });
      const footer = vi.mocked(Dialog).mock.calls.findLast(([props]) => props.open)?.[0].footer as {
        props: { children: { props: { onClick: () => void } }[] };
      };
      footer.props.children[1]?.props.onClick();
      await vi.waitFor(() =>
        expect(say).toHaveBeenLastCalledWith(ar(`${FILES}.removed`), answered),
      );
      expect(remove.mutateAsync).toHaveBeenCalledExactlyOnceWith({
        id: 'adj-1',
        attachmentId: FILE.attachmentId,
        version: 3,
      });
    }
  });

  it('opens each file, asks about each and attaches another, by the button pressed', () => {
    const second = evidenceFile({
      attachmentId: 'f-2',
      label: 'محضر الجرد',
      size: 1_572_864,
      addedAt: '2026-11-03T10:00:00.000Z',
    });
    const record = { ...DRAFT, attachments: [FILE, second] };
    const press = (by: string, value: string): Record<number, unknown> => {
      const html = drawn({ record }, { DocumentAttachments: [false, null, null] });
      // Each under its own size, and the day it was attached.
      expect(html).toContain(ar(`${FILES}.size.kb`, { size: formatNumber(240, 'ar') }));
      expect(html).toContain(ar(`${FILES}.size.mb`, { size: formatNumber(1.5, 'ar') }));
      expect(html).toContain(formatDate(second.addedAt, 'ar'));
      (page.buttons.find((props) => props[by] === value)?.onClick as () => void)();
      return page.set;
    };
    for (const file of record.attachments) {
      const named = (act: string): string => `${ar(`${FILES}.${act}`)} — ${file.label}`;
      expect(press('aria-label', named('open'))).toEqual({ [-2]: file });
      expect(press('aria-label', named('remove'))).toEqual({ [-1]: file });
    }
    expect(press('data-adjustment-files-add', '')).toEqual({ [-3]: true });
  });

  it('shows the file opened by the document’s own read, and reads the record again for a scan alone', async () => {
    const second = evidenceFile({ attachmentId: 'f-2', label: 'محضر الجرد' });
    const load = vi.fn(() => Promise.resolve(new Blob()));
    const onScanPending = vi.fn();
    const viewer = vi.mocked(ModuleFileViewer);
    drawn({ load, onScanPending }, { DocumentAttachments: [false, second, null] });
    const shown = viewer.mock.lastCall?.[0];
    expect(shown?.file).toMatchObject({ id: 'adj-1.f-2', fileName: second.fileName });
    await shown?.load();
    expect(load).toHaveBeenCalledExactlyOnceWith('f-2');
    const failed = new ApiError(ErrorCodes.INTERNAL, 'x', 503);
    const scanning = new ApiError(ErrorCodes.FILE_SCAN_PENDING, 'x', 422);
    expect([failed, scanning].map((error) => shown?.refusal(error))).toEqual([
      ar(`${FILES}.loadFailed`),
      ar(`${FILES}.stillScanning`),
    ]);
    shown?.onRefused(failed);
    expect(onScanPending).not.toHaveBeenCalled();
    shown?.onRefused(scanning);
    expect(onScanPending).toHaveBeenCalledOnce();
    shown?.onClose();
    expect(page.set).toEqual({ [-2]: null });
  });

  it('waits while a write is out: neither confirm is pressed twice, nor the file changed', () => {
    const removal = (): unknown =>
      page.buttons.findLast((props) => props.children === ar('common.remove'))?.loading;
    for (const isPending of [false, true]) {
      drawn({ add: { ...add, isPending } }, adding());
      expect(vi.mocked(AdministrationDialogFrame).mock.lastCall?.[0].busy).toBe(isPending);
      expect(vi.mocked(FileUpload).mock.lastCall?.[0]).toMatchObject({
        disabled: isPending,
        maxSizeMb: 7,
      });
      drawn({ remove: { ...remove, isPending } }, { DocumentAttachments: [false, null, FILE] });
      expect(removal()).toBe(isPending);
    }
  });
});

describe('the files’ card on a purchase request', () => {
  it('says the outcome alone, and asks for no file', async () => {
    const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
    const request = purchaseRequestDetail({
      status: 'draft',
      attachments: [],
      availableActions: [act('edit', 'administrationPurchaseRequest.edit')],
    });
    vi.mocked(addPurchaseRequestAttachment).mockResolvedValue(request);
    page.starts = adding();
    const html = renderScreen({
      element: (
        <PurchaseRequestAttachments
          request={request}
          unread={false}
          rereading={false}
          onScanPending={() => undefined}
        />
      ),
      route: '/',
      path: '/',
      keys: [],
    });
    expect(html).toContain('data-request-files-add=""');
    expect(html).not.toContain('files-needed');
    await saveIt();
    expect(addPurchaseRequestAttachment).toHaveBeenCalledOnce();
    expect(success.mock.calls).toEqual([[ar(`${FILES}.added`)]]);
  });

  it('hands in its own words, its own read of a file, and the page’s way to read it again', async () => {
    const file = requestFile();
    const onScanPending = vi.fn();
    const request = purchaseRequestDetail({
      status: 'draft',
      attachments: [file],
      availableActions: [act('edit', 'administrationPurchaseRequest.edit')],
    });
    const asked = (starts: Record<string, unknown[]>): string => {
      page.starts = starts;
      return text(
        renderScreen({
          element: (
            <PurchaseRequestAttachments
              request={request}
              unread={false}
              rereading={false}
              onScanPending={onScanPending}
            />
          ),
          route: '/',
          path: '/',
          keys: [],
        }),
      );
    };
    const attaching = asked(adding());
    expect(attaching).toContain(ar(`${FILES}.labelHint`));
    expect(attaching).not.toContain(ar(`${FILES}.removeBody`));
    const removing = asked({ DocumentAttachments: [false, null, file] });
    expect(removing).toContain(ar(`${FILES}.removeBody`));
    expect(removing).not.toContain(ar(`${FILES}.labelHint`));
    asked({ DocumentAttachments: [false, file, null] });
    const shown = vi.mocked(ModuleFileViewer).mock.lastCall?.[0];
    await shown?.load();
    expect(fetchPurchaseRequestAttachment).toHaveBeenCalledExactlyOnceWith(
      request.id,
      file.attachmentId,
    );
    shown?.onRefused(new ApiError(ErrorCodes.FILE_SCAN_PENDING, 'x', 422));
    expect(onScanPending).toHaveBeenCalledOnce();
  });
});
