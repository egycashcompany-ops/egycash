// One row of the ATM crew board, or of its standing crew, on a phone and a tablet — a card in place of
// the table's line (docs/12-planning/atm-crew-board.md §23), the design the owner approved on 2026-12-23
// («نفّذ التصميم»): the van, then its line's name in full, its time and type, and its three seats one
// under the other, each a target of 44px or more that opens a list of its own. What the table says by an
// icon and its tip is written out: a finger has no hover.
import { type ReactNode } from 'react';
import { type AtmCrewRole, type AtmCrewShift } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { cn } from '../../../../shared/lib/cn';
import { formatNumber } from '../../../../shared/lib/format';
import {
  AlertIcon,
  ChevronIcon,
  MoonIcon,
  MoreIcon,
  PlusIcon,
  SunIcon,
  WrenchIcon,
} from '../../../../shared/ui/icons';
import { BoardIcon, NUM } from '../../../fleet/components/FuelCardBoard';
import { NoCodeTag } from '../../../operations/components/CrewVehiclePicker';
import { PLAN_ICON } from '../../../operations/components/crew-plan-icons';
import {
  SHIFT_TYPE_TONE,
  ShiftTypeDot,
  shiftTypeName,
} from '../../../operations/components/shift-type-look';
import { CREW_SLOTS, type CrewSlot } from '../../../operations/lib/crew-plan';
import { ATM_SLOT_OF, isTiedEvening, type AtmPlanRow } from '../../lib/atm-crew-plan';
import { atmMissing } from '../../lib/atm-crew-touch';
import { listSeparator } from '../../lib/register-import-view';
import { SHIFT_CHIP_TONE } from './atm-crew-look';
import { type AtmCrewTouchModel, type TouchSheet } from './atm-crew-touch-model';
import { sectorName } from './SectorPicker';

const TAG =
  'inline-flex min-h-6 items-center gap-1 rounded-md border px-1.5 text-[12px] font-bold leading-4';
const FOCUS =
  'focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500';
const PRESS = 'transition-colors active:bg-slate-100 dark:active:bg-slate-800';
const REFUSED = 'ring-2 ring-inset ring-rose-500 dark:ring-rose-400';
const QUIET = 'text-slate-500 dark:text-slate-400';

/** A seated person's tint, by his role — the table's colours. */
export const SEAT_TONE: Record<AtmCrewRole, string> = {
  leader: 'bg-emerald-100/70 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-200',
  specialist: 'bg-rose-100/70 text-rose-800 dark:bg-rose-500/15 dark:text-rose-200',
  reserve: 'bg-purple-100/70 text-purple-800 dark:bg-purple-500/15 dark:text-purple-200',
};

export const ShiftIcons = ({ shift }: { shift: AtmCrewShift }): JSX.Element => (
  <span className="inline-flex shrink-0 items-center" aria-hidden>
    {shift !== 'evening' && <SunIcon className="h-4 w-4" />}
    {shift !== 'morning' && <MoonIcon className="h-4 w-4" />}
  </span>
);

