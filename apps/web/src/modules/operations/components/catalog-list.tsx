// What a list of reference data dragged into order is drawn with: the frame and the table's look, the
// state badge, the drag itself, and a row's own buttons. «البيانات المرجعية» (CatalogsPage) drew them
// for its dragged lists; «القطاعات والخطوط» of the ATM crew (atm/pages/AtmCrewListsPage) is the second
// screen of the kind, so they live here, unchanged, for both.
import { useState, type HTMLAttributes, type ReactNode } from 'react';
import { useT } from '../../../platform/localization/useT';
import { cn } from '../../../shared/lib/cn';
import { errorMessage } from '../../../shared/lib/errors';
import { Badge } from '../../../shared/ui/Badge';
import { BOARD_TABLE_FILL } from '../../../shared/ui/board-scroll';
import { ChevronIcon, GripIcon, PauseIcon, PlayIcon } from '../../../shared/ui/icons';
import { toast } from '../../../shared/ui/toast/toast-store';
import { useAppSelector } from '../../../store';
import { ACTION_GROUP, actionTone } from '../../fleet/components/row-actions-look';
import { SquarePenIcon } from '../../fleet/components/row-action-icons';
import { inPendingOrder, moveInOrder } from '../lib/catalog-order';
import { BOARD_TABLE_LOOK } from './ShipmentsBoard';

/**
 * The frame the table and its pager sit in — the boards' surface. The table inside it is the
 * boards' table (`BOARD_TABLE_LOOK`), its own wrapper drawing no second frame: `embedded` drops its
 * border, and the doubled `&&` outranks the look's rounded corners, which on a scrolling wrapper
 * would clip the last row's corners above the pager.
 */
export const CATALOG_FRAME =
  'flex min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#111827] lg:min-h-[14rem] lg:flex-1';
export const CATALOG_TABLE = cn(
  BOARD_TABLE_LOOK,
  BOARD_TABLE_FILL,
  '[&&>div]:!rounded-none',
  // A comfortable row: the rows are read one by one, not scanned fourteen columns wide.
  '[&_tbody_td]:!py-3 min-[1750px]:[&_tbody_td]:!py-3.5',
  // The names in Cairo. The boards' cells set their words in the figures' monospace stack, whose
  // wide space pulls «فرع المعادي - شارع 9» apart word by word — right for a van code, wrong for a
  // list read by its names. The codes and numbers keep the figure face (`Figure`).
  "[&&_td]:[font-family:'Cairo',ui-sans-serif,sans-serif]",
);

/** The boards' status badge: the small one, its dot, «مُفعَّل» green or «غير مُفعَّل» grey. */
export const ActiveBadge = ({ active }: { active: boolean }): JSX.Element => {
  const t = useT();
  return (
    <span data-catalog-status={active ? 'active' : 'inactive'}>
      <Badge tone={active ? 'success' : 'neutral'} size="sm">
        <span
          className={cn('h-1.5 w-1.5 rounded-full', active ? 'bg-emerald-500' : 'bg-slate-400')}
        />
        {t(active ? 'operations.common.active' : 'operations.common.inactive')}
      </Badge>
    </span>
  );
};

/**
 * A catalog DRAGGED INTO ORDER — Fleet's catalogs page, step for step: the currencies (Round 8) and
 * «أنواع التشغيل» (Round 20) alike. The order just dropped is shown at once while the save and the
 * refetch land; a refused save puts the rows back and SAYS so (a row that silently snaps back reads
 * as a screen that will not let you move it); only THIS drop's order is let go of once the fresh
 * list is in — a second drop made while the first was saving keeps showing until its own lands.
 */
