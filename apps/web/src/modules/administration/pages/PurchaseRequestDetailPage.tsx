// One purchase request's record (P2 plan §9.5): what was asked for, by whom, for when and why; the
// lines with what approvers lowered; the approval chain as it stands; the rounds a return archived;
// and how it ended; and its files (P2.W2). Written after the module's supplier record, with the
// platform's approval panel standing where HR leave's record puts it: in the grid's third column,
// beside what it decides.
//
// EVERY BUTTON IS AN ACT THE SERVER LISTED (`availableActions`, P2 plan §4.4): enabled, or disabled
// and titled with its reason's words — never derived here from the status or the reader's keys. A
// decision and a return stand in the approval panel while it offers them; otherwise a listed one
// comes up to the header, so every act listed is drawn once (`requestActs`). Each act but the edit,
// which is a route (P2 plan §9.2), is a dialog here, handed the live record.
//
// THE RECORD IS OPENED UNDER `.view` OR `.approve` (design §13.4 note ³): an approver who holds the
// approve key alone opens it from a notice, so the register's crumb is a link only for a `.view`
// holder, who may open the register. A request outside the reader's reach is the API's 404, shown
// as the shared error panel. The record is mounted afresh for each `:id`, so a dialog left open
// across Back or Forward never acts on another request.
//
// A RE-READ THAT FAILS LEAVES THE RECORD, and a line above it says so with a retry, as the RFQ's
// record does: an act may have moved the request already. A dialog refused for a moved version then
// never says that the page shows the request as it now is.
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  type AdministrationPurchaseRequestAction,
  type AdministrationPurchaseRequestDetailDto,
  type AdministrationPurchaseRequestLineDto,
  type DirectoryProfileDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useCan } from '../../../platform/rbac/Can';
import { useDirectoryProfile } from '../../../platform/directory';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { ApprovalChainPanel } from '../../../platform/approvals/ApprovalChainPanel';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { Badge } from '../../../shared/ui/Badge';
import { Button } from '../../../shared/ui/Button';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { EditIcon } from '../../../shared/ui/icons';
import { LoadingState } from '../../../shared/ui/states/LoadingState';
import { ErrorState } from '../../../shared/ui/states/ErrorState';
import { formatDate, formatNumber, localized } from '../../../shared/lib/format';
import { usePurchaseRequest } from '../api/purchase-requests-queries';
import {
  CancelPurchaseRequestDialog,
  DecidePurchaseRequestDialog,
  ReturnPurchaseRequestDialog,
  SubmitPurchaseRequestDialog,
} from '../components/PurchaseRequestActionDialogs';
import { PurchaseRequestAttachments } from '../components/PurchaseRequestAttachments';
import { PurchaseRequestStatusBadge } from '../components/PurchaseRequestStatusBadge';
import { readRefused } from '../lib/refusals';
import {
  ROUND_OUTCOME_TONE,
  formatYmd,
  remainingQty,
  requestActs,
  roundStepCaption,
  unnumberedKey,
  type RequestAct,
} from '../lib/purchase-request-view';

const P = 'administration.purchaseRequests';

/**
 * One label/value row. `value` is already formatted — this only lays it out. An empty value is a
 * dash in the page's own direction; a code reads left to right, and a name stored in Arabic in its
 * own direction, each isolated inside a cell that keeps the page's side (D-22).
 */
const Fact = ({
  label,
  value,
  mono = false,
  auto = false,
  wide = false,
}: {
  label: string;
  value: string | null;
  mono?: boolean;
  /** A person's name or free text: read in its own direction, in either language. */
  auto?: boolean;
  /** Takes both columns of the facts' grid. */
  wide?: boolean;
}): JSX.Element => {
  const empty = value === null || value === '';
  return (
    <div className={`py-2 ${wide ? 'sm:col-span-2' : ''}`}>
      <dt className="text-xs text-slate-500 dark:text-slate-400">{label}</dt>
      <dd
        className={`mt-0.5 text-sm text-slate-800 dark:text-slate-100 ${mono ? 'font-mono' : ''}`}
      >
        {empty ? '—' : mono || auto ? <span dir={mono ? 'ltr' : 'auto'}>{value}</span> : value}
      </dd>
    </div>
  );
};

