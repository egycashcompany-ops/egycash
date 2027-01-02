// One material request's record (P6 plan §9.4; P6.W1a to P6.W5a): what a department asks of a
// store, by which lines; what was lowered of each, and, once it is approved, what the store gave and has still
// to give, and by which issues; its files; its approval chain with the rounds before it; and how it stands.
// Written after the purchase request's record, with each step it has been through set out as on a stock
// adjustment's.
//
// EVERY BUTTON IS AN ACT THE SERVER LISTED (`availableActions`), enabled, or disabled with its reason under it:
// never worked out here from the status or the reader's keys. A decision and a return stand in the approval
// panel while it offers them, and otherwise come up to the header. Each is a dialog, handed the live record, but
// the edit, which opens the editor, and the issue, which opens a new stock issue's on this request (P6.W3b).
//
// THE CANCEL OF WHAT IS LEFT HAS TWO NAMES (P6 plan §7.5): its department's, and its store's that cannot give
// the rest. The button's comes with the key the act is listed under, and the record says under which of them
// it was last done.
//
// THE RECORD IS OPENED UNDER `.view` OR `.approve`: whoever decides requests opens what they decide, so the
// register's crumb is a link for a `.view` holder alone. It is mounted afresh for each `:id`, so a dialog left
// open across Back or Forward never acts on another request.
//
// WHAT HOLDS A DRAFT BACK IS SAID AT ITS LINE: an item counted in another unit since, whose quantity is
// written again, and an item retired since. A submission refuses both.
//
// A RE-READ THAT FAILS LEAVES THE RECORD, and a line above it says so with a retry. The stamps hold account
// ids: the names are the platform directory's, and an account gone or not yet read is a dash. A cancel with
// nobody behind it was the system's own (P6 plan §7.10).
import { Fragment, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ADMINISTRATION_REQUEST_ATTACHMENT_MAX_MB,
  ADMINISTRATION_REQUEST_ATTACHMENT_MIMES,
  type AdministrationMaterialRequestDetailDto,
  type AdministrationMaterialRequestLineDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useCan } from '../../../platform/rbac/Can';
import { useDirectoryProfile } from '../../../platform/directory';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { ApprovalChainPanel } from '../../../platform/approvals/ApprovalChainPanel';
import { Badge } from '../../../shared/ui/Badge';
import { Button } from '../../../shared/ui/Button';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { EditIcon } from '../../../shared/ui/icons';
import { LoadingState } from '../../../shared/ui/states/LoadingState';
import { toast } from '../../../shared/ui/toast/toast-store';
import { formatDate, formatNumber, localized } from '../../../shared/lib/format';
import { fetchMaterialRequestAttachment } from '../api/material-requests-api';
import {
  useAddMaterialRequestAttachment,
  useMaterialRequest,
  useRemoveMaterialRequestAttachment,
} from '../api/material-requests-queries';
import { useRequestStockIssues } from '../api/stock-issues-queries';
import { CancelMaterialRequestRemainderDialog } from '../components/CancelRemainderDialog';
import {
  DocumentAttachments,
  type DocumentAttachmentsProps,
} from '../components/DocumentAttachments';
import { Fact } from '../components/DocumentFacts';
import { EarlierRounds } from '../components/EarlierRounds';
import {
  CancelMaterialRequestDialog,
  DecideMaterialRequestDialog,
  ReturnMaterialRequestDialog,
  SubmitMaterialRequestDialog,
} from '../components/MaterialRequestActionDialogs';
import { PurchaseRequestStatusBadge } from '../components/PurchaseRequestStatusBadge';
import { RecordErrorState } from '../components/RecordErrorState';
import { RequestIssues } from '../components/RequestIssues';
import { StockUnitMark } from '../components/StockMoves';
import {
  MATERIAL_RECORD_ACTS,
  issueStatusKey,
  leftToIssue,
  remainderActKey,
  remainderDoorOf,
  showsIssue,
} from '../lib/material-request-view';
import {
  actsDrawn,
  formatYmd,
  nameOf,
  unnumberedKey,
  type RequestAct,
} from '../lib/purchase-request-view';
import { readRefused } from '../lib/refusals';

const P = 'administration.materialRequests';
/** What any request is called by: a purchase request's own words, which name neither kind. */
const ANY = 'administration.purchaseRequests';
const ANY_FIELDS = 'administration.purchaseRequests.fields';

