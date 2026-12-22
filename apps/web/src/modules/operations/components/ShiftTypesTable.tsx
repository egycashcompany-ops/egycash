// The table of a list of types — a name in its colour, dragged into the order the board lists it in,
// stopped and started from the row in one click (Round 20, «انا عاوز النوع يكون بيضاف من البيانات
// المرجعيه»). «أنواع التشغيل» of «البيانات المرجعية» draws the cash-transfer types with it, and «القطاعات
// والخطوط» of the ATM crew its own types: two lists, one table.
import { type OperationsShiftTypeDto } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { errorMessage } from '../../../shared/lib/errors';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { EmptyState } from '../../../shared/ui/states/EmptyState';
import { toast } from '../../../shared/ui/toast/toast-store';
import { useAppSelector } from '../../../store';
import { stepInOrder } from '../lib/catalog-order';
import { ActiveBadge, DragGrip, ListRowActions, useDragOrder } from './catalog-list';
import { ShiftTypeTag } from './shift-type-look';

/** One row's stop or start, as either list's update hook takes it. */
interface ToggleMutation {
  isPending: boolean;
  mutate: (
    change: { id: string; body: { isActive: boolean; version: number } },
    options: { onSuccess: () => void; onError: (failure: Error) => void },
  ) => void;
}

export const ShiftTypesTable = ({
  types,
  loading,
  error,
  onRetry,
  mayManage,
  order,
  update,
  onEdit,
}: {
  /** The whole list in its order, stopped types included — it is dragged, so it has no pages. */
  types: readonly OperationsShiftTypeDto[];
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  /** Without it the same rows, with no grip, pen, stop or arrow. */
  mayManage: boolean;
  order: Parameters<typeof useDragOrder>[1];
  update: ToggleMutation;
  onEdit: (type: OperationsShiftTypeDto) => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state) => state.locale.locale);
  const drag = useDragOrder(types, order, t('operations.catalogs.shiftType.orderSaved'));

  /** Stop or start in one click — the server keeps the type on every row that holds it. */
  const toggle = (type: OperationsShiftTypeDto): void =>
    update.mutate(
      { id: type.id, body: { isActive: !type.isActive, version: type.version } },
      {
        onSuccess: () =>
          toast.success(
            t(
              type.isActive
                ? 'operations.catalogs.shiftType.archived'
                : 'operations.catalogs.shiftType.restored',
            ),
          ),
        onError: (failure) => toast.error(errorMessage(failure, locale)),
      },
    );

  const columns: Column<OperationsShiftTypeDto>[] = [
    ...(mayManage
      ? [
          {
            key: 'drag',
            header: '',
            render: (row: OperationsShiftTypeDto) => (
              <DragGrip id={row.id} title={t('operations.catalogs.shiftType.dragToOrder')} />
            ),
          } satisfies Column<OperationsShiftTypeDto>,
        ]
      : []),
    {
      // The type as the board draws it — its name in its colour.
      key: 'name',
      header: t('operations.catalogs.shiftType.name'),
      render: (row) => (
        <span data-shift-type-name={row.id}>
          <ShiftTypeTag type={row} locale="ar" size="md" />
        </span>
      ),
    },
    {
      key: 'nameEn',
      header: t('operations.catalogs.shiftType.nameEn'),
      render: (row) => (row.nameEn === null ? '—' : <bdi dir="ltr">{row.nameEn}</bdi>),
    },
    {
      key: 'colour',
      header: t('operations.catalogs.shiftType.colour'),
      // Round 34 C — a type may have no colour: said in words, never a raw key.
      render: (row) =>
        row.colour === null ? (
          <span data-shift-type-colour="none" className="text-slate-500 dark:text-slate-400">
            {t('operations.catalogs.shiftType.noColour')}
          </span>
        ) : (
          t(`operations.catalogs.shiftType.colours.${row.colour}`)
        ),
    },
    {
      key: 'status',
      header: t('operations.common.status'),
      render: (row) => <ActiveBadge active={row.isActive} />,
    },
    {
      key: 'actions',
      header: '',
      align: 'end',
      render: (row) => (
        <ListRowActions
          data-shift-type-actions={row.id}
          {...(mayManage
            ? {
                edit: { label: t('common.edit'), onEdit: () => onEdit(row) },
                toggle: {
                  active: row.isActive,
                  label: t(
                    row.isActive
                      ? 'operations.catalogs.shiftType.archive'
                      : 'operations.catalogs.shiftType.restore',
                  ),
                  disabled: update.isPending,
                  onToggle: () => toggle(row),
                  mark: 'data-shift-type-toggle' as const,
                },
                order: {
                  at: drag.ids.indexOf(row.id),
                  count: drag.ids.length,
                  up: t('operations.catalogs.shiftType.moveUp'),
                  down: t('operations.catalogs.shiftType.moveDown'),
                  onStep: (by: -1 | 1) => drag.save(stepInOrder(drag.ids, row.id, by)),
                },
              }
            : {})}
        />
      ),
    },
  ];

  return (
    <DataTable
      columns={columns}
      rows={drag.rows}
      rowKey={(row) => row.id}
      loading={loading}
      error={error}
      onRetry={onRetry}
      empty={<EmptyState title={t('operations.catalogs.shiftType.empty')} />}
      rowClassName={(row) => drag.rowClassName(row) ?? (row.isActive ? undefined : 'opacity-60')}
      rowProps={(row) => (mayManage ? drag.rowProps(row) : undefined)}
      embedded
      stickyHead
      minColumnWidth={6}
    />
  );
};
