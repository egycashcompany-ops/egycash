// What the suppliers answered an RFQ with, «عروض الأسعار» (P3 plan §4, §9.4; P3.W2): one row for each
// quotation in the server's order, with what its paper says, its file and its scan state. Written after
// a purchase request's files (`PurchaseRequestAttachments.tsx`). The record mounts it once the RFQ is
// issued, and hands it the read of the list, whose failure the page's own alert says.
//
// THE ACTS COME FROM EACH QUOTATION, as an RFQ's come from the record: the server lists what may be
// done now, enabled or with its reason, so nothing here asks a status or a key. The edit is a page; the
// file's replacement and the withdrawal are dialogs on the row, handed the row as it now is, so a press
// after a re-read carries the version the quotation now has. A dialog lives with its row, so what was
// typed for one supplier never meets another's.
//
// A QUOTATION IS NEVER DELETED: a withdrawn one keeps its figures and its place in the list, with who
// withdrew it and why. It says nothing of its validity, since nothing asks any more.
//
// THE FOCUS STAYS IN THE ROW. A withdrawal takes away the button it was pressed from, and so may a file's
// replacement, once the list is read again: a focus left nowhere then goes to the supplier's name, which is
// always there, as the signed copy's goes to its own button (`SignedCopyCard.tsx`).
//
// A file archived or deleted cannot be replaced (P3 plan §4.3). A disabled button's reason is a
// tooltip, which neither a phone nor a keyboard shows, so the row says it, and what can be done.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ADMINISTRATION_QUOTATION_ACTIONS,
  type AdministrationQuotationAction,
  type AdministrationQuotationActionReason,
  type AdministrationQuotationDto,
  type AdministrationRfqDetailDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useDirectoryProfile } from '../../../platform/directory';
import { hasError } from '../../../shared/lib/errors';
import { formatDate, formatMoney, formatNumber, localized } from '../../../shared/lib/format';
import { Badge, StatusBadge } from '../../../shared/ui/Badge';
import { Button } from '../../../shared/ui/Button';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { Field, Textarea } from '../../../shared/ui/form';
import { EditIcon, EyeIcon, FileIcon, UndoIcon, UploadIcon } from '../../../shared/ui/icons';
import { useRequiredFields } from '../../../shared/ui/required-fields';
import { ErrorState } from '../../../shared/ui/states/ErrorState';
import { LoadingState } from '../../../shared/ui/states/LoadingState';
import { fetchQuotationFile } from '../api/rfqs-api';
import { useWithdrawQuotation } from '../api/rfqs-queries';
import { REASON_MAX } from '../lib/purchase-request-form';
import { actOf, formatYmd, nameOf } from '../lib/purchase-request-view';
import { isStaleRefusal, readRefused } from '../lib/refusals';
import { QUOTATION_STATUS_TONE, quotationCounts } from '../lib/rfq-view';
import { paperSize, paperState } from '../lib/supplier-view';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
import { ModuleFileViewer, ScanChip, fileRefusalWords } from './ModuleFileViewer';
import { isolatedLabel } from './PurchaseRequestAttachments';
import {
  ReplaceQuotationFileDialog,
  quotationAlert,
  quotationNamed,
  type QuotationDialogProps,
  type RefusedQuotationPress,
} from './ReplaceQuotationFileDialog';
import { sayRfqOutcome } from './RfqActionDialogs';
import {
  awaitsReread,
  rereadFailed,
  sayGoneOrDone,
  useClosedWhenActGone,
  useRefusedPress,
} from './act-dialogs';

const R = 'administration.rfqs';
const P = 'administration.rfqs.quotations';

const FILE_UNAVAILABLE = 'administration.rfqs.quotations.reasons.fileUnavailable';
/** Why a listed act is disabled, by the server's reason. */
const REASON_WORDS: Readonly<Record<string, string | undefined>> = {
  outOfReach: `${R}.reasons.outOfReach`,
  fileUnavailable: FILE_UNAVAILABLE,
} satisfies Record<AdministrationQuotationActionReason, string>;

const ACT_ICONS: Readonly<Record<AdministrationQuotationAction, typeof EditIcon>> = {
  edit: EditIcon,
  replaceFile: UploadIcon,
  withdraw: UndoIcon,
};

// ── The file (P3 plan §4.3) ─────────────────────────────────────────────────

