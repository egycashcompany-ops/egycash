// «القطاعات والخطوط» — the ATM crew's own lists (docs/12-planning/atm-crew-lists.md §6.1). The owner,
// 2026-12-22: «عاوز بيدج اقدر اعدل او اضيف او الغى تفعيل قطاع او اتجاه او النوع / وعاوز اقدر اعمل قطاع
// واضيف جوا القطاع كذا خط عشان لما افتح ل ناس الفروع كل واحد وفرعه واللى يقدر يستخدمه اقدر اظبطها …
// دا كله خاص بتشغيلة الatm».
//
// Two tabs in the address (`?tab=types`), on the title's line as the ATM pages put them:
//   · «القطاعات والخطوط» — «الفرع», then a card per sector under its branch, its lines inside it. The
//     sectors no branch owns yet come first: every branch is offered them until each is given one;
//   · «الأنواع» — ATM's own «النوع», in the reference data's table and form.
//
// What the caller may change is the answer's to say (`canManage` a branch, `canManageCompany`), never
// the address's: a branch's manager sees no button outside it. `?branch=` is a view, and remembered.
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  type AtmCrewListsLineDto,
  type AtmCrewListsSectorDto,
  type AtmCrewTypeDto,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { cn } from '../../../shared/lib/cn';
import { errorMessage } from '../../../shared/lib/errors';
import { formatNumber, localized } from '../../../shared/lib/format';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { BOARD_FRAME, BOARD_LIST_FILL } from '../../../shared/ui/board-scroll';
import { Select } from '../../../shared/ui/form';
import { EmptyState } from '../../../shared/ui/states/EmptyState';
import { ErrorState } from '../../../shared/ui/states/ErrorState';
import { LoadingState } from '../../../shared/ui/states/LoadingState';
import { toast } from '../../../shared/ui/toast/toast-store';
import { useAppSelector } from '../../../store';
import { FILTER_ICON, FilterWithIcon } from '../../fleet/components/FilterWithIcon';
import { BoardIcon, PATH } from '../../fleet/components/FuelCardBoard';
import { ShiftTypeDialog } from '../../operations/components/CatalogDialogs';
import { CREW_PLAN_BAR, ViewOnlyMark } from '../../operations/components/CrewPlanFrame';
import { ShiftTypesTable } from '../../operations/components/ShiftTypesTable';
import {
  CATALOG_FRAME,
  CATALOG_TABLE,
  OrderHintBar,
  useDragOrder,
} from '../../operations/components/catalog-list';
import { ADD_BUTTON } from '../../operations/components/ShipmentsBoard';
import { stepInOrder } from '../../operations/lib/catalog-order';
import {
  useAtmCrewLists,
  useCreateAtmCrewType,
  useOrderAtmCrewSectors,
  useOrderAtmCrewTypes,
  useUpdateAtmCrewType,
} from '../api/crew-queries';
import { AddLinesDialog, LineDialog, SectorDialog } from '../components/crew-lists/CrewListDialogs';
import { SectorCard } from '../components/crew-lists/SectorCard';
import { sectorGroups, type SectorGroup } from '../lib/crew-lists';

const TABS = ['sectors', 'types'] as const;
/** The branch looked at is remembered; the tab is the address's. */
const REMEMBERED_FILTERS = ['branch'] as const;

const BRANCH_SELECT =
  '!ps-7 !border-slate-300 dark:!border-slate-700/80 !bg-slate-50 dark:!bg-[#080C14] !text-slate-900 dark:!text-slate-100';

