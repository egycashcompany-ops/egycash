// «حركة الأجهزة» — the equipment gate log (SEC-5, design §3.4, §5.4).
//
// «تحت الإصلاح» IS THE DEFAULT VIEW, and it is a FILTER rather than a state (§9 Q5): the
// movements that went out with `repair` as their reason and have not come back. The owner was
// offered a third direction and refused it, and this screen is where that pays off — a machine
// appears on this list the moment the guard logs it out and leaves the moment it is logged back,
// with nobody setting a status either time. There is no way for the list to be wrong.
//
// THE EXIT REASON IS CHOSEN, never typed (§3.4). One of the three values is what the report
// counts, and free text would make «تحت الإصلاح» a matter of how a guard happened to spell
// «إصلاح» that evening.
//
// «الأجهزة» IS NOT THE IT ASSET REGISTER (§0 non-goals). The name is free text because what goes
// through a gate is whatever a guard was handed — a counting machine, a contractor's ladder — and
// making it pick from a register would stop the log being written.
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  EQUIPMENT_EXIT_REASONS,
  type EquipmentExitReason,
  type Locale,
  type SecurityEquipmentMovementDto,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useCan } from '../../../platform/rbac/Can';
import { useAppSelector } from '../../../store';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { Pagination } from '../../../shared/ui/Pagination';
import { SearchInput } from '../../../shared/ui/SearchInput';
import { Checkbox, Field, Input, Select } from '../../../shared/ui/form';
import { toast } from '../../../shared/ui/toast/toast-store';
import { localized } from '../../../shared/lib/format';
import { evenGaps } from '../lib/register-columns';
import { securityDateTime } from '../lib/security-date';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import {
  useEquipmentMovements,
  useOpenEquipmentMovement,
  useReturnEquipmentMovement,
  useSecurityBranchOptions,
  useSecurityDepartmentOptions,
} from '../api/security-queries';

const REMEMBERED_FILTERS = ['view', 'branch', 'dept', 'q', 'size'] as const;

const DEFAULT_PAGE_SIZE = 25;
const DASH = '—';

/** The four ways this book is read — «تحت الإصلاح» first, because it is the question it answers. */
const VIEWS = ['repair', 'out', 'in', 'all'] as const;
type View = (typeof VIEWS)[number];
const isView = (value: string): value is View => (VIEWS as readonly string[]).includes(value);

