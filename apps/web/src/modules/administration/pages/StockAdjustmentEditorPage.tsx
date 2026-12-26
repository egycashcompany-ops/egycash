// A stock adjustment's editor (P5 plan §9.4; P5.W1c): the storekeeper writes what puts a store's balance
// right. One form for the two routes, a new adjustment and a stored draft, written after the order's
// editor with its form rules, its line cards after the purchase request's: Save stays enabled and names
// what is missing, a refusal is said above the form and beside what it names, and a stale save rebases
// the form on the draft as it now is.
//
// THE STORE IS CHOSEN ONCE. A new adjustment asks for it, among the stores the writer may write in, and
// keeps its lines if another is chosen, for a line belongs to no store; a stored draft keeps its own for
// good, so it is text there.
//
// WHAT IS ON HAND IS A HINT. It is said beside a line that takes out: the draft's own figure for an item
// it already takes, else the stock's, for whoever may read it. Too much stops no save.
//
// A SAVE ASKS FOR LITTLE, FOR A DRAFT MOVES NOTHING: its evidence and the words of «other» are asked for at
// the submission, which is an act on the record, where a write-off's papers are attached too.
//
// WHAT IS TYPED STAYS until a save is taken or the reader leaves. The form opens when it may be written, and
// is kept: if the draft can no longer be edited, a red box says so, with a link to its record, and Save is
// disabled under a short word of why.
//
// A SAVE ANSWERED AFTER THE READER LEFT says what became of it, taken or refused, and takes them nowhere:
// they are on a page of their own choosing by then.
//
// A NEW ADJUSTMENT WHOSE SAVE WAS NOT ANSWERED may be a draft already, which another press would write
// twice: the alert says so, and links to the drafts in a tab of their own, so the form waits here. An
// answer with no body (204) says the adjustment is out of the reader's reach, so they go to the
// department's home.
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { type AdministrationStockAdjustmentDetailDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useCan } from '../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { formatNumber, localized } from '../../../shared/lib/format';
import { Button } from '../../../shared/ui/Button';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { Field, Form, FormActions, Textarea } from '../../../shared/ui/form';
import { PlusIcon } from '../../../shared/ui/icons';
import { MissingFieldsBanner, useRequiredFields } from '../../../shared/ui/required-fields';
import { toast } from '../../../shared/ui/toast/toast-store';
import { EmptyState } from '../../../shared/ui/states/EmptyState';
import { LoadingState } from '../../../shared/ui/states/LoadingState';
import {
  useCreateStockAdjustment,
  useRereadStockAdjustment,
  useStockAdjustment,
  useUpdateStockAdjustment,
} from '../api/stock-adjustments-queries';
import { useStockOnHand } from '../api/stock-queries';
import { RecordErrorState } from '../components/RecordErrorState';
import { sayStockAdjustmentOutcome } from '../components/StockAdjustmentActionDialogs';
import {
  StockAdjustmentLineFields,
  type AdjustmentLineWords,
} from '../components/StockAdjustmentLineFields';
import { WarehousePicker } from '../components/WarehousePicker';
import { MAX_LINES, REQUEST_TEXT_MAX } from '../lib/purchase-request-form';
import { actOf } from '../lib/purchase-request-view';
import {
  adjustmentRefusalAlert,
  adjustmentRefusalAt,
  adjustmentRefusalSentence,
  adjustmentRefusalWords,
  isStaleRefusal,
  maybeStored,
  type AdjustmentRefusalPlace,
} from '../lib/refusals';
import {
  adjustmentChanges,
  adjustmentCreateBody,
  adjustmentFormFrom,
  adjustmentLineRequired,
  adjustmentRefusalStands,
  newAdjustmentLine,
  rebaseAdjustmentAfterStale,
  shortAdjustmentLines,
  takesOut,
  type AdjustmentForm,
  type AdjustmentLineForm,
  type SentAdjustment,
} from '../lib/stock-adjustment-form';
import { stockAdjustmentUnnumberedKey } from '../lib/stock-adjustment-view';

const P = 'administration.stockAdjustments';
const E = 'administration.stockAdjustments.editor';
const REQUEST = 'administration.purchaseRequests';
const REGISTER = '/administration/stock-adjustments';