export const AtmCrewTouchCard = ({
  row,
  m,
  onOpen,
}: {
  row: AtmPlanRow;
  m: AtmCrewTouchModel;
  onOpen: (sheet: TouchSheet) => void;
}): JSX.Element => {
  const t = useT();
  const { locale, canPlan } = m;
  const { key } = row;
  const label = m.labelOf(row);
  const sector = m.sectors.find((one) => one.id === row.sectorId);
  const kept = m.keptOf(row);
  const type = m.shiftTypes.find((one) => one.id === row.shiftTypeId);
  const colour = m.colourOf(row);
  const refusal = m.refusalOf(row);
  const takesLine = m.takesLine(row);
  const missing = atmMissing(row, takesLine).map((what) =>
    t(
      what === 'line'
        ? 'atm.crew.touch.missing.line'
        : what === 'leader'
          ? 'atm.crew.short.leader'
          : what === 'specialist'
            ? 'operations.crewPlan.short.specialists1'
            : 'operations.crewPlan.short.specialists2',
    ),
  );
  const ownMarks = row.vehicleId !== null && !m.underItsVan(row);
  const stopped = (name: string): string => t('atm.crew.sector.archived', { name });

  const sectorWords =
    sector === undefined
      ? null
      : sector.isActive
        ? sectorName(sector, locale)
        : stopped(sectorName(sector, locale));
  const lineWords =
    row.direction !== null
      ? kept === 'stopped'
        ? stopped(row.direction)
        : row.direction
      : !canPlan
        ? '—'
        : t(
            !takesLine
              ? 'operations.crewPlan.direction.empty'
              : sector === undefined
                ? 'atm.crew.touch.chooseLine'
                : 'atm.crew.line.choose',
          );
  const typeWords =
    type === undefined
      ? null
      : type.isActive
        ? shiftTypeName(type, locale)
        : stopped(shiftTypeName(type, locale));

  /**
   * A part of the card: a button that opens its list, or — nothing to plan here — the words alone.
   * The button says what it holds: its name to a screen reader is in place of the words inside it.
   */
  const part = (
    name: string,
    held: string | null,
    sheet: TouchSheet,
    className: string,
    children: ReactNode,
    data: Record<`data-${string}`, string>,
  ): JSX.Element =>
    canPlan ? (
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={`${name}${held === null ? '' : `: ${held}`} — ${label}`}
        onClick={() => onOpen(sheet)}
        className={cn('text-start', FOCUS, className)}
        {...data}
      >
        {children}
      </button>
    ) : (
      <div className={className} {...data}>
        {children}
      </div>
    );

  const seat = (slot: CrewSlot): JSX.Element => {
    const word = t(`atm.crew.columns.${ATM_SLOT_OF[slot]}`);
    const seated = m.seatOf(row, slot);
    const data = { 'data-touch-seat': `${key}|${slot}` };
    const caption = <span className="w-[4.25rem] shrink-0 text-[13px] font-semibold">{word}</span>;
    // Somebody in hand: a tap puts him here, in place of whoever sits here — said on the seat.
    const { picked } = m;
    const here =
      picked !== null && m.fits(row, slot)
        ? t('atm.crew.touch.placeHere', { name: picked.name })
        : null;
    const press = (): void =>
      picked === null ? onOpen({ kind: 'seat', key, slot }) : m.seat(key, slot, picked.employeeId);
    const popup = picked === null ? 'dialog' : undefined;
    const box = 'flex min-h-[50px] w-full items-center gap-2 rounded-xl px-3 py-1.5 text-start';
    if (seated !== null) {
      const words = (
        <>
          {caption}
          <span className="min-w-0 flex-1">
            <span className="block break-words text-[16px] font-bold leading-6 text-slate-900 dark:text-white">
              {seated.name}
              {seated.role === 'reserve' && (
                <span className="text-[12.5px] font-semibold text-purple-800 dark:text-purple-200">
                  {' '}
                  ({t('atm.crewRoles.role.reserve')})
                </span>
              )}
            </span>
            {here !== null && (
              <span className="block text-[13px] font-bold leading-5 text-brand-700 dark:text-brand-200">
                {here}
              </span>
            )}
            {seated.marks.map((mark) => (
              <span
                key={mark}
                data-seat-mark="true"
                className="block text-[12.5px] font-bold leading-4 text-amber-800 dark:text-amber-200"
              >
                {mark}
              </span>
            ))}
          </span>
        </>
      );
      const tone = cn(box, SEAT_TONE[seated.role], seated.refused && REFUSED);
      return canPlan ? (
        <button
          key={slot}
          type="button"
          aria-haspopup={popup}
          aria-label={`${word}: ${[
            seated.name,
            ...(seated.role === 'reserve' ? [t('atm.crewRoles.role.reserve')] : []),
            ...seated.marks,
            ...(here === null ? [] : [here]),
          ].join(listSeparator(locale))} — ${label}`}
          onClick={press}
          className={cn(tone, FOCUS)}
          {...data}
        >
          {words}
          <ChevronIcon className="h-4 w-4 shrink-0" />
        </button>
      ) : (
        <div key={slot} className={tone} {...data}>
          {words}
        </div>
      );
    }
    if (!canPlan) {
      return (
        <div
          key={slot}
          className={cn(box, 'bg-slate-100/70 dark:bg-slate-800/50', QUIET)}
          {...data}
        >
          {caption}
          <span>—</span>
        </div>
      );
    }
    const choose =
      here ??
      t(`operations.crewPlan.picker.choose.${slot === 'captain' ? 'captain' : 'specialist'}`);
    return (
      <button
        key={slot}
        type="button"
        aria-haspopup={popup}
        aria-label={`${choose} — ${word} — ${label}`}
        data-touch-here={here === null ? undefined : 'true'}
        onClick={press}
        className={cn(
          box,
          FOCUS,
          'border-2 border-dashed',
          here !== null
            ? 'border-brand-500 bg-brand-50 text-brand-800 dark:border-brand-400 dark:bg-brand-500/20 dark:text-brand-100'
            : cn('border-slate-300 dark:border-slate-600', QUIET, PRESS),
          refusal?.box === slot && REFUSED,
        )}
        {...data}
      >
        {caption}
        <span className="min-w-0 flex-1 break-words text-[15px] font-bold leading-5">{choose}</span>
        <PlusIcon className="h-5 w-5 shrink-0" />
      </button>
    );
  };

  const van = (
    <span
      className={cn(
        'min-w-0 break-words font-black leading-7 text-slate-900 dark:text-white',
        row.vehicleId !== null && row.uncoded == null ? cn(NUM, 'text-[20px]') : 'text-[17px]',
      )}
    >
      <bdi>{m.vanOf(row)}</bdi>
    </span>
  );
  return (
    <article
      aria-label={label}
      data-plan-row={key}
      data-row-shift={row.shift}
      data-row-colour={colour ?? undefined}
      data-row-refused={refusal === null ? undefined : (refusal.box ?? 'row')}
      className={cn(
        // The scroll margins keep a card brought into view, and a button of it reached by Tab, clear of
        // the pinned head and bar. `relative`: the words for a screen reader are laid out inside the
        // card — against the page they made it as long as the cards, blank under the pinned bar.
        'relative scroll-mb-28 scroll-mt-20 overflow-hidden rounded-2xl border bg-white shadow-card dark:bg-slate-900 [&_button]:scroll-mb-28 [&_button]:scroll-mt-20',
        refusal !== null
          ? 'border-rose-500 dark:border-rose-400'
          : missing.length > 0
            ? 'border-amber-400 dark:border-amber-500/70'
            : 'border-slate-200 dark:border-slate-700',
      )}
    >
      {colour !== null && (
        <div className={cn('h-2', SHIFT_TYPE_TONE[colour].dot)}>
          <span className="sr-only">
            {t('operations.crewPlan.colour.open')}:{' '}
            {t(`operations.catalogs.shiftType.colours.${colour}`)}
          </span>
        </div>
      )}
      <div className="flex items-start gap-2 pe-1.5 ps-3.5 pt-1.5">
        <div className="flex min-h-11 min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-1">
          {row.vehicleId === null && canPlan ? (
            <button
              type="button"
              aria-haspopup="dialog"
              data-touch-van={key}
              onClick={() => onOpen({ kind: 'van', key })}
              className={cn(
                'flex min-h-11 items-center gap-2 rounded-xl border border-dashed border-slate-400 px-2.5 text-start dark:border-slate-500',
                PRESS,
                FOCUS,
              )}
            >
              {van}
              <span className="text-[13px] font-bold text-brand-700 dark:text-brand-200">
                {t('operations.crewPlan.pickVehicle')}
              </span>
            </button>
          ) : (
            van
          )}
          {ownMarks && row.uncoded != null && <NoCodeTag />}
          <span className={cn(TAG, SHIFT_CHIP_TONE[row.shift])} data-touch-shift={row.shift}>
            <ShiftIcons shift={row.shift} />
            {t(`atm.crew.shift.${row.shift}`)}
          </span>
          {missing.length > 0 && (
            <span
              data-touch-missing={String(missing.length)}
              className={cn(
                TAG,
                'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-500/50 dark:bg-amber-500/10 dark:text-amber-200',
              )}
            >
              <AlertIcon className="h-4 w-4" />
              {missing.length === 1 ? (
                missing[0]
              ) : (
                <>
                  {t('atm.crew.touch.missing', { count: formatNumber(missing.length, locale) })}
                  <span className="sr-only">{missing.join(listSeparator(locale))}</span>
                </>
              )}
            </span>
          )}
          {ownMarks && m.inWorkshop(row) && (
            <span
              data-van-workshop="true"
              className={cn(
                TAG,
                'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200',
              )}
            >
              <WrenchIcon className="h-4 w-4" />
              {t('atm.standingCrew.workshopToday')}
            </span>
          )}
          {ownMarks && !row.isAtmVan && (
            <span
              data-van-not-atm="true"
              className={cn(
                TAG,
                'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-500/50 dark:bg-amber-500/10 dark:text-amber-200',
              )}
            >
              {t('atm.crew.vehicles.notAtm')}
            </span>
          )}
          {ownMarks && !row.onRoster && !isTiedEvening(m.rows, row) && (
            <span
              data-off-roster="true"
              className={cn(
                TAG,
                'border-dashed border-sky-400 text-sky-800 dark:border-sky-500/70 dark:text-sky-200',
              )}
            >
              {t('operations.crewPlan.offRosterTag')}
            </span>
          )}
        </div>
        {canPlan && (
          <button
            type="button"
            aria-haspopup="dialog"
            aria-label={t('atm.crew.touch.more', { van: label })}
            data-touch-more={key}
            onClick={() => onOpen({ kind: 'menu', key })}
            className={cn(
              'flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-600 dark:text-slate-300',
              PRESS,
              FOCUS,
            )}
          >
            <MoreIcon className="h-6 w-6" />
          </button>
        )}
      </div>

      {refusal !== null && (
        <div
          role="alert"
          data-touch-refusal="true"
          className="mx-3 mt-1.5 rounded-xl bg-rose-50 px-3 py-2 text-[13.5px] font-bold leading-5 text-rose-800 dark:bg-rose-500/15 dark:text-rose-100"
        >
          {refusal.text}
          {m.mayRelease(row) && (
            <button
              type="button"
              data-van-release={key}
              onClick={() => m.release(row)}
              className={cn(
                'mt-1.5 flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-rose-400 bg-white text-rose-700 dark:border-rose-500/70 dark:bg-slate-900 dark:text-rose-200',
                FOCUS,
              )}
            >
              <BoardIcon d={PLAN_ICON.noVan} className="h-5 w-5" />
              {t('operations.crewPlan.releaseVan', { code: m.vanOf(row) })}
            </button>
          )}
        </div>
      )}

      {part(
        t('atm.crew.touch.line'),
        [sectorWords, lineWords].filter((words) => words !== null).join(listSeparator(locale)),
        { kind: 'line', key },
        cn(
          'flex min-h-16 w-full items-center gap-2 px-3.5 py-2',
          canPlan && PRESS,
          (refusal?.box === 'sector' || refusal?.box === 'direction') && REFUSED,
        ),
        <>
          <span className="min-w-0 flex-1">
            {sectorWords !== null && (
              <span
                className={cn('block break-words text-[13.5px] font-semibold leading-5', QUIET)}
              >
                {sectorWords}
              </span>
            )}
            <span
              data-touch-line="true"
              className={cn(
                'block break-words text-[18px] font-black leading-7',
                row.direction === null
                  ? canPlan
                    ? 'text-brand-700 dark:text-brand-200'
                    : QUIET
                  : 'text-slate-900 dark:text-white',
              )}
            >
              {lineWords}
            </span>
            {kept === 'notALine' && (
              <span
                data-touch-not-a-line="true"
                className="block text-[13px] font-semibold leading-5 text-amber-800 dark:text-amber-200"
              >
                {t('atm.crew.line.notALine', { name: row.direction ?? '' })}
              </span>
            )}
          </span>
          {canPlan && <ChevronIcon className={cn('h-5 w-5 shrink-0', QUIET)} />}
        </>,
        { 'data-touch-open': 'line' },
      )}

      <div className="grid grid-cols-2 border-y border-slate-200 dark:border-slate-700">
        {part(
          t('atm.crew.columns.time'),
          row.plannedTime,
          { kind: 'time', key },
          cn('flex min-h-[50px] items-center gap-2 px-3.5', canPlan && PRESS),
          <>
            <BoardIcon
              d={PLAN_ICON.clock}
              className="h-5 w-5 shrink-0 text-cyan-700 dark:text-cyan-300"
            />
            {row.plannedTime === null ? (
              <span className={cn('min-w-0 flex-1 text-[15px] font-semibold', QUIET)}>
                {canPlan ? t('atm.crew.columns.time') : '—'}
              </span>
            ) : (
              <span
                className={cn(
                  NUM,
                  'min-w-0 flex-1 text-[17px] font-bold text-slate-900 dark:text-white',
                )}
              >
                <bdi dir="ltr">{row.plannedTime}</bdi>
              </span>
            )}
            {canPlan && <ChevronIcon className={cn('h-4 w-4 shrink-0', QUIET)} />}
          </>,
          { 'data-touch-open': 'time' },
        )}
        {part(
          t('atm.crew.columns.type'),
          typeWords,
          { kind: 'type', key },
          cn(
            'flex min-h-[50px] items-center gap-2 border-s border-slate-200 px-3.5 dark:border-slate-700',
            canPlan && PRESS,
            refusal?.box === 'type' && REFUSED,
          ),
          <>
            {type !== undefined && <ShiftTypeDot colour={type.colour} />}
            <span
              className={cn(
                'min-w-0 flex-1 break-words text-[15px] leading-5',
                type === undefined
                  ? cn('font-semibold', QUIET)
                  : 'font-bold text-slate-900 dark:text-white',
              )}
            >
              {typeWords ?? (canPlan ? t('atm.crew.columns.type') : '—')}
            </span>
            {canPlan && <ChevronIcon className={cn('h-4 w-4 shrink-0', QUIET)} />}
          </>,
          { 'data-touch-open': 'type' },
        )}
      </div>

      <div className="grid gap-2 p-3">{CREW_SLOTS.map(seat)}</div>
    </article>
  );
};
