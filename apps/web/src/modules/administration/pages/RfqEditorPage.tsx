// An RFQ draft's editor (P3 plan §9.4): what the quotations are asked for, by when, which lines of the
// purchase requests they cover, and who is invited. Written after the module's purchase-request
// editor, with its form rules: Save stays enabled and names what is missing, a refusal is said above
// the form and beside what it names, and a stale save rebases the form on the RFQ as it now is.
//
// IT EDITS ONLY: a draft is created from the queue «بانتظار الشراء», which opens it here. A draft may
// be saved with no subject, time, supplier or line — the issue asks for them — so the only value a
// save needs is each source's quantity.
//
// A LINE EXISTS THROUGH ITS SOURCES: no item is picked here. Lines come from the purchase requests
// (`SourcingLinesDialog`), a line's quantity is the sum of its sources', and the last source removed
// takes the line with it.
//
// THE RESPONSE TIME IS TYPED ON CAIRO'S CLOCK, whatever clock the browser keeps. A half-typed box
// reads as an empty one, which would clear the stored time in silence, so the box itself is asked
// before a save, and its words go once it is whole or empty. A time already past is advice: a draft
// may keep it, and only the issue refuses it.
//
// WHAT IT SENDS: what changed, the lines and the suppliers whole once any of them did, and the
// version. An answer with no body (204) says the RFQ is now out of the reader's reach: the save is
// told with that, and the reader goes to the department's home, since the record would be refused.
// One press sends one save, and one answered after the reader left says what became of it, taken or
// refused, and takes them nowhere (`editor-save.ts`).
//
// WHO MAY EDIT: the record's `availableActions` says. Where `edit` is not listed enabled — issued
// meanwhile, or out of the reader's reach — no form is drawn, and the page says why.
//
// THE MOST AN RFQ TAKES, a hundred sources and twenty suppliers, is held at each pick. A stale
// save's merge may still pass it, since each side added within it: the list then says by how many,
// and Save sends nothing until they are taken off.
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { type AdministrationRfqDetailDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useCan } from '../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { Badge } from '../../../shared/ui/Badge';
import { Button } from '../../../shared/ui/Button';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { Field, Form, FormActions, Input, Textarea } from '../../../shared/ui/form';
import { CloseIcon, PlusIcon, TrashIcon } from '../../../shared/ui/icons';
import { MissingFieldsBanner, useRequiredFields } from '../../../shared/ui/required-fields';
import { EmptyState } from '../../../shared/ui/states/EmptyState';
import { ErrorState } from '../../../shared/ui/states/ErrorState';
import { LoadingState } from '../../../shared/ui/states/LoadingState';
import { formatNumber, localized } from '../../../shared/lib/format';
import { useRereadRfq, useRfq, useUpdateRfq } from '../api/rfqs-queries';
import { isolatedLabel } from '../components/PurchaseRequestAttachments';
import { rfqNamed, sayRfqOutcome } from '../components/RfqActionDialogs';
import { SourcingLinesDialog } from '../components/SourcingLinesDialog';
import { SupplierPicker, type PickedSupplier } from '../components/SupplierPicker';
import { sayLateRefusal, useEditorSave } from '../components/editor-save';
import { qtyOk } from '../lib/purchase-request-form';
import { actOf } from '../lib/purchase-request-view';
import {
  MAX_SOURCES,
  MAX_SUPPLIERS,
  RFQ_NOTES_MAX,
  RFQ_SUBJECT_MAX,
  addQueueLines,
  dueHalfTyped,
  isPast,
  lineTotal,
  overMost,
  overStillToBuy,
  rebaseRfqAfterStale,
  refusalStands,
  rfqChanges,
  rfqFormFrom,
  sentRfq,
  sourceCount,
  withNotes,
  withQty,
  withSupplier,
  withoutLine,
  withoutSource,
  withoutSupplier,
  type QueuePick,
  type RfqForm,
  type RfqLineForm,
  type RfqSourceForm,
  type SentRfq,
} from '../lib/rfq-form';
import { rfqUnnumberedKey } from '../lib/rfq-view';
import {
  isStaleRefusal,
  maybeStored,
  rfqRefusalAlert,
  rfqRefusalAt,
  rfqRefusalWords,
  type RfqRefusalPlace,
} from '../lib/refusals';

