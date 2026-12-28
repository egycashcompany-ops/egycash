// A supplier return's editor «مرتجع مشتريات» (P5 plan §4.2, §9.4; P5.W4b): what goes back of one posted
// receipt, how much of each line, and why. One form for the two routes, a new return and a stored draft,
// written after the goods receipt's editor (`GoodsReceiptEditorPage.tsx`) with its form rules: Save stays
// enabled and names what is missing, a refusal is said above the form and beside what it names, and a stale
// save rebases the form on the draft as it now is.
//
// IT STARTS FROM A RECEIPT, which its address names and a draft keeps for good, so it is text. The lines are
// what is left to return of it, with what the draft holds beside them: none is added, none is taken off, and
// one left empty does not go back and is not saved. A receipt with nothing left starts none. Once the form is
// open no later reading closes it.
//
// ONE QUESTION COMES FIRST, with no answer chosen for the writer: do goods go back, or was the receipt typed
// wrong? It is asked of the whole return, no line is drawn before it is answered, and under the answer stands
// what the posting will do to the order, in the server's word.
//
// WHAT IS LEFT TO RETURN is the newest reading's, on a draft too: other returns of the receipt may be posted
// while this one is written. A reading that failed says so above, and its older figures hold no save.
//
// A SAVE THAT CHANGES NOTHING IS NOT SENT: an untouched draft goes back to its record, and nothing is said to
// be saved. After a save that no answer came to, one is sent all the same: that one may have landed, and the
// draft hold what was put back here.
//
// WHAT IS TYPED STAYS until a save is taken or the reader leaves, though the draft be posted or cancelled
// elsewhere: a red box says so, with a link to its record, and Save is disabled under a short word of why.
//
// ONE PRESS SENDS ONE SAVE, and one answered after the reader left says what became of it, taken or refused,
// and takes them nowhere (`editor-save.ts`). A NEW RETURN WHOSE SAVE WAS NOT ANSWERED may be a draft already,
// which another press would write twice: the alert says so, and links to the receipt's drafts. An answer with
// no body (204) says the return is out of the reader's reach, so they go to the department's home.
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  type AdministrationReturnableLinesDto,
  type AdministrationSupplierReturnDetailDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useCan } from '../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { cn } from '../../../shared/lib/cn';
import { formatNumber, localized } from '../../../shared/lib/format';
import { Button } from '../../../shared/ui/Button';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { Field, Form, FormActions, Textarea } from '../../../shared/ui/form';
import {
  MissingFieldsBanner,
  useFieldMissing,
  useRequiredFields,
} from '../../../shared/ui/required-fields';
import { EmptyState } from '../../../shared/ui/states/EmptyState';
import { LoadingState } from '../../../shared/ui/states/LoadingState';
import { useGoodsReceipt, useReturnableLines } from '../api/goods-receipts-queries';
import {
  useCreateSupplierReturn,
  useRereadSupplierReturn,
  useSupplierReturn,
  useUpdateSupplierReturn,
} from '../api/supplier-returns-queries';
import { isolatedLabel } from '../components/DocumentAttachments';
import { Fact } from '../components/DocumentFacts';
import { RecordErrorState } from '../components/RecordErrorState';
import {
  DraftAlert,
  DraftShut,
  DraftUnread,
  whyNotEditable,
  type Behind,
} from '../components/StockDraftParts';
import {
  nameOfSupplierReturn,
  saySupplierReturnOutcome,
} from '../components/SupplierReturnActionDialogs';
import {
  SupplierReturnLineFields,
  type ReturnLineWords,
} from '../components/SupplierReturnLineFields';
import { sayLateRefusal, useEditorSave } from '../components/editor-save';
import { REQUEST_TEXT_MAX } from '../lib/purchase-request-form';
import { actOf } from '../lib/purchase-request-view';
import {
  isStaleRefusal,
  maybeStored,
  returnRefusalAlert,
  returnRefusalAt,
  returnRefusalSentence,
  returnRefusalWords,
  type ReturnRefusalPlace,
} from '../lib/refusals';
import { stockAdjustmentUnnumberedKey } from '../lib/stock-adjustment-view';
import {
  kindMissing,
  leftToReturn,
  rebaseReturn,
  returnCards,
  returnChanges,
  returnCreateBody,
  returnErrors,
  returnFormFrom,
  returnRefusalStands,
  sentReturnLines,
  withReturnLine,
  type ReturnForm,
  type ReturnLineForm,
} from '../lib/supplier-return-form';
import { type SupplierReturnKind } from '../lib/supplier-return-view';

