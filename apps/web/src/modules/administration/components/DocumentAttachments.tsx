// The files of a document, one card for seven: what a purchase request's requester attaches to explain the
// need (P2 plan §4.3; design §11.4–§11.5) and a material request's (P6.W1a), the evidence of a stock
// adjustment (P5 plan §9.4; P5.W1b), of an opening balance (P5.W2), of a supplier return (P5.W4) and of a
// stock return (P6.W4a), and the papers a delivery came with, on its goods receipt (P5.W3a) — each file with
// what it is, its name and its scan state. Each document hands in its
// record, its words, its calls and what a file of it may be, as in the card of a signed copy
// (`SignedCopyCard.tsx`); what names no document is said in the request's words. Written after the supplier
// record's documents card (`SupplierDocuments.tsx`), its scan rules read from the same
// `lib/supplier-view.ts`: the bytes are guarded, so they are fetched with the session and shown as an object
// URL — a photo inline, a PDF in a frame. Never a `/platform/files` listing (design §11.4).
//
// WHO ADDS AND REMOVES is the record's to say: the card offers both exactly when the record lists `edit`
// or `submit` ENABLED for this reader, which each document does on a draft alone. Each write is an edit
// of the draft, so it carries the version the record was read at, and a moved version re-reads it. The
// list takes at most 20. Once the files can no longer change for this reader, the card says only what was
// attached, never "yet".
//
// A REFUSED WRITE is said in the record's own words, as its acts' are: a moved version, that the
// page now shows the document as it is; a document that moved on, that it no longer allows this;
// either, once the record could not be read again, that the page still shows it as it was. Until the
// re-read answers, either says nothing, and the confirm waits. Once the re-read record no longer
// offers the write — the draft sent meanwhile, the file removed in another tab — the dialog closes
// and says so, as an act's dialog does (P2 plan §9.5). After a moved version, the label and the file
// are still there when «إرفاق ملف» is opened again. A write no answer came to closes its dialog once the
// record read again shows it done: attached twice, a file would be on the document twice.
//
// A file still being scanned waits («قيد الفحص»), the record reading itself again with backoff; a
// blocked file never opens («محظور»); a file gone or archived says «الملف غير متاح». The shared
// picker checks a file's size and nothing else on a drop, so the add refuses a file of another type
// itself, before it is sent. One that the server could not read, or that is empty, is said at the file's
// box too, as a signed copy's is, until another is picked.
import { useEffect, useRef, useState } from 'react';
import {
  ErrorCodes,
  type AdministrationPurchaseRequestAttachmentDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatDate, formatNumber } from '../../../shared/lib/format';
import { Button } from '../../../shared/ui/Button';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { Dialog } from '../../../shared/ui/Dialog';
import { FileUpload } from '../../../shared/ui/FileUpload';
import { Field, Input } from '../../../shared/ui/form';
import { EyeIcon, FileIcon, TrashIcon, UploadIcon } from '../../../shared/ui/icons';
import { useRequiredFields } from '../../../shared/ui/required-fields';
import { actOf } from '../lib/purchase-request-view';
import { fileMissingKey, isStaleRefusal } from '../lib/refusals';
import { paperSize, paperState, papersFull } from '../lib/supplier-view';
import { AdministrationDialogFrame, useOpenerFocus } from './AdministrationDialogFrame';
import { ModuleFileViewer, ScanChip, isScanRefusal } from './ModuleFileViewer';
import {
  asksAgain,
  awaitsReread,
  mayHaveLanded,
  rereadFailed,
  sayGoneOrDone,
  useClosedWhenLanded,
  useRefusedPress,
  type ListedActs,
  type Refused,
} from './act-dialogs';

const P = 'administration.purchaseRequests.attachments';

/** What the card reads of each record. */
interface DocumentRecord extends ListedActs {
  id: string;
  number: string | null;
  version: number;
  /** One shape for every document's files: a stock document's is this one by another name. */
  attachments: AdministrationPurchaseRequestAttachmentDto[];
}

/** A document's own write: the call, and whether one is out. */
interface FileWrite<Sent> {
  mutateAsync: (sent: Sent) => Promise<unknown>;
  isPending: boolean;
}

/** How the record on the page was last read, as the record tells its dialogs. */
interface RecordRead {
  /** Its last read failed: a moved version is not said to be on the page. */
  unread: boolean;
  /** It is being read: what the page shows of a moved version is not known yet. */
  rereading: boolean;
}