/**
 * A person's name as the directory reads it now, Arabic first, then English, as the trail names a
 * decider; null — the fact's dash — for an account gone or a name not yet read.
 */
const nameOf = (profile: DirectoryProfileDto | null | undefined): string | null =>
  profile === null || profile === undefined
    ? null
    : profile.displayName.ar.trim() || profile.displayName.en.trim() || null;

/** The open dialog, if any: which act, opened by which button — every act but the edit's route. */
type OpenAct = Exclude<AdministrationPurchaseRequestAction, 'edit'> | null;

/** The rounds a return archived (P2 plan §8.6): the trail reads the current round only. */
const EarlierRounds = ({
  request,
}: {
  request: AdministrationPurchaseRequestDetailDto;
}): JSX.Element | null => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  if (request.approvalRounds.length === 0) return null;
  return (
    <Card>
      <CardHeader title={t(`${P}.sections.rounds`)} />
      <CardBody className="space-y-4">
        {request.approvalRounds.map((round) => (
          <section key={round.round} data-request-round={round.round}>
            <h4 className="mb-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
              {t(`${P}.round`, {
                n: formatNumber(round.round, locale),
                date: formatDate(round.at, locale),
              })}
            </h4>
            <ol className="space-y-3">
              {round.steps.map((entry) => (
                <li key={entry.stepIndex} className="text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">
                      {roundStepCaption(entry, locale) ??
                        t('approvals.step', { n: formatNumber(entry.stepIndex + 1, locale) })}
                    </span>
                    <Badge size="sm" tone={ROUND_OUTCOME_TONE[entry.outcome]}>
                      {t(`approvals.outcome.${entry.outcome}`)}
                    </Badge>
                  </div>
                  {/* Every entry has its date; one somebody decided has its decider too, isolated so
                      a name stored in Arabic never pulls the date's digits across it on an English
                      screen. */}
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {entry.deciderName !== null && (
                      <>
                        <span dir="auto">
                          {t('approvals.decidedBy', { name: entry.deciderName })}
                        </span>
                        {' · '}
                      </>
                    )}
                    <span className="whitespace-nowrap">{formatDate(entry.decidedAt, locale)}</span>
                  </p>
                  {entry.comment !== null && entry.comment !== '' && (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      <span dir="auto">{entry.comment}</span>
                    </p>
                  )}
                </li>
              ))}
            </ol>
          </section>
        ))}
      </CardBody>
    </Card>
  );
};

