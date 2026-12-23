// The signed award sheet, «محضر الترسية الموقّع» (P3 plan §8.2, §9.4; P3.W2): the one file an awarded RFQ
// holds, filed once the sheet is signed, filed again in the place of the first, or taken off. Written
// after a purchase request's files (`PurchaseRequestAttachments.tsx`), for a card of one file.
//
// THE SERVER'S `signedCopy` ACT GATES ALL THREE WRITES, disabled with its reason where the reader's reach
// does not cover the RFQ; whoever may read the RFQ may open the copy. Each write sends the version of the
// record as it now is, so a retry after a moved version carries the new one.
//
// A COPY MAY BE FILED AGAIN WHATEVER ITS SCAN SAYS, a blocked or an archived one above all: the new file is
// one of its own. Taking it off asks no reason; its file goes with it, and another may be filed after it.
//
// THE FOCUS FOLLOWS THE BUTTON THAT FILES. A write takes away the button it was pressed from — the first
// filing the header's, a removal the row's — so once the dialog has closed, and again once the record
// is read, a focus left nowhere goes to whichever of the two is drawn.
import { useEffect, useRef, useState } from 'react';
import {
  ADMINISTRATION_SIGNED_PAPER_MAX_MB,
  ADMINISTRATION_SIGNED_PAPER_MIMES,
  RFQ_TAKES_SIGNED_COPY,
  type AdministrationRfqDetailDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { formatDate, formatNumber } from '../../../shared/lib/format';
import { Button } from '../../../shared/ui/Button';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { Dialog } from '../../../shared/ui/Dialog';
import { FileUpload } from '../../../shared/ui/FileUpload';
import { Field } from '../../../shared/ui/form';
import { EyeIcon, FileIcon, TrashIcon, UploadIcon } from '../../../shared/ui/icons';
import { useRequiredFields } from '../../../shared/ui/required-fields';
import { fetchRfqSignedCopy } from '../api/rfqs-api';
import { useFileRfqSignedCopy, useRemoveRfqSignedCopy } from '../api/rfqs-queries';
import { actOf } from '../lib/purchase-request-view';
import { fileMissingKey, isStaleRefusal } from '../lib/refusals';
import { paperSize, paperState } from '../lib/supplier-view';
import { AdministrationDialogFrame, useOpenerFocus } from './AdministrationDialogFrame';
import { ModuleFileViewer, ScanChip, fileRefusalWords } from './ModuleFileViewer';
import { isolatedLabel } from './PurchaseRequestAttachments';
import { rfqAlert, sayRfqOutcome } from './RfqActionDialogs';
import { WRAPS_HEADER } from './RfqComparison';
import { awaitsReread, rereadFailed, useClosedWhenActGone, type ListedActs } from './act-dialogs';

const R = 'administration.rfqs';
const P = 'administration.rfqs.signedCopy';
const FILES = 'administration.purchaseRequests.attachments';

/** What the signed sheet may be: a phone photo of it, or a scanned PDF. */
export const SIGNED_COPY_ACCEPT = ADMINISTRATION_SIGNED_PAPER_MIMES.join(',');

const allowed = (file: Pick<File, 'type'>): boolean =>
  (ADMINISTRATION_SIGNED_PAPER_MIMES as readonly string[]).includes(file.type);

interface SignedCopyDialogProps {
  open: boolean;
  onClose: () => void;
  /** The record as it now is: its version is what a write sends. */
  rfq: AdministrationRfqDetailDto;
  /** Its last read failed: a moved version is not said to be on the page. */
  unread: boolean;
  /** It is being read: what the page shows of a moved version is not known yet. */
  rereading: boolean;
  /** The write landed. */
  onDone: () => void;
}

interface RefusedPress {
  error: unknown;
  rfq: AdministrationRfqDetailDto;
}

/** File the signed sheet, or another in the place of the one there: one call, and one dialog. */
const FileSignedCopyDialog = ({
  open,
  onClose,
  rfq,
  unread,
  rereading,
  onDone,
}: SignedCopyDialogProps): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const send = useFileRfqSignedCopy();
  const [file, setFile] = useState<File | null>(null);
  const [wrongType, setWrongType] = useState(false);
  const [failure, setFailure] = useState<(RefusedPress & { file: File }) | null>(null);
  // The picker keeps its own list, and starts it from the file held here each time it is drawn. So the file
  // goes as the dialog closes, never as it opens: a picker made anew then takes away the focus it was given.
  const [picker, setPicker] = useState(0);
  useEffect(() => {
    if (open) {
      setFailure(null);
      return;
    }
    setWrongType(false);
    // A moved version sends the reader to the page and back here: the file they chose waits.
    if (!isStaleRefusal(failure?.error)) setFile(null);
  }, [open]);
  useClosedWhenActGone(open, failure, rfq, 'signedCopy', t(`${R}.refusals.moved`), onClose);
  const waits = awaitsReread(failure?.error, failure?.rfq, rfq, rereading);
  // A refusal stands while it speaks of the version, or of the file still chosen.
  const stands = failure !== null && (isStaleRefusal(failure.error) || failure.file === file);
  const refused = stands ? failure : null;
  const missingFile = fileMissingKey(refused?.error);

  const pick = (files: File[]): void => {
    const picked = files[0] ?? null;
    const wrong = picked !== null && !allowed(picked);
    setWrongType(wrong);
    setFile(wrong ? null : picked);
    // The shared picker checks a size alone, so it is made fresh rather than list a refused file.
    if (wrong) setPicker((n) => n + 1);
  };
  const required = useRequiredFields(
    [{ key: 'file', label: t(`${P}.file`), ok: file !== null }],
    open,
  );
  const save = async (): Promise<void> => {
    if (file === null) return;
    setFailure(null);
    try {
      const answered = await send.mutateAsync({ id: rfq.id, file, version: rfq.version });
      sayRfqOutcome(t, t(`${P}.saved`), answered);
      onDone();
      onClose();
    } catch (error) {
      setFailure({ error, rfq, file });
    }
  };

  const replaces = rfq.awardSignedCopy !== null;
  return (
    <AdministrationDialogFrame
      open={open}
      onClose={onClose}
      title={t(replaces ? `${P}.replace` : `${P}.add`)}
      {...(rfq.number === null ? {} : { description: rfq.number })}
      required={required}
      onSave={save}
      busy={send.isPending || waits}
      error={waits ? null : rfqAlert(refused, rereadFailed(unread, failure?.rfq, rfq), locale, t)}
    >
      {replaces && (
        <p className="text-sm text-slate-600 dark:text-slate-300">{t(`${P}.replaceBody`)}</p>
      )}
      <Field
        label={t(`${P}.file`)}
        hint={t(`${FILES}.fileHint`)}
        required
        missing={required.isMissing('file')}
        error={
          wrongType
            ? t('administration.suppliers.papers.wrongType')
            : missingFile === undefined
              ? undefined
              : t(missingFile)
        }
      >
        <FileUpload
          key={picker}
          accept={SIGNED_COPY_ACCEPT}
          maxSizeMb={ADMINISTRATION_SIGNED_PAPER_MAX_MB}
          initialFiles={file === null ? [] : [file]}
          onFiles={pick}
          disabled={send.isPending}
        />
      </Field>
    </AdministrationDialogFrame>
  );
};