/** A second part of one card's facts, after a rule. */
const NEXT_FACTS =
  'mt-3 grid gap-x-6 border-t border-slate-100 pt-2 sm:grid-cols-2 dark:border-slate-800';

/** An account's name from the directory, or null: none given, not yet read, or gone. */
const usePersonName = (id: string | null): string | null => nameOf(useDirectoryProfile(id).data);

// ── The files ───────────────────────────────────────────────────────────────

/** What a file may be: a phone photo, or a scanned or saved PDF (OD-76 formats (i)). */
const TAKES = {
  mimes: ADMINISTRATION_REQUEST_ATTACHMENT_MIMES,
  maxMb: ADMINISTRATION_REQUEST_ATTACHMENT_MAX_MB,
};

const MaterialRequestAttachments = ({
  request,
  unread,
  rereading,
  onScanPending,
  className,
}: Pick<DocumentAttachmentsProps, 'onScanPending' | 'rereading' | 'unread'> & {
  request: AdministrationMaterialRequestDetailDto;
  className: string;
}): JSX.Element => {
  const t = useT();
  const add = useAddMaterialRequestAttachment();
  const remove = useRemoveMaterialRequestAttachment();
  return (
    <DocumentAttachments
      of="material"
      record={request}
      takes={TAKES}
      words={{
        title: t(`${ANY}.attachments.title`),
        none: t(`${ANY}.attachments.none`),
        full: t(`${ANY}.attachments.full`),
        // Its own: the purchase request's gives the papers of something bought as its examples.
        labelHint: t(`${P}.attachments.labelHint`),
        removeBody: t(`${ANY}.attachments.removeBody`),
        unconfirmed: t(`${ANY}.attachments.unconfirmed`),
        stale: t(`${ANY}.refusals.stale`),
        staleUnread: t(`${ANY}.refusals.staleUnread`),
        moved: t(`${ANY}.refusals.moved`),
      }}
      add={add}
      remove={remove}
      load={(attachmentId) => fetchMaterialRequestAttachment(request.id, attachmentId)}
      // A 204 is a writer who may no longer read it.
      say={(outcome, answered) =>
        answered === undefined
          ? toast.success(outcome, t(`${ANY}.outcomes.gone`))
          : toast.success(outcome)
      }
      unread={unread}
      rereading={rereading}
      onScanPending={onScanPending}
      className={className}
    />
  );
};

// ── The request itself ──────────────────────────────────────────────────────

