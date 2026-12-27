// One opening balance's record (P5 plan §9.4; P5.W2): the store it opens and the day of its count, who
// prepared it, the files that show the count, and its lines. Written after the stock adjustment's record,
// without the approval's column: nobody decides an opening, and whoever posts it is not who prepared it.
//
// THE ACTS COME FROM THE RECORD (design §13.4 rule 1): a draft's edit, on a page of its own, and the posting
// and the cancel, each a dialog here (`openingBalanceActs`). AN ACT THAT IS HELD SAYS WHY IN WORDS under the
// buttons: a title is read with a mouse alone. So whoever wrote or edited the opening reads, beside a
// posting they may not press, that somebody else does it.
//
// A COST IS SHOWN TO WHOEVER THE RECORD SAYS MAY READ IT (`showsCosts`, §9.3), and for no one else is there a
// column at all. A cost that nobody typed is a dash, and no page sums them (OD-37 A).
//
// THE REGISTER'S KEY IS THE RECORD'S, so its crumb is always a link. The record is mounted afresh for each
// `:id`, so a dialog left open across Back or Forward never acts on another opening.
//
// A RE-READ THAT FAILS LEAVES THE RECORD, and a line above it says so with a retry. Who prepared it comes
// with the record; the stamps hold account ids, whose names are the platform directory's. An account gone,
// or not yet read, is a dash.
import { Fragment, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ADMINISTRATION_EVIDENCE_MAX_MB,
  ADMINISTRATION_EVIDENCE_MIMES,
  type AdministrationOpeningBalanceDetailDto,
  type AdministrationOpeningBalanceLineDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useDirectoryProfile } from '../../../platform/directory';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { Button } from '../../../shared/ui/Button';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { EditIcon } from '../../../shared/ui/icons';
import { LoadingState } from '../../../shared/ui/states/LoadingState';
import { formatDate, formatMoney, formatNumber, localized } from '../../../shared/lib/format';
import { fetchOpeningBalanceAttachment } from '../api/opening-balances-api';
import {
  useAddOpeningBalanceAttachment,
  useOpeningBalance,
  useRemoveOpeningBalanceAttachment,
} from '../api/opening-balances-queries';
import {
  DocumentAttachments,
  isolatedLabel,
  type DocumentAttachmentsProps,
} from '../components/DocumentAttachments';
import { Fact } from '../components/DocumentFacts';
import {
  CancelOpeningBalanceDialog,
  PostOpeningBalanceDialog,
  nameOfOpening,
  sayOpeningBalanceOutcome,
} from '../components/OpeningBalanceActionDialogs';
import { PostingStatusBadge } from '../components/PostingStatusBadge';
import { RecordErrorState } from '../components/RecordErrorState';
import { StockUnitMark } from '../components/StockMoves';
import { openingBalanceActs, type OpeningBalanceAct } from '../lib/opening-balance-view';
import { formatYmd, nameOf } from '../lib/purchase-request-view';
import { readRefused } from '../lib/refusals';
import { stockAdjustmentUnnumberedKey } from '../lib/stock-adjustment-view';

const P = 'administration.openingBalances';
/** What every stock document says alike is said in the adjustment's words. */
const STOCK = 'administration.stockAdjustments';

/** A second part of one card's facts, after a rule. */
const NEXT_FACTS =
  'mt-3 grid gap-x-6 border-t border-slate-100 pt-2 sm:grid-cols-2 dark:border-slate-800';

/** Which act's dialog is open; the edit is a page of its own. */
type OpenAct = Exclude<OpeningBalanceAct['key'], 'edit'> | null;

/** An account's name from the directory, or null: none given, not yet read, or gone. */
const usePersonName = (id: string | null): string | null => nameOf(useDirectoryProfile(id).data);

// ── The files ───────────────────────────────────────────────────────────────

/** What a file may be: a phone photo, or a scanned or saved PDF (OD-76 formats (i)). */
const TAKES = { mimes: ADMINISTRATION_EVIDENCE_MIMES, maxMb: ADMINISTRATION_EVIDENCE_MAX_MB };

