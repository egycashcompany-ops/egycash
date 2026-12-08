// «فى الاخر يكون علامه السجل زى فى شاشه الحوادث … لو اديت ل كارت او اخدت من كارت او زود كارت
// ك رصيد اقدر اعدل او امسح»: one card's log — every charge, every transfer in or out, every
// receipt taken off it — newest first. A charge or a transfer takes a new amount or is removed;
// the server moves the balances with it (both cards of a transfer) and keeps a removed line on
// file, out of every list. A receipt line belongs to the receipts screen and is only shown here.
//
// «مطابقة أرصدة الكروت» adds two lines no one changes here, like a receipt line: «تعديل من شيت
// الشركة» (the balance set to the sheet's — from, to) and «رفض تعديل الشيت» (nothing moved: what the
// sheet said, what stayed), each naming its file. Every line says who made it («بواسطة …»), and the
// strip at the top shows the card's NAME over its number — the name the company's sheet calls it.
//
// Batch 3: a charge the company's sheet cancelled («أُلغي بشيت الشركة») stays here, struck, with a
// violet chip naming the sheet and when — and no ✎ 🗑 (it is changed nowhere); the adjustment that
// cancelled it adds «وأُلغي شحن …». A card moved car by a sheet decision has its own line, «نُقل من
// … إلى … — شيت الشركة», amount 0. Every file name is set in order («وطنية 4-10-2026.xlsx»).
//
// 6d: «تصحيح أرقام الكروت» writes one more line no one changes here, «تصحيح بيانات» (indigo): on a
// crossed record «صُحّح رقم الكارت: كان •••• 0001 وأصبح •••• 0002 — تصحيح بيانات التشغيل», amount
// «—», and what moved with the number (its PIN only when one is stored — else «تُرك فارغًا»); on
// the repair pair the name and the go-live opening, amount the opening's difference. Last fours only,
// never a PIN. Every line older than the card's repair line is marked «سُجِّلت قبل التصحيح» — kept
// exactly as it was: no top-up is said to have reached any particular physical card.
import { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  type FleetFuelCardDto,
  type FleetFuelCardMovementDto,
  type FleetFuelLinkPlaceDto,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useCan } from '../../../platform/rbac/Can';
import { MoneyInput } from '../../../shared/ui/MoneyInput';
import { toast } from '../../../shared/ui/toast/toast-store';
import { cn } from '../../../shared/lib/cn';
import { HistoryIcon } from '../../../shared/ui/icons';
import { ACTION_GROUP, actionTone } from './row-actions-look';
import { SquarePenIcon, Trash2Icon } from './row-action-icons';
import {
  useDeleteFuelCardMovement,
  useFuelCardMovements,
  useUpdateFuelCardMovement,
} from '../api/fleet-queries';
import { CLOSE_PATH, DesignLogo, LOOK, MONO, SANS, Stroke } from './FuelCardDialog';
import { groupCardNumber } from '../lib/fuel-card-number';
import { beforeRepair, expiryMoves, repairLineAtOf } from '../lib/fuel-number-repair';
import { FileName, Filled } from './fuel-reconcile/reconcile-cells';

const stamp = (iso: string): string => {
  const at = new Date(iso);
  const two = (n: number): string => String(n).padStart(2, '0');
  return `${at.getFullYear()}/${two(at.getMonth() + 1)}/${two(at.getDate())} ${two(at.getHours())}:${two(at.getMinutes())}`;
};

const KIND_TONE: Record<FleetFuelCardMovementDto['kind'], string> = {
  sheetAdjust:
    'border-violet-300 dark:border-violet-500/40 bg-violet-500/15 text-violet-700 dark:text-violet-300',
  sheetReject:
    'border-rose-300 dark:border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300',
  sheetLink:
    'border-cyan-300 dark:border-cyan-500/40 bg-cyan-500/15 text-cyan-800 dark:text-cyan-300',
  charge:
    'border-emerald-300 dark:border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  transferIn: 'border-sky-500/40 bg-sky-500/15 text-sky-700 dark:text-sky-300',
  transferOut: 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300',
  receipt:
    'border-slate-300 dark:border-slate-600 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300',
  dataFix:
    'border-indigo-300 dark:border-indigo-400/40 bg-indigo-500/15 text-indigo-700 dark:text-indigo-200',
};

