// «سجل العهدة» — «فين الهيستورى بتاع كل حاجه من دول»: the fund's own history. Every «طلب عهدة»,
// «استعاضة العهدة» and «تسوية العهدة», with «إجمالي العهدة» after it; between two of them, the
// receipts the fund paid, summed into one muted line («97 إيصالًا صُرفت من العهدة»). The last line of
// the whole history carries «الآن»: its «بعدها» IS the fund.
//
// Over the table, the fund's formula as tiles — «إجمالي طلبات العهدة» − «مصروفات الإيصالات» + «إجمالي
// الاستعاضة» − «إجمالي التسوية» = «إجمالي العهدة — الآن» — over the WHOLE history, whatever the
// filters (a fund below zero in red); the same tiles stand on «لوحة تحكم العهدة» as «العهدة الآن»
// (`LedgerFigures`). The filters choose the lines, never what is after them: a line's «بعدها» is
// its place in the whole history.
//
// An operation's eye opens its drawer (`?open=<id>`) — what it carried and its letter; its printer
// opens the same drawer at the letter (`&letter=1`). A receipts line's eye goes to «مصروفات العهدة»
// over its days. «سجل العهدة» is the first tab of SCREEN 1 «العهدة»: the fund's head over it
// (`CustodyFundHeader`) carries the fund now, its three actions and their dialogs.
//
// A replenishment is recorded HELD until its money comes: its line «معلّقة», amber, its amount
// dashed and not counted, the fund after it unchanged («لم تتغيّر بعد»), and «تأكيد التحويل» between
// the eye and the printer (`?confirm=<id>`, the head's dialog). Once confirmed it sits on its
// transfer's day, its letter's day under it, «✓ حُوِّل المبلغ في …» and its reference on a line of
// their own. A cancelled one stays in the log, muted «ملغاة», its amount struck through, counting
// for nothing — the eye alone, no printer. Its drawer gives way to the head's dialogs.
//
// «حذف العملية»: a red bin, the LAST action of every operation's line and phone card (never on
// «مصروفات الإيصالات»), given only to whoever may delete (`fleetReceipt.delete`); it and the drawer's
// footer open the head's dialog (`?deleteOp=<id>`). The toolbar's pill «العمليات المحذوفة · N» leads
// to the deleted operations (`custody/log/deleted`) — hidden while there is none.
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  FLEET_CUSTODY_LEDGER_OPS,
  type FleetCustodyLedgerOp,
  type FleetCustodyLedgerRowDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { PageContainer } from '../../../platform/layout/PageContainer';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { Input } from '../../../shared/ui/form';
