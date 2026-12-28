// One supplier return's record (P5 plan §6.12, §9.4; P5.W4a): the receipt and the store it was written on,
// what shows why, and what goes back of each line. Written after the goods receipt's record.
//
// THE ACTS COME FROM THE RECORD (design §13.4 rule 1): a draft's edit, on a page of its own, and its posting
// and its cancel, each a dialog here; of a posted return, its paper, a form nobody counts, so nothing is asked
// before it (P5 plan §8.1). An act that is held says why in words under the buttons: a title is read with a
// mouse alone. The copy of that paper that was signed has a card of its own after the return's files, once it
// is posted, for every reader, which draws the act on it (`StockDocumentSignedCopies.tsx`).
//
// WHICH OF THE TWO IT IS, goods that go back or a receipt put right, is said once a line gives its reason.
//
// WHAT BECOMES OF THE QUANTITY ON THE ORDER IS THE SERVER'S WORD, never worked out from the order here: once
// posted, what the posting did; of a draft, what posting it would do now, from its receipt's own read. That
// is asked only by whoever may read it, and where no answer came nothing is said of the order at all.
//
// THE PRICES ARE THE ORDER'S, and the server sends them of a posted return to whoever may see them: whoever
// may not has no column of them, and no row adds the lines up, for they are in different units.
//
// THE REGISTER'S KEY IS THE RECORD'S, so its crumb is always a link. The record is mounted afresh for each
// `:id`, so a dialog left open across Back or Forward never acts on another return.
//
// A RE-READ THAT FAILS LEAVES THE RECORD, and a line above it says so with a retry. The record holds account
// ids, whose names are the platform directory's. An account gone, or not yet read, is a dash.
import { Fragment, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ADMINISTRATION_EVIDENCE_MAX_MB,
  ADMINISTRATION_EVIDENCE_MIMES,
  type AdministrationSupplierReturnDetailDto,
  type AdministrationSupplierReturnLineDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useCan } from '../../../platform/rbac/Can';
import { useDirectoryProfile } from '../../../platform/directory';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { Button } from '../../../shared/ui/Button';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { EditIcon, PrinterIcon } from '../../../shared/ui/icons';
import { LoadingState } from '../../../shared/ui/states/LoadingState';
import { formatDate, formatMoney, formatNumber, localized } from '../../../shared/lib/format';
import { useReturnableLines } from '../api/goods-receipts-queries';
import { fetchSupplierReturnAttachment, printSupplierReturn } from '../api/supplier-returns-api';
import {
  useAddSupplierReturnAttachment,
  useRemoveSupplierReturnAttachment,
  useSupplierReturn,
} from '../api/supplier-returns-queries';
import {
  DocumentAttachments,
  type DocumentAttachmentsProps,
} from '../components/DocumentAttachments';
import { Fact } from '../components/DocumentFacts';
import { printFormAndSay, usePaperPrint } from '../components/paper-print';
import { PostingStatusBadge } from '../components/PostingStatusBadge';
import { RecordErrorState } from '../components/RecordErrorState';
import { SupplierReturnSignedCopy } from '../components/StockDocumentSignedCopies';
import {
  CancelSupplierReturnDialog,
  nameOfSupplierReturn,
  PostSupplierReturnDialog,
  saySupplierReturnOutcome,
  SupplierReturnLineMarks,
} from '../components/SupplierReturnActionDialogs';
import { nameOf } from '../lib/purchase-request-view';
import { readRefused, returnRefusalAlert } from '../lib/refusals';
import { stockAdjustmentUnnumberedKey } from '../lib/stock-adjustment-view';
import { stockReasonKey } from '../lib/stock-view';
import { printSupplierReturnPaper } from '../lib/supplier-return-print';
import {
  returnEffectKey,
  returnKindOf,
  supplierReturnActs,
  type SupplierReturnAct,
} from '../lib/supplier-return-view';