/** One request's record, mounted for one id: its dialogs never outlive it. */
const PurchaseRequestRecord = ({ id }: { id: string }): JSX.Element => {
  const t = useT();
  const can = useCan();
  const navigate = useNavigate();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { data: request, isPending, isFetching, error, refetch } = usePurchaseRequest(id);
  const [open, setOpen] = useState<OpenAct>(null);
  // Who returned it and who cancelled it (G2): the record stamps their ids alone, so their names
  // are read from the platform's directory, as a stream that recorded only who names them.
  const returnedBy = nameOf(useDirectoryProfile(request?.returnedByUserId ?? null).data);
  const cancelledBy = nameOf(useDirectoryProfile(request?.cancelledByUserId ?? null).data);

  if (isPending) {
    return (
      <PageContainer>
        <LoadingState />
      </PageContainer>
    );
  }
  // A re-read that fails keeps the record it holds, and a dialog open on it with what was typed. One
  // that is refused says the request is out of the reader's reach now, and takes the record away.
  if (request === undefined || readRefused(error)) {
    return (
      <PageContainer>
        <ErrorState error={error} onRetry={() => void refetch()} />
      </PageContainer>
    );
  }

  /** The last read of the record held came to nothing: what stands here may be out of date. */
  const unread = error !== null;
  const title = request.number ?? t(unnumberedKey(request.status));
  const acts = requestActs(request);
  const reasonOf = (act: RequestAct): string | undefined =>
    act.enabled || act.reason === null ? undefined : t(`${P}.reasons.${act.reason}`);
  const actButton = (act: RequestAct): JSX.Element => {
    const why = reasonOf(act);
    const common = {
      size: 'sm' as const,
      disabled: !act.enabled,
      'data-request-act': act.key,
      ...(why === undefined ? {} : { title: why }),
    };
    if (act.key === 'edit') {
      return (
        <Button
          key={act.key}
          {...common}
          variant="secondary"
          leftIcon={<EditIcon className="h-4 w-4" />}
          onClick={() => navigate(`/administration/purchase-requests/${request.id}/edit`)}
        >
          {t(`${P}.acts.edit`)}
        </Button>
      );
    }
    const dialogKey = act.key;
    const primary = dialogKey === 'submit' || dialogKey === 'decide';
    return (
      <Button
        key={act.key}
        {...common}
        variant={primary ? 'primary' : 'secondary'}
        onClick={() => setOpen(dialogKey)}
      >
        {t(`${P}.acts.${act.key}`)}
      </Button>
    );
  };

  // Who approved or rejected it (P2 plan §6.1): the rung on the trail whose decider is the one the
  // record stamps, which a decided request keeps — cancelled after its approval too. The record
  // holds the stamp's id only, never a name; nobody else's is put in its place.
  const trail = request.approvalTrail;
  const deciderOf = (outcome: 'approved' | 'rejected', userId: string | null): string | null =>
    trail === null || userId === null
      ? null
      : (trail.steps.find((step) => step.outcome === outcome && step.decidedBy?.id === userId)
          ?.decidedBy?.name ?? null);
  // The third column holds the chain and the rounds before it: drawn only when there is either.
  const side = trail !== null || request.approvalRounds.length > 0;
  const rejection =
    trail === null || request.rejectedAt === null
      ? undefined
      : trail.steps.find((step) => step.outcome === 'rejected');

  const lineColumns: Column<AdministrationPurchaseRequestLineDto>[] = [
    {
      key: 'itemCode',
      header: t(`${P}.lines.itemCode`),
      render: (line) => (
        <span className="whitespace-nowrap font-mono text-xs" dir="ltr">
          {line.itemCode}
        </span>
      ),
    },
    {
      key: 'item',
      header: t(`${P}.lines.item`),
      // A non-stock item's line is marked as the editor marks it (OD-14 C), from the kind the line
      // copied; a line saved before that copy is unknown and unmarked.
      render: (line) => (
        <span className="flex flex-wrap items-center gap-1.5">
          <span>{localized(line.itemName, locale)}</span>
          {line.stockTracked === false && (
            <Badge size="sm">{t('administration.items.picker.nonStock')}</Badge>
          )}
        </span>
      ),
    },
    {
      key: 'unit',
      header: t(`${P}.lines.unit`),
      render: (line) => (line.unitName === null ? '—' : localized(line.unitName, locale)),
    },
    {
      key: 'qty',
      header: t(`${P}.lines.qty`),
      align: 'end',
      render: (line) => (
        <span className="whitespace-nowrap tabular-nums">{formatNumber(line.qty, locale)}</span>
      ),
    },
    {
      key: 'cut',
      header: t(`${P}.lines.cut`),
      align: 'end',
      render: (line) =>
        line.cancelledQty > 0 ? (
          <span className="whitespace-nowrap tabular-nums">
            {formatNumber(line.cancelledQty, locale)}
          </span>
        ) : (
          '—'
        ),
    },
    {
      key: 'remaining',
      header: t(`${P}.lines.remaining`),
      align: 'end',
      render: (line) => (
        <span className="whitespace-nowrap tabular-nums">
          {formatNumber(remainingQty(line), locale)}
        </span>
      ),
    },
    {
      key: 'notes',
      header: t(`${P}.lines.notes`),
      render: (line) => (line.notes === null ? '—' : <span dir="auto">{line.notes}</span>),
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title={title}
        breadcrumbs={[
          { label: t('administration.module.title'), to: '/administration' },
          can('administrationPurchaseRequest.view')
            ? {
                label: t('administration.nav.purchaseRequests'),
                to: '/administration/purchase-requests',
              }
            : { label: t('administration.nav.purchaseRequests') },
          { label: title },
        ]}
        aside={<PurchaseRequestStatusBadge status={request.status} />}
        {...(acts.header.length === 0 ? {} : { actions: <>{acts.header.map(actButton)}</> })}
      />

      {/* As the RFQ's record says it: the editor's alert, whose retry reads the request again too. */}
      {unread && (
        <div
          role="alert"
          data-request-unread=""
          className="mb-4 flex flex-col items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 sm:flex-row sm:items-center sm:gap-x-3 dark:bg-red-950/40 dark:text-red-300"
        >
          <p className="min-w-0 sm:flex-1">{t(`${P}.unread`)}</p>
          <Button size="sm" variant="secondary" loading={isFetching} onClick={() => void refetch()}>
            {t('common.retry')}
          </Button>
        </div>
      )}

      {request.status === 'draft' && request.returnedAt !== null && (
        <div
          role="status"
          data-request-returned=""
          className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <p className="font-medium">{t(`${P}.returnedNotice`)}</p>
          {request.returnReason !== null && (
            <p className="mt-0.5">
              <span dir="auto">{request.returnReason}</span>
            </p>
          )}
        </div>
      )}

      {/* One column of zero minimum below `lg`, so no card widens past a phone's screen. */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className={side ? 'lg:col-span-2' : 'lg:col-span-3'}>
          <CardHeader title={t(`${P}.sections.request`)} />
          <CardBody>
            <dl className="grid gap-x-6 sm:grid-cols-2">
              <Fact label={t(`${P}.fields.requester`)} value={request.requesterName} auto />
              <Fact
                label={t(`${P}.fields.employeeCode`)}
                value={request.requester.employeeCode}
                mono
              />
              <Fact
                label={t(`${P}.fields.jobTitle`)}
                value={
                  request.requester.jobTitle === null
                    ? null
                    : localized(request.requester.jobTitle, locale)
                }
              />
              <Fact
                label={t(`${P}.fields.department`)}
                value={
                  request.departmentName === null ? null : localized(request.departmentName, locale)
                }
              />
              <Fact label={t(`${P}.fields.branch`)} value={localized(request.branchName, locale)} />
              <Fact
                label={t(`${P}.fields.neededBy`)}
                value={request.neededBy === null ? null : formatYmd(request.neededBy, locale)}
              />
              <Fact
                label={t(`${P}.fields.businessDate`)}
                value={
                  request.businessDate === null ? null : formatYmd(request.businessDate, locale)
                }
              />
              <Fact
                label={t(`${P}.fields.submittedAt`)}
                value={
                  request.submittedAt === null ? null : formatDate(request.submittedAt, locale)
                }
              />
              {/* Only the requester submits (P2 plan §1.2 item 22): the submitter is the requester. */}
              {request.submittedAt !== null && (
                <Fact label={t(`${P}.fields.submittedBy`)} value={request.requesterName} auto />
              )}
              <Fact
                label={t(`${P}.fields.justification`)}
                value={request.justification}
                auto
                wide
              />
              <Fact label={t(`${P}.fields.notes`)} value={request.notes} auto wide />
              {request.approvedAt !== null && (
                <>
                  <Fact
                    label={t(`${P}.fields.approvedAt`)}
                    value={formatDate(request.approvedAt, locale)}
                  />
                  <Fact
                    label={t(`${P}.fields.decidedBy`)}
                    value={deciderOf('approved', request.approvedByUserId)}
                    auto
                  />
                </>
              )}
              {request.rejectedAt !== null && (
                <>
                  <Fact
                    label={t(`${P}.fields.rejectedAt`)}
                    value={formatDate(request.rejectedAt, locale)}
                  />
                  <Fact
                    label={t(`${P}.fields.decidedBy`)}
                    value={deciderOf('rejected', request.rejectedByUserId)}
                    auto
                  />
                  <Fact
                    label={t(`${P}.fields.rejectionReason`)}
                    value={rejection?.comment ?? null}
                    auto
                    wide
                  />
                </>
              )}
              {request.returnedAt !== null && (
                <>
                  <Fact
                    label={t(`${P}.fields.returnedAt`)}
                    value={formatDate(request.returnedAt, locale)}
                  />
                  <Fact label={t(`${P}.fields.returnedBy`)} value={returnedBy} auto />
                  <Fact
                    label={t(`${P}.fields.returnReason`)}
                    value={request.returnReason}
                    auto
                    wide
                  />
                </>
              )}
              {request.cancelledAt !== null && (
                <>
                  <Fact
                    label={t(`${P}.fields.cancelledAt`)}
                    value={formatDate(request.cancelledAt, locale)}
                  />
                  <Fact label={t(`${P}.fields.cancelledBy`)} value={cancelledBy} auto />
                  <Fact
                    label={t(`${P}.fields.cancelReason`)}
                    value={request.cancelReason}
                    auto
                    wide
                  />
                </>
              )}
            </dl>
          </CardBody>
        </Card>

        {/* The panel and the rounds share the grid's third column: the rounds sit under the chain
            they came before, and the column spans the files' row too, so the files sit right under
            the request they explain. A draft never submitted has neither, so the request card and
            its files take the row rather than leaving a blank third of it. */}
        {side && (
          <div className="space-y-4 lg:row-span-2">
            <ApprovalChainPanel
              trail={request.approvalTrail}
              {...(acts.panel.length === 0
                ? {}
                : {
                    actions: (
                      <div className="flex flex-wrap gap-2">{acts.panel.map(actButton)}</div>
                    ),
                  })}
            />
            <EarlierRounds request={request} />
          </div>
        )}

        <PurchaseRequestAttachments
          className={side ? 'lg:col-span-2' : 'lg:col-span-3'}
          request={request}
          unread={unread}
          rereading={isFetching}
          onScanPending={() => void refetch()}
        />

        <Card className="lg:col-span-3">
          <CardHeader title={t(`${P}.sections.lines`)} />
          <CardBody>
            <DataTable
              embedded
              columns={lineColumns}
              rows={request.lines}
              rowKey={(line) => line.lineId}
              empty={t(`${P}.noLines`)}
            />
          </CardBody>
        </Card>
      </div>

      <SubmitPurchaseRequestDialog
        open={open === 'submit'}
        onClose={() => setOpen(null)}
        request={request}
        unread={unread}
        rereading={isFetching}
      />
      <DecidePurchaseRequestDialog
        open={open === 'decide'}
        onClose={() => setOpen(null)}
        request={request}
        unread={unread}
        rereading={isFetching}
      />
      <ReturnPurchaseRequestDialog
        open={open === 'return'}
        onClose={() => setOpen(null)}
        request={request}
        unread={unread}
        rereading={isFetching}
      />
      <CancelPurchaseRequestDialog
        open={open === 'cancel' || open === 'withdraw'}
        onClose={() => setOpen(null)}
        request={request}
        unread={unread}
        rereading={isFetching}
        act={open === 'withdraw' ? 'withdraw' : 'cancel'}
      />
    </PageContainer>
  );
};

export const PurchaseRequestDetailPage = (): JSX.Element => {
  const { id = '' } = useParams<{ id: string }>();
  return <PurchaseRequestRecord key={id} id={id} />;
};
