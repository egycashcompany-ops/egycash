// A stock issue's editor «إذن صرف» (P6 plan §4.1, §9.4; P6.W3b): what goes out on one material request, how
// much of each line, and who takes it. One form for the two routes, a new issue and a stored draft, written
// after the supplier return's editor (`SupplierReturnEditorPage.tsx`), which starts from another document too,
// with the goods receipt's form rules: Save stays enabled and names what is missing, a refusal is said above
// the form and beside what it names, and a stale save rebases the form on the draft as it now is.
//
// IT STARTS FROM A REQUEST, which its address names and a draft keeps for good, so it is text. The lines are
// what is left to issue of it, with what the draft holds beside them: none is added, none is taken off, and
// one left empty is not given out and is not saved. A request with nothing left starts none. Once the form is
// open no later reading closes it.
//
// A NEW ISSUE STARTS FILLED (§9.4): the recipient with whoever asked, where the server names them; each
// quantity with the smaller of what is left and what the store holds. So it opens on a good reading that is
// not being asked again, and what a later one says moves nothing that stands in a box.
//
// WHAT IS LEFT HOLDS A SAVE, AND WHAT THE STORE HOLDS DOES NOT: the server refuses more than is left of a
// line, and a draft is saved with more than is on hand, which its posting refuses. Both are the newest
// reading's, on a draft too. A reading that failed says so above, and its older figures hold no save.
//
// A SAVE THAT CHANGES NOTHING IS NOT SENT: an untouched draft goes back to its record, and nothing is said to
// be saved. After a save that no answer came to, one is sent all the same: that one may have landed, and the
// draft hold what was put back here.
//
// WHAT IS TYPED STAYS until a save is taken or the reader leaves, though the draft be posted or cancelled
// elsewhere, or its request end: a red box says so, with a link to its record, and Save is disabled under a
// short word of why.
//
// ONE PRESS SENDS ONE SAVE, and one answered after the reader left says what became of it, taken or refused,
// and takes them nowhere (`editor-save.ts`). A new issue's save that no answer came to may have made a draft,
// which another press would write twice: the alert says so, and links to the request's drafts. An answer with
// no body (204) says the issue is out of the reader's reach, so they go to the department's home.
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  type AdministrationIssuableLinesDto,
  type AdministrationStockIssueDetailDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useCan } from '../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { formatNumber, localized } from '../../../shared/lib/format';
import { Button } from '../../../shared/ui/Button';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { Field, Form, FormActions, Textarea } from '../../../shared/ui/form';
import { MissingFieldsBanner, useRequiredFields } from '../../../shared/ui/required-fields';
import { EmptyState } from '../../../shared/ui/states/EmptyState';
import { LoadingState } from '../../../shared/ui/states/LoadingState';
import {
  useCreateStockIssue,
  useIssuableLines,
  useRereadStockIssue,
  useStockIssue,
  useUpdateStockIssue,
} from '../api/stock-issues-queries';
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
import { nameOfStockIssue, sayStockIssueOutcome } from '../components/StockIssueActionDialogs';
import { StockIssueLineFields, type IssueLineWords } from '../components/StockIssueLineFields';
import { StockIssueNotes } from '../components/StockIssueNotes';
import { sayLateRefusal, useEditorSave } from '../components/editor-save';
import { awaitingIssuePath } from '../lib/material-request-view';
import { REQUEST_TEXT_MAX } from '../lib/purchase-request-form';
import { actOf } from '../lib/purchase-request-view';
import { isStaleRefusal, maybeStored } from '../lib/refusals';
import { stockAdjustmentUnnumberedKey } from '../lib/stock-adjustment-view';
import {
  issueCards,
  issueChanges,
  issueCreateBody,
  issueErrors,
  issueFormFrom,
  issueRefusalStands,
  leftToIssueOf,
  newIssueForm,
  onHandOf,
  rebaseIssue,
  sentIssueLines,
  shortCards,
  withIssueLine,
  type IssueForm,
  type IssueLineForm,
  type SentIssue,
} from '../lib/stock-issue-form';
import {
  issueRefusalAlert,
  issueRefusalAt,
  issueRefusalSentence,
  issueRefusalWords,
  type IssueRefusalPlace,
} from '../lib/stock-issue-refusals';