const P = 'administration.supplierReturns';
/** What every stock document says alike is said in the adjustment's words. */
const STOCK = 'administration.stockAdjustments';
const ORDER = 'administration.purchaseOrders';

/** A second part of one card's facts, after a rule. */
const NEXT_FACTS =
  'mt-3 grid gap-x-6 border-t border-slate-100 pt-2 sm:grid-cols-2 dark:border-slate-800';

/** Which act's dialog is open; the edit has a page of its own, and the print asks nothing. */
type OpenAct = Exclude<SupplierReturnAct['key'], 'edit' | 'print'> | null;

/** An account's name from the directory, or null: none given, not yet read, or gone. */
const usePersonName = (id: string | null): string | null => nameOf(useDirectoryProfile(id).data);

// ── The files ───────────────────────────────────────────────────────────────

/** What a file may be: the evidence's own list, a photo of the damage among it. */
const TAKES = { mimes: ADMINISTRATION_EVIDENCE_MIMES, maxMb: ADMINISTRATION_EVIDENCE_MAX_MB };

const SupplierReturnAttachments = ({
  supplierReturn,
  unread,
  rereading,
  onScanPending,
}: Pick<DocumentAttachmentsProps, 'onScanPending' | 'rereading' | 'unread'> & {
  supplierReturn: AdministrationSupplierReturnDetailDto;
}): JSX.Element => {
  const t = useT();
  const add = useAddSupplierReturnAttachment();
  const remove = useRemoveSupplierReturnAttachment();
  return (
    <DocumentAttachments
      of="return"
      record={supplierReturn}
      name={nameOfSupplierReturn(supplierReturn)}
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
      load={(attachmentId) => fetchSupplierReturnAttachment(supplierReturn.id, attachmentId)}
      say={(outcome, answered) => saySupplierReturnOutcome(t, outcome, answered)}
      unread={unread}
      rereading={rereading}
      onScanPending={onScanPending}
      className="lg:col-span-3"
    />
  );
};

// ── The return itself ───────────────────────────────────────────────────────