export interface DocumentAttachmentsProps extends RecordRead {
  /** Whose files they are, which names the card's marks: `data-request-file`, `data-opening-file`. */
  of: 'adjustment' | 'material' | 'opening' | 'receipt' | 'request' | 'return' | 'stock-return';
  /** The record as it now is: its version is what a write sends. */
  record: DocumentRecord;
  /** What names the document where a refused file is told over another page: its number, unless given. */
  name?: string;
  /** What a file may be: its types, as the server reads them, and its size. */
  takes: { mimes: readonly string[]; maxMb: number };
  words: {
    title: string;
    /** No file, once none can be attached. */
    none: string;
    /** Twenty files: one goes before another comes. */
    full: string;
    labelHint: string;
    removeBody: string;
    /** After a write no answer came to, which the record shows done. */
    unconfirmed: string;
    /** Why a write was refused: the document changed, could not be read again since, or moved on. */
    stale: string;
    staleUnread: string;
    moved: string;
  };
  /** What the files still lack before the document may be submitted, or nothing. */
  needs?: string | null;
  add: FileWrite<{ id: string; file: File; label: string; version: number }>;
  remove: FileWrite<{ id: string; attachmentId: string; version: number }>;
  load: (attachmentId: string) => Promise<Blob>;
  /** Says a write's outcome, and on a 204 (`undefined`) that the document is out of reach. */
  say: (outcome: string, answered: unknown) => void;
  /** A file's viewer met a scan not yet answered: read the record again. */
  onScanPending: () => void;
  className?: string;
}

/** Is this file one the document's category takes (by its type, as the server reads it)? */
export const fileAllowed = (file: Pick<File, 'type'>, mimes: readonly string[]): boolean =>
  mimes.includes(file.type);

/**
 * Whether this reader may add and remove the document's files: exactly when the record lists its
 * `edit` or its `submit` enabled for them (design §22, P2.6 built).
 */
export const mayChangeFiles = (record: ListedActs): boolean =>
  actOf(record, 'edit')?.enabled === true || actOf(record, 'submit')?.enabled === true;

/**
 * Whether a file dialog, refused while open, has nothing left to send: the record as its re-read now
 * shows it no longer offers the write — no `edit` or `submit` enabled (the draft was sent or
 * cancelled meanwhile); for an add, a list that is now full (the twentieth file attached in another
 * tab), which the card no longer offers to add to; for a removal, the file no longer listed
 * (removed in another tab). Its Save or Remove would only be refused again, as an act's confirm
 * would (`actGoneAfterRefusal`).
 */
export const fileWriteGoneAfterRefusal = (
  open: boolean,
  failure: unknown,
  record: Pick<DocumentRecord, 'availableActions' | 'attachments'>,
  attachmentId?: string,
): boolean =>
  open &&
  failure !== null &&
  (!mayChangeFiles(record) ||
    (attachmentId === undefined
      ? papersFull(record.attachments)
      : !record.attachments.some((f) => f.attachmentId === attachmentId)));

/**
 * Whether a file write was refused for a document that has moved: to a newer version, or past a draft,
 * which the server asks first. Both are said of the page, so both wait for it to be read again.
 */
const documentMoved = (failure: unknown): boolean =>
  isStaleRefusal(failure) ||
  (failure instanceof ApiError && failure.code === ErrorCodes.ADMINISTRATION_INVALID_TRANSITION);

/**
 * A refused file write in the record's own words, as its act dialogs word them: a moved version
 * (the record already re-read, so a retry carries the new one), or a document that moved on — or,
 * where that re-read failed (`unread`), that the page still shows the document as it was; any other
 * refusal through the shared table.
 */
export const fileRefusal = (
  failure: unknown,
  unread: boolean,
  words: Pick<DocumentAttachmentsProps['words'], 'moved' | 'stale' | 'staleUnread'>,
  locale: Locale,
): string => {
  if (!documentMoved(failure)) return errorMessage(failure, locale);
  return words[unread ? 'staleUnread' : isStaleRefusal(failure) ? 'stale' : 'moved'];
};

/** A refused file write: what refused it, and the record it was made on. */
interface RefusedWrite extends Refused {
  record: Pick<DocumentRecord, 'version'>;
}

