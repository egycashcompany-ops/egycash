// The signed copy of a document's paper, one card and one file, for five documents. Two are here: an
// awarded RFQ's award sheet, «محضر الترسية الموقّع» (P3 plan §8.2, §9.4; P3.W2), and the copy of a purchase
// order that its supplier signed (P4 plan §8.2, §9.4; P4.W4). A goods receipt's, a supplier return's and a
// stock adjustment's are in `StockDocumentSignedCopies.tsx` (P5 plan §8.1, §9.4; P5.W6a). It is filed once
// the paper is signed, filed again in the place of the first, or taken off. Each document hands in its copy,
// its words and its calls, as in the cancel of a part (`CancelRemainderDialog.tsx`); what names no document
// is said in the RFQ's words. Written after the card of a request's files (`DocumentAttachments.tsx`), for a
// card of one file.
//
// THE SERVER'S `signedCopy` ACT GATES EVERY WRITE, disabled with its reason where the reader's reach
// does not cover the document; whoever may read the document may open the copy. THE REASON STANDS IN WORDS
// under the file, once for the three buttons that one act holds: a title is read with a mouse alone. Each
// write sends the version of the record as it now is, so a retry after a moved version carries the new one.
// The act does not say that a closed order keeps its copy (OD-59 (iii)), so `withdrawable` does, and
// `words.kept` tells whoever may still file one why it cannot be taken off.
//
// A COPY MAY BE FILED AGAIN WHATEVER ITS SCAN SAYS, a blocked or an archived one above all: the new file is
// one of its own. Taking it off asks no reason; its file goes with it, and another may be filed after it.
//
// A WRITE THAT NO ANSWER CAME TO may have landed. The record read again says so: the dialog closes, and
// claims it for nobody, since a copy says nothing of who filed it.
//
// THE FOCUS FOLLOWS THE BUTTON THAT FILES. A write takes away the button it was pressed from — the first
// filing the header's, a removal the row's — so once the dialog has closed, and again once the record
// is read, a focus left nowhere goes to whichever of the two is drawn.
import { useEffect, useRef, useState } from 'react';
import {
  ADMINISTRATION_SIGNED_PAPER_MAX_MB,
  ADMINISTRATION_SIGNED_PAPER_MIMES,
  ErrorCodes,
  PO_SIGNED_COPY_WITHDRAWABLE,
  RFQ_TAKES_SIGNED_COPY,
  type AdministrationPurchaseOrderDetailDto,
  type AdministrationQuotationFileDto,
  type AdministrationRfqDetailDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { ApiError } from '../../../shared/lib/api-client';
import { formatDate, formatNumber } from '../../../shared/lib/format';
import { Button } from '../../../shared/ui/Button';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { Dialog } from '../../../shared/ui/Dialog';
import { FileUpload } from '../../../shared/ui/FileUpload';
import { Field } from '../../../shared/ui/form';
import { EyeIcon, FileIcon, TrashIcon, UploadIcon } from '../../../shared/ui/icons';
import { useRequiredFields } from '../../../shared/ui/required-fields';
import { fetchPurchaseOrderSignedCopy } from '../api/purchase-orders-api';
import {
  useFilePurchaseOrderSignedCopy,
  useRemovePurchaseOrderSignedCopy,
} from '../api/purchase-orders-queries';
import { fetchRfqSignedCopy } from '../api/rfqs-api';
import { useFileRfqSignedCopy, useRemoveRfqSignedCopy } from '../api/rfqs-queries';
import { showsSignedCopy } from '../lib/purchase-order-view';
import { actOf } from '../lib/purchase-request-view';
import { fileMissingKey, isStaleRefusal, orderRefusalAlert } from '../lib/refusals';
import { paperSize, paperState } from '../lib/supplier-view';
import { AdministrationDialogFrame, useOpenerFocus, usePress } from './AdministrationDialogFrame';
import { ModuleFileViewer, ScanChip, fileRefusalWords } from './ModuleFileViewer';
import { sayPurchaseOrderOutcome } from './PurchaseOrderActionDialogs';
import { isolatedLabel } from './PurchaseRequestAttachments';
import { rfqAlert, sayRfqOutcome } from './RfqActionDialogs';
import { WRAPS_HEADER } from './RfqComparison';
import {
  alertOf,
  asksAgain,
  awaitsReread,
  mayHaveLanded,
  rereadFailed,
  useClosedWhenActGone,
  useClosedWhenLanded,
  useRefusedPress,
  type ListedActs,
} from './act-dialogs';

const R = 'administration.rfqs';
const P = 'administration.rfqs.signedCopy';
const ORDER = 'administration.purchaseOrders';
const FILES = 'administration.purchaseRequests.attachments';

/**
 * What refuses a file whatever it is: the signed papers' category is off, or another's file has been
 * stored and the document does not name it yet. No shared word covers either, so the alert would say the
 * server's own English.
 */
const NOT_SAVED: readonly string[] = [
  ErrorCodes.BUSINESS_RULE_VIOLATION,
  ErrorCodes.FILE_CATEGORY_INACTIVE,
];
export const notSaved = (error: unknown): boolean =>
  error instanceof ApiError && NOT_SAVED.includes(error.code);

/** What a signed paper may be: a phone photo of it, or a scanned PDF. */
export const SIGNED_COPY_ACCEPT = ADMINISTRATION_SIGNED_PAPER_MIMES.join(',');

const allowed = (file: Pick<File, 'type'>): boolean =>
  (ADMINISTRATION_SIGNED_PAPER_MIMES as readonly string[]).includes(file.type);

/** What the card reads of each record. */
interface SignedCopyRecord extends ListedActs {
  id: string;
  number: string | null;
  version: number;
}

/** A document's own write: the call, and whether one is out. */
interface SignedCopyWrite<Sent> {
  mutateAsync: (sent: Sent) => Promise<unknown>;
  isPending: boolean;
}

export interface SignedCopyCardProps {
  /** Whose copy it is, which names its box: `data-order-signed-copy`, `data-rfq-signed-copy`. */
  of: 'adjustment' | 'order' | 'receipt' | 'return' | 'rfq';
  /** The record as it now is: its version is what a write sends. */
  record: SignedCopyRecord;
  copy: AdministrationQuotationFileDto | null;
  /** Whether the record has this card at all. */
  shown: boolean;
  /** Whether the copy may be taken off, beyond the act that files it. */
  withdrawable: boolean;
  words: {
    title: string;
    removeBody: string;
    /** Why the record no longer lists the act, after a refusal. */
    moved: string;
    /** Why the act is held back. */
    reason: (key: string) => string;
    /** Why a copy that may still be replaced is not taken off, where a record's status keeps it. */
    kept?: string;
    /** That the copy filed may not be of what the record now says. It holds nothing back. */
    stale?: string;
  };
  /** The alert for a refused press, or null before one: `failed` when its re-read came to nothing. */
  alert: (error: unknown, failed: boolean) => string | null;
  /** Says a write's outcome, and on a 204 that the document is out of reach. */
  say: (outcome: string, answered: unknown) => void;
  send: SignedCopyWrite<{ id: string; file: File; version: number }>;
  remove: SignedCopyWrite<{ id: string; version: number }>;
  load: () => Promise<Blob>;
  /** The record's last read failed: a moved version is not said to be on the page. */
  unread: boolean;
  /** It is being read: what the page shows of a moved version is not known yet. */
  rereading: boolean;
  /** The copy would not open: the record is behind. */
  onRefused: () => void;
  /** The card's place on its page's grid, where no column of its own gives it one. */
  className?: string;
}

interface SignedCopyDialogProps extends Pick<
  SignedCopyCardProps,
  'alert' | 'copy' | 'record' | 'rereading' | 'say' | 'unread' | 'words'
> {
  open: boolean;
  onClose: () => void;
  /** The write landed. */
  onDone: () => void;
}

interface RefusedPress {
  error: unknown;
  record: SignedCopyRecord;
}

/** A refused filing: the file it sent too, and the copy the record held as it was pressed. */
interface RefusedFiling extends RefusedPress {
  file: File;
  was: string | null;
}

/** File the signed paper, or another in the place of the one there: one call, and one dialog. */
const FileSignedCopyDialog = ({
  open,
  onClose,
  record,
  copy,
  words,
  alert,
  say,
  send,
  unread,
  rereading,
  onDone,
}: SignedCopyDialogProps & Pick<SignedCopyCardProps, 'send'>): JSX.Element => {
  const t = useT();
  const [file, setFile] = useState<File | null>(null);
  const [wrongType, setWrongType] = useState(false);
  const title = t(copy === null ? `${P}.add` : `${P}.replace`);
  const [failure, setFailure, stillThere] = useRefusedPress<RefusedFiling>(
    open,
    { act: title, of: record.number },
    ({ error }) => alert(error, false),
    () => setFile(file),
  );
  // The picker keeps its own list, and starts it from the file held here each time it is drawn. So the file
  // goes as the dialog closes, never as it opens: a picker made anew then takes away the focus it was given.
  const [picker, setPicker] = useState(0);
  useEffect(() => {
    if (open) return;
    setWrongType(false);
    // A moved version sends the reader to the page and back here: the file they chose waits.
    if (!asksAgain(failure)) setFile(null);
  }, [open]);
  // Each filing links a file of its own, so another one of the size that was sent is the one that was
  // sent. Its name does not tell: the server decodes it on the way.
  const landed =
    failure !== null &&
    mayHaveLanded(failure) &&
    copy !== null &&
    copy.fileId !== failure.was &&
    copy.size === failure.file.size;
  useClosedWhenActGone(open, landed ? null : failure, record, 'signedCopy', words.moved, onClose);
  useClosedWhenLanded(open, landed, t(`${P}.saved`), t(`${P}.unconfirmed`), () => {
    onDone();
    onClose();
  });
  const waits = landed || awaitsReread(failure?.error, failure?.record, record, rereading);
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
      const answered = await send.mutateAsync({ id: record.id, file, version: record.version });
      say(t(`${P}.saved`), answered);
      onDone();
      // Opened again meanwhile, the dialog is for another file.
      if (stillThere()) onClose();
    } catch (error) {
      setFailure({ error, record, file, was: copy?.fileId ?? null });
    }
  };

  const replaces = copy !== null;
  return (
    <AdministrationDialogFrame
      open={open}
      onClose={onClose}
      title={title}
      {...(record.number === null ? {} : { description: record.number })}
      required={required}
      onSave={save}
      busy={send.isPending || waits}
      error={
        waits ? null : alert(refused?.error ?? null, rereadFailed(unread, failure?.record, record))
      }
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

/**
 * A copy already gone, or one its document now keeps, leaves nothing to take off, whatever the record
 * still lists.
 */
const NOTHING_LEFT: ListedActs = { availableActions: [] };

/** Take the signed copy off its document — said first, since it cannot be opened afterwards. */
const RemoveSignedCopyDialog = ({
  open,
  onClose,
  record,
  copy,
  withdrawable,
  words,
  alert,
  say,
  remove,
  unread,
  rereading,
  onDone,
}: SignedCopyDialogProps & Pick<SignedCopyCardProps, 'remove' | 'withdrawable'>): JSX.Element => {
  const t = useT();
  const title = t(`${P}.remove`);
  const [failure, setFailure] = useRefusedPress<RefusedPress>(
    open,
    { act: title, of: record.number },
    ({ error }) => alert(error, false),
  );
  const focus = useOpenerFocus(open);
  const landed = failure !== null && mayHaveLanded(failure) && copy === null;
  useClosedWhenActGone(
    open,
    landed ? null : failure,
    copy === null || !withdrawable ? NOTHING_LEFT : record,
    'signedCopy',
    words.moved,
    onClose,
  );
  useClosedWhenLanded(open, landed, t(`${P}.removed`), t(`${P}.unconfirmed`), () => {
    onDone();
    onClose();
  });
  const waits = landed || awaitsReread(failure?.error, failure?.record, record, rereading);
  const [pressed, press] = usePress();
  const confirm = async (): Promise<void> => {
    setFailure(null);
    try {
      const answered = await remove.mutateAsync({ id: record.id, version: record.version });
      say(t(`${P}.removed`), answered);
      focus.openerLeaves();
      onDone();
      onClose();
    } catch (error) {
      setFailure({ error, record });
    }
  };
  const refusal = waits
    ? null
    : alert(failure?.error ?? null, rereadFailed(unread, failure?.record, record));
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      {...(copy === null ? {} : { description: isolatedLabel(copy.fileName) })}
      footer={
        <>
          {/* Focus lands on the way out, never on the removal itself. */}
          <Button variant="secondary" autoFocus onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="danger"
            loading={pressed || remove.isPending || waits}
            onClick={() => void press(confirm)}
          >
            {t('common.remove')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {refusal !== null && (
          <p
            role="alert"
            data-administration-refusal=""
            className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300"
          >
            {refusal}
          </p>
        )}
        <p className="text-sm text-slate-600 dark:text-slate-300">{words.removeBody}</p>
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

export const SignedCopyCard = ({
  of,
  record,
  copy,
  shown,
  withdrawable,
  words,
  alert,
  say,
  send,
  remove,
  load,
  unread,
  rereading,
  onRefused,
  className,
}: SignedCopyCardProps): JSX.Element | null => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [acting, setActing] = useState<'file' | 'remove' | null>(null);
  /** The file on show, by its id: one filed later never opens by itself. */
  const [viewing, setViewing] = useState<string | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const filed = copy !== null;
  /** Whether the record will hold a copy once the last write is read, null once it has been. */
  const awaited = useRef<boolean | null>(null);
  useEffect(() => {
    if (awaited.current === null || acting !== null) return;
    signedCopyFocus(document.activeElement, document.body, cardRef.current)?.focus();
    if (awaited.current === filed) awaited.current = null;
  }, [acting, filed]);

  // An order cancelled before its first copy has no card, but a filing already open on it stays: the
  // press it refuses closes it, saying why.
  if (!shown && acting === null) return null;

  const act = actOf(record, 'signedCopy');
  const why = act?.reason == null ? undefined : words.reason(act.reason);
  const state = paperState(copy?.scanStatus ?? null);
  const size = (bytes: number): string => {
    const { unit, size: figure } = paperSize(bytes, locale);
    return t(`${FILES}.size.${unit}`, { size: figure });
  };
  const dialog = {
    record,
    copy,
    words,
    alert,
    say,
    unread,
    rereading,
  };
  /** Closes the act answered, and never another opened while its answer was out. */
  const close = (answered: 'file' | 'remove') => (): void =>
    setActing((now) => (now === answered ? null : now));

  return (
    <Card {...(className === undefined ? {} : { className })}>
      {/* The card's own box, which the shared `Card` takes no ref for: where a write looks for the
          button that files. */}
      <div ref={cardRef} className={WRAPS_HEADER} {...{ [`data-${of}-signed-copy`]: '' }}>
        <CardHeader
          title={words.title}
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
                    {withdrawable && (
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
                    )}
                  </>
                )}
              </div>
            </div>
          )}
          {copy !== null && words.stale !== undefined && (
            <p
              role="note"
              data-signed-copy-stale=""
              className="mt-2 text-xs text-amber-700 dark:text-amber-400"
            >
              {words.stale}
            </p>
          )}
          {copy !== null && act?.enabled === true && !withdrawable && words.kept !== undefined && (
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400" data-signed-copy-kept="">
              {words.kept}
            </p>
          )}
          {why !== undefined && (
            <p data-act-reason="" className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              {why}
            </p>
          )}
        </CardBody>
      </div>

      {/* Mounted whatever the record now lists: a re-read never takes an open dialog away on its own,
          and a refused press closes it, saying why. */}
      <FileSignedCopyDialog
        {...dialog}
        send={send}
        open={acting === 'file'}
        onClose={close('file')}
        onDone={() => (awaited.current = true)}
      />
      <RemoveSignedCopyDialog
        {...dialog}
        remove={remove}
        withdrawable={withdrawable}
        open={acting === 'remove'}
        onClose={close('remove')}
        onDone={() => (awaited.current = false)}
      />
      <ModuleFileViewer
        file={
          copy !== null && viewing === copy.fileId
            ? { ...copy, id: copy.fileId, label: words.title }
            : null
        }
        load={load}
        title={t(`${P}.open`)}
        newTab={t(`${FILES}.openNewTab`)}
        refusal={(error) => fileRefusalWords(error, locale, t)}
        onRefused={onRefused}
        onClose={() => setViewing(null)}
      />
    </Card>
  );
};

