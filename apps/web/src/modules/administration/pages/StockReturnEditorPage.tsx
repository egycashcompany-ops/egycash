// A stock return's editor «مرتجع صرف» (P6 plan §4.1, §9.4; P6.W4b): what came back of one posted stock issue,
// how much of each line, in what condition and why, and who brought it. One form for the two routes, a new
// return and a stored draft, written after the supplier return's editor (`SupplierReturnEditorPage.tsx`), and
// after the stock issue's for the person it names, with their form rules: Save stays enabled and names what is
// missing, a refusal is said above the form and beside what it names, and a stale save rebases the form on the
// draft as it now is.
//
// IT STARTS FROM AN ISSUE, which its address names and a draft keeps for good, so it is text. The lines are
// what may still come back of it, with what the draft holds beside them: none is added, none is taken off, and
// one left empty did not come back and is not saved. An issue of which all came back starts none. Once the
// form is open no later reading closes it.
//
// WHOEVER BROUGHT THE GOODS starts with the issue's recipient, and is anybody the box finds. The recipient may
// have left since, and the box finds only who works here today: once it is emptied, a button under it names
// them again, and another whom the draft itself names where that is somebody else.
//
// WHAT MAY STILL COME BACK is the newest reading's, on a draft too: other returns of the issue may be posted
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
// and takes them nowhere (`editor-save.ts`). A new return's save that no answer came to may have made a draft,
// which another press would write twice: the alert says so, and links to the issue's draft returns. An answer
// with no body (204) says the return is out of the reader's reach, so they go to the department's home.
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ErrorCodes,
  type AdministrationIssueReturnableLinesDto,
  type AdministrationStockReturnDetailDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useCan } from '../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { ApiError } from '../../../shared/lib/api-client';
import { formatNumber, localized } from '../../../shared/lib/format';
import { Button } from '../../../shared/ui/Button';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { Field, Form, FormActions, Textarea } from '../../../shared/ui/form';
import { MissingFieldsBanner, useRequiredFields } from '../../../shared/ui/required-fields';
import { EmptyState } from '../../../shared/ui/states/EmptyState';
import { LoadingState } from '../../../shared/ui/states/LoadingState';
import { useIssueReturnableLines } from '../api/stock-issues-queries';
import {
  useCreateStockReturn,
  useRereadStockReturn,
  useStockReturn,
  useUpdateStockReturn,
} from '../api/stock-returns-queries';
import { isolatedLabel } from '../components/DocumentAttachments';
import { Fact } from '../components/DocumentFacts';
import { EmployeePicker } from '../components/EmployeePicker';
import { RecordErrorState } from '../components/RecordErrorState';
import {
  DraftAlert,
  DraftShut,
  DraftUnread,
  whyNotEditable,
  type Behind,
} from '../components/StockDraftParts';
import { nameOfStockReturn, sayStockReturnOutcome } from '../components/StockReturnActionDialogs';
import {
  StockReturnLineFields,
  type StockReturnBox,
  type StockReturnLineWords,
} from '../components/StockReturnLineFields';
import { sayLateRefusal, useEditorSave } from '../components/editor-save';
import { REQUEST_TEXT_MAX } from '../lib/purchase-request-form';
import { actOf } from '../lib/purchase-request-view';
import { isStaleRefusal, maybeStored } from '../lib/refusals';
import { stockAdjustmentUnnumberedKey } from '../lib/stock-adjustment-view';
import {
  leftToComeBack,
  newStockReturnForm,
  rebaseStockReturn,
  returnerFrom,
  sentStockReturnLines,
  stockReturnCards,
  stockReturnChanges,
  stockReturnCreateBody,
  stockReturnErrors,
  stockReturnFormFrom,
  stockReturnRefusalStands,
  withStockReturnLine,
  type StockReturnForm,
  type StockReturnLineErrors,
  type StockReturnLineForm,
} from '../lib/stock-return-form';
import {
  stockReturnRefusalAlert,
  stockReturnRefusalAt,
  stockReturnRefusalSentence,
  stockReturnRefusalWords,
  type StockReturnRefusalPlace,
} from '../lib/stock-return-refusals';
import { postedIssuesPath } from '../lib/stock-return-view';

const P = 'administration.stockReturns';
const E = 'administration.stockReturns.editor';
/** What a return to a supplier says is said of a return to the store in the same words, where it can be. */
const BACK = 'administration.supplierReturns.editor';
/** What every stock document says alike is said in the adjustment's words. */
const STOCK = 'administration.stockAdjustments';
const REGISTER = '/administration/stock-returns';
const ISSUES = '/administration/stock-issues';
const READS_ISSUES = 'administrationStockIssue.view';

