// «الاتجاه» on a row whose sector has lines (docs/12-planning/atm-crew-lists.md §6.2) — the owner:
// «كل شيت من دول فى الاتجاه اللى هوا الخط و اسم القطاع اللى يعتبر الفرع». The sector's box
// (`SectorPicker`) with a search over its list, as a sector can hold dozens of lines. A row with no
// sector yet gets every sector's lines under their names, and a pick sets the sector with the line.
//
// Nothing is typed here: a line is added on «القطاعات والخطوط». A direction the row was saved with that
// is stopped now, or was written before its sector had lines, stays on it, marked, until one is chosen.
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { type Locale } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { cn } from '../../../../shared/lib/cn';
import { SearchIcon } from '../../../../shared/ui/icons';
import {
  CELL_BOX,
  FloatingPanel,
  REFUSED_BOX,
} from '../../../operations/components/CrewPlanControls';
import { searchLines, type LineGroup } from '../../lib/atm-crew-lines';
import { KEPT_BOX, OPTION, PickerChevron, sectorName, walk } from './SectorPicker';

export const LinePicker = ({
  rowKey,
  value,
  groups,
  sectorId,
  held,
  kept,
  locale,
  disabled,
  refused,
  onChange,
}: {
  rowKey: string;
  /** The row's direction, or null. */
  value: string | null;
  /** What the list offers (`lineGroups`). */
  groups: readonly LineGroup[];
  /** The row's sector; none: the list is grouped by sector, and a pick sets it. */
  sectorId: string | null;
  /** The line the row holds (`heldLineId`), or null. */
  held: string | null;
  /** The held direction is none the list offers, and why (`keptDirection`). */
  kept: 'stopped' | 'notALine' | null;
  locale: Locale;
  disabled: boolean;
  /** The last save refused this row's direction. */
  refused?: string | null;
  /** The direction, and the sector the row has with it. */
  onChange: (next: { direction: string | null; sectorId: string | null }) => void;
}): JSX.Element => {
  const t = useT();
  const id = useId();
  const anchor = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  useEffect(() => {
    if (!open) return undefined;
    setText('');
    const frame = requestAnimationFrame(() => search.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [open]);

  const listed = searchLines(groups, text);
  const label = t('atm.crew.columns.direction');
  const name =
    value === null
      ? t('atm.crew.line.choose')
      : kept === 'stopped'
        ? t('atm.crew.sector.archived', { name: value })
        : value;
  const pick = (next: { direction: string | null; sectorId: string | null }): void => {
    setOpen(false);
    anchor.current?.querySelector('button')?.focus({ preventScroll: true });
    if (next.direction !== value || next.sectorId !== sectorId) onChange(next);
  };
  /** Enter in the search takes the first line it found. */
  const onSearchKey = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const group = listed[0];
    const line = group?.lines[0];
    if (text.trim() !== '' && group !== undefined && line !== undefined) {
      pick({ direction: line.name, sectorId: group.sector.id });
    }
  };

  return (
    <div ref={anchor} className="relative w-full" data-line-picker={rowKey}>
      <button
        type="button"
        data-cell-control="direction"
        data-cell-box="true"
        data-line-kept={kept ?? undefined}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-invalid={refused != null ? true : undefined}
        aria-label={`${label}: ${name}`}
        title={refused ?? (kept === 'notALine' ? t('atm.crew.line.notALine', { name }) : name)}
        disabled={disabled}
        onClick={() => setOpen((now) => !now)}
        className={cn(
          CELL_BOX,
          'flex items-center pe-6 text-start transition hover:border-brand-400',
          kept !== null && KEPT_BOX,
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
        width={260}
        // The list scrolls inside the panel, so the search never covers the line in focus.
        className="flex flex-col [&&]:overflow-hidden"
        data-line-list={rowKey}
        onKeyDown={walk}
      >
        <div className="relative mb-1 shrink-0">
          <SearchIcon className="pointer-events-none absolute start-2 top-2 h-4 w-4 text-slate-400" />
          <input
            ref={search}
            type="search"
            aria-label={t('atm.crew.line.search')}
            aria-controls={id}
            autoComplete="off"
            placeholder={t('atm.crew.line.search')}
            value={text}
            data-line-search="true"
            onChange={(event) => setText(event.target.value)}
            onKeyDown={onSearchKey}
            className={cn(CELL_BOX, 'ps-8')}
          />
        </div>
        <div id={id} role="listbox" aria-label={label} className="min-h-0 flex-1 overflow-y-auto">
          {listed.every((group) => group.lines.length === 0) && (
            <p className="px-2.5 py-2 text-[12.5px] font-semibold text-slate-500 dark:text-slate-400">
              {t(text.trim() === '' ? 'atm.crew.line.empty' : 'atm.crew.line.noMatch')}
            </p>
          )}
          {listed.map((group) => (
            <div
              key={group.sector.id}
              role="group"
              aria-label={sectorName(group.sector, locale)}
              data-line-group={group.sector.id}
            >
              {sectorId === null && (
                <p
                  aria-hidden
                  className="px-2.5 pb-0.5 pt-2 text-[11.5px] font-black text-slate-500 dark:text-slate-400"
                >
                  {sectorName(group.sector, locale)}
                </p>
              )}
              {group.lines.map((line) => (
                <button
                  key={line.id}
                  type="button"
                  role="option"
                  data-line-option={line.id}
                  aria-selected={line.id === held}
                  onClick={() => pick({ direction: line.name, sectorId: group.sector.id })}
                  className={cn(OPTION, line.id === held && 'bg-slate-100 dark:bg-slate-800/80')}
                >
                  <span className="min-w-0 flex-1 break-words">{line.name}</span>
                </button>
              ))}
            </div>
          ))}
          {value !== null && (
            <button
              type="button"
              role="option"
              data-line-option="none"
              aria-selected={false}
              onClick={() => pick({ direction: null, sectorId })}
              className={cn(
                OPTION,
                'mt-1 justify-center border-t border-slate-100 text-[12.5px] text-slate-500 dark:border-slate-800 dark:text-slate-400',
              )}
            >
              {t('operations.crewPlan.direction.clear')}
            </button>
          )}
        </div>
      </FloatingPanel>
    </div>
  );
};