/** The sheet's three lines — a decision on «مطابقة أرصدة الكروت»; never changed here. */
const isSheetLine = (line: FleetFuelCardMovementDto): boolean =>
  line.kind === 'sheetAdjust' || line.kind === 'sheetReject' || line.kind === 'sheetLink';
/** 6d: «تصحيح أرقام الكروت»'s line — written once by the repair; never changed here. */
const isRepairLine = (line: FleetFuelCardMovementDto): boolean => line.kind === 'dataFix';
/** «2027/03/31». */
const dayOf = (ymd: string): string => ymd.slice(0, 10).replace(/-/gu, '/');
/** Σ the charges a sheet line cancelled with it, to the piastre. */
const cancelledWith = (line: FleetFuelCardMovementDto): number =>
  (line.sheet?.cancelledCharges ?? []).reduce(
    (sum, charge) => sum + Math.round(charge.amount * 100),
    0,
  ) / 100;

/** A line's amount: signed, green in and red out, struck through while it is being changed. */
const Amount = ({ value, struck }: { value: number; struck: boolean }): JSX.Element => {
  const t = useT();
  return (
    <span
      className={cn(
        'flex items-baseline gap-1 text-base font-black',
        value >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400',
        struck && 'opacity-60 line-through',
      )}
    >
      <span dir="ltr" className={MONO}>
        {value >= 0 ? '+' : '−'}
        {Math.abs(value).toLocaleString('en-US', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}
      </span>
      <span className="text-xs font-bold">{t('fleet.fuelCards.board.kpi.currency')}</span>
    </span>
  );
};

export const FuelCardHistoryDialog = ({
  card,
  cards,
  onClose,
}: {
  /** The card the log is about; `null` = closed. */
  card: FleetFuelCardDto | null;
  /** Every card on the screen — a transfer's other card is named by its car. */
  cards: readonly FleetFuelCardDto[];
  onClose: () => void;
}): JSX.Element | null => {
  const t = useT();
  const can = useCan();
  const log = useFuelCardMovements(card?.id ?? '');
  const update = useUpdateFuelCardMovement();
  const remove = useDeleteFuelCardMovement();
  const [editing, setEditing] = useState<{ id: string; amount: string } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  if (card === null) return null;
  const look = LOOK.add;
  // Latin figures with their two decimals, as everywhere on the fuel boards; the unit beside.
  const figure = (n: number): string =>
    n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const lines = log.data?.items ?? [];
  // 6d: when the card's repair line was written — the lines before it are marked.
  const fixedAt = repairLineAtOf(lines);
  const placeOf = (cardId: string | null): string => {
    const other = cards.find((c) => c.id === cardId);
    return other?.vehicleCode ?? other?.label ?? '—';
  };
  // Who may change a line: the one who may charge for a charge, the one who may transfer for a
  // transfer. A receipt line and the sheet's two lines are never changed here.
  const mayChange = (line: FleetFuelCardMovementDto): boolean =>
    isSheetLine(line) || isRepairLine(line) || line.cancelledBySheet !== null
      ? false
      : line.kind === 'charge'
        ? can('fleetFuelCharge.approve')
        : line.kind === 'receipt'
          ? false
          : can('fleetFuelCharge.transfer');
  // «كارت اخر»: a receipt of ANOTHER car taken off this card — or off a card on no car — says whose
  // fuel it paid for; this car's own receipt reads as it always did.
  const forAnotherCar = (line: FleetFuelCardMovementDto): boolean =>
    line.kind === 'receipt' &&
    line.receiptVehicleId !== null &&
    line.receiptVehicleId !== card.vehicleId;
  /** «سيارة 285» or «سفر 1» — where a `sheetLink` line moved the card from or to. */
  const placeWords = (place: FleetFuelLinkPlaceDto): string =>
    place.vehicleCode !== null
      ? t('fleet.fuelCards.reconcile.links.placeCar', { code: place.vehicleCode })
      : t('fleet.fuelCards.reconcile.links.placeLabel', { label: place.label ?? '—' });
  const what = (line: FleetFuelCardMovementDto): string =>
    line.kind === 'transferIn'
      ? t('fleet.fuelCards.history.kind.transferIn', { place: placeOf(line.counterpartCardId) })
      : line.kind === 'transferOut'
        ? t('fleet.fuelCards.history.kind.transferOut', { place: placeOf(line.counterpartCardId) })
        : forAnotherCar(line)
          ? t('fleet.fuelCards.history.kind.receiptFor', { place: line.receiptVehicleCode ?? '—' })
          : t(`fleet.fuelCards.history.kind.${line.kind}`);
  /** «الشيت: وطنية 1-11-2026.xlsx» — the file's name in order. */
  const fileWords = (fileName: string): JSX.Element => (
    <Filled
      template={t('fleet.fuelCards.history.sheetFile')}
      values={{ file: <FileName name={fileName} /> }}
    />
  );
  /**
   * A sheet line's own words under it — the two balances (and the charges the same ✓ cancelled),
   * then the file; a `sheetLink` line's move, then the file.
   */
  const sheetWords = (line: FleetFuelCardMovementDto): JSX.Element | null => {
    if (line.kind === 'sheetLink' && line.link !== null) {
      return (
        <>
          {t('fleet.fuelCards.history.sheetLink', {
            from: placeWords(line.link.from),
            to: placeWords(line.link.to),
          })}{' '}
          · {fileWords(line.link.fileName)}
        </>
      );
    }
    if (line.sheet === null) return null;
    const balances =
      line.kind === 'sheetReject'
        ? t('fleet.fuelCards.history.sheetWas', {
            sheet: figure(line.sheet.sheetBalance),
            system: figure(line.sheet.systemBalance),
          })
        : t('fleet.fuelCards.history.sheetFromTo', {
            from: figure(line.sheet.systemBalance),
            to: figure(line.sheet.sheetBalance),
          });
    // «… وأُلغي شحن 1,000.00» — the charges the same ✓ cancelled.
    const cancelled = cancelledWith(line);
    return (
      <>
        {balances}
        {cancelled > 0 &&
          ` ${t('fleet.fuelCards.history.sheetCancelled', { amount: figure(cancelled) })}`}{' '}
        · {fileWords(line.sheet.fileName)}
      </>
    );
  };

  /**
   * 6d: the repair line's own sentence — the number before and after (last fours), or the pair's
   * name and opening before and after.
   */
  const repairTitle = (line: FleetFuelCardMovementDto): JSX.Element | null => {
    const fix = line.repair;
    if (fix === null) return null;
    const last4 = (value: string | null): JSX.Element => (
      <span dir="ltr" className={MONO}>
        •••• {value ?? '—'}
      </span>
    );
    return fix.kind === 'number' ? (
      <Filled
        template={t('fleet.fuelCards.history.dataFix.number')}
        values={{ before: last4(fix.numberBeforeLast4), after: last4(fix.numberAfterLast4) }}
      />
    ) : (
      <Filled
        template={t('fleet.fuelCards.history.dataFix.nameSwap')}
        values={{
          before: (
            <span dir="ltr" className={MONO}>
              {fix.nameBefore ?? '—'}
            </span>
          ),
          after: (
            <span dir="ltr" className={MONO}>
              {fix.nameAfter ?? '—'}
            </span>
          ),
          from: (
            <span dir="ltr" className={MONO}>
              {figure(fix.openingBefore ?? 0)}
            </span>
          ),
          to: (
            <span dir="ltr" className={MONO}>
              {figure(fix.openingAfter ?? 0)}
            </span>
          ),
        }}
      />
    );
  };
  /** 6d: what moved with the number, and what stayed — the line's small print. */
  const repairWords = (line: FleetFuelCardMovementDto): string[] => {
    const fix = line.repair;
    if (fix === null) return [];
    if (fix.kind === 'nameSwap') return [t('fleet.fuelCards.history.dataFix.nameSwapKept')];
    const pin = fix.pinMoved === true;
    const photo = fix.photoMoved === true;
    const expiry =
      fix.expiryBefore !== null &&
      fix.expiryAfter !== null &&
      expiryMoves({ expiryBefore: fix.expiryBefore, expiryAfter: fix.expiryAfter })
        ? dayOf(fix.expiryAfter)
        : t('fleet.fuelCards.history.dataFix.sameDate');
    const moved =
      pin && photo ? 'movedAll' : photo ? 'movedNoPin' : pin ? 'movedNoPhoto' : 'movedExpiry';
    return [
      t(`fleet.fuelCards.history.dataFix.${moved}`, { expiry }),
      ...(fix.pinMoved === false ? [t('fleet.fuelCards.history.dataFix.noPin')] : []),
      t('fleet.fuelCards.history.dataFix.kept'),
    ];
  };

  const cents = (n: number): number => Math.round(n * 100) / 100;
  // What a change does to the balances before it is made — this card's, and for a transfer the
  // other card's too. `newAbs` null: the line is removed.
  const effects = (
    line: FleetFuelCardMovementDto,
    newAbs: number | null,
  ): { label: string; from: number; to: number }[] => {
    const next = newAbs === null ? 0 : Math.sign(line.amount) * newAbs;
    const delta = cents(next - line.amount);
    const label = (c: FleetFuelCardDto): string =>
      t('fleet.fuelCards.history.cardOf', {
        place: c.vehicleCode ?? c.label ?? '—',
        company: t(`fleet.fuelCards.company.${c.company}`),
      });
    const moves = [{ label: label(card), from: card.balance, to: cents(card.balance + delta) }];
    const other = cards.find((c) => c.id === line.counterpartCardId);
    if (line.kind !== 'charge' && line.kind !== 'receipt' && other !== undefined) {
      moves.push({ label: label(other), from: other.balance, to: cents(other.balance - delta) });
    }
    return moves;
  };

  const save = async (): Promise<void> => {
    if (editing === null) return;
    const amount = Number(editing.amount);
    if (!Number.isFinite(amount) || amount <= 0) return;
    await update.mutateAsync({ id: editing.id, body: { amount } });
    toast.success(t('fleet.fuelCards.history.updated'));
    setEditing(null);
  };
  const confirmRemove = async (): Promise<void> => {
    if (removing === null) return;
    await remove.mutateAsync(removing);
    toast.success(t('fleet.fuelCards.history.removed'));
    setRemoving(null);
  };

  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-center justify-center overflow-y-auto p-3 sm:p-4">
      <div
        className="fixed inset-0 animate-fade-in bg-slate-900/40 dark:bg-[#03060c]/80 backdrop-blur-md"
        aria-hidden="true"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('fleet.fuelCards.history.title')}
        data-fuel-history-dialog={card.id}
        className={cn(
          SANS,
          'relative my-auto w-full max-w-3xl animate-pop-in overflow-hidden rounded-2xl border text-slate-900 dark:text-slate-100 antialiased',
          look.panel,
          '!max-w-3xl',
        )}
      >
        <header className={cn('flex items-center justify-between border-b px-6', look.header)}>
          <div className="flex items-center gap-3">
            <div className={cn('flex items-center justify-center rounded-xl border', look.icon)}>
              <HistoryIcon className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-xl font-bold tracking-wide text-slate-900 dark:text-white">
                {t('fleet.fuelCards.history.title')}
              </h2>
              <p className="text-[13px] font-medium text-slate-600 dark:text-slate-300">
                {card.vehicleCode ?? card.label ?? '—'} ·{' '}
                {t(`fleet.fuelCards.company.${card.company}`)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className={cn(
              'flex items-center text-slate-500 dark:text-slate-400 transition-all hover:text-slate-900 dark:hover:text-white focus:outline-none',
              look.close,
            )}
          >
            <Stroke d={CLOSE_PATH} className="h-5 w-5" />
          </button>
        </header>

        <div className="max-h-[calc(100vh-9rem)] space-y-4 overflow-y-auto p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-[#2b3b6b] bg-slate-50 dark:bg-[#0a1233]/80 px-4 py-3">
            <span className="flex items-center gap-3">
              <DesignLogo company={card.company} editing={false} />
              {/* The card's name over its number — the name is what the company's sheet calls it. */}
              <span
                className="flex flex-col items-start gap-0.5"
                data-fuel-history-name={card.name}
              >
                <span
                  dir="ltr"
                  className={cn(
                    'text-sm font-bold tracking-wide text-slate-900 dark:text-white',
                    MONO,
                  )}
                >
                  {card.name}
                </span>
                <span
                  dir="ltr"
                  className={cn(
                    'text-xs font-medium tracking-wider text-slate-600 dark:text-slate-300',
                    MONO,
                  )}
                >
                  {groupCardNumber(card.number)}
                </span>
              </span>
            </span>
            <span className="text-sm text-slate-600 dark:text-slate-300">
              {t('fleet.fuelCards.fields.balance')}{' '}
              <b className={cn('text-base text-emerald-600 dark:text-emerald-400', MONO)} dir="ltr">
                {figure(card.balance)}
              </b>{' '}
              {t('fleet.fuelCards.board.kpi.currency')}
            </span>
          </div>

          {log.isError ? (
            <p role="alert" className="py-6 text-center text-sm text-red-700 dark:text-red-300">
              {t('fleet.fuelCards.history.loadFailed')}
            </p>
          ) : lines.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">
              {log.isPending ? t('common.loading') : t('fleet.fuelCards.history.empty')}
            </p>
          ) : (
            <ul className="space-y-2.5" data-fuel-history-lines="true">
              {lines.map((line) => {
                const isEditing = editing?.id === line.id;
                const isRemoving = removing === line.id;
                const active = isEditing || isRemoving;
                const newAmount = isEditing ? Number(editing.amount) : null;
                const amountOk =
                  newAmount === null || (Number.isFinite(newAmount) && newAmount > 0);
                const moves =
                  active && amountOk ? effects(line, isRemoving ? null : newAmount) : [];
                const negative = moves.some((move) => move.to < 0);
                const cancelled = line.cancelledBySheet;
                const words = sheetWords(line);
                // 6d: the repair's own line, and the lines before it.
                const repairing = isRepairLine(line) && line.repair !== null;
                const fixWords = repairWords(line);
                const before = beforeRepair(line, fixedAt);
                return (
                  <li
                    key={line.id}
                    data-fuel-history-line={line.id}
                    data-fuel-history-cancelled={cancelled === null ? undefined : 'sheet'}
                    data-fuel-history-before-repair={before ? 'true' : undefined}
                    className={cn(
                      'rounded-xl border px-4 py-3 transition',
                      cancelled !== null
                        ? 'border-dashed border-violet-300 bg-violet-50/50 dark:border-violet-500/40 dark:bg-violet-500/[0.06]'
                        : repairing
                          ? 'border-indigo-300 bg-indigo-50/70 shadow-[0_0_0_1px_rgba(108,99,255,0.12)] dark:border-indigo-400/40 dark:bg-indigo-500/[0.08]'
                          : isRemoving
                            ? 'border-red-500/60 bg-red-500/10 shadow-[0_0_22px_-8px_rgba(239,68,68,0.6)]'
                            : isEditing
                              ? 'border-[#6c63ff] [background:linear-gradient(145deg,rgba(108,99,255,0.14),rgba(255,255,255,0.95))] dark:[background:linear-gradient(145deg,rgba(108,99,255,0.18),rgba(15,23,60,0.7))] shadow-[0_0_0_1px_#6c63ff,0_0_22px_-6px_rgba(108,99,255,0.55)]'
                              : 'border-slate-200 dark:border-[#2b3b6b] bg-slate-50 dark:bg-[#0a1233]/60',
                    )}
                  >
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                      <span
                        dir="ltr"
                        className={cn('text-xs text-slate-500 dark:text-slate-400', MONO)}
                      >
                        {stamp(line.at)}
                      </span>
                      <span
                        className={cn(
                          'rounded-md border px-2 py-0.5 text-xs font-bold',
                          KIND_TONE[line.kind],
                          // The kind stays readable; only the amount is struck.
                          cancelled !== null && 'opacity-60',
                        )}
                      >
                        {what(line)}
                      </span>
                      <span className="ms-auto flex items-center gap-4">
                        {line.kind === 'sheetReject' ||
                        line.kind === 'sheetLink' ||
                        (isRepairLine(line) && line.amount === 0) ? (
                          // Nothing moved: the sheet's figure was refused, the card changed car, or
                          // the repair moved a number (6d) — its balance stays.
                          <span className="text-base font-black text-slate-400 dark:text-slate-500">
                            —
                          </span>
                        ) : (
                          <Amount value={line.amount} struck={active || cancelled !== null} />
                        )}
                        {!active && (
                          <span
                            className={cn(
                              'text-xs text-slate-500 dark:text-slate-400',
                              cancelled !== null && 'opacity-60',
                            )}
                          >
                            {t('fleet.fuelCards.history.after')}{' '}
                            <b className={cn('text-slate-800 dark:text-slate-200', MONO)} dir="ltr">
                              {figure(line.balanceAfter)}
                            </b>
                          </span>
                        )}
                        {!active && mayChange(line) && (
                          // «اعملى الالوان دى»: the pen and the bin in the owner's box.
                          <span className={ACTION_GROUP} data-row-actions="fuel-history">
                            <button
                              type="button"
                              data-fuel-history-edit={line.id}
                              aria-label={t('common.edit')}
                              title={t('common.edit')}
                              onClick={() => {
                                setRemoving(null);
                                setEditing({ id: line.id, amount: String(Math.abs(line.amount)) });
                              }}
                              className={actionTone('edit')}
                            >
                              <SquarePenIcon className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              data-fuel-history-remove={line.id}
                              aria-label={t('common.delete')}
                              title={t('common.delete')}
                              onClick={() => {
                                setEditing(null);
                                setRemoving(line.id);
                              }}
                              className={actionTone('delete')}
                            >
                              <Trash2Icon className="h-4 w-4" />
                            </button>
                          </span>
                        )}
                        {!active && line.kind === 'receipt' && (
                          <span className="text-[11px] text-slate-500">
                            {t('fleet.fuelCards.history.receiptNote')}
                          </span>
                        )}
                      </span>
                    </div>
                    {repairing && (
                      <p
                        data-fuel-history-repair={line.id}
                        className="mt-1.5 text-[13px] font-bold text-indigo-800 dark:text-indigo-200"
                      >
                        {repairTitle(line)}
                      </p>
                    )}
                    {(line.byName !== null ||
                      words !== null ||
                      cancelled !== null ||
                      fixWords.length > 0 ||
                      before) && (
                      <div
                        data-fuel-history-by={line.id}
                        className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400"
                      >
                        {before && (
                          <span
                            data-fuel-history-before-repair-tag={line.id}
                            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-1.5 py-px font-bold text-slate-600 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300"
                          >
                            {t('fleet.fuelCards.history.beforeRepair')}
                          </span>
                        )}
                        {fixWords.map((said, i) => (
                          <span
                            key={said}
                            data-fuel-history-repair-words={line.id}
                            className="text-slate-600 dark:text-slate-300"
                          >
                            {i > 0 && '· '}
                            {said}
                          </span>
                        ))}
                        {words !== null && (
                          <span
                            data-fuel-history-sheet={line.id}
                            className={cn(
                              'font-bold',
                              line.kind === 'sheetReject'
                                ? 'text-rose-700 dark:text-rose-300'
                                : line.kind === 'sheetLink'
                                  ? 'text-cyan-800 dark:text-cyan-300'
                                  : 'text-violet-700 dark:text-violet-300',
                            )}
                          >
                            {words}
                          </span>
                        )}
                        {cancelled !== null && (
                          <span
                            data-fuel-history-cancelled-chip={line.id}
                            className="inline-flex max-w-full rounded-md border border-violet-300 bg-violet-500/15 px-2 py-0.5 text-xs font-bold text-violet-700 dark:border-violet-500/40 dark:text-violet-300"
                          >
                            {/* «أُلغي بشيت الشركة · file · date»: each piece whole, and a piece that
                                wraps to a new line starts it without its «·» (the separator sits in
                                the negative start margin, which the chip clips). */}
                            <span className="overflow-hidden">
                              <span className="-ms-3 flex flex-wrap items-center">
                                {[
                                  <span key="what">
                                    {t('fleet.fuelCards.history.cancelledBySheet')}
                                  </span>,
                                  <FileName
                                    key="file"
                                    name={cancelled.fileName}
                                    className="font-semibold"
                                  />,
                                  <span key="at" dir="ltr" className={cn('font-semibold', MONO)}>
                                    {stamp(cancelled.at)}
                                  </span>,
                                ].map((piece, i) => (
                                  <span
                                    key={i}
                                    className="inline-flex items-center whitespace-nowrap before:inline-block before:w-3 before:text-center before:font-semibold before:opacity-80 before:content-['·']"
                                  >
                                    {piece}
                                  </span>
                                ))}
                              </span>
                            </span>
                          </span>
                        )}
                        {cancelled !== null && (
                          <span
                            data-fuel-history-cancelled-note={line.id}
                            className="font-bold text-violet-700 dark:text-violet-300"
                          >
                            {t('fleet.fuelCards.history.cancelledNote')}
                          </span>
                        )}
                        {line.byName !== null && (
                          // 6d (the approved sample): on the repair's line and on a line written
                          // before it, «بواسطة» follows its tag and words; elsewhere it keeps the
                          // far end, as before.
                          <span className={before || fixWords.length > 0 ? undefined : 'ms-auto'}>
                            {t('fleet.fuelCards.history.by', { name: line.byName })}
                          </span>
                        )}
                      </div>
                    )}

                    {active && (
                      <div
                        data-fuel-history-panel={isEditing ? 'edit' : 'remove'}
                        className={cn(
                          'mt-3 space-y-3 border-t pt-3',
                          isRemoving
                            ? 'border-red-500/30'
                            : 'border-slate-200 dark:border-[#2b3b6b]/70',
                        )}
                      >
                        {isEditing ? (
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div className="space-y-1">
                              <span className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                                {t('fleet.fuelCards.history.currentAmount')}
                              </span>
                              <div
                                dir="ltr"
                                className={cn(
                                  'rounded-lg border border-slate-200 dark:border-[#2b3b6b] bg-slate-50 dark:bg-[#0a1233]/60 px-3 py-2 text-right text-base font-bold text-slate-600 dark:text-slate-300',
                                  MONO,
                                )}
                              >
                                {figure(Math.abs(line.amount))}
                              </div>
                            </div>
                            <div className="space-y-1">
                              <span className="block text-xs font-bold text-slate-900 dark:text-white">
                                {t('fleet.fuelCards.history.newAmount')}
                              </span>
                              <MoneyInput
                                value={editing.amount}
                                onChange={(amount) => setEditing({ id: line.id, amount })}
                                aria-label={t('fleet.fuelCards.history.newAmount')}
                                data-fuel-history-amount={line.id}
                                tone={cn(
                                  'border-[#6c63ff] bg-slate-50 dark:bg-[#0a1233] py-2 text-right text-base font-bold text-slate-900 dark:text-white focus:border-[#8a83ff] focus:ring-[#6c63ff]/40',
                                  MONO,
                                )}
                              />
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-start gap-2.5">
                            <span className="mt-0.5 rounded-lg bg-red-500/15 p-1.5 text-red-700 dark:text-red-300">
                              <Trash2Icon className="h-4 w-4" />
                            </span>
                            <div>
                              <p className="text-sm font-bold text-red-700 dark:text-red-200">
                                {t('fleet.fuelCards.history.removeTitle')}
                              </p>
                              <p className="text-xs text-slate-600 dark:text-slate-300">
                                {t('fleet.fuelCards.history.removeHint')}
                              </p>
                            </div>
                          </div>
                        )}

                        {moves.length > 0 && (
                          <div className="rounded-lg border border-slate-200 dark:border-[#2b3b6b]/70 bg-slate-50 dark:bg-[#0a1233]/50 p-3">
                            <span className="mb-2 block text-xs font-bold text-slate-600 dark:text-slate-300">
                              {t('fleet.fuelCards.history.effects')}
                            </span>
                            <ul className="space-y-1.5">
                              {moves.map((move) => (
                                <li
                                  key={move.label}
                                  className="flex flex-wrap items-center justify-between gap-2 text-sm"
                                >
                                  <span className="text-slate-800 dark:text-slate-200">
                                    {move.label}
                                  </span>
                                  <span dir="ltr" className={cn('flex items-center gap-2', MONO)}>
                                    <span className="text-slate-500 dark:text-slate-400">
                                      {figure(move.from)}
                                    </span>
                                    <span className="text-slate-500">→</span>
                                    <b
                                      className={cn(
                                        move.to < 0
                                          ? 'text-red-600 dark:text-red-400'
                                          : move.to > move.from
                                            ? 'text-emerald-600 dark:text-emerald-400'
                                            : move.to < move.from
                                              ? 'text-amber-700 dark:text-amber-300'
                                              : 'text-slate-800 dark:text-slate-200',
                                      )}
                                    >
                                      {figure(move.to)}
                                    </b>
                                  </span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                        {negative && (
                          <p
                            role="alert"
                            className="text-xs font-bold text-red-700 dark:text-red-300"
                          >
                            {t('fleet.fuelCards.history.negative')}
                          </p>
                        )}

                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditing(null);
                              setRemoving(null);
                            }}
                            className="rounded-lg border border-slate-200 dark:border-[#2b3b6b] px-5 py-2 text-sm font-bold text-slate-800 dark:text-slate-200 transition hover:bg-slate-100 dark:hover:bg-slate-800/80"
                          >
                            {isEditing ? t('common.cancel') : t('fleet.fuelCards.history.back')}
                          </button>
                          {isEditing ? (
                            <button
                              type="button"
                              data-fuel-history-save={line.id}
                              disabled={update.isPending || !amountOk || negative}
                              onClick={() => void save()}
                              className="rounded-lg bg-gradient-to-r from-[#4f3dff] to-[#6a5cff] px-6 py-2 text-sm font-bold text-white shadow-[0_6px_24px_rgba(91,76,255,0.45)] transition hover:from-[#5a4aff] hover:to-[#7a6dff] disabled:opacity-50"
                            >
                              {t('fleet.fuelCards.history.saveEdit')}
                            </button>
                          ) : (
                            <button
                              type="button"
                              data-fuel-history-confirm={line.id}
                              disabled={remove.isPending || negative}
                              onClick={() => void confirmRemove()}
                              className="rounded-lg bg-red-600 px-6 py-2 text-sm font-bold text-white shadow-[0_6px_24px_rgba(220,38,38,0.35)] transition hover:bg-red-500 disabled:opacity-50"
                            >
                              {t('fleet.fuelCards.history.confirmRemove')}
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {lines.some((line) => line.kind === 'transferIn' || line.kind === 'transferOut') && (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t('fleet.fuelCards.history.transferNote')}
            </p>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
};
