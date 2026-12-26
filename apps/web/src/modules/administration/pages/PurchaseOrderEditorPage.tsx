// A purchase order's editor (P4 plan §7.3, §7.5, §9.4; P4.W2): the buyer writes the order an award
// decided, one order for one supplier. One form for the two routes, a new order and a stored draft,
// written after the quotation's editor with its form rules: Save stays enabled and names what is
// missing, a refusal is said above the form and beside what it names, and a stale save rebases the form
// on the order as it now is.
//
// A NEW ORDER STARTS FROM ITS AWARD. The address names the RFQ and the quotation, as the RFQ's record
// links to it; without the quotation, or with one that has nothing left to order, the page asks which of
// the suppliers the award chose; without the RFQ it says where an order starts.
//
// WHAT IS LEFT TO ORDER MOVES WHILE THE FORM IS OPEN, for it is read again on every signal: the rows are
// marked by the last reading, and no quantity typed is changed. The form is filled once: a new order's
// from the server's own split of what is open, never from a reading that is being replaced; a draft's
// from its saved lines.
//
// A SAVE ASKS FOR LITTLE, FOR A DRAFT HOLDS NOTHING: no line, no warehouse and no date stop it. They are
// asked for at the submission, which is an act on the record; here they are said.
//
// WHAT IS TYPED IS NEVER TAKEN AWAY while the reader is here. The form opens when it may be written, and
// then stays: if the draft is submitted or cancelled meanwhile, and so can no longer be edited, a red box
// says so and the same sentence stands over the disabled Save.
//
// ONE PRESS SENDS ONE SAVE, and one answered after the reader left says what became of it, taken or refused,
// and takes them nowhere (`editor-save.ts`).
//
// A NEW ORDER WHOSE SAVE WAS NOT ANSWERED may be a draft already, which another press would write twice:
// the alert says so, and links to the orders of the RFQ in a tab of their own, so the form waits here. An
// answer with no body (204) says the order is out of the reader's reach, so they go to the department's
// home.
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ADMINISTRATION_QUOTATION_CURRENCY,
  fromMinorUnits,
  type AdministrationPurchaseOrderAwardDto,
  type AdministrationPurchaseOrderAwardOfferDto,
  type AdministrationPurchaseOrderDetailDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useCan } from '../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { formatMoney, formatNumber, localized } from '../../../shared/lib/format';
import { Badge } from '../../../shared/ui/Badge';
import { Button } from '../../../shared/ui/Button';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { Field, Form, FormActions, Input, Select, Textarea } from '../../../shared/ui/form';
import { MoneyInput } from '../../../shared/ui/MoneyInput';
import { MissingFieldsBanner, useRequiredFields } from '../../../shared/ui/required-fields';
import { EmptyState } from '../../../shared/ui/states/EmptyState';
import { LoadingState } from '../../../shared/ui/states/LoadingState';
import {
  useCreatePurchaseOrder,
  usePurchaseOrder,
  usePurchaseOrderAward,
  useRereadPurchaseOrder,
  useUpdatePurchaseOrder,
} from '../api/purchase-orders-queries';
import { Figure } from '../components/DocumentFacts';
import { sayPurchaseOrderOutcome } from '../components/PurchaseOrderActionDialogs';
import {
  PurchaseOrderLineFields,
  type OrderLineWords,
} from '../components/PurchaseOrderLineFields';
import { isolatedLabel } from '../components/PurchaseRequestAttachments';
import { RecordErrorState } from '../components/RecordErrorState';
import { quotationNamed } from '../components/ReplaceQuotationFileDialog';
import { adjustmentWords } from '../components/RfqComparison';
import { WAREHOUSE_PICKER_GRANT, WarehousePicker } from '../components/WarehousePicker';
import { sayLateRefusal, useEditorSave } from '../components/editor-save';
import {
  ORDER_NOTE_MAX,
  leftOut,
  lineOrdered,
  lineOver,
  lineQty,
  linesChanged,
  orderChanges,
  orderCreateBody,
  orderFigures,
  orderFormFrom,
  orderLimits,
  orderRefusalStands,
  rebaseOrderAfterStale,
  sentOrder,
  sourcesOver,
  splitLine,
  storeOfAll,
  withLine,
  withQty,
  withStoreOnAll,
  withoutPart,
  type OrderForm,
  type OrderLineForm,
  type SentOrder,
} from '../lib/purchase-order-form';
import { purchaseOrderUnnumberedKey, stillToOrder } from '../lib/purchase-order-view';
import { actOf, formatYmd } from '../lib/purchase-request-view';
import {
  ADJUSTMENT_DIRECTIONS,
  QUOTATION_NOTES_MAX,
  QUOTATION_TERMS_MAX,
  amountMinor,
  notesRequired,
  signedAdjustment,
  validUntilOk,
  validityPast,
  type AdjustmentDirection,
} from '../lib/quotation-form';
import {
  draftMoved,
  isStaleRefusal,
  maybeStored,
  orderRefusalAlert,
  orderRefusalAt,
  orderRefusalSentence,
  orderRefusalWords,
  type OrderRefusalPlace,
} from '../lib/refusals';

