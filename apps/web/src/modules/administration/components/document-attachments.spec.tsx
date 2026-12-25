// The card of a document's files, proven where it is not the purchase request's own (P5 plan §9.4;
// P5.W1b): given an adjustment, its marks, its words, its limits and its calls; what the files still
// lack, first in the card and said only to whoever may attach it; and a write's outcome handed on with
// its answer, which a request's card says alone. Who may change the files, and a write refused or never
// answered, are the request's specs' (`purchase-request-detail-screen.spec.tsx`,
// `purchase-request-file-dialogs.spec.tsx`): one card draws both.
//
// The suite runs in node with no DOM, so nothing is pressed: React's `useState` is replaced by one that
// starts the card with a dialog open and that dialog with what was entered, each state known by the
// component that asks for it, which the call's own stack names.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type * as DialogModule from '../../../shared/ui/Dialog';
import type * as FrameModule from './AdministrationDialogFrame';
import type * as requestsApi from '../api/purchase-requests-api';
import { formatNumber } from '../../../shared/lib/format';
import { Dialog } from '../../../shared/ui/Dialog';
import { toast } from '../../../shared/ui/toast/toast-store';
import { addPurchaseRequestAttachment } from '../api/purchase-requests-api';
import { act, purchaseRequestDetail } from '../purchase-request-fixtures';
import { ar, renderScreen } from '../screen-fixtures';
import { adjustmentDraft, evidenceFile } from '../stock-fixtures';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
import { DocumentAttachments, type DocumentAttachmentsProps } from './DocumentAttachments';
import { PurchaseRequestAttachments } from './PurchaseRequestAttachments';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});
/** What each component's states start at, in the order it asks for them. */
const page = vi.hoisted(() => ({ starts: {} as Record<string, unknown[]> }));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    useState: (initial: unknown) => {
      const stack = (new Error().stack ?? '').replace(/^[^]*?useState.*/u, '');
      const states = page.starts[/\n\s+at (\w+)/u.exec(stack)?.[1] ?? ''] ?? [];
      return states.length === 0 ? actual.useState(initial) : [states.shift(), () => undefined];
    },
  };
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
});
