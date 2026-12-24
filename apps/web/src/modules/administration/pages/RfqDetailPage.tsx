// One request for quotation's record (P3 plan §9.4): what is asked for and where from, who was
// invited, by when, and where it stands. Written after the module's purchase-request record: the
// number — or «مسودة» — is the title, the status beside it, and each act a dialog on this page.
//
// THE ACTS COME FROM THE RECORD (design §13.4 rule 1): one button per act the server lists that
// these screens can run (`rfqActs`), enabled or disabled with its reason. A reader of `.view` alone
// sees none.
//
// EACH INVITED SUPPLIER HAS A PRINT OF ITS OWN, drawn while the server says the request prints now
// (`papers`) — an RFQ cancelled as a draft has no paper. The sheet the award is signed on prints from
// the comparison's header, on the same word (P3.W2): it prints before there is an award, and of an RFQ
// cancelled without one. A print writes nothing, so it is a call and not one of the module's writes;
// one that is refused re-reads the record, since what the page showed is no longer so.
//
// A RE-READ THAT FAILS LEAVES THE RECORD, and a line above it says so with a retry: an act may have
// moved the RFQ already, and nothing asks again by itself before a signal or a reconnect. An act's
// dialog refused for a moved version then never says that the page shows the RFQ as it now is.
//
// The stamps hold account ids only: the names are read from the platform's directory, and an
// account gone or not yet read is a dash, never its id. A stamp is written as its day, as the purchase
// request's record writes them. The response time is Cairo's for every reader, to the minute, whatever
// clock the browser keeps; so is the paper's.
//
// ONCE ISSUED THE RFQ TAKES QUOTATIONS (P3.W2), and they are compared, each read apart from the record:
// the page holds both reads, so its one alert speaks for them all, and hands each to the card that draws
// it. A draft has neither and asks for neither. Once awarded, whoever may write an order has what is left
// of the award read too, for the card of the orders (P4.W2). The record's own dialogs are told of the
// record's read alone: a list that could not be read again says nothing of whether the RFQ moved. The
// award's dialog is told of none, since it reads the comparison itself at each opening.
//
// THE AWARD'S CARD SAYS WHAT THE AWARD STORED, never a figure worked out again from today's comparison:
// its total, what the policy asked and how many counted, and who won each line and why.
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  type AdministrationRfqDetailDto,
  type AdministrationRfqLineDto,
  type AdministrationRfqPaperDto,
  type AdministrationRfqSourceDto,
  type Locale,
  type PrintAdministrationRfq,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useCan } from '../../../platform/rbac/Can';
import { useDirectoryProfile } from '../../../platform/directory';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { LoadingState } from '../../../shared/ui/states/LoadingState';
import { Badge } from '../../../shared/ui/Badge';
import { Button } from '../../../shared/ui/Button';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { EditIcon, PlusIcon, PrinterIcon } from '../../../shared/ui/icons';
import { toast } from '../../../shared/ui/toast/toast-store';
import {
  formatBusinessDateTime,
  formatDate,
  formatMoney,
  formatNumber,
  localized,
} from '../../../shared/lib/format';
import { printRfq } from '../api/rfqs-api';
import { usePurchaseOrderAward } from '../api/purchase-orders-queries';
import { useRfq, useRfqComparison, useRfqQuotations } from '../api/rfqs-queries';
import { AwardDialog } from '../components/AwardDialog';
import { Fact } from '../components/DocumentFacts';
import { OrdersCard, SuppliersToOrder } from '../components/OrderCitations';
import { QuotationsCard } from '../components/QuotationsCard';
import { RecordErrorState } from '../components/RecordErrorState';
import {
  CancelRfqDialog,
  CloseRfqBiddingDialog,
  IssueRfqDialog,
} from '../components/RfqActionDialogs';
import { RfqComparison } from '../components/RfqComparison';
import { RfqStatusBadge } from '../components/RfqStatusBadge';
import { RfqSignedCopy } from '../components/SignedCopyCard';
import { nameOf } from '../lib/purchase-request-view';
import { rfqActs, rfqUnnumberedKey, type RfqAct } from '../lib/rfq-view';
import { printRfqPaper } from '../lib/rfq-print';
import { readRefused, rfqRefusalAlert } from '../lib/refusals';

