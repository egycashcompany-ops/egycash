// One purchase request's record (P2 plan §9.5): what was asked for, by whom, for when and why; the
// lines with what was cut or cancelled of them; the approval chain as it stands; the rounds a return
// archived; how it ended; its files (P2.W2); and the orders that buy for it, with what of each line
// they hold (P4.W1). Written after the module's supplier record, with the platform's approval panel
// standing where HR leave's record puts it: in the grid's third column, beside what it decides.
//
// EVERY BUTTON IS AN ACT THE SERVER LISTED (`availableActions`, P2 plan §4.4): enabled, or disabled
// and titled with its reason's words — never derived here from the status or the reader's keys. A
// decision and a return stand in the approval panel while it offers them; otherwise a listed one
// comes up to the header, so every listed act that has a button is drawn once (`requestActs`). Each
// act but the edit, which is a route (P2 plan §9.2), is a dialog here, handed the live record.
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
import { type AdministrationPurchaseRequestLineDto, type Locale } from '@ecms/contracts';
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
import { formatDate, formatNumber, localized } from '../../../shared/lib/format';
import { usePurchaseRequest } from '../api/purchase-requests-queries';
import { CancelPurchaseRequestRemainderDialog } from '../components/CancelRemainderDialog';
import { Fact } from '../components/DocumentFacts';
import { EarlierRounds } from '../components/EarlierRounds';
import { OrdersCard } from '../components/OrderCitations';
import {
  CancelPurchaseRequestDialog,
  DecidePurchaseRequestDialog,
  ReturnPurchaseRequestDialog,
  SubmitPurchaseRequestDialog,
} from '../components/PurchaseRequestActionDialogs';
import { PurchaseRequestAttachments } from '../components/PurchaseRequestAttachments';
import { PurchaseRequestStatusBadge } from '../components/PurchaseRequestStatusBadge';
import { RecordErrorState } from '../components/RecordErrorState';
import { readRefused } from '../lib/refusals';
import {
  formatYmd,
  nameOf,
  remainingQty,
  requestActs,
  unnumberedKey,
  type RequestAct,
} from '../lib/purchase-request-view';

const P = 'administration.purchaseRequests';

/** The open dialog, if any: which act, opened by which button — every act but the edit's route. */
type OpenAct = Exclude<RequestAct['key'], 'edit'> | null;