import { MultiSelect } from '../../../shared/ui/MultiSelect';
import { toast } from '../../../shared/ui/toast/toast-store';
import { EyeIcon, PrinterIcon } from '../../../shared/ui/icons';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { errorMessage } from '../../../shared/lib/errors';
import { cn } from '../../../shared/lib/cn';
import * as fleetApi from '../api/fleet-api';
import {
  useCustodyFundSummary,
  useCustodyLedger,
  useCustodyLedgerTotals,
} from '../api/fleet-queries';
import { BOARD_FRAME, BOARD_TABLE_FILL } from '../components/board-scroll';
import { FleetPager } from '../components/FleetPager';
import { DARK_FILTER_BAR } from '../components/dark-filter-bar';
import { FILTER_ICON, FilterWithIcon } from '../components/FilterWithIcon';
import { CustodyFundHeader } from '../components/CustodyFundHeader';
import { useHoldParam } from '../components/CustodyFundDialogs';
import {
  ConfirmTransferButton,
  HeldUnchanged,
  HoldAmountOr,
  HoldDetailNote,
  HoldOpChip,
  TransferDate,
  holdRowTint,
} from '../components/custody-hold-parts';
import { useOverlayHistory } from '../components/CustodyFundActions';
import { CustodyOperationDrawer, useLedgerWordsKit } from '../components/CustodyOperationDrawer';
import { ACTION_GROUP, actionTone } from '../components/row-actions-look';
import { BoardIcon, NUM, ymd } from '../components/FuelCardBoard';
import { CAIRO, TITLE } from '../components/custody-dashboard-parts';
import { LedgerFigures } from '../components/CustodyLedgerFigures';
import {
  LedgerOpChip as OpChip,
  ledgerOpLabel as opLabelKey,
} from '../components/custody-ledger-parts';
import {
  CUSTODY_FILTER_LOOK,
  CUSTODY_TAB_TABLE,
  EMBEDDED_TABLE,
  MOVES_CHIP,
  SECTION_CARD,
  SECTION_FOOT,
  SECTION_STRIP,
} from '../components/custody-board-looks';
import {
  ExportPill,
  FIGURE,
  MUTED_INK,
  Money,
  PHONE_CARD,
  Signed,
  TIGHT,
} from '../components/custody-memo-parts';
import { BIN_ICON, DeleteBinButton } from '../components/custody-delete-parts';
import { ledgerCount, ledgerWords } from '../lib/custody-ledger-words';
import { ledgerNoteWithStatus, ledgerStatusNote } from '../lib/custody-hold';
import { custodyPeriodLink } from '../lib/custody-dashboard-fund';
import { fetchFilteredRows, filtersOnly, saveSheet } from '../lib/fleet-sheet';
import { printFleetReport, reportMoney } from '../lib/fleet-report-print';
import { useReportSignatories } from '../lib/use-report-signatories';
import { clickSort, readSorts, sortQuery, writeSorts } from '../lib/table-sort';
import { useCanOrgWide } from '../lib/use-reader-branches';

/** Remembered across visits: the filters, the page size and the order. Never `page`, never a drawer. */
const REMEMBERED_FILTERS = ['from', 'to', 'op', 'size', 'sort'] as const;
const DEFAULT_PAGE_SIZE = 25;
/** Newest first — the line with «الآن» on top. Only the date orders the log. */
const DEFAULT_SORT = 'date:desc';
const csv = (raw: string | null): string[] => (raw ?? '').split(',').filter((v) => v !== '');
/** «العملية» as the address holds it, kept to what the server knows. */
const ledgerOps = (raw: string | null): FleetCustodyLedgerOp[] =>
  csv(raw).filter((v): v is FleetCustodyLedgerOp =>
    (FLEET_CUSTODY_LEDGER_OPS as readonly string[]).includes(v),
  );

/** The receipts' line, muted: it is what was paid, not an operation. */
const SPEND_ROW = 'bg-slate-50/80 dark:bg-white/[0.025]';
const NOW_CHIP =
  'rounded-full bg-emerald-100 px-2 py-px text-[11px] leading-4 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300';
const NOW_INK = 'text-emerald-800 dark:text-emerald-300';
const NEGATIVE_INK = 'text-red-600 dark:text-red-400';

/** A line's date — a receipts line its first and last day, one over the other, muted. */
const LedgerDate = ({ row }: { row: FleetCustodyLedgerRowDto }): JSX.Element => {
  const t = useT();
  // A transferred replenishment is dated by its transfer; its letter's day, muted, under it.
  if (row.letterDate !== null) return <TransferDate day={row.date} letterDay={row.letterDate} />;
  return row.op === 'spend' ? (
    <span className="inline-flex flex-col items-center leading-[18px]" data-ledger-date="span">
      <span dir="ltr" className={cn(FIGURE, MUTED_INK, 'text-sm leading-[18px]')}>
        {ymd(row.date)}
      </span>
      <span className={cn('whitespace-nowrap text-sm leading-[18px]', MUTED_INK)}>
        <span className="text-[11px] text-slate-400">{t('fleet.custody.parts.to')} </span>
        <span dir="ltr" className={FIGURE}>
          {ymd(row.dateTo ?? row.date)}
        </span>
      </span>
    </span>
  ) : (
    <span
      dir="ltr"
      data-ledger-date="day"
      className={cn(FIGURE, 'text-slate-700 dark:text-slate-200')}
    >
      {ymd(row.date)}
    </span>
  );
};