/** One branch's sectors under its name, in their order — the arrows of a card move it among them. */
const BranchSectors = ({
  group,
  onEdit,
  onAddLines,
  onEditLine,
}: {
  group: SectorGroup;
  onEdit: (sector: AtmCrewListsSectorDto) => void;
  onAddLines: (sector: AtmCrewListsSectorDto) => void;
  onEditLine: (line: AtmCrewListsLineDto) => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state) => state.locale.locale);
  const order = useDragOrder(
    group.sectors,
    useOrderAtmCrewSectors((failure) => toast.error(errorMessage(failure, locale))),
    t('atm.crewLists.orderSaved'),
  );
  const lines = group.sectors.reduce((sum, sector) => sum + sector.lines.length, 0);
  return (
    <section className="flex flex-col gap-2" data-atm-sectors-of={group.branch?.id ?? 'none'}>
      <h2 className="flex flex-wrap items-baseline gap-x-3 px-1 text-sm font-black text-slate-800 dark:text-slate-100">
        {group.branch === null ? t('atm.crewLists.noBranch') : localized(group.branch.name, locale)}
        <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
          {t('atm.crewLists.counts', {
            sectors: formatNumber(group.sectors.length, locale),
            lines: formatNumber(lines, locale),
          })}
        </span>
      </h2>
      <div className="grid items-start gap-3 lg:grid-cols-2 2xl:grid-cols-3">
        {order.rows.map((sector, at) => (
          <SectorCard
            key={sector.id}
            sector={sector}
            canManage={group.canManage}
            place={{
              at,
              count: order.rows.length,
              onStep: (by) => order.save(stepInOrder(order.ids, sector.id, by)),
            }}
            onEdit={() => onEdit(sector)}
            onAddLines={() => onAddLines(sector)}
            onEditLine={onEditLine}
          />
        ))}
      </div>
    </section>
  );
};