const OpeningBalanceAttachments = ({
  opening,
  unread,
  rereading,
  onScanPending,
}: Pick<DocumentAttachmentsProps, 'onScanPending' | 'rereading' | 'unread'> & {
  opening: AdministrationOpeningBalanceDetailDto;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const add = useAddOpeningBalanceAttachment();
  const remove = useRemoveOpeningBalanceAttachment();
  return (
    <DocumentAttachments
      of="opening"
      record={opening}
      name={nameOfOpening(opening, locale)}
      takes={TAKES}
      words={{
        title: t(`${STOCK}.attachments.title`),
        none: t(`${P}.attachments.none`),
        full: t(`${P}.attachments.full`),
        labelHint: t(`${P}.attachments.labelHint`),
        removeBody: t(`${P}.attachments.removeBody`),
        unconfirmed: t(`${STOCK}.attachments.unconfirmed`),
        stale: t(`${P}.refusals.stale`),
        staleUnread: t(`${P}.refusals.staleUnread`),
        moved: t(`${P}.refusals.moved`),
      }}
      add={add}
      remove={remove}
      load={(attachmentId) => fetchOpeningBalanceAttachment(opening.id, attachmentId)}
      say={(outcome, answered) => sayOpeningBalanceOutcome(t, outcome, answered)}
      unread={unread}
      rereading={rereading}
      onScanPending={onScanPending}
      className="lg:col-span-3"
    />
  );
};

// ── The opening itself ──────────────────────────────────────────────────────

/** Which store it opens, as counted on which day, who prepared it, and how it ended. */
const OpeningCard = ({
  opening,
}: {
  opening: AdministrationOpeningBalanceDetailDto;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const postedBy = usePersonName(opening.postedByUserId);
  const cancelledBy = usePersonName(opening.cancelledByUserId);
  /** Everyone who wrote or edited it, whoever wrote it first: none of them posts it. */
  const preparedBy = new Intl.ListFormat(locale, { type: 'conjunction' }).format(
    opening.preparedBy.map(({ name }) =>
      isolatedLabel(nameOf(name === null ? null : { displayName: name }) ?? '—'),
    ),
  );
  /** How it ended: its day, and who ended it. */
  const ends: { at: string | null; atLabel: string; by: string | null; byLabel: string }[] = [
    {
      at: opening.postedAt,
      atLabel: t(`${STOCK}.fields.postedAt`),
      by: postedBy,
      byLabel: t(`${P}.fields.postedBy`),
    },
    {
      at: opening.cancelledAt,
      atLabel: t(`${STOCK}.fields.cancelledAt`),
      by: cancelledBy,
      byLabel: t('administration.purchaseRequests.fields.cancelledBy'),
    },
  ];
  const ended = ends.flatMap(({ at, ...end }) => (at === null ? [] : [{ ...end, at }]));

  return (
    <Card className="lg:col-span-3">
      <CardHeader title={t(`${P}.sections.opening`)} />
      <CardBody>
        <dl className="grid gap-x-6 sm:grid-cols-2">
          <Fact
            label={t(`${STOCK}.fields.warehouse`)}
            value={localized(opening.warehouse.name, locale)}
            auto
          />
          <Fact label={t(`${STOCK}.fields.warehouseCode`)} value={opening.warehouse.code} mono />
          <Fact label={t(`${STOCK}.fields.branch`)} value={localized(opening.branchName, locale)} />
          <Fact label={t(`${P}.fields.asOfDate`)} value={formatYmd(opening.asOfDate, locale)} />
          <Fact label={t(`${P}.fields.preparedBy`)} value={preparedBy} auto />
          <Fact
            label={t(`${STOCK}.fields.createdAt`)}
            value={formatDate(opening.createdAt, locale)}
          />
          <Fact label={t(`${STOCK}.fields.notes`)} value={opening.notes} auto wide />
        </dl>
        {ended.length > 0 && (
          <dl className={NEXT_FACTS} data-opening-stamps="">
            {ended.map(({ at, atLabel, by, byLabel }) => (
              <Fragment key={atLabel}>
                <Fact label={atLabel} value={formatDate(at, locale)} />
                <Fact label={byLabel} value={by} auto />
              </Fragment>
            ))}
          </dl>
        )}
      </CardBody>
    </Card>
  );
};

/** Its lines: what was counted of each item, and what one of it cost for a reader the costs are shown to. */
const LinesCard = ({
  opening: { currency, lines, showsCosts },
}: {
  opening: AdministrationOpeningBalanceDetailDto;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const columns: Column<AdministrationOpeningBalanceLineDto>[] = [
    {
      key: 'itemCode',
      header: t(`${STOCK}.lines.itemCode`),
      render: (line) => (
        <span className="whitespace-nowrap font-mono text-xs" dir="ltr">
          {line.itemCode}
        </span>
      ),
    },
    {
      key: 'item',
      header: t(`${STOCK}.lines.item`),
      render: (line) => localized(line.itemName, locale),
    },
    {
      key: 'unit',
      header: t(`${STOCK}.lines.unit`),
      render: (line) => (
        <>
          {line.unitName === null ? '—' : localized(line.unitName, locale)}
          <StockUnitMark of="opening" line={line} />
        </>
      ),
    },
    {
      key: 'qty',
      header: t(`${STOCK}.lines.qty`),
      align: 'end',
      render: (line) => (
        <span className="whitespace-nowrap tabular-nums">{formatNumber(line.qty, locale)}</span>
      ),
    },
    ...(showsCosts
      ? [
          {
            key: 'unitCost',
            header: t('administration.stock.movements.columns.unitCost'),
            align: 'end' as const,
            render: ({ unitCost }: AdministrationOpeningBalanceLineDto) =>
              unitCost === null ? (
                '—'
              ) : (
                <span className="whitespace-nowrap tabular-nums">
                  {formatMoney(unitCost, currency, locale)}
                </span>
              ),
          },
        ]
      : []),
    {
      key: 'notes',
      header: t(`${STOCK}.lines.notes`),
      render: (line) => (line.notes === null ? '—' : <span dir="auto">{line.notes}</span>),
    },
  ];
  return (
    <Card className="lg:col-span-3">
      <CardHeader title={t(`${STOCK}.sections.lines`)} />
      <CardBody>
        <DataTable
          embedded
          minColumnWidth={6.5}
          columns={columns}
          rows={lines}
          rowKey={(line) => line.lineId}
          empty={t(`${P}.noLines`)}
        />
      </CardBody>
    </Card>
  );
};

// ── The page ────────────────────────────────────────────────────────────────

/** One opening's record, mounted for one id: no dialog of it outlives it. */
const OpeningBalanceRecord = ({ id }: { id: string }): JSX.Element => {
  const t = useT();
  const navigate = useNavigate();
  const { data: opening, isPending, isFetching, isPaused, error, refetch } = useOpeningBalance(id);
  const [open, setOpen] = useState<OpenAct>(null);
  /** Closes the dialog of the act answered, and never another opened while its answer was out. */
  const close = (answered: OpenAct) => (): void =>
    setOpen((now) => (now === answered ? null : now));

  if (isPending) {
    return (
      <PageContainer>
        <LoadingState />
      </PageContainer>
    );
  }
  // A re-read that fails keeps the record it holds, and a dialog open on it. One that is refused says the
  // opening is out of the reader's reach now, and takes the record away.
  if (opening === undefined || readRefused(error)) {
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
  const title = opening.number ?? t(stockAdjustmentUnnumberedKey(opening.status));
  const acts = openingBalanceActs(opening);
  const reasonOf = (act: OpeningBalanceAct): string | undefined =>
    act.enabled || act.reason === null ? undefined : t(`${P}.reasons.${act.reason}`);
  /** Why acts are held, each reason once, to stand under the buttons. */
  const reasons = [...new Set(acts.flatMap((act) => reasonOf(act) ?? []))];
  const actButton = (act: OpeningBalanceAct): JSX.Element => {
    const why = reasonOf(act);
    const common = {
      size: 'sm' as const,
      disabled: !act.enabled,
      'data-opening-act': act.key,
      ...(why === undefined ? {} : { title: why }),
    };
    if (act.key === 'edit') {
      return (
        <Button
          key={act.key}
          {...common}
          variant="secondary"
          leftIcon={<EditIcon className="h-4 w-4" />}
          onClick={() => navigate(`/administration/stock/opening-balances/${opening.id}/edit`)}
        >
          {t(`${P}.acts.edit`)}
        </Button>
      );
    }
    const dialogKey = act.key;
    return (
      <Button
        key={act.key}
        {...common}
        variant={dialogKey === 'post' ? 'primary' : 'secondary'}
        onClick={() => setOpen(dialogKey)}
      >
        {t(`${P}.acts.${act.key}`)}
      </Button>
    );
  };

  return (
    <PageContainer>
      <PageHeader
        title={title}
        breadcrumbs={[
          { label: t('administration.module.title'), to: '/administration' },
          { label: t('administration.nav.stock'), to: '/administration/stock' },
          { label: t(`${P}.title`), to: '/administration/stock/opening-balances' },
          { label: title },
        ]}
        aside={<PostingStatusBadge status={opening.status} />}
        {...(acts.length === 0
          ? {}
          : {
              actions: (
                <>
                  {acts.map(actButton)}
                  {reasons.length > 0 && (
                    <div className="basis-full sm:text-end">
                      {reasons.map((reason) => (
                        <p
                          key={reason}
                          data-act-reason=""
                          className="text-xs text-slate-500 dark:text-slate-400"
                        >
                          {reason}
                        </p>
                      ))}
                    </div>
                  )}
                </>
              ),
            })}
      />

      {unread && (
        <div
          role="alert"
          data-opening-unread=""
          className="mb-4 flex flex-col items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 sm:flex-row sm:items-center sm:gap-x-3 dark:bg-red-950/40 dark:text-red-300"
        >
          <p className="min-w-0 sm:flex-1">{t(`${P}.unread`)}</p>
          <Button size="sm" variant="secondary" loading={isFetching} onClick={() => void refetch()}>
            {t('common.retry')}
          </Button>
        </div>
      )}

      {/* One column of zero minimum below `lg`, so no card widens past a phone's screen. */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <OpeningCard opening={opening} />

        <OpeningBalanceAttachments
          opening={opening}
          unread={unread}
          rereading={rereading}
          onScanPending={() => void refetch()}
        />

        <LinesCard opening={opening} />
      </div>

      <PostOpeningBalanceDialog
        open={open === 'post'}
        onClose={close('post')}
        opening={opening}
        unread={unread}
        rereading={rereading}
      />
      <CancelOpeningBalanceDialog
        open={open === 'cancel'}
        onClose={close('cancel')}
        opening={opening}
        unread={unread}
        rereading={rereading}
      />
    </PageContainer>
  );
};

export const OpeningBalanceDetailPage = (): JSX.Element => {
  const { id = '' } = useParams<{ id: string }>();
  return <OpeningBalanceRecord key={id} id={id} />;
};