const LINK = 'text-sm font-medium text-brand-700 underline dark:text-brand-300';
const MUTED = 'text-sm text-slate-500 dark:text-slate-400';

/** The boxes of a line that Save waits for, each with the name the missing-fields banner gives it. */
const HOLDS: readonly { box: StockReturnBox; label: string }[] = [
  { box: 'qty', label: `${STOCK}.lines.qty` },
  { box: 'condition', label: `${P}.lines.condition` },
  { box: 'reasonCode', label: 'administration.supplierReturns.lines.reasonCode' },
];
const holds = (wrong: StockReturnLineErrors | undefined, box: StockReturnBox): boolean =>
  wrong !== undefined && (box === 'qty' ? wrong.qty !== null : wrong[box]);

/** The issue a return is written on, whether the return is written yet or not. */
type OfIssue = Pick<
  AdministrationStockReturnDetailDto,
  'departmentName' | 'stockIssueId' | 'stockIssueNumber' | 'warehouse'
> & {
  /** The store's branch, which a stored draft names and what may still come back does not. */
  branchName?: AdministrationStockReturnDetailDto['branchName'];
};

/** What the form holds as it opens: a stored draft's own, or what a new return starts with. */
type Opens =
  | {
      stockReturn: AdministrationStockReturnDetailDto;
      reading: AdministrationIssueReturnableLinesDto | null;
    }
  | { stockReturn: null; reading: AdministrationIssueReturnableLinesDto };