/** A quotation's paper, large: opened from its row, and from its editor. */
export const QuotationFileViewer = ({
  open,
  quotation,
  onRefused,
  onClose,
}: {
  open: boolean;
  quotation: AdministrationQuotationDto;
  /** The server would not open it: the list is behind. */
  onRefused: () => void;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const supplier = localized(quotation.supplier.name, locale);
  const file = quotation.quotationFile;
  return (
    <ModuleFileViewer
      file={open ? { ...file, id: file.fileId, label: supplier } : null}
      load={() => fetchQuotationFile(quotation.rfqId, quotation.id)}
      title={t(`${P}.acts.openFile`)}
      description={isolatedLabel(supplier)}
      newTab={t('administration.purchaseRequests.attachments.openNewTab')}
      refusal={(error) => fileRefusalWords(error, locale, t)}
      onRefused={onRefused}
      onClose={onClose}
    />
  );
};

// ── The withdrawal (P3 plan §4.4) ───────────────────────────────────────────

/** Its reason is always asked, whatever the RFQ's status: the server refuses one without it. */
export const WithdrawQuotationDialog = ({
  open,
  onClose,
  quotation,
  issued,
  unread,
  rereading,
  onWithdrawn,
}: QuotationDialogProps & {
  /** Bidding is still open, so the supplier may be recorded again. */
  issued: boolean;
  /** The withdrawal landed. */
  onWithdrawn: () => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const withdraw = useWithdrawQuotation();
  const [reason, setReason] = useState('');
  const title = t(`${P}.acts.withdraw`);
  const supplier = isolatedLabel(localized(quotation.supplier.name, locale));
  const [failure, setFailure] = useRefusedPress<RefusedQuotationPress>(
    open,
    { act: title, of: quotationNamed(quotation, locale) },
    (refused) => quotationAlert(refused, false, locale, t),
    () => setReason(reason),
  );
  useEffect(() => {
    if (open) return;
    // A moved version sends the reader to the page and back here: what they typed waits for them.
    if (!isStaleRefusal(failure?.error)) setReason('');
  }, [open]);
  const required = useRequiredFields(
    [{ key: 'reason', label: t(`${P}.fields.withdrawReason`), ok: reason.trim() !== '' }],
    open,
  );
  useClosedWhenActGone(
    open,
    failure,
    quotation,
    'withdraw',
    t(`${P}.refusals.moved`),
    onClose,
    sayGoneOrDone,
  );
  const waits = awaitsReread(failure?.error, failure?.quotation, quotation, rereading);

  const save = async (): Promise<void> => {
    setFailure(null);
    try {
      const answered = await withdraw.mutateAsync({
        rfqId: quotation.rfqId,
        quotationId: quotation.id,
        body: { version: quotation.version, reason: reason.trim() },
      });
      sayRfqOutcome(t, t(`${R}.outcomes.quotationWithdrawn`), answered);
      onWithdrawn();
      onClose();
    } catch (error) {
      setFailure({ error, quotation });
    }
  };

  return (
    <AdministrationDialogFrame
      open={open}
      onClose={onClose}
      title={title}
      description={supplier}
      required={required}
      onSave={save}
      busy={withdraw.isPending || waits}
      error={
        waits
          ? null
          : quotationAlert(failure, rereadFailed(unread, failure?.quotation, quotation), locale, t)
      }
      saveLabel={t(`${P}.acts.withdraw`)}
      saveVariant="danger"
      dismissLabel={t('common.close')}
    >
      <p className="text-sm text-slate-600 dark:text-slate-300">{t(`${P}.withdraw.body`)}</p>
      {issued && (
        <p className="text-sm text-slate-600 dark:text-slate-300">{t(`${P}.withdraw.again`)}</p>
      )}
      <Field
        label={t(`${P}.fields.withdrawReason`)}
        required
        missing={required.isMissing('reason')}
      >
        <Textarea
          dir="auto"
          rows={3}
          maxLength={REASON_MAX}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </Field>
    </AdministrationDialogFrame>
  );
};

// ── One quotation ───────────────────────────────────────────────────────────

/** A fact and its name on a line of several. */
const Said = ({ label, children }: { label: string; children: ReactNode }): JSX.Element => (
  <span>
    <span className="text-slate-500 dark:text-slate-400">{label}:</span> {children}
  </span>
);

const QuotationRow = ({
  rfqId,
  issued,
  quotation,
  unread,
  rereading,
  onRefused,
}: {
  rfqId: string;
  issued: boolean;
  quotation: AdministrationQuotationDto;
  unread: boolean;
  rereading: boolean;
  /** The file would not open: the list is behind. */
  onRefused: () => void;
}): JSX.Element => {
  const t = useT();
  const navigate = useNavigate();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [acting, setActing] = useState<Exclude<AdministrationQuotationAction, 'edit'> | null>(null);
  /** Closes the dialog of the act answered, and never the other opened while its answer was out. */
  const close = (answered: typeof acting) => (): void =>
    setActing((now) => (now === answered ? null : now));
  const [viewing, setViewing] = useState(false);
  const receivedBy = nameOf(useDirectoryProfile(quotation.receivedByUserId).data);
  const withdrawnBy = nameOf(useDirectoryProfile(quotation.withdrawnByUserId).data);
  const supplier = localized(quotation.supplier.name, locale);
  const file = quotation.quotationFile;
  const { unit, size } = paperSize(file.size, locale);
  const state = paperState(file.scanStatus);
  const withdrawn = quotation.status === 'withdrawn';
  const irreplaceable = actOf(quotation, 'replaceFile')?.reason === 'fileUnavailable';
  const nameRef = useRef<HTMLSpanElement | null>(null);
  /** The version this row's last write moved, until the list shows a later one; null when it does. */
  const wrote = useRef<number | null>(null);
  useEffect(() => {
    if (wrote.current === null || acting !== null) return;
    const { activeElement, body } = document;
    if (activeElement === null || activeElement === body) nameRef.current?.focus();
    if (quotation.version !== wrote.current) wrote.current = null;
  }, [acting, quotation.version]);
  const onWritten = (): void => {
    wrote.current = quotation.version;
  };

  const actButton = (key: AdministrationQuotationAction): JSX.Element | null => {
    const act = actOf(quotation, key);
    if (act === undefined) return null;
    const Icon = ACT_ICONS[key];
    const word = t(`${P}.acts.${key}`);
    const why = act.reason === null ? undefined : REASON_WORDS[act.reason];
    return (
      <Button
        key={key}
        size="icon"
        variant="ghost"
        disabled={!act.enabled}
        aria-label={`${word} — ${supplier}`}
        title={act.enabled || why === undefined ? word : t(why)}
        data-quotation-act={key}
        onClick={() =>
          key === 'edit'
            ? navigate(`/administration/rfqs/${rfqId}/quotations/${quotation.id}/edit`)
            : setActing(key)
        }
      >
        <Icon className="h-4 w-4" />
      </Button>
    );
  };
  const acts = ADMINISTRATION_QUOTATION_ACTIONS.map(actButton).filter((one) => one !== null);

  return (
    <li
      className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:gap-3"
      data-quotation={quotation.id}
    >
      <div className="min-w-0 flex-1 space-y-1.5 text-sm text-slate-800 dark:text-slate-100">
        {/* The name in its own direction, on a line that keeps the page's side. */}
        <div className="flex items-center gap-2">
          <span
            ref={nameRef}
            tabIndex={-1}
            dir="auto"
            className="min-w-0 truncate font-medium"
            title={supplier}
          >
            {supplier}
          </span>
          <span className="shrink-0">
            <StatusBadge
              tone={QUOTATION_STATUS_TONE[quotation.status]}
              label={t(`${P}.status.${quotation.status}`)}
            />
          </span>
        </div>
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
          <span dir="ltr" className="whitespace-nowrap font-mono">
            {quotation.supplier.code}
          </span>
          {quotation.supplierQuoteRef !== null && (
            <Said label={t(`${P}.fields.reference`)}>
              <span dir="auto" className="break-all">
                {quotation.supplierQuoteRef}
              </span>
            </Said>
          )}
          <Said label={t(`${P}.fields.receivedAt`)}>
            {formatDate(quotation.receivedAt, locale)}
          </Said>
          {receivedBy !== null && (
            <Said label={t(`${P}.fields.receivedBy`)}>
              <span dir="auto">{receivedBy}</span>
            </Said>
          )}
        </p>
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <Said label={t(`${P}.fields.total`)}>
            <span className="whitespace-nowrap font-medium tabular-nums">
              {formatMoney(quotation.total, quotation.currency, locale)}
            </span>
          </Said>
          <Said label={t(`${P}.fields.validUntil`)}>
            <span className="whitespace-nowrap">{formatYmd(quotation.validUntil, locale)}</span>
          </Said>
          {quotation.expired && !withdrawn && (
            <Badge size="sm" tone="warning">
              {t(`${R}.comparison.marks.expired`)}
            </Badge>
          )}
        </p>
        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <FileIcon className="h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500" />
          {/* The file's name cuts itself at its own end, an Arabic one at its left, so its beginning and
              its size show. */}
          <span dir="auto" className="min-w-0 truncate" title={file.fileName}>
            {file.fileName}
          </span>
          <span className="shrink-0">
            {t(`administration.purchaseRequests.attachments.size.${unit}`, { size })}
          </span>
          {state.chip !== null && (
            <span className="shrink-0 whitespace-nowrap">
              <ScanChip scanStatus={file.scanStatus} />
            </span>
          )}
          {state.opens && (
            <Button
              size="icon"
              variant="ghost"
              className="shrink-0"
              aria-label={`${t(`${P}.acts.openFile`)} — ${supplier}`}
              title={t(`${P}.acts.openFile`)}
              data-quotation-file=""
              onClick={() => setViewing(true)}
            >
              <EyeIcon className="h-4 w-4" />
            </Button>
          )}
        </div>
        {irreplaceable && (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t(FILE_UNAVAILABLE)} {t(`${P}.fileWayOut`)}
          </p>
        )}
        {withdrawn && (
          <div className="space-y-1 text-xs">
            <p className="flex flex-wrap gap-x-4 gap-y-1">
              {quotation.withdrawnAt !== null && (
                <Said label={t(`${P}.fields.withdrawnAt`)}>
                  {formatDate(quotation.withdrawnAt, locale)}
                </Said>
              )}
              {withdrawnBy !== null && (
                <Said label={t(`${P}.fields.withdrawnBy`)}>
                  <span dir="auto">{withdrawnBy}</span>
                </Said>
              )}
            </p>
            {quotation.withdrawReason !== null && (
              <p className="break-words">
                <Said label={t(`${P}.fields.withdrawReason`)}>
                  <span dir="auto">{quotation.withdrawReason}</span>
                </Said>
              </p>
            )}
          </div>
        )}
      </div>
      {acts.length > 0 && <div className="flex shrink-0 items-center gap-1">{acts}</div>}

      <ReplaceQuotationFileDialog
        open={acting === 'replaceFile'}
        onClose={close('replaceFile')}
        quotation={quotation}
        unread={unread}
        rereading={rereading}
        onReplaced={onWritten}
      />
      <WithdrawQuotationDialog
        open={acting === 'withdraw'}
        onClose={close('withdraw')}
        quotation={quotation}
        issued={issued}
        unread={unread}
        rereading={rereading}
        onWithdrawn={onWritten}
      />
      <QuotationFileViewer
        open={viewing}
        quotation={quotation}
        onRefused={onRefused}
        onClose={() => setViewing(false)}
      />
    </li>
  );
};

// ── The card ────────────────────────────────────────────────────────────────

/** The read of the list, as the record holds it for its alert and this card alike. */
export interface QuotationsRead {
  data: readonly AdministrationQuotationDto[] | undefined;
  error: unknown;
  isFetching: boolean;
  refetch: () => Promise<unknown>;
}

export const QuotationsCard = ({
  rfq,
  read,
  className,
}: {
  rfq: Pick<AdministrationRfqDetailDto, 'id' | 'status' | 'availableActions'>;
  read: QuotationsRead;
  className: string;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { data, error, isFetching, refetch } = read;
  // A read that is refused says the list is out of the reader's reach: nothing it held stays.
  const quotations = readRefused(error) ? undefined : data;
  const counts = quotations === undefined ? null : quotationCounts(quotations);

  return (
    <Card className={className}>
      <CardHeader
        title={t(`${P}.title`)}
        {...(counts === null || quotations?.length === 0
          ? {}
          : {
              description: [
                t(`${P}.count`, { count: formatNumber(counts.recorded, locale) }),
                ...(counts.withdrawn === 0
                  ? []
                  : [t(`${P}.countWithdrawn`, { count: formatNumber(counts.withdrawn, locale) })]),
              ].join(' · '),
            })}
      />
      <CardBody>
        {quotations === undefined ? (
          hasError(error) ? (
            <ErrorState error={error} onRetry={() => void refetch()} />
          ) : (
            <LoadingState />
          )
        ) : quotations.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {t(actOf(rfq, 'recordQuotation') === undefined ? `${P}.none` : `${P}.empty`)}
          </p>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {quotations.map((quotation) => (
              <QuotationRow
                key={quotation.id}
                rfqId={rfq.id}
                issued={rfq.status === 'issued'}
                quotation={quotation}
                unread={hasError(error)}
                rereading={isFetching}
                onRefused={() => void refetch()}
              />
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  );
};