const P = 'administration.purchaseOrders';
const E = 'administration.purchaseOrders.editor';
const R = 'administration.rfqs';
const Q = 'administration.rfqs.quotations';
const REGISTER = '/administration/purchase-orders';
const RFQS = '/administration/rfqs';

const LINK = 'text-sm font-medium text-brand-700 underline dark:text-brand-300';
/** What says that something is over its limit where no box is: a Save stopped for it focuses this. */
const OVER = 'text-sm text-red-600 focus:outline-none dark:text-red-400';
const ALERT =
  'flex flex-col items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 sm:flex-row sm:items-center sm:gap-x-3 dark:bg-red-950/40 dark:text-red-300';

/** What the form's page was last read from and could not be read again, and how to ask once more. */
interface Behind {
  words: string;
  fetching: boolean;
  retry: () => void;
}

/** What the award settled, as text where the form's boxes stand. */
const Settled = ({
  label,
  value,
  code,
}: {
  label: string;
  value?: string;
  code: string | null;
}) => (
  <div className="space-y-1.5">
    <p className="text-sm font-medium text-slate-700 dark:text-slate-200">{label}</p>
    <p className="flex flex-wrap items-center gap-x-2 text-sm text-slate-800 dark:text-slate-100">
      {value !== undefined && <span dir="auto">{value}</span>}
      <span
        dir="ltr"
        className={`whitespace-nowrap font-mono ${
          value === undefined ? '' : 'text-xs text-slate-500 dark:text-slate-400'
        }`}
      >
        {code ?? '—'}
      </span>
    </p>
  </div>
);

/** The award's lines of which nothing may be ordered and nothing is, so the form offers no box. */
const shutLines = (
  form: OrderForm,
  offer: AdministrationPurchaseOrderAwardOfferDto,
): ReadonlySet<string> =>
  new Set(
    offer.lines
      .filter(
        ({ quotationLineId, orderableQty }) =>
          orderableQty === 0 &&
          !form.lines.some((line) => line.quotationLineId === quotationLineId && lineOrdered(line)),
      )
      .map(({ quotationLineId }) => quotationLineId),
  );