const EditorForm = ({
  opens: { stockReturn, reading },
  issue,
  leftUnread,
  behind,
}: {
  /**
   * The draft as it was last read, or null for a new return; and what may still come back of its issue, as
   * last read, or null where that was never answered.
   */
  opens: Opens;
  issue: OfIssue;
  /** The last reading of that failed, or none was answered yet: its figures may be old, or missing. */
  leftUnread: boolean;
  behind: Behind | null;
}): JSX.Element => {
  const t = useT();
  const can = useCan();
  const navigate = useNavigate();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  // The draft the next Save is judged against: the one the page opened, or the one a stale save re-read.
  // A re-read underneath with no refusal (a realtime signal) leaves the typing alone.
  const [base, setBase] = useState(stockReturn);
  const [form, setForm] = useState<StockReturnForm>(() =>
    stockReturn === null ? newStockReturnForm(reading) : stockReturnFormFrom(stockReturn),
  );
  const [failure, setFailure] = useState<unknown>(null);
  /** A stale save's re-read failed: the form still stands on the draft it was opened on. */
  const [rereadFailed, setRereadFailed] = useState(false);
  const [rereading, setRereading] = useState(false);
  /** What each edit sent whose answer never came: the server may hold it all the same. */
  const [unanswered, setUnanswered] = useState<readonly StockReturnForm[]>([]);
  /** What the refused save sent: its refusal names a line by its place among them. */
  const [sent, setSent] = useState<readonly StockReturnLineForm[]>([]);
  const alertRef = useRef<HTMLDivElement | null>(null);
  const create = useCreateStockReturn();
  const update = useUpdateStockReturn();
  const reread = useRereadStockReturn();
  const { once, stillHere } = useEditorSave();

  // Save is pressed at the form's foot, below up to a hundred lines: each new refusal is brought into
  // view, as the missing-fields banner does for its own.
  useEffect(() => {
    if (failure !== null) alertRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [failure]);

  // The draft as it was last known: the page's reading, unless what this form was answered is newer.
  const current =
    base !== null && stockReturn !== null && stockReturn.version >= base.version
      ? stockReturn
      : base;
  /** Why Save cannot be pressed: a word over it, and the whole in the red box. */
  const whyNot = whyNotEditable(current, {
    notEditable: t(`${E}.notEditable`),
    reason: (reason) => t(`${P}.reasons.${reason}`),
    movedOn: (status) => t(`${E}.movedOn`, { status: t(`administration.postingStatus.${status}`) }),
  });

  // ── What the form shows ──
  const left = leftToComeBack(reading, current);
  const shown: StockReturnForm = { ...form, lines: stockReturnCards(form, reading, base) };
  /**
   * Whom the box may name again once it is emptied, for it may find neither: whoever received the goods, and
   * whom the draft itself names where that is somebody else, or where nobody read who received them.
   */
  const recipient = reading === null ? null : returnerFrom(reading);
  const named = base === null ? null : stockReturnFormFrom(base).returner;
  const again = [
    { word: 'recipientAgain', who: recipient },
    { word: 'returnerAgain', who: named?.id === recipient?.id ? null : named },
  ].flatMap(({ word, who }) => (who === null ? [] : [{ word, who }]));

  const errors = stockReturnErrors(shown, { base, left, unread: leftUnread });
  const required = useRequiredFields([
    {
      key: 'returner',
      label: t(`${P}.fields.returnedBy`),
      ok: shown.returner.id !== '',
    },
    ...shown.lines.flatMap(({ issueLineId }, index) =>
      HOLDS.map(({ box, label }) => ({
        key: `${box}-${issueLineId}`,
        label: t('administration.rfqs.quotations.lines.box', {
          n: formatNumber(index + 1, locale),
          label: t(label),
        }),
        ok: !holds(errors.get(issueLineId), box),
      })),
    ),
  ]);

  // ── What the last save was refused for ──
  // What the reader has answered since is said no more, and once all of it is, neither is the alert:
  // only the next save can say whether that was enough.
  const refused = stockReturnRefusalWords(failure);
  const words = refused.filter(stockReturnRefusalStands(sent, shown));
  const wordAt = (place: StockReturnRefusalPlace): string | undefined => {
    const word = stockReturnRefusalAt(words, place);
    return word === undefined ? undefined : stockReturnRefusalSentence(word, locale, t);
  };
  /** What was refused of a card, found by the issue's line: a card's place is not its place in the body. */
  const wordsOf = (issueLineId: string): StockReturnLineWords => {
    const line = sent.findIndex((one) => one.issueLineId === issueLineId);
    return { line: wordAt({ line, part: 'issueLineId' }), qty: wordAt({ line, part: 'qty' }) };
  };
  /** What a refusal calls a line that was sent: its item, for its number there is not its card's. */
  const itemsOf =
    (lines: readonly StockReturnLineForm[]) =>
    (index: number): string | undefined => {
      const line = lines[index];
      return line === undefined ? undefined : isolatedLabel(localized(line.itemName, locale));
    };
  /**
   * All that a save was refused for. What it could not find is no more than that in the code's own words, and
   * one of them is whoever returned the goods, whose place another may take.
   */
  const whyRefused = (
    error: unknown,
    options: Parameters<typeof stockReturnRefusalAlert>[3],
  ): string =>
    error instanceof ApiError && error.code === ErrorCodes.NOT_FOUND
      ? t(`${E}.notFound`)
      : stockReturnRefusalAlert(error, locale, t, options);
  /** A new return that may be saved already: the issue's draft returns show it. */
  const lost = base === null && failure !== null && maybeStored(failure);
  const alert = ((): string | null => {
    if (whyNot !== null) return whyNot.whole;
    if (failure === null || (refused.length > 0 && words.length === 0)) return null;
    if (lost) return t(`${E}.recordUnknown`);
    // A stale save says the form was rebased only once it was; a re-read that failed says that.
    if (isStaleRefusal(failure)) return t(rereadFailed ? `${E}.staleUnread` : `${E}.stale`);
    // A line's own words are said here too, by its item: its card may be far up a long form.
    return whyRefused(failure, {
      shown: (place) => stockReturnRefusalAt(words, place) === undefined,
      itemName: itemsOf(sent),
    });
  })();

  // ── The save ──
  // Someone saved the draft since it was opened: lay the reader's own changes over it as it now is, so
  // the next Save carries its version and never undoes the other save. The boxes stay open while the
  // save and the re-read are out, so the form merged is the one that stands when the answer comes, not the
  // one the press sent. "Someone" may be this reader, by a save whose answer never came. A re-read that
  // fails leaves the form as it stands, and the alert offers it again.
  const rebase = async (judgedOn: AdministrationStockReturnDetailDto): Promise<void> => {
    setRereading(true);
    const fresh = await reread(judgedOn.id).catch(() => null);
    setRereading(false);
    setRereadFailed(fresh === null);
    if (fresh === null) return;
    setBase(fresh);
    const [opened, now] = [stockReturnFormFrom(judgedOn), stockReturnFormFrom(fresh)];
    setForm((typed) => rebaseStockReturn(opened, typed, now, unanswered));
    setUnanswered([]);
  };

  const done = (
    outcome: string,
    answered: AdministrationStockReturnDetailDto | undefined,
  ): void => {
    sayStockReturnOutcome(t, t(outcome), answered);
    if (!stillHere()) return;
    navigate(answered === undefined ? '/administration' : `${REGISTER}/${answered.id}`);
  };
  /**
   * Why a save was refused: said on the page, or once the reader left it as any late refusal is. It names
   * then the return by its issue, and the item of a line, for no card is left to say it beside.
   */
  const refuse = (error: unknown, lines: readonly StockReturnLineForm[]): false => {
    if (stillHere()) setFailure(error);
    else {
      sayLateRefusal(t, error, {
        act: t(base === null ? `${E}.newTitle` : `${P}.acts.edit`),
        of: nameOfStockReturn(base ?? { number: null, stockIssueNumber: issue.stockIssueNumber }),
        words: whyRefused(error, { itemName: itemsOf(lines) }),
        unknown: base === null ? t(`${E}.recordUnknown`) : undefined,
        unanswered: unanswered.length > 0,
      });
    }
    return false;
  };
  /** Keeps what a save sends, for its refusal to be found again on the form. */
  const sending = (): StockReturnLineForm[] => {
    const lines = sentStockReturnLines(shown);
    setSent(lines);
    return lines;
  };
  /** The two saves, each answering whether it was taken. */
  const saveNew = async (): Promise<boolean> => {
    const lines = sending();
    try {
      done(
        'administration.rfqs.created',
        await create.mutateAsync(stockReturnCreateBody(issue.stockIssueId, shown)),
      );
      return true;
    } catch (error) {
      return refuse(error, lines);
    }
  };
  const saveStored = async (judgedOn: AdministrationStockReturnDetailDto): Promise<boolean> => {
    const changes = stockReturnChanges(shown, judgedOn);
    if (unanswered.length === 0 && Object.keys(changes).length === 0) {
      navigate(`${REGISTER}/${judgedOn.id}`);
      return true;
    }
    const lines = sending();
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

  // Read again as nothing at all, which the cards kept with what was typed do not show by themselves. A
  // reading that failed says that it did, above.
  const nothingLeft = reading !== null && reading.lines.length === 0 && !leftUnread;
  const backTo =
    base !== null
      ? `${REGISTER}/${base.id}`
      : can(READS_ISSUES)
        ? `${ISSUES}/${issue.stockIssueId}`
        : REGISTER;

  return (
    <PageContainer>
      <PageHeader
        title={t(base === null ? `${E}.newTitle` : `${P}.acts.edit`)}
        breadcrumbs={[
          { label: t('administration.module.title'), to: '/administration' },
          { label: t('administration.nav.stockReturns'), to: REGISTER },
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
                      to: `${REGISTER}?status=draft&stockIssueId=${issue.stockIssueId}`,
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
          <DraftUnread mark={{ 'data-stock-return-unread': '' }} behind={behind} />
        )}

        <Card>
          <CardHeader title={t(`${P}.sections.return`)} />
          <CardBody className="space-y-4">
            <dl className="grid gap-x-6 sm:grid-cols-2">
              <Fact label={t(`${P}.fields.issue`)} value={issue.stockIssueNumber} mono />
              <Fact
                label={t('administration.stockIssues.fields.department')}
                value={
                  issue.departmentName === null ? null : localized(issue.departmentName, locale)
                }
              />
              <Fact
                label={t(`${STOCK}.fields.warehouse`)}
                value={localized(issue.warehouse.name, locale)}
                auto
              />
              <Fact label={t(`${STOCK}.fields.warehouseCode`)} value={issue.warehouse.code} mono />
              {issue.branchName !== undefined && (
                <Fact
                  label={t(`${STOCK}.fields.branch`)}
                  value={localized(issue.branchName, locale)}
                />
              )}
            </dl>
            <div className="space-y-2">
              <Field
                label={t(`${P}.fields.returnedBy`)}
                required
                missing={required.isMissing('returner')}
              >
                <EmployeePicker
                  of="stockReturn"
                  value={shown.returner.id}
                  valueLabel={shown.returner.label}
                  onChange={(id, label) =>
                    setForm((prev) => ({ ...prev, returner: { id, label } }))
                  }
                  searchLabel={t(`${P}.fields.returnedBy`)}
                />
              </Field>
              {shown.returner.id === '' && again.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {/* A long name takes a second line on a narrow screen, and the button grows with it. */}
                  {again.map(({ word, who }) => (
                    <Button
                      key={word}
                      size="sm"
                      variant="secondary"
                      className="!h-auto min-h-8 py-1"
                      data-stock-return-again={word}
                      onClick={() => setForm((prev) => ({ ...prev, returner: who }))}
                    >
                      {t(`${E}.${word}`, { name: isolatedLabel(who.label) })}
                    </Button>
                  ))}
                </div>
              )}
            </div>
            <Field label={t(`${STOCK}.fields.notes`)} htmlFor="stock-return-notes">
              <Textarea
                id="stock-return-notes"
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
            {(nothingLeft || shown.lines.length === 0) && (
              <p className={MUTED}>{t(`${P}.${nothingLeft ? 'editor.nothingLeft' : 'noLines'}`)}</p>
            )}
            {shown.lines.length > 0 && (
              <>
                <p className={MUTED}>{t(`${BACK}.linesHint`)}</p>
                <ol className="space-y-3">
                  {shown.lines.map((line, index) => (
                    <StockReturnLineFields
                      key={line.issueLineId}
                      line={line}
                      n={formatNumber(index + 1, locale)}
                      left={left(line)}
                      unitNow={
                        current?.lines.find(({ issueLineId }) => issueLineId === line.issueLineId)
                          ?.unitNow ?? null
                      }
                      errors={errors.get(line.issueLineId)}
                      words={wordsOf(line.issueLineId)}
                      isMissing={(box) => required.isMissing(`${box}-${line.issueLineId}`)}
                      onChange={(change) =>
                        setForm((prev) => withStockReturnLine(prev, line, change))
                      }
                    />
                  ))}
                </ol>
              </>
            )}
          </CardBody>
        </Card>

        {whyNot !== null && (
          <p className="text-end text-sm text-red-600 dark:text-red-400" data-stock-return-held="">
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

/** Nothing to return here: why, and the issue or the issues to go to, for whoever may open them. */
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
        {...(can(READS_ISSUES)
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

/** Whether what may come back could not be read because the issue is not posted: no retry would mend that. */
const isNotPosted = (error: unknown): boolean =>
  stockReturnRefusalWords(error).some(({ key }) => key === `${P}.refusals.notPosted`);

const NewReturn = ({ stockIssueId }: { stockIssueId: string }): JSX.Element => {
  const t = useT();
  const left = useIssueReturnableLines(stockIssueId, true);
  // The form opens on what may come back, and is then kept with what was typed on it, whatever is left then.
  const [kept, setKept] = useState(false);
  const reading = left.data;
  const starts = reading !== undefined && reading.lines.length > 0;
  if (starts && !kept) setKept(true);

  if (reading === undefined || (!starts && !kept)) {
    const record = {
      to: `${ISSUES}/${stockIssueId}`,
      label: t('administration.stockIssues.editor.record'),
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
      opens={{ stockReturn: null, reading }}
      issue={reading}
      leftUnread={left.error !== null}
      behind={
        left.error === null
          ? null
          : {
              words: t(`${BACK}.returnableUnread`),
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
  const read = useStockReturn(id);
  const stockReturn = read.data;
  const act = stockReturn === undefined ? undefined : actOf(stockReturn, 'edit');
  const offered = act?.enabled === true;
  // The record says nothing of the issue's lines that the draft has not, so what may still come back is read
  // beside it.
  const left = useIssueReturnableLines(stockReturn?.stockIssueId ?? '', offered);
  // The form opens when the edit is first offered, and is then kept with what was typed on it.
  const [kept, setKept] = useState(false);

  if (stockReturn === undefined) {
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
          to: `${REGISTER}/${stockReturn.id}`,
          label: stockReturn.number ?? t(stockAdjustmentUnnumberedKey(stockReturn.status)),
        }}
      />
    );
  }
  // Its own lines are on the record: a reading of what may come back that failed is said over them, and that
  // they are not all, where none was ever answered.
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
      opens={{ stockReturn, reading: left.data ?? null }}
      issue={stockReturn}
      leftUnread={leftUnread}
      behind={
        !unread && !leftBehind
          ? null
          : {
              words: t(
                unread
                  ? `${E}.unread`
                  : neverRead
                    ? `${E}.returnableNeverRead`
                    : `${BACK}.returnableUnread`,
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
export const StockReturnEditorPage = (): JSX.Element => {
  const t = useT();
  const { id } = useParams<{ id?: string }>();
  const [sp] = useSearchParams();
  if (id !== undefined) return <StoredReturn key={id} id={id} />;
  const stockIssueId = sp.get('stockIssueId') ?? '';
  if (stockIssueId === '') {
    return (
      <NothingToReturn
        title={t(`${E}.startsFromIssue`)}
        to={postedIssuesPath()}
        label={t(`${P}.postedIssues`)}
      />
    );
  }
  return <NewReturn key={stockIssueId} stockIssueId={stockIssueId} />;
};