const P = 'administration.supplierReturns';
const E = 'administration.supplierReturns.editor';
/** What every stock document says alike is said in the adjustment's words. */
const STOCK = 'administration.stockAdjustments';
const ORDER = 'administration.purchaseOrders';
const REGISTER = '/administration/supplier-returns';
const RECEIPTS = '/administration/goods-receipts';
const READS_RECEIPTS = 'administrationGoodsReceipt.view';

const LINK = 'text-sm font-medium text-brand-700 underline dark:text-brand-300';
const MUTED = 'text-sm text-slate-500 dark:text-slate-400';

/** The receipt a return is written on, whether the return is written yet or not. */
type OfReceipt = Pick<
  AdministrationSupplierReturnDetailDto,
  'goodsReceiptId' | 'goodsReceiptNumber'
>;
/** What the receipt's own record says of it: the return's says the same. */
type AboutReceipt = Pick<
  AdministrationSupplierReturnDetailDto,
  'branchName' | 'purchaseOrderNumber' | 'supplier' | 'warehouse'
>;

/** The two answers, goods first; a correction is the rarer of them. */
const KINDS = ['goods', 'correction'] as const satisfies readonly SupplierReturnKind[];

/** The form's first question: each answer a card with its radio, as an award's offers are. */
const KindChoice = ({
  value,
  onChange,
}: {
  value: SupplierReturnKind | null;
  onChange: (kind: SupplierReturnKind) => void;
}): JSX.Element => {
  const t = useT();
  // Save was pressed with the question open: its cards turn red, as a box does.
  const missing = useFieldMissing();
  return (
    <div role="radiogroup" aria-label={t(`${P}.fields.kind`)} className="space-y-2">
      {KINDS.map((kind) => (
        <label
          key={kind}
          data-return-kind={kind}
          className={cn(
            'flex cursor-pointer items-start gap-2.5 rounded-lg border p-3',
            value === kind
              ? 'border-brand-500 bg-brand-50 dark:border-brand-400 dark:bg-brand-900/30'
              : missing
                ? 'border-red-400'
                : 'border-slate-200 dark:border-slate-700',
          )}
        >
          <input
            type="radio"
            name="return-kind"
            value={kind}
            className="mt-0.5 h-4 w-4 shrink-0 border-slate-300 text-brand-600 focus:ring-brand-500"
            checked={value === kind}
            onChange={() => onChange(kind)}
          />
          <span className="min-w-0 text-sm text-slate-800 dark:text-slate-100">
            {t(`${P}.kinds.${kind}`)}
          </span>
        </label>
      ))}
    </div>
  );
};