/** A refused add: what it sent too, and the files the document had as it was pressed. */
interface RefusedAdd extends RefusedWrite {
  record: Pick<DocumentRecord, 'attachments' | 'version'>;
  label: string;
  file: File;
}

/** Whether an add no answer came to is on the document now: a file it had not, of that label and size. */
const addLanded = (
  failure: RefusedAdd | null,
  { attachments }: Pick<DocumentRecord, 'attachments'>,
): boolean => {
  if (failure === null || !mayHaveLanded(failure)) return false;
  const before = new Set(failure.record.attachments.map((had) => had.attachmentId));
  return attachments.some(
    ({ attachmentId, label, size }) =>
      !before.has(attachmentId) && label === failure.label && size === failure.file.size,
  );
};

/** The dialog closes once the re-read record no longer offers its write, saying why. */
const useClosedWhenWriteGone = (
  gone: boolean,
  failure: RefusedWrite | null,
  moved: string,
  onClose: () => void,
): void => {
  const t = useT();
  useEffect(() => {
    if (!gone || failure === null) return;
    sayGoneOrDone(t, failure, moved);
    onClose();
  }, [gone]);
};

/** A file's label, bounded as a file's display name is (the contract's 200). */
const LABEL_MAX = 200;

/**
 * A file's label as a shared dialog's description takes it: between First Strong Isolate and Pop
 * Directional Isolate, so it is laid out in its own direction — «Quote (v2).» keeps its full stop at
 * its end on an Arabic page — while the line keeps the page's side. The description is a string on
 * a `<p>` with no direction of its own, so the card's `<span dir="auto">` is not open to it.
 */
export const isolatedLabel = (label: string): string => `\u2068${label}\u2069`;

/**
 * Where a confirmed removal hands the focus as it closes: «إرفاق ملف» — or, on a full list, which
 * draws that button only once the re-read lands, the card's title, made focusable for it as a
 * dialog's heading is (`openingFocus`), never the page's body. The card hands it on to «إرفاق ملف»
 * when the re-read draws it.
 */
export const removalFocus = (
  card: Pick<ParentNode, 'querySelector'> | null,
  of: DocumentAttachmentsProps['of'],
): HTMLElement | null => {
  if (card === null) return null;
  const add = card.querySelector<HTMLElement>(`[data-${of}-files-add]`);
  if (add !== null) return add;
  const heading = card.querySelector<HTMLElement>('h3');
  heading?.setAttribute('tabindex', '-1');
  return heading;
};

/**
 * One file, large, in the module's viewer. Titled by the act, as the removal is: the shared dialog's
 * heading is one cut line with no direction of its own, so a long label in the other script would
 * lose its beginning there; the label is the description, which wraps, and the file's name stands
 * above the file. A 422 is the scanner's — not answered yet, or the file is blocked (design §11.5) —
 * and the record is read again so its chip says which.
 */