const LINK = 'text-sm font-medium text-brand-700 underline dark:text-brand-300';
const CAP = 'text-sm text-slate-500 focus:outline-none dark:text-slate-400';
/** The same past the most it takes: a Save stopped for it focuses this. */
const OVER = 'text-sm text-red-600 focus:outline-none dark:text-red-400';
const ALERT =
  'flex flex-col items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 sm:flex-row sm:items-center sm:gap-x-3 dark:bg-red-950/40 dark:text-red-300';

/** The draft that could not be read again, in words, and how to ask once more. */
interface Behind {
  words: string;
  fetching: boolean;
  retry: () => void;
}

const EditorForm = ({
  adjustment,
  behind,
}: {
  /** The draft as it was last read; null for a new adjustment. */
  adjustment: AdministrationStockAdjustmentDetailDto | null;
  behind: Behind | null;
}): JSX.Element => {
  const t = useT();
  const can = useCan();
  const navigate = useNavigate();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  // The draft the next Save is judged against: the one the page opened, or the one a stale save re-read.
  // A re-read underneath with no refusal (a realtime signal) leaves the typing alone.
  const [base, setBase] = useState(adjustment);
  const [form, setForm] = useState<AdjustmentForm>(() => adjustmentFormFrom(adjustment));
  const [failure, setFailure] = useState<unknown>(null);
  /** A stale save's re-read failed: the form still stands on the draft it was opened on. */
  const [rereadFailed, setRereadFailed] = useState(false);
  const [rereading, setRereading] = useState(false);
  /** What each edit sent whose answer never came: the server may hold it all the same. */
  const [unanswered, setUnanswered] = useState<readonly AdjustmentForm[]>([]);
  /** What the refused save sent: its refusal names a line by its place there. */
  const [sent, setSent] = useState<SentAdjustment>({ store: null, lines: [] });
  const added = useRef(0);
  /** A save is out: a second press may come before the first has drawn the button as busy. */
  const out = useRef(false);
  /** The reader is on this page still: only then does a save's answer take them to the record. */
  const here = useRef(true);
  const alertRef = useRef<HTMLDivElement | null>(null);
  const capRef = useRef<HTMLParagraphElement | null>(null);
  const create = useCreateStockAdjustment();
  const update = useUpdateStockAdjustment();
  const reread = useRereadStockAdjustment();

  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  // Save is pressed at the form's foot, below up to a hundred lines: each new refusal is brought into
  // view, as the missing-fields banner does for its own.
  useEffect(() => {
    if (failure !== null) alertRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [failure]);

  // The draft as it was last known: the page's reading, unless what this form was answered is newer.
  const current =
    base !== null && adjustment !== null && adjustment.version >= base.version ? adjustment : base;
  const act = current === null ? undefined : actOf(current, 'edit');
  /** Why nothing can be saved now, or null while it can: a word over Save, the whole in the red box. */
  const whyNot = ((): { word: string; whole: string } | null => {
    if (current === null || act?.enabled === true) return null;
    const word =
      act === undefined || act.reason === null
        ? t(`${E}.notEditable`)
        : t(`${P}.reasons.${act.reason}`);
    const { status } = current;
    const whole =
      status === 'draft' ? word : t(`${E}.movedOn`, { status: t(`${P}.status.${status}`) });
    return { word, whole };
  })();

  const setLines = (press: (lines: AdjustmentLineForm[]) => AdjustmentLineForm[]): void =>
    setForm((prev) => ({ ...prev, lines: press(prev.lines) }));
  const addLine = (): void => {
    added.current += 1;
    const line = newAdjustmentLine(added.current);
    setLines((lines) => [...lines, line]);
  };

  // ── What is on hand of what the lines take out ──
  const told = new Map(
    (current?.lines ?? []).flatMap(({ itemId, onHandQty }) =>
      onHandQty === null ? [] : [[itemId, onHandQty] as const],
    ),
  );
  const asked = useStockOnHand(
    form.store?.warehouseId ?? '',
    form.lines
      .filter((line) => takesOut(line) && line.itemId !== '' && !told.has(line.itemId))
      .map(({ itemId }) => itemId),
    can('administrationStock.view'),
  );
  const onHandOf = (itemId: string): number | 'none' | undefined =>
    told.get(itemId) ?? asked.get(itemId);
  const short = shortAdjustmentLines(form.lines, onHandOf);

  const required = useRequiredFields([
    ...(base === null
      ? [{ key: 'store', label: t(`${P}.fields.warehouse`), ok: form.store !== null }]
      : []),
    ...form.lines.flatMap((line, index) => {
      const filled = adjustmentLineRequired(line);
      const n = formatNumber(index + 1, locale);
      return (['kind', 'item', 'qty', 'reasonCode'] as const).map((box) => ({
        key: `${box}-${line.key}`,
        label: t('administration.rfqs.quotations.lines.box', {
          n,
          label: t(`${P}.lines.${box}`),
        }),
        ok: filled[box],
      }));
    }),
  ]);

  // ── What the last save was refused for ──
  // What the reader has answered since is said no more, and once all of it is, neither is the alert:
  // only the next save can say whether that was enough.
  const stands = adjustmentRefusalStands(sent, form);
  const refused = adjustmentRefusalWords(failure);
  const words = refused.filter(({ place }) => place === null || stands(place));
  const wordAt = (place: AdjustmentRefusalPlace): string | undefined => {
    const word = adjustmentRefusalAt(words, place);
    return word === undefined ? undefined : adjustmentRefusalSentence(word, locale, t);
  };
  const lineWords = (key: string): AdjustmentLineWords => {
    const line = sent.lines.findIndex((one) => one.key === key);
    const ofItem = { line, part: 'itemId' } as const;
    return {
      line: wordAt({ line, part: 'lineId' }),
      item:
        adjustmentRefusalAt(words, ofItem)?.key === `${P}.refusals.unitChanged`
          ? t(`${E}.pickAgain`)
          : wordAt(ofItem),
    };
  };
  /** A new adjustment that may be saved already: the drafts show it. */
  const lost = base === null && failure !== null && maybeStored(failure);
  const alert = ((): string | null => {
    if (whyNot !== null) return whyNot.whole;
    if (failure === null || (refused.length > 0 && words.length === 0)) return null;
    if (lost) return t(`${E}.recordUnknown`);
    // A stale save says the form was rebased only once it was; a re-read that failed says that.
    if (isStaleRefusal(failure)) return t(rereadFailed ? `${E}.staleUnread` : `${E}.stale`);
    return adjustmentRefusalAlert(failure, locale, t, {
      shown: (place) =>
        'warehouse' in place ? base === null : place.part === 'lineId' || place.part === 'itemId',
    });
  })();

  // ── The save ──
  // Someone saved the draft since it was opened: lay the reader's own changes over it as it now is, so
  // the next Save carries its version and never undoes the other save. The boxes stay open while the
  // save and the re-read are out, so the form merged is the one held when the answer comes, not the one
  // the press sent. "Someone" may be this reader, by a save whose answer never came. A re-read that
  // fails leaves the form as it stands, and the alert offers it again.
  const rebase = async (judgedOn: AdministrationStockAdjustmentDetailDto): Promise<void> => {
    setRereading(true);
    const fresh = await reread(judgedOn.id).catch(() => null);
    setRereading(false);
    setRereadFailed(fresh === null);
    if (fresh === null) return;
    setBase(fresh);
    setForm((held) =>
      rebaseAdjustmentAfterStale(
        adjustmentFormFrom(judgedOn),
        held,
        adjustmentFormFrom(fresh),
        unanswered,
      ),
    );
    setUnanswered([]);
  };

  const done = (
    outcome: string,
    answered: AdministrationStockAdjustmentDetailDto | undefined,
  ): void => {
    sayStockAdjustmentOutcome(t, t(outcome), answered);
    if (!here.current) return;
    navigate(answered === undefined ? '/administration' : `${REGISTER}/${answered.id}`);
  };
  /** Why a save was refused: said on the page, or once the reader left it as any late refusal is. */
  const refuse = (error: unknown): false => {
    if (here.current) {
      setFailure(error);
      return false;
    }
    const isNew = base === null;
    const unknown = maybeStored(error);
    const words = ((): string => {
      if (unknown) return t(isNew ? `${E}.recordUnknown` : `${REQUEST}.refusals.unconfirmed`);
      if (isStaleRefusal(error)) return t(`${REQUEST}.refusals.movedBefore`);
      return adjustmentRefusalAlert(error, locale, t);
    })();
    const act = t(`${E}.${isNew ? 'newTitle' : 'editTitle'}`);
    toast.error(
      t(`${REQUEST}.refusals.${unknown ? 'unconfirmedTitle' : 'notDoneTitle'}`, { act }),
      words,
    );
    return false;
  };
  /** The two saves, each answering whether it was taken. */
  const saveNew = async (): Promise<boolean> => {
    setSent(form);
    try {
      done('administration.rfqs.created', await create.mutateAsync(adjustmentCreateBody(form)));
      return true;
    } catch (error) {
      return refuse(error);
    }
  };
  const saveStored = async (judgedOn: AdministrationStockAdjustmentDetailDto): Promise<boolean> => {
    const changes = adjustmentChanges(form, judgedOn);
    setSent({ store: form.store, lines: changes.lines === undefined ? [] : form.lines });
    try {
      const body = { ...changes, version: judgedOn.version };
      done(`${P}.updated`, await update.mutateAsync({ id: judgedOn.id, body }));
      return true;
    } catch (error) {
      if (maybeStored(error)) setUnanswered((prev) => [...prev, form]);
      // The stale sentence is said once the re-read has answered, rebased or not.
      if (isStaleRefusal(error) && here.current) await rebase(judgedOn);
      return refuse(error);
    }
  };
  // No press adds a line past the most a draft takes, but a stale save's merge can hold more, what each
  // side added. The contract refuses such a save whole, with no word to say why, so none is sent.
  const full = form.lines.length >= MAX_LINES;
  const over = form.lines.length > MAX_LINES;
  const save = async (): Promise<void> => {
    if (whyNot !== null || out.current) return;
    if (over) {
      capRef.current?.focus();
      return;
    }
    out.current = true;
    setFailure(null);
    setRereadFailed(false);
    // Once one is taken the page is on its way out: a press before it is gone would write a second draft.
    out.current = await (base === null ? saveNew() : saveStored(base));
  };

  const storeWord = wordAt({ warehouse: true });

  return (
    <PageContainer>
      <PageHeader
        title={t(base === null ? `${E}.newTitle` : `${E}.editTitle`)}
        breadcrumbs={[
          { label: t('administration.module.title'), to: '/administration' },
          { label: t('administration.nav.stockAdjustments'), to: REGISTER },
          {
            label:
              current === null
                ? t(`${REQUEST}.editor.newCrumb`)
                : (current.number ?? t(stockAdjustmentUnnumberedKey(current.status))),
          },
        ]}
      />

      <Form onSubmit={required.guard(save)}>
        <MissingFieldsBanner missing={required.missing} attempt={required.attempt} />
        {alert !== null && (
          <div ref={alertRef} role="alert" data-administration-refusal="" className={ALERT}>
            <p className="min-w-0 whitespace-pre-line sm:flex-1">{alert}</p>
            {/* The register keeps its last filters on a bare address, and they may hide the draft. */}
            {lost && (
              <Link
                to={`${REGISTER}?status=draft`}
                target="_blank"
                rel="noreferrer"
                className={LINK}
              >
                {t('administration.nav.stockAdjustments')}
              </Link>
            )}
            {whyNot !== null && base !== null && (
              <Link to={`${REGISTER}/${base.id}`} target="_blank" rel="noreferrer" className={LINK}>
                {t(`${E}.record`)}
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
          <div role="alert" data-adjustment-unread="" className={ALERT}>
            <p className="min-w-0 sm:flex-1">{behind.words}</p>
            <Button size="sm" variant="secondary" loading={behind.fetching} onClick={behind.retry}>
              {t('common.retry')}
            </Button>
          </div>
        )}

        <Card>
          <CardHeader title={t(`${P}.sections.adjustment`)} />
          <CardBody className="space-y-4">
            {base === null ? (
              <Field
                label={t(`${P}.fields.warehouse`)}
                required
                missing={required.isMissing('store')}
                error={storeWord}
              >
                <WarehousePicker
                  writableFor="stockAdjustment"
                  value={form.store}
                  error={storeWord !== undefined}
                  searchLabel={t(`${P}.fields.warehouse`)}
                  onChange={(store) => setForm((prev) => ({ ...prev, store }))}
                />
              </Field>
            ) : (
              <div className="space-y-1.5" data-adjustment-store="">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                  {t(`${P}.fields.warehouse`)}
                </p>
                <p className="flex flex-wrap items-center gap-x-2 text-sm text-slate-800 dark:text-slate-100">
                  <span dir="auto">{localized(base.warehouse.name, locale)}</span>
                  <span
                    dir="ltr"
                    className="whitespace-nowrap font-mono text-xs text-slate-500 dark:text-slate-400"
                  >
                    {base.warehouse.code}
                  </span>
                  {base.warehouse.branchName !== null && (
                    <span>— {localized(base.warehouse.branchName, locale)}</span>
                  )}
                </p>
              </div>
            )}
            <Field label={t(`${P}.fields.notes`)} htmlFor="adjustment-notes">
              <Textarea
                id="adjustment-notes"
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
          <CardHeader title={t(`${P}.sections.lines`)} />
          <CardBody className="space-y-3">
            {form.lines.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">{t(`${E}.noLines`)}</p>
            ) : (
              <ol className="space-y-3">
                {form.lines.map((line, index) => (
                  <StockAdjustmentLineFields
                    key={line.key}
                    line={line}
                    n={formatNumber(index + 1, locale)}
                    onHand={onHandOf(line.itemId)}
                    left={short.get(line.key)}
                    words={lineWords(line.key)}
                    isMissing={(box) => required.isMissing(`${box}-${line.key}`)}
                    onChange={(change) =>
                      setLines((lines) =>
                        lines.map((one) => (one.key === line.key ? { ...one, ...change } : one)),
                      )
                    }
                    onRemove={() =>
                      setLines((lines) => lines.filter(({ key }) => key !== line.key))
                    }
                  />
                ))}
              </ol>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <Button
                size="sm"
                variant="secondary"
                leftIcon={<PlusIcon className="h-4 w-4" />}
                disabled={full}
                onClick={addLine}
              >
                {t(`${REQUEST}.editor.addLine`)}
              </Button>
              {full && (
                <p ref={capRef} tabIndex={-1} className={over ? OVER : CAP}>
                  {t(`${E}.linesFull`)}
                </p>
              )}
            </div>
          </CardBody>
        </Card>

        {whyNot !== null && (
          <p className="text-end text-sm text-red-600 dark:text-red-400" data-adjustment-held="">
            {whyNot.word}
          </p>
        )}
        <FormActions>
          <Button
            variant="ghost"
            onClick={() => navigate(base === null ? REGISTER : `${REGISTER}/${base.id}`)}
          >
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

const StoredAdjustment = ({ id }: { id: string }): JSX.Element => {
  const t = useT();
  const { data: adjustment, error, isFetching, refetch } = useStockAdjustment(id);
  // The form opens when the edit is first offered, and is then kept with what was typed on it.
  const [kept, setKept] = useState(false);

  if (adjustment === undefined) {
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
  const act = actOf(adjustment, 'edit');
  // Fails closed: no form for what the server does not offer this reader.
  if (act?.enabled !== true && !kept) {
    return (
      <PageContainer>
        <EmptyState
          title={t(`${E}.notEditable`)}
          {...(act === undefined || act.reason === null
            ? {}
            : { description: t(`${P}.reasons.${act.reason}`) })}
          action={
            <Link to={`${REGISTER}/${adjustment.id}`} className={LINK}>
              {adjustment.number ?? t(stockAdjustmentUnnumberedKey(adjustment.status))}
            </Link>
          }
        />
      </PageContainer>
    );
  }
  if (!kept) setKept(true);
  return (
    <EditorForm
      adjustment={adjustment}
      behind={
        error === null
          ? null
          : { words: t(`${E}.unread`), fetching: isFetching, retry: () => void refetch() }
      }
    />
  );
};

/** Keyed by the draft it changes, so nothing typed outlives the adjustment it was typed on. */
export const StockAdjustmentEditorPage = (): JSX.Element => {
  const { id } = useParams<{ id?: string }>();
  if (id !== undefined) return <StoredAdjustment key={id} id={id} />;
  return <EditorForm adjustment={null} behind={null} />;
};