export const SecurityEquipmentPage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);

  const raw = sp.get('view') ?? 'repair';
  const view: View = isView(raw) ? raw : 'repair';
  const search = sp.get('q') ?? '';
  const branchId = sp.get('branch') ?? '';
  const departmentId = sp.get('dept') ?? '';
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);
  const pageSize = Number(sp.get('size') ?? String(DEFAULT_PAGE_SIZE)) || DEFAULT_PAGE_SIZE;

  const mayWrite = can('equipmentMovement.create');
  const mayEdit = can('equipmentMovement.edit');

  const [form, setForm] = useState<{
    equipmentName: string;
    direction: 'in' | 'out';
    exitReason: EquipmentExitReason;
    reason: string;
    cardHeld: boolean;
  }>({
    equipmentName: '',
    direction: 'out',
    exitReason: 'repair',
    reason: '',
    cardHeld: false,
  });

  const branches = useSecurityBranchOptions();
  const departments = useSecurityDepartmentOptions();
  const open = useOpenEquipmentMovement();
  const back = useReturnEquipmentMovement();

  const list = useEquipmentMovements({
    page,
    pageSize,
    sortBy: 'movedAt',
    sortDir: 'desc',
    ...(search === '' ? {} : { search }),
    ...(branchId === '' ? {} : { branchId }),
    ...(departmentId === '' ? {} : { departmentId }),
    // The whole of §9 Q5's answer: still out, and out for repair.
    ...(view === 'repair' ? { out: true, exitReason: 'repair' as const } : {}),
    ...(view === 'out' ? { out: true } : {}),
    ...(view === 'in' ? { direction: 'in' as const } : {}),
  });

  const patch = (next: Record<string, string>): void => {
    const params = new URLSearchParams(sp);
    for (const [key, value] of Object.entries(next)) {
      if (value === '') params.delete(key);
      else params.set(key, value);
    }
    // Back to the first page when a FILTER changes — but NOT when the caller is changing the page
    // itself. Deleting it unconditionally set «التالي»'s page number and threw it away in the same
    // call, so the button did nothing at all (owner, 2026-12-30).
    if (!('page' in next)) params.delete('page');
    setSp(params, { replace: true });
  };

  const write = async (): Promise<void> => {
    if (form.equipmentName.trim() === '') return;
    try {
      await open.mutateAsync({
        equipmentName: form.equipmentName.trim(),
        direction: form.direction,
        cardHeld: form.cardHeld,
        // The reason list is the vocabulary of LEAVING, so it travels only on an exit — the server
        // refuses it on an arrival, and this is where that rule is kept rather than discovered.
        ...(form.direction === 'out' ? { exitReason: form.exitReason } : {}),
        ...(form.reason.trim() === '' ? {} : { reason: form.reason.trim() }),
        ...(branchId === '' ? {} : { branchId }),
        ...(departmentId === '' ? {} : { departmentId }),
      });
      setForm((prev) => ({ ...prev, equipmentName: '', reason: '', cardHeld: false }));
      toast.success(t('security.equipment.logged'));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('common.error'));
    }
  };

  const bringBack = async (row: SecurityEquipmentMovementDto): Promise<void> => {
    try {
      await back.mutateAsync({ id: row.id, body: { version: row.version } });
      toast.success(t('security.equipment.returned'));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('common.error'));
    }
  };

  const rows = list.data?.items ?? [];

  const columns: Column<SecurityEquipmentMovementDto>[] = [
    {
      key: 'serial',
      header: t('security.equipment.serial'),
      render: (row) => <span className="tabular-nums">{row.serial}</span>,
    },
    {
      key: 'equipmentName',
      header: t('security.equipment.item'),
      render: (row) => row.equipmentName,
    },
    {
      key: 'direction',
      header: t('security.equipment.direction'),
      render: (row) => t(`security.equipment.direction.${row.direction}`),
    },
    {
      key: 'movedAt',
      header: t('security.equipment.movedAt'),
      render: (row) => <span className="tabular-nums">{securityDateTime(row.movedAt)}</span>,
    },
    {
      key: 'returnedAt',
      header: t('security.equipment.returnedAt'),
      render: (row) =>
        row.direction !== 'out' ? (
          DASH
        ) : row.returnedAt === null ? (
          <span className="font-medium text-amber-700 dark:text-amber-400">
            {t('security.equipment.stillOut')}
          </span>
        ) : (
          <span className="tabular-nums">{securityDateTime(row.returnedAt)}</span>
        ),
    },
    {
      key: 'exitReason',
      header: t('security.equipment.exitReason'),
      render: (row) =>
        row.exitReason === null ? DASH : t(`security.equipment.reason.${row.exitReason}`),
    },
    {
      key: 'departmentName',
      header: t('security.equipment.department'),
      render: (row) => row.departmentName ?? DASH,
    },
    {
      key: 'authorizedByName',
      header: t('security.equipment.authorizedBy'),
      render: (row) => row.authorizedByName ?? DASH,
    },
    {
      key: 'authorizedByCode',
      header: t('security.equipment.authorizedByCode'),
      render: (row) =>
        row.authorizedByCode === null ? (
          DASH
        ) : (
          <span className="font-mono text-xs" dir="ltr">
            {row.authorizedByCode}
          </span>
        ),
    },
    {
      key: 'guardName',
      header: t('security.equipment.guard'),
      render: (row) => row.guardName ?? DASH,
    },
    {
      key: 'guardCode',
      header: t('security.equipment.guardCode'),
      render: (row) =>
        row.guardCode === null ? (
          DASH
        ) : (
          <span className="font-mono text-xs" dir="ltr">
            {row.guardCode}
          </span>
        ),
    },
    {
      key: 'actions',
      header: t('common.actions'),
      // At the far edge of the row, as in every security register — «دول لا فالشمال خالص زي
      // مكانو» (the owner, 2026-12-28).
      align: 'end',
      render: (row) =>
        row.direction === 'out' && row.returnedAt === null && mayEdit ? (
          <button
            type="button"
            data-bring-back={row.id}
            disabled={back.isPending}
            className="rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-50 disabled:opacity-50 dark:border-slate-600 dark:hover:bg-slate-800"
            onClick={() => void bringBack(row)}
          >
            {t('security.equipment.bringBack')}
          </button>
        ) : (
          DASH
        ),
    },
  ];

  return (
    <PageContainer>
      <PageHeader title={t('security.equipment.title')} />

      {mayWrite && (
        <section
          className="rounded-lg border border-slate-200 p-3 dark:border-slate-700"
          data-log-equipment
        >
          <h2 className="mb-2 text-sm font-semibold">{t('security.equipment.logOne')}</h2>
          <div className="grid gap-2 sm:grid-cols-5">
            <Field label={t('security.equipment.item')}>
              <Input
                data-equipment-name
                value={form.equipmentName}
                onChange={(event) =>
                  setForm((prev) => ({ ...prev, equipmentName: event.target.value }))
                }
              />
            </Field>
            <Field label={t('security.equipment.direction')}>
              <Select
                data-equipment-direction
                value={form.direction}
                onChange={(event) =>
                  setForm((prev) => ({
                    ...prev,
                    direction: event.target.value === 'in' ? 'in' : 'out',
                  }))
                }
              >
                <option value="out">{t('security.equipment.direction.out')}</option>
                <option value="in">{t('security.equipment.direction.in')}</option>
              </Select>
            </Field>
            {/* Only on an exit: the list is the vocabulary of leaving (§3.4). */}
            {form.direction === 'out' && (
              <Field label={t('security.equipment.exitReason')}>
                <Select
                  data-equipment-reason
                  value={form.exitReason}
                  onChange={(event) =>
                    setForm((prev) => ({
                      ...prev,
                      exitReason: event.target.value as EquipmentExitReason,
                    }))
                  }
                >
                  {EQUIPMENT_EXIT_REASONS.map((reason) => (
                    <option key={reason} value={reason}>
                      {t(`security.equipment.reason.${reason}`)}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <Field label={t('security.equipment.note')}>
              <Input
                data-equipment-note
                value={form.reason}
                onChange={(event) => setForm((prev) => ({ ...prev, reason: event.target.value }))}
              />
            </Field>
            <div className="flex items-end gap-2">
              <Checkbox
                label={t('security.equipment.cardHeld')}
                checked={form.cardHeld}
                onChange={(event) =>
                  setForm((prev) => ({ ...prev, cardHeld: event.target.checked }))
                }
              />
              <button
                type="button"
                data-log-movement
                disabled={open.isPending || form.equipmentName.trim() === ''}
                className="rounded bg-brand-600 px-3 py-1.5 text-sm text-white hover:bg-brand-700 disabled:opacity-50"
                onClick={() => void write()}
              >
                {t('security.equipment.log')}
              </button>
            </div>
          </div>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            {t('security.equipment.filtersApply')}
          </p>
        </section>
      )}

      <FilterBar>
        <Select
          data-view
          value={view}
          onChange={(event) => patch({ view: event.target.value })}
          aria-label={t('security.equipment.view')}
        >
          <option value="repair">{t('security.equipment.viewRepair')}</option>
          <option value="out">{t('security.equipment.viewOut')}</option>
          <option value="in">{t('security.equipment.viewIn')}</option>
          <option value="all">{t('security.equipment.viewAll')}</option>
        </Select>
        <SearchInput value={search} onChange={(value) => patch({ q: value })} />
        <Select
          value={branchId}
          onChange={(event) => patch({ branch: event.target.value })}
          aria-label={t('security.equipment.branch')}
        >
          <option value="">{t('security.equipment.allBranches')}</option>
          {(branches.data ?? []).map((option) => (
            <option key={option.id} value={option.id}>
              {localized(option.name, locale)}
            </option>
          ))}
        </Select>
        <Select
          value={departmentId}
          onChange={(event) => patch({ dept: event.target.value })}
          aria-label={t('security.equipment.department')}
        >
          <option value="">{t('security.equipment.allDepartments')}</option>
          {(departments.data ?? []).map((option) => (
            <option key={option.id} value={option.id}>
              {localized(option.name, locale)}
            </option>
          ))}
        </Select>
      </FilterBar>

      <DataTable
        rows={rows}
        /* The last column takes the width the others did not need, so the gap between every pair
           of columns is the same one — «اظبط المسافات», 2026-12-28. */
        columns={evenGaps(columns)}
        rowKey={(row) => row.id}
        loading={list.isLoading}
        error={list.error}
        empty={t('security.equipment.none')}
        /* Every cell on one line, each column as wide as what it holds — «كل حاجه تاخد
           مساحتها», 2026-12-13. The columns that hold a sentence say so for themselves. */
        nowrap
      />
      <Pagination
        meta={list.data?.meta ?? { page, pageSize, totalItems: 0, totalPages: 1 }}
        onPageChange={(next) => patch({ page: String(next) })}
        onPageSizeChange={(next) => patch({ size: String(next) })}
      />
    </PageContainer>
  );
};
