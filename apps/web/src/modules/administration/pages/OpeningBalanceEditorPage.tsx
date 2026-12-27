// An opening balance's editor (P5 plan §9.4; P5.W2): what was counted in a store before the system kept its
// stock, and what one unit of it cost. One form for the two routes, a new opening and a stored draft, written
// after the stock adjustment's editor (`StockAdjustmentEditorPage.tsx`) with its form rules: Save stays
// enabled and names what is missing, a refusal is said above the form and beside what it names, and a stale
// save rebases the form on the draft as it now is.
//
// TWO SENTENCES STAND ON IT whatever is typed, for the server can say neither in time. Whoever writes or
// edits an opening does not post it, so somebody else must be there to; and what came on a purchase order
// whose receipt is not posted yet is left out, for posting that receipt adds it.
//
// THE COUNT DATE IS ASKED FOR, never filled in: the day of the count is the writer's to say, and a later one
// than today is refused here as the server refuses it. So is one whose year is not in four digits, which the
// box takes for another century's.
//
// AN ITEM STANDS ONCE. A second line of it is said before any save, and holds it: two openings of one item
// would be two answers to how many were counted.
//
// THE STORE IS CHOSEN ONCE, among those its writer may open; a stored draft keeps its own for good, so it is
// text there.
//
// A SAVE THAT CHANGES NOTHING IS NOT SENT: whoever saves an opening no longer posts it, so an untouched draft
// goes back to its record, and nothing is said to be saved. After a save that no answer came to, one is sent
// all the same: that one may have landed, and the draft hold what was put back here.
//
// WHAT IS TYPED STAYS until a save is taken or the reader leaves, though the draft be posted or cancelled
// elsewhere: a red box says so, with a link to its record, and Save is disabled under a short word of why.
//
// ONE PRESS SENDS ONE SAVE, and one answered after the reader left says what became of it, taken or refused,
// and takes them nowhere (`editor-save.ts`). A NEW OPENING WHOSE SAVE WAS NOT ANSWERED may be a draft
// already, which another press would write twice: the alert says so, and links to the drafts. An answer with
// no body (204) says the opening is out of the reader's reach, so they go to the department's home.
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { cairoYmd, type AdministrationOpeningBalanceDetailDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { formatNumber, localized } from '../../../shared/lib/format';
import { Button } from '../../../shared/ui/Button';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { Field, Form, FormActions, Input, Textarea } from '../../../shared/ui/form';
import { PlusIcon } from '../../../shared/ui/icons';
import { MissingFieldsBanner, useRequiredFields } from '../../../shared/ui/required-fields';
import { LoadingState } from '../../../shared/ui/states/LoadingState';
import {
  useCreateOpeningBalance,
  useOpeningBalance,
  useRereadOpeningBalance,
  useUpdateOpeningBalance,
} from '../api/opening-balances-queries';
import { isolatedLabel } from '../components/DocumentAttachments';
import { nameOfOpening, sayOpeningBalanceOutcome } from '../components/OpeningBalanceActionDialogs';
import { OpeningBalanceLineFields } from '../components/OpeningBalanceLineFields';
import { RecordErrorState } from '../components/RecordErrorState';
import {
  DraftAlert,
  DraftShut,
  DraftStore,
  DraftUnread,
  capTone,
  whyNotEditable,
  type Behind,
} from '../components/StockDraftParts';
import { WarehousePicker } from '../components/WarehousePicker';
import { sayLateRefusal, useEditorSave } from '../components/editor-save';
import {
  afterToday,
  countDateReady,
  newOpeningLine,
  openingChanges,
  openingCreateBody,
  openingFormFrom,
  openingLineReady,
  openingRefusalStands,
  rebaseOpeningAfterStale,
  repeatedItems,
  shortYear,
  type OpeningForm,
  type OpeningLineForm,
  type SentOpening,
} from '../lib/opening-balance-form';
import { MAX_LINES, REQUEST_TEXT_MAX } from '../lib/purchase-request-form';
import { actOf } from '../lib/purchase-request-view';
import {
  isStaleRefusal,
  maybeStored,
  openingRefusalAlert,
  openingRefusalAt,
  openingRefusalWords,
  type OpeningRefusalPlace,
} from '../lib/refusals';
import { stockAdjustmentUnnumberedKey } from '../lib/stock-adjustment-view';

const P = 'administration.openingBalances';
const E = 'administration.openingBalances.editor';
/** What every stock document says alike is said in the adjustment's words. */
const STOCK = 'administration.stockAdjustments';
const REQUEST = 'administration.purchaseRequests';
const REGISTER = '/administration/stock/opening-balances';

const NOTE =
  'rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-200';

const EditorForm = ({
  opening,
  behind,
}: {
  /** The draft as it was last read; null for a new opening. */
  opening: AdministrationOpeningBalanceDetailDto | null;
  behind: Behind | null;
}): JSX.Element => {
  const t = useT();
  const navigate = useNavigate();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  // The draft the next Save is judged against: the one the page opened, or the one a stale save re-read.
  // A re-read underneath with no refusal (a realtime signal) leaves the typing alone.
  const [base, setBase] = useState(opening);
  const [form, setForm] = useState<OpeningForm>(() => openingFormFrom(opening));
  const [failure, setFailure] = useState<unknown>(null);
  /** A stale save's re-read failed: the form still stands on the draft it was opened on. */
  const [rereadFailed, setRereadFailed] = useState(false);
  const [rereading, setRereading] = useState(false);
  /** What each edit sent whose answer never came: the server may hold it all the same. */
  const [unanswered, setUnanswered] = useState<readonly OpeningForm[]>([]);
  /** What the refused save sent: its refusal names a line by its place there. */
  const [sent, setSent] = useState<SentOpening>({ store: null, asOfDate: '', lines: [] });
  const added = useRef(0);
  const alertRef = useRef<HTMLDivElement | null>(null);
  const capRef = useRef<HTMLParagraphElement | null>(null);
  const create = useCreateOpeningBalance();
  const update = useUpdateOpeningBalance();
  const reread = useRereadOpeningBalance();
  const { once, stillHere } = useEditorSave();

  // Save is pressed at the form's foot, below up to a hundred lines: each new refusal is brought into
  // view, as the missing-fields banner does for its own.
  useEffect(() => {
    if (failure !== null) alertRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [failure]);

  // The draft as it was last known: the page's reading, unless what this form was answered is newer.
  const current =
    base !== null && opening !== null && opening.version >= base.version ? opening : base;
  const whyNot = whyNotEditable(current, {
    notEditable: t(`${E}.notEditable`),
    reason: (reason) => t(`${P}.reasons.${reason}`),
    movedOn: (status) => t(`${E}.movedOn`, { status: t(`administration.postingStatus.${status}`) }),
  });

  const setLines = (press: (lines: OpeningLineForm[]) => OpeningLineForm[]): void =>
    setForm((prev) => ({ ...prev, lines: press(prev.lines) }));
  const addLine = (): void => {
    added.current += 1;
    const line = newOpeningLine(added.current);
    setLines((lines) => [...lines, line]);
  };

  const now = new Date();
  const repeated = repeatedItems(form.lines);
  const required = useRequiredFields([
    ...(base === null
      ? [{ key: 'store', label: t(`${STOCK}.fields.warehouse`), ok: form.store !== null }]
      : []),
    {
      key: 'asOfDate',
      label: t(`${P}.fields.asOfDate`),
      ok: countDateReady(form.asOfDate, now),
    },
    ...form.lines.flatMap((line, index) => {
      const ready = openingLineReady(line, repeated);
      const n = formatNumber(index + 1, locale);
      return (
        [
          ['item', `${STOCK}.lines.item`],
          ['qty', `${STOCK}.lines.qty`],
          ['unitCost', 'administration.stock.movements.columns.unitCost'],
        ] as const
      ).map(([box, label]) => ({
        key: `${box}-${line.key}`,
        label: t('administration.rfqs.quotations.lines.box', { n, label: t(label) }),
        ok: ready[box],
      }));
    }),
  ]);

  // ── What the last save was refused for ──
  // What the reader has answered since is said no more, and once all of it is, neither is the alert:
  // only the next save can say whether that was enough.
  const refused = openingRefusalWords(failure);
  const words = refused.filter(openingRefusalStands(sent, form));
  const wordAt = (place: OpeningRefusalPlace): string | undefined => {
    const word = openingRefusalAt(words, place);
    return word === undefined ? undefined : t(word.key);
  };
  /** What is wrong with a line's item: that an earlier line has it, or what it was refused for. */
  const itemWord = (key: string): string | undefined => {
    if (repeated.has(key)) return t(`${P}.refusals.duplicateItem`);
    const place = { line: sent.lines.findIndex((one) => one.key === key), part: 'itemId' } as const;
    return openingRefusalAt(words, place)?.key === `${P}.refusals.unitChanged`
      ? t(`${E}.pickAgain`)
      : wordAt(place);
  };
  /** What a refusal calls a line that was sent: its item, for its number may be another line's by now. */
  const itemsOf =
    (lines: readonly OpeningLineForm[]) =>
    (index: number): string | undefined => {
      const name = lines[index]?.itemName ?? null;
      return name === null ? undefined : isolatedLabel(localized(name, locale));
    };
  /** A new opening that may be saved already: the drafts show it. */
  const lost = base === null && failure !== null && maybeStored(failure);
  const alert = ((): string | null => {
    if (whyNot !== null) return whyNot.whole;
    if (failure === null || (refused.length > 0 && words.length === 0)) return null;
    if (lost) return t(`${E}.recordUnknown`);
    // A stale save says the form was rebased only once it was; a re-read that failed says that.
    if (isStaleRefusal(failure)) return t(rereadFailed ? `${E}.staleUnread` : `${E}.stale`);
    // An item counted in another unit since is named here too: the code's own sentence speaks of an
    // approval, and of the quantity alone. Beside its line stands what to do.
    return openingRefusalAlert(failure, locale, t, {
      shown: (place) =>
        'warehouse' in place
          ? base === null
          : openingRefusalAt(words, place)?.key !== `${P}.refusals.unitChanged`,
      itemName: itemsOf(sent.lines),
    });
  })();

  // ── The save ──
  // Someone saved the draft since it was opened: lay the reader's own changes over it as it now is, so
  // the next Save carries its version and never undoes the other save. The boxes stay open while the
  // save and the re-read are out, so the form merged is the one held when the answer comes, not the one
  // the press sent. "Someone" may be this reader, by a save whose answer never came. A re-read that
  // fails leaves the form as it stands, and the alert offers it again.
  const rebase = async (judgedOn: AdministrationOpeningBalanceDetailDto): Promise<void> => {
    setRereading(true);
    const fresh = await reread(judgedOn.id).catch(() => null);
    setRereading(false);
    setRereadFailed(fresh === null);
    if (fresh === null) return;
    setBase(fresh);
    setForm((held) =>
      rebaseOpeningAfterStale(openingFormFrom(judgedOn), held, openingFormFrom(fresh), unanswered),
    );
    setUnanswered([]);
  };

  const done = (
    outcome: string,
    answered: AdministrationOpeningBalanceDetailDto | undefined,
  ): void => {
    sayOpeningBalanceOutcome(t, t(outcome), answered);
    if (!stillHere()) return;
    navigate(answered === undefined ? '/administration' : `${REGISTER}/${answered.id}`);
  };
  /**
   * Why a save was refused: said on the page, or once the reader left it as any late refusal is. It names
   * then the opening, a draft by its store, and the item of a line, for no card is left to say it beside.
   */
  const refuse = (error: unknown): false => {
    if (stillHere()) setFailure(error);
    else {
      const about = base ?? (form.store === null ? null : { number: null, warehouse: form.store });
      sayLateRefusal(t, error, {
        act: t(base === null ? `${P}.create` : `${E}.editTitle`),
        of: about === null ? null : nameOfOpening(about, locale),
        words: openingRefusalAlert(error, locale, t, { itemName: itemsOf(form.lines) }),
        unknown: base === null ? t(`${E}.recordUnknown`) : undefined,
        unanswered: unanswered.length > 0,
      });
    }
    return false;
  };
  /** The two saves, each answering whether it was taken. */
  const saveNew = async (): Promise<boolean> => {
    setSent(form);
    try {
      done('administration.rfqs.created', await create.mutateAsync(openingCreateBody(form)));
      return true;
    } catch (error) {
      return refuse(error);
    }
  };
  const saveStored = async (judgedOn: AdministrationOpeningBalanceDetailDto): Promise<boolean> => {
    const changes = openingChanges(form, judgedOn);
    if (unanswered.length === 0 && Object.keys(changes).length === 0) {
      navigate(`${REGISTER}/${judgedOn.id}`);
      return true;
    }
    setSent({ ...form, lines: changes.lines === undefined ? [] : form.lines });
    try {
      const body = { ...changes, version: judgedOn.version };
      done(`${P}.updated`, await update.mutateAsync({ id: judgedOn.id, body }));
      return true;
    } catch (error) {
      if (maybeStored(error)) setUnanswered((prev) => [...prev, form]);
      // The stale sentence is said once the re-read has answered, rebased or not.
      if (isStaleRefusal(error) && stillHere()) await rebase(judgedOn);
      return refuse(error);
    }
  };
  // No press adds a line past the most a draft takes, but a stale save's merge can hold more, what each
  // side added. The contract refuses such a save whole, with no word to say why, so none is sent.
  const full = form.lines.length >= MAX_LINES;
  const over = form.lines.length > MAX_LINES;
  const save = async (): Promise<void> => {
    if (whyNot !== null) return;
    if (over) {
      capRef.current?.focus();
      return;
    }
    await once(() => {
      setFailure(null);
      setRereadFailed(false);
      return base === null ? saveNew() : saveStored(base);
    });
  };

  const storeWord = wordAt({ warehouse: true });
  const dateWord = ((): string | undefined => {
    if (afterToday(form.asOfDate, now)) return t(`${P}.refusals.future`);
    // Once Save has asked for the day, and not before: every year is a short one while it is typed.
    return shortYear(form.asOfDate) && required.isMissing('asOfDate')
      ? t(`${E}.shortYear`)
      : wordAt({ date: true });
  })();

  return (
    <PageContainer>
      <PageHeader
        title={t(base === null ? `${P}.create` : `${E}.editTitle`)}
        breadcrumbs={[
          { label: t('administration.module.title'), to: '/administration' },
          { label: t('administration.nav.stock'), to: '/administration/stock' },
          { label: t(`${P}.title`), to: REGISTER },
          {
            label:
              current === null
                ? t(`${REQUEST}.editor.newCrumb`)
                : (current.number ?? t(stockAdjustmentUnnumberedKey(current.status))),
          },
        ]}
      />

      <Form onSubmit={required.guard(save)}>
        <p role="note" data-opening-note="prepares" className={NOTE}>
          {t(`${P}.reasons.separationOfDuties`)}
        </p>
        <MissingFieldsBanner missing={required.missing} attempt={required.attempt} />
        {alert !== null && (
          <DraftAlert
            ref={alertRef}
            words={alert}
            links={[
              // The register keeps its last filters on a bare address, and they may hide the draft.
              ...(lost ? [{ to: `${REGISTER}?status=draft`, label: t(`${P}.title`) }] : []),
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
        {behind !== null && !rereadFailed && (
          <DraftUnread mark={{ 'data-opening-unread': '' }} behind={behind} />
        )}

        <Card>
          <CardHeader title={t(`${P}.sections.opening`)} />
          <CardBody className="space-y-4">
            {base === null ? (
              <Field
                label={t(`${STOCK}.fields.warehouse`)}
                required
                missing={required.isMissing('store')}
                error={storeWord}
              >
                <WarehousePicker
                  writableFor="openingBalance"
                  value={form.store}
                  error={storeWord !== undefined}
                  searchLabel={t(`${STOCK}.fields.warehouse`)}
                  onChange={(store) => setForm((prev) => ({ ...prev, store }))}
                />
              </Field>
            ) : (
              <DraftStore mark={{ 'data-opening-store': '' }} store={base.warehouse} />
            )}
            <Field
              label={t(`${P}.fields.asOfDate`)}
              htmlFor="opening-as-of"
              required
              missing={required.isMissing('asOfDate')}
              error={dateWord}
            >
              <Input
                id="opening-as-of"
                type="date"
                dir="ltr"
                className="sm:max-w-xs"
                max={cairoYmd(now)}
                value={form.asOfDate}
                onChange={(e) => {
                  const asOfDate = e.target.value;
                  setForm((prev) => ({ ...prev, asOfDate }));
                }}
              />
            </Field>
            <Field label={t(`${STOCK}.fields.notes`)} htmlFor="opening-notes">
              <Textarea
                id="opening-notes"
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
            <p role="note" data-opening-note="onOrder" className={NOTE}>
              {t(`${E}.leaveOut`)}
            </p>
            {form.lines.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">{t(`${E}.noLines`)}</p>
            ) : (
              <ol className="space-y-3">
                {form.lines.map((line, index) => (
                  <OpeningBalanceLineFields
                    key={line.key}
                    line={line}
                    n={formatNumber(index + 1, locale)}
                    itemWord={itemWord(line.key)}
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
                <p ref={capRef} tabIndex={-1} className={capTone(over)}>
                  {t(`${E}.linesFull`)}
                </p>
              )}
            </div>
          </CardBody>
        </Card>

        {whyNot !== null && (
          <p className="text-end text-sm text-red-600 dark:text-red-400" data-opening-held="">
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

const StoredOpening = ({ id }: { id: string }): JSX.Element => {
  const t = useT();
  const { data: opening, error, isFetching, refetch } = useOpeningBalance(id);
  // The form opens when the edit is first offered, and is then kept with what was typed on it.
  const [kept, setKept] = useState(false);

  if (opening === undefined) {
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
  const act = actOf(opening, 'edit');
  // Fails closed: no form for what the server does not offer this reader.
  if (act?.enabled !== true && !kept) {
    return (
      <DraftShut
        title={t(`${E}.notEditable`)}
        reason={act === undefined || act.reason === null ? null : t(`${P}.reasons.${act.reason}`)}
        record={{
          to: `${REGISTER}/${opening.id}`,
          label: opening.number ?? t(stockAdjustmentUnnumberedKey(opening.status)),
        }}
      />
    );
  }
  if (!kept) setKept(true);
  return (
    <EditorForm
      opening={opening}
      behind={
        error === null
          ? null
          : { words: t(`${E}.unread`), fetching: isFetching, retry: () => void refetch() }
      }
    />
  );
};

/** Keyed by the draft it changes, so nothing typed outlives the opening it was typed on. */
export const OpeningBalanceEditorPage = (): JSX.Element => {
  const { id } = useParams<{ id?: string }>();
  if (id !== undefined) return <StoredOpening key={id} id={id} />;
  return <EditorForm opening={null} behind={null} />;
};
