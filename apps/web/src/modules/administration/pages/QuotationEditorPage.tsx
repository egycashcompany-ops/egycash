// A quotation's editor (P3 plan §4, §6.2, §9.4; P3.W2): the buyer copies the supplier's paper — its file,
// its days and terms, what it offers of each line, and its figures. One form for the two routes, a new
// quotation and a stored one, written after the module's RFQ editor with its form rules: Save stays
// enabled and names what is missing, a refusal is said above the form and beside what it names, and a
// stale save rebases the form on the quotation as it now is.
//
// THE FIGURES MUST MAKE THE PAPER'S TOTAL. They are summed as they are typed, by the contracts' own
// function, and the difference is said and never filled in. A press over a difference sends nothing: it
// is the server's own rule, and it keeps a file from being uploaded for nothing.
//
// A NEW QUOTATION'S FILE IS HELD UNTIL SAVE, then uploaded and named by the recording, in one press. It
// is uploaded once: a save refused for something else names the same upload again, until another file is
// picked or the server refuses that one. An upload that failed recorded nothing, and says so; a
// recording whose answer was lost, or was the server's own error, may have been stored, and says that.
//
// ONE PRESS SENDS ONE SAVE, both steps of it, and leaving stops neither: the quotation is recorded once its
// file is up. One answered after the reader left says what became of it, taken or refused, and takes them
// nowhere (`editor-save.ts`).
//
// A STORED ONE'S FILE HAS A ROUTE OF ITS OWN (`ReplaceQuotationFileDialog`), and never its supplier. The
// replacement moves the version, so its answer is what the next save is judged against, and no box
// changes. The dialog sends the version THIS FORM stands on, never a newer one a signal has brought to
// the list: that one would let the next save undo another buyer's edit unseen.
//
// WHAT IS TYPED IS NEVER TAKEN AWAY while the reader is here. The form opens when the server offers the
// act — `recordQuotation` on the RFQ, `edit` on the quotation — and then stays: once the act goes, bidding
// closed or the quotation withdrawn, a red box says so and the same sentence stands over the disabled Save,
// for whoever is typing at the foot of a long form. Nothing scrolls: the page would move under the typing.
//
// No route reads one quotation: it is found in its RFQ's list. An answer with no body (204) says the RFQ
// is now out of the reader's reach, so they go to the department's home.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ADMINISTRATION_QUOTATION_CURRENCY,
  ADMINISTRATION_QUOTATION_FILE_MAX_MB,
  ErrorCodes,
  fromMinorUnits,
  type AdministrationQuotationDto,
  type AdministrationRfqDetailDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatDate, formatMoney, formatNumber, localized } from '../../../shared/lib/format';
import { Button } from '../../../shared/ui/Button';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { FileUpload } from '../../../shared/ui/FileUpload';
import { Field, Form, FormActions, Input, Select, Textarea } from '../../../shared/ui/form';
import { EyeIcon, FileIcon, UploadIcon } from '../../../shared/ui/icons';
import { MoneyInput } from '../../../shared/ui/MoneyInput';
import { MissingFieldsBanner, useRequiredFields } from '../../../shared/ui/required-fields';
import { EmptyState } from '../../../shared/ui/states/EmptyState';
import { LoadingState } from '../../../shared/ui/states/LoadingState';
import {
  useRecordQuotation,
  useRereadQuotation,
  useRfq,
  useRfqQuotations,
  useUpdateQuotation,
  useUploadQuotationFile,
} from '../api/rfqs-queries';
import { Figure } from '../components/DocumentFacts';
import { ScanChip } from '../components/ModuleFileViewer';
import { isolatedLabel } from '../components/PurchaseRequestAttachments';
import { QuotationFileViewer } from '../components/QuotationsCard';
import {
  QuotationLineFields,
  type LineWords,
  type OfferBox,
} from '../components/QuotationLineFields';
import { RecordErrorState } from '../components/RecordErrorState';
import {
  QUOTATION_FILE_ACCEPT,
  ReplaceQuotationFileDialog,
  quotationFileAllowed,
  quotationNamed,
} from '../components/ReplaceQuotationFileDialog';
import { sayRfqOutcome } from '../components/RfqActionDialogs';
import { sayLateRefusal, useEditorSave } from '../components/editor-save';
import { actOf } from '../lib/purchase-request-view';
import {
  ADJUSTMENT_DIRECTIONS,
  QUOTATION_NOTES_MAX,
  QUOTATION_REF_MAX,
  QUOTATION_TERMS_MAX,
  amountMinor,
  leadTimeOk,
  lineOffered,
  notesRequired,
  offeredQtyOk,
  quotationChanges,
  quotationCreateBody,
  quotationFigures,
  quotationFormFrom,
  quotationRefusalStands,
  rebaseQuotationAfterStale,
  sentQuotation,
  signedAdjustment,
  validUntilOk,
  validityPast,
  withOffer,
  type AdjustmentDirection,
  type QuotationFigure,
  type QuotationForm,
  type SentQuotation,
} from '../lib/quotation-form';
import { quotedSuppliers, rfqUnnumberedKey } from '../lib/rfq-view';
import {
  fileMissingKey,
  isStaleRefusal,
  maybeStored,
  quotationRefusalAlert,
  quotationRefusalAt,
  quotationRefusalWords,
  type QuotationRefusalPlace,
} from '../lib/refusals';
import { paperSize, paperState } from '../lib/supplier-view';

