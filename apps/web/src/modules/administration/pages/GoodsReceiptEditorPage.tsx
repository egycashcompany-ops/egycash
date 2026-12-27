// A goods receipt's editor «إذن استلام» (P5 plan §9.4; P5.W3b): what a supplier brought of an order to a
// store, how much of it was taken in, and why the rest was refused. One form for the two routes, a new
// receipt and a stored draft, written after the opening balance's editor (`OpeningBalanceEditorPage.tsx`)
// with its form rules: Save stays enabled and names what is missing, a refusal is said above the form and
// beside what it names, and a stale save rebases the form on the draft as it now is.
//
// IT STARTS FROM AN ORDER AND A STORE, which its address names and a draft keeps for good, so both are text.
// The lines are what the order still brings to that store, with what the draft holds beside them: none is
// added, none is taken off, and one left empty did not come and is not saved. An order with nothing left for
// the store starts none. Once the form is open no later reading closes it, for goods are at the door.
//
// WHAT IS STILL TO COME is the newest reading's, on a draft too: other receipts of the order may be posted
// while this one is written. A reading that failed says so above, and its older figures hold no save.
//
// WHAT STANDS ABOVE IT WARNS, AND REFUSES NOTHING (`GoodsReceiptNotes.tsx`), but for an order that takes no
// more goods: the server refuses every edit of its drafts, so Save is held, and says why.
//
// A SAVE THAT CHANGES NOTHING IS NOT SENT: an untouched draft goes back to its record, and nothing is said to
// be saved. After a save that no answer came to, one is sent all the same: that one may have landed, and the
// draft hold what was put back here.
//
// WHAT IS TYPED STAYS until a save is taken or the reader leaves, though the draft be posted or cancelled
// elsewhere: a red box says so, with a link to its record, and Save is disabled under a short word of why.
//
// ONE PRESS SENDS ONE SAVE, and one answered after the reader left says what became of it, taken or refused,
// and takes them nowhere (`editor-save.ts`). A NEW RECEIPT WHOSE SAVE WAS NOT ANSWERED may be a draft already,
// which another press would write twice: the alert says so, and links to the order's drafts. An answer with no
// body (204) says the receipt is out of the reader's reach, so they go to the department's home.
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  type AdministrationGoodsReceiptDetailDto,
  type AdministrationReceivableOrderDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { formatNumber, localized } from '../../../shared/lib/format';
import { Button } from '../../../shared/ui/Button';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { Field, Form, FormActions, Input, Textarea } from '../../../shared/ui/form';
import { MissingFieldsBanner, useRequiredFields } from '../../../shared/ui/required-fields';
import { EmptyState } from '../../../shared/ui/states/EmptyState';
import { LoadingState } from '../../../shared/ui/states/LoadingState';
import {
  useCreateGoodsReceipt,
  useGoodsReceipt,
  useReceivable,
  useRereadGoodsReceipt,
  useUpdateGoodsReceipt,
} from '../api/goods-receipts-queries';
import { isolatedLabel } from '../components/DocumentAttachments';
import { Fact } from '../components/DocumentFacts';
import {
  nameOfGoodsReceipt,
  sayGoodsReceiptOutcome,
} from '../components/GoodsReceiptActionDialogs';
import {
  GoodsReceiptLineFields,
  type ReceiptLineWords,
} from '../components/GoodsReceiptLineFields';
import { GoodsReceiptNotes } from '../components/GoodsReceiptNotes';
import { RecordErrorState } from '../components/RecordErrorState';
import {
  DraftAlert,
  DraftShut,
  DraftUnread,
  whyNotEditable,
  type Behind,
} from '../components/StockDraftParts';
import { sayLateRefusal, useEditorSave } from '../components/editor-save';
import {
  DELIVERY_NOTE_MAX,
  rebaseReceipt,
  receiptAsShown,
  receiptCards,
  receiptChanges,
  receiptCreateBody,
  receiptErrors,
  receiptFormFrom,
  receiptRefusalStands,
  receiptRefusalUnanswered,
  sentReceiptLines,
  toComeOf,
  withReceiptLine,
  type ReceiptForm,
  type ShownReceipt,
  type ShownReceiptLine,
} from '../lib/goods-receipt-form';
import { orderTakesNoMore } from '../lib/goods-receipt-view';
import { REQUEST_TEXT_MAX } from '../lib/purchase-request-form';
import { actOf, formatYmd } from '../lib/purchase-request-view';
import { saidText } from '../lib/quotation-form';
import {
  isStaleRefusal,
  maybeStored,
  receiptRefusalAlert,
  receiptRefusalAt,
  receiptRefusalSentence,
  receiptRefusalWords,
  type ReceiptRefusalPlace,
} from '../lib/refusals';
import { stockAdjustmentUnnumberedKey } from '../lib/stock-adjustment-view';