/** A copy already gone leaves nothing to take off, whatever the record still lists. */
const NOTHING_LEFT: ListedActs = { availableActions: [] };

/** Take the signed copy off the RFQ — said first, since it cannot be opened afterwards. */
const RemoveSignedCopyDialog = ({
  open,
  onClose,
  rfq,
  unread,
  rereading,
  onDone,
}: SignedCopyDialogProps): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const remove = useRemoveRfqSignedCopy();
  const [failure, setFailure] = useState<RefusedPress | null>(null);
  useEffect(() => {
    if (open) setFailure(null);
  }, [open]);
  const focus = useOpenerFocus(open);
  const copy = rfq.awardSignedCopy;
  useClosedWhenActGone(
    open,
    failure,
    copy === null ? NOTHING_LEFT : rfq,
    'signedCopy',
    t(`${R}.refusals.moved`),
    onClose,
  );
  const waits = awaitsReread(failure?.error, failure?.rfq, rfq, rereading);
  const confirm = async (): Promise<void> => {
    setFailure(null);
    try {
      const answered = await remove.mutateAsync({ id: rfq.id, version: rfq.version });
      sayRfqOutcome(t, t(`${P}.removed`), answered);
      focus.openerLeaves();
      onDone();
      onClose();
    } catch (error) {
      setFailure({ error, rfq });
    }
  };
  const alert = waits
    ? null
    : rfqAlert(failure, rereadFailed(unread, failure?.rfq, rfq), locale, t);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t(`${P}.remove`)}
      {...(copy === null ? {} : { description: isolatedLabel(copy.fileName) })}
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
        {alert !== null && (
          <p
            role="alert"
            data-administration-refusal=""
            className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300"
          >
            {alert}
          </p>
        )}
        <p className="text-sm text-slate-600 dark:text-slate-300">{t(`${P}.removeBody`)}</p>
      </div>
    </Dialog>
  );
};

/**
 * Where a focus left nowhere goes after a write: the button that files, in the header or in the row,
 * while it can be pressed. Null while something else holds the focus, which the reader put there.
 */
export const signedCopyFocus = (
  active: Element | null,
  body: Element,
  card: Pick<ParentNode, 'querySelector'> | null,
): HTMLElement | null =>
  active !== null && active !== body
    ? null
    : (card?.querySelector<HTMLElement>('[data-signed-copy-file]:not([disabled])') ?? null);