const R = 'administration.rfqs';
const P = 'administration.rfqs.quotations';
const REGISTER = '/administration/rfqs';

const LINK = 'text-sm font-medium text-brand-700 underline dark:text-brand-300';

/** A save that came to nothing: what refused it, and the file, when it never got past the upload. */
interface RefusedSave {
  error: unknown;
  upload: File | null;
}

/** What is said of an upload that failed: at the file's place, and above it what the server said of the file. */
const uploadWords = (
  error: unknown,
  locale: Locale,
  t: ReturnType<typeof useT>,
): { place: string; above: string | null } => {
  const missing = fileMissingKey(error);
  return {
    place: t(missing ?? `${P}.uploadFailed`),
    above:
      error instanceof ApiError && !maybeStored(error) && missing === undefined
        ? errorMessage(error, locale)
        : null,
  };
};

const EditorForm = ({
  rfq,
  quotations,
  opened,
}: {
  /** The RFQ and its quotations as they were last read. */
  rfq: AdministrationRfqDetailDto;
  quotations: readonly AdministrationQuotationDto[];
  /** The quotation this form edits, as the page opened it; null for a new one. */
  opened: AdministrationQuotationDto | null;
}): JSX.Element => {
  const t = useT();
  const navigate = useNavigate();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  // The quotation the next Save is judged against: the one the page opened, the one a stale save
  // re-read, or the one its file's replacement answered. A re-read underneath with no refusal (a
  // realtime signal) leaves the typing alone.
  const [base, setBase] = useState(opened);
  const [form, setForm] = useState<QuotationForm>(() => quotationFormFrom(rfq, opened));
  const [failure, setFailure] = useState<RefusedSave | null>(null);
  /** A stale save's re-read failed: the form still stands on the quotation it was opened on. */
  const [rereadFailed, setRereadFailed] = useState(false);
  const [rereading, setRereading] = useState(false);
  /** What each save sent whose answer never came: the server may hold it all the same. */
  const [unanswered, setUnanswered] = useState<readonly QuotationForm[]>([]);
  /** What the refused save sent: its refusal names a line by its place there. */
  const [sent, setSent] = useState<SentQuotation>(() => sentQuotation(form, null, null));
  const [file, setFile] = useState<File | null>(null);
  /** The file already uploaded, and the id the recording names it by. */
  const [uploaded, setUploaded] = useState<{ file: File; fileId: string } | null>(null);
  const [wrongType, setWrongType] = useState(false);
  // The picker keeps its own list: a fresh one after a refused file, so it never lists what will not
  // be sent.
  const [picker, setPicker] = useState(0);
  const [replacing, setReplacing] = useState(false);
  const [viewing, setViewing] = useState(false);
  const alertRef = useRef<HTMLDivElement | null>(null);
  const fileRef = useRef<HTMLDivElement | null>(null);
  /** What says that no line is offered, and what says the difference: a Save stopped for one sends the focus there. */
  const noLineRef = useRef<HTMLParagraphElement | null>(null);
  const differenceRef = useRef<HTMLParagraphElement | null>(null);
  const upload = useUploadQuotationFile();
  const record = useRecordQuotation();
  const update = useUpdateQuotation();
  const reread = useRereadQuotation();
  const { once, stillHere } = useEditorSave();

  const recordPath = `${REGISTER}/${rfq.id}`;

  // Save is pressed at the form's foot: each new refusal is brought into view, or the file's place
  // when it is the one that says it, as the missing-fields banner does for its own.
  useEffect(() => {
    if (failure !== null) {
      (alertRef.current ?? fileRef.current)?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [failure]);

  // The quotation as it was last known: the list's, unless what this form was answered is newer.
  const live = base === null ? undefined : quotations.find((one) => one.id === base.id);
  const current = base !== null && live !== undefined && live.version >= base.version ? live : base;
  const act = current === null ? actOf(rfq, 'recordQuotation') : actOf(current, 'edit');
  /** Why nothing can be saved now, or null while the act is offered. */
  const whyNot =
    act?.enabled === true
      ? null
      : act !== undefined && act.reason !== null
        ? t(`${R}.reasons.${act.reason}`)
        : t(
            current?.status === 'withdrawn'
              ? `${P}.editor.withdrawnMeanwhile`
              : `${P}.editor.closedMeanwhile`,
          );

  const set = <K extends keyof QuotationForm>(key: K, value: QuotationForm[K]): void =>
    setForm((prev) => ({ ...prev, [key]: value }));
  const pick = (files: File[]): void => {
    const picked = files[0] ?? null;
    const wrong = picked !== null && !quotationFileAllowed(picked);
    setWrongType(wrong);
    setFile(wrong ? null : picked);
    if (wrong) setPicker((n) => n + 1);
  };

  // ── What is missing, and what the figures make ──
  const quoted = quotedSuppliers(quotations);
  const taken = base === null && quoted.has(form.supplierId);
  const figures = quotationFigures(form);
  const offered = form.lines.filter(lineOffered).length;
  const adjusted = notesRequired(form);
  const amount = (minor: QuotationFigure): string =>
    typeof minor === 'number'
      ? formatMoney(fromMinorUnits(minor), ADMINISTRATION_QUOTATION_CURRENCY, locale)
      : '—';
  const rows = rfq.lines.flatMap((line, index) => {
    const offer = form.lines.find((one) => one.rfqLineId === line.lineId);
    const n = formatNumber(index + 1, locale);
    const total = figures.lineTotals.get(line.lineId) ?? null;
    return offer === undefined ? [] : [{ line, offer, n, total }];
  });
  const boxKey = (lineId: string, box: OfferBox): string => `${box}-${lineId}`;
  const required = useRequiredFields([
    ...(base === null
      ? [
          { key: 'file', label: t(`${P}.file.label`), ok: file !== null },
          {
            key: 'supplier',
            label: t(`${P}.fields.supplier`),
            ok: form.supplierId !== '' && !taken,
          },
        ]
      : []),
    { key: 'validUntil', label: t(`${P}.fields.validUntil`), ok: validUntilOk(form.validUntil) },
    { key: 'lines', label: t(`${R}.sections.lines`), ok: offered > 0 },
    ...rows.flatMap(({ line, offer, n, total }) => {
      if (!lineOffered(offer)) return [];
      const label = (box: string): string =>
        t(`${P}.lines.box`, { n, label: t(`${P}.lines.${box}`) });
      return [
        {
          key: boxKey(line.lineId, 'qty'),
          label: label('offeredQty'),
          ok: offeredQtyOk(offer.offeredQty, line.qty),
        },
        {
          key: boxKey(line.lineId, 'price'),
          label: label('unitPrice'),
          ok: typeof amountMinor(offer.unitPrice) === 'number' && total !== 'tooLarge',
        },
        {
          key: boxKey(line.lineId, 'leadTime'),
          label: label('leadTimeDays'),
          ok: leadTimeOk(offer.leadTimeDays),
        },
      ];
    }),
    {
      key: 'adjustment',
      label: t(`${P}.totals.adjustment`),
      ok: typeof signedAdjustment(form) === 'number',
    },
    {
      key: 'notes',
      label: t(`${P}.fields.notes`),
      ok: !adjusted || form.notes.trim() !== '',
    },
    { key: 'tax', label: t(`${P}.totals.tax`), ok: typeof amountMinor(form.tax) === 'number' },
    {
      key: 'total',
      label: t(`${P}.totals.total`),
      ok: typeof amountMinor(form.total) === 'number',
    },
  ]);
  // The one thing left to fill in has no box of its own: its sentence takes the focus.
  const onlyLines = required.missing.length === 1 && required.isMissing('lines');
  useEffect(() => {
    if (onlyLines) noLineRef.current?.focus();
  }, [required.attempt]);

  // ── What the last save was refused for ──
  // What the reader has answered since is said no more, and once all of it is, neither is the alert:
  // only the next save can say whether that was enough.
  const refusal = failure === null || failure.upload !== null ? null : failure.error;
  const stands = quotationRefusalStands(sent, form, file);
  const refused = quotationRefusalWords(refusal);
  const words = refused.filter(({ place }) => place === null || stands(place));
  const wordAt = (place: QuotationRefusalPlace): string | undefined => {
    const key = quotationRefusalAt(words, place);
    return key === undefined ? undefined : t(key);
  };
  const lineWords = (lineId: string): LineWords => {
    const line = sent.lineIds.indexOf(lineId);
    const said = (part?: 'qty' | 'price'): string | undefined =>
      line === -1 ? undefined : wordAt(part === undefined ? { line } : { line, part });
    return { line: said(), qty: said('qty'), price: said('price') };
  };
  /** The upload that failed, while its file is still the one chosen. */
  const unsent =
    failure !== null && failure.upload !== null && failure.upload === file
      ? uploadWords(failure.error, locale, t)
      : null;
  const fileWord = wrongType
    ? t('administration.suppliers.papers.wrongType')
    : unsent !== null
      ? unsent.place
      : wordAt({ file: true });
  const lost = base === null && refusal !== null && maybeStored(refusal);
  const alert = ((): string | null => {
    if (whyNot !== null) return whyNot;
    // The file's place says that nothing was recorded; what the server said of it is said here.
    if (unsent !== null) return unsent.above;
    if (refusal === null || (refused.length > 0 && words.length === 0)) return null;
    if (lost) return t(`${P}.recordUnknown`);
    // A stale save says the form was rebased only once it was; a re-read that failed says that.
    if (isStaleRefusal(refusal)) {
      return t(rereadFailed ? `${P}.editor.staleUnread` : `${P}.editor.stale`);
    }
    return quotationRefusalAlert(refusal, locale, t, { shown: () => true });
  })();
  // A recording that may be stored already, or is: the RFQ's quotations show it.
  const showsQuotations =
    whyNot === null &&
    (lost || (refusal instanceof ApiError && refusal.code === ErrorCodes.ADMINISTRATION_DUPLICATE));

  // ── The save ──
  // Someone saved the quotation since it was opened: lay the reader's own changes over it as it now is,
  // so the next Save carries its version and never undoes the other save. The boxes stay open while the
  // save and the re-read are out, so the form merged is the one held when the answer comes, not the one
  // the press sent. "Someone" may be this reader, by a save whose answer never came. A re-read that
  // fails leaves the form as it stands, and the alert offers it again.
  const rebase = async (judged: AdministrationQuotationDto): Promise<void> => {
    setRereading(true);
    const fresh = await reread(rfq.id, judged.id).catch(() => null);
    if (!stillHere()) return;
    setRereading(false);
    setRereadFailed(fresh === null);
    if (fresh === null) return;
    setBase(fresh);
    setForm((now) =>
      rebaseQuotationAfterStale(
        quotationFormFrom(rfq, judged),
        now,
        quotationFormFrom(rfq, fresh),
        unanswered,
      ),
    );
    setUnanswered([]);
  };
  /** Its file's replacement met a newer quotation. One that comes late is said by its own dialog. */
  const staleOn = async (judged: AdministrationQuotationDto, error: unknown): Promise<void> => {
    if (!stillHere()) return;
    await rebase(judged);
    setFailure({ error, upload: null });
  };

  const done = (outcome: string, answered: AdministrationQuotationDto | undefined): void => {
    sayRfqOutcome(t, t(`${R}.outcomes.${outcome}`), answered);
    if (!stillHere()) return;
    navigate(answered === undefined ? '/administration' : recordPath);
  };
  /**
   * Why a save came to nothing: said on the page, or once the reader left it as any late refusal is, by the
   * RFQ and the supplier. A line has the number the form gave it then, and not its place among those judged
   * (`lineIds`).
   */
  const refuse = (refused: RefusedSave, { lineIds }: SentQuotation): false => {
    if (stillHere()) {
      setFailure(refused);
      return false;
    }
    const { error } = refused;
    const act = t(base === null ? `${P}.editor.newTitle` : `${P}.editor.editTitle`);
    const supplier =
      base?.supplier ?? rfq.invitedSuppliers.find((one) => one.supplierId === form.supplierId);
    const of = supplier ? quotationNamed({ rfqNumber: rfq.number, supplier }, locale) : rfq.number;
    if (refused.upload !== null) {
      // The recording waits for its file: nothing was recorded, though the upload itself went unanswered.
      const { place, above } = uploadWords(error, locale, t);
      const words = above === null ? place : `${place} ${above}`;
      sayLateRefusal(t, error, { act, of, words, lost: false });
      return false;
    }
    sayLateRefusal(t, error, {
      act,
      of,
      words: quotationRefusalAlert(error, locale, t, {
        lineNumber: (index) => {
          const at = rfq.lines.findIndex(({ lineId }) => lineId === lineIds[index]);
          return at === -1 ? undefined : at + 1;
        },
      }),
      unknown: base === null ? t(`${P}.recordUnknown`) : undefined,
      unanswered: unanswered.length > 0,
    });
    return false;
  };
  /** The two saves, each answering whether it was taken. */
  const saveNew = async (picked: File): Promise<boolean> => {
    const sending = sentQuotation(form, picked, null);
    setSent(sending);
    let fileId = uploaded?.file === picked ? uploaded.fileId : null;
    if (fileId === null) {
      try {
        fileId = (await upload.mutateAsync({ rfqId: rfq.id, file: picked })).fileId;
        if (stillHere()) setUploaded({ file: picked, fileId });
      } catch (error) {
        return refuse({ error, upload: picked }, sending);
      }
    }
    // The reader may have left since the press: what they saved is recorded all the same.
    try {
      const body = quotationCreateBody(form, fileId);
      done('quotationRecorded', await record.mutateAsync({ rfqId: rfq.id, body }));
      return true;
    } catch (error) {
      // The upload it named is no good to another press: the file is uploaded again.
      const unusable = quotationRefusalWords(error).some(({ place }) => place?.file === true);
      if (unusable && stillHere()) setUploaded(null);
      return refuse({ error, upload: null }, sending);
    }
  };
  const saveStored = async (judged: AdministrationQuotationDto): Promise<boolean> => {
    const changes = quotationChanges(form, quotationFormFrom(rfq, judged));
    const stored = { lines: judged.lines, sent: changes.lines !== undefined };
    const sending = sentQuotation(form, null, stored);
    setSent(sending);
    try {
      const answered = await update.mutateAsync({
        rfqId: rfq.id,
        quotationId: judged.id,
        body: { ...changes, version: judged.version },
      });
      done('quotationSaved', answered);
      return true;
    } catch (error) {
      if (stillHere()) {
        if (maybeStored(error)) setUnanswered((prev) => [...prev, form]);
        // The stale sentence is said once the re-read has answered, rebased or not.
        if (isStaleRefusal(error)) await rebase(judged);
      }
      return refuse({ error, upload: null }, sending);
    }
  };
  const save = async (): Promise<void> => {
    if (whyNot !== null) return;
    if (figures.difference !== 0) {
      differenceRef.current?.focus();
      return;
    }
    await once(async () => {
      setFailure(null);
      setRereadFailed(false);
      if (base !== null) return saveStored(base);
      return file !== null && saveNew(file);
    });
  };
  const saving = upload.isPending || record.isPending || update.isPending || rereading;

  // ── The cards ──
  const fileCard = (stored: AdministrationQuotationDto): ReactNode => {
    const { fileName, size, uploadedAt, scanStatus } = stored.quotationFile;
    const { unit, size: figure } = paperSize(size, locale);
    const replace = actOf(stored, 'replaceFile');
    const why =
      replace === undefined || replace.reason === null
        ? undefined
        : t(
            replace.reason === 'fileUnavailable'
              ? `${P}.reasons.fileUnavailable`
              : `${R}.reasons.${replace.reason}`,
          );
    return (
      <>
        <div className="flex items-start gap-2 text-sm text-slate-800 dark:text-slate-100">
          <FileIcon className="mt-0.5 h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500" />
          <div className="min-w-0 space-y-1">
            <p className="break-all">
              <span dir="ltr">{fileName}</span>
            </p>
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
              <span>
                {t(`administration.purchaseRequests.attachments.size.${unit}`, { size: figure })}
              </span>
              <span>{t(`${P}.file.uploadedOn`, { date: formatDate(uploadedAt, locale) })}</span>
              <ScanChip scanStatus={scanStatus} />
            </p>
          </div>
        </div>
        {replace?.reason === 'fileUnavailable' && (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {why} {t(`${P}.fileWayOut`)}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {paperState(scanStatus).opens && (
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<EyeIcon className="h-4 w-4" />}
              onClick={() => setViewing(true)}
            >
              {t(`${P}.acts.openFile`)}
            </Button>
          )}
          {replace !== undefined && (
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<UploadIcon className="h-4 w-4" />}
              disabled={!replace.enabled}
              {...(why === undefined ? {} : { title: why })}
              onClick={() => setReplacing(true)}
            >
              {t(`${P}.acts.replaceFile`)}
            </Button>
          )}
        </div>
      </>
    );
  };

  const supplierLabel = ({ name, code }: { name: { ar: string; en: string }; code: string }) =>
    `${isolatedLabel(localized(name, locale))} — ${isolatedLabel(code)}`;
  const allQuoted = rfq.invitedSuppliers.every(({ supplierId }) => quoted.has(supplierId));
  const difference = ((): string => {
    if (figures.computed === 'tooLarge') return t(`${P}.refusals.totalTooLarge`);
    if (figures.difference === null) return '';
    if (figures.difference === 0) return t(`${P}.totals.matches`);
    return t(figures.difference > 0 ? `${P}.totals.above` : `${P}.totals.below`, {
      difference: isolatedLabel(amount(Math.abs(figures.difference))),
    });
  })();
  const tooLarge = (text: string): string | undefined =>
    amountMinor(text) === 'tooLarge' ? t(`${P}.errors.amount`) : undefined;

  return (
    <PageContainer>
      <PageHeader
        title={t(base === null ? `${P}.editor.newTitle` : `${P}.editor.editTitle`)}
        breadcrumbs={[
          { label: t('administration.module.title'), to: '/administration' },
          { label: t('administration.nav.rfqs'), to: REGISTER },
          { label: rfq.number ?? t(rfqUnnumberedKey(rfq.status)), to: recordPath },
          {
            label:
              base === null
                ? t('administration.purchaseRequests.editor.newCrumb')
                : localized(base.supplier.name, locale),
          },
        ]}
      />

      <Form onSubmit={required.guard(save)}>
        <MissingFieldsBanner missing={required.missing} attempt={required.attempt} />
        {alert !== null && (
          <div
            ref={alertRef}
            role="alert"
            data-administration-refusal=""
            className="flex flex-col items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 sm:flex-row sm:items-center sm:gap-x-3 dark:bg-red-950/40 dark:text-red-300"
          >
            <p className="min-w-0 sm:flex-1">{alert}</p>
            {showsQuotations && (
              // In a tab of its own, so what is typed waits here.
              <Link to={recordPath} target="_blank" rel="noreferrer" className={LINK}>
                {t(`${P}.title`)}
              </Link>
            )}
            {/* The shared error panel's retry: the quotation read again, and the form rebased. */}
            {rereadFailed && base !== null && (
              <Button
                size="sm"
                variant="secondary"
                loading={rereading}
                onClick={() => void rebase(base)}
              >
                {t('common.retry')}
              </Button>
            )}
          </div>
        )}

        <Card>
          <CardHeader title={t(`${P}.sections.file`)} />
          <CardBody className="space-y-4">
            {current === null ? (
              <div ref={fileRef}>
                <Field
                  label={t(`${P}.file.label`)}
                  hint={t('administration.purchaseRequests.attachments.fileHint')}
                  required
                  missing={required.isMissing('file')}
                  error={fileWord}
                >
                  <FileUpload
                    key={picker}
                    accept={QUOTATION_FILE_ACCEPT}
                    maxSizeMb={ADMINISTRATION_QUOTATION_FILE_MAX_MB}
                    onFiles={pick}
                    disabled={saving}
                  />
                </Field>
              </div>
            ) : (
              fileCard(current)
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title={t(`${P}.sections.details`)} />
          <CardBody className="space-y-4">
            {current === null ? (
              <Field
                label={t(`${P}.fields.supplier`)}
                htmlFor="quotation-supplier"
                required
                missing={required.isMissing('supplier')}
                warning={
                  allQuoted && form.supplierId === '' ? t(`${P}.fields.allQuoted`) : undefined
                }
                error={taken ? t(`${P}.refusals.supplierTaken`) : wordAt({ supplier: true })}
              >
                <Select
                  id="quotation-supplier"
                  value={form.supplierId}
                  onChange={(e) => set('supplierId', e.target.value)}
                >
                  <option value="">{t(`${P}.fields.supplierNone`)}</option>
                  {rfq.invitedSuppliers.map((supplier) => {
                    const has = quoted.has(supplier.supplierId);
                    return (
                      <option key={supplier.supplierId} value={supplier.supplierId} disabled={has}>
                        {has
                          ? t(`${P}.fields.supplierQuoted`, { name: supplierLabel(supplier) })
                          : supplierLabel(supplier)}
                      </option>
                    );
                  })}
                </Select>
              </Field>
            ) : (
              <div className="space-y-1.5">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                  {t(`${P}.fields.supplier`)}
                </p>
                <p className="flex flex-wrap items-center gap-x-2 text-sm text-slate-800 dark:text-slate-100">
                  <span dir="auto">{localized(current.supplier.name, locale)}</span>
                  <span
                    dir="ltr"
                    className="whitespace-nowrap font-mono text-xs text-slate-500 dark:text-slate-400"
                  >
                    {current.supplier.code}
                  </span>
                </p>
              </div>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t(`${P}.fields.reference`)} htmlFor="quotation-reference">
                <Input
                  id="quotation-reference"
                  dir="ltr"
                  maxLength={QUOTATION_REF_MAX}
                  value={form.supplierQuoteRef}
                  onChange={(e) => set('supplierQuoteRef', e.target.value)}
                />
              </Field>
              <Field
                label={t(`${P}.fields.validUntil`)}
                htmlFor="quotation-valid-until"
                required
                missing={required.isMissing('validUntil')}
                warning={
                  validityPast(form.validUntil, new Date()) ? t(`${P}.fields.validPast`) : undefined
                }
              >
                <Input
                  id="quotation-valid-until"
                  type="date"
                  dir="ltr"
                  // A width cap, never `w-auto`, as the request's date box writes it.
                  className="sm:max-w-xs"
                  value={form.validUntil}
                  onChange={(e) => set('validUntil', e.target.value)}
                />
              </Field>
              <Field label={t(`${P}.fields.deliveryTerms`)} htmlFor="quotation-delivery">
                <Input
                  id="quotation-delivery"
                  dir="auto"
                  maxLength={QUOTATION_TERMS_MAX}
                  value={form.deliveryTerms}
                  onChange={(e) => set('deliveryTerms', e.target.value)}
                />
              </Field>
              <Field
                label={t('administration.suppliers.fields.paymentTerms')}
                htmlFor="quotation-payment"
              >
                <Input
                  id="quotation-payment"
                  dir="auto"
                  maxLength={QUOTATION_TERMS_MAX}
                  value={form.paymentTerms}
                  onChange={(e) => set('paymentTerms', e.target.value)}
                />
              </Field>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title={t(`${R}.sections.lines`)} />
          <CardBody className="space-y-3">
            <p role="status" className="text-sm text-slate-500 dark:text-slate-400">
              {t(`${P}.lines.offeredCount`, {
                offered: formatNumber(offered, locale),
                asked: formatNumber(rfq.lines.length, locale),
              })}
            </p>
            {required.isMissing('lines') && (
              <p
                ref={noLineRef}
                tabIndex={-1}
                className="text-sm text-red-600 focus:outline-none dark:text-red-400"
              >
                {t(`${P}.errors.noLine`)}
              </p>
            )}
            <ol className="space-y-3">
              {rows.map(({ line, offer, n, total }) => (
                <QuotationLineFields
                  key={line.lineId}
                  line={line}
                  n={n}
                  offer={offer}
                  total={total}
                  words={lineWords(line.lineId)}
                  isMissing={(box) => required.isMissing(boxKey(line.lineId, box))}
                  onType={(typed) =>
                    setForm((prev) => ({
                      ...prev,
                      lines: withOffer(prev.lines, line.lineId, typed),
                    }))
                  }
                />
              ))}
            </ol>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title={t(`${P}.sections.totals`)} />
          <CardBody className="space-y-4">
            <Figure label={t(`${P}.totals.lines`)} value={amount(figures.linesSum)} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t(`${P}.totals.direction`)} htmlFor="quotation-direction">
                <Select
                  id="quotation-direction"
                  value={form.direction}
                  onChange={(e) => set('direction', e.target.value as AdjustmentDirection)}
                >
                  {ADJUSTMENT_DIRECTIONS.map((direction) => (
                    <option key={direction} value={direction}>
                      {t(`${P}.totals.${direction}`)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label={t(`${P}.totals.adjustment`)}
                htmlFor="quotation-adjustment"
                missing={required.isMissing('adjustment')}
                error={tooLarge(form.adjustment)}
              >
                <MoneyInput
                  id="quotation-adjustment"
                  value={form.adjustment}
                  onChange={(typed) => set('adjustment', typed)}
                />
              </Field>
            </div>
            <Field
              label={t(`${P}.fields.notes`)}
              htmlFor="quotation-notes"
              required={adjusted}
              missing={required.isMissing('notes')}
              hint={adjusted ? t(`${P}.fields.notesHint`) : undefined}
              error={wordAt({ notes: true })}
            >
              <Textarea
                id="quotation-notes"
                dir="auto"
                rows={2}
                maxLength={QUOTATION_NOTES_MAX}
                value={form.notes}
                onChange={(e) => set('notes', e.target.value)}
              />
            </Field>
            <Field
              label={t(`${P}.totals.tax`)}
              htmlFor="quotation-tax"
              required
              missing={required.isMissing('tax')}
              hint={t(`${P}.totals.taxHint`)}
              error={tooLarge(form.tax)}
              className="sm:max-w-xs"
            >
              <MoneyInput
                id="quotation-tax"
                value={form.tax}
                onChange={(typed) => set('tax', typed)}
              />
            </Field>
            <Figure label={t(`${P}.totals.computed`)} value={amount(figures.computed)} />
            <Field
              label={t(`${P}.totals.total`)}
              htmlFor="quotation-total"
              required
              missing={required.isMissing('total')}
              error={tooLarge(form.total) ?? wordAt({ total: true })}
              className="sm:max-w-xs"
            >
              <MoneyInput
                id="quotation-total"
                value={form.total}
                onChange={(typed) => set('total', typed)}
              />
            </Field>
            {/* It says what the save waits for, so it goes once nothing can be saved. */}
            {whyNot === null && (
              <p
                ref={differenceRef}
                role="status"
                tabIndex={-1}
                data-quotation-difference=""
                className={`text-sm focus:outline-none ${
                  figures.difference === 0
                    ? 'text-slate-500 dark:text-slate-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {difference}
              </p>
            )}
          </CardBody>
        </Card>

        {whyNot !== null && (
          <p className="text-end text-sm text-red-600 dark:text-red-400" data-quotation-held="">
            {whyNot}
          </p>
        )}
        <FormActions>
          <Button variant="ghost" onClick={() => navigate(recordPath)}>
            {t('common.cancel')}
          </Button>
          <Button
            type="submit"
            loading={saving}
            disabled={whyNot !== null}
            {...(whyNot === null ? {} : { title: whyNot })}
          >
            {t('common.save')}
          </Button>
        </FormActions>
      </Form>

      {/* Beside the form, never inside it: its own confirm would save the quotation. */}
      {base !== null && current !== null && (
        <>
          <ReplaceQuotationFileDialog
            open={replacing}
            onClose={() => setReplacing(false)}
            quotation={{ ...current, version: base.version }}
            unread={rereadFailed}
            rereading={rereading}
            onReplaced={(answered) => {
              if (!stillHere()) return;
              if (answered === undefined) navigate('/administration');
              else setBase(answered);
            }}
            onStale={(error) => void staleOn(base, error)}
          />
          <QuotationFileViewer
            open={viewing}
            quotation={current}
            onRefused={() => void reread(rfq.id, current.id).catch(() => null)}
            onClose={() => setViewing(false)}
          />
        </>
      )}
    </PageContainer>
  );
};

/** One route: the RFQ and its quotations read, and the form once the server offers the act. */
const EditorRoute = ({
  id,
  quotationId,
}: {
  id: string;
  /** Null for a new quotation. */
  quotationId: string | null;
}): JSX.Element => {
  const t = useT();
  const rfqRead = useRfq(id);
  const listRead = useRfqQuotations(id);
  // The form opens when the act is first offered, and is then kept with what was typed on it.
  const [kept, setKept] = useState(false);
  const rfq = rfqRead.data;
  const quotations = listRead.data;

  if (rfq === undefined || quotations === undefined) {
    // The error panel only while nothing is held: a background re-read that fails keeps the form.
    const failed = [rfqRead, listRead].filter((read) => read.data === undefined && read.error);
    return (
      <PageContainer>
        {failed[0] === undefined ? (
          <LoadingState />
        ) : (
          <RecordErrorState
            error={failed[0].error}
            onRetry={() => failed.forEach((read) => void read.refetch())}
          />
        )}
      </PageContainer>
    );
  }

  const quotation = quotations.find((one) => one.id === quotationId);
  const act =
    quotationId === null ? actOf(rfq, 'recordQuotation') : quotation && actOf(quotation, 'edit');
  const offered = act?.enabled === true;
  if (offered && !kept) setKept(true);
  if ((offered || kept) && (quotationId === null || quotation !== undefined)) {
    return <EditorForm rfq={rfq} quotations={quotations} opened={quotation ?? null} />;
  }
  // Fails closed: no form for what the server does not offer this reader.
  const title =
    quotationId === null
      ? `${P}.editor.notRecordable`
      : quotation === undefined
        ? `${P}.editor.notFound`
        : `${P}.editor.notEditable`;
  return (
    <PageContainer>
      <EmptyState
        title={t(title)}
        {...(act === undefined || act.reason === null
          ? {}
          : { description: t(`${R}.reasons.${act.reason}`) })}
        action={
          <Link to={`${REGISTER}/${rfq.id}`} className={LINK}>
            {rfq.number ?? t(rfqUnnumberedKey(rfq.status))}
          </Link>
        }
      />
    </PageContainer>
  );
};

/** Keyed by both ids, so nothing typed outlives the record it was typed on. */
export const QuotationEditorPage = (): JSX.Element => {
  const { id = '', quotationId = null } = useParams<{ id: string; quotationId?: string }>();
  return <EditorRoute key={`${id}.${quotationId ?? ''}`} id={id} quotationId={quotationId} />;
};
