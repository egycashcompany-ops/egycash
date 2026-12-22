// «القطاع» on a row of «لوحة تشغيلة الصراف الآلي» (docs/12-planning/atm-crew-board.md §10.8, A1). The
// owner: «قبل الاتجاه هيكون فيه القطاع» — the column before «الاتجاه», its list the branch's own sectors
// of «القطاعات والخطوط» (docs/12-planning/atm-crew-lists.md §6.2).
//
// A thin box in the row's boxes' look (`CELL_BOX`, the type's box), opening the CIT board's floating
// list (`FloatingPanel`): the sectors this board offers in their order, then «بدون قطاع». A sector the
// row already holds that was stopped since — or moved to another branch — stays on it, named «…
// (موقوف)» and marked; it is never offered to a row that does not hold it (the save refuses it).
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { type AtmCrewSectorDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { cn } from '../../../../shared/lib/cn';
import {
  CELL_BOX,
  FloatingPanel,
  REFUSED_BOX,
} from '../../../operations/components/CrewPlanControls';

/** A value the box keeps but the list no longer offers — the type box's amber. */
export const KEPT_BOX =
  '[&&]:border-amber-400 [&&]:text-amber-800 dark:[&&]:border-amber-500/70 dark:[&&]:text-amber-200';

export const OPTION =
  'flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-start text-[13px] font-bold text-slate-800 transition hover:bg-brand-500/10 focus:outline-none focus-visible:bg-brand-500/15 dark:text-slate-100';

/** A sector's name in the reader's language: the Arabic, or the English one when it has one. */
export const sectorName = (sector: AtmCrewSectorDto, locale: Locale): string =>
  locale === 'en' && sector.nameEn !== null ? sector.nameEn : sector.name;

/** What a row's «القطاع» list offers: the active sectors, and the one it holds if archived since. */
export const sectorChoices = (
  sectors: readonly AtmCrewSectorDto[],
  current: string | null,
): AtmCrewSectorDto[] => sectors.filter((sector) => sector.isActive || sector.id === current);

/** The arrows walk the list's buttons, wrapping at either end. */
export const walk = (event: KeyboardEvent<HTMLElement>): void => {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  event.preventDefault();
  const list = Array.from(
    event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not([disabled])'),
  );
  const at = list.indexOf(document.activeElement as HTMLButtonElement);
  // From a search box over the list, up goes to its last.
  const next = event.key === 'ArrowDown' ? at + 1 : at === -1 ? -1 : at - 1;
  list[(next + list.length) % list.length]?.focus();
};

/** The arrow at a box's end, as the sector's and the line's boxes draw it. */
export const PickerChevron = (): JSX.Element => (
  <svg
    viewBox="0 0 24 24"
    aria-hidden
    className="pointer-events-none absolute end-1.5 top-2 h-4 w-4 text-slate-400"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
  >
    <path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const SectorPicker = ({
  rowKey,
  value,
  sectors,
  locale,
  disabled,
  refused,
  onChange,
}: {
  rowKey: string;
  /** The row's sector, by id, or null. */
  value: string | null;
  /** Every sector the board knows, stopped ones included — so a row's stopped sector is still named. */
  sectors: readonly AtmCrewSectorDto[];
  locale: Locale;
  disabled: boolean;
  /** The last save refused this row's sector (stopped on another desk since it was picked). */
  refused?: string | null;
  onChange: (next: string | null) => void;
}): JSX.Element => {
  const t = useT();
  const anchor = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return undefined;
    const frame = requestAnimationFrame(() => {
      const panel = document.querySelector<HTMLElement>(`[data-sector-list="${rowKey}"]`);
      (
        panel?.querySelector<HTMLButtonElement>('[aria-selected=true]') ??
        panel?.querySelector<HTMLButtonElement>('button')
      )?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [open, rowKey]);
  const choices = sectorChoices(sectors, value);
  const current = value === null ? undefined : sectors.find((sector) => sector.id === value);
  const archived = current !== undefined && !current.isActive;
  const named = (sector: AtmCrewSectorDto): string =>
    sector.isActive
      ? sectorName(sector, locale)
      : t('atm.crew.sector.archived', { name: sectorName(sector, locale) });
  const name =
    value === null ? t('atm.crew.sector.choose') : current === undefined ? '…' : named(current);
  const pick = (next: string | null): void => {
    setOpen(false);
    anchor.current?.querySelector('button')?.focus({ preventScroll: true });
    if (next !== value) onChange(next);
  };
  return (
    <div ref={anchor} className="relative w-full" data-sector-picker={rowKey}>
      <button
        type="button"
        data-cell-control="sector"
        data-cell-box="true"
        data-sector-archived={archived ? 'true' : undefined}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-invalid={refused != null ? true : undefined}
        aria-label={`${t('atm.crew.columns.sector')}: ${name}`}
        title={refused ?? name}
        disabled={disabled}
        onClick={() => setOpen((now) => !now)}
        className={cn(
          CELL_BOX,
          'flex items-center pe-6 text-start transition hover:border-brand-400',
          archived && KEPT_BOX,
          refused != null && REFUSED_BOX,
        )}
      >
        <span
          className={cn(
            "min-w-0 flex-1 truncate [font-family:'Cairo',ui-sans-serif,sans-serif]",
            value === null && 'font-semibold text-slate-400 dark:text-slate-500',
          )}
        >
          {name}
        </span>
      </button>
      <PickerChevron />
      <FloatingPanel
        anchor={anchor}
        open={open}
        onClose={() => setOpen(false)}
        width={240}
        role="listbox"
        aria-label={t('atm.crew.columns.sector')}
        data-sector-list={rowKey}
        onKeyDown={walk}
      >
        {choices.length === 0 ? (
          <p className="px-2.5 py-2 text-[12.5px] font-semibold text-slate-500 dark:text-slate-400">
            {t('atm.crew.sector.empty')}
          </p>
        ) : (
          choices.map((sector) => (
            <button
              key={sector.id}
              type="button"
              role="option"
              data-sector-option={sector.id}
              aria-selected={sector.id === value}
              onClick={() => pick(sector.id)}
              className={cn(OPTION, sector.id === value && 'bg-slate-100 dark:bg-slate-800/80')}
            >
              <span className="min-w-0 flex-1 truncate">{named(sector)}</span>
            </button>
          ))
        )}
        <button
          type="button"
          role="option"
          data-sector-option="none"
          aria-selected={value === null}
          onClick={() => pick(null)}
          className={cn(
            OPTION,
            'mt-1 justify-center border-t border-slate-100 text-[12.5px] text-slate-500 dark:border-slate-800 dark:text-slate-400',
          )}
        >
          {t('atm.crew.sector.none')}
        </button>
      </FloatingPanel>
    </div>
  );
};