export const RfqSignedCopy = ({
  rfq,
  unread,
  rereading,
  onRefused,
}: Pick<SignedCopyDialogProps, 'rfq' | 'unread' | 'rereading'> & {
  /** The copy would not open: the record is behind. */
  onRefused: () => void;
}): JSX.Element | null => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [acting, setActing] = useState<'file' | 'remove' | null>(null);
  /** The file on show, by its id: one filed later never opens by itself. */
  const [viewing, setViewing] = useState<string | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const copy = rfq.awardSignedCopy;
  const filed = copy !== null;
  /** Whether the record will hold a copy once the last write is read, null once it has been. */
  const awaited = useRef<boolean | null>(null);
  useEffect(() => {
    if (awaited.current === null || acting !== null) return;
    signedCopyFocus(document.activeElement, document.body, cardRef.current)?.focus();
    if (awaited.current === filed) awaited.current = null;
  }, [acting, filed]);

  if (!RFQ_TAKES_SIGNED_COPY[rfq.status]) return null;

  const act = actOf(rfq, 'signedCopy');
  const why = act?.reason == null ? undefined : t(`${R}.reasons.${act.reason}`);
  const state = paperState(copy?.scanStatus ?? null);
  const size = (bytes: number): string => {
    const { unit, size: figure } = paperSize(bytes, locale);
    return t(`${FILES}.size.${unit}`, { size: figure });
  };
  const dialog = { rfq, unread, rereading, onClose: () => setActing(null) };

  return (
    <Card>
      {/* The card's own box, which the shared `Card` takes no ref for: where a write looks for the
          button that files. */}
      <div ref={cardRef} className={WRAPS_HEADER} data-rfq-signed-copy="">
        <CardHeader
          title={t(`${P}.title`)}
          {...(act?.enabled === true
            ? {
                description: t(`${P}.caption`, {
                  size: formatNumber(ADMINISTRATION_SIGNED_PAPER_MAX_MB, locale),
                }),
              }
            : {})}
          {...(act === undefined || filed
            ? {}
            : {
                actions: (
                  <Button
                    size="sm"
                    variant="secondary"
                    leftIcon={<UploadIcon className="h-4 w-4" />}
                    disabled={!act.enabled}
                    {...(why === undefined ? {} : { title: why })}
                    data-signed-copy-file=""
                    onClick={() => setActing('file')}
                  >
                    {t(`${P}.add`)}
                  </Button>
                ),
              })}
        />
        <CardBody>
          {copy === null ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">{t(`${P}.none`)}</p>
          ) : (
            <div className="flex items-start gap-3">
              <FileIcon className="mt-0.5 h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500" />
              <div className="min-w-0 flex-1 space-y-1">
                {/* The name cuts itself at its own end, an Arabic one at its left, so its beginning, the
                    size, the day and the chip always show. */}
                <p className="flex text-sm font-medium text-slate-800 dark:text-slate-100">
                  <span dir="auto" className="min-w-0 truncate" title={copy.fileName}>
                    {copy.fileName}
                  </span>
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  <span className="whitespace-nowrap">{size(copy.size)}</span>
                  {' · '}
                  <span className="whitespace-nowrap">{formatDate(copy.uploadedAt, locale)}</span>
                </p>
                <ScanChip scanStatus={copy.scanStatus} />
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {state.opens && (
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={t(`${P}.open`)}
                    title={t(`${P}.open`)}
                    onClick={() => setViewing(copy.fileId)}
                  >
                    <EyeIcon className="h-4 w-4" />
                  </Button>
                )}
                {act !== undefined && (
                  <>
                    <Button
                      size="icon"
                      variant="ghost"
                      disabled={!act.enabled}
                      aria-label={t(`${P}.replace`)}
                      title={why ?? t(`${P}.replace`)}
                      data-signed-copy-file=""
                      onClick={() => setActing('file')}
                    >
                      <UploadIcon className="h-4 w-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      disabled={!act.enabled}
                      aria-label={t(`${P}.remove`)}
                      title={why ?? t(`${P}.remove`)}
                      onClick={() => setActing('remove')}
                    >
                      <TrashIcon className="h-4 w-4" />
                    </Button>
                  </>
                )}
              </div>
            </div>
          )}
        </CardBody>
      </div>

      {/* Mounted whatever the record now lists: a re-read never takes an open dialog away on its own,
          and a refused press closes it, saying why. */}
      <FileSignedCopyDialog
        {...dialog}
        open={acting === 'file'}
        onDone={() => (awaited.current = true)}
      />
      <RemoveSignedCopyDialog
        {...dialog}
        open={acting === 'remove'}
        onDone={() => (awaited.current = false)}
      />
      <ModuleFileViewer
        file={
          copy !== null && viewing === copy.fileId
            ? { ...copy, id: copy.fileId, label: t(`${P}.title`) }
            : null
        }
        load={() => fetchRfqSignedCopy(rfq.id)}
        title={t(`${P}.open`)}
        newTab={t(`${FILES}.openNewTab`)}
        refusal={(error) => fileRefusalWords(error, locale, t)}
        onRefused={onRefused}
        onClose={() => setViewing(null)}
      />
    </Card>
  );
};