/** The receipts of a line, on «مصروفات العهدة» over its days. */
const spendLink = (row: FleetCustodyLedgerRowDto): string =>
  custodyPeriodLink(row.date, row.dateTo ?? row.date);

const LedgerActions = ({
  row,
  open,
  onConfirm,
  onDelete,
}: {
  row: FleetCustodyLedgerRowDto;
  open: (id: string, letter: boolean) => void;
  /** A held line's «تأكيد التحويل» — given only to whoever may record it. */
  onConfirm: ((id: string) => void) | undefined;
  /** «حذف العملية» — the red bin, the LAST icon; given only to `fleetReceipt.delete`. */
  onDelete: ((id: string) => void) | undefined;
}): JSX.Element => {
  const t = useT();
  return row.op === 'spend' ? (
    <span className={ACTION_GROUP} data-row-actions="custody-ledger">
      <Link
        to={spendLink(row)}
        title={t('fleet.custody.ledger.viewExpenses')}
        aria-label={t('fleet.custody.ledger.viewExpenses')}
        className={actionTone('view')}
        data-ledger-receipts={row.id}
      >
        <EyeIcon className="h-4 w-4" />
      </Link>
    </span>
  ) : (
    <span className={ACTION_GROUP} data-row-actions="custody-ledger">
      <button
        type="button"
        data-ledger-view={row.id}
        title={t('fleet.custody.ledger.view')}
        aria-label={t('fleet.custody.ledger.view')}
        onClick={() => open(row.id, false)}
        className={actionTone('view')}
      >
        <EyeIcon className="h-4 w-4" />
      </button>
      {row.status === 'held' && onConfirm !== undefined && (
        <ConfirmTransferButton id={row.id} onConfirm={onConfirm} />
      )}
      {/* A cancelled letter is not printed again: the eye alone. */}
      {row.status !== 'cancelled' && (
        <button
          type="button"
          data-ledger-print={row.id}
          title={t('fleet.custody.ledger.print')}
          aria-label={t('fleet.custody.ledger.print')}
          onClick={() => open(row.id, true)}
          className={actionTone('print')}
        >
          <PrinterIcon className="h-4 w-4" />
        </button>
      )}
      {onDelete !== undefined && <DeleteBinButton id={row.id} onDelete={onDelete} />}
    </span>
  );
};

/**
 * «إجمالي العهدة بعدها» — the last line of the whole history with «الآن»; a fund below zero red. A
 * held or cancelled line moved nothing: the same figure, muted — a held one says «لم تتغيّر بعد».
 */
const After = ({ row }: { row: FleetCustodyLedgerRowDto }): JSX.Element => {
  const t = useT();
  const ink =
    row.after < 0
      ? NEGATIVE_INK
      : row.latest
        ? NOW_INK
        : row.op === 'spend' || row.status !== 'done'
          ? MUTED_INK
          : undefined;
  const after = (
    <span className="inline-flex items-center gap-2" data-ledger-after={row.id}>
      <Money value={row.after} ink={ink} />
      {row.latest && (
        <span className={NOW_CHIP} data-ledger-now="true">
          {t('fleet.custody.ledger.now')}
        </span>
      )}
    </span>
  );
  return row.status === 'held' ? (
    <span className="inline-flex flex-col items-center gap-0.5">
      {after}
      <HeldUnchanged />
    </span>
  ) : (
    after
  );
};