const P = 'administration.stockIssues';
const E = 'administration.stockIssues.editor';
/** What every stock document says alike is said in the adjustment's words. */
const STOCK = 'administration.stockAdjustments';
const REGISTER = '/administration/stock-issues';
const REQUESTS = '/administration/material-requests';
const READS_REQUESTS = 'administrationMaterialRequest.view';

const LINK = 'text-sm font-medium text-brand-700 underline dark:text-brand-300';
const MUTED = 'text-sm text-slate-500 dark:text-slate-400';

/** The request an issue is written on, whether the issue is written yet or not. */
type OfRequest = Pick<
  AdministrationStockIssueDetailDto,
  'departmentName' | 'materialRequestId' | 'materialRequestNumber' | 'warehouse'
> & {
  /** The store's branch, which a stored draft names and what is left to issue does not. */
  branchName?: AdministrationStockIssueDetailDto['branchName'];
};

/** What the form holds as it opens: a stored draft's own, or what a new issue starts with. */
type Opens =
  | { issue: AdministrationStockIssueDetailDto; reading: AdministrationIssuableLinesDto | null }
  | { issue: null; reading: AdministrationIssuableLinesDto };

const EditorForm = ({
  opens: { issue, reading },
  request,
  leftUnread,
  behind,
}: {
  /**
   * The draft as it was last read, or null for a new issue; and what is left to issue of its request, as last
   * read, or null where that was never answered.
   */
  opens: Opens;
  request: OfRequest;
  /** The last reading of what is left failed, or none was answered yet: its figures may be old, or missing. */
  leftUnread: boolean;
  behind: Behind | null;
}): JSX.Element => {
  const t = useT();
  const can = useCan();
  const navigate = useNavigate();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  // The draft the next Save is judged against: the one the page opened, or the one a stale save re-read.
  // A re-read underneath with no refusal (a realtime signal) leaves the typing alone.
  const [base, setBase] = useState(issue);
  const [form, setForm] = useState<IssueForm>(() =>
    issue === null ? newIssueForm(reading) : issueFormFrom(issue),
  );
  const [failure, setFailure] = useState<unknown>(null);
  /** A stale save's re-read failed: the form still stands on the draft it was opened on. */
  const [rereadFailed, setRereadFailed] = useState(false);
  const [rereading, setRereading] = useState(false);
  /** What each edit sent whose answer never came: the server may hold it all the same. */
  const [unanswered, setUnanswered] = useState<readonly IssueForm[]>([]);
  /** What the refused save sent: its refusal names a line by its place among them. */
  const [sent, setSent] = useState<SentIssue>({ recipientId: '', lines: [] });
  const alertRef = useRef<HTMLDivElement | null>(null);
  const create = useCreateStockIssue();
  const update = useUpdateStockIssue();
  const reread = useRereadStockIssue();
  const { once, stillHere } = useEditorSave();

  // Save is pressed at the form's foot, below up to a hundred lines: each new refusal is brought into
  // view, as the missing-fields banner does for its own.
  useEffect(() => {
    if (failure !== null) alertRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [failure]);

  // The draft as it was last known: the page's reading, unless what this form was answered is newer.
  const current = base !== null && issue !== null && issue.version >= base.version ? issue : base;
  /** Why Save cannot be pressed: a word over it, and the whole in the red box. */
  const whyNot = whyNotEditable(current, {
    notEditable: t(`${E}.notEditable`),
    reason: (reason) => t(`${P}.reasons.${reason}`),
    movedOn: (status) => t(`${E}.movedOn`, { status: t(`administration.postingStatus.${status}`) }),
  });

  // ── What the form shows ──
  const left = leftToIssueOf(reading, current);
  const onHand = onHandOf(reading, current);
  const shown: IssueForm = { ...form, lines: issueCards(form, reading, base) };
  const short = shortCards(shown.lines, onHand);

  const errors = issueErrors(shown, { base, left, unread: leftUnread });
  const required = useRequiredFields([
    {
      key: 'recipient',
      label: t(`${P}.fields.recipient`),
      ok: shown.recipient.id !== '',
    },
    ...shown.lines.map(({ mrLineId }, index) => ({
      key: `qty-${mrLineId}`,
      label: t('administration.rfqs.quotations.lines.box', {
        n: formatNumber(index + 1, locale),
        label: t(`${STOCK}.lines.qty`),
      }),
      ok: !errors.has(mrLineId),
    })),
  ]);

  // ── What the last save was refused for ──
  // What the reader has answered since is said no more, and once all of it is, neither is the alert:
  // only the next save can say whether that was enough.
  const refused = issueRefusalWords(failure);
  const words = refused.filter(issueRefusalStands(sent, shown));
  const wordAt = (place: IssueRefusalPlace): string | undefined => {
    const word = issueRefusalAt(words, place);
    return word === undefined ? undefined : issueRefusalSentence(word, locale, t);
  };
  const recipientWord = wordAt({ recipient: true });
  /** What was refused of a card, found by the request's line: a card's place is not its place in the body. */
  const wordsOf = (mrLineId: string): IssueLineWords => {
    const line = sent.lines.findIndex((one) => one.mrLineId === mrLineId);
    return { line: wordAt({ line, part: 'mrLineId' }), qty: wordAt({ line, part: 'qty' }) };
  };
  /** What a refusal calls a line that was sent: its item, for its number there is not its card's. */
  const itemsOf =
    (lines: readonly IssueLineForm[]) =>
    (index: number): string | undefined => {
      const line = lines[index];
      return line === undefined ? undefined : isolatedLabel(localized(line.itemName, locale));
    };
  /** A new issue that may be saved already: the request's drafts show it. */
  const lost = base === null && failure !== null && maybeStored(failure);
  const alert = ((): string | null => {
    if (whyNot !== null) return whyNot.whole;
    if (failure === null || (refused.length > 0 && words.length === 0)) return null;
    if (lost) return t(`${E}.recordUnknown`);
    // A stale save says the form was rebased only once it was; a re-read that failed says that.
    if (isStaleRefusal(failure)) return t(rereadFailed ? `${E}.staleUnread` : `${E}.stale`);
    // A line's own words are said here too, by its item: its card may be far up a long form.
    return issueRefusalAlert(failure, locale, t, {
      shown: (place) => issueRefusalAt(words, place) === undefined,
      itemName: itemsOf(sent.lines),
    });
  })();

  // ── The save ──
  // Someone saved the draft since it was opened: lay the reader's own changes over it as it now is, so
  // the next Save carries its version and never undoes the other save. The boxes stay open while the
  // save and the re-read are out, so the form merged is the one that stands when the answer comes, not the
  // one the press sent. "Someone" may be this reader, by a save whose answer never came. A re-read that
  // fails leaves the form as it stands, and the alert offers it again.
  const rebase = async (judgedOn: AdministrationStockIssueDetailDto): Promise<void> => {
    setRereading(true);
    const fresh = await reread(judgedOn.id).catch(() => null);
    setRereading(false);
    setRereadFailed(fresh === null);
    if (fresh === null) return;
    setBase(fresh);
    const [opened, now] = [issueFormFrom(judgedOn), issueFormFrom(fresh)];
    setForm((typed) => rebaseIssue(opened, typed, now, unanswered));
    setUnanswered([]);
  };

  const done = (outcome: string, answered: AdministrationStockIssueDetailDto | undefined): void => {
    sayStockIssueOutcome(t, t(outcome), answered);
    if (!stillHere()) return;
    navigate(answered === undefined ? '/administration' : `${REGISTER}/${answered.id}`);
  };
  /**
   * Why a save was refused: said on the page, or once the reader left it as any late refusal is. It names
   * then the issue by its request, and the item of a line, for no card is left to say it beside.
   */
  const refuse = (error: unknown, lines: readonly IssueLineForm[]): false => {
    if (stillHere()) setFailure(error);
    else {
      sayLateRefusal(t, error, {
        act: t(base === null ? `${E}.newTitle` : `${P}.acts.edit`),
        of: nameOfStockIssue(
          base ?? { number: null, materialRequestNumber: request.materialRequestNumber },
        ),
        words: issueRefusalAlert(error, locale, t, { itemName: itemsOf(lines) }),
        unknown: base === null ? t(`${E}.recordUnknown`) : undefined,
        unanswered: unanswered.length > 0,
      });
    }
    return false;
  };
  /** Keeps what a save sends, for its refusal to be found again on the form. */
  const sending = (): IssueLineForm[] => {
    const lines = sentIssueLines(shown);
    setSent({ recipientId: shown.recipient.id, lines });
    return lines;
  };
  /** The two saves, each answering whether it was taken. */
  const saveNew = async (): Promise<boolean> => {
    const lines = sending();
    try {
      done(
        'administration.rfqs.created',
        await create.mutateAsync(issueCreateBody(request.materialRequestId, shown)),
      );
      return true;
    } catch (error) {
      return refuse(error, lines);
    }
  };
  const saveStored = async (judgedOn: AdministrationStockIssueDetailDto): Promise<boolean> => {
    const changes = issueChanges(shown, judgedOn);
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
      : can(READS_REQUESTS)
        ? `${REQUESTS}/${request.materialRequestId}`
        : REGISTER;

  return (
    <PageContainer>
      <PageHeader
        title={t(base === null ? `${E}.newTitle` : `${P}.acts.edit`)}
        breadcrumbs={[
          { label: t('administration.module.title'), to: '/administration' },
          { label: t('administration.nav.stockIssues'), to: REGISTER },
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
                      to: `${REGISTER}?status=draft&materialRequestId=${request.materialRequestId}`,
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
        {/* That its request ended is why no edit is offered, which the red box above says. */}
        <StockIssueNotes
          apart
          issuable={null}
          otherDrafts={(current === null ? reading?.drafts : current.otherDrafts) ?? []}
        />
        {/* Under the red box, which a note that goes with a newer reading would take out of view. */}
        {behind !== null && !rereadFailed && (
          <DraftUnread mark={{ 'data-issue-unread': '' }} behind={behind} />
        )}

        <Card>
          <CardHeader title={t(`${P}.sections.issue`)} />
          <CardBody className="space-y-4">
            <dl className="grid gap-x-6 sm:grid-cols-2">
              <Fact label={t(`${P}.fields.request`)} value={request.materialRequestNumber} mono />
              <Fact
                label={t(`${P}.fields.department`)}
                value={
                  request.departmentName === null ? null : localized(request.departmentName, locale)
                }
              />
              <Fact
                label={t(`${STOCK}.fields.warehouse`)}
                value={localized(request.warehouse.name, locale)}
                auto
              />
              <Fact
                label={t(`${STOCK}.fields.warehouseCode`)}
                value={request.warehouse.code}
                mono
              />
              {request.branchName !== undefined && (
                <Fact
                  label={t(`${STOCK}.fields.branch`)}
                  value={localized(request.branchName, locale)}
                />
              )}
            </dl>
            <Field
              label={t(`${P}.fields.recipient`)}
              required
              missing={required.isMissing('recipient')}
              error={recipientWord}
              hint={
                base === null && reading?.requester === null && shown.recipient.id === ''
                  ? t(`${E}.recipientHint`)
                  : undefined
              }
            >
              <EmployeePicker
                of="stockIssue"
                value={shown.recipient.id}
                valueLabel={shown.recipient.label}
                onChange={(id, label) => setForm((prev) => ({ ...prev, recipient: { id, label } }))}
                error={recipientWord !== undefined}
                searchLabel={t(`${P}.fields.recipient`)}
              />
            </Field>
            <Field label={t(`${STOCK}.fields.notes`)} htmlFor="issue-notes">
              <Textarea
                id="issue-notes"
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
                <p className={MUTED}>{t(`${E}.linesHint`)}</p>
                <ol className="space-y-3">
                  {shown.lines.map((line, index) => {
                    const isIt = ({ mrLineId }: Pick<IssueLineForm, 'mrLineId'>): boolean =>
                      mrLineId === line.mrLineId;
                    return (
                      <StockIssueLineFields
                        key={line.mrLineId}
                        line={line}
                        n={formatNumber(index + 1, locale)}
                        asked={reading?.lines.find(isIt)?.notes ?? null}
                        left={left(line)}
                        onHand={onHand(line.itemId)}
                        short={short.get(line.mrLineId)}
                        unitNow={current?.lines.find(isIt)?.unitNow ?? null}
                        wrong={errors.get(line.mrLineId)}
                        words={wordsOf(line.mrLineId)}
                        missing={required.isMissing(`qty-${line.mrLineId}`)}
                        onChange={(change) => setForm((prev) => withIssueLine(prev, line, change))}
                      />
                    );
                  })}
                </ol>
              </>
            )}
          </CardBody>
        </Card>

        {whyNot !== null && (
          <p className="text-end text-sm text-red-600 dark:text-red-400" data-issue-held="">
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

// ── A new issue ─────────────────────────────────────────────────────────────

/** Nothing to issue here: why, and the request or the requests to go to, for whoever reads them. */
const NothingToIssue = ({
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
        {...(can(READS_REQUESTS)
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

const NewIssue = ({ materialRequestId }: { materialRequestId: string }): JSX.Element => {
  const t = useT();
  const left = useIssuableLines(materialRequestId, true);
  // The form opens on what is left, and is then kept with what was typed on it, whatever is left by then.
  const [kept, setKept] = useState(false);
  const reading = left.data;
  // Its quantities are filled in from this reading, so one held from an earlier visit is read again first.
  const answered = left.error === null && !left.isFetching && !left.isPaused;
  const starts = answered && reading !== undefined && reading.lines.length > 0;
  if (starts && !kept) setKept(true);

  if (reading === undefined || (!starts && !kept)) {
    if (answered && reading !== undefined) {
      return (
        <NothingToIssue
          title={t(`${E}.nothingLeft`)}
          to={`${REQUESTS}/${materialRequestId}`}
          label={t('administration.materialRequests.editor.record')}
        />
      );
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
      opens={{ issue: null, reading }}
      // Only a request never submitted has no number, and nothing of one is left to issue.
      request={{ ...reading, materialRequestNumber: reading.materialRequestNumber ?? '' }}
      leftUnread={left.error !== null}
      behind={
        left.error === null
          ? null
          : {
              words: t(`${E}.issuableUnread`),
              fetching: left.isFetching,
              retry: () => void left.refetch(),
            }
      }
    />
  );
};

// ── A stored draft ──────────────────────────────────────────────────────────

const StoredIssue = ({ id }: { id: string }): JSX.Element => {
  const t = useT();
  const read = useStockIssue(id);
  const issue = read.data;
  const act = issue === undefined ? undefined : actOf(issue, 'edit');
  const offered = act?.enabled === true;
  // The record says nothing of the request's lines that the draft has not, so what is left is read beside it.
  const left = useIssuableLines(issue?.materialRequestId ?? '', offered);
  // The form opens when the edit is first offered, and is then kept with what was typed on it.
  const [kept, setKept] = useState(false);

  if (issue === undefined) {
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
          to: `${REGISTER}/${issue.id}`,
          label: issue.number ?? t(stockAdjustmentUnnumberedKey(issue.status)),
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
      opens={{ issue, reading: left.data ?? null }}
      request={issue}
      leftUnread={leftUnread}
      behind={
        !unread && !leftBehind
          ? null
          : {
              words: t(
                `${E}.${unread ? 'unread' : neverRead ? 'issuableNeverRead' : 'issuableUnread'}`,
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

/** Keyed by what it writes, so nothing typed outlives the issue it was typed on. */
export const StockIssueEditorPage = (): JSX.Element => {
  const t = useT();
  const { id } = useParams<{ id?: string }>();
  const [sp] = useSearchParams();
  if (id !== undefined) return <StoredIssue key={id} id={id} />;
  const materialRequestId = sp.get('materialRequestId') ?? '';
  if (materialRequestId === '') {
    return (
      <NothingToIssue
        title={t(`${E}.startsFromRequest`)}
        to={awaitingIssuePath()}
        label={t('administration.materialRequests.awaitingIssue')}
      />
    );
  }
  return <NewIssue key={materialRequestId} materialRequestId={materialRequestId} />;
};