const P = 'administration.goodsReceipts';
const E = 'administration.goodsReceipts.editor';
/** What every stock document says alike is said in the adjustment's words. */
const STOCK = 'administration.stockAdjustments';
const ORDER = 'administration.purchaseOrders';
const REGISTER = '/administration/goods-receipts';
const LINES_DUE = `${REGISTER}/receivable`;

const LINK = 'text-sm font-medium text-brand-700 underline dark:text-brand-300';
const MUTED = 'text-sm text-slate-500 dark:text-slate-400';

/** What a receipt says of its order and its store, whether it is written yet or not. */
type Heading = Pick<
  AdministrationReceivableOrderDto,
  'expectedDeliveryAt' | 'purchaseOrderId' | 'purchaseOrderNumber' | 'supplier' | 'warehouse'
> &
  Pick<AdministrationGoodsReceiptDetailDto, 'mayPost'>;

const EditorForm = ({
  receipt,
  heading,
  group,
  dueUnread,
  behind,
}: {
  /** The draft as it was last read; null for a new receipt. */
  receipt: AdministrationGoodsReceiptDetailDto | null;
  heading: Heading;
  /** What the order still brings to the store, as last read; null where that is nothing at all. */
  group: AdministrationReceivableOrderDto | null;
  /** Its last reading failed, or none was answered yet: its figures may be old, or missing. */
  dueUnread: boolean;
  behind: Behind | null;
}): JSX.Element => {
  const t = useT();
  const navigate = useNavigate();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  // The draft the next Save is judged against: the one the page opened, or the one a stale save re-read.
  // A re-read underneath with no refusal (a realtime signal) leaves the typing alone.
  const [base, setBase] = useState(receipt);
  const [form, setForm] = useState<ReceiptForm>(() => receiptFormFrom(receipt));
  const [failure, setFailure] = useState<unknown>(null);
  /** A stale save's re-read failed: the form still stands on the draft it was opened on. */
  const [rereadFailed, setRereadFailed] = useState(false);
  const [rereading, setRereading] = useState(false);
  /** What each edit sent whose answer never came: the server may hold it all the same. */
  const [unanswered, setUnanswered] = useState<readonly ShownReceipt[]>([]);
  /** The lines of the save that was refused: its refusal names one by its place among them. */
  const [sent, setSent] = useState<readonly ShownReceiptLine[]>([]);
  const alertRef = useRef<HTMLDivElement | null>(null);
  const create = useCreateGoodsReceipt();
  const update = useUpdateGoodsReceipt();
  const reread = useRereadGoodsReceipt();
  const { once, stillHere } = useEditorSave();

  // Save is pressed at the form's foot, below up to a hundred lines: each new refusal is brought into
  // view, as the missing-fields banner does for its own.
  useEffect(() => {
    if (failure !== null) alertRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [failure]);

  // The draft as it was last known: the page's reading, unless what this form was answered is newer.
  const current =
    base !== null && receipt !== null && receipt.version >= base.version ? receipt : base;
  const whyNot = whyNotEditable(current, {
    notEditable: t(`${E}.notEditable`),
    reason: (reason) => t(`${P}.reasons.${reason}`),
    movedOn: (status) => t(`${E}.movedOn`, { status: t(`administration.postingStatus.${status}`) }),
  });
  const orderStatus = current?.purchaseOrderStatus ?? null;
  const ended =
    orderStatus !== null && orderTakesNoMore(orderStatus)
      ? t(`${E}.orderEnded`, { status: t(`${ORDER}.status.${orderStatus}`) })
      : null;
  /** Why Save cannot be pressed, over it. */
  const held = whyNot?.word ?? ended;

  // ── What the form shows ──
  const toCome = toComeOf(group, current);
  const shown = receiptAsShown({ ...form, lines: receiptCards(form, group, base) }, toCome);
  // What the last drawing showed: a stale save merges what stands there when its answer comes.
  const drawn = useRef(shown);
  drawn.current = shown;

  const errors = receiptErrors(shown, { base, toCome, unread: dueUnread });
  const required = useRequiredFields(
    shown.lines.flatMap(({ poLineId }, index) =>
      (['delivered', 'accepted'] as const).map((box) => ({
        key: `${box}-${poLineId}`,
        label: t('administration.rfqs.quotations.lines.box', {
          n: formatNumber(index + 1, locale),
          label: t(`${P}.lines.${box}`),
        }),
        ok: (errors.get(poLineId)?.[box] ?? null) === null,
      })),
    ),
  );

  // ── What the last save was refused for ──
  // What the reader has answered since is said no more, and once all of it is, neither is the alert:
  // only the next save can say whether that was enough.
  const refused = receiptRefusalWords(failure);
  const words = refused.filter(receiptRefusalStands(sent, shown));
  const open = refused.filter(receiptRefusalUnanswered(sent, shown, form));
  /** What was refused of a card, found by the order's line: a card's place is not its place in the body. */
  const wordsOf = (poLineId: string): ReceiptLineWords => {
    const line = sent.findIndex((one) => one.poLineId === poLineId);
    const wordOf = (part: ReceiptRefusalPlace['part']): string | undefined => {
      const word = receiptRefusalAt(words, { line, part });
      return word === undefined ? undefined : receiptRefusalSentence(word, locale, t);
    };
    return { line: wordOf('poLineId'), accepted: wordOf('acceptedQty') ?? wordOf('itemId') };
  };
  /** What a refusal calls a line that was sent: its item, for its number there is not its card's. */
  const itemsOf =
    (lines: readonly ShownReceiptLine[]) =>
    (index: number): string | undefined => {
      const line = lines[index];
      return line === undefined ? undefined : isolatedLabel(localized(line.itemName, locale));
    };
  /** A new receipt that may be saved already: the order's drafts show it. */
  const lost = base === null && failure !== null && maybeStored(failure);
  const alert = ((): string | null => {
    if (whyNot !== null) return whyNot.whole;
    if (failure === null || (refused.length > 0 && open.length === 0)) return null;
    if (lost) return t(`${E}.recordUnknown`);
    // A stale save says the form was rebased only once it was; a re-read that failed says that.
    if (isStaleRefusal(failure)) return t(rereadFailed ? `${E}.staleUnread` : `${E}.stale`);
    // A line's own words are said here too, by its item: its card may be far up a long form.
    return receiptRefusalAlert(failure, locale, t, {
      shown: (place) => receiptRefusalAt(open, place) === undefined,
      itemName: itemsOf(sent),
    });
  })();

  // ── The save ──
  // Someone saved the draft since it was opened: lay the reader's own changes over it as it now is, so
  // the next Save carries its version and never undoes the other save. The boxes stay open while the
  // save and the re-read are out, so the form merged is the one drawn when the answer comes, not the one
  // the press sent. "Someone" may be this reader, by a save whose answer never came. A re-read that
  // fails leaves the form as it stands, and the alert offers it again.
  const rebase = async (judgedOn: AdministrationGoodsReceiptDetailDto): Promise<void> => {
    setRereading(true);
    const fresh = await reread(judgedOn.id).catch(() => null);
    setRereading(false);
    setRereadFailed(fresh === null);
    if (fresh === null) return;
    setBase(fresh);
    const [opened, typed, now] = [receiptFormFrom(judgedOn), drawn.current, receiptFormFrom(fresh)];
    setForm((prev) => rebaseReceipt(opened, typed, now, unanswered, prev));
    setUnanswered([]);
  };

  const done = (
    outcome: string,
    answered: AdministrationGoodsReceiptDetailDto | undefined,
  ): void => {
    sayGoodsReceiptOutcome(t, t(outcome), answered);
    if (!stillHere()) return;
    navigate(answered === undefined ? '/administration' : `${REGISTER}/${answered.id}`);
  };
  /**
   * Why a save was refused: said on the page, or once the reader left it as any late refusal is. It names
   * then the receipt by its order, and the item of a line, for no card is left to say it beside.
   */
  const refuse = (error: unknown, lines: readonly ShownReceiptLine[]): false => {
    if (stillHere()) setFailure(error);
    else {
      sayLateRefusal(t, error, {
        act: t(base === null ? `${E}.newTitle` : `${P}.acts.edit`),
        of: nameOfGoodsReceipt(
          base ?? { number: null, purchaseOrderNumber: heading.purchaseOrderNumber },
        ),
        words: receiptRefusalAlert(error, locale, t, { itemName: itemsOf(lines) }),
        unknown: base === null ? t(`${E}.recordUnknown`) : undefined,
        unanswered: unanswered.length > 0,
      });
    }
    return false;
  };
  /** The two saves, each answering whether it was taken. */
  const saveNew = async (): Promise<boolean> => {
    const lines = sentReceiptLines(shown);
    setSent(lines);
    const { purchaseOrderId, warehouse } = heading;
    const body = receiptCreateBody({ purchaseOrderId, warehouseId: warehouse.warehouseId }, shown);
    try {
      done('administration.rfqs.created', await create.mutateAsync(body));
      return true;
    } catch (error) {
      return refuse(error, lines);
    }
  };
  const saveStored = async (judgedOn: AdministrationGoodsReceiptDetailDto): Promise<boolean> => {
    const changes = receiptChanges(shown, judgedOn);
    if (unanswered.length === 0 && Object.keys(changes).length === 0) {
      navigate(`${REGISTER}/${judgedOn.id}`);
      return true;
    }
    const lines = sentReceiptLines(shown);
    setSent(lines);
    try {
      const body = { ...changes, version: judgedOn.version };
      done(`${P}.updated`, await update.mutateAsync({ id: judgedOn.id, body }));
      return true;
    } catch (error) {
      if (maybeStored(error)) setUnanswered((prev) => [...prev, shown]);
      // The stale sentence is said once the re-read has answered, rebased or not.
      if (isStaleRefusal(error) && stillHere()) await rebase(judgedOn);
      return refuse(error, lines);
    }
  };
  const save = async (): Promise<void> => {
    if (held !== null) return;
    await once(() => {
      setFailure(null);
      setRereadFailed(false);
      return base === null ? saveNew() : saveStored(base);
    });
  };

  const { supplier, purchaseOrderNumber, warehouse, expectedDeliveryAt } = base ?? heading;
  // Read again as nothing at all, which the cards kept with what was typed do not show by themselves. A
  // reading that failed says that it did, above, and an ended order says so there too.
  const nothingDue = group === null && !dueUnread && ended === null;
  /** The same note's number elsewhere is a warning of the number the draft has, and of no other. */
  const sameNote =
    current !== null && saidText(form.deliveryNoteNo) === saidText(current.deliveryNoteNo ?? '');

  return (
    <PageContainer>
      <PageHeader
        title={t(base === null ? `${E}.newTitle` : `${P}.acts.edit`)}
        breadcrumbs={[
          { label: t('administration.module.title'), to: '/administration' },
          { label: t('administration.nav.goodsReceipts'), to: REGISTER },
          {
            label:
              current === null
                ? t('administration.purchaseRequests.editor.newCrumb')
                : (current.number ?? t(stockAdjustmentUnnumberedKey(current.status))),
          },
        ]}
      />

      <Form onSubmit={required.guard(save)}>
        <MissingFieldsBanner missing={required.missing} attempt={required.attempt} />
        {alert !== null && (
          <DraftAlert
            ref={alertRef}
            words={alert}
            links={[
              // The register keeps its last filters on a bare address, and they may hide the draft.
              ...(lost
                ? [
                    {
                      to: `${REGISTER}?status=draft&purchaseOrderId=${heading.purchaseOrderId}`,
                      label: t(`${E}.drafts`),
                    },
                  ]
                : []),
              ...(whyNot !== null && base !== null
                ? [{ to: `${REGISTER}/${base.id}`, label: t(`${E}.record`) }]
                : []),
            ]}
            retry={
              rereadFailed && base !== null
                ? { loading: rereading, press: () => void rebase(base) }
                : null
            }
          />
        )}
        {/* Under the red box, which a note that goes with a newer reading would take out of view. */}
        <GoodsReceiptNotes
          apart
          what={
            base === null
              ? { of: 'draftOnly', words: t(`${E}.draftOnly`) }
              : ended === null
                ? null
                : { of: 'orderEnded', words: ended }
          }
          mayPost={(current ?? heading).mayPost}
          otherDrafts={current === null ? (group?.drafts ?? []) : current.otherDrafts}
          sameNoteReceipts={sameNote ? current.sameNoteReceipts : []}
        />
        {behind !== null && !rereadFailed && (
          <DraftUnread mark={{ 'data-receipt-unread': '' }} behind={behind} />
        )}

        <Card>
          <CardHeader title={t(`${P}.sections.receipt`)} />
          <CardBody className="space-y-4">
            <dl className="grid gap-x-6 sm:grid-cols-2">
              <Fact
                label={t(`${ORDER}.columns.supplier`)}
                value={localized(supplier.name, locale)}
                auto
              />
              <Fact label={t(`${ORDER}.sections.order`)} value={purchaseOrderNumber} mono />
              <Fact
                label={t(`${STOCK}.fields.warehouse`)}
                value={localized(warehouse.name, locale)}
                auto
              />
              <Fact label={t(`${STOCK}.fields.warehouseCode`)} value={warehouse.code} mono />
              <Fact
                label={t(`${STOCK}.fields.branch`)}
                value={
                  warehouse.branchName === null ? null : localized(warehouse.branchName, locale)
                }
              />
              <Fact
                label={t(`${ORDER}.columns.delivery`)}
                value={expectedDeliveryAt === null ? null : formatYmd(expectedDeliveryAt, locale)}
              />
            </dl>
            <Field label={t(`${P}.fields.deliveryNoteNo`)} htmlFor="receipt-delivery-note">
              <Input
                id="receipt-delivery-note"
                dir="auto"
                className="sm:max-w-md"
                maxLength={DELIVERY_NOTE_MAX}
                value={form.deliveryNoteNo}
                onChange={(e) => {
                  const deliveryNoteNo = e.target.value;
                  setForm((prev) => ({ ...prev, deliveryNoteNo }));
                }}
              />
            </Field>
            <Field label={t(`${STOCK}.fields.notes`)} htmlFor="receipt-notes">
              <Textarea
                id="receipt-notes"
                dir="auto"
                rows={2}
                maxLength={REQUEST_TEXT_MAX}
                value={form.notes}
                onChange={(e) => {
                  const notes = e.target.value;
                  setForm((prev) => ({ ...prev, notes }));
                }}
              />
            </Field>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title={t(`${STOCK}.sections.lines`)} />
          <CardBody className="space-y-3">
            {(nothingDue || shown.lines.length === 0) && (
              <p className={MUTED}>{t(`${P}.${nothingDue ? 'editor.emptyOrder' : 'noLines'}`)}</p>
            )}
            {shown.lines.length > 0 && (
              <>
                <p className={MUTED}>{t(`${E}.linesHint`)}</p>
                <ol className="space-y-3">
                  {shown.lines.map((line, index) => (
                    <GoodsReceiptLineFields
                      key={line.poLineId}
                      line={line}
                      n={formatNumber(index + 1, locale)}
                      toCome={toCome(line)}
                      unitNow={
                        current?.lines.find((one) => one.poLineId === line.poLineId)?.unitNow ??
                        null
                      }
                      errors={errors.get(line.poLineId)}
                      words={wordsOf(line.poLineId)}
                      isMissing={(box) => required.isMissing(`${box}-${line.poLineId}`)}
                      onChange={(change) => setForm((prev) => withReceiptLine(prev, line, change))}
                    />
                  ))}
                </ol>
              </>
            )}
          </CardBody>
        </Card>

        {held !== null && (
          <p className="text-end text-sm text-red-600 dark:text-red-400" data-receipt-held="">
            {held}
          </p>
        )}
        <FormActions>
          <Button
            variant="ghost"
            onClick={() => navigate(base === null ? LINES_DUE : `${REGISTER}/${base.id}`)}
          >
            {t('common.cancel')}
          </Button>
          <Button
            type="submit"
            loading={create.isPending || update.isPending || rereading}
            disabled={held !== null}
            {...(held === null ? {} : { title: held })}
          >
            {t('common.save')}
          </Button>
        </FormActions>
      </Form>
    </PageContainer>
  );
};

// ── A new receipt ───────────────────────────────────────────────────────────

/** Nothing to receive here: why, and the lines due, which every receipt starts from. */
const NothingDue = ({ title }: { title: string }): JSX.Element => {
  const t = useT();
  return (
    <PageContainer>
      <EmptyState
        title={title}
        action={
          <Link to={LINES_DUE} className={LINK}>
            {t(`${P}.receivable.title`)}
          </Link>
        }
      />
    </PageContainer>
  );
};

const NewReceipt = ({
  purchaseOrderId,
  warehouseId,
}: {
  purchaseOrderId: string;
  warehouseId: string;
}): JSX.Element => {
  const t = useT();
  const due = useReceivable({ page: 1, pageSize: 1, purchaseOrderId, warehouseId });
  const group = due.data?.items[0] ?? null;
  // The form opens on what is due, and is then kept with what was typed on it, whatever is due by then.
  const [kept, setKept] = useState(group);
  if (group !== null && group !== kept) setKept(group);
  const heading = group ?? kept;

  if (heading === null) {
    // An answer held from an earlier visit is read again before it is said that nothing is due.
    const answered = due.data !== undefined && !due.isFetching && !due.isPaused;
    if (due.error === null && answered) {
      return <NothingDue title={t(`${E}.emptyOrder`)} />;
    }
    return (
      <PageContainer>
        {due.error === null ? (
          <LoadingState />
        ) : (
          <RecordErrorState error={due.error} onRetry={() => void due.refetch()} />
        )}
      </PageContainer>
    );
  }
  return (
    <EditorForm
      receipt={null}
      heading={heading}
      group={group}
      dueUnread={due.error !== null}
      behind={
        due.error === null
          ? null
          : {
              words: t(`${E}.dueUnread`),
              fetching: due.isFetching,
              retry: () => void due.refetch(),
            }
      }
    />
  );
};

// ── A stored draft ──────────────────────────────────────────────────────────

const StoredReceipt = ({ id }: { id: string }): JSX.Element => {
  const t = useT();
  const read = useGoodsReceipt(id);
  const receipt = read.data;
  const act = receipt === undefined ? undefined : actOf(receipt, 'edit');
  const offered = act?.enabled === true;
  // The record says nothing of the order's lines that the draft has not, so what is due is read beside it.
  const due = useReceivable(
    {
      page: 1,
      pageSize: 1,
      purchaseOrderId: receipt?.purchaseOrderId ?? '',
      warehouseId: receipt?.warehouse.warehouseId ?? '',
    },
    offered,
  );
  // The form opens when the edit is first offered, and is then kept with what was typed on it.
  const [kept, setKept] = useState(false);

  if (receipt === undefined) {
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
  // Fails closed: no form for what the server does not offer this reader.
  if (!offered && !kept) {
    return (
      <DraftShut
        title={t(`${E}.notEditable`)}
        reason={act === undefined || act.reason === null ? null : t(`${P}.reasons.${act.reason}`)}
        record={{
          to: `${REGISTER}/${receipt.id}`,
          label: receipt.number ?? t(stockAdjustmentUnnumberedKey(receipt.status)),
        }}
      />
    );
  }
  // Its own lines are on the record: a reading of what is due that failed is said over them, and that they
  // are not all, where none was ever answered.
  if (!kept && due.data === undefined && due.error === null) {
    return (
      <PageContainer>
        <LoadingState />
      </PageContainer>
    );
  }
  if (!kept) setKept(true);
  const unread = read.error !== null;
  // Never read, or being asked for again after that failed, it is not nothing at all.
  const neverRead = due.data === undefined;
  const dueUnread = due.error !== null || neverRead;
  const dueBehind = offered && dueUnread;
  return (
    <EditorForm
      receipt={receipt}
      heading={receipt}
      group={due.data?.items[0] ?? null}
      dueUnread={dueUnread}
      behind={
        !unread && !dueBehind
          ? null
          : {
              words: t(`${E}.${unread ? 'unread' : neverRead ? 'dueNeverRead' : 'dueUnread'}`),
              fetching: read.isFetching || due.isFetching,
              retry: () => {
                if (unread) void read.refetch();
                if (dueBehind) void due.refetch();
              },
            }
      }
    />
  );
};

/** Keyed by what it writes, so nothing typed outlives the receipt it was typed on. */
export const GoodsReceiptEditorPage = (): JSX.Element => {
  const t = useT();
  const { id } = useParams<{ id?: string }>();
  const [sp] = useSearchParams();
  if (id !== undefined) return <StoredReceipt key={id} id={id} />;
  const purchaseOrderId = sp.get('purchaseOrderId') ?? '';
  const warehouseId = sp.get('warehouseId') ?? '';
  if (purchaseOrderId === '' || warehouseId === '') {
    return <NothingDue title={t(`${E}.startsFromOrder`)} />;
  }
  return (
    <NewReceipt
      key={`${purchaseOrderId}.${warehouseId}`}
      purchaseOrderId={purchaseOrderId}
      warehouseId={warehouseId}
    />
  );
};