const P = 'administration.rfqs';

type Translate = ReturnType<typeof useT>;

/**
 * Prints one paper, and says why when nothing was printed: the browser blocked the tab, or the server
 * refused the paper. Answers whether it was refused, so the record is read again. The toast's title is
 * cut to one line, so the reason is its description.
 */
export const printAndSay = async (
  load: () => Promise<AdministrationRfqPaperDto>,
  locale: Locale,
  t: Translate,
): Promise<{ refused: boolean }> => {
  try {
    const paper = await printRfqPaper(load, {
      waiting: t('common.loading'),
      print: t('common.print'),
      close: t('common.close'),
    });
    if (paper === null) toast.error(t(`${P}.paper.failed`), t(`${P}.paper.popupBlocked`));
    return { refused: false };
  } catch (error) {
    toast.error(t(`${P}.paper.failed`), rfqRefusalAlert(error, locale, t));
    return { refused: true };
  }
};

/** Which act's dialog is open; `edit` and `recordQuotation` are pages, never a dialog. */
type OpenAct = Exclude<RfqAct['key'], 'edit' | 'recordQuotation'> | null;

/** One line's sources: the request it is of, opened by whoever may read one, and how much. */
const Sources = ({ sources }: { sources: readonly AdministrationRfqSourceDto[] }): JSX.Element => {
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  // The request's record opens under either key, as its route does.
  const mayOpen =
    can('administrationPurchaseRequest.view') || can('administrationPurchaseRequest.approve');
  return (
    <ul className="space-y-1">
      {sources.map((source) => {
        const number =
          source.purchaseRequestNumber === null ? null : (
            <span dir="ltr" className="whitespace-nowrap font-mono text-xs">
              {source.purchaseRequestNumber}
            </span>
          );
        return (
          <li key={source.prLineId} data-rfq-source={source.prLineId}>
            {number === null ? (
              '—'
            ) : mayOpen ? (
              <Link
                to={`/administration/purchase-requests/${source.purchaseRequestId}`}
                className="text-brand-700 hover:underline dark:text-brand-300"
              >
                {number}
              </Link>
            ) : (
              number
            )}
            {' — '}
            <span className="whitespace-nowrap tabular-nums">
              {formatNumber(source.qty, locale)}
            </span>
          </li>
        );
      })}
    </ul>
  );
};

interface PrintsOfRfq {
  rfq: AdministrationRfqDetailDto;
  /** The server refused a paper: the record is behind. */
  onRefused: () => void;
}

/** Prints an RFQ's papers from one card, one at a time: its buttons wait while `printing`. */
const usePaperPrint = ({
  rfq,
  onRefused,
}: PrintsOfRfq): { printing: boolean; print: (paper: PrintAdministrationRfq) => Promise<void> } => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [printing, setPrinting] = useState(false);
  const print = async (paper: PrintAdministrationRfq): Promise<void> => {
    setPrinting(true);
    try {
      const { refused } = await printAndSay(() => printRfq(rfq.id, paper), locale, t);
      if (refused) onRefused();
    } finally {
      setPrinting(false);
    }
  };
  return { printing, print };
};

/** The sheet the award is signed on, for the comparison's header. */
const AwardSheetPrint = (props: PrintsOfRfq): JSX.Element => {
  const t = useT();
  const { printing, print } = usePaperPrint(props);
  return (
    <Button
      size="sm"
      variant="secondary"
      leftIcon={<PrinterIcon className="h-4 w-4" />}
      disabled={printing}
      data-award-sheet-print=""
      onClick={() => void print({ kind: 'awardSheet' })}
    >
      {t(`${P}.paper.award.print`)}
    </Button>
  );
};