/** Of which receipt, from which store and to whom, which of the two it is, who wrote it, and its end. */
const ReturnCard = ({
  supplierReturn,
  effect,
}: {
  supplierReturn: AdministrationSupplierReturnDetailDto;
  effect: string | null;
}): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const writtenBy = usePersonName(supplierReturn.createdByUserId);
  const postedBy = usePersonName(supplierReturn.postedByUserId);
  const cancelledBy = usePersonName(supplierReturn.cancelledByUserId);
  const kind = returnKindOf(supplierReturn.lines);
  /** How it ended: its day, and who ended it. */
  const ends: { at: string | null; atLabel: string; by: string | null; byLabel: string }[] = [
    {
      at: supplierReturn.postedAt,
      atLabel: t(`${STOCK}.fields.postedAt`),
      by: postedBy,
      byLabel: t('administration.openingBalances.fields.postedBy'),
    },
    {
      at: supplierReturn.cancelledAt,
      atLabel: t(`${STOCK}.fields.cancelledAt`),
      by: cancelledBy,
      byLabel: t('administration.purchaseRequests.fields.cancelledBy'),
    },
  ];
  const ended = ends.flatMap(({ at, ...end }) => (at === null ? [] : [{ ...end, at }]));

  return (
    <Card className="lg:col-span-3">
      <CardHeader title={t(`${P}.sections.return`)} />
      <CardBody>
        <dl className="grid gap-x-6 sm:grid-cols-2">
          <Fact
            label={t(`${P}.fields.receipt`)}
            value={supplierReturn.goodsReceiptNumber}
            mono
            {...(can('administrationGoodsReceipt.view')
              ? { to: `/administration/goods-receipts/${supplierReturn.goodsReceiptId}` }
              : {})}
          />
          <Fact
            label={t(`${ORDER}.sections.order`)}
            value={supplierReturn.purchaseOrderNumber}
            mono
            {...(can('administrationPurchaseOrder.view')
              ? { to: `/administration/purchase-orders/${supplierReturn.purchaseOrderId}` }
              : {})}
          />
          <Fact
            label={t(`${ORDER}.columns.supplier`)}
            value={localized(supplierReturn.supplier.name, locale)}
            auto
          />
          <Fact
            label={t(`${STOCK}.fields.warehouse`)}
            value={localized(supplierReturn.warehouse.name, locale)}
            auto
          />
          <Fact
            label={t(`${STOCK}.fields.warehouseCode`)}
            value={supplierReturn.warehouse.code}
            mono
          />
          <Fact
            label={t(`${STOCK}.fields.branch`)}
            value={localized(supplierReturn.branchName, locale)}
          />
          {kind !== null && <Fact label={t(`${P}.fields.kind`)} value={t(`${P}.kinds.${kind}`)} />}
          {effect !== null && <Fact label={t(`${P}.fields.effect`)} value={effect} wide />}
          <Fact label={t('administration.goodsReceipts.fields.writtenBy')} value={writtenBy} auto />
          <Fact
            label={t(`${STOCK}.fields.createdAt`)}
            value={formatDate(supplierReturn.createdAt, locale)}
          />
          <Fact label={t(`${STOCK}.fields.notes`)} value={supplierReturn.notes} auto wide />
        </dl>
        {ended.length > 0 && (
          <dl className={NEXT_FACTS} data-return-stamps="">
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

/** What goes back of each line of the receipt and why; of a draft, how much of it is left to return. */
const LinesCard = ({
  supplierReturn: { status, currency, lines },
}: {
  supplierReturn: AdministrationSupplierReturnDetailDto;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const figure = (qty: number): JSX.Element => (
    <span className="whitespace-nowrap tabular-nums">{formatNumber(qty, locale)}</span>
  );
  const columns: Column<AdministrationSupplierReturnLineDto>[] = [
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
      render: (line) => (line.unitName === null ? '—' : localized(line.unitName, locale)),
    },
    {
      key: 'qty',
      header: t(`${P}.lines.qty`),
      align: 'end',
      render: (line) => figure(line.qty),
    },
    {
      key: 'reasonCode',
      header: t(`${P}.lines.reasonCode`),
      render: (line) => {
        const word = stockReasonKey(line.reasonCode, 'supplierReturn');
        return (
          <>
            {word === null ? '—' : t(word)}
            {line.reason !== null && (
              <span className="block text-xs text-slate-500 dark:text-slate-400">
                <span dir="auto">{line.reason}</span>
              </span>
            )}
          </>
        );
      },
    },
    ...(status === 'draft'
      ? [
          {
            key: 'returnable',
            header: t(`${P}.lines.returnable`),
            align: 'end' as const,
            render: (line: AdministrationSupplierReturnLineDto) => (
              <>
                {line.returnableQty === null ? '—' : figure(line.returnableQty)}
                <SupplierReturnLineMarks line={line} />
              </>
            ),
          },
        ]
      : []),
    ...(currency === null
      ? []
      : (
          [
            ['unitPrice', `${ORDER}.lines.unitPrice`],
            ['lineValue', `${P}.lines.value`],
          ] as const
        ).map(([key, header]) => ({
          key,
          header: t(header),
          align: 'end' as const,
          render: ({ [key]: amount }: AdministrationSupplierReturnLineDto) =>
            amount !== null && (
              <span className="whitespace-nowrap tabular-nums">
                {formatMoney(amount, currency, locale)}
              </span>
            ),
        }))),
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

/** One return's record, mounted for one id: no dialog of it outlives it. */
const SupplierReturnRecord = ({ id }: { id: string }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const can = useCan();
  const navigate = useNavigate();
  const {
    data: supplierReturn,
    isPending,
    isFetching,
    isPaused,
    error,
    refetch,
  } = useSupplierReturn(id);
  /** What posting it would do to its order: asked of a draft that says which of the two it is. */
  const returnable = useReturnableLines(
    supplierReturn?.goodsReceiptId ?? '',
    supplierReturn?.status === 'draft' &&
      supplierReturn.lines.length > 0 &&
      (can('administrationGoodsReceipt.view') || can('administrationSupplierReturn.create')),
  );
  const [open, setOpen] = useState<OpenAct>(null);
  const { printing, print } = usePaperPrint(() => void refetch());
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
  // return is out of the reader's reach now, and takes the record away.
  if (supplierReturn === undefined || readRefused(error)) {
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
  const title = supplierReturn.number ?? t(stockAdjustmentUnnumberedKey(supplierReturn.status));
  const effectKey = returnEffectKey(
    supplierReturn,
    returnable.error === null ? returnable.data?.outcome : undefined,
  );
  const effect = effectKey === null ? null : t(effectKey);
  const acts = supplierReturnActs(supplierReturn);
  const reasonOf = (act: SupplierReturnAct): string | undefined =>
    act.enabled || act.reason === null ? undefined : t(`${P}.reasons.${act.reason}`);
  /** Why acts are held, each reason once, to stand under the buttons. */
  const reasons = [...new Set(acts.flatMap((act) => reasonOf(act) ?? []))];
  const actButton = (act: SupplierReturnAct): JSX.Element => {
    const why = reasonOf(act);
    const common = {
      size: 'sm' as const,
      variant: act.key === 'post' ? ('primary' as const) : ('secondary' as const),
      disabled: !act.enabled,
      'data-return-act': act.key,
      ...(why === undefined ? {} : { title: why }),
    };
    if (act.key === 'edit') {
      return (
        <Button
          key={act.key}
          {...common}
          leftIcon={<EditIcon className="h-4 w-4" />}
          onClick={() => navigate(`/administration/supplier-returns/${supplierReturn.id}/edit`)}
        >
          {t(`${P}.acts.edit`)}
        </Button>
      );
    }
    if (act.key === 'print') {
      return (
        <Button
          key={act.key}
          {...common}
          leftIcon={<PrinterIcon className="h-4 w-4" />}
          disabled={!act.enabled || printing}
          onClick={() =>
            void print(() =>
              printFormAndSay(
                (labels) =>
                  printSupplierReturnPaper(() => printSupplierReturn(supplierReturn.id), labels),
                (refused) => returnRefusalAlert(refused, locale, t),
                t,
              ),
            )
          }
        >
          {t(`${P}.acts.print`)}
        </Button>
      );
    }
    const dialogKey = act.key;
    return (
      <Button key={act.key} {...common} onClick={() => setOpen(dialogKey)}>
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
          {
            label: t('administration.nav.supplierReturns'),
            to: '/administration/supplier-returns',
          },
          { label: title },
        ]}
        aside={<PostingStatusBadge status={supplierReturn.status} />}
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
          data-return-unread=""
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
        <ReturnCard supplierReturn={supplierReturn} effect={effect} />

        <SupplierReturnAttachments
          supplierReturn={supplierReturn}
          unread={unread}
          rereading={rereading}
          onScanPending={() => void refetch()}
        />

        <SupplierReturnSignedCopy
          supplierReturn={supplierReturn}
          unread={unread}
          rereading={rereading}
          onRefused={() => void refetch()}
        />

        <LinesCard supplierReturn={supplierReturn} />
      </div>

      <PostSupplierReturnDialog
        open={open === 'post'}
        onClose={close('post')}
        supplierReturn={supplierReturn}
        effect={effect}
        unread={unread}
        rereading={rereading}
      />
      <CancelSupplierReturnDialog
        open={open === 'cancel'}
        onClose={close('cancel')}
        supplierReturn={supplierReturn}
        unread={unread}
        rereading={rereading}
      />
    </PageContainer>
  );
};

export const SupplierReturnDetailPage = (): JSX.Element => {
  const { id = '' } = useParams<{ id: string }>();
  return <SupplierReturnRecord key={id} id={id} />;
};