/** Who asks, of which store, and each step the request has been through. */
const RequestCard = ({
  request,
  className,
}: {
  request: AdministrationMaterialRequestDetailDto;
  className: string;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { businessDate, departmentName, requester } = request;
  // The record stamps ids alone: each name is the directory's, never the trail's, which may be gone.
  const approvedBy = usePersonName(request.approvedByUserId);
  const rejectedBy = usePersonName(request.rejectedByUserId);
  const returnedBy = usePersonName(request.returnedByUserId);
  const remainderCancelledBy = usePersonName(request.remainderCancelledByUserId);
  const cancelledBy = usePersonName(request.cancelledByUserId);
  const rejection = request.approvalTrail?.steps.find(({ outcome }) => outcome === 'rejected');

  /**
   * One step it went through: its day, who took it, and what they wrote where the step asks it. No act is
   * named for the close: it follows once nothing is left to issue, by an issue or by the cancel of what was left.
   */
  const steps: {
    at: string | null;
    key: string;
    by?: string | null;
    byKey?: string;
    why?: [string, string | null];
    /** Whose words they are, where they are not any request's. */
    words?: string;
  }[] = [
    // Only the requester submits (P6 plan §4.1), and the request holds their name as HR had it then.
    {
      at: request.submittedAt,
      key: 'submittedAt',
      by: request.requesterName,
      byKey: 'submittedBy',
    },
    { at: request.approvedAt, key: 'approvedAt', by: approvedBy, byKey: 'decidedBy' },
    {
      at: request.rejectedAt,
      key: 'rejectedAt',
      by: rejectedBy,
      byKey: 'decidedBy',
      why: ['rejectionReason', rejection?.comment ?? null],
    },
    {
      at: request.returnedAt,
      key: 'returnedAt',
      by: returnedBy,
      byKey: 'returnedBy',
      why: ['returnReason', request.returnReason],
    },
    // The last cancel of what was left; the audit log has each.
    {
      at: request.remainderCancelledAt,
      key: 'at',
      by: remainderCancelledBy,
      byKey: 'by',
      why: ['reason', request.remainderCancelReason],
      words: `${P}.fields.remainder.${request.remainderCancelledAs ?? 'department'}`,
    },
    {
      at: request.cancelledAt,
      key: 'cancelledAt',
      by: request.cancelledByUserId === null ? t('timeline.actor.system') : cancelledBy,
      byKey: 'cancelledBy',
      // A draft that never took a number may end with no reason.
      ...(request.cancelReason === null ? {} : { why: ['cancelReason', request.cancelReason] }),
    },
    { at: request.closedAt, key: 'closedAt' },
  ];
  const taken = steps.flatMap(({ at, ...step }) => (at === null ? [] : [{ ...step, at }]));

  return (
    <Card className={className}>
      <CardHeader title={t(`${ANY}.sections.request`)} />
      <CardBody>
        <dl className="grid gap-x-6 sm:grid-cols-2">
          <Fact label={t(`${ANY}.fields.requester`)} value={request.requesterName} auto />
          <Fact label={t(`${ANY}.fields.employeeCode`)} value={requester.employeeCode} mono />
          <Fact
            label={t(`${ANY}.fields.jobTitle`)}
            value={requester.jobTitle === null ? null : localized(requester.jobTitle, locale)}
          />
          <Fact
            label={t(`${ANY}.fields.department`)}
            value={departmentName === null ? null : localized(departmentName, locale)}
          />
          <Fact
            label={t('administration.stockAdjustments.fields.warehouse')}
            value={localized(request.warehouse.name, locale)}
            auto
          />
          <Fact
            label={t('administration.stockAdjustments.fields.warehouseCode')}
            value={request.warehouse.code}
            mono
          />
          <Fact label={t(`${ANY}.fields.branch`)} value={localized(request.branchName, locale)} />
          <Fact
            label={t(`${ANY}.fields.businessDate`)}
            value={businessDate === null ? null : formatYmd(businessDate, locale)}
          />
          {showsIssue(request) && (
            <Fact
              label={t(`${P}.fields.issueStatus`)}
              value={t(issueStatusKey(request.issueStatus))}
            />
          )}
          <Fact label={t(`${ANY}.fields.notes`)} value={request.notes} auto wide />
        </dl>
        {taken.length > 0 && (
          <dl className={NEXT_FACTS} data-material-stamps="">
            {taken.map(({ key, at, by = null, byKey, why, words = ANY_FIELDS }) => (
              <Fragment key={key}>
                <Fact label={t(`${words}.${key}`)} value={formatDate(at, locale)} />
                {byKey !== undefined && <Fact label={t(`${words}.${byKey}`)} value={by} auto />}
                {why !== undefined && (
                  <Fact label={t(`${words}.${why[0]}`)} value={why[1]} auto wide />
                )}
              </Fragment>
            ))}
          </dl>
        )}
      </CardBody>
    </Card>
  );
};

/** Its lines: what is asked, what was lowered of it, and what the store gave and has still to give. */
const LinesCard = ({
  request,
}: {
  request: AdministrationMaterialRequestDetailDto;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const figure = (qty: number): JSX.Element => (
    <span className="whitespace-nowrap tabular-nums">{formatNumber(qty, locale)}</span>
  );
  const columns: Column<AdministrationMaterialRequestLineDto>[] = [
    {
      key: 'itemCode',
      header: t(`${ANY}.lines.itemCode`),
      render: (line) => (
        <span className="whitespace-nowrap font-mono text-xs" dir="ltr">
          {line.itemCode}
        </span>
      ),
    },
    {
      key: 'item',
      header: t(`${ANY}.lines.item`),
      render: (line) => (
        <span className="flex flex-wrap items-center gap-1.5">
          <span>{localized(line.itemName, locale)}</span>
          {line.itemInactive && <Badge size="sm">{t('administration.status.inactive')}</Badge>}
        </span>
      ),
    },
    {
      key: 'unit',
      header: t(`${ANY}.lines.unit`),
      render: (line) => (
        <>
          {line.unitName === null ? '—' : localized(line.unitName, locale)}
          <StockUnitMark of="material" line={line} />
        </>
      ),
    },
    {
      key: 'qty',
      header: t(`${ANY}.lines.qty`),
      align: 'end',
      render: (line) => figure(line.qty),
    },
    {
      key: 'cut',
      header: t(`${ANY}.lines.cut`),
      align: 'end',
      render: (line) => (line.cancelledQty > 0 ? figure(line.cancelledQty) : '—'),
    },
    // Nothing can be issued of a request before its approval, nor of one that ended without it.
    ...(showsIssue(request)
      ? [
          {
            key: 'issued',
            header: t(`${P}.lines.issued`),
            align: 'end' as const,
            render: (line: AdministrationMaterialRequestLineDto) =>
              line.issuedQty > 0 ? figure(line.issuedQty) : '—',
          },
          {
            key: 'left',
            header: t(`${P}.lines.left`),
            align: 'end' as const,
            render: (line: AdministrationMaterialRequestLineDto) => figure(leftToIssue(line)),
          },
        ]
      : []),
    {
      key: 'notes',
      header: t(`${ANY}.lines.notes`),
      render: (line) => (line.notes === null ? '—' : <span dir="auto">{line.notes}</span>),
    },
  ];
  return (
    <Card className="lg:col-span-3">
      <CardHeader title={t(`${ANY}.sections.lines`)} />
      <CardBody>
        <DataTable
          embedded
          // Up to eight columns, most of them narrow: the lower floor, so they fit a desktop's page.
          minColumnWidth={6.5}
          columns={columns}
          rows={request.lines}
          rowKey={(line) => line.lineId}
          empty={t(`${ANY}.noLines`)}
        />
      </CardBody>
    </Card>
  );
};

// ── The page ────────────────────────────────────────────────────────────────

/** An act the record has a button for. */
type MaterialRequestAct = RequestAct<(typeof MATERIAL_RECORD_ACTS)[number]>;
/** The open dialog, if any, by the act whose button opened it — every act but the two that have a route. */
type OpenAct = Exclude<MaterialRequestAct['key'], 'edit' | 'issue'> | null;

/** The acts a record is opened to do next: its submission, its decision, and the issue of its goods. */
const PRIMARY: readonly string[] = ['submit', 'decide', 'issue'];

/** One request's record, mounted for one id: no dialog of it outlives it. */
const MaterialRequestRecord = ({ id }: { id: string }): JSX.Element => {
  const t = useT();
  const can = useCan();
  const navigate = useNavigate();
  const { data: request, isPending, isFetching, isPaused, error, refetch } = useMaterialRequest(id);
  const [open, setOpen] = useState<OpenAct>(null);
  /** Closes the dialog of the act answered, and never another opened while its answer was out. */
  const close = (answered: OpenAct) => (): void =>
    setOpen((now) => (now === answered ? null : now));
  const returnedBy = usePersonName(request?.returnedByUserId ?? null);
  const asksIssues = request !== undefined && showsIssue(request);
  const issues = useRequestStockIssues(id, asksIssues);
  // Refused, the request is out of the reader's reach now: the record is asked, and says so.
  useEffect(() => {
    if (asksIssues && readRefused(issues.error)) void refetch();
  }, [issues.error]);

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
  // Lost with the connection, an act's re-read waits for it to come back: it has read nothing yet.
  const rereading = isFetching || isPaused;
  const title = request.number ?? t(unnumberedKey(request.status));
  const acts = actsDrawn(request, MATERIAL_RECORD_ACTS);
  const reasonOf = (act: MaterialRequestAct): string | undefined =>
    act.enabled || act.reason === null ? undefined : t(`${ANY}.reasons.${act.reason}`);
  /** Why the acts of a group are held, each reason once, to stand under their buttons. */
  const reasonsOf = (group: readonly MaterialRequestAct[]): JSX.Element[] =>
    [...new Set(group.flatMap((act) => reasonOf(act) ?? []))].map((reason) => (
      <p key={reason} data-act-reason="" className="text-xs text-slate-500 dark:text-slate-400">
        {reason}
      </p>
    ));
  const actButton = (act: MaterialRequestAct): JSX.Element => {
    const why = reasonOf(act);
    const { key } = act;
    return (
      <Button
        key={key}
        size="sm"
        variant={PRIMARY.includes(key) ? 'primary' : 'secondary'}
        disabled={!act.enabled}
        data-material-act={key}
        {...(why === undefined ? {} : { title: why })}
        {...(key === 'edit' ? { leftIcon: <EditIcon className="h-4 w-4" /> } : {})}
        onClick={() => {
          if (key === 'edit') navigate(`/administration/material-requests/${request.id}/edit`);
          else if (key === 'issue') {
            navigate(`/administration/stock-issues/new?materialRequestId=${request.id}`);
          } else setOpen(key);
        }}
      >
        {t(
          key === 'cancelRemainder'
            ? remainderActKey(remainderDoorOf(act.permission))
            : `${ANY}.acts.${key}`,
        )}
      </Button>
    );
  };
  const headerReasons = reasonsOf(acts.header);
  // The third column holds the chain and the rounds before it: drawn only when there is either.
  const side = request.approvalTrail !== null || request.approvalRounds.length > 0;
  const beside = side ? 'lg:col-span-2' : 'lg:col-span-3';

  return (
    <PageContainer>
      <PageHeader
        title={title}
        breadcrumbs={[
          { label: t('administration.module.title'), to: '/administration' },
          {
            label: t('administration.nav.materialRequests'),
            // Whoever decides requests and does not read them has no register to go back to.
            ...(can('administrationMaterialRequest.view')
              ? { to: '/administration/material-requests' }
              : {}),
          },
          { label: title },
        ]}
        aside={<PurchaseRequestStatusBadge status={request.status} />}
        {...(acts.header.length === 0
          ? {}
          : {
              actions: (
                <>
                  {acts.header.map(actButton)}
                  {headerReasons.length > 0 && (
                    <div className="basis-full sm:text-end">{headerReasons}</div>
                  )}
                </>
              ),
            })}
      />

      {unread && (
        <div
          role="alert"
          data-material-unread=""
          className="mb-4 flex flex-col items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 sm:flex-row sm:items-center sm:gap-x-3 dark:bg-red-950/40 dark:text-red-300"
        >
          <p className="min-w-0 sm:flex-1">{t(`${ANY}.unread`)}</p>
          <Button size="sm" variant="secondary" loading={isFetching} onClick={() => void refetch()}>
            {t('common.retry')}
          </Button>
        </div>
      )}

      {request.status === 'draft' && request.returnedAt !== null && (
        <div
          role="status"
          data-material-returned=""
          className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <p className="font-medium">{t(`${ANY}.returnedNotice`)}</p>
          {request.returnReason !== null && (
            <p className="mt-0.5">
              <span dir="auto">{request.returnReason}</span>
            </p>
          )}
          {returnedBy !== null && (
            <p className="mt-0.5">
              {t(`${ANY}.fields.returnedBy`)}: <span dir="auto">{returnedBy}</span>
            </p>
          )}
        </div>
      )}

      {/* One column of zero minimum below `lg`, so no card widens past a phone's screen. */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <RequestCard request={request} className={beside} />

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
                        {reasonsOf(acts.panel)}
                      </div>
                    ),
                  })}
            />
            <EarlierRounds rounds={request.approvalRounds} />
          </div>
        )}

        <MaterialRequestAttachments
          className={beside}
          request={request}
          unread={unread}
          rereading={rereading}
          onScanPending={() => void refetch()}
        />

        <LinesCard request={request} />

        {asksIssues && (
          <RequestIssues read={issues} requestLines={request.lines} className="lg:col-span-3" />
        )}
      </div>

      <SubmitMaterialRequestDialog
        open={open === 'submit'}
        onClose={close('submit')}
        request={request}
        unread={unread}
        rereading={rereading}
      />
      <DecideMaterialRequestDialog
        open={open === 'decide'}
        onClose={close('decide')}
        request={request}
        unread={unread}
        rereading={rereading}
      />
      <ReturnMaterialRequestDialog
        open={open === 'return'}
        onClose={close('return')}
        request={request}
        unread={unread}
        rereading={rereading}
      />
      <CancelMaterialRequestDialog
        open={open === 'cancel' || open === 'withdraw'}
        onClose={close(open === 'withdraw' ? 'withdraw' : 'cancel')}
        request={request}
        unread={unread}
        rereading={rereading}
        act={open === 'withdraw' ? 'withdraw' : 'cancel'}
      />
      <CancelMaterialRequestRemainderDialog
        open={open === 'cancelRemainder'}
        onClose={close('cancelRemainder')}
        request={request}
        unread={unread}
        rereading={rereading}
      />
    </PageContainer>
  );
};

export const MaterialRequestDetailPage = (): JSX.Element => {
  const { id = '' } = useParams<{ id: string }>();
  return <MaterialRequestRecord key={id} id={id} />;
};