export const useDragOrder = <T extends { id: string }>(
  items: readonly T[],
  order: {
    mutate: (
      body: { ids: string[] },
      options: { onSuccess: () => void; onError: (failure: Error) => void; onSettled: () => void },
    ) => void;
  },
  savedMessage: string,
) => {
  const locale = useAppSelector((state) => state.locale.locale);
  const [pending, setPending] = useState<string[] | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const rows = inPendingOrder(items, pending);
  const ids = rows.map((row) => row.id);

  const save = (next: string[] | null): void => {
    if (next === null) return;
    setPending(next);
    order.mutate(
      { ids: next },
      {
        onSuccess: () => toast.success(savedMessage),
        onError: (failure) => toast.error(errorMessage(failure, locale)),
        onSettled: () => setPending((current) => (current === next ? null : current)),
      },
    );
  };

  const rowClassName = (row: T): string | undefined =>
    dragging === row.id
      ? 'opacity-40'
      : over === row.id && dragging !== null
        ? 'bg-brand-50 outline outline-2 -outline-offset-2 outline-brand-400 dark:bg-brand-950/40'
        : undefined;

  const rowProps = (row: T): HTMLAttributes<HTMLElement> => ({
    draggable: true,
    onDragStart: (e) => {
      e.dataTransfer.setData('text/plain', row.id);
      e.dataTransfer.effectAllowed = 'move';
      setDragging(row.id);
    },
    onDragEnd: () => {
      setDragging(null);
      setOver(null);
    },
    onDragOver: (e) => {
      // A row of another list on the screen is not this one's to take: no drop, and the cursor says so.
      if (dragging === null) return;
      e.preventDefault();
      setOver(row.id);
    },
    onDrop: (e) => {
      e.preventDefault();
      const id = e.dataTransfer.getData('text/plain');
      setDragging(null);
      setOver(null);
      if (id !== '') save(moveInOrder(ids, id, row.id));
    },
  });

  return { rows, ids, save, rowClassName, rowProps };
};

/** The grip a row is dragged by — the whole row drags; the grip says so. */
export const DragGrip = ({ id, title }: { id: string; title: string }): JSX.Element => (
  <span
    data-drag-handle={id}
    title={title}
    className="inline-flex cursor-grab rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 active:cursor-grabbing dark:hover:bg-slate-800 dark:hover:text-slate-200"
  >
    <GripIcon className="h-4 w-4" />
  </span>
);

/** The line over a dragged list that says what its order is for. */
export const OrderHintBar = ({
  children,
  ...marks
}: { children: ReactNode } & Record<`data-${string}`, string>): JSX.Element => (
  <div
    className="flex shrink-0 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-[#111827]"
    {...marks}
  >
    <GripIcon className="h-4 w-4 shrink-0 text-slate-400" />
    {children}
  </div>
);

/**
 * A dragged row's own buttons, in the boards' action box: the pen, then stop / start, then the two
 * arrows — how a keyboard, or a hand that cannot drag, moves a row. A button left out is not drawn.
 */
export const ListRowActions = ({
  edit,
  toggle,
  order,
  ...marks
}: {
  edit?: { label: string; onEdit: () => void } | undefined;
  toggle?:
    | {
        active: boolean;
        label: string;
        disabled: boolean;
        onToggle: () => void;
        /** The button's own mark, `data-…-toggle`: 'archive' while on, 'restore' while stopped. */
        mark: `data-${string}`;
      }
    | undefined;
  order?:
    | { at: number; count: number; up: string; down: string; onStep: (by: -1 | 1) => void }
    | undefined;
} & Record<`data-${string}`, string>): JSX.Element => (
  <div className={ACTION_GROUP} {...marks}>
    {edit !== undefined && (
      <button
        type="button"
        className={actionTone('edit')}
        aria-label={edit.label}
        title={edit.label}
        onClick={edit.onEdit}
      >
        <SquarePenIcon className="h-4 w-4" />
      </button>
    )}
    {toggle !== undefined && (
      <button
        type="button"
        className={actionTone('status')}
        {...{ [toggle.mark]: toggle.active ? 'archive' : 'restore' }}
        aria-label={toggle.label}
        title={toggle.label}
        disabled={toggle.disabled}
        onClick={toggle.onToggle}
      >
        {toggle.active ? <PauseIcon className="h-4 w-4" /> : <PlayIcon className="h-4 w-4" />}
      </button>
    )}
    {order !== undefined && (
      <>
        <button
          type="button"
          className={actionTone('move')}
          aria-label={order.up}
          title={order.up}
          disabled={order.at <= 0}
          onClick={() => order.onStep(-1)}
        >
          <ChevronIcon className="h-4 w-4 rotate-180" />
        </button>
        <button
          type="button"
          className={actionTone('move')}
          aria-label={order.down}
          title={order.down}
          disabled={order.at === order.count - 1}
          onClick={() => order.onStep(1)}
        >
          <ChevronIcon className="h-4 w-4" />
        </button>
      </>
    )}
  </div>
);