const EditorForm = ({
  award,
  offer,
  order,
  behind,
}: {
  award: Pick<AdministrationPurchaseOrderAwardDto, 'rfqId' | 'rfqNumber'>;
  /** The quotation the order buys, and what is left of it, as last read. */
  offer: AdministrationPurchaseOrderAwardOfferDto;
  /** The draft as it was last read; null for a new order. */
  order: AdministrationPurchaseOrderDetailDto | null;
  behind: Behind | null;
}): JSX.Element => {
  const t = useT();
  const can = useCan();
  const navigate = useNavigate();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  // The draft the next Save is judged against: the one the page opened, or the one a stale save re-read.
  // A re-read underneath with no refusal (a realtime signal) leaves the typing alone.
  const [base, setBase] = useState(order);
  const [form, setForm] = useState<OrderForm>(() => orderFormFrom(offer, order));
  const [shut, setShut] = useState(() => shutLines(form, offer));
  const [failure, setFailure] = useState<unknown>(null);
  /** A stale save's re-read failed: the form still stands on the draft it was opened on. */
  const [rereadFailed, setRereadFailed] = useState(false);
  const [rereading, setRereading] = useState(false);
  /** What each save sent whose answer never came: the server may hold it all the same. */
  const [unanswered, setUnanswered] = useState<readonly OrderForm[]>([]);
  /** What the refused save sent: its refusal names a line by its place there. */
  const [sent, setSent] = useState<SentOrder>(() => sentOrder(form, false));
  /** The row whose first box takes the focus: a new part, or where the button just pressed is gone. */
  const [focusRow, setFocusRow] = useState<{ key: string } | null>(null);
  const added = useRef(0);
  const alertRef = useRef<HTMLDivElement | null>(null);
  const linesRef = useRef<HTMLOListElement | null>(null);
  const sourcesOverRef = useRef<HTMLParagraphElement | null>(null);
  const finalRef = useRef<HTMLParagraphElement | null>(null);
  const create = useCreatePurchaseOrder();
  const update = useUpdatePurchaseOrder();
  const reread = useRereadPurchaseOrder();
  const { once, stillHere } = useEditorSave();

  const recordPath = base === null ? `${RFQS}/${award.rfqId}` : `${REGISTER}/${base.id}`;

  // Save is pressed at the form's foot, below up to a hundred lines: each new refusal is brought into
  // view, as the missing-fields banner does for its own.
  useEffect(() => {
    if (failure !== null) alertRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [failure]);
  useEffect(() => {
    if (focusRow === null) return;
    [...(linesRef.current?.children ?? [])]
      .find((row) => row.getAttribute('data-order-line') === focusRow.key)
      ?.querySelector('input')
      ?.focus();
  }, [focusRow]);

  // The draft as it was last known: the page's reading, unless what this form was answered is newer.
  const current = base !== null && order !== null && order.version >= base.version ? order : base;
  const act = current === null ? undefined : actOf(current, 'edit');
  /** Why nothing can be saved now, or null while it can. */
  const whyNot =
    current === null || act?.enabled === true
      ? null
      : act !== undefined && act.reason !== null
        ? t(`${P}.reasons.${act.reason}`)
        : t(`${E}.notEditable`);

  const set = <K extends keyof OrderForm>(key: K, value: OrderForm[K]): void =>
    setForm((prev) => ({ ...prev, [key]: value }));
  const setLines = (press: (lines: readonly OrderLineForm[]) => OrderLineForm[]): void =>
    setForm((prev) => ({ ...prev, lines: press(prev.lines) }));

  // ── What the form makes, and what is missing ──
  const opened = base === null ? null : orderFormFrom(offer, base);
  /** A save sends the lines, so the server judges what they take: of a new order always. */
  const judged = opened === null || linesChanged(form, opened);
  const figures = orderFigures(form, offer);
  const limits = orderLimits(form, offer);
  const over = sourcesOver(form);
  const adjusted = notesRequired(form);
  const money = (amount: number): string =>
    formatMoney(amount, ADMINISTRATION_QUOTATION_CURRENCY, locale);
  const rows = form.lines.flatMap((line, index) => {
    const offered = offer.lines.find((one) => one.quotationLineId === line.quotationLineId);
    return offered === undefined
      ? []
      : [
          {
            line,
            offered,
            n: formatNumber(index + 1, locale),
            total: figures.lineTotals.get(line.key) ?? null,
          },
        ];
  });
  const required = useRequiredFields([
    ...rows.map(({ line, n, total }) => ({
      key: `qty-${line.key}`,
      label: t(`${Q}.lines.box`, { n, label: t(`${P}.lines.qty`) }),
      ok:
        !lineOrdered(line) ||
        ((lineQty(line) ?? 0) > 0 && total !== 'tooLarge' && !(judged && lineOver(line, limits))),
    })),
    {
      key: 'delivery',
      label: t(`${P}.fields.delivery`),
      // A date box takes a year of two digits, or of five, which the server does not.
      ok: form.expectedDeliveryAt === '' || validUntilOk(form.expectedDeliveryAt),
    },
    {
      key: 'adjustment',
      label: t(`${E}.adjustment`),
      ok: typeof signedAdjustment(form) === 'number',
    },
    {
      key: 'adjustmentNote',
      label: t(`${P}.totals.adjustmentNote`),
      ok: !adjusted || form.adjustmentNote.trim() !== '',
    },
    { key: 'tax', label: t(`${E}.tax`), ok: typeof amountMinor(form.tax) === 'number' },
  ]);

  // ── What the last save was refused for ──
  // What the reader has answered since is said no more, and once all of it is, neither is the alert:
  // only the next save can say whether that was enough.
  const stands = orderRefusalStands(sent, form);
  const refused = orderRefusalWords(failure);
  const words = refused.filter(({ place }) => place === null || stands(place));
  const wordAt = (place: OrderRefusalPlace): string | undefined => {
    const word = orderRefusalAt(words, place);
    return word === undefined ? undefined : orderRefusalSentence(word, locale, t);
  };
  const lineWords = (key: string): OrderLineWords => {
    const line = sent.rows.findIndex((row) => row.key === key);
    const said = (place: Omit<OrderRefusalPlace, 'line'>): string | undefined =>
      line === -1 ? undefined : wordAt({ line, ...place });
    return {
      line: said({}),
      qty: said({ part: 'qty' }),
      warehouse: said({ part: 'warehouse' }),
      source: (prLineId, part) => {
        const source = sent.rows[line]?.sources.indexOf(prLineId) ?? -1;
        return source === -1
          ? undefined
          : said({ source, ...(part === undefined ? {} : { part }) });
      },
    };
  };
  /** A new order that may be saved already: the RFQ's orders show it. */
  const lost = base === null && failure !== null && maybeStored(failure);
  const alert = ((): string | null => {
    if (whyNot !== null) return whyNot;
    if (failure === null || (refused.length > 0 && words.length === 0)) return null;
    if (lost) return t(`${E}.recordUnknown`);
    // A stale save says the form was rebased only once it was; a re-read that failed says that.
    if (isStaleRefusal(failure)) return t(rereadFailed ? `${E}.staleUnread` : `${E}.stale`);
    return orderRefusalAlert(failure, locale, t, { shown: () => true });
  })();

  // ── The save ──
  // Someone saved the draft since it was opened: lay the reader's own changes over it as it now is, so
  // the next Save carries its version and never undoes the other save. The boxes stay open while the
  // save and the re-read are out, so the form merged is the one held when the answer comes, not the one
  // the press sent. "Someone" may be this reader, by a save whose answer never came. A re-read that
  // fails leaves the form as it stands, and the alert offers it again.
  const rebase = async (judgedOn: AdministrationPurchaseOrderDetailDto): Promise<void> => {
    setRereading(true);
    const fresh = await reread(judgedOn.id).catch(() => null);
    if (!stillHere()) return;
    setRereading(false);
    setRereadFailed(fresh === null);
    if (fresh === null) return;
    const now = orderFormFrom(offer, fresh);
    setBase(fresh);
    setForm((held) => rebaseOrderAfterStale(orderFormFrom(offer, judgedOn), held, now, unanswered));
    // A line the other save ordered gets its boxes; one with boxes keeps them.
    const none = shutLines(now, offer);
    setShut((held) => new Set([...held].filter((id) => none.has(id))));
    setUnanswered([]);
  };

  const done = (outcome: string, answered: AdministrationPurchaseOrderDetailDto | undefined) => {
    sayPurchaseOrderOutcome(t, t(outcome), answered);
    if (!stillHere()) return;
    navigate(answered === undefined ? '/administration' : `${REGISTER}/${answered.id}`);
  };
  /**
   * Why a save was refused: said on the page, or once the reader left it as any late refusal is. It names
   * then the order, by its award while it has no number, and what it sent (`rows`), as the record's dialogs
   * do: the lines left out are not counted there.
   */
  const refuse = (error: unknown, rows: SentOrder['rows']): false => {
    if (stillHere()) {
      setFailure(error);
      return false;
    }
    const lineAt = (index: number) => {
      const line = form.lines.find(({ key }) => key === rows[index]?.key);
      return offer.lines.find((one) => one.quotationLineId === line?.quotationLineId);
    };
    sayLateRefusal(t, error, {
      act: t(base === null ? `${E}.newTitle` : `${E}.editTitle`),
      of:
        base?.number ??
        quotationNamed({ rfqNumber: award.rfqNumber, supplier: offer.supplier }, locale),
      words: orderRefusalAlert(error, locale, t, {
        itemName: (index) => {
          const line = lineAt(index);
          return line && isolatedLabel(localized(line.itemName, locale));
        },
        requestNumber: (index, at) => {
          const id = rows[index]?.sources[at];
          const source = lineAt(index)?.sources.find(({ prLineId }) => prLineId === id);
          const number = source?.purchaseRequestNumber ?? null;
          return number === null ? undefined : isolatedLabel(number);
        },
      }),
      unknown: base === null ? t(`${E}.recordUnknown`) : undefined,
      unanswered: unanswered.length > 0,
    });
    return false;
  };
  /** The two saves, each answering whether it was taken. */
  const saveNew = async (): Promise<boolean> => {
    const sending = sentOrder(form, true);
    setSent(sending);
    try {
      const body = orderCreateBody(form, { rfqId: award.rfqId, quotationId: offer.quotationId });
      done(`${R}.created`, await create.mutateAsync(body));
      return true;
    } catch (error) {
      return refuse(error, sending.rows);
    }
  };
  const saveStored = async (judgedOn: AdministrationPurchaseOrderDetailDto): Promise<boolean> => {
    const changes = orderChanges(form, orderFormFrom(offer, judgedOn));
    const sending = sentOrder(form, changes.lines !== undefined);
    setSent(sending);
    try {
      const body = { ...changes, version: judgedOn.version };
      done(`${P}.updated`, await update.mutateAsync({ id: judgedOn.id, body }));
      return true;
    } catch (error) {
      if (stillHere()) {
        if (maybeStored(error)) setUnanswered((prev) => [...prev, form]);
        // The stale sentence is said once the re-read has answered, rebased or not.
        if (isStaleRefusal(error)) await rebase(judgedOn);
      }
      return refuse(error, sending.rows);
    }
  };
  const save = async (): Promise<void> => {
    if (whyNot !== null) return;
    if (over > 0) {
      sourcesOverRef.current?.focus();
      return;
    }
    if (typeof figures.final !== 'number') {
      finalRef.current?.focus();
      return;
    }
    await once(() => {
      setFailure(null);
      setRereadFailed(false);
      return base === null ? saveNew() : saveStored(base);
    });
  };
  const saving = create.isPending || update.isPending || rereading;

  const tooLarge = (text: string): string | undefined =>
    amountMinor(text) === 'tooLarge' ? t(`${Q}.errors.amount`) : undefined;
  const quotedAdjustment = adjustmentWords(
    { adjustment: offer.adjustment, currency: ADMINISTRATION_QUOTATION_CURRENCY },
    locale,
    t,
  );
  const finalWord =
    figures.final === 'negative'
      ? t(`${P}.refusals.totalNegative`)
      : figures.final === 'tooLarge'
        ? t(`${Q}.refusals.totalTooLarge`)
        : wordAt({ finalTotal: true });

  return (
    <PageContainer>
      <PageHeader
        title={t(base === null ? `${E}.newTitle` : `${E}.editTitle`)}
        breadcrumbs={[
          { label: t('administration.module.title'), to: '/administration' },
          { label: t('administration.nav.purchaseOrders'), to: REGISTER },
          {
            label:
              base === null
                ? t('administration.purchaseRequests.editor.newCrumb')
                : (base.number ?? t(purchaseOrderUnnumberedKey(base.status))),
          },
        ]}
      />

      <Form onSubmit={required.guard(save)}>
        <MissingFieldsBanner missing={required.missing} attempt={required.attempt} />
        {alert !== null && (
          <div ref={alertRef} role="alert" data-administration-refusal="" className={ALERT}>
            <p className="min-w-0 whitespace-pre-line sm:flex-1">{alert}</p>
            {lost && whyNot === null && (
              <Link
                to={`${REGISTER}?rfqId=${award.rfqId}`}
                target="_blank"
                rel="noreferrer"
                className={LINK}
              >
                {t('administration.nav.purchaseOrders')}
              </Link>
            )}
            {/* The shared error panel's retry: the draft read again, and the form rebased. */}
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
        {behind !== null && !rereadFailed && (
          <div role="alert" data-order-unread="" className={ALERT}>
            <p className="min-w-0 sm:flex-1">{behind.words}</p>
            <Button size="sm" variant="secondary" loading={behind.fetching} onClick={behind.retry}>
              {t('common.retry')}
            </Button>
          </div>
        )}

        <Card>
          <CardHeader title={t(`${P}.sections.order`)} />
          <CardBody className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Settled
                label={t(`${P}.fields.supplier`)}
                value={localized(offer.supplier.name, locale)}
                code={offer.supplier.code}
              />
              <Settled label={t(`${P}.fields.rfq`)} code={award.rfqNumber} />
            </div>
            {offer.expired && (
              <p
                role="note"
                data-order-expired=""
                className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
              >
                {t(`${E}.expired`, { date: formatYmd(offer.validUntil, locale) })}
              </p>
            )}
            {/* Kept once written, for a stored word is still the order's: P4Q-5. */}
            {(offer.expired || form.expiredOfferNote !== '') && (
              <Field
                label={t(`${P}.award.expiredNote`)}
                htmlFor="order-expired-note"
                hint={t(`${E}.expiredHint`)}
              >
                <Textarea
                  id="order-expired-note"
                  dir="auto"
                  rows={2}
                  maxLength={ORDER_NOTE_MAX}
                  value={form.expiredOfferNote}
                  onChange={(e) => set('expiredOfferNote', e.target.value)}
                />
              </Field>
            )}
            <Field
              label={t(`${P}.fields.delivery`)}
              htmlFor="order-delivery"
              missing={required.isMissing('delivery')}
              error={required.isMissing('delivery') ? t(`${E}.dayInvalid`) : undefined}
              hint={t(`${E}.neededToSubmit`)}
              warning={
                validityPast(form.expectedDeliveryAt, new Date())
                  ? t(`${P}.refusals.deliveryPast`)
                  : undefined
              }
            >
              <Input
                id="order-delivery"
                type="date"
                dir="ltr"
                // A width cap, never `w-auto`, as the request's date box writes it.
                className="sm:max-w-xs"
                value={form.expectedDeliveryAt}
                onChange={(e) => set('expectedDeliveryAt', e.target.value)}
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t(`${P}.fields.deliveryTerms`)} htmlFor="order-delivery-terms">
                <Input
                  id="order-delivery-terms"
                  dir="auto"
                  maxLength={QUOTATION_TERMS_MAX}
                  value={form.deliveryTerms}
                  onChange={(e) => set('deliveryTerms', e.target.value)}
                />
              </Field>
              <Field label={t(`${P}.fields.paymentTerms`)} htmlFor="order-payment-terms">
                <Input
                  id="order-payment-terms"
                  dir="auto"
                  maxLength={QUOTATION_TERMS_MAX}
                  value={form.paymentTerms}
                  onChange={(e) => set('paymentTerms', e.target.value)}
                />
              </Field>
            </div>
            <Field label={t(`${P}.fields.notes`)} htmlFor="order-notes">
              <Textarea
                id="order-notes"
                dir="auto"
                rows={2}
                maxLength={QUOTATION_NOTES_MAX}
                value={form.notes}
                onChange={(e) => set('notes', e.target.value)}
              />
            </Field>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title={t(`${P}.sections.lines`)} />
          <CardBody className="space-y-3">
            {/* It holds nothing of its own: a pick is every line's at once, and it shows what they share. */}
            <Field
              label={t(`${E}.oneWarehouse`)}
              hint={can(WAREHOUSE_PICKER_GRANT) ? t(`${E}.oneWarehouseHint`) : undefined}
            >
              <div className="sm:max-w-md" data-order-one-warehouse="">
                <WarehousePicker
                  value={storeOfAll(form.lines)}
                  onChange={(store) => setLines((lines) => withStoreOnAll(lines, store))}
                  searchLabel={t(`${E}.oneWarehouse`)}
                />
              </div>
            </Field>
            <ol ref={linesRef} className="space-y-3">
              {rows.map(({ line, offered, n, total }) => (
                <PurchaseOrderLineFields
                  key={line.key}
                  offered={offered}
                  line={line}
                  n={n}
                  isPart={
                    form.lines.filter((one) => one.quotationLineId === line.quotationLineId)
                      .length > 1
                  }
                  shut={shut.has(line.quotationLineId)}
                  total={total}
                  limits={limits}
                  judged={judged}
                  missing={required.isMissing(`qty-${line.key}`) && lineQty(line) === 0}
                  words={lineWords(line.key)}
                  onQty={(prLineId, qty) =>
                    setLines((lines) => withQty(lines, line.key, prLineId, qty))
                  }
                  onType={(typed) => setLines((lines) => withLine(lines, line.key, typed))}
                  onLeaveOut={() => {
                    setLines((lines) => leftOut(lines, line.key));
                    setFocusRow({ key: line.key });
                  }}
                  onRemove={() => {
                    const next = form.lines.find(
                      (one) => one.quotationLineId === line.quotationLineId && one.key !== line.key,
                    );
                    setLines((lines) => withoutPart(lines, line.key));
                    if (next !== undefined) setFocusRow({ key: next.key });
                  }}
                  onSplit={() => {
                    added.current += 1;
                    const n = added.current;
                    setLines((lines) => splitLine(lines, line.key, n));
                    setFocusRow({ key: `new-${String(n)}` });
                  }}
                />
              ))}
            </ol>
            {over > 0 && (
              <p ref={sourcesOverRef} tabIndex={-1} className={OVER}>
                {t(`${E}.sourcesOver`, { over: formatNumber(over, locale) })}
              </p>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title={t(`${Q}.sections.totals`)} />
          <CardBody className="space-y-4">
            <Figure
              label={t(`${P}.totals.net`)}
              value={typeof figures.net === 'number' ? money(fromMinorUnits(figures.net)) : '—'}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t(`${Q}.totals.direction`)} htmlFor="order-direction">
                <Select
                  id="order-direction"
                  value={form.direction}
                  onChange={(e) => set('direction', e.target.value as AdjustmentDirection)}
                >
                  {ADJUSTMENT_DIRECTIONS.map((direction) => (
                    <option key={direction} value={direction}>
                      {t(`${Q}.totals.${direction}`)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label={t(`${E}.adjustment`)}
                htmlFor="order-adjustment"
                missing={required.isMissing('adjustment')}
                hint={
                  quotedAdjustment === null
                    ? undefined
                    : t(`${E}.adjustmentHint`, { words: quotedAdjustment })
                }
                error={tooLarge(form.adjustment)}
              >
                <MoneyInput
                  id="order-adjustment"
                  value={form.adjustment}
                  onChange={(typed) => set('adjustment', typed)}
                />
              </Field>
            </div>
            {/* Sent with an adjustment alone, so it is asked for with one alone. */}
            {adjusted && (
              <Field
                label={t(`${P}.totals.adjustmentNote`)}
                htmlFor="order-adjustment-note"
                required
                missing={required.isMissing('adjustmentNote')}
                hint={t(`${Q}.fields.notesHint`)}
                error={wordAt({ adjustmentNote: true })}
              >
                <Textarea
                  id="order-adjustment-note"
                  dir="auto"
                  rows={2}
                  maxLength={ORDER_NOTE_MAX}
                  value={form.adjustmentNote}
                  onChange={(e) => set('adjustmentNote', e.target.value)}
                />
              </Field>
            )}
            <Field
              label={t(`${E}.tax`)}
              htmlFor="order-tax"
              required
              missing={required.isMissing('tax')}
              hint={t(`${E}.taxHint`, { amount: money(offer.tax) })}
              error={tooLarge(form.tax)}
              className="sm:max-w-xs"
            >
              <MoneyInput id="order-tax" value={form.tax} onChange={(typed) => set('tax', typed)} />
            </Field>
            <Figure
              label={t(`${P}.totals.final`)}
              value={typeof figures.final === 'number' ? money(fromMinorUnits(figures.final)) : '—'}
            />
            {finalWord !== undefined && (
              <p ref={finalRef} tabIndex={-1} className={OVER} data-order-final="">
                {finalWord}
              </p>
            )}
          </CardBody>
        </Card>

        {whyNot !== null && (
          <p className="text-end text-sm text-red-600 dark:text-red-400" data-order-held="">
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
        {/* Whoever may not cancel a draft is told whom to ask: nothing deletes one. */}
        {current !== null && whyNot === null && actOf(current, 'cancel') === undefined && (
          <p className="text-sm text-slate-500 dark:text-slate-400" data-order-draft-kept="">
            {t(`${E}.draftKept`)}
          </p>
        )}
      </Form>
    </PageContainer>
  );
};

// ── A new order ─────────────────────────────────────────────────────────────

/** The award's suppliers, for a reader who has not said whose order this is. */
const Winners = ({ award }: { award: AdministrationPurchaseOrderAwardDto }): JSX.Element => {
  const t = useT();
  const navigate = useNavigate();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  return (
    <PageContainer>
      <PageHeader
        title={t(`${E}.newTitle`)}
        breadcrumbs={[
          { label: t('administration.module.title'), to: '/administration' },
          { label: t('administration.nav.purchaseOrders'), to: REGISTER },
          { label: t('administration.purchaseRequests.editor.newCrumb') },
        ]}
      />
      <Card>
        <CardHeader title={t(`${E}.winners`)} />
        <CardBody>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {award.offers.map((offer) => {
              const { quotationId, supplier, supplierQuoteRef } = offer;
              const name = localized(supplier.name, locale);
              return (
                <li
                  key={quotationId}
                  data-order-winner={quotationId}
                  className="flex flex-wrap items-center gap-3 py-2"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-slate-800 dark:text-slate-100">
                      <span dir="auto">{name}</span>
                      <span
                        dir="ltr"
                        className="whitespace-nowrap font-mono text-xs font-normal text-slate-500 dark:text-slate-400"
                      >
                        {supplier.code}
                      </span>
                      {offer.expired && (
                        <Badge size="sm" tone="warning">
                          {t(`${E}.quotationExpired`)}
                        </Badge>
                      )}
                    </p>
                    {supplierQuoteRef !== null && (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {t(`${Q}.fields.reference`)}:{' '}
                        <span dir="ltr" className="break-all font-mono">
                          {supplierQuoteRef}
                        </span>
                      </p>
                    )}
                    {!stillToOrder(offer) && (
                      <p className="text-sm text-slate-500 dark:text-slate-400">
                        {t(`${E}.nothingLeft`)}
                      </p>
                    )}
                  </div>
                  {stillToOrder(offer) && (
                    <Button
                      size="sm"
                      variant="secondary"
                      className="shrink-0"
                      aria-label={`${t(`${P}.acts.write`)} — ${name}`}
                      onClick={() =>
                        navigate(`${REGISTER}/new?rfqId=${award.rfqId}&quotationId=${quotationId}`)
                      }
                    >
                      {t(`${P}.acts.write`)}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        </CardBody>
      </Card>
    </PageContainer>
  );
};

/** Nothing to write an order from: what is missing, and the RFQs, for whoever may open them. */
const NoAward = ({ title, to, label }: { title: string; to: string; label: string }) => {
  const can = useCan();
  return (
    <PageContainer>
      <EmptyState
        title={title}
        {...(can('administrationRfq.view')
          ? {
              action: (
                <Link to={to} className={LINK}>
                  {label}
                </Link>
              ),
            }
          : {})}
      />
    </PageContainer>
  );
};

const NewOrder = ({ rfqId, quotationId }: { rfqId: string; quotationId: string }): JSX.Element => {
  const t = useT();
  const { data: award, error, isFetching, refetch } = usePurchaseOrderAward(rfqId, null, true);
  // The form opens on what is left to order, and is then kept with what was typed on it.
  const [kept, setKept] = useState(false);
  if (award === undefined) {
    if (orderRefusalWords(error).some(({ key }) => key === `${E}.notAwarded`)) {
      return (
        <NoAward
          title={t(`${E}.notAwarded`)}
          to={`${RFQS}/${rfqId}`}
          label={t(`${R}.sections.request`)}
        />
      );
    }
    return (
      <PageContainer>
        {error === null ? (
          <LoadingState />
        ) : (
          <RecordErrorState error={error} onRetry={() => void refetch()} />
        )}
      </PageContainer>
    );
  }
  const offer = award.offers.find((one) => one.quotationId === quotationId);
  const opens = offer !== undefined && stillToOrder(offer);
  // An award held from an earlier visit is read again first: the form is filled once, and the tax and
  // the adjustment come with it only while the order would take the whole quotation (P4Q-4).
  if (opens && !kept && isFetching) {
    return (
      <PageContainer>
        <LoadingState />
      </PageContainer>
    );
  }
  if (opens && !kept) setKept(true);
  if (offer === undefined || !(opens || kept)) return <Winners award={award} />;
  return (
    <EditorForm
      award={award}
      offer={offer}
      order={null}
      behind={
        error === null
          ? null
          : {
              words: t(`${E}.leftUnread`),
              fetching: isFetching,
              retry: () => void refetch(),
            }
      }
    />
  );
};

// ── A stored draft ──────────────────────────────────────────────────────────

const StoredOrder = ({ id }: { id: string }): JSX.Element => {
  const t = useT();
  const read = usePurchaseOrder(id);
  const order = read.data;
  const act = order === undefined ? undefined : actOf(order, 'edit');
  // The API finds a draft's award for whoever may edit it, as the record asks for it.
  const asks =
    order !== undefined &&
    order.status === 'draft' &&
    order.rfqId !== null &&
    act?.enabled === true;
  const left = usePurchaseOrderAward(order?.rfqId ?? '', id, asks);
  // Refused, the draft is out of the reader's reach now, or is one no more: the order is asked.
  useEffect(() => {
    if (asks && draftMoved(left.error)) void read.refetch();
  }, [left.error]);
  // The form opens when the edit is first offered, and is then kept with what was typed on it.
  const [kept, setKept] = useState(false);

  if (order === undefined) {
    return (
      <PageContainer>
        {read.error === null ? (
          <LoadingState />
        ) : (
          <RecordErrorState error={read.error} onRetry={() => void read.refetch()} />
        )}
      </PageContainer>
    );
  }
  const offer = left.data?.offers[0];
  // Fails closed: no form for what the server does not offer this reader.
  if (!asks && !kept) {
    return (
      <PageContainer>
        <EmptyState
          title={t(`${E}.notEditable`)}
          {...(act === undefined || act.reason === null
            ? {}
            : { description: t(`${P}.reasons.${act.reason}`) })}
          action={
            <Link to={`${REGISTER}/${order.id}`} className={LINK}>
              {order.number ?? t(purchaseOrderUnnumberedKey(order.status))}
            </Link>
          }
        />
      </PageContainer>
    );
  }
  if (left.data === undefined || offer === undefined) {
    return (
      <PageContainer>
        {left.error === null ? (
          <LoadingState />
        ) : (
          <RecordErrorState error={left.error} onRetry={() => void left.refetch()} />
        )}
      </PageContainer>
    );
  }
  if (!kept) setKept(true);
  const orderUnread = read.error !== null;
  const leftUnread = asks && left.error !== null && !draftMoved(left.error);
  return (
    <EditorForm
      award={left.data}
      offer={offer}
      order={order}
      behind={
        !orderUnread && !leftUnread
          ? null
          : {
              words: t(orderUnread ? `${E}.unread` : `${E}.leftUnread`),
              fetching: read.isFetching || left.isFetching,
              retry: () => {
                if (orderUnread) void read.refetch();
                if (leftUnread) void left.refetch();
              },
            }
      }
    />
  );
};

/** Keyed by what it writes, so nothing typed outlives the order it was typed on. */
export const PurchaseOrderEditorPage = (): JSX.Element => {
  const t = useT();
  const { id } = useParams<{ id?: string }>();
  const [sp] = useSearchParams();
  if (id !== undefined) return <StoredOrder key={id} id={id} />;
  const rfqId = sp.get('rfqId') ?? '';
  const quotationId = sp.get('quotationId') ?? '';
  if (rfqId === '') {
    return (
      <NoAward
        title={t(`${E}.startsFromAward`)}
        to={`${RFQS}?status=awarded`}
        label={t('administration.nav.rfqs')}
      />
    );
  }
  return <NewOrder key={`${rfqId}.${quotationId}`} rfqId={rfqId} quotationId={quotationId} />;
};