export const AtmCrewListsPage = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state) => state.locale.locale);
  const [sp, setSp] = useSearchParams();
  const tab = sp.get('tab') === 'types' ? 'types' : 'sectors';
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS, '', tab);

  const query = useAtmCrewLists();
  const lists = query.data;
  const branches = lists?.branches ?? [];
  // A branch the answer does not offer — a stale link, another account's — is no filter.
  const branchId = branches.find((branch) => branch.id === sp.get('branch'))?.id ?? null;
  const groups = useMemo(
    () => (lists === undefined ? [] : sectorGroups(lists, branchId)),
    [lists, branchId],
  );
  const managed = branches.filter((branch) => branch.canManage);
  const shownBranch = branches.find((branch) => branch.id === branchId);
  const maySectors = shownBranch === undefined ? managed.length > 0 : shownBranch.canManage;
  const mayTypes = lists?.canManageCompany === true;
  const mayManage = tab === 'types' ? mayTypes : maySectors;

  const orderTypes = useOrderAtmCrewTypes();
  const createType = useCreateAtmCrewType();
  const updateType = useUpdateAtmCrewType();

  const [creating, setCreating] = useState(false);
  const [editingSector, setEditingSector] = useState<AtmCrewListsSectorDto | null>(null);
  const [addingTo, setAddingTo] = useState<AtmCrewListsSectorDto | null>(null);
  const [editingLine, setEditingLine] = useState<AtmCrewListsLineDto | null>(null);
  const [editingType, setEditingType] = useState<AtmCrewTypeDto | null>(null);

  const setParam = (key: string, value: string | null): void =>
    setSp((prev) => {
      const next = new URLSearchParams(prev);
      if (value === null) next.delete(key);
      else next.set(key, value);
      return next;
    });

  const tabs = (
    <div
      className="inline-flex max-w-full flex-wrap rounded-lg border border-slate-200 p-0.5 dark:border-slate-700"
      role="tablist"
      aria-label={t('atm.crewLists.title')}
    >
      {TABS.map((key) => (
        <button
          key={key}
          type="button"
          role="tab"
          aria-selected={tab === key}
          data-crew-lists-tab={key}
          onClick={() => setParam('tab', key === 'sectors' ? null : key)}
          className={cn(
            'rounded-md px-3 py-1 text-xs font-medium',
            tab === key
              ? 'bg-brand-600 text-white'
              : 'text-slate-500 hover:text-slate-700 dark:text-slate-400',
          )}
        >
          {t(`atm.crewLists.tab.${key}`)}
        </button>
      ))}
    </div>
  );

  const actions =
    lists === undefined ? undefined : mayManage ? (
      <button
        type="button"
        className={ADD_BUTTON}
        onClick={() => setCreating(true)}
        data-crew-lists-add={tab}
      >
        <BoardIcon d={[...PATH.plus]} className="h-3.5 w-3.5" width={2.5} />
        {t(tab === 'types' ? 'operations.catalogs.shiftType.add' : 'atm.crewLists.sector.add')}
      </button>
    ) : (
      <ViewOnlyMark why={t('atm.crewLists.viewOnly')} />
    );

  const sectorsPanel = (
    <>
      <div className={cn(CREW_PLAN_BAR, 'shrink-0')} data-crew-lists-bar="true">
        <FilterWithIcon
          icon={FILTER_ICON.branch}
          tone="text-violet-600 dark:text-violet-300"
          className="w-full shrink-0 sm:w-48"
        >
          <Select
            density="tight"
            data-crew-branch="true"
            aria-label={t('atm.crew.branch')}
            title={t('atm.crew.branch')}
            value={branchId ?? ''}
            disabled={branches.length < 2}
            onChange={(event) =>
              setParam('branch', event.target.value === '' ? null : event.target.value)
            }
            className={BRANCH_SELECT}
          >
            <option value="">{t('atm.crewLists.allBranches')}</option>
            {branches.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {localized(branch.name, locale)}
              </option>
            ))}
          </Select>
        </FilterWithIcon>
        <span className="min-w-0 text-[11px] font-semibold leading-4 text-slate-500 dark:text-slate-400">
          {t('atm.crewLists.rule')}
        </span>
      </div>
      <div className={cn(BOARD_LIST_FILL, 'flex flex-col gap-5')}>
        {groups.length === 0 ? (
          <EmptyState
            title={t('atm.crewLists.empty')}
            {...(maySectors ? { description: t('atm.crewLists.emptyHint') } : {})}
          />
        ) : (
          groups.map((group) => (
            <BranchSectors
              key={group.branch?.id ?? 'none'}
              group={group}
              onEdit={setEditingSector}
              onAddLines={setAddingTo}
              onEditLine={setEditingLine}
            />
          ))
        )}
      </div>
    </>
  );

  const typesPanel = (
    <>
      {mayTypes && (
        <OrderHintBar>
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            {t('operations.catalogs.shiftType.orderHint')}
          </p>
        </OrderHintBar>
      )}
      <div className={CATALOG_FRAME}>
        <div className={CATALOG_TABLE}>
          <ShiftTypesTable
            types={lists?.types ?? []}
            loading={false}
            error={null}
            onRetry={() => void query.refetch()}
            mayManage={mayTypes}
            order={orderTypes}
            update={updateType}
            onEdit={setEditingType}
          />
        </div>
      </div>
    </>
  );

  return (
    <PageContainer fullHeight>
      <div className={BOARD_FRAME} data-atm-crew-lists="true">
        <PageHeader title={t('atm.crewLists.title')} toolbar={tabs} actions={actions} />
        {query.isPending ? (
          <LoadingState />
        ) : lists === undefined ? (
          <ErrorState
            error={query.error}
            description={errorMessage(query.error, locale)}
            onRetry={() => void query.refetch()}
          />
        ) : tab === 'types' ? (
          typesPanel
        ) : (
          sectorsPanel
        )}
      </div>

      <SectorDialog
        open={editingSector !== null || (creating && tab === 'sectors')}
        sector={editingSector}
        branches={managed}
        defaultBranchId={
          managed.find((branch) => branch.id === branchId)?.id ??
          (managed.length === 1 ? (managed[0]?.id ?? null) : null)
        }
        onClose={() => {
          setEditingSector(null);
          setCreating(false);
        }}
      />
      <AddLinesDialog sector={addingTo} onClose={() => setAddingTo(null)} />
      <LineDialog line={editingLine} onClose={() => setEditingLine(null)} />
      <ShiftTypeDialog
        open={editingType !== null || (creating && tab === 'types')}
        shiftType={editingType}
        types={lists?.types ?? []}
        save={{ create: createType, update: updateType }}
        onClose={() => {
          setEditingType(null);
          setCreating(false);
        }}
      />
    </PageContainer>
  );
};