const P = 'administration.rfqs';
const REQUEST = 'administration.purchaseRequests';
const REGISTER = '/administration/rfqs';

const REFUSED = 'text-xs text-red-600 dark:text-red-400';
/** A list past the most an RFQ takes: the full list's sentence, in the refusals' red. */
const OVER = 'text-sm text-red-600 focus:outline-none dark:text-red-400';

/** The form, over the draft it edits. */
const EditorForm = ({ opened }: { opened: AdministrationRfqDetailDto }): JSX.Element => {
  const t = useT();
  const can = useCan();
  const navigate = useNavigate();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  // The RFQ the next Save is judged against: the one the page opened, or the one a stale save
  // re-read. A re-read underneath with no refusal (a realtime signal) leaves the typing alone.
  const [base, setBase] = useState(opened);
  const [form, setForm] = useState<RfqForm>(() => rfqFormFrom(opened));
  const [failure, setFailure] = useState<unknown>(null);
  /** A stale save's re-read failed: the form still stands on the RFQ it was opened on. */
  const [rereadFailed, setRereadFailed] = useState(false);
  const [rereading, setRereading] = useState(false);
  /** What the refused save sent: its refusal names a line, a source or a supplier by index. */
  const [sent, setSent] = useState<SentRfq>(() => ({ lines: [], suppliers: [] }));
  const [halfTyped, setHalfTyped] = useState(false);
  const [picking, setPicking] = useState(false);
  const added = useRef(0);
  const alertRef = useRef<HTMLDivElement | null>(null);
  const dueRef = useRef<HTMLInputElement | null>(null);
  const fullRef = useRef<HTMLParagraphElement | null>(null);
  /** What says a list is past the most an RFQ takes: a Save stopped for it sends the focus there. */
  const sourcesOverRef = useRef<HTMLParagraphElement | null>(null);
  const suppliersOverRef = useRef<HTMLParagraphElement | null>(null);
  /** The last pick filled the list of the invited, which takes the picker's box away. */
  const filled = useRef(false);
  const update = useUpdateRfq();
  const reread = useRereadRfq();
  const { once, stillHere } = useEditorSave();

  const recordPath = `${REGISTER}/${base.id}`;

  // Save is pressed at the form's foot, below up to a hundred sources: each new refusal is brought
  // into view, as the missing-fields banner does for its own.
  useEffect(() => {
    if (failure !== null) alertRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [failure]);

  // The pick that fills the list takes the box it was made in away: the sentence that says so, in
  // the box's place, takes the focus, which would otherwise fall to the page's top.
  const suppliersFull = form.suppliers.length >= MAX_SUPPLIERS;
  useEffect(() => {
    if (suppliersFull && filled.current) fullRef.current?.focus();
    filled.current = false;
  }, [suppliersFull]);

  const set = <K extends keyof RfqForm>(key: K, value: RfqForm[K]): void =>
    setForm((prev) => ({ ...prev, [key]: value }));
  const setLines = (change: (lines: readonly RfqLineForm[]) => RfqLineForm[]): void =>
    setForm((prev) => ({ ...prev, lines: change(prev.lines) }));
  const addPicks = (picks: readonly QueuePick[]): void =>
    set(
      'lines',
      addQueueLines(form.lines, picks, () => {
        added.current += 1;
        return `new-${added.current}`;
      }),
    );
  const invite = (supplier: PickedSupplier): void => {
    const suppliers = withSupplier(form.suppliers, supplier);
    filled.current = suppliers.length >= MAX_SUPPLIERS;
    set('suppliers', suppliers);
  };

  const clearHalfTyped = (box: HTMLInputElement): void => {
    if (!dueHalfTyped(box)) setHalfTyped(false);
  };

  const sourceNumber = (source: RfqSourceForm): string => source.purchaseRequestNumber ?? '—';
  const sourceLabel = (key: 'sourceQty' | 'removeSource', n: string, source: RfqSourceForm) =>
    t(`${P}.editor.${key}`, { n, number: isolatedLabel(sourceNumber(source)) });

  const required = useRequiredFields(
    form.lines.flatMap((line, index) =>
      line.sources.map((source) => ({
        key: `qty-${source.prLineId}`,
        label: sourceLabel('sourceQty', formatNumber(index + 1, locale), source),
        ok: qtyOk(source.qty),
      })),
    ),
  );

  // What the reader has answered since the save is said no more, and once all of it is, neither is the
  // alert: only the next save can say whether that was enough.
  const stands = refusalStands(sent, form);
  const refused = rfqRefusalWords(failure);
  const words = refused.filter(({ place }) => place === null || stands(place));
  const answered = refused.length > 0 && words.length === 0;
  const wordAt = (place: RfqRefusalPlace): string | undefined => {
    const key = rfqRefusalAt(words, place);
    return key === undefined ? undefined : t(key);
  };
  /** The words beside a line, one of its sources, or that source's quantity. */
  const lineWord = (key: string, prLineId?: string, where?: { qty: true }): string | undefined => {
    const line = sent.lines.findIndex((one) => one.key === key);
    if (line === -1) return undefined;
    if (prLineId === undefined) return wordAt({ line });
    const source = sent.lines[line]?.sources.findIndex((one) => one.prLineId === prLineId) ?? -1;
    return source === -1 ? undefined : wordAt({ line, source, ...where });
  };
  const supplierWord = (supplierId: string): string | undefined => {
    const index = sent.suppliers.findIndex((supplier) => supplier.supplierId === supplierId);
    const key = index === -1 ? undefined : rfqRefusalAt(words, { supplier: index });
    const refused = sent.suppliers[index];
    return key === undefined || refused === undefined
      ? undefined
      : t(key, { name: isolatedLabel(localized(refused.name, locale)) });
  };
  // A stale save says the form was rebased only once it was; a re-read that failed says that.
  const alert =
    failure === null || answered
      ? null
      : isStaleRefusal(failure)
        ? t(rereadFailed ? `${P}.editor.staleUnread` : `${P}.editor.stale`)
        : rfqRefusalAlert(failure, locale, t, { shown: () => true });

  // Someone saved the RFQ since it was opened: lay the reader's own changes over it as it now is, so
  // the next Save carries its version and never undoes the other save. The boxes stay open while the
  // save and the re-read are out, so the form merged is the one held when the answer comes, not the
  // one the press sent. A re-read that fails leaves the form as it stands, and the alert offers it
  // again.
  const rebase = async (judged: AdministrationRfqDetailDto): Promise<void> => {
    setRereading(true);
    const fresh = await reread(judged.id).catch(() => null);
    if (!stillHere()) return;
    setRereading(false);
    setRereadFailed(fresh === null);
    if (fresh === null) return;
    setBase(fresh);
    setForm((current) => rebaseRfqAfterStale(judged, current, fresh).form);
  };

  /**
   * Why a save was refused: said on the page, or once the reader left it as any late refusal is. It names
   * then what it sent, as the record's dialogs do, for no card is left to say it beside.
   */
  const refuse = (error: unknown): false => {
    if (stillHere()) setFailure(error);
    else {
      sayLateRefusal(t, error, {
        act: t(`${P}.editor.editTitle`),
        of: rfqNamed(base),
        words: rfqRefusalAlert(error, locale, t, {
          supplierName: (index) => {
            const supplier = form.suppliers[index];
            return supplier && isolatedLabel(localized(supplier.name, locale));
          },
          itemName: (index) => {
            const line = form.lines[index];
            return line && isolatedLabel(localized(line.itemName, locale));
          },
          requestNumber: (index, at) => {
            const number = form.lines[index]?.sources[at]?.purchaseRequestNumber ?? null;
            return number === null ? undefined : isolatedLabel(number);
          },
        }),
        // What the page said of the save before this one, as it was pressed.
        unanswered: maybeStored(failure),
      });
    }
    return false;
  };

  const over = overMost(form);
  const save = async (): Promise<void> => {
    // The box reads '' while any part of it is blank, with no change to hear of: it is asked itself.
    if (dueRef.current !== null && dueHalfTyped(dueRef.current)) {
      setHalfTyped(true);
      dueRef.current.focus();
      return;
    }
    setHalfTyped(false);
    if (over.sources > 0 || over.suppliers > 0) {
      (over.sources > 0 ? sourcesOverRef : suppliersOverRef).current?.focus();
      return;
    }
    await once(async () => {
      setFailure(null);
      setRereadFailed(false);
      setSent(sentRfq(form));
      try {
        const answered = await update.mutateAsync({
          id: base.id,
          body: { ...rfqChanges(form, base), version: base.version },
        });
        sayRfqOutcome(t, t(`${P}.updated`), answered);
        if (stillHere()) navigate(answered === undefined ? '/administration' : recordPath);
        return true;
      } catch (error) {
        // The stale sentence is said once the re-read has answered, rebased or not.
        if (isStaleRefusal(error) && stillHere()) await rebase(base);
        return refuse(error);
      }
    });
  };

  const full = sourceCount(form.lines) >= MAX_SOURCES;
  const supplierRefusals = form.suppliers.flatMap((supplier) => {
    const word = supplierWord(supplier.supplierId);
    return word === undefined ? [] : [{ id: supplier.supplierId, word }];
  });

  const sourceRow = (line: RfqLineForm, n: string, source: RfqSourceForm): JSX.Element => {
    const refusal = lineWord(line.key, source.prLineId);
    const typed = source.qty.trim() !== '';
    const unit = line.unitName === null ? '' : localized(line.unitName, locale);
    // What the queue said of a source picked here; nothing the record holds says it of a stored one.
    const hint =
      source.stillToBuy !== null
        ? t(`${P}.editor.stillToBuy`, {
            qty: formatNumber(source.stillToBuy, locale),
            unit,
          }).trim()
        : unit === ''
          ? undefined
          : t(`${REQUEST}.editor.qtyHint`, { unit });
    return (
      <li
        key={source.prLineId}
        data-rfq-source={source.prLineId}
        className="flex flex-wrap items-start gap-x-3 gap-y-1.5"
      >
        {/* Left to right inside a holder that keeps the page's side, above the box it is of. */}
        <span className="basis-full whitespace-nowrap font-mono text-xs text-slate-600 lg:w-40 lg:basis-auto lg:pt-2.5 dark:text-slate-300">
          <span dir="ltr">{sourceNumber(source)}</span>
        </span>
        <Field
          className="min-w-0 flex-1 sm:max-w-xs"
          missing={required.isMissing(`qty-${source.prLineId}`)}
          hint={hint}
          error={
            typed && !qtyOk(source.qty)
              ? t(`${REQUEST}.errors.wholeQty`)
              : overStillToBuy(source)
                ? t(`${P}.refusals.qtyTooLarge`)
                : lineWord(line.key, source.prLineId, { qty: true })
          }
        >
          <Input
            rule="integer"
            dir="ltr"
            aria-label={sourceLabel('sourceQty', n, source)}
            value={source.qty}
            onChange={(e) => {
              const qty = e.target.value;
              setLines((lines) => withQty(lines, line.key, source.prLineId, qty));
            }}
          />
        </Field>
        <Button
          size="icon"
          variant="ghost"
          className="shrink-0"
          aria-label={sourceLabel('removeSource', n, source)}
          title={sourceLabel('removeSource', n, source)}
          onClick={() => setLines((lines) => withoutSource(lines, line.key, source.prLineId))}
        >
          <TrashIcon className="h-4 w-4" />
        </Button>
        {refusal !== undefined && <p className={`basis-full ${REFUSED}`}>{refusal}</p>}
      </li>
    );
  };

  const lineCard = (line: RfqLineForm, index: number): JSX.Element => {
    const n = formatNumber(index + 1, locale);
    const refusal = lineWord(line.key);
    const total = lineTotal(line);
    return (
      <li
        key={line.key}
        data-rfq-line={line.key}
        className="space-y-3 rounded-lg border border-slate-200 p-3 dark:border-slate-800"
      >
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              {t(`${REQUEST}.editor.line`, { n })}
            </span>
            <Button
              size="icon"
              variant="ghost"
              aria-label={t(`${REQUEST}.editor.removeLine`, { n })}
              title={t(`${REQUEST}.editor.removeLine`, { n })}
              onClick={() => setLines((lines) => withoutLine(lines, line.key))}
            >
              <TrashIcon className="h-4 w-4" />
            </Button>
          </div>
          {refusal !== undefined && <p className={REFUSED}>{refusal}</p>}
          <p className="flex flex-wrap items-center gap-1.5 text-sm text-slate-800 dark:text-slate-100">
            <span>{localized(line.itemName, locale)}</span>
            <span
              dir="ltr"
              className="whitespace-nowrap font-mono text-xs text-slate-500 dark:text-slate-400"
            >
              {line.itemCode}
            </span>
            {line.stockTracked === false && (
              <Badge size="sm">{t('administration.items.picker.nonStock')}</Badge>
            )}
          </p>
          <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
            <span>
              {t(`${P}.lines.unit`)}:{' '}
              {line.unitName === null ? '—' : localized(line.unitName, locale)}
            </span>
            <span className="whitespace-nowrap tabular-nums">
              {t(`${P}.editor.totalQty`)}: {total === null ? '—' : formatNumber(total, locale)}
            </span>
          </p>
        </div>
        <ul className="space-y-3">{line.sources.map((source) => sourceRow(line, n, source))}</ul>
        <Field label={t(`${P}.lines.notes`)}>
          <Input
            dir="auto"
            aria-label={t(`${REQUEST}.editor.lineNotes`, { n })}
            maxLength={RFQ_NOTES_MAX}
            value={line.notes}
            onChange={(e) => {
              const notes = e.target.value;
              setLines((lines) => withNotes(lines, line.key, notes));
            }}
          />
        </Field>
      </li>
    );
  };

  return (
    <PageContainer>
      <PageHeader
        title={t(`${P}.editor.editTitle`)}
        breadcrumbs={[
          { label: t('administration.module.title'), to: '/administration' },
          { label: t('administration.nav.rfqs'), to: REGISTER },
          { label: base.number ?? t(rfqUnnumberedKey(base.status)) },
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
            {/* The shared error panel's retry: the RFQ read again, and the form rebased. */}
            {rereadFailed && (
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
          <CardHeader title={t(`${P}.sections.request`)} />
          <CardBody className="space-y-4">
            <Field label={t(`${P}.fields.subject`)} htmlFor="rfq-subject">
              <Input
                id="rfq-subject"
                dir="auto"
                maxLength={RFQ_SUBJECT_MAX}
                value={form.subject}
                onChange={(e) => set('subject', e.target.value)}
              />
            </Field>
            <Field
              label={t(`${P}.fields.responseDueAt`)}
              htmlFor="rfq-response-due"
              hint={t(`${P}.editor.cairoTime`)}
              warning={
                isPast(form.responseDueAt, Date.now()) ? t(`${P}.editor.pastDue`) : undefined
              }
              error={halfTyped ? t(`${P}.editor.halfTyped`) : undefined}
            >
              <Input
                ref={dueRef}
                id="rfq-response-due"
                type="datetime-local"
                dir="ltr"
                // A width cap, never `w-auto`, as the request's date box writes it.
                className="sm:max-w-xs"
                value={form.responseDueAt}
                onChange={(e) => {
                  setHalfTyped(false);
                  set('responseDueAt', e.target.value);
                }}
                // Emptying a half-typed box changes no value, so no change is heard of either: its
                // words go once the box itself says it is no longer half typed.
                onKeyUp={(e) => clearHalfTyped(e.currentTarget)}
                onBlur={(e) => clearHalfTyped(e.currentTarget)}
              />
            </Field>
            <Field label={t(`${P}.fields.notes`)} htmlFor="rfq-notes">
              <Textarea
                id="rfq-notes"
                dir="auto"
                rows={2}
                maxLength={RFQ_NOTES_MAX}
                value={form.notes}
                onChange={(e) => set('notes', e.target.value)}
              />
            </Field>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title={t(`${P}.sections.lines`)} />
          <CardBody className="space-y-3">
            {form.lines.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {t(`${P}.editor.noLines`)}
              </p>
            ) : (
              <ol className="space-y-3">{form.lines.map(lineCard)}</ol>
            )}
            {over.sources > 0 && (
              <p ref={sourcesOverRef} tabIndex={-1} className={OVER}>
                {t(`${P}.editor.sourcesOver`, { over: formatNumber(over.sources, locale) })}
              </p>
            )}
            {can('administrationPurchaseRequest.view') ? (
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<PlusIcon className="h-4 w-4" />}
                  disabled={full}
                  onClick={() => setPicking(true)}
                >
                  {t(`${P}.editor.addLines`)}
                </Button>
                {full && over.sources === 0 && (
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    {t(`${P}.sourcesFull`)}
                  </p>
                )}
              </div>
            ) : (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {t(`${P}.editor.addNoAccess`)}
              </p>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title={t(`${P}.sections.suppliers`)} />
          <CardBody className="space-y-3">
            {form.suppliers.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">{t(`${P}.noSuppliers`)}</p>
            ) : (
              <ul className="flex flex-wrap gap-2" aria-label={t(`${P}.sections.suppliers`)}>
                {form.suppliers.map((supplier) => {
                  const name = localized(supplier.name, locale);
                  const refused = supplierRefusals.some((one) => one.id === supplier.supplierId);
                  return (
                    <li
                      key={supplier.supplierId}
                      data-rfq-supplier={supplier.supplierId}
                      className={`inline-flex min-w-0 items-center gap-1.5 rounded-lg border py-1 pe-1 ps-2.5 text-sm ${
                        refused
                          ? 'border-red-300 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200'
                          : 'border-brand-200 bg-brand-50 text-brand-800 dark:border-brand-900 dark:bg-brand-950/40 dark:text-brand-200'
                      }`}
                    >
                      <span dir="auto">{name}</span>
                      <span dir="ltr" className="whitespace-nowrap font-mono text-xs">
                        {supplier.code}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          set('suppliers', withoutSupplier(form.suppliers, supplier.supplierId))
                        }
                        aria-label={`${t('common.remove')} — ${name}`}
                        title={t('common.remove')}
                        className="rounded-md p-1 text-brand-700 hover:bg-brand-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 dark:text-brand-300 dark:hover:bg-brand-900/60"
                      >
                        <CloseIcon className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            {supplierRefusals.map(({ id, word }) => (
              <p key={id} className={REFUSED}>
                {word}
              </p>
            ))}
            {over.suppliers > 0 ? (
              <p ref={suppliersOverRef} tabIndex={-1} className={OVER}>
                {t(`${P}.editor.suppliersOver`, { over: formatNumber(over.suppliers, locale) })}
              </p>
            ) : suppliersFull ? (
              <p
                ref={fullRef}
                tabIndex={-1}
                className="text-sm text-slate-500 focus:outline-none dark:text-slate-400"
              >
                {t(`${P}.suppliers.full`)}
              </p>
            ) : (
              <SupplierPicker
                invited={form.suppliers.map((supplier) => supplier.supplierId)}
                onPick={invite}
              />
            )}
          </CardBody>
        </Card>

        <FormActions>
          <Button variant="ghost" onClick={() => navigate(recordPath)}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" loading={update.isPending || rereading}>
            {t('common.save')}
          </Button>
        </FormActions>
      </Form>

      {/* Beside the form, never inside it: its own confirm would save the RFQ. */}
      <SourcingLinesDialog
        open={picking}
        onClose={() => setPicking(false)}
        rfqId={base.id}
        lines={form.lines}
        onAdd={addPicks}
      />
    </PageContainer>
  );
};

/** The edit route: the RFQ read, and the form only while its `edit` is enabled. */
const EditRoute = ({ id }: { id: string }): JSX.Element => {
  const t = useT();
  const { data: rfq, isPending, error, refetch } = useRfq(id);

  if (isPending) {
    return (
      <PageContainer>
        <LoadingState />
      </PageContainer>
    );
  }
  // The error panel only while no RFQ is held: a background re-read that fails keeps the form and
  // what was typed on it.
  if (rfq === undefined) {
    return (
      <PageContainer>
        <ErrorState error={error} onRetry={() => void refetch()} />
      </PageContainer>
    );
  }
  // The form keeps the RFQ it opened on: a re-read takes the typing over only through a stale save's
  // rebase, and one that ends the draft's edit takes the form away.
  const edit = actOf(rfq, 'edit');
  if (edit?.enabled === true) return <EditorForm opened={rfq} />;
  // Fails closed: no form for an RFQ the server does not offer this reader to edit.
  return (
    <PageContainer>
      <EmptyState
        title={t(`${P}.editor.notEditable`)}
        {...(edit?.reason === null || edit?.reason === undefined
          ? {}
          : { description: t(`${P}.reasons.${edit.reason}`) })}
        action={
          <Link
            to={`${REGISTER}/${rfq.id}`}
            className="text-sm font-medium text-brand-700 underline dark:text-brand-300"
          >
            {rfq.number ?? t(rfqUnnumberedKey(rfq.status))}
          </Link>
        }
      />
    </PageContainer>
  );
};

export const RfqEditorPage = (): JSX.Element => {
  const { id = '' } = useParams<{ id: string }>();
  return <EditRoute key={id} id={id} />;
};