// ── Of an RFQ ───────────────────────────────────────────────────────────────

export const RfqSignedCopy = ({
  rfq,
  unread,
  rereading,
  onRefused,
}: Pick<SignedCopyCardProps, 'onRefused' | 'rereading' | 'unread'> & {
  rfq: AdministrationRfqDetailDto;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const send = useFileRfqSignedCopy();
  const remove = useRemoveRfqSignedCopy();
  return (
    <SignedCopyCard
      of="rfq"
      record={rfq}
      copy={rfq.awardSignedCopy}
      shown={RFQ_TAKES_SIGNED_COPY[rfq.status]}
      withdrawable
      words={{
        title: t(`${P}.title`),
        removeBody: t(`${P}.removeBody`),
        moved: t(`${R}.refusals.moved`),
        reason: (key) => t(`${R}.reasons.${key}`),
      }}
      alert={(error, failed) =>
        notSaved(error)
          ? t(`${P}.notSaved`)
          : rfqAlert(error === null ? null : { error, rfq }, failed, locale, t)
      }
      say={(outcome, answered) => sayRfqOutcome(t, outcome, answered)}
      send={send}
      remove={remove}
      load={() => fetchRfqSignedCopy(rfq.id)}
      unread={unread}
      rereading={rereading}
      onRefused={onRefused}
    />
  );
};

// ── Of a purchase order (P4.W4) ─────────────────────────────────────────────

export const PurchaseOrderSignedCopy = ({
  order,
  unread,
  rereading,
  onRefused,
}: Pick<SignedCopyCardProps, 'onRefused' | 'rereading' | 'unread'> & {
  order: AdministrationPurchaseOrderDetailDto;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const send = useFilePurchaseOrderSignedCopy();
  const remove = useRemovePurchaseOrderSignedCopy();
  return (
    <SignedCopyCard
      of="order"
      record={order}
      copy={order.signedCopy}
      shown={showsSignedCopy(order)}
      withdrawable={PO_SIGNED_COPY_WITHDRAWABLE[order.status]}
      words={{
        title: t(`${ORDER}.signedCopy.title`),
        removeBody: t(`${ORDER}.signedCopy.removeBody`),
        moved: t(`${ORDER}.refusals.moved`),
        reason: (key) => t(`${ORDER}.reasons.${key}`),
        kept: t(`${ORDER}.signedCopy.kept`),
      }}
      alert={(error, failed) =>
        alertOf(error, t(`${ORDER}.refusals.${failed ? 'staleUnread' : 'stale'}`), (refused) =>
          notSaved(refused) ? t(`${P}.notSaved`) : orderRefusalAlert(refused, locale, t),
        )
      }
      say={(outcome, answered) => sayPurchaseOrderOutcome(t, outcome, answered)}
      send={send}
      remove={remove}
      load={() => fetchPurchaseOrderSignedCopy(order.id)}
      unread={unread}
      rereading={rereading}
      onRefused={onRefused}
    />
  );
};