const FileViewer = ({
  recordId,
  file,
  load,
  onClose,
  onScanPending,
}: Pick<DocumentAttachmentsProps, 'load' | 'onScanPending'> & {
  recordId: string;
  file: AdministrationPurchaseRequestAttachmentDto | null;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const attachmentId = file?.attachmentId ?? '';
  return (
    <ModuleFileViewer
      file={file === null ? null : { ...file, id: `${recordId}.${attachmentId}` }}
      load={() => load(attachmentId)}
      title={t(`${P}.open`)}
      {...(file === null ? {} : { description: isolatedLabel(file.label) })}
      newTab={t(`${P}.openNewTab`)}
      refusal={(error) => t(isScanRefusal(error) ? `${P}.stillScanning` : `${P}.loadFailed`)}
      onRefused={(error) => {
        if (isScanRefusal(error)) onScanPending();
      }}
      onClose={onClose}
    />
  );
};

/**
 * Attach a file: what it is, and its file — both required; Save stays pressable. The module's frame
 * moves the focus to the label's box as it opens, and back to «إرفاق ملف» as it closes.
 */
const AddFileDialog = ({
  open,
  onClose,
  record,
  name,
  takes,
  words,
  add,
  say,
  unread,
  rereading,
}: RecordRead &
  Pick<DocumentAttachmentsProps, 'add' | 'record' | 'say' | 'takes' | 'words'> & {
    open: boolean;
    onClose: () => void;
    name: string | null;
  }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [label, setLabel] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [wrongType, setWrongType] = useState(false);
  const title = t(`${P}.add`);
  const [failure, setFailure, stillThere] = useRefusedPress<RefusedAdd>(
    open,
    { act: title, of: name },
    ({ error }) => errorMessage(error, locale),
    () => {
      setLabel(label);
      setFile(file);
    },
  );
  // The picker keeps its own list, which starts from the file held here: a fresh one per opening,
  // so a closed dialog forgets its file — and a fresh one after a refused file, so the picker never
  // lists what will not be attached.
  const [opening, setOpening] = useState(0);
  useEffect(() => {
    if (open) return;
    setWrongType(false);
    // A moved version sends the reader to the page and back here: what they entered waits for them.
    if (asksAgain(failure)) return;
    setLabel('');
    setFile(null);
    setOpening((n) => n + 1);
  }, [open]);
  const landed = addLanded(failure, record);
  useClosedWhenWriteGone(
    !landed && fileWriteGoneAfterRefusal(open, failure, record),
    failure,
    words.moved,
    onClose,
  );
  useClosedWhenLanded(open, landed, t(`${P}.added`), words.unconfirmed, onClose);
  const waits =
    landed || awaitsReread(failure?.error, failure?.record, record, rereading, documentMoved);
  // A refusal of the file itself stands while that file is the one still chosen.
  const stands =
    failure !== null && (fileMissingKey(failure.error) === undefined || failure.file === file);
  const refused = stands ? failure : null;
  const missingFile = fileMissingKey(refused?.error);
  const pick = (files: File[]): void => {
    const picked = files[0] ?? null;
    if (picked !== null && !fileAllowed(picked, takes.mimes)) {
      setFile(null);
      setWrongType(true);
      setOpening((n) => n + 1);
      return;
    }
    setWrongType(false);
    setFile(picked);
  };
  const required = useRequiredFields(
    [
      { key: 'label', label: t(`${P}.label`), ok: label.trim() !== '' },
      { key: 'file', label: t(`${P}.file`), ok: file !== null },
    ],
    open,
  );
  const save = async (): Promise<void> => {
    if (file === null) return;
    const sent = { file, label: label.trim() };
    setFailure(null);
    try {
      // The live record's version: a retry after a stale refusal carries the one it now has.
      const answered = await add.mutateAsync({ id: record.id, ...sent, version: record.version });
      say(t(`${P}.added`), answered);
      // Opened again meanwhile, the dialog is for another file.
      if (stillThere()) onClose();
    } catch (error) {
      setFailure({ error, record, ...sent });
    }
  };
  return (
    <AdministrationDialogFrame
      open={open}
      onClose={onClose}
      title={title}
      {...(record.number === null ? {} : { description: record.number })}
      required={required}
      onSave={save}
      busy={add.isPending || waits}
      error={
        refused === null || waits
          ? null
          : fileRefusal(refused.error, rereadFailed(unread, refused.record, record), words, locale)
      }
    >
      <Field
        label={t(`${P}.label`)}
        hint={words.labelHint}
        required
        missing={required.isMissing('label')}
      >
        <Input value={label} maxLength={LABEL_MAX} onChange={(e) => setLabel(e.target.value)} />
      </Field>
      <Field
        label={t(`${P}.file`)}
        hint={t(`${P}.fileHint`)}
        required
        missing={required.isMissing('file')}
        error={
          wrongType ? t(`${P}.wrongType`) : missingFile === undefined ? undefined : t(missingFile)
        }
      >
        <FileUpload
          key={opening}
          accept={takes.mimes.join(',')}
          maxSizeMb={takes.maxMb}
          initialFiles={file === null ? [] : [file]}
          onFiles={pick}
          disabled={add.isPending}
        />
      </Field>
    </AdministrationDialogFrame>
  );
};

/**
 * Remove a file's link — said first, since the document no longer lists it afterwards. The focus
 * goes back to the row's «إزالة المرفق» as it closes, or, once the row has gone with its file, to
 * «إرفاق ملف» — on a full list, the card's title until the re-read draws it (`addButton`,
 * `removalFocus`).
 */
const RemoveFileDialog = ({
  record,
  file,
  onClose,
  addButton,
  words,
  remove,
  say,
  unread,
  rereading,
}: RecordRead &
  Pick<DocumentAttachmentsProps, 'record' | 'remove' | 'say' | 'words'> & {
    file: AdministrationPurchaseRequestAttachmentDto | null;
    /** Closes the question about that file, and never one asked since about another. */
    onClose: (asked: AdministrationPurchaseRequestAttachmentDto) => void;
    addButton: () => HTMLElement | null;
  }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const title = t(`${P}.remove`);
  const [failure, setFailure] = useRefusedPress<RefusedWrite>(
    file?.attachmentId ?? false,
    { act: title, of: file === null ? null : isolatedLabel(file.label) },
    ({ error }) => errorMessage(error, locale),
  );
  const close = (): void => {
    if (file !== null) onClose(file);
  };
  const focus = useOpenerFocus(file !== null, addButton);
  /** The file asked about by the time an answer comes. */
  const asked = useRef<string | undefined>(undefined);
  useEffect(() => {
    asked.current = file?.attachmentId;
  }, [file?.attachmentId]);
  const landed =
    failure !== null &&
    mayHaveLanded(failure) &&
    !record.attachments.some((one) => one.attachmentId === file?.attachmentId);
  useClosedWhenWriteGone(
    !landed && fileWriteGoneAfterRefusal(file !== null, failure, record, file?.attachmentId),
    failure,
    words.moved,
    close,
  );
  useClosedWhenLanded(file !== null, landed, t(`${P}.removed`), words.unconfirmed, () => {
    focus.openerLeaves();
    close();
  });
  const waits =
    landed || awaitsReread(failure?.error, failure?.record, record, rereading, documentMoved);
  const confirm = async (): Promise<void> => {
    if (file === null) return;
    setFailure(null);
    try {
      const answered = await remove.mutateAsync({
        id: record.id,
        attachmentId: file.attachmentId,
        version: record.version,
      });
      say(t(`${P}.removed`), answered);
      // Asked of another file meanwhile, the dialog goes back to that one's own button.
      if (asked.current === file.attachmentId) focus.openerLeaves();
      close();
    } catch (error) {
      setFailure({ error, record });
    }
  };
  return (
    <Dialog
      open={file !== null}
      onClose={close}
      title={title}
      {...(file === null ? {} : { description: isolatedLabel(file.label) })}
      footer={
        <>
          {/* Focus lands on the way out, never on the removal itself. */}
          <Button variant="secondary" autoFocus onClick={close}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="danger"
            loading={remove.isPending || waits}
            onClick={() => void confirm()}
          >
            {t('common.remove')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {failure !== null && !waits && (
          <p
            role="alert"
            className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300"
          >
            {fileRefusal(
              failure.error,
              rereadFailed(unread, failure.record, record),
              words,
              locale,
            )}
          </p>
        )}
        <p className="text-sm text-slate-600 dark:text-slate-300">{words.removeBody}</p>
      </div>
    </Dialog>
  );
};

export const DocumentAttachments = ({
  of,
  record,
  name,
  takes,
  words,
  needs,
  add,
  remove,
  load,
  say,
  unread,
  rereading,
  onScanPending,
  className,
}: DocumentAttachmentsProps): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const mayChange = mayChangeFiles(record);
  const files = record.attachments;
  const full = papersFull(files);
  const [adding, setAdding] = useState(false);
  const [viewing, setViewing] = useState<AdministrationPurchaseRequestAttachmentDto | null>(null);
  const [removing, setRemoving] = useState<AdministrationPurchaseRequestAttachmentDto | null>(null);
  // A removal from a full list left the focus on the card's title: once the re-read draws
  // «إرفاق ملف», it goes on there, unless the reader has moved it meanwhile.
  const cardRef = useRef<HTMLDivElement | null>(null);
  const offersAdd = mayChange && !full;
  useEffect(() => {
    const card = cardRef.current;
    if (!offersAdd || card === null) return;
    const heading = card.querySelector('h3');
    if (heading !== null && document.activeElement === heading) {
      card.querySelector<HTMLElement>(`[data-${of}-files-add]`)?.focus();
    }
  }, [offersAdd]);

  const size = (bytes: number): string => {
    const { unit, size: figure } = paperSize(bytes, locale);
    return t(`${P}.size.${unit}`, { size: figure });
  };

  return (
    <Card {...(className === undefined ? {} : { className })}>
      {/* The card's own box, which the shared `Card` takes no ref for: where a removal looks for
          «إرفاق ملف» and the title. */}
      <div ref={cardRef}>
        {/* What a file may be is said to whoever may add one; once the files can no longer
            change, the card says only what was attached. */}
        <CardHeader
          title={words.title}
          {...(mayChange
            ? { description: t(`${P}.caption`, { size: formatNumber(takes.maxMb, locale) }) }
            : {})}
          {...(offersAdd
            ? {
                actions: (
                  <Button
                    size="sm"
                    variant="secondary"
                    leftIcon={<UploadIcon className="h-4 w-4" />}
                    {...{ [`data-${of}-files-add`]: '' }}
                    onClick={() => setAdding(true)}
                  >
                    {t(`${P}.add`)}
                  </Button>
                ),
              }
            : {})}
        />
        <CardBody>
          {/* Said to whoever may attach the file it asks for, and to nobody else. */}
          {mayChange && needs != null && (
            <p
              role="note"
              className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
              {...{ [`data-${of}-files-needed`]: '' }}
            >
              {needs}
            </p>
          )}
          {mayChange && full && (
            <p
              className="mb-3 text-xs text-slate-500 dark:text-slate-400"
              {...{ [`data-${of}-files-full`]: '' }}
            >
              {words.full}
            </p>
          )}
          {files.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {mayChange ? t(`${P}.empty`) : words.none}
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {files.map((file) => {
                const state = paperState(file.scanStatus);
                return (
                  <li
                    key={file.attachmentId}
                    className="flex items-center gap-3 py-2"
                    {...{ [`data-${of}-file`]: file.attachmentId }}
                  >
                    <FileIcon className="h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500" />
                    <div className="min-w-0 flex-1">
                      {/* The label in its own direction on a flex child that cuts itself: the
                          line keeps the page's side, above the file's name, and a long label in
                          the other script loses its end, not its beginning — the project's way
                          (`CvUploadRow.tsx:93`, `CrewSwapDialog.tsx:326`). */}
                      <p className="flex text-sm font-medium text-slate-800 dark:text-slate-100">
                        <span dir="auto" className="min-w-0 truncate">
                          {file.label}
                        </span>
                      </p>
                      {/* The file's name cuts itself at its own end, so its beginning, its size
                          and its date always show. */}
                      <p className="flex gap-1 text-xs text-slate-500 dark:text-slate-400">
                        <span dir="ltr" className="min-w-0 truncate">
                          {file.fileName}
                        </span>
                        <span className="shrink-0">
                          {'· '}
                          {size(file.size)}
                          {' · '}
                          {formatDate(file.addedAt, locale)}
                        </span>
                      </p>
                    </div>
                    <ScanChip scanStatus={file.scanStatus} />
                    <div className="flex shrink-0 items-center gap-1">
                      {state.opens && (
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={`${t(`${P}.open`)} — ${file.label}`}
                          title={t(`${P}.open`)}
                          onClick={() => setViewing(file)}
                        >
                          <EyeIcon className="h-4 w-4" />
                        </Button>
                      )}
                      {mayChange && (
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={`${t(`${P}.remove`)} — ${file.label}`}
                          title={t(`${P}.remove`)}
                          onClick={() => setRemoving(file)}
                        >
                          <TrashIcon className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </CardBody>
      </div>

      {/* Mounted whatever the record now says, unlike the supplier card's, whose key check never
          moves mid-visit: a re-read that ends the draft (a lost race, the branch signal) does not
          take an open dialog away on its own; a refused press then closes it, saying why. Only the
          buttons that open them are gated. */}
      <AddFileDialog
        open={adding}
        onClose={() => setAdding(false)}
        record={record}
        name={name ?? record.number}
        takes={takes}
        words={words}
        add={add}
        say={say}
        unread={unread}
        rereading={rereading}
      />
      <RemoveFileDialog
        record={record}
        file={removing}
        onClose={(asked) =>
          setRemoving((now) => (now?.attachmentId === asked.attachmentId ? null : now))
        }
        addButton={() => removalFocus(cardRef.current, of)}
        words={words}
        remove={remove}
        say={say}
        unread={unread}
        rereading={rereading}
      />
      <FileViewer
        recordId={record.id}
        file={viewing}
        load={load}
        onClose={() => setViewing(null)}
        onScanPending={onScanPending}
      />
    </Card>
  );
};
