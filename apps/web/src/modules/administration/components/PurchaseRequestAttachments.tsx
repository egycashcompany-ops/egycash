// A purchase request's files «مرفقات الطلب» (P2 plan §4.3; design §11.4–§11.5, OD-76 A): what the
// requester attaches to explain the need — a spec sheet, a photo of the fault, a memo — each with
// what it is, its file and its scan state. Written after the supplier record's documents card
// (`SupplierDocuments.tsx`), its scan rules read from the same `lib/supplier-view.ts`: the bytes
// are guarded, so they are fetched with the session and shown as an object URL — a photo inline, a
// PDF in a frame. Never a `/platform/files` listing (design §11.4).
//
// WHO ADDS AND REMOVES is the record's to say (design §22, P2.6 built): files change only while the
// request is a draft, by its requester, under the first write key whose scope finds it and covers
// its Unit (the owner's answer of 2026-11-29) — so the card offers both exactly when the record
// lists `edit` or `submit` ENABLED for this reader, never from the status or the requester alone.
// After submission nobody changes the files the approvers read. Each write is an edit of the draft,
// so it carries the version the record was read at, and a moved version re-reads it. No file is
// required (OD-76 A), and the list takes at most 20. Once the files can no longer change for this
// reader, the card says only what was attached, never "yet".
//
// A REFUSED WRITE is said in the record's own words, as its acts' are: a moved version, that the
// page now shows the request as it is; a request that moved on, that it no longer allows this;
// either, once the record could not be read again, that the page still shows it as it was. Until the
// re-read answers, either says nothing, and the confirm waits. Once the re-read record no longer
// offers the write — the draft sent meanwhile, the file removed in another tab — the dialog closes
// and says so, as an act's dialog does (P2 plan §9.5). After a moved version, the label and the file
// are still there when «إرفاق ملف» is opened again.
//
// A file still being scanned waits («قيد الفحص»), the record reading itself again with backoff; a
// blocked file never opens («محظور»); a file gone or archived says «الملف غير متاح». The shared
// picker checks a file's size and nothing else on a drop, so the add refuses a file of another type
// itself, before it is sent.
import { useEffect, useRef, useState } from 'react';
import {
  ADMINISTRATION_REQUEST_ATTACHMENT_MAX_MB,
  ADMINISTRATION_REQUEST_ATTACHMENT_MIMES,
  ErrorCodes,
  type AdministrationPurchaseRequestAttachmentDto,
  type AdministrationPurchaseRequestDetailDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatDate, formatNumber } from '../../../shared/lib/format';
import { Badge } from '../../../shared/ui/Badge';
import { Button } from '../../../shared/ui/Button';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { Dialog } from '../../../shared/ui/Dialog';
import { FileUpload } from '../../../shared/ui/FileUpload';
import { Field, Input } from '../../../shared/ui/form';
import { EyeIcon, FileIcon, TrashIcon, UploadIcon } from '../../../shared/ui/icons';
import { useRequiredFields } from '../../../shared/ui/required-fields';
import { toast } from '../../../shared/ui/toast/toast-store';
import { fetchPurchaseRequestAttachment } from '../api/purchase-requests-api';
import {
  useAddPurchaseRequestAttachment,
  useRemovePurchaseRequestAttachment,
} from '../api/purchase-requests-queries';
import { actOf } from '../lib/purchase-request-view';
import { isStaleRefusal } from '../lib/refusals';
import { paperSize, paperState, papersFull, type PaperChip } from '../lib/supplier-view';
import { AdministrationDialogFrame, useOpenerFocus } from './AdministrationDialogFrame';
import { awaitsReread, rereadFailed } from './act-dialogs';

const P = 'administration.purchaseRequests.attachments';
const REFUSALS = 'administration.purchaseRequests.refusals';

/** What a file may be: a phone photo, or a scanned or saved PDF (OD-76 formats (i)). */
export const REQUEST_ATTACHMENT_ACCEPT = ADMINISTRATION_REQUEST_ATTACHMENT_MIMES.join(',');

/** Is this file one the request attachments' category takes (by its type, as the server reads it)? */
export const requestFileAllowed = (file: Pick<File, 'type'>): boolean =>
  (ADMINISTRATION_REQUEST_ATTACHMENT_MIMES as readonly string[]).includes(file.type);

/**
 * Whether this reader may add and remove the request's files: exactly when the record lists its
 * `edit` or its `submit` enabled for them (design §22, P2.6 built) — the draft's requester, under
 * the key that covers it.
 */