/** The invited suppliers, each with the print of its own copy. */
const InvitedSuppliers = ({ rfq, onRefused }: PrintsOfRfq): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { printing, print } = usePaperPrint({ rfq, onRefused });
  const prints = rfq.papers.includes('request');

  return (
    <Card>
      <CardHeader
        title={t(`${P}.sections.suppliers`)}
        description={formatNumber(rfq.invitedSuppliers.length, locale)}
      />
      <CardBody>
        {rfq.invitedSuppliers.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">{t(`${P}.noSuppliers`)}</p>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {rfq.invitedSuppliers.map((supplier) => {
              const name = localized(supplier.name, locale);
              return (
                <li
                  key={supplier.supplierId}
                  className="flex items-center gap-3 py-2"
                  data-rfq-supplier={supplier.supplierId}
                >
                  <div className="min-w-0 flex-1">
                    {/* In its own direction, on a line that keeps the page's side. */}
                    <p className="flex text-sm font-medium text-slate-800 dark:text-slate-100">
                      <span dir="auto" className="min-w-0 truncate" title={name}>
                        {name}
                      </span>
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      <span dir="ltr" className="whitespace-nowrap font-mono">
                        {supplier.code}
                      </span>
                    </p>
                  </div>
                  {prints && (
                    <Button
                      size="icon"
                      variant="ghost"
                      className="shrink-0"
                      disabled={printing}
                      aria-label={`${t('common.print')} — ${name}`}
                      title={t('common.print')}
                      onClick={() =>
                        void print({ kind: 'request', supplierId: supplier.supplierId })
                      }
                    >
                      <PrinterIcon className="h-4 w-4" />
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </CardBody>
    </Card>
  );
};

/** What the award stored: what it came to against the policy, then who won each line and why. */
const AwardCard = ({
  rfq,
  figures,
  className,
}: {
  rfq: AdministrationRfqDetailDto;
  figures: NonNullable<AdministrationRfqDetailDto['awardFigures']>;
  className: string;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  return (
    <Card className={className}>
      <CardHeader title={t(`${P}.sections.award`)} />
      <CardBody className="space-y-3">
        <dl className="grid gap-x-6 sm:grid-cols-2">
          <Fact
            label={t(`${P}.comparison.awardedTotal`)}
            value={formatMoney(figures.awardedTotal, figures.currency, locale)}
            note={t(`${P}.comparison.valueNote`)}
            wide
          />
          <Fact
            label={t(`${P}.comparison.required`)}
            value={formatNumber(figures.requiredQuotations, locale)}
          />
          <Fact
            label={t(`${P}.comparison.valid`)}
            value={formatNumber(figures.validQuotations, locale)}
          />
          {figures.shortfallReason !== null && (
            <Fact
              label={t(`${P}.comparison.shortfallReason`)}
              value={figures.shortfallReason}
              auto
              wide
            />
          )}
        </dl>
        <ul className="divide-y divide-slate-100 border-t border-slate-100 dark:divide-slate-800 dark:border-slate-800">
          {rfq.lines.map((line) => {
            const award = rfq.awards.find(({ lineId }) => lineId === line.lineId);
            // An award names its supplier by id alone, and whoever quoted was invited.
            const winner = rfq.invitedSuppliers.find(
              ({ supplierId }) => supplierId === award?.supplierId,
            );
            const name = winner === undefined ? '—' : localized(winner.name, locale);
            return (
              <li
                key={line.lineId}
                className="grid gap-x-6 gap-y-1 py-2 text-sm sm:grid-cols-2"
                data-award-of={line.lineId}
              >
                <p className="text-slate-800 dark:text-slate-100">
                  {localized(line.itemName, locale)}{' '}
                  <span
                    dir="ltr"
                    className="whitespace-nowrap font-mono text-xs text-slate-500 dark:text-slate-400"
                  >
                    {line.itemCode}
                  </span>
                </p>
                {award === undefined ? (
                  <p className="text-slate-500 dark:text-slate-400">
                    {t('administration.purchaseRequests.sourcing.lineNotAwarded')}
                  </p>
                ) : (
                  <div className="min-w-0 space-y-0.5">
                    <p className="font-medium text-slate-800 dark:text-slate-100">
                      <span dir="auto">{name}</span>
                    </p>
                    {award.justification !== null && (
                      <p className="text-slate-600 dark:text-slate-300">
                        <span className="text-slate-500 dark:text-slate-400">
                          {t(`${P}.comparison.justification`)}:
                        </span>{' '}
                        <span dir="auto">{award.justification}</span>
                      </p>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </CardBody>
    </Card>
  );
};

/** One RFQ's record, mounted for one id: neither its dialogs nor its print outlive it. */
const RfqRecord = ({ id }: { id: string }): JSX.Element => {
  const t = useT();
  const can = useCan();
  const navigate = useNavigate();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { data: rfq, isPending, isFetching, error, refetch } = useRfq(id);
  const issued = rfq !== undefined && rfq.issuedAt !== null;
  const quotations = useRfqQuotations(id, issued);
  const comparison = useRfqComparison(id, issued);
  // The two keys the order's editor opens under, so no button here leads to a refusal.
  const mayOrder =
    rfq?.status === 'awarded' &&
    can('administrationPurchaseOrder.view') &&
    can('administrationPurchaseOrder.create');
  const toOrder = usePurchaseOrderAward(id, null, mayOrder);
  // A read refused now lists nothing it held, as the quotations' and the comparison's cards do.
  const award = mayOrder && !readRefused(toOrder.error) ? toOrder.data : undefined;
  // A draft asks for neither, and yet is answered what the issue's dialog last read into the comparison's
  // place in the cache: that dialog says it, never this page.
  const listed = [...(issued ? [quotations, comparison] : []), ...(mayOrder ? [toOrder] : [])];
  // One refused is the record's own reach lost, or the RFQ gone: the record is asked, and says so.
  useEffect(() => {
    if (listed.some((read) => readRefused(read.error))) void refetch();
  }, [quotations.error, comparison.error, toOrder.error]);
  const [open, setOpen] = useState<OpenAct>(null);
  /** Closes the dialog of the act answered, and never another opened while its answer was out. */
  const close = (answered: OpenAct) => (): void =>
    setOpen((now) => (now === answered ? null : now));
  const createdBy = nameOf(useDirectoryProfile(rfq?.createdByUserId ?? null).data);
  const issuedBy = nameOf(useDirectoryProfile(rfq?.issuedByUserId ?? null).data);
  const biddingClosedBy = nameOf(useDirectoryProfile(rfq?.biddingClosedByUserId ?? null).data);
  const awardedBy = nameOf(useDirectoryProfile(rfq?.awardedByUserId ?? null).data);
  const cancelledBy = nameOf(useDirectoryProfile(rfq?.cancelledByUserId ?? null).data);

  if (isPending) {
    return (
      <PageContainer>
        <LoadingState />
      </PageContainer>
    );
  }
  // A re-read that fails keeps the record it holds, and a dialog open on it with what was typed: it
  // asks by itself when the response time comes and on every signal. One that is refused says the RFQ
  // is out of the reader's reach now, and takes the record away.
  if (rfq === undefined || readRefused(error)) {
    return (
      <PageContainer>
        <RecordErrorState error={error} onRetry={() => void refetch()} />
      </PageContainer>
    );
  }

  /** The last read of the record held came to nothing: what stands here may be out of date. */
  const unread = error !== null;
  /**
   * The reads whose last answer never came, each leaving what it held on the page: the alert stands
   * for them all, and its retry asks for them and for nothing else. A list or a comparison never read,
   * or refused, says so in its own card.
   */
  const behind = [
    ...(unread ? [{ refetch, isFetching }] : []),
    ...listed.filter(
      (read) => read.data !== undefined && read.error !== null && !readRefused(read.error),
    ),
  ];
  const reread = (): void => void refetch();
  const title = rfq.number ?? t(rfqUnnumberedKey(rfq.status));
  const acts = rfqActs(rfq);
  const actButton = (act: RfqAct): JSX.Element => {
    const why = act.enabled || act.reason === null ? undefined : t(`${P}.reasons.${act.reason}`);
    const common = {
      size: 'sm' as const,
      disabled: !act.enabled,
      'data-rfq-act': act.key,
      ...(why === undefined ? {} : { title: why }),
    };
    if (act.key === 'edit') {
      return (
        <Button
          key={act.key}
          {...common}
          variant="secondary"
          leftIcon={<EditIcon className="h-4 w-4" />}
          onClick={() => navigate(`/administration/rfqs/${rfq.id}/edit`)}
        >
          {t(`${P}.acts.edit`)}
        </Button>
      );
    }
    if (act.key === 'recordQuotation') {
      return (
        <Button
          key={act.key}
          {...common}
          variant="primary"
          leftIcon={<PlusIcon className="h-4 w-4" />}
          onClick={() => navigate(`/administration/rfqs/${rfq.id}/quotations/new`)}
        >
          {t(`${P}.acts.recordQuotation`)}
        </Button>
      );
    }
    const dialogKey = act.key;
    return (
      <Button
        key={act.key}
        {...common}
        variant={dialogKey === 'cancel' ? 'secondary' : 'primary'}
        onClick={() => setOpen(dialogKey)}
      >
        {t(`${P}.acts.${act.key}`)}
      </Button>
    );
  };

  const lineColumns: Column<AdministrationRfqLineDto>[] = [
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
      // Marked as the request's own record marks it (OD-14 C), from the kind the line copied.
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
      key: 'sources',
      header: t(`${P}.lines.sources`),
      render: (line) => <Sources sources={line.sources} />,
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
          { label: t('administration.nav.rfqs'), to: '/administration/rfqs' },
          { label: title },
        ]}
        aside={<RfqStatusBadge status={rfq.status} />}
        {...(acts.length === 0 ? {} : { actions: <>{acts.map(actButton)}</> })}
      />

      {/* As the editor's alert, whose retry reads the RFQ again too. */}
      {behind.length > 0 && (
        <div
          role="alert"
          data-rfq-unread=""
          className="mb-4 flex flex-col items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 sm:flex-row sm:items-center sm:gap-x-3 dark:bg-red-950/40 dark:text-red-300"
        >
          <p className="min-w-0 sm:flex-1">{t(`${P}.unread`)}</p>
          <Button
            size="sm"
            variant="secondary"
            loading={behind.some((read) => read.isFetching)}
            onClick={() => behind.forEach((read) => void read.refetch())}
          >
            {t('common.retry')}
          </Button>
        </div>
      )}

      {/* One column of zero minimum below `lg`, so no card widens past a phone's screen. */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title={t(`${P}.sections.request`)} />
          <CardBody>
            <dl className="grid gap-x-6 sm:grid-cols-2">
              <Fact label={t(`${P}.fields.subject`)} value={rfq.subject} auto wide />
              <Fact label={t(`${P}.fields.branch`)} value={localized(rfq.branchName, locale)} />
              <Fact
                label={t(`${P}.fields.responseDueAt`)}
                value={
                  rfq.responseDueAt === null
                    ? null
                    : formatBusinessDateTime(rfq.responseDueAt, locale)
                }
              />
              <Fact label={t(`${P}.fields.createdAt`)} value={formatDate(rfq.createdAt, locale)} />
              <Fact label={t(`${P}.fields.createdBy`)} value={createdBy} auto />
              <Fact label={t(`${P}.fields.notes`)} value={rfq.notes} auto wide />
              {rfq.issuedAt !== null && (
                <>
                  <Fact
                    label={t(`${P}.fields.issuedAt`)}
                    value={formatDate(rfq.issuedAt, locale)}
                  />
                  <Fact label={t(`${P}.fields.issuedBy`)} value={issuedBy} auto />
                </>
              )}
              {rfq.biddingClosedAt !== null && (
                <>
                  <Fact
                    label={t(`${P}.fields.biddingClosedAt`)}
                    value={formatDate(rfq.biddingClosedAt, locale)}
                  />
                  <Fact label={t(`${P}.fields.biddingClosedBy`)} value={biddingClosedBy} auto />
                </>
              )}
              {rfq.awardedAt !== null && (
                <>
                  <Fact
                    label={t(`${P}.fields.awardedAt`)}
                    value={formatDate(rfq.awardedAt, locale)}
                  />
                  <Fact label={t(`${P}.fields.awardedBy`)} value={awardedBy} auto />
                </>
              )}
              {rfq.cancelledAt !== null && (
                <>
                  <Fact
                    label={t(`${P}.fields.cancelledAt`)}
                    value={formatDate(rfq.cancelledAt, locale)}
                  />
                  <Fact label={t(`${P}.fields.cancelledBy`)} value={cancelledBy} auto />
                  {/* A draft ends with no reason (P3 plan §7.1). */}
                  {rfq.cancelReason !== null && (
                    <Fact
                      label={t(`${P}.fields.cancelReason`)}
                      value={rfq.cancelReason}
                      auto
                      wide
                    />
                  )}
                </>
              )}
            </dl>
          </CardBody>
        </Card>

        <InvitedSuppliers rfq={rfq} onRefused={reread} />

        <Card className="lg:col-span-3">
          <CardHeader title={t(`${P}.sections.lines`)} />
          <CardBody>
            <DataTable
              embedded
              columns={lineColumns}
              rows={rfq.lines}
              rowKey={(line) => line.lineId}
              empty={t(`${P}.noLines`)}
            />
          </CardBody>
        </Card>

        {issued && (
          <>
            <QuotationsCard rfq={rfq} read={quotations} className="lg:col-span-3" />
            <RfqComparison
              rfq={rfq}
              read={comparison}
              quotations={quotations}
              className="lg:col-span-3"
              {...(rfq.papers.includes('awardSheet')
                ? { actions: <AwardSheetPrint rfq={rfq} onRefused={reread} /> }
                : {})}
            />
          </>
        )}

        {rfq.awardFigures !== null && (
          <AwardCard rfq={rfq} figures={rfq.awardFigures} className="lg:col-span-2" />
        )}
        <RfqSignedCopy rfq={rfq} unread={unread} rereading={isFetching} onRefused={reread} />
        {/* An order comes from an award alone (P4Q-2). */}
        {rfq.awardFigures !== null && (
          <OrdersCard orders={rfq.orders} className="lg:col-span-3">
            {award !== undefined && <SuppliersToOrder rfqId={id} offers={award.offers} />}
            {/* As the order's record says what is left of its own lines was not read. */}
            {mayOrder && award === undefined && toOrder.error !== null && (
              <div className="mt-3 flex flex-wrap items-center gap-3" data-rfq-to-order-unread="">
                <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                  {t('administration.purchaseOrders.toOrder.unread')}
                </p>
                <Button
                  size="sm"
                  variant="secondary"
                  loading={toOrder.isFetching}
                  onClick={() => void toOrder.refetch()}
                >
                  {t('common.retry')}
                </Button>
              </div>
            )}
          </OrdersCard>
        )}
      </div>

      <IssueRfqDialog
        open={open === 'issue'}
        onClose={close('issue')}
        rfq={rfq}
        unread={unread}
        rereading={isFetching}
      />
      <CloseRfqBiddingDialog
        open={open === 'closeBidding'}
        onClose={close('closeBidding')}
        rfq={rfq}
        unread={unread}
        rereading={isFetching}
      />
      <AwardDialog open={open === 'award'} onClose={close('award')} rfq={rfq} />
      <CancelRfqDialog
        open={open === 'cancel'}
        onClose={close('cancel')}
        rfq={rfq}
        unread={unread}
        rereading={isFetching}
      />
    </PageContainer>
  );
};

export const RfqDetailPage = (): JSX.Element => {
  const { id = '' } = useParams<{ id: string }>();
  return <RfqRecord key={id} id={id} />;
};
