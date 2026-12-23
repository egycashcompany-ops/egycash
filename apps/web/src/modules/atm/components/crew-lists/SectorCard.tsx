// One sector of «القطاعات والخطوط» with its lines inside it — the owner's «اقدر اعمل قطاع واضيف جوا
// القطاع كذا خط» (docs/12-planning/atm-crew-lists.md §6.1). The sector's name, state and buttons on the
// card's head; under it its lines in their order, dragged or stepped into place, each with its own pen
// and stop. Nothing is deleted: a stopped sector or line stays here, dimmed, to be started again.
import { type AtmCrewListsLineDto, type AtmCrewListsSectorDto } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { cn } from '../../../../shared/lib/cn';
import { errorMessage } from '../../../../shared/lib/errors';
import { formatNumber } from '../../../../shared/lib/format';
import { toast } from '../../../../shared/ui/toast/toast-store';
import { useAppSelector } from '../../../../store';
import { FILTER_ICON } from '../../../fleet/components/FilterWithIcon';
import { BoardIcon, PATH } from '../../../fleet/components/FuelCardBoard';
import {
  ActiveBadge,
  DragGrip,
  ListRowActions,
  useDragOrder,
} from '../../../operations/components/catalog-list';
import { BRAND_BUTTON } from '../../../operations/components/ShipmentsBoard';
import { stepInOrder } from '../../../operations/lib/catalog-order';
import {
  useOrderAtmCrewLines,
  useUpdateAtmCrewLine,
  useUpdateAtmCrewSector,
} from '../../api/crew-queries';

const CARD =
  'flex min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#111827]';
/**
 * The reference table's row lines, drawn between a card's lines. On a card too narrow for both, the
 * name keeps the line and the state and buttons go under it — by the card's width, not the window's.
 */
const LINE =
  'flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-slate-100 px-3 py-1.5 first:border-t-0 dark:border-slate-800';
const TAIL = 'ms-auto flex shrink-0 items-center gap-2';