export const mayChangeFiles = (
  request: Pick<AdministrationPurchaseRequestDetailDto, 'availableActions'>,
): boolean =>
  actOf(request, 'edit')?.enabled === true || actOf(request, 'submit')?.enabled === true;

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
  request: Pick<AdministrationPurchaseRequestDetailDto, 'availableActions' | 'attachments'>,
  attachmentId?: string,
): boolean =>
  open &&
  failure !== null &&
  (!mayChangeFiles(request) ||
    (attachmentId === undefined
      ? papersFull(request.attachments)
      : !request.attachments.some((f) => f.attachmentId === attachmentId)));

/**
 * Whether a file write was refused for a request that has moved: to a newer version, or past a draft,
 * which the server asks first. Both are said of the page, so both wait for it to be read again.
 */
const requestMoved = (failure: unknown): boolean =>
  isStaleRefusal(failure) ||
  (failure instanceof ApiError && failure.code === ErrorCodes.ADMINISTRATION_INVALID_TRANSITION);

/**
 * A refused file write in the record's own words, as its act dialogs word them: a moved version
 * (the record already re-read, so a retry carries the new one), or a request that moved on — or,
 * where that re-read failed (`unread`), that the page still shows the request as it was; any other
 * refusal through the shared table.
 */
export const fileRefusal = (
  failure: unknown,
  unread: boolean,
  locale: Locale,
  t: (key: string) => string,
): string => {
  if (!requestMoved(failure)) return errorMessage(failure, locale);
  return t(`${REFUSALS}.${unread ? 'staleUnread' : isStaleRefusal(failure) ? 'stale' : 'moved'}`);
};

/** A refused file write: what refused it, and the record it was made on. */
interface RefusedWrite {
  error: unknown;
  request: Pick<AdministrationPurchaseRequestDetailDto, 'version'>;
}

/** How the record on the page was last read, as the record tells its dialogs. */
interface RecordRead {
  /** Its last read failed: a moved version is not said to be on the page. */
  unread: boolean;
  /** It is being read: what the page shows of a moved version is not known yet. */
  rereading: boolean;
}

/** The dialog closes once the re-read record no longer offers its write, saying why. */
const useClosedWhenWriteGone = (gone: boolean, onClose: () => void): void => {
  const t = useT();
  useEffect(() => {
    if (!gone) return;
    toast.error(t(`${REFUSALS}.movedTitle`), t(`${REFUSALS}.moved`));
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
): HTMLElement | null => {
  if (card === null) return null;
  const add = card.querySelector<HTMLElement>('[data-request-files-add]');
  if (add !== null) return add;
  const heading = card.querySelector<HTMLElement>('h3');
  heading?.setAttribute('tabindex', '-1');
  return heading;
};

const CHIP: Record<PaperChip, { tone: 'warning' | 'danger' | 'neutral'; key: string }> = {
  pending: { tone: 'warning', key: `${P}.scan.pending` },
  blocked: { tone: 'danger', key: `${P}.scan.blocked` },
  unavailable: { tone: 'neutral', key: `${P}.scan.unavailable` },
};

/**
 * A file's bytes as an object URL while its viewer is open. A 422 is the scanner's: not answered
 * yet, or the file is blocked (design §11.5). The record is read again so its chip says which.
 */
const useFileUrl = (
  requestId: string,
  file: AdministrationPurchaseRequestAttachmentDto | null,
  onScanPending: () => void,
): { url: string | null; loading: boolean; failed: 'scan' | 'other' | null } => {
  const [state, setState] = useState<{
    url: string | null;
    loading: boolean;
    failed: 'scan' | 'other' | null;
  }>({ url: null, loading: false, failed: null });
  const attachmentId = file?.attachmentId ?? null;
  useEffect(() => {
    if (attachmentId === null) {
      setState({ url: null, loading: false, failed: null });
      return;
    }
    let objectUrl: string | null = null;
    let cancelled = false;
    setState({ url: null, loading: true, failed: null });
    void fetchPurchaseRequestAttachment(requestId, attachmentId)
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setState({ url: objectUrl, loading: false, failed: null });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        const scan = error instanceof ApiError && error.status === 422;
        if (scan) onScanPending();
        setState({ url: null, loading: false, failed: scan ? 'scan' : 'other' });
      });
    return () => {
      cancelled = true;
      if (objectUrl !== null) URL.revokeObjectURL(objectUrl);
    };
  }, [requestId, attachmentId]);
  return state;
};

/**
 * One file, large — a photo inline, a PDF in a frame — with «فتح في نافذة جديدة». Titled by the act,
 * as the removal is: the shared dialog's heading is one cut line with no direction of its own, so a
 * long label in the other script would lose its beginning there; the label is the description,
 * which wraps, and the file's name stands above the file.
 */
