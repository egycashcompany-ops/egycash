// إدارة وشحن الكروت — every car's two cards and their balances; a charge is REQUESTED on the row
// and then APPROVED (✓) or taken back (✕); balances move between cards through the transfer.
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { FleetSettingKeys, type FleetFuelCardDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { Can, useCan } from '../../../platform/rbac/Can';
import { PageContainer } from '../../../platform/layout/PageContainer';
import { useMySettings } from '../../../platform/settings/settings-api';
import { Button } from '../../../shared/ui/Button';
import { MultiSelect } from '../../../shared/ui/MultiSelect';
import { MoneyInput } from '../../../shared/ui/MoneyInput';
import { EmptyState } from '../../../shared/ui/states/EmptyState';
import { toast } from '../../../shared/ui/toast/toast-store';
import { formatMoneyParts } from '../../../shared/lib/format';
import { latinDate } from '../lib/fleet-figures';
import { HistoryIcon } from '../../../shared/ui/icons';
import { ACTION_GROUP, actionTone } from '../components/row-actions-look';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { readList, writeList } from '../../../shared/lib/list-param';
import { BranchFilterSelect } from '../../hr/recruitment/shared/BranchFilterSelect';
import { useFleetBranchFilter } from '../lib/use-reader-branches';
import { cn } from '../../../shared/lib/cn';
import {
  useAllFuelCards,
  useApproveFuelCharge,
  useFuelCardSummary,
  useRequestFuelCharge,
} from '../api/fleet-queries';
import { VehicleCodeFilter } from '../components/VehicleCodeFilter';
import { DARK_FILTER_BAR, pickOne } from '../components/dark-filter-bar';
import { FILTER_ICON, FilterWithIcon } from '../components/FilterWithIcon';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { FuelTransferDialog } from '../components/FuelTransferDialog';
import { FuelCardHistoryDialog } from '../components/FuelCardHistoryDialog';
import { FUEL_CARD_COMPANIES, groupByVehicle } from '../components/FuelCardTiles';
import {
  BOARD_FONT,
  BoardIcon,
  CHARGE_COLUMNS,
  BoardKpi,
  EmptySlotRow,
  FIELD_BOX,
  FIELD_CAPTION,
  FIELD_VALUE,
  FuelCardNameCell,
  FuelCardNumberBox,
  NUM,
  PATH,
} from '../components/FuelCardBoard';
import { FuelCarGroup } from '../components/FuelCarGroup';
import { saveSheet } from '../lib/fleet-sheet';
import {
  CHARGING_STATES,
  cardsInStates,
  chargedToday,
  readChargingStates,
  type ChargingState,
} from '../lib/charging-state';
import { printFleetReport, reportMoney } from '../lib/fleet-report-print';
import { useReportSignatories } from '../lib/use-report-signatories';

const REMEMBERED_FILTERS = ['vehicleCodes', 'company', 'state', 'branch'] as const;
const STATE_LABEL: Record<ChargingState, string> = {
  requested: 'fleet.fuelCards.filters.requested',
  // «شُحنت اليوم»: today's Cairo date, as the row's green (`chargedToday`).
  charged: 'fleet.fuelCards.filters.chargedOnCairoDay',
  low: 'fleet.fuelCards.filters.low',
};
const csv = (raw: string | null): string[] => (raw ?? '').split(',').filter((v) => v !== '');

/**
 * The request box's own colours, given as the input's `tone` so the input drops its border and
 * white ground: no frame of its own and no focus ring — the surrounding frame is the box.
 */
const REQUEST_BOX_TONE =
  'border-transparent bg-transparent text-right text-base font-bold tabular-nums text-slate-900 dark:text-slate-100 placeholder:font-normal placeholder:text-slate-400 dark:placeholder:text-slate-600 focus-visible:ring-0 focus-visible:ring-offset-0 disabled:bg-transparent';

/**
 * «طلب رصيد»: type an amount and the row colours; ✓ sends it to the card, ✕ takes it back.
 * A request already on the row is shown in the box with its ✓ ✕ until somebody decides. A field
 * of the row: its caption on top, the amount with ✓ ✕ under it.
 */
const ChargeRequest = ({ card }: { card: FleetFuelCardDto }): JSX.Element => {
  const t = useT();
  const can = useCan();
  const [typed, setTyped] = useState('');
  const request = useRequestFuelCharge();
  const approve = useApproveFuelCharge();
  const waiting = card.requestedAmount !== null;
  const shown = waiting ? String(card.requestedAmount) : typed;
  const value = Number(shown);
  const canDecide = waiting ? can('fleetFuelCharge.approve') : can('fleetFuelCharge.request');
  const busy = request.isPending || approve.isPending;

  const tick = async (): Promise<void> => {
    if (waiting) {
      await approve.mutateAsync({ id: card.id, body: { version: card.version } });
      toast.success(t('fleet.fuelCards.charged'));
      return;
    }
    if (!Number.isFinite(value) || value <= 0) return;
    await request.mutateAsync({ id: card.id, body: { amount: value, version: card.version } });
    setTyped('');
    toast.success(t('fleet.fuelCards.requested'));
  };
  const cross = async (): Promise<void> => {
    if (waiting) {
      await request.mutateAsync({ id: card.id, body: { amount: null, version: card.version } });
      toast.success(t('fleet.fuelCards.requestCancelled'));
      return;
    }
    setTyped('');
  };
  const showButtons = waiting || (typed !== '' && Number.isFinite(value) && value > 0);
  return (
    <div
      data-fuel-request-box={card.id}
      className={cn(
        FIELD_BOX,
        'transition-colors focus-within:border-emerald-500 focus-within:ring-1 focus-within:ring-emerald-500',
      )}
    >
      <span className={FIELD_CAPTION}>
        <span>{t('fleet.fuelCards.fields.request')}</span>
      </span>
      <span className="flex items-center gap-1">
        <MoneyInput
          value={shown}
          onChange={setTyped}
          disabled={waiting || !can('fleetFuelCharge.request')}
          aria-label={t('fleet.fuelCards.fields.request')}
          data-fuel-request={card.id}
          placeholder="0.00"
          tone={REQUEST_BOX_TONE}
          className="!h-5 !w-16 !px-0 !py-0"
        />
        {showButtons && canDecide && (
          <>
            <button
              type="button"
              data-fuel-tick={card.id}
              aria-label={waiting ? t('fleet.fuelCards.approve') : t('fleet.fuelCards.request')}
              title={waiting ? t('fleet.fuelCards.approve') : t('fleet.fuelCards.request')}
              disabled={busy}
              onClick={() => void tick()}
              className="rounded border border-emerald-500/30 bg-emerald-600/20 px-1 text-xs font-bold leading-4 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-600/30 disabled:opacity-50"
            >
              ✓
            </button>
            <button
              type="button"
              data-fuel-cross={card.id}
              aria-label={t('fleet.fuelCards.cancelRequest')}
              title={t('fleet.fuelCards.cancelRequest')}
              disabled={busy}
              onClick={() => void cross()}
              className="rounded border border-red-500/30 bg-red-600/20 px-1 text-xs font-bold leading-4 text-red-600 dark:text-red-400 hover:bg-red-600/30 disabled:opacity-50"
            >
              ✕
            </button>
          </>
        )}
      </span>
    </div>
  );
};

/** One card's line on the charging board — the fuel cards screen's line, with its money. */
const ChargeRow = ({
  card,
  red,
  yellow,
  onHistory,
}: {
  card: FleetFuelCardDto;
  red: number;
  yellow: number;
  /** Opens the card's log — «السجل», as on the accidents screen. */
  onHistory: (card: FleetFuelCardDto) => void;
}): JSX.Element => {
  const t = useT();
  const low = card.balance < red ? 'red' : card.balance < yellow ? 'yellow' : null;
  const waiting = card.requestedAmount !== null;
  // «الاخضر فى حالة لو اتشحن اليوم» — charged on today's date in Cairo, the filter's rule too.
  const charged = chargedToday(card);
  return (
    <div
      data-fuel-line={card.company}
      data-fuel-card={card.id}
      className={cn(
        // «كل الداتا تكون جمب بعض على صف واحد» — one row on a computer's screen: the card, its
        // number, its balance, its request, its log; a tablet or a phone, too narrow for it, lets
        // the line wrap rather than hide half of it.
        'flex flex-wrap items-center justify-between gap-3 rounded-xl border px-2.5 py-2 transition hover:shadow-md fuel-grid:py-1.5',
        // The board's columns («اكنهم جدول») — each figure under the line above's.
        CHARGE_COLUMNS,
        // The whole line carries its state: amber while a request waits, green when charged today,
        // red when the balance is about to run out.
        waiting
          ? 'border-amber-500/60 bg-amber-500/15'
          : charged
            ? 'border-emerald-500/60 bg-emerald-500/15'
            : low === 'red'
              ? 'border-red-500/60 bg-red-500/15'
              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] hover:border-slate-300 dark:hover:border-slate-700/80',
      )}
    >
      <FuelCardNameCell card={card} />
      <div className="my-auto flex flex-wrap items-center gap-2 fuel-grid:contents">
        {/* «عاوز شكل رقم الكارت يكون زى بطاقات الوقود»: the fuel cards screen's own box. */}
        <FuelCardNumberBox card={card} />
        <div data-fuel-balance={card.id} className={FIELD_BOX}>
          <span className={FIELD_CAPTION}>
            <span>{t('fleet.fuelCards.fields.balance')}</span>
            {low !== null && (
              <span
                className={cn(
                  'whitespace-nowrap rounded border px-1 py-0 text-[10px] font-medium leading-3',
                  low === 'red'
                    ? 'border-red-200 dark:border-red-700/50 bg-red-50 dark:bg-red-950 text-red-600 dark:text-red-400'
                    : 'border-amber-200 dark:border-amber-700/50 bg-amber-50 dark:bg-amber-950 text-amber-600 dark:text-amber-400',
                )}
              >
                {t(
                  low === 'red'
                    ? 'fleet.fuelCards.board.charge.critical'
                    : 'fleet.fuelCards.balanceYellow',
                )}
              </span>
            )}
          </span>
          <span
            dir="ltr"
            className={cn(
              FIELD_VALUE,
              'font-black',
              NUM,
              low === 'red'
                ? 'text-red-600 dark:text-red-400'
                : low === 'yellow'
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-emerald-600 dark:text-emerald-400',
            )}
          >
            {card.balance.toLocaleString('en-US', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </span>
        </div>
        <ChargeRequest card={card} />
      </div>
      <div className="flex items-center gap-2 fuel-grid:justify-self-end">
        {/* «اعملى الالوان دى»: the card's log, slate, in the owner's box (`row-actions-look`). */}
        <span className={ACTION_GROUP} data-row-actions="fuel-charging">
          <button
            type="button"
            data-fuel-history={card.id}
            aria-label={t('fleet.fuelCards.history.open')}
            title={t('fleet.fuelCards.history.open')}
            onClick={() => onHistory(card)}
            className={actionTone('history')}
          >
            <HistoryIcon className="h-4 w-4" />
          </button>
        </span>
      </div>
    </div>
  );
};

export const FuelChargingPage = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);
  const signatories = useReportSignatories();

  const vehicleCodes = csv(sp.get('vehicleCodes'));
  const company = sp.get('company') ?? '';
  const states = readChargingStates(sp.get('state'));
  // One state the server can narrow by: the totals then count exactly the cards shown, as before.
  const onlyState = states.length === 1 ? states[0] : undefined;
  // «الفرع» a dashboard figure was counted over: the branch of each card's CURRENT car (a car
  // deleted since by its last branch). The server narrows the list AND the totals above it —
  // «شُحن اليوم» too, to the charges of the cards shown; a card on no car is in no branch.
  // «الفرع» offers the reader's own branches only and is not drawn for one; a pick outside them
  // (a remembered filter, an old link) is dropped, so the board reads the reach (fleet A7).
  const branchFilter = useFleetBranchFilter(readList(sp, 'branch'), 'fleetFuelCard.view');
  const branchIds = branchFilter.branchIds;
  const paramsKey = sp.toString();
  const patch = (updates: Record<string, string | null>): void => {
    const next = new URLSearchParams(sp);
    for (const [key, val] of Object.entries(updates)) {
      if (val === null || val === '') next.delete(key);
      else next.set(key, val);
    }
    setSp(next);
  };
  // A filter on the CARD leaves a car's other card out of the answer — filtered away, not empty.
  const cardFiltered = company !== '' || states.length > 0;

  // The colour lines — «قبل ما الرصيد بتاع الفيزا يخلص اقدر ادى انذار احمر واصفر».
  const settings = useMySettings();
  const setting = (key: string, fallback: number): number =>
    Number(settings.data?.find((s) => s.key === key)?.value ?? fallback);
  const yellow = setting(FleetSettingKeys.FuelCardBalanceYellow, 300);
  const red = setting(FleetSettingKeys.FuelCardBalanceRed, 100);

  const filters = useMemo(
    () => ({
      vehicleCodes: vehicleCodes.length > 0 ? vehicleCodes : undefined,
      company: company || undefined,
      requested: onlyState === 'requested' ? true : undefined,
      balanceBelow: onlyState === 'low' ? yellow : undefined,
      branchIds: branchIds.length > 0 ? branchIds : undefined,
    }),
    [paramsKey, yellow],
  );
  const { data, isLoading, isError, error, refetch } = useAllFuelCards(filters);
  const summary = useFuelCardSummary(filters);
  // Several states read as ANY of them; the server narrows by one at most, so the rest is done here.
  const cards = useMemo(
    () => cardsInStates(data?.items ?? [], states, yellow),
    [data, paramsKey, yellow],
  );
  const tiles = useMemo(() => groupByVehicle(cards), [cards]);
  const [transferring, setTransferring] = useState(false);
  const [historyOf, setHistoryOf] = useState<FleetFuelCardDto | null>(null);

  const header = [
    t('fleet.odometer.columns.vehicle'),
    t('fleet.fuelCards.fields.company'),
    t('fleet.fuelCards.fields.number'),
    t('fleet.fuelCards.fields.balance'),
    t('fleet.fuelCards.fields.request'),
    t('fleet.fuelCards.fields.lastCharged'),
  ];
  const rows = () =>
    cards.map((card) => [
      card.vehicleCode ?? card.label ?? '',
      t(`fleet.fuelCards.company.${card.company}`),
      card.number,
      card.balance,
      card.requestedAmount ?? '',
      card.lastChargedAt === null ? '' : latinDate(card.lastChargedAt, locale),
    ]);
  const exportSheet = async (): Promise<void> => {
    saveSheet({
      name: t('fleet.nav.fuelCharging'),
      serialHeader: t('fleet.violations.report.serial'),
      header,
      rows: rows(),
      moneyColumns: [3, 4],
    });
  };
  const onPrint = (): void => {
    try {
      printFleetReport({
        title: t('fleet.nav.fuelCharging'),
        department: t('fleet.violations.report.department'),
        subtitle: '',
        header,
        rows: rows().map((row) =>
          row.map((cell) => (typeof cell === 'number' ? reportMoney(cell) : String(cell))),
        ),
        totals:
          summary.data === undefined
            ? []
            : [
                {
                  label: t('fleet.fuelCards.totals.wataniya'),
                  value: reportMoney(summary.data.wataniyaBalance),
                },
                {
                  label: t('fleet.fuelCards.totals.chillout'),
                  value: reportMoney(summary.data.chilloutBalance),
                },
              ],
        signatories,
        serialHeader: t('fleet.violations.report.serial'),
        emptyLabel: t('fleet.violations.report.empty'),
      });
    } catch {
      toast.error(t('fleet.violations.popupBlocked'));
    }
  };

  // The tiles' money to the piastre, as the rows below write a balance and as the dashboard writes
  // these same four figures («250.75», never «251»): Latin digits, grouped, two decimals.
  const latin = (value: number): string => formatMoneyParts(value, 'EGP', locale).figure;

  return (
    <PageContainer>
      <div className={cn(BOARD_FONT, 'space-y-6 text-slate-900 dark:text-slate-100 antialiased')}>
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <BoardKpi
            testId="wataniya"
            tone="emerald"
            icon={PATH.card}
            label={t('fleet.fuelCards.totals.wataniya')}
            value={summary.data === undefined ? '—' : latin(summary.data.wataniyaBalance)}
            valueClass="text-emerald-600 dark:text-emerald-400"
            unit={t('fleet.fuelCards.board.kpi.currency')}
            note={
              <span className="text-slate-500 dark:text-slate-400">
                {t('fleet.fuelCards.board.charge.cardsNote', {
                  count: String(cards.filter((c) => c.company === 'wataniya').length),
                })}
              </span>
            }
          />
          <BoardKpi
            testId="chillout"
            tone="amber"
            icon={PATH.card}
            label={t('fleet.fuelCards.totals.chillout')}
            value={summary.data === undefined ? '—' : latin(summary.data.chilloutBalance)}
            valueClass="text-amber-600 dark:text-amber-400"
            unit={t('fleet.fuelCards.board.kpi.currency')}
            note={
              <span className="text-slate-500 dark:text-slate-400">
                {t('fleet.fuelCards.board.charge.cardsNote', {
                  count: String(cards.filter((c) => c.company === 'chillout').length),
                })}
              </span>
            }
          />
          <BoardKpi
            testId="requested"
            tone="blue"
            icon={PATH.warn}
            hoverBorder="hover:border-amber-500/40"
            label={t('fleet.fuelCards.totals.requested')}
            value={summary.data === undefined ? '—' : String(summary.data.requestedCount)}
            unit={t('fleet.fuelCards.board.charge.requestedUnit')}
            note={
              summary.data !== undefined && summary.data.requestedCount > 0 ? (
                <span className="text-amber-600 dark:text-amber-400">
                  ⚠️{' '}
                  {t('fleet.fuelCards.board.charge.requestedNote', {
                    amount: latin(summary.data.requestedAmount),
                  })}
                </span>
              ) : (
                <span className="text-emerald-600 dark:text-emerald-400">
                  ✓ {t('fleet.fuelCards.board.charge.requestedNone')}
                </span>
              )
            }
          />
          <BoardKpi
            testId="charged"
            tone="cyan"
            icon={PATH.trend}
            label={t('fleet.fuelCards.totals.chargedOnCairoDay')}
            value={summary.data === undefined ? '—' : latin(summary.data.chargedTodayAmount)}
            unit={t('fleet.fuelCards.board.kpi.currency')}
            unitClass="font-bold text-cyan-600 dark:text-cyan-400"
            note={
              <span className="text-slate-500 dark:text-slate-400">
                {t('fleet.fuelCards.board.charge.chargedTodayNote')}
              </span>
            }
          />
        </section>

        {/* The exports and «تحويل رصيد» above the filters, as on the vehicles screen. */}
        <div className="flex flex-wrap items-center justify-end gap-2" data-fuel-toolbar="true">
          {!isError && (
            <div className="inline-flex shrink-0 items-center gap-0.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/80 p-0.5">
              <button
                type="button"
                data-export="fuel-charging"
                onClick={() => void exportSheet()}
                className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 transition hover:bg-emerald-50 dark:hover:bg-emerald-950/60 hover:text-emerald-700 dark:hover:text-emerald-300"
              >
                <BoardIcon
                  d={PATH.excel}
                  className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400"
                />
                <span>{t('fleet.fuelCards.board.excel')}</span>
              </button>
              <span className="h-4 w-px bg-slate-200 dark:bg-slate-700" />
              <button
                type="button"
                data-print="fuel-charging"
                onClick={onPrint}
                className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 transition hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-600 dark:hover:text-red-400"
              >
                <BoardIcon d={PATH.pdf} className="h-3.5 w-3.5 text-red-600 dark:text-red-400" />
                <span>{t('fleet.fuelCards.board.pdf')}</span>
              </button>
            </div>
          )}
          <Can permission="fleetFuelCharge.transfer">
            <button
              type="button"
              data-fuel-transfer-open="true"
              onClick={() => setTransferring(true)}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-gradient-to-r from-brand-700 to-brand-500 px-3.5 py-2 text-xs font-black text-white shadow-md shadow-brand-700/30 transition hover:from-brand-600 hover:to-brand-400"
            >
              ↔ {t('fleet.fuelCards.board.charge.transfer')}
            </button>
          </Can>
        </div>
        {/* «الفلاتر … تكون زى شاشه السيارات»: the same dark bar, one row on a computer. */}
        <div className={DARK_FILTER_BAR}>
          <FilterBar
            hasActiveFilters={vehicleCodes.length > 0 || cardFiltered || branchIds.length > 0}
            onClear={() => patch({ vehicleCodes: null, company: null, state: null, branch: null })}
          >
            <FilterWithIcon
              icon={FILTER_ICON.car}
              tone="text-emerald-600 dark:text-emerald-400"
              className="w-32 shrink-0"
            >
              <VehicleCodeFilter
                fullWidth
                density="tight"
                placeholder={t('fleet.fuelCards.board.searchCar')}
                value={vehicleCodes}
                onChange={(next) =>
                  patch({ vehicleCodes: next.length === 0 ? null : next.join(',') })
                }
              />
            </FilterWithIcon>
            {/* «اى حاله فيها اكتر من 3 اخيار اقدر اعمل مالتى سلكت» — three states, several at once. */}
            <FilterWithIcon
              icon={FILTER_ICON.charge}
              tone="text-amber-600 dark:text-amber-400"
              className="w-40 shrink-0"
            >
              <MultiSelect
                clearable
                className="w-full"
                fullWidth
                density="tight"
                showSelectedValues
                searchThreshold={0}
                label={t('fleet.fuelCards.filters.state')}
                options={CHARGING_STATES.map((value) => ({
                  value,
                  label: t(STATE_LABEL[value]),
                }))}
                value={states}
                onChange={(next) => patch({ state: next.length === 0 ? null : next.join(',') })}
              />
            </FilterWithIcon>
            <FilterWithIcon
              icon={FILTER_ICON.company}
              tone="text-slate-600 dark:text-slate-300"
              className="w-36 shrink-0"
            >
              <MultiSelect
                clearable
                className="w-full"
                fullWidth
                density="tight"
                showSelectedValues
                searchThreshold={0}
                label={t('fleet.fuelCards.fields.company')}
                options={FUEL_CARD_COMPANIES.map((option) => ({
                  value: option,
                  label: t(`fleet.fuelCards.company.${option}`),
                }))}
                value={company === '' ? [] : [company]}
                onChange={(next) =>
                  patch({ company: pickOne(company === '' ? [] : [company], next) })
                }
              />
            </FilterWithIcon>
            {/* «الفرع» a dashboard link narrowed the cards to — shown only while it does, so a
                remembered one is never a filter with nothing on the bar saying so; it comes off
                here or with «مسح». `BranchFilterSelect` takes no width of its own. */}
            {branchFilter.visible && branchIds.length > 0 && (
              <div data-fuel-branch-filter={branchIds.join(',')} className="contents">
                <FilterWithIcon
                  icon={FILTER_ICON.branch}
                  tone="text-violet-600 dark:text-violet-300"
                  className="[&>div>div:not([role=listbox])]:flex [&>div>div:not([role=listbox])]:w-full [&_button[aria-haspopup]]:w-full [&_button[aria-haspopup]]:justify-between"
                >
                  <BranchFilterSelect
                    clearable
                    offered={branchFilter.offered}
                    value={branchIds}
                    onChange={(ids) => patch({ branch: writeList(ids) })}
                  />
                </FilterWithIcon>
              </div>
            )}
          </FilterBar>
        </div>

        {isError ? (
          <EmptyState
            title={t('common.error')}
            description={String(error)}
            action={<Button onClick={() => void refetch()}>{t('common.retry')}</Button>}
          />
        ) : !isLoading && tiles.length === 0 ? (
          <EmptyState title={t('fleet.fuelCards.empty')} />
        ) : (
          <div className="space-y-3">
            {tiles.map((tile) => (
              <FuelCarGroup
                key={tile.vehicleId}
                vehicleId={tile.vehicleId}
                code={tile.code}
                noCar={tile.noCar}
                held={Object.keys(tile.cards).length}
              >
                {FUEL_CARD_COMPANIES.map((slot) => {
                  const card = tile.cards[slot];
                  if (card === undefined) {
                    return cardFiltered ? null : <EmptySlotRow key={slot} company={slot} />;
                  }
                  return (
                    <ChargeRow
                      key={slot}
                      card={card}
                      red={red}
                      yellow={yellow}
                      onHistory={setHistoryOf}
                    />
                  );
                })}
              </FuelCarGroup>
            ))}
          </div>
        )}
      </div>
      <FuelCardHistoryDialog
        card={
          historyOf === null
            ? null
            : ((data?.items ?? []).find((c) => c.id === historyOf.id) ?? historyOf)
        }
        cards={data?.items ?? []}
        onClose={() => setHistoryOf(null)}
      />
      <FuelTransferDialog
        open={transferring}
        onClose={() => setTransferring(false)}
        cards={data?.items ?? []}
      />
    </PageContainer>
  );
};