/** One request's record, mounted for one id: its dialogs never outlive it. */
const PurchaseRequestRecord = ({ id }: { id: string }): JSX.Element => {
  const t = useT();
  const can = useCan();
  const navigate = useNavigate();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { data: request, isPending, isFetching, error, refetch } = usePurchaseRequest(id);
  const [open, setOpen] = useState<OpenAct>(null);
  /** Closes the dialog of the act answered, and never another opened while its answer was out. */
  const close = (answered: OpenAct) => (): void =>
    setOpen((now) => (now === answered ? null : now));
  // Who returned it, who cancelled it (G2) and who cancelled its rest: the record stamps their ids
  // alone, so their names are read from the platform's directory, as a stream that recorded only who
  // names them.
  const returnedBy = nameOf(useDirectoryProfile(request?.returnedByUserId ?? null).data);
  const cancelledBy = nameOf(useDirectoryProfile(request?.cancelledByUserId ?? null).data);
  const remainderCancelledBy = nameOf(
    useDirectoryProfile(request?.remainderCancelledByUserId ?? null).data,
  );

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
        <RecordErrorState error={error} onRetry={() => void refetch()} />
      </PageContainer>
    );
  }

  /** The last read of the record held came to nothing: what stands here may be out of date. */
  const unread = error !== null;
  const title = request.number ?? t(unnumberedKey(request.status));
  const acts = requestActs(request);
  const reasonOf = (act: RequestAct): string | undefined =>
    act.enabled || act.reason === null ? undefined : t(`${P}.reasons.${act.reason}`);
  /** Why the decision and the return are held, under them too: a title is read with a mouse alone. */
  const chainReasons = [
    ...new Set(
      [...acts.panel, ...acts.header].flatMap((act) =>
        act.key === 'decide' || act.key === 'return' ? (reasonOf(act) ?? []) : [],
      ),
    ),
  ].map((reason) => (
    <p key={reason} data-chain-reason="" className="text-xs text-slate-500 dark:text-slate-400">
      {reason}
    </p>
  ));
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
      key: 'ordered',
      header: t(`${P}.lines.ordered`),
      align: 'end',
      // Part of what remains, which is counted after the cuts alone (P4 plan §7.7).
      render: (line) =>
        line.orderedQty > 0 ? (
          <span className="whitespace-nowrap tabular-nums">
            {formatNumber(line.orderedQty, locale)}
          </span>
        ) : (
          '—'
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
        {...(acts.header.length === 0
          ? {}
          : {
              actions: (
                <>
                  {acts.header.map(actButton)}
                  {acts.panel.length === 0 && chainReasons.length > 0 && (
                    <div className="basis-full sm:text-end">{chainReasons}</div>
                  )}
                </>
              ),
            })}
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
              {/* How far it is bought, apart from where it stands (design D-4): nothing of a request
                  that was never approved, or was cancelled whole, is bought. */}
              {request.approvedAt !== null && request.cancelledAt === null && (
                <Fact
                  label={t(`${P}.fields.orderStatus`)}
                  value={t(`${P}.orderStatus.${request.orderStatus}`)}
                />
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
              {/* The last cancel of what no order took; the audit log has each. It comes before a cancel of
                  the whole, which ends the request. */}
              {request.remainderCancelledAt !== null && (
                <>
                  <Fact
                    label={t(`${P}.fields.remainderCancelledAt`)}
                    value={formatDate(request.remainderCancelledAt, locale)}
                  />
                  <Fact
                    label={t(`${P}.fields.remainderCancelledBy`)}
                    value={remainderCancelledBy}
                    auto
                  />
                  <Fact
                    label={t(`${P}.fields.remainderCancelReason`)}
                    value={request.remainderCancelReason}
                    auto
                    wide
                  />
                </>
              )}
              {/* Nobody closes a request: it closes once nothing of it is left to buy and no order for it
                  is open, so its day stands alone (P5.W5a). */}
              {request.closedAt !== null && (
                <Fact
                  label={t(`${P}.fields.closedAt`)}
                  value={formatDate(request.closedAt, locale)}
                />
              )}
              {request.cancelledAt !== null && (
                <>
                  <Fact
                    label={t(`${P}.fields.cancelledAt`)}
                    value={formatDate(request.cancelledAt, locale)}
                  />
                  {/* A cancel with nobody behind it was the system's own (P6 plan §7.10). */}
                  <Fact
                    label={t(`${P}.fields.cancelledBy`)}
                    value={
                      request.cancelledByUserId === null ? t('timeline.actor.system') : cancelledBy
                    }
                    auto
                  />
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
                      <div className="space-y-2">
                        <div className="flex flex-wrap gap-2">{acts.panel.map(actButton)}</div>
                        {chainReasons}
                      </div>
                    ),
                  })}
            />
            <EarlierRounds rounds={request.approvalRounds} />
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

        {/* Nothing more is bought of a request cancelled whole, so its card stands only over orders. */}
        {request.approvedAt !== null &&
          (request.cancelledAt === null || request.orders.length > 0) && (
            <OrdersCard orders={request.orders} className="lg:col-span-3" />
          )}
      </div>

      <SubmitPurchaseRequestDialog
        open={open === 'submit'}
        onClose={close('submit')}
        request={request}
        unread={unread}
        rereading={isFetching}
      />
      <DecidePurchaseRequestDialog
        open={open === 'decide'}
        onClose={close('decide')}
        request={request}
        unread={unread}
        rereading={isFetching}
      />
      <ReturnPurchaseRequestDialog
        open={open === 'return'}
        onClose={close('return')}
        request={request}
        unread={unread}
        rereading={isFetching}
      />
      <CancelPurchaseRequestDialog
        open={open === 'cancel' || open === 'withdraw'}
        onClose={close(open === 'withdraw' ? 'withdraw' : 'cancel')}
        request={request}
        unread={unread}
        rereading={isFetching}
        act={open === 'withdraw' ? 'withdraw' : 'cancel'}
      />
      <CancelPurchaseRequestRemainderDialog
        open={open === 'cancelRemainder'}
        onClose={close('cancelRemainder')}
        request={request}
        unread={unread}
        rereading={isFetching}
      />
    </PageContainer>
  );
};

export const PurchaseRequestDetailPage = (): JSX.Element => {
  const { id = '' } = useParams<{ id: string }>();
  return <PurchaseRequestRecord key={id} id={id} />;
};