/** A phone: each line of the log as a card — what, when, how much, the fund after it. */
const LedgerCard = ({
  row,
  open,
  onConfirm,
  onDelete,
}: {
  row: FleetCustodyLedgerRowDto;
  open: (id: string, letter: boolean) => void;
  onConfirm: ((id: string) => void) | undefined;
  onDelete: ((id: string) => void) | undefined;
}): JSX.Element => {
  const t = useT();
  const kit = useLedgerWordsKit();
  const words = ledgerWords(row, kit);
  return (
    <li
      data-ledger-card={row.id}
      className={cn(
        PHONE_CARD,
        row.op === 'spend' && 'bg-slate-50 dark:bg-white/[0.025]',
        holdRowTint(row.status),
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
        <HoldOpChip status={row.status}>
          <OpChip op={row.op} />
        </HoldOpChip>
        {row.op === 'spend' ? (
          <span className={cn('whitespace-nowrap text-[13px] font-bold', MUTED_INK)}>
            <span dir="ltr" className={NUM}>
              {ymd(row.date)}
            </span>{' '}
            {t('fleet.custody.parts.to')}{' '}
            <span dir="ltr" className={NUM}>
              {ymd(row.dateTo ?? row.date)}
            </span>
          </span>
        ) : row.letterDate !== null ? (
          <span className="text-sm font-bold">
            <TransferDate day={row.date} letterDay={row.letterDate} />
          </span>
        ) : (
          <span
            dir="ltr"
            className={cn(FIGURE, 'text-sm font-bold text-slate-700 dark:text-slate-200')}
          >
            {ymd(row.date)}
          </span>
        )}
      </div>
      <p
        className={cn(
          'mt-2 text-[15px] font-bold leading-snug',
          row.op === 'spend' || row.status === 'cancelled'
            ? 'text-slate-600 dark:text-slate-300'
            : 'text-slate-900 dark:text-white',
        )}
      >
        {words.title}
      </p>
      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{words.note}</p>
      {(row.status !== 'done' || row.transfer !== null) && (
        <p className="flex flex-col">
          <HoldDetailNote row={row} />
        </p>
      )}
      {/* The two figures share a line only when they fit — a 150,000.00 amount and its «الآن»
          figure do not at 375, so the second takes its own line. */}
      <div className="mt-2.5 flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-t border-slate-100 pt-2.5 dark:border-[#1c273b]">
        <span className="flex flex-col gap-0.5">
          <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
            {t('fleet.custody.ledger.columns.amount')}
          </span>
          <span className="text-[15px] font-bold">
            <HoldAmountOr
              status={row.status}
              value={row.amount}
              done={<Signed value={row.amount} />}
            />
          </span>
        </span>
        <span className="ms-auto flex flex-col items-end gap-0.5">
          <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
            {t('fleet.custody.ledger.columns.after')}
          </span>
          <span className="text-[15px] font-bold">
            <After row={row} />
          </span>
        </span>
      </div>
      <div className="mt-2 flex justify-end">
        <LedgerActions row={row} open={open} onConfirm={onConfirm} onDelete={onDelete} />
      </div>
    </li>
  );
};

export const CustodyLedgerPage = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);
  const signatories = useReportSignatories();
  const kit = useLedgerWordsKit();

  const from = sp.get('from') ?? '';
  const to = sp.get('to') ?? '';
  const opsParam = sp.get('op') ?? '';
  const ops = ledgerOps(opsParam);
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);
  const pageSize = Number(sp.get('size') ?? String(DEFAULT_PAGE_SIZE)) || DEFAULT_PAGE_SIZE;
  const sortParam = sp.get('sort');
  const sorts = useMemo(() => readSorts(sortParam, DEFAULT_SORT), [sortParam]);
  const openId = sp.get('open') ?? '';
  const toLetter = sp.get('letter') === '1';

  const patch = (updates: Record<string, string | null>, resetPage = true): void => {
    const next = new URLSearchParams(sp);
    for (const [key, val] of Object.entries(updates)) {
      if (val === null || val === '') next.delete(key);
      else next.set(key, val);
    }
    if (resetPage && !('page' in updates)) next.delete('page');
    setSp(next);
  };
  // An arrow reorders the same lines: the reader stays on the page they are reading.
  const changeSort = (by: string): void => {
    patch({ sort: writeSorts(clickSort(sortParam, DEFAULT_SORT, by)) }, false);
  };
  /** Open an operation's drawer — at its letter when `letter`. */
  // Opening pushes one entry (Back closes the drawer); closing pops it rather than pushing
  // another, so Back after a close leaves the page instead of reopening the drawer.
  const overlay = useOverlayHistory();
  const openOperation = (id: string, letter: boolean): void => {
    const next = new URLSearchParams(sp);
    next.set('open', id);
    if (letter) next.set('letter', '1');
    else next.delete('letter');
    setSp(next, overlay.openOptions(sp.get('open') !== null));
  };
  const closeOperation = (): void => {
    overlay.close(() => {
      const next = new URLSearchParams(sp);
      next.delete('open');
      next.delete('letter');
      setSp(next, { replace: true });
    });
  };
  // «تأكيد التحويل» / «إلغاء الاستعاضة المعلّقة» open in the head's dialogs (`?confirm=` /
  // `?cancelHeld=`) — from a line, or from the drawer, which gives way to them.
  // Company-wide writes (A2): each key organization-wide, as the server asks it.
  const orgWide = useCanOrgWide();
  const hold = useHoldParam();
  const mayHold = orgWide('fleetReceipt.create');
  const confirmTransfer = mayHold ? (id: string) => hold.openHold('confirm', id) : undefined;
  // «حذف العملية» opens in the head's dialog too (`?deleteOp=`), from a line or from the drawer.
  const mayDelete = orgWide('fleetReceipt.delete');
  const deleteOperation = mayDelete ? (id: string) => hold.openHold('deleteOp', id) : undefined;
  const hasActiveFilters = from !== '' || to !== '' || ops.length > 0;
  const clearFilters = (): void => patch({ from: null, to: null, op: null });

  const filters = useMemo(
    () => ({
      from: from || undefined,
      to: to || undefined,
      op: ops.length > 0 ? ops : undefined,
    }),
    [from, to, opsParam],
  );
  const params = useMemo(
    () => ({ ...filters, page, pageSize, ...sortQuery(sorts) }),
    [filters, page, pageSize, sorts],
  );
  const fund = useCustodyFundSummary();
  const totals = useCustodyLedgerTotals(filters);
  const { data, isLoading, isError, error, refetch } = useCustodyLedger(params);
  const rows = data?.items ?? [];
  const count = totals.data === undefined ? '' : ledgerCount(totals.data, kit);
  // «العمليات المحذوفة · N» — hidden while there is none, or while it is not known.
  const deletedCount = fund.data?.deleted?.count ?? 0;

  const [exporting, setExporting] = useState<'excel' | 'pdf' | null>(null);

  const columns: Column<FleetCustodyLedgerRowDto>[] = [
    {
      key: 'date',
      header: t('fleet.custody.ledger.columns.date'),
      align: 'center',
      sortable: true,
      render: (row) => <LedgerDate row={row} />,
    },
    {
      key: 'op',
      header: t('fleet.custody.ledger.columns.op'),
      align: 'center',
      render: (row) => (
        <HoldOpChip status={row.status}>
          <OpChip op={row.op} />
        </HoldOpChip>
      ),
    },
    {
      key: 'detail',
      header: t('fleet.custody.ledger.columns.detail'),
      align: 'center',
      render: (row) => {
        const words = ledgerWords(row, kit);
        // Words, so Cairo with its own spaces — not the table's figure face.
        return (
          <span
            data-ledger-detail={row.id}
            className={cn('inline-flex flex-col items-center leading-tight', CAIRO)}
          >
            {/* Both wrap inside the column, never past it: a long «وذلك نظير» or a month of
                four kinds over many memos would otherwise push «إجراءات» off the card. */}
            <span
              title={words.title}
              className={cn(
                'line-clamp-2 max-w-[26rem] whitespace-normal text-balance text-[15px] leading-[22px]',
                row.op === 'spend'
                  ? 'text-slate-600 dark:text-slate-300'
                  : row.status === 'cancelled'
                    ? 'text-slate-500 dark:text-slate-400'
                    : 'text-slate-900 dark:text-white',
              )}
            >
              {words.title}
            </span>
            {words.note !== '' && (
              <span className="max-w-[26rem] whitespace-normal text-balance text-[12px] leading-4 text-slate-500 [&&]:!font-medium dark:text-slate-400">
                {words.note}
              </span>
            )}
            <HoldDetailNote row={row} />
          </span>
        );
      },
    },
    {
      key: 'amount',
      header: t('fleet.custody.ledger.columns.amount'),
      align: 'center',
      render: (row) => (
        <HoldAmountOr status={row.status} value={row.amount} done={<Signed value={row.amount} />} />
      ),
    },
    {
      key: 'after',
      header: t('fleet.custody.ledger.columns.after'),
      align: 'center',
      className: 'bg-slate-50 dark:bg-[#131f35]/50',
      headerClassName: 'bg-slate-200/80 dark:bg-[#131f35]',
      render: (row) => <After row={row} />,
    },
    {
      key: 'actions',
      header: t('fleet.vehicles.columns.actions'),
      align: 'center',
      render: (row) => (
        <LedgerActions
          row={row}
          open={openOperation}
          onConfirm={confirmTransfer}
          onDelete={deleteOperation}
        />
      ),
    },
  ];

  // ── Excel / PDF: every line the filters match, in the table's order ──────────────────────────
  const header = [
    t('fleet.custody.ledger.columns.date'),
    t('fleet.custody.ledger.export.to'),
    t('fleet.custody.ledger.columns.op'),
    t('fleet.custody.ledger.columns.detail'),
    t('fleet.custody.ledger.export.note'),
    t('fleet.custody.ledger.columns.amount'),
    t('fleet.custody.ledger.columns.after'),
  ];
  const allRows = () =>
    fetchFilteredRows((pageNo, size) =>
      fleetApi.listCustodyLedger({ ...filtersOnly(params), page: pageNo, pageSize: size }),
    );
  const line = (row: FleetCustodyLedgerRowDto): (string | number)[] => {
    const words = ledgerWords(row, kit);
    return [
      ymd(row.date),
      row.dateTo === null ? '' : ymd(row.dateTo),
      t(opLabelKey(row.op)),
      words.title,
      ledgerNoteWithStatus(words.note, ledgerStatusNote(row, kit)),
      row.amount,
      row.after,
    ];
  };
  const exportSheet = async (): Promise<void> => {
    if (exporting !== null) return;
    setExporting('excel');
    try {
      const all = await allRows();
      saveSheet({
        name: t('fleet.custody.ledger.title'),
        serialHeader: t('fleet.violations.report.serial'),
        header,
        rows: all.map(line),
        moneyColumns: [5, 6],
      });
    } catch (failure) {
      toast.error(errorMessage(failure, locale));
    } finally {
      setExporting(null);
    }
  };
  const printSheet = async (): Promise<void> => {
    if (exporting !== null) return;
    setExporting('pdf');
    try {
      const all = await allRows();
      const summary = fund.data;
      try {
        printFleetReport({
          title: t('fleet.custody.ledger.title'),
          department: t('fleet.violations.report.department'),
          subtitle: '',
          header,
          rows: all.map((row) =>
            line(row).map((cell, i) => (i >= 5 ? reportMoney(Number(cell)) : String(cell))),
          ),
          totals:
            summary === undefined
              ? []
              : [
                  {
                    label: t('fleet.custody.ledger.tiles.requested'),
                    value: reportMoney(summary.charged.amount),
                  },
                  {
                    label: t('fleet.custody.ledger.tiles.spent'),
                    value: reportMoney(summary.spent.amount),
                  },
                  {
                    label: t('fleet.custody.ledger.tiles.replenished'),
                    value: reportMoney(summary.replenished.amount),
                  },
                  {
                    label: t('fleet.custody.ledger.tiles.settled'),
                    value: reportMoney(summary.settled.amount),
                  },
                  {
                    label: t('fleet.custody.ledger.tiles.fundNow'),
                    value: reportMoney(summary.fundTotal),
                  },
                ],
          signatories,
          serialHeader: t('fleet.violations.report.serial'),
          emptyLabel: t('fleet.violations.report.empty'),
        });
      } catch {
        toast.error(t('fleet.violations.popupBlocked'));
      }
    } catch (failure) {
      toast.error(errorMessage(failure, locale));
    } finally {
      setExporting(null);
    }
  };

  // «من» / «إلى» as the custody board draws them: the coloured calendar opens the picker, and the
  // word sits in the box while it is empty, gone the moment the box is focused.
  const dateBound = (labelKey: string, value: string, param: 'from' | 'to'): JSX.Element => (
    <FilterWithIcon
      icon={FILTER_ICON.calendar}
      tone="text-cyan-600 dark:text-cyan-400"
      className="w-36 shrink-0"
      datePicker={{ label: t(labelKey) }}
    >
      <Input
        type="date"
        dir="ltr"
        density={TIGHT}
        aria-label={t(labelKey)}
        title={t(labelKey)}
        value={value}
        onChange={(e) =>
          patch(
            param === 'from' ? { from: e.target.value || null } : { to: e.target.value || null },
          )
        }
        className={cn(
          'dark:[color-scheme:dark]',
          value === '' && 'peer [&:not(:focus)::-webkit-datetime-edit]:opacity-0',
        )}
      />
      {value === '' && (
        <span
          aria-hidden="true"
          data-date-caption={param}
          className="pointer-events-none absolute inset-y-0 left-2 right-10 flex items-center justify-center truncate text-sm text-slate-500 peer-focus:hidden dark:text-slate-400"
        >
          {t(labelKey)}
        </span>
      )}
    </FilterWithIcon>
  );

  return (
    <PageContainer fullHeight>
      <CustodyFundHeader />
      <div className={BOARD_FRAME} data-custody-ledger="true">
        <div
          className="flex flex-wrap items-center justify-between gap-2"
          data-ledger-toolbar="true"
        >
          <span
            role="status"
            data-filtered-count
            title={t('fleet.filters.matchedRows')}
            className="shrink-0 whitespace-nowrap text-sm font-bold text-slate-600 dark:text-slate-300"
          >
            {count}
          </span>
          <span className="flex flex-wrap items-center justify-end gap-1 sm:gap-2">
            {deletedCount > 0 && (
              <Link
                to="/fleet/custody/log/deleted"
                title={t('fleet.custody.deleted.pillTitle')}
                data-ledger-deleted-pill={deletedCount}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-slate-100 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 transition hover:bg-slate-200 active:scale-95 sm:text-xs dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-700/80"
              >
                <BoardIcon d={BIN_ICON} className="h-3.5 w-3.5 text-red-500 dark:text-[#e86870]" />
                {t('fleet.custody.deleted.title')}
                <span
                  className={cn(
                    NUM,
                    'rounded-full bg-slate-200 px-1.5 text-[11px] leading-4 text-slate-700 dark:bg-slate-700 dark:text-slate-200',
                  )}
                >
                  {deletedCount}
                </span>
              </Link>
            )}
            {/* Not offered when the log failed: the file behind it would be empty or short. */}
            {!isError && (
              <ExportPill
                name="custody-ledger"
                exporting={exporting}
                onExcel={() => void exportSheet()}
                onPdf={() => void printSheet()}
              />
            )}
          </span>
        </div>

        <div
          data-ledger-filter-bar="true"
          className={cn(DARK_FILTER_BAR, CUSTODY_FILTER_LOOK, '[&_[role=listbox]]:animate-menu-in')}
        >
          <FilterBar hasActiveFilters={hasActiveFilters} onClear={clearFilters}>
            {dateBound('fleet.receipts.filters.from', from, 'from')}
            {dateBound('fleet.receipts.filters.to', to, 'to')}
            <FilterWithIcon icon={FILTER_ICON.make} tone="text-slate-600 dark:text-slate-300">
              <MultiSelect
                clearable
                fullWidth
                density={TIGHT}
                showSelectedValues
                label={t('fleet.custody.ledger.filters.op')}
                options={FLEET_CUSTODY_LEDGER_OPS.map((value) => ({
                  value,
                  label: t(opLabelKey(value)),
                }))}
                value={ops}
                onChange={(next) => patch({ op: next.length === 0 ? null : next.join(',') })}
              />
            </FilterWithIcon>
          </FilterBar>
        </div>

        {fund.data !== undefined && <LedgerFigures fund={fund.data} />}

        <section
          data-ledger-table="true"
          className={cn(
            SECTION_CARD,
            'flex shrink-0 flex-col lg:min-h-[18rem] lg:flex-1 lg:shrink',
          )}
        >
          <div className={SECTION_STRIP}>
            <h2 className={TITLE}>{t('fleet.custody.ledger.title')}</h2>
            {count !== '' && (
              <span data-ledger-count="true" className={cn(MOVES_CHIP, NUM)}>
                {count}
              </span>
            )}
          </div>
          <ul
            className="flex flex-col gap-2 bg-slate-50/60 p-2.5 sm:hidden dark:bg-transparent"
            data-ledger-cards="true"
          >
            {rows.map((row) => (
              <LedgerCard
                key={row.id}
                row={row}
                open={openOperation}
                onConfirm={confirmTransfer}
                onDelete={deleteOperation}
              />
            ))}
          </ul>
          <div
            className={cn(
              CUSTODY_TAB_TABLE,
              EMBEDDED_TABLE,
              BOARD_TABLE_FILL,
              'hidden sm:block',
              '[&_td_a]:!h-6 [&_td_a]:!w-6 [&_tbody_td]:!py-1.5 [&_thead_th]:!py-2',
            )}
          >
            <DataTable
              columns={columns}
              rows={rows}
              rowKey={(row) => row.id}
              loading={isLoading}
              error={isError ? error : undefined}
              onRetry={() => void refetch()}
              empty={t('fleet.custody.ledger.empty')}
              rowProps={(row) => ({ 'data-ledger-row': row.id }) as never}
              rowClassName={(row) =>
                holdRowTint(row.status) ?? (row.op === 'spend' ? SPEND_ROW : undefined)
              }
              sort={sorts}
              onSortChange={changeSort}
              minColumnWidth={4}
              stickyHead
            />
          </div>
          {data !== undefined && data.meta.totalItems > 0 && (
            <div className={SECTION_FOOT}>
              <FleetPager
                meta={data.meta}
                onPageChange={(p) => patch({ page: String(p) }, false)}
                onPageSizeChange={(size) => patch({ size: String(size), page: null }, false)}
              />
            </div>
          )}
        </section>
      </div>
      {openId !== '' && (
        <CustodyOperationDrawer
          key={openId}
          id={openId}
          toLetter={toLetter}
          onClose={closeOperation}
          // A held replenishment's two ways out: the drawer gives way to the head's dialog.
          {...(mayHold
            ? {
                onConfirm: () => hold.openHold('confirm', openId, true),
                onCancel: () => hold.openHold('cancelHeld', openId, true),
              }
            : {})}
          {...(mayDelete ? { onDelete: () => hold.openHold('deleteOp', openId, true) } : {})}
        />
      )}
    </PageContainer>
  );
};