const EditorForm = ({
  supplierReturn,
  receipt,
  about,
  reading,
  leftUnread,
  behind,
}: {
  /** The draft as it was last read; null for a new return. */
  supplierReturn: AdministrationSupplierReturnDetailDto | null;
  receipt: OfReceipt;
  /** The rest of the receipt's facts; null while a new return's reader has not read them, or may not. */
  about: AboutReceipt | null;
  /** What is left to return of the receipt, as last read; null where that was never answered. */
  reading: AdministrationReturnableLinesDto | null;
  /** Its last reading failed, or none was answered yet: its figures may be old, or missing. */
  leftUnread: boolean;
  behind: Behind | null;
}): JSX.Element => {
  const t = useT();
  const can = useCan();
  const navigate = useNavigate();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  // The draft the next Save is judged against: the one the page opened, or the one a stale save re-read.
  // A re-read underneath with no refusal (a realtime signal) leaves the typing alone.
  const [base, setBase] = useState(supplierReturn);
  const [form, setForm] = useState<ReturnForm>(() => returnFormFrom(supplierReturn));
  const [failure, setFailure] = useState<unknown>(null);
  /** A stale save's re-read failed: the form still stands on the draft it was opened on. */
  const [rereadFailed, setRereadFailed] = useState(false);
  const [rereading, setRereading] = useState(false);
  /** What each edit sent whose answer never came: the server may hold it all the same. */
  const [unanswered, setUnanswered] = useState<readonly ReturnForm[]>([]);
  /** The lines of the save that was refused: its refusal names one by its place among them. */
  const [sent, setSent] = useState<readonly ReturnLineForm[]>([]);
  const alertRef = useRef<HTMLDivElement | null>(null);
  const create = useCreateSupplierReturn();
  const update = useUpdateSupplierReturn();
  const reread = useRereadSupplierReturn();
  const { once, stillHere } = useEditorSave();

  // Save is pressed at the form's foot, below up to a hundred lines: each new refusal is brought into
  // view, as the missing-fields banner does for its own.
  useEffect(() => {
    if (failure !== null) alertRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [failure]);

  // The draft as it was last known: the page's reading, unless what this form was answered is newer.
  const current =
    base !== null && supplierReturn !== null && supplierReturn.version >= base.version
      ? supplierReturn
      : base;
  /** Why Save cannot be pressed: a word over it, and the whole in the red box. */
  const whyNot = whyNotEditable(current, {
    notEditable: t(`${E}.notEditable`),
    reason: (reason) => t(`${P}.reasons.${reason}`),
    movedOn: (status) => t(`${E}.movedOn`, { status: t(`administration.postingStatus.${status}`) }),
  });

  // ── What the form shows ──
  const left = leftToReturn(reading, current);
  const shown: ReturnForm = { ...form, lines: returnCards(form, reading, base) };
  const { kind } = shown;

  const errors = returnErrors(shown, { base, left, unread: leftUnread });
  const required = useRequiredFields([
    { key: 'kind', label: t(`${P}.fields.kind`), ok: !kindMissing(shown, base) },
    ...shown.lines.flatMap(({ grnLineId }, index) => {
      const wrong = errors.get(grnLineId);
      const boxOf = (label: string): string =>
        t('administration.rfqs.quotations.lines.box', {
          n: formatNumber(index + 1, locale),
          label: t(label),
        });
      return [
        {
          key: `qty-${grnLineId}`,
          label: boxOf(`${STOCK}.lines.qty`),
          ok: (wrong?.qty ?? null) === null,
        },
        {
          key: `reasonCode-${grnLineId}`,
          label: boxOf(`${P}.lines.reasonCode`),
          ok: wrong?.reasonCode !== true,
        },
      ];
    }),
  ]);

  // ── What the last save was refused for ──
  // What the reader has answered since is said no more, and once all of it is, neither is the alert:
  // only the next save can say whether that was enough.
  const refused = returnRefusalWords(failure);
  const words = refused.filter(returnRefusalStands(sent, shown));
  const wordAt = (place: ReturnRefusalPlace): string | undefined => {
    const word = returnRefusalAt(words, place);
    return word === undefined ? undefined : returnRefusalSentence(word, locale, t);
  };
  /** What was refused of a card, found by the receipt's line: a card's place is not its place in the body. */
  const wordsOf = (grnLineId: string): ReturnLineWords => {
    const line = sent.findIndex((one) => one.grnLineId === grnLineId);
    return { line: wordAt({ line, part: 'grnLineId' }), qty: wordAt({ line, part: 'qty' }) };
  };
  /** What a refusal calls a line that was sent: its item, for its number there is not its card's. */
  const itemsOf =
    (lines: readonly ReturnLineForm[]) =>
    (index: number): string | undefined => {
      const line = lines[index];
      return line === undefined ? undefined : isolatedLabel(localized(line.itemName, locale));
    };
  /** A new return that may be saved already: the receipt's drafts show it. */
  const lost = base === null && failure !== null && maybeStored(failure);
  const alert = ((): string | null => {
    if (whyNot !== null) return whyNot.whole;
    if (failure === null || (refused.length > 0 && words.length === 0)) return null;
    if (lost) return t(`${E}.recordUnknown`);
    // A stale save says the form was rebased only once it was; a re-read that failed says that.
    if (isStaleRefusal(failure)) return t(rereadFailed ? `${E}.staleUnread` : `${E}.stale`);
    // A line's own words are said here too, by its item: its card may be far up a long form.
    return returnRefusalAlert(failure, locale, t, {
      shown: (place) => returnRefusalAt(words, place) === undefined,
      itemName: itemsOf(sent),
    });
  })();

  // ── The save ──
  // Someone saved the draft since it was opened: lay the reader's own changes over it as it now is, so
  // the next Save carries its version and never undoes the other save. The boxes stay open while the
  // save and the re-read are out, so the form merged is the one that stands when the answer comes, not the
  // one the press sent. "Someone" may be this reader, by a save whose answer never came. A re-read that
  // fails leaves the form as it stands, and the alert offers it again.
  const rebase = async (judgedOn: AdministrationSupplierReturnDetailDto): Promise<void> => {
    setRereading(true);
    const fresh = await reread(judgedOn.id).catch(() => null);
    setRereading(false);
    setRereadFailed(fresh === null);
    if (fresh === null) return;
    setBase(fresh);
    const [opened, now] = [returnFormFrom(judgedOn), returnFormFrom(fresh)];
    setForm((typed) => rebaseReturn(opened, typed, now, unanswered));
    setUnanswered([]);
  };

  const done = (
    outcome: string,
    answered: AdministrationSupplierReturnDetailDto | undefined,
  ): void => {
    saySupplierReturnOutcome(t, t(outcome), answered);
    if (!stillHere()) return;
    navigate(answered === undefined ? '/administration' : `${REGISTER}/${answered.id}`);
  };
  /**
   * Why a save was refused: said on the page, or once the reader left it as any late refusal is. It names
   * then the return by its receipt, and the item of a line, for no card is left to say it beside.
   */
  const refuse = (error: unknown, lines: readonly ReturnLineForm[]): false => {
    if (stillHere()) setFailure(error);
    else {
      sayLateRefusal(t, error, {
        act: t(base === null ? `${E}.newTitle` : `${P}.acts.edit`),
        of: nameOfSupplierReturn(
          base ?? { number: null, goodsReceiptNumber: receipt.goodsReceiptNumber },
        ),
        words: returnRefusalAlert(error, locale, t, { itemName: itemsOf(lines) }),
        unknown: base === null ? t(`${E}.recordUnknown`) : undefined,
        unanswered: unanswered.length > 0,
      });
    }
    return false;
  };
  /** The two saves, each answering whether it was taken. */
  const saveNew = async (): Promise<boolean> => {
    const lines = sentReturnLines(shown);
    setSent(lines);
    try {
      done(
        'administration.rfqs.created',
        await create.mutateAsync(returnCreateBody(receipt.goodsReceiptId, shown)),
      );
      return true;
    } catch (error) {
      return refuse(error, lines);
    }
  };
  const saveStored = async (judgedOn: AdministrationSupplierReturnDetailDto): Promise<boolean> => {
    const changes = returnChanges(shown, judgedOn);
    if (unanswered.length === 0 && Object.keys(changes).length === 0) {
      navigate(`${REGISTER}/${judgedOn.id}`);
      return true;
    }
    const lines = sentReturnLines(shown);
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
    if (whyNot !== null) return;
    await once(() => {
      setFailure(null);
      setRereadFailed(false);
      return base === null ? saveNew() : saveStored(base);
    });
  };

  const facts = base ?? about;
  /** What becomes of the quantity, once the question is answered; nothing of the order while it is not known. */
  const follows =
    kind === null
      ? []
      : [
          ...(kind === 'correction' ? [t(`${E}.correctionIs`)] : []),
          ...(reading === null ? [] : [t(`${P}.effects.${reading.outcome[kind]}`)]),
        ];
  // Read again as nothing at all, which the cards kept with what was typed do not show by themselves. A
  // reading that failed says that it did, above.
  const nothingLeft = reading !== null && reading.lines.length === 0 && !leftUnread;
  const backTo =
    base !== null
      ? `${REGISTER}/${base.id}`
      : can(READS_RECEIPTS)
        ? `${RECEIPTS}/${receipt.goodsReceiptId}`
        : REGISTER;

  return (
    <PageContainer>
      <PageHeader
        title={t(base === null ? `${E}.newTitle` : `${P}.acts.edit`)}
        breadcrumbs={[
          { label: t('administration.module.title'), to: '/administration' },
          { label: t('administration.nav.supplierReturns'), to: REGISTER },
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
                      to: `${REGISTER}?status=draft&goodsReceiptId=${receipt.goodsReceiptId}`,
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
        {behind !== null && !rereadFailed && (
          <DraftUnread mark={{ 'data-return-unread': '' }} behind={behind} />
        )}

        <Card>
          <CardHeader title={t(`${P}.sections.return`)} />
          <CardBody className="space-y-4">
            <dl className="grid gap-x-6 sm:grid-cols-2">
              <Fact label={t(`${P}.fields.receipt`)} value={receipt.goodsReceiptNumber} mono />
              {facts !== null && (
                <>
                  <Fact
                    label={t(`${ORDER}.columns.supplier`)}
                    value={localized(facts.supplier.name, locale)}
                    auto
                  />
                  <Fact
                    label={t(`${ORDER}.sections.order`)}
                    value={facts.purchaseOrderNumber}
                    mono
                  />
                  <Fact
                    label={t(`${STOCK}.fields.warehouse`)}
                    value={localized(facts.warehouse.name, locale)}
                    auto
                  />
                  <Fact
                    label={t(`${STOCK}.fields.warehouseCode`)}
                    value={facts.warehouse.code}
                    mono
                  />
                  <Fact
                    label={t(`${STOCK}.fields.branch`)}
                    value={localized(facts.branchName, locale)}
                  />
                </>
              )}
            </dl>
            <Field
              label={t(`${P}.fields.kind`)}
              required
              missing={required.isMissing('kind')}
              error={wordAt({ kind: true })}
            >
              <KindChoice
                value={kind}
                onChange={(answer) => setForm((prev) => ({ ...prev, kind: answer }))}
              />
            </Field>
            {follows.length > 0 && (
              <div className="space-y-1" data-return-effect="">
                {follows.map((sentence) => (
                  <p key={sentence} className={MUTED}>
                    {sentence}
                  </p>
                ))}
              </div>
            )}
            <Field label={t(`${STOCK}.fields.notes`)} htmlFor="return-notes">
              <Textarea
                id="return-notes"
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

        {kind !== null && (
          <Card>
            <CardHeader title={t(`${STOCK}.sections.lines`)} />
            <CardBody className="space-y-3">
              {(nothingLeft || shown.lines.length === 0) && (
                <p className={MUTED}>
                  {t(`${P}.${nothingLeft ? 'editor.nothingLeft' : 'noLines'}`)}
                </p>
              )}
              {shown.lines.length > 0 && (
                <>
                  <p className={MUTED}>{t(`${E}.linesHint`)}</p>
                  <ol className="space-y-3">
                    {shown.lines.map((line, index) => (
                      <SupplierReturnLineFields
                        key={line.grnLineId}
                        line={line}
                        kind={kind}
                        n={formatNumber(index + 1, locale)}
                        left={left(line)}
                        errors={errors.get(line.grnLineId)}
                        words={wordsOf(line.grnLineId)}
                        isMissing={(box) => required.isMissing(`${box}-${line.grnLineId}`)}
                        onChange={(change) => setForm((prev) => withReturnLine(prev, line, change))}
                      />
                    ))}
                  </ol>
                </>
              )}
            </CardBody>
          </Card>
        )}

        {whyNot !== null && (
          <p className="text-end text-sm text-red-600 dark:text-red-400" data-return-held="">
            {whyNot.word}
          </p>
        )}
        <FormActions>
          <Button variant="ghost" onClick={() => navigate(backTo)}>
            {t('common.cancel')}
          </Button>
          <Button
            type="submit"
            loading={create.isPending || update.isPending || rereading}
            disabled={whyNot !== null}
            {...(whyNot === null ? {} : { title: whyNot.word })}
          >
            {t('common.save')}
          </Button>
        </FormActions>
      </Form>
    </PageContainer>
  );
};

// ── A new return ────────────────────────────────────────────────────────────

/** Nothing to return here: why, and the receipt or the receipts to go to, for whoever may open them. */
const NothingToReturn = ({
  title,
  to,
  label,
}: {
  title: string;
  to: string;
  label: string;
}): JSX.Element => {
  const can = useCan();
  return (
    <PageContainer>
      <EmptyState
        title={title}
        {...(can(READS_RECEIPTS)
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

/** Whether what is left could not be read because the receipt is not posted: no retry would mend that. */
const isNotPosted = (error: unknown): boolean =>
  returnRefusalWords(error).some(({ key }) => key === `${P}.refusals.notPosted`);

const NewReturn = ({ goodsReceiptId }: { goodsReceiptId: string }): JSX.Element => {
  const t = useT();
  const can = useCan();
  const left = useReturnableLines(goodsReceiptId, true);
  // What is left names the receipt and no more: the rest is said to whoever may open its record, and one
  // that cannot be read says nothing here, for no part of the form waits on it.
  const receipt = useGoodsReceipt(can(READS_RECEIPTS) ? goodsReceiptId : '').data ?? null;
  // The form opens on what is left, and is then kept with what was typed on it, whatever is left by then.
  const [kept, setKept] = useState(false);
  const reading = left.data;
  const starts = reading !== undefined && reading.lines.length > 0;
  if (starts && !kept) setKept(true);

  if (reading === undefined || (!starts && !kept)) {
    const record = {
      to: `${RECEIPTS}/${goodsReceiptId}`,
      label: t('administration.goodsReceipts.editor.record'),
    };
    if (isNotPosted(left.error)) {
      return <NothingToReturn title={t(`${P}.refusals.notPosted`)} {...record} />;
    }
    // An answer held from an earlier visit is read again before it is said that nothing is left.
    const answered = reading !== undefined && !left.isFetching && !left.isPaused;
    if (left.error === null && answered) {
      return <NothingToReturn title={t(`${E}.nothingLeft`)} {...record} />;
    }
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
  return (
    <EditorForm
      supplierReturn={null}
      receipt={reading}
      about={receipt}
      reading={reading}
      leftUnread={left.error !== null}
      behind={
        left.error === null
          ? null
          : {
              words: t(`${E}.returnableUnread`),
              fetching: left.isFetching,
              retry: () => void left.refetch(),
            }
      }
    />
  );
};

// ── A stored draft ──────────────────────────────────────────────────────────

const StoredReturn = ({ id }: { id: string }): JSX.Element => {
  const t = useT();
  const read = useSupplierReturn(id);
  const supplierReturn = read.data;
  const act = supplierReturn === undefined ? undefined : actOf(supplierReturn, 'edit');
  const offered = act?.enabled === true;
  // The record says nothing of the receipt's lines that the draft has not, nor what its posting would do to
  // the order, so what is left is read beside it.
  const left = useReturnableLines(supplierReturn?.goodsReceiptId ?? '', offered);
  // The form opens when the edit is first offered, and is then kept with what was typed on it.
  const [kept, setKept] = useState(false);

  if (supplierReturn === undefined) {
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
          to: `${REGISTER}/${supplierReturn.id}`,
          label: supplierReturn.number ?? t(stockAdjustmentUnnumberedKey(supplierReturn.status)),
        }}
      />
    );
  }
  // Its own lines are on the record: a reading of what is left that failed is said over them, and that they
  // are not all, where none was ever answered.
  if (!kept && left.data === undefined && left.error === null) {
    return (
      <PageContainer>
        <LoadingState />
      </PageContainer>
    );
  }
  if (!kept) setKept(true);
  const unread = read.error !== null;
  // Never read, or being asked for again after that failed, it is not nothing at all.
  const neverRead = left.data === undefined;
  const leftUnread = left.error !== null || neverRead;
  const leftBehind = offered && leftUnread;
  return (
    <EditorForm
      supplierReturn={supplierReturn}
      receipt={supplierReturn}
      about={supplierReturn}
      reading={left.data ?? null}
      leftUnread={leftUnread}
      behind={
        !unread && !leftBehind
          ? null
          : {
              words: t(
                `${E}.${unread ? 'unread' : neverRead ? 'returnableNeverRead' : 'returnableUnread'}`,
              ),
              fetching: read.isFetching || left.isFetching,
              retry: () => {
                if (unread) void read.refetch();
                if (leftBehind) void left.refetch();
              },
            }
      }
    />
  );
};

/** Keyed by what it writes, so nothing typed outlives the return it was typed on. */
export const SupplierReturnEditorPage = (): JSX.Element => {
  const t = useT();
  const { id } = useParams<{ id?: string }>();
  const [sp] = useSearchParams();
  if (id !== undefined) return <StoredReturn key={id} id={id} />;
  const goodsReceiptId = sp.get('goodsReceiptId') ?? '';
  if (goodsReceiptId === '') {
    return (
      <NothingToReturn
        title={t(`${E}.startsFromReceipt`)}
        to={RECEIPTS}
        label={t('administration.nav.goodsReceipts')}
      />
    );
  }
  return <NewReturn key={goodsReceiptId} goodsReceiptId={goodsReceiptId} />;
};