export const SectorCard = ({
  sector,
  canManage,
  place,
  onEdit,
  onAddLines,
  onEditLine,
}: {
  sector: AtmCrewListsSectorDto;
  /** Without it the same card, with no button on it. */
  canManage: boolean;
  /** Its place among its branch's sectors, and the step of its two arrows. */
  place: { at: number; count: number; onStep: (by: -1 | 1) => void };
  onEdit: () => void;
  onAddLines: () => void;
  onEditLine: (line: AtmCrewListsLineDto) => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state) => state.locale.locale);
  // Said by the hooks, not by each press: a press's own callbacks go with the card.
  const refused = (failure: Error): void => {
    toast.error(errorMessage(failure, locale));
  };
  const updateSector = useUpdateAtmCrewSector(refused);
  const updateLine = useUpdateAtmCrewLine(refused);
  const drag = useDragOrder(
    sector.lines,
    useOrderAtmCrewLines(sector.id, refused),
    t('atm.crewLists.orderSaved'),
  );
  const loose = sector.branchId === null;

  /** Said once a stop or a start is in: what it means for the rows that hold the name. */
  const said = (active: boolean, name: string) => ({
    onSuccess: () =>
      toast.success(t(active ? 'atm.crewLists.stopped' : 'atm.crewLists.started', { name })),
  });
  const toggleLabel = (active: boolean): string =>
    t(active ? 'atm.crewLists.stop' : 'atm.crewLists.start');

  return (
    <section className={CARD} data-atm-sector={sector.id} aria-label={sector.name}>
      <header className="flex flex-wrap items-center gap-x-2 gap-y-1.5 bg-slate-50 px-3 py-2.5 dark:bg-[#0a1233]">
        <h3
          className={cn(
            'min-w-0 flex-1 basis-40 break-words text-sm font-black text-slate-800 dark:text-slate-100',
            !sector.isActive && 'opacity-60',
          )}
        >
          {sector.name}
        </h3>
        <span className={TAIL}>
          <span
            className="shrink-0 text-xs font-semibold text-slate-500 dark:text-slate-400"
            data-atm-sector-lines={sector.lines.length}
          >
            {t('atm.crewLists.lineCount', { count: formatNumber(sector.lines.length, locale) })}
          </span>
          <ActiveBadge active={sector.isActive} />
          {canManage && (
            <ListRowActions
              data-atm-sector-actions={sector.id}
              edit={{ label: t('atm.crewLists.sector.edit'), onEdit }}
              toggle={{
                active: sector.isActive,
                label: toggleLabel(sector.isActive),
                disabled: updateSector.isPending,
                onToggle: () =>
                  updateSector.mutate(
                    {
                      id: sector.id,
                      body: { isActive: !sector.isActive, version: sector.version },
                    },
                    said(sector.isActive, sector.name),
                  ),
                mark: 'data-atm-sector-toggle',
              }}
              order={{
                ...place,
                up: t('atm.crewLists.sector.earlier'),
                down: t('atm.crewLists.sector.later'),
              }}
            />
          )}
        </span>
      </header>

      {drag.rows.length > 0 && (
        <ol className="min-w-0 border-t border-slate-200 dark:border-slate-800">
          {drag.rows.map((line) => (
            <li
              key={line.id}
              data-atm-line={line.id}
              {...(canManage ? drag.rowProps(line) : {})}
              className={cn(LINE, drag.rowClassName(line))}
            >
              {canManage && <DragGrip id={line.id} title={t('atm.crewLists.dragToOrder')} />}
              <span
                className={cn(
                  'min-w-0 flex-1 basis-28 break-words text-[13px] font-bold text-slate-700 dark:text-slate-200',
                  !line.isActive && 'opacity-60',
                )}
              >
                {line.name}
              </span>
              <span className={TAIL}>
                {!line.isActive && <ActiveBadge active={false} />}
                {canManage && (
                  <ListRowActions
                    data-atm-line-actions={line.id}
                    edit={{ label: t('atm.crewLists.line.edit'), onEdit: () => onEditLine(line) }}
                    toggle={{
                      active: line.isActive,
                      label: toggleLabel(line.isActive),
                      disabled: updateLine.isPending,
                      onToggle: () =>
                        updateLine.mutate(
                          {
                            id: line.id,
                            body: { isActive: !line.isActive, version: line.version },
                          },
                          said(line.isActive, line.name),
                        ),
                      mark: 'data-atm-line-toggle',
                    }}
                    order={{
                      at: drag.ids.indexOf(line.id),
                      count: drag.ids.length,
                      up: t('atm.crewLists.line.up'),
                      down: t('atm.crewLists.line.down'),
                      onStep: (by) => drag.save(stepInOrder(drag.ids, line.id, by)),
                    }}
                  />
                )}
              </span>
            </li>
          ))}
        </ol>
      )}

      {(canManage || sector.lines.length === 0) && (
        <footer className="flex flex-wrap items-center gap-2 border-t border-slate-200 px-3 py-2.5 dark:border-slate-800">
          {canManage && (
            <button
              type="button"
              className={BRAND_BUTTON}
              onClick={loose ? onEdit : onAddLines}
              data-atm-sector-next={loose ? 'branch' : 'lines'}
            >
              <BoardIcon
                d={[...(loose ? FILTER_ICON.branch : PATH.plus)]}
                className="h-3.5 w-3.5"
                {...(loose ? {} : { width: 2.5 })}
              />
              {t(loose ? 'atm.crewLists.sector.setBranch' : 'atm.crewLists.lines.add')}
            </button>
          )}
          {sector.lines.length === 0 && (
            <p className="min-w-0 flex-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
              {t(loose ? 'atm.crewLists.sector.looseHint' : 'atm.crewLists.lines.empty')}
            </p>
          )}
        </footer>
      )}
    </section>
  );
};