const FileViewer = ({
  requestId,
  file,
  onClose,
  onScanPending,
}: {
  requestId: string;
  file: AdministrationPurchaseRequestAttachmentDto | null;
  onClose: () => void;
  onScanPending: () => void;
}): JSX.Element => {
  const t = useT();
  const { url, loading, failed } = useFileUrl(requestId, file, onScanPending);
  // Back to the file's «فتح المرفق» as it closes: the shared dialog hands nothing back itself.
  useOpenerFocus(file !== null);
  return (
    <Dialog
      open={file !== null}
      onClose={onClose}
      size="xl"
      title={t(`${P}.open`)}
      {...(file === null ? {} : { description: isolatedLabel(file.label) })}
      footer={
        <>
          {/* Focus moves into the dialog as it opens, on its one harmless button: the shared
              dialog does not move it itself. */}
          <Button variant="secondary" autoFocus onClick={onClose}>
            {t('common.close')}
          </Button>
          {url !== null && (
            <a
              href={url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {t(`${P}.openNewTab`)}
            </a>
          )}
        </>
      }
    >
      {file !== null && (
        <p className="mb-3 break-all text-xs text-slate-500 dark:text-slate-400">
          <span dir="ltr">{file.fileName}</span>
        </p>
      )}
      {loading && (
        <p className="text-sm text-slate-500 dark:text-slate-400">{t('common.loading')}</p>
      )}
      {failed !== null && (
        <p className="text-sm text-red-600 dark:text-red-400" role="alert">
          {t(failed === 'scan' ? `${P}.stillScanning` : `${P}.loadFailed`)}
        </p>
      )}
      {url !== null &&
        file !== null &&
        (file.mime === 'application/pdf' ? (
          <iframe
            src={url}
            title={file.label}
            className="h-[70vh] w-full rounded-lg border border-slate-200 dark:border-slate-700"
          />
        ) : (
          <img src={url} alt={file.label} className="mx-auto max-h-[70vh] rounded-lg" />
        ))}
    </Dialog>
  );
};

/**
 * Attach a file: what it is, and its file — both required; Save stays pressable. The module's frame
 * moves the focus to the label's box as it opens, and back to «إرفاق ملف» as it closes.
 */
const AddFileDialog = ({
  open,
  onClose,
  request,
  unread,
  rereading,
}: RecordRead & {
  open: boolean;
  onClose: () => void;
  request: AdministrationPurchaseRequestDetailDto;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const add = useAddPurchaseRequestAttachment();
  const [label, setLabel] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [wrongType, setWrongType] = useState(false);
  const [failure, setFailure] = useState<RefusedWrite | null>(null);
  // The picker keeps its own list, which starts from the file held here: a fresh one per opening,
  // so a closed dialog forgets its file — and a fresh one after a refused file, so the picker never
  // lists what will not be attached.
  const [opening, setOpening] = useState(0);
  useEffect(() => {
    if (!open) return;
    setWrongType(false);
    setFailure(null);
    // A moved version sends the reader to the page and back here: what they entered waits for them.
    if (isStaleRefusal(failure?.error)) return;
    setLabel('');
    setFile(null);
    setOpening((n) => n + 1);
  }, [open]);
  useClosedWhenWriteGone(fileWriteGoneAfterRefusal(open, failure, request), onClose);
  const waits = awaitsReread(failure?.error, failure?.request, request, rereading, requestMoved);
  const pick = (files: File[]): void => {
    const picked = files[0] ?? null;
    if (picked !== null && !requestFileAllowed(picked)) {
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
    setFailure(null);
    try {
      // The live record's version: a retry after a stale refusal carries the one it now has.
      await add.mutateAsync({
        id: request.id,
        file,
        label: label.trim(),
        version: request.version,
      });
      toast.success(t(`${P}.added`));
      onClose();
    } catch (error) {
      setFailure({ error, request });
    }
  };
  return (
    <AdministrationDialogFrame
      open={open}
      onClose={onClose}
      title={t(`${P}.add`)}
      {...(request.number === null ? {} : { description: request.number })}
      required={required}
      onSave={save}
      busy={add.isPending || waits}
      error={
        failure === null || waits
          ? null
          : fileRefusal(failure.error, rereadFailed(unread, failure.request, request), locale, t)
      }
    >
      <Field
        label={t(`${P}.label`)}
        hint={t(`${P}.labelHint`)}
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
        error={wrongType ? t(`${P}.wrongType`) : undefined}
      >
        <FileUpload
          key={opening}
          accept={REQUEST_ATTACHMENT_ACCEPT}
          maxSizeMb={ADMINISTRATION_REQUEST_ATTACHMENT_MAX_MB}
          initialFiles={file === null ? [] : [file]}
          onFiles={pick}
          disabled={add.isPending}
        />
      </Field>
    </AdministrationDialogFrame>
  );
};

/**
 * Remove a file's link — said first, since the request no longer lists it afterwards. The focus
 * goes back to the row's «إزالة المرفق» as it closes, or, once the row has gone with its file, to
 * «إرفاق ملف» — on a full list, the card's title until the re-read draws it (`addButton`,
 * `removalFocus`).
 */
const RemoveFileDialog = ({
  request,
  file,
  onClose,
  addButton,
  unread,
  rereading,
}: RecordRead & {
  request: AdministrationPurchaseRequestDetailDto;
  file: AdministrationPurchaseRequestAttachmentDto | null;
  onClose: () => void;
  addButton: () => HTMLElement | null;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const remove = useRemovePurchaseRequestAttachment();
  const [failure, setFailure] = useState<RefusedWrite | null>(null);
  useEffect(() => {
    if (file !== null) setFailure(null);
  }, [file]);
  const focus = useOpenerFocus(file !== null, addButton);
  useClosedWhenWriteGone(
    fileWriteGoneAfterRefusal(file !== null, failure, request, file?.attachmentId),
    onClose,
  );
  const waits = awaitsReread(failure?.error, failure?.request, request, rereading, requestMoved);
  const confirm = async (): Promise<void> => {
    if (file === null) return;
    setFailure(null);
    try {
      await remove.mutateAsync({
        id: request.id,
        attachmentId: file.attachmentId,
        version: request.version,
      });
      toast.success(t(`${P}.removed`));
      focus.openerLeaves();
      onClose();
    } catch (error) {
      setFailure({ error, request });
    }
  };
  return (
    <Dialog
      open={file !== null}
      onClose={onClose}
      title={t(`${P}.remove`)}
      {...(file === null ? {} : { description: isolatedLabel(file.label) })}
      footer={
        <>
          {/* Focus lands on the way out, never on the removal itself. */}
          <Button variant="secondary" autoFocus onClick={onClose}>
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
            {fileRefusal(failure.error, rereadFailed(unread, failure.request, request), locale, t)}
          </p>
        )}
        <p className="text-sm text-slate-600 dark:text-slate-300">{t(`${P}.removeBody`)}</p>
      </div>
    </Dialog>
  );
};

export const PurchaseRequestAttachments = ({
  request,
  unread,
  rereading,
  onScanPending,
  className,
}: RecordRead & {
  request: AdministrationPurchaseRequestDetailDto;
  /** A file's viewer met a scan not yet answered: read the record again. */
  onScanPending: () => void;
  className?: string;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const mayChange = mayChangeFiles(request);
  const files = request.attachments;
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
      card.querySelector<HTMLElement>('[data-request-files-add]')?.focus();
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
          title={t(`${P}.title`)}
          {...(mayChange
            ? {
                description: t(`${P}.caption`, {
                  size: formatNumber(ADMINISTRATION_REQUEST_ATTACHMENT_MAX_MB, locale),
                }),
              }
            : {})}
          {...(offersAdd
            ? {
                actions: (
                  <Button
                    size="sm"
                    variant="secondary"
                    leftIcon={<UploadIcon className="h-4 w-4" />}
                    data-request-files-add=""
                    onClick={() => setAdding(true)}
                  >
                    {t(`${P}.add`)}
                  </Button>
                ),
              }
            : {})}
        />
        <CardBody>
          {mayChange && full && (
            <p
              className="mb-3 text-xs text-slate-500 dark:text-slate-400"
              data-request-files-full=""
            >
              {t(`${P}.full`)}
            </p>
          )}
          {files.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {t(mayChange ? `${P}.empty` : `${P}.none`)}
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {files.map((file) => {
                const state = paperState(file.scanStatus);
                return (
                  <li
                    key={file.attachmentId}
                    className="flex items-center gap-3 py-2"
                    data-request-file={file.attachmentId}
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
                    {state.chip !== null && (
                      <Badge size="sm" tone={CHIP[state.chip].tone}>
                        {t(CHIP[state.chip].key)}
                      </Badge>
                    )}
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
        request={request}
        unread={unread}
        rereading={rereading}
      />
      <RemoveFileDialog
        request={request}
        file={removing}
        onClose={() => setRemoving(null)}
        addButton={() => removalFocus(cardRef.current)}
        unread={unread}
        rereading={rereading}
      />
      <FileViewer
        requestId={request.id}
        file={viewing}
        onClose={() => setViewing(null)}
        onScanPending={onScanPending}
      />
    </Card>
  );
};
