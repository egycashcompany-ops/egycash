// الإخطارات — two doors and the notices themselves.
//
// «عاوز يبقى زرارين: الاول ادوس عليه اختار النموذج واحط قيم افتراضيه … التانى ادوس عليه يجبلى
// اختار نموذج ايه عشان املى واطبع منه … وعاوز جدول بالحاجات دى فى نفس الشاشه». The set-up opens a
// form's defaults; «إخطار جديد» asks which form to fill; the table lists every saved notice by its
// car, number and date, with its two scans and its actions laid out as the vehicles screen's
// («الصور والاجراءات تكون نفس شاشه السيارات»).
//
// «✓» closes a notice, and only with the insurer's cheque in: «مقدرش اعمل صح لو مفيش صوره شيك … لو
// علامه صح يجيب تلقائى ان اختار صورة الشيك لو مدخلتش صوره الشيك يظهر عفوا يرجى رفع صورة الشيك».
import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { type FleetNoticeDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useCan } from '../../../platform/rbac/Can';
import { PageContainer } from '../../../platform/layout/PageContainer';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { Dialog } from '../../../shared/ui/Dialog';
import { Button } from '../../../shared/ui/Button';
import { BOARD_FRAME, BOARD_TABLE_FILL } from '../components/board-scroll';
import { FleetPager } from '../components/FleetPager';
import { EmptyState } from '../../../shared/ui/states/EmptyState';
import { toast } from '../../../shared/ui/toast/toast-store';
import { errorMessage } from '../../../shared/lib/errors';
import { latinNumber } from '../lib/fleet-figures';
import { cn } from '../../../shared/lib/cn';
import {
  CheckIcon,
  CogIcon,
  EyeIcon,
  PlusIcon,
  PrinterIcon,
  UploadIcon,
} from '../../../shared/ui/icons';
import { ACTION_GROUP, PRESSED, actionTone } from '../components/row-actions-look';
import { SquarePenIcon, Trash2Icon } from '../components/row-action-icons';
import {
  useDeleteNotice,
  useDeleteNoticeImage,
  useNotices,
  useNoticesSummary,
  useSetNoticeDone,
  useUploadNoticeImage,
} from '../api/fleet-queries';
import { NOTICE_TEMPLATES, noticeTemplate } from '../lib/notice-templates';
import { printNoticePages } from '../lib/notice-render';
import { NoticeSheet } from '../components/NoticeSheet';
import {
  NoticeImageCell,
  NoticeImagePreviewDialog,
  type NoticeImageTarget,
} from '../components/NoticeImageCell';
import { LICENSE_IMAGE_ACCEPT } from '../components/VehicleLicenseImage';
import { fetchNoticeImage } from '../api/fleet-api';
import { PhotoPickButton } from '../../../shared/ui/PhotoPick';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { MultiSelect } from '../../../shared/ui/MultiSelect';
import { Input } from '../../../shared/ui/form';
import { readList, writeList } from '../../../shared/lib/list-param';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { openDatePicker } from '../../../shared/lib/open-date-picker';
import { VehicleCodeFilter } from '../components/VehicleCodeFilter';
import { CatalogMultiSelect } from '../components/CatalogMultiSelect';
import { VehicleSetChip } from '../components/VehicleSetChip';
import { BranchFilterSelect } from '../../hr/recruitment/shared/BranchFilterSelect';
import { useFleetBranchFilter } from '../lib/use-reader-branches';
import {
  CLEAR_VEHICLE_SET,
  hasVehicleSet,
  useVehicleTypeOptions,
  vehicleSetReaders,
  vehicleSetQuery,
} from '../lib/vehicle-set-params';
import { VehicleHoverCode } from '../components/VehicleHoverCard';
import { DARK_FILTER_BAR, pickOne } from '../components/dark-filter-bar';
import { FILTER_ICON, FilterWithIcon } from '../components/FilterWithIcon';
import { BreakdownCard, FigureChip } from '../components/FleetFigures';
import { FIGURES_FONT, PATH } from '../components/FuelCardBoard';
import { monthCountOptions } from '../lib/licence-months';

/**
 * «فلاتر واحصائيات تكون زى شاشه السيارات»: the vehicles screen's bar and figures, over notices.
 * Remembered across visits like every Fleet list's — the vehicle set a dashboard link narrowed the
 * notices to («النوع» · «التشغيل» · «الفرع») included, so a remembered one is always on the bar.
 */
const REMEMBERED_FILTERS = [
  'vehicleCodes',
  'number',
  'from',
  'to',
  'templates',
  'status',
  'checkImage',
  'missing',
  'type',
  'operation',
  'branch',
] as const;

/** The vehicles table's look — «نفس شاشه السيارات». */
const NOTICE_TABLE = cn(
  '[&>div]:!rounded-2xl [&>div]:!border-slate-200 dark:[&>div]:!border-slate-800 [&>div]:!bg-white dark:[&>div]:!bg-[#111827]',
  '[&_thead_tr]:!bg-slate-100 dark:[&_thead_tr]:!bg-[#0c121e] [&_thead_th]:!text-slate-500 dark:[&_thead_th]:!text-slate-400',
  '[&_tbody_tr]:!border-slate-200 dark:[&_tbody_tr]:!border-slate-800 [&_tbody_td]:!text-slate-800 dark:[&_tbody_td]:!text-slate-200',
  '[&_th]:!text-[13px] [&_th]:!font-bold [&_td]:!py-2.5 [&_td]:whitespace-nowrap [&_td]:!text-sm [&_td]:!font-semibold',
  '[&_td_button]:!h-7 [&_td_button]:!w-7 [&_td_.gap-1]:!gap-0.5',
);

/** The figures' face — Azeret Mono, a plain zero; Arabic falls through to Cairo. */
const NUMBER_FONT = FIGURES_FONT;

/** `2026-10-05…` → `2026/10/05`, the way every Fleet table writes a day. */
const day = (iso: string | null): string =>
  iso === null ? '—' : iso.slice(0, 10).replace(/-/gu, '/');

const PAGE_SIZE = 25;

export const NoticesPage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const navigate = useNavigate();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZE);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);
  const vehicleCodes = readList(sp, 'vehicleCodes');
  const number = sp.get('number') ?? '';
  const from = sp.get('from') ?? '';
  const to = sp.get('to') ?? '';
  const templates = readList(sp, 'templates');
  const status = sp.get('status') ?? '';
  const checkImage = sp.get('checkImage') ?? '';
  // «ينقصها مرفق» — the notices missing ANY attachment: a licence image (the car's or the driver's,
  // each by its source rule) or «صورة الشيك» — the dashboard's «إخطارات مفتوحة ينقصها مرفق» rule,
  // so its «فتح» lists the notices that line counts (D10). Only `any` is a filter; anything else
  // in the address is none, rather than a request the server refuses.
  const missingAny = sp.get('missing') === 'any';
  // The cars a dashboard figure was counted over — «النوع» · «التشغيل» · «الفرع» — resolved by the
  // server against the registry (a notice follows its car's CURRENT branch; one with no car is in no
  // set), so the notices here are the ones the figure counted.
  // «الفرع» offers the reader's own branches only and is not drawn for one; a pick outside them
  // (a remembered filter, an old link) is dropped, so the board reads the reach (fleet A7).
  const branchFilter = useFleetBranchFilter(readList(sp, 'branch'), 'fleetNotice.view');
  const vehicleSet = {
    typeIds: readList(sp, 'type'),
    operationIds: readList(sp, 'operation'),
    branchIds: branchFilter.branchIds,
  };
  const narrowedToSet = hasVehicleSet(vehicleSet);
  // The types list and the operations catalog are their own endpoints' (TYPE_READERS /
  // OPERATION_READERS), not this screen's guard: never asked for without them.
  const sets = vehicleSetReaders(can);
  const typeOptions = useVehicleTypeOptions(narrowedToSet && sets.types);
  const patch = (updates: Record<string, string | null>): void => {
    const next = new URLSearchParams(sp);
    for (const [key, val] of Object.entries(updates)) {
      if (val === null || val === '') next.delete(key);
      else next.set(key, val);
    }
    setSp(next);
  };
  const filters = {
    vehicleCodes: vehicleCodes.length === 0 ? undefined : vehicleCodes.join(','),
    noticeNumber: number.trim() === '' ? undefined : number.trim(),
    from: from === '' ? undefined : from,
    to: to === '' ? undefined : to,
    templates: templates.length === 0 ? undefined : templates.join(','),
    status: status === '' ? undefined : status,
    checkImage: checkImage === '' ? undefined : checkImage,
    missing: missingAny ? ('any' as const) : undefined,
    // Only the lists that hold something: an un-narrowed screen asks exactly what it asked before.
    ...vehicleSetQuery(vehicleSet),
  };
  const filterKey = JSON.stringify(filters);
  // A narrower list starts again on its first page.
  useEffect(() => setPage(1), [filterKey]);
  const hasFilters = Object.values(filters).some((value) => value !== undefined);
  const { data, isLoading, isError, error, refetch, dataUpdatedAt } = useNotices({
    page,
    pageSize,
    ...filters,
  });
  const summary = useNoticesSummary(filters);
  const [statsOpen, setStatsOpen] = useState(false);
  const templateOptions = NOTICE_TEMPLATES.map((form) => ({
    value: form.key,
    label: form.insurer,
  }));
  const one = (value: string): string[] => (value === '' ? [] : [value]);
  const stateOptions = [
    { value: 'has', label: t('fleet.notices.imageHas') },
    { value: 'missing', label: t('fleet.notices.imageMissing') },
  ];
  const rows = data?.items ?? [];

  const [choosing, setChoosing] = useState(false);
  const [sheet, setSheet] = useState<{ row: FleetNoticeDto; print: boolean } | null>(null);
  const [image, setImage] = useState<NoticeImageTarget | null>(null);
  const [deleting, setDeleting] = useState<FleetNoticeDto | null>(null);
  const [reopening, setReopening] = useState<FleetNoticeDto | null>(null);

  const remove = useDeleteNotice();
  const setDone = useSetNoticeDone();
  const upload = useUploadNoticeImage();
  const mayEdit = can('fleetNotice.edit');

  // ── «✓» and the cheque ────────────────────────────────────────────────────────────────────
  // A notice with no cheque asks for one the moment «✓» is pressed: the file dialog opens, and
  // closing it with nothing chosen says why the notice did not close.
  const chequeInput = useRef<HTMLInputElement>(null);
  const closing = useRef<FleetNoticeDto | null>(null);
  const refusal = t('fleet.notices.checkRequired');
  useEffect(() => {
    const input = chequeInput.current;
    if (input === null) return undefined;
    const cancelled = (): void => {
      if (closing.current === null) return;
      closing.current = null;
      toast.error(refusal);
    };
    input.addEventListener('cancel', cancelled);
    return () => input.removeEventListener('cancel', cancelled);
  }, [refusal]);

  const close = async (row: FleetNoticeDto): Promise<void> => {
    try {
      await setDone.mutateAsync({ id: row.id, body: { done: true, version: row.version } });
      toast.success(t('fleet.notices.closedToast'));
    } catch (failure) {
      toast.error(errorMessage(failure, locale));
    }
  };

  const tick = (row: FleetNoticeDto): void => {
    if (row.completedAt !== null) {
      setReopening(row);
      return;
    }
    if (row.checkImage !== null) {
      void close(row);
      return;
    }
    closing.current = row;
    chequeInput.current?.click();
  };

  const chequePicked = async (file: File | undefined): Promise<void> => {
    const row = closing.current;
    closing.current = null;
    if (row === null) return;
    if (file === undefined) {
      toast.error(refusal);
      return;
    }
    try {
      const withCheque = await upload.mutateAsync({ id: row.id, kind: 'check', file });
      await close(withCheque);
    } catch (failure) {
      toast.error(errorMessage(failure, locale));
    }
  };

  const reopen = async (): Promise<void> => {
    if (reopening === null) return;
    try {
      await setDone.mutateAsync({
        id: reopening.id,
        body: { done: false, version: reopening.version },
      });
      toast.success(t('fleet.notices.reopenedToast'));
      setReopening(null);
    } catch (failure) {
      toast.error(errorMessage(failure, locale));
    }
  };

  const confirmDelete = async (): Promise<void> => {
    if (deleting === null) return;
    try {
      await remove.mutateAsync(deleting.id);
      toast.success(t('fleet.notices.deletedToast'));
      setDeleting(null);
    } catch (failure) {
      toast.error(errorMessage(failure, locale));
    }
  };

  const edit = (row: FleetNoticeDto): void =>
    navigate(`/fleet/notices/${row.template}?id=${row.id}`);

  const columns: Column<FleetNoticeDto>[] = [
    {
      key: 'code',
      header: t('fleet.notices.columns.code'),
      // The code carries the car card — the car the notice is about; none without a registry car.
      render: (row) => (
        <VehicleHoverCode
          vehicleId={row.vehicleId}
          code={row.vehicleCode}
          className={cn('font-bold', NUMBER_FONT)}
          dir="ltr"
        >
          {row.vehicleCode ?? '—'}
        </VehicleHoverCode>
      ),
    },
    {
      key: 'number',
      header: t('fleet.notices.columns.number'),
      render: (row) => (
        <span className={NUMBER_FONT} dir="ltr">
          {row.noticeNumber ?? '—'}
        </span>
      ),
    },
    {
      key: 'date',
      header: t('fleet.notices.columns.date'),
      render: (row) => (
        <span className={NUMBER_FONT} dir="ltr">
          {day(row.noticeDate)}
        </span>
      ),
    },
    {
      key: 'template',
      header: t('fleet.notices.columns.template'),
      render: (row) => noticeTemplate(row.template)?.insurer ?? row.template,
    },
    {
      key: 'checkImage',
      header: t('fleet.notices.columns.checkImage'),
      align: 'center',
      render: (row) => <NoticeImageCell row={row} kind="check" onPreview={setImage} />,
    },
    {
      key: 'actions',
      header: t('fleet.notices.columns.actions'),
      align: 'center',
      render: (row) => {
        const done = row.completedAt !== null;
        // «اعملى الالوان دى»: the owner's picture — the eye, the pen, then the licences and the
        // closing tick in their own calm colours, the printer and the bin (`row-actions-look`).
        return (
          <span className={ACTION_GROUP} data-row-actions="notice">
            <button
              type="button"
              className={actionTone('view')}
              aria-label={t('fleet.notices.view')}
              title={t('fleet.notices.view')}
              onClick={() => setSheet({ row, print: false })}
            >
              <EyeIcon className="h-4 w-4" />
            </button>
            {mayEdit && (
              <button
                type="button"
                data-notice-edit={row.id}
                className={actionTone('edit')}
                aria-label={t('fleet.notices.edit')}
                title={t('fleet.notices.edit')}
                onClick={() => edit(row)}
              >
                <SquarePenIcon className="h-4 w-4" />
              </button>
            )}
            <NoticeLicencesButton row={row} onPreview={setImage} />
            {mayEdit && (
              <button
                type="button"
                data-notice-done={row.id}
                aria-pressed={done}
                disabled={setDone.isPending || upload.isPending}
                aria-label={done ? t('fleet.notices.completed') : t('fleet.notices.close')}
                title={done ? t('fleet.notices.completed') : t('fleet.notices.close')}
                onClick={() => tick(row)}
                // Closing a notice is its status: violet, and filled once it is closed.
                className={cn(actionTone('status'), done && PRESSED)}
              >
                <CheckIcon className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              data-notice-row-print={row.id}
              className={actionTone('print')}
              aria-label={t('fleet.notices.print')}
              title={t('fleet.notices.print')}
              onClick={() => setSheet({ row, print: true })}
            >
              <PrinterIcon className="h-4 w-4" />
            </button>
            {can('fleetNotice.delete') && (
              <button
                type="button"
                data-notice-delete={row.id}
                className={actionTone('delete')}
                aria-label={t('fleet.notices.delete')}
                title={t('fleet.notices.delete')}
                onClick={() => setDeleting(row)}
              >
                <Trash2Icon className="h-4 w-4" />
              </button>
            )}
          </span>
        );
      },
    },
  ];

  // «التاريخ فى الفلاتر خليه من الى … مكتوب من الى كبليس هولدر»: an empty box is a plain box
  // that says «من» / «إلى» the way every other filter says its name; pressed, it becomes the date
  // box and opens its calendar; filled, it shows the day.
  const [editingDate, setEditingDate] = useState<string | null>(null);
  const dateBound = (labelKey: string, value: string, param: string): JSX.Element => {
    const asDate = value !== '' || editingDate === param;
    // A press (or Enter / Space / ↓ from the keyboard), on the box or on its coloured calendar,
    // turns the box into the date box and opens its calendar. Focus alone changes nothing, so Tab
    // and Shift+Tab pass through as usual.
    const openCalendar = (box: HTMLInputElement): void => {
      setEditingDate(param);
      requestAnimationFrame(() => openDatePicker(box));
    };
    return (
      <FilterWithIcon
        icon={FILTER_ICON.calendar}
        tone="text-cyan-600 dark:text-cyan-400"
        datePicker={{ label: t(labelKey), open: openCalendar }}
      >
        <Input
          type={asDate ? 'date' : 'text'}
          {...(asDate ? { dir: 'ltr' } : {})}
          data-notice-date-filter={param}
          aria-label={t(labelKey)}
          title={t(labelKey)}
          placeholder={t(labelKey)}
          value={value}
          readOnly={!asDate}
          onPointerDown={(e) => {
            if (!asDate) openCalendar(e.currentTarget);
          }}
          onKeyDown={(e) => {
            if (!asDate && (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown')) {
              e.preventDefault();
              openCalendar(e.currentTarget);
            }
          }}
          onBlur={() => setEditingDate((prev) => (prev === param ? null : prev))}
          onChange={(e) => {
            if (e.currentTarget.type === 'date') patch({ [param]: e.target.value || null });
          }}
        />
      </FilterWithIcon>
    );
  };

  return (
    <PageContainer fullHeight>
      {/* «شيل بس عنوان الاخطارات من الشاشه»: the screen opens on its own bar, as the vehicles
          screen does. */}
      <div className={BOARD_FRAME}>
        <div className="flex items-center justify-between gap-2" data-notices-toolbar="true">
          <span className="text-sm font-bold text-slate-600 dark:text-slate-300">
            {data === undefined
              ? ''
              : t('fleet.notices.count', { count: latinNumber(data.meta.totalItems) })}
          </span>
          <span className="flex items-center gap-2">
            <button
              type="button"
              data-notice-stats-toggle="true"
              aria-expanded={statsOpen}
              onClick={() => setStatsOpen((open) => !open)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-brand-500/50 bg-brand-500/15 px-3 py-2 text-xs font-bold text-brand-700 transition hover:bg-brand-500/25 active:scale-95 dark:text-brand-200"
            >
              {statsOpen
                ? t('fleet.vehicles.board.breakdownHide')
                : t('fleet.vehicles.board.breakdown')}
              <svg
                viewBox="0 0 24 24"
                aria-hidden
                className={cn('h-3.5 w-3.5 transition-transform', statsOpen && 'rotate-180')}
                fill="none"
                stroke="currentColor"
                strokeWidth={2.5}
              >
                <path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            <Link
              to={`/fleet/notices/setup/${NOTICE_TEMPLATES[0]?.key ?? 'misrInsurance'}`}
              data-notice-setup="true"
              className="inline-flex items-center gap-1.5 rounded-lg border border-brand-500/50 bg-brand-500/15 px-3 py-2 text-xs font-bold text-brand-700 transition hover:bg-brand-500/25 active:scale-95 dark:text-brand-200"
            >
              <CogIcon className="h-3.5 w-3.5" />
              {t('fleet.notices.setup')}
            </Link>
            {can('fleetNotice.create') && (
              <button
                type="button"
                data-notice-new="true"
                onClick={() => setChoosing(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-brand-700 to-brand-500 px-3.5 py-2 text-xs font-black text-white shadow-md shadow-brand-700/30 transition hover:from-brand-600 hover:to-brand-400 active:scale-95"
              >
                <PlusIcon className="h-3.5 w-3.5" />
                {t('fleet.notices.newNotice')}
              </button>
            )}
          </span>
        </div>

        {statsOpen && summary.data !== undefined && (
          <section data-notice-figures="true" className="animate-drop-in space-y-2">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <FigureChip
                icon={PATH.card}
                iconClass="bg-blue-500/10 text-blue-600 dark:text-blue-400"
                label={t('fleet.notices.stats.total')}
                value={summary.data.total}
                unit={t('fleet.notices.stats.unit')}
              />
              <FigureChip
                icon={FILTER_ICON.status}
                iconClass="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                label={t('fleet.notices.stats.done')}
                value={summary.data.done}
                valueClass="text-emerald-600 dark:text-emerald-400"
                unit={t('fleet.notices.stats.unit')}
              />
              <FigureChip
                icon={PATH.calendar}
                iconClass="bg-amber-500/10 text-amber-600 dark:text-amber-400"
                label={t('fleet.notices.stats.open')}
                value={summary.data.open}
                valueClass="text-amber-600 dark:text-amber-400"
                unit={t('fleet.notices.stats.unit')}
              />
              <FigureChip
                icon={PATH.warn}
                iconClass={
                  summary.data.missingCheckImage > 0
                    ? 'bg-red-500/10 text-red-600 dark:text-red-400'
                    : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                }
                label={t('fleet.notices.stats.missingCheck')}
                value={summary.data.missingCheckImage}
                valueClass={
                  summary.data.missingCheckImage > 0
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }
                unit={t('fleet.notices.stats.unit')}
                note={t('fleet.notices.stats.missingLicences', {
                  count: String(summary.data.missingLicences),
                })}
              />
            </div>
            <div className="grid gap-2 md:grid-cols-2">
              <BreakdownCard
                title={t('fleet.notices.stats.byTemplate')}
                rows={summary.data.byTemplate.map((row) => ({
                  id: row.template,
                  name: noticeTemplate(row.template)?.insurer ?? row.template,
                  count: row.count,
                }))}
                total={summary.data.total}
              />
              <BreakdownCard
                title={t('fleet.notices.stats.byMonth')}
                rows={[
                  ...monthCountOptions(summary.data.months, locale).map((option, index) => ({
                    id: option.value,
                    name: option.label.replace(/ \([^)]*\)$/u, ''),
                    count: summary.data.months[index]?.count ?? 0,
                  })),
                  ...(summary.data.total -
                    summary.data.months.reduce((sum, m) => sum + m.count, 0) >
                  0
                    ? [
                        {
                          id: '',
                          name: t('fleet.notices.stats.noDate'),
                          count:
                            summary.data.total -
                            summary.data.months.reduce((sum, m) => sum + m.count, 0),
                        },
                      ]
                    : []),
                ]}
                total={summary.data.total}
              />
            </div>
          </section>
        )}

        <div className={cn(DARK_FILTER_BAR, '[&_[role=listbox]]:animate-menu-in')}>
          <FilterBar
            hasActiveFilters={hasFilters}
            onClear={() =>
              patch({
                vehicleCodes: null,
                number: null,
                from: null,
                to: null,
                templates: null,
                status: null,
                checkImage: null,
                missing: null,
                ...CLEAR_VEHICLE_SET,
              })
            }
          >
            <FilterWithIcon icon={FILTER_ICON.car} tone="text-emerald-600 dark:text-emerald-400">
              <VehicleCodeFilter
                fullWidth
                density="tight"
                placeholder={t('fleet.notices.filters.code')}
                value={vehicleCodes}
                onChange={(next) => patch({ vehicleCodes: writeList(next) })}
              />
            </FilterWithIcon>
            <FilterWithIcon icon={FILTER_ICON.chassis} tone="text-slate-500 dark:text-slate-400">
              <Input
                aria-label={t('fleet.notices.filters.number')}
                placeholder={t('fleet.notices.filters.number')}
                value={number}
                onChange={(event) => patch({ number: event.target.value || null })}
              />
            </FilterWithIcon>
            {dateBound('fleet.notices.filters.from', from, 'from')}
            {dateBound('fleet.notices.filters.to', to, 'to')}
            <FilterWithIcon
              icon={FILTER_ICON.insurance}
              tone="text-violet-600 dark:text-violet-300"
            >
              <MultiSelect
                clearable
                fullWidth
                density="tight"
                showSelectedValues
                label={t('fleet.notices.filters.template')}
                options={templateOptions}
                value={templates}
                onChange={(next) => patch({ templates: writeList(next) })}
              />
            </FilterWithIcon>
            <FilterWithIcon icon={FILTER_ICON.status} tone="text-emerald-600 dark:text-emerald-400">
              <MultiSelect
                clearable
                fullWidth
                density="tight"
                showSelectedValues
                label={t('fleet.notices.filters.status')}
                options={[
                  { value: 'open', label: t('fleet.notices.statusOpen') },
                  { value: 'done', label: t('fleet.notices.statusDone') },
                ]}
                value={one(status)}
                onChange={(next) => patch({ status: pickOne(one(status), next) })}
              />
            </FilterWithIcon>
            <FilterWithIcon icon={FILTER_ICON.card} tone="text-amber-600 dark:text-amber-400">
              <MultiSelect
                clearable
                fullWidth
                density="tight"
                showSelectedValues
                label={t('fleet.notices.filters.checkImage')}
                options={stateOptions}
                value={one(checkImage)}
                onChange={(next) => patch({ checkImage: pickOne(one(checkImage), next) })}
              />
            </FilterWithIcon>
            {/* «ينقصها مرفق» — a filter of the bar, on and off by hand: off, a plain toggle; on (by
                a press, a dashboard link or a remembered visit), a chip that comes off with a press,
                like the vehicle set's chips. */}
            <button
              type="button"
              data-notice-missing={missingAny ? 'any' : 'off'}
              aria-pressed={missingAny}
              onClick={() => patch({ missing: missingAny ? null : 'any' })}
              aria-label={
                missingAny
                  ? `${t('common.remove')} ${t('fleet.notices.filters.missingAny')}`
                  : t('fleet.notices.filters.missingAny')
              }
              className={cn(
                'inline-flex h-9 items-center gap-1 whitespace-nowrap rounded-lg border px-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40',
                missingAny
                  ? 'border-brand-300 bg-brand-50 text-brand-700 hover:bg-brand-100 dark:border-brand-800 dark:bg-brand-950 dark:text-brand-300 dark:hover:bg-brand-900'
                  : 'justify-center border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100 dark:border-slate-700/80 dark:bg-[#080C14] dark:text-slate-200 dark:hover:bg-slate-900',
              )}
            >
              {t('fleet.notices.filters.missingAny')}
              {missingAny && <span aria-hidden="true">×</span>}
            </button>
            {/* The vehicle set a dashboard link narrowed the notices to — shown only while it does,
                so a remembered one is never a filter with nothing on the bar saying so. The same
                controls the accidents register shows; a set this reader cannot name is a nameless
                chip that still comes off. */}
            {narrowedToSet && (
              <>
                {sets.types ? (
                  <FilterWithIcon icon={FILTER_ICON.make} tone="text-slate-600 dark:text-slate-300">
                    <MultiSelect
                      clearable
                      className="w-full"
                      fullWidth
                      density="tight"
                      showSelectedValues
                      chips
                      label={t('fleet.vehicles.filters.short.make')}
                      options={typeOptions}
                      value={vehicleSet.typeIds}
                      onChange={(ids) => patch({ type: writeList(ids) })}
                    />
                  </FilterWithIcon>
                ) : (
                  vehicleSet.typeIds.length > 0 && (
                    <VehicleSetChip kind="type" onClear={() => patch({ type: null })} />
                  )
                )}
                {sets.operations ? (
                  <FilterWithIcon
                    icon={FILTER_ICON.operation}
                    tone="text-slate-600 dark:text-slate-300"
                  >
                    <CatalogMultiSelect
                      kind="operation"
                      className="w-full"
                      fullWidth
                      density="tight"
                      value={vehicleSet.operationIds}
                      onChange={(ids) => patch({ operation: writeList(ids) })}
                      label={t('fleet.vehicles.filters.short.operation')}
                    />
                  </FilterWithIcon>
                ) : (
                  vehicleSet.operationIds.length > 0 && (
                    <VehicleSetChip kind="operation" onClear={() => patch({ operation: null })} />
                  )
                )}
                {/* `BranchFilterSelect` takes no width of its own, so its trigger is sized here. */}
                {branchFilter.visible && (
                  <FilterWithIcon
                    icon={FILTER_ICON.branch}
                    tone="text-violet-600 dark:text-violet-300"
                    className="[&>div>div:not([role=listbox])]:flex [&>div>div:not([role=listbox])]:w-full [&_button[aria-haspopup]]:w-full [&_button[aria-haspopup]]:justify-between"
                  >
                    <BranchFilterSelect
                      clearable
                      offered={branchFilter.offered}
                      value={vehicleSet.branchIds}
                      onChange={(ids) => patch({ branch: writeList(ids) })}
                    />
                  </FilterWithIcon>
                )}
              </>
            )}
          </FilterBar>
        </div>

        <div key={dataUpdatedAt} className={cn('animate-fade-in', NOTICE_TABLE, BOARD_TABLE_FILL)}>
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(row) => row.id}
            loading={isLoading}
            error={isError ? error : undefined}
            onRetry={() => void refetch()}
            empty={<EmptyState title={t('fleet.notices.empty')} />}
            rowClassName={(row) =>
              row.completedAt !== null ? '!bg-emerald-500/10 dark:!bg-emerald-500/10' : undefined
            }
            rowProps={(row) => ({ 'data-notice-row': row.id }) as never}
            minColumnWidth={6}
            stickyHead
          />
        </div>
        {data !== undefined && data.meta.totalItems > 0 && (
          <FleetPager
            meta={data.meta}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
          />
        )}
      </div>

      <input
        ref={chequeInput}
        type="file"
        accept={LICENSE_IMAGE_ACCEPT}
        className="hidden"
        data-notice-cheque-input="true"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          void chequePicked(file);
        }}
      />

      <Dialog
        open={choosing}
        onClose={() => setChoosing(false)}
        title={t('fleet.notices.newNotice')}
        description={t('fleet.notices.chooseNew')}
        size="lg"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          {NOTICE_TEMPLATES.map((template) => (
            <Link
              key={template.key}
              to={`/fleet/notices/${template.key}`}
              data-notice-template={template.key}
              className="rounded-xl border border-slate-200 bg-white p-3 text-center shadow-sm transition hover:border-brand-400 hover:shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 dark:border-slate-700 dark:bg-slate-900"
            >
              <img
                src={template.pages[0]}
                alt=""
                className="w-full rounded-md border border-slate-200 dark:border-slate-700"
              />
              <span className="mt-3 block text-base font-bold text-slate-800 dark:text-slate-100">
                {template.insurer}
              </span>
              <span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">
                {template.title} ·{' '}
                {t('fleet.notices.pageCount', { count: String(template.pages.length) })}
              </span>
            </Link>
          ))}
        </div>
      </Dialog>

      <NoticeSheetDialog target={sheet} onClose={() => setSheet(null)} />
      <NoticeImagePreviewDialog target={image} onClose={() => setImage(null)} />

      <Dialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={t('fleet.notices.deleteTitle')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleting(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              loading={remove.isPending}
              onClick={() => void confirmDelete()}
            >
              {t('common.delete')}
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {t('fleet.notices.deleteBody')}
        </p>
      </Dialog>

      <Dialog
        open={reopening !== null}
        onClose={() => setReopening(null)}
        title={t('fleet.notices.reopenTitle')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setReopening(null)}>
              {t('common.cancel')}
            </Button>
            <Button loading={setDone.isPending} onClick={() => void reopen()}>
              {t('fleet.notices.reopen')}
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {t('fleet.notices.reopenBody')}
        </p>
      </Dialog>
    </PageContainer>
  );
};

/** One saved notice on its insurer's form — to look at, or to print from. */
/** A blob as a `data:` URL — what survives being copied into the print tab. */
const dataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

/**
 * The licences that go with a notice — «صوره الرخصه بتاعت العربيه وصوره الرخصه بتاعت السائق» —
 * fetched for the dialog and the print, each the registry's own or the one uploaded with it.
 */
const useLicencePhotos = (
  row: FleetNoticeDto | null,
): { photos: { kind: 'vehicleLicense' | 'driverLicense'; src: string }[]; loading: boolean } => {
  const [state, setState] = useState<{
    photos: { kind: 'vehicleLicense' | 'driverLicense'; src: string }[];
    loading: boolean;
  }>({ photos: [], loading: false });
  const key =
    row === null ? '' : `${row.id}:${row.vehicleLicense}:${row.driverLicense}:${row.updatedAt}`;
  useEffect(() => {
    if (row === null) {
      setState({ photos: [], loading: false });
      return undefined;
    }
    let cancelled = false;
    const kinds = (['vehicleLicense', 'driverLicense'] as const).filter((kind) =>
      kind === 'vehicleLicense' ? row.vehicleLicense !== null : row.driverLicense !== null,
    );
    setState({ photos: [], loading: kinds.length > 0 });
    void Promise.all(
      kinds.map((kind) =>
        fetchNoticeImage(row.id, kind)
          .then(dataUrl)
          .then((src) => ({ kind, src }))
          .catch(() => null),
      ),
    ).then((found) => {
      if (!cancelled) {
        setState({ photos: found.filter((photo) => photo !== null), loading: false });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [key]);
  return state;
};

const NoticeSheetDialog = ({
  target,
  onClose,
}: {
  target: { row: FleetNoticeDto; print: boolean } | null;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const pages = useRef<HTMLElement[]>([]) as MutableRefObject<HTMLElement[]>;
  const template = target === null ? undefined : noticeTemplate(target.row.template);
  // The print waits for the licences: pressed before they arrive, it would leave them out.
  const { photos, loading } = useLicencePhotos(target?.row ?? null);
  const print = (): void => {
    if (template === undefined) return;
    try {
      printNoticePages(
        pages.current,
        `${template.insurer} — ${template.title}`,
        false,
        photos.map((photo) => ({
          src: photo.src,
          caption: t(`fleet.notices.image.${photo.kind}.title`),
        })),
      );
    } catch {
      toast.error(t('fleet.notices.popupBlocked'));
    }
  };
  return (
    <Dialog
      open={target !== null}
      onClose={onClose}
      size="xl"
      title={template === undefined ? '' : `${template.insurer} — ${template.title}`}
      description={
        target === null
          ? ''
          : t('fleet.notices.image.subtitle', {
              code: target.row.vehicleCode ?? '—',
              number: target.row.noticeNumber ?? '—',
              date: day(target.row.noticeDate),
              insurer: template?.insurer ?? '',
            })
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.close')}
          </Button>
          <Button
            onClick={print}
            loading={loading}
            data-notice-sheet-print="true"
            autoFocus={target?.print === true}
          >
            {t('fleet.notices.print')}
          </Button>
        </>
      }
    >
      {target !== null && template !== undefined && (
        <div className="max-h-[70vh] overflow-auto rounded-lg bg-slate-200 p-3 dark:bg-slate-800">
          <NoticeSheet
            template={template}
            answers={{ values: target.row.values, checks: target.row.checks }}
            pagesRef={pages}
          />
          {photos.map((photo) => (
            <figure
              key={photo.kind}
              data-notice-sheet-licence={photo.kind}
              className="mx-auto mt-3 max-w-[640px] rounded-lg bg-white p-3 text-center shadow"
            >
              <figcaption className="mb-2 text-sm font-bold text-slate-700">
                {t(`fleet.notices.image.${photo.kind}.title`)}
              </figcaption>
              <img src={photo.src} alt="" className="mx-auto max-h-[70vh] object-contain" />
            </figure>
          ))}
        </div>
      )}
    </Dialog>
  );
};

/**
 * «صوره الرخصه بتاعت العربيه وصوره الرخصه بتاعت السائق … لو مش موجوده اسمح انه يرفعهم»: the
 * arrow beside the eye opens the two licences that print with the form — each the registry's own
 * when it has one, else one uploaded here with the notice. Ringed while either is missing.
 */
const NoticeLicencesButton = ({
  row,
  onPreview,
}: {
  row: FleetNoticeDto;
  onPreview: (target: NoticeImageTarget) => void;
}): JSX.Element => {
  const t = useT();
  const can = useCan();
  const mayEdit = can('fleetNotice.edit');
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const upload = useUploadNoticeImage();
  const button = useRef<HTMLButtonElement>(null);
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
  const missing = row.vehicleLicense === null || row.driverLicense === null;
  useEffect(() => {
    if (at === null) return undefined;
    const close = (): void => setAt(null);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    return () => {
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [at]);
  const open = (): void => {
    const box = button.current?.getBoundingClientRect();
    if (box === undefined) return;
    const width = 340;
    // Under the arrow, held inside the screen at either edge.
    const left = Math.min(Math.max(8, box.left), window.innerWidth - width - 8);
    setAt({ top: box.bottom + 6, left });
  };
  const remove = useDeleteNoticeImage();
  // «↺ رجوع»: the picture uploaded with the notice goes; the registry's is shown again.
  const revert = async (kind: 'vehicleLicense' | 'driverLicense'): Promise<void> => {
    try {
      await remove.mutateAsync({ id: row.id, kind });
      toast.success(t('fleet.notices.image.deleted'));
    } catch (failure) {
      toast.error(errorMessage(failure, locale));
    }
  };
  const pick = async (kind: 'vehicleLicense' | 'driverLicense', file: File): Promise<void> => {
    try {
      await upload.mutateAsync({ id: row.id, kind, file });
      toast.success(t('fleet.notices.image.uploaded'));
    } catch (failure) {
      toast.error(errorMessage(failure, locale));
    }
  };
  const line = (kind: 'vehicleLicense' | 'driverLicense'): JSX.Element => {
    const source = kind === 'vehicleLicense' ? row.vehicleLicense : row.driverLicense;
    const onFile = kind === 'vehicleLicense' ? row.vehicleLicenseOnFile : row.driverLicenseOnFile;
    return (
      <div
        key={kind}
        data-notice-licence={kind}
        className={cn(
          'flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm',
          source === null
            ? 'border-amber-500/60 bg-amber-500/10'
            : 'border-slate-200 dark:border-slate-700',
        )}
      >
        <span className="min-w-0">
          <span className="block font-bold text-slate-800 dark:text-slate-100">
            {t(`fleet.notices.image.${kind}.title`)}
          </span>
          <span
            className={cn(
              'block text-[11px]',
              source === null ? 'text-amber-600 dark:text-amber-300' : 'text-slate-500',
            )}
          >
            {t(
              source === 'registry'
                ? 'fleet.notices.licences.fromRegistry'
                : source === 'notice'
                  ? 'fleet.notices.licences.fromNotice'
                  : 'fleet.notices.licences.missing',
            )}
          </span>
        </span>
        {source === null ? (
          !mayEdit ? null : (
            <PhotoPickButton
              accept={LICENSE_IMAGE_ACCEPT}
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-amber-500/60 px-2 py-1 text-xs font-bold text-amber-700 hover:bg-amber-500/15 dark:text-amber-300"
              disabled={upload.isPending}
              label={t(`fleet.notices.image.${kind}.upload`)}
              data-notice-image-upload={`${kind}:${row.id}`}
              onFile={(file) => void pick(kind, file)}
            >
              <UploadIcon className="h-3.5 w-3.5" />
              {t('fleet.notices.licences.upload')}
            </PhotoPickButton>
          )
        ) : (
          <span className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              className={actionTone('view')}
              aria-label={t(`fleet.notices.image.${kind}.view`)}
              title={t(`fleet.notices.image.${kind}.view`)}
              onClick={() => {
                setAt(null);
                onPreview({ row, kind });
              }}
            >
              <EyeIcon className="h-4 w-4" />
            </button>
            {/* «عايز اعدل رخصة السواق او رخصة العربية»: a new picture for THIS notice alone —
                the vehicles and drivers screens keep theirs. */}
            {mayEdit && (
              <PhotoPickButton
                accept={LICENSE_IMAGE_ACCEPT}
                className="inline-flex items-center gap-1 rounded-md border border-brand-500/60 px-2 py-1 text-xs font-bold text-brand-700 hover:bg-brand-500/15 dark:text-brand-200"
                disabled={upload.isPending}
                label={t('fleet.notices.licences.changeTitle')}
                data-notice-licence-change={`${kind}:${row.id}`}
                onFile={(file) => void pick(kind, file)}
              >
                <UploadIcon className="h-3.5 w-3.5" />
                {t('fleet.notices.licences.change')}
              </PhotoPickButton>
            )}
            {/* Only where there is something to go back to — the registry's own picture. */}
            {mayEdit && source === 'notice' && onFile && (
              <button
                type="button"
                data-notice-licence-revert={`${kind}:${row.id}`}
                disabled={remove.isPending}
                title={t('fleet.notices.licences.revertTitle')}
                onClick={() => void revert(kind)}
                className="rounded-md border border-slate-300 px-2 py-1 text-xs font-bold text-slate-600 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                {t('fleet.notices.licences.revert')}
              </button>
            )}
          </span>
        )}
      </div>
    );
  };
  return (
    <>
      <button
        ref={button}
        type="button"
        data-notice-licences={row.id}
        aria-expanded={at !== null}
        aria-label={t('fleet.notices.licences.title')}
        title={t('fleet.notices.licences.title')}
        onClick={() => (at === null ? open() : setAt(null))}
        // An upload, so cyan; a licence still missing rings it in its own cyan — no amber among
        // the actions.
        className={cn(
          actionTone('upload'),
          missing && 'ring-1 ring-inset ring-cyan-500/70 dark:ring-cyan-400/70',
        )}
      >
        <UploadIcon className="h-4 w-4" />
      </button>
      {at !== null &&
        createPortal(
          <>
            <div className="fixed inset-0 z-[80]" aria-hidden="true" onClick={() => setAt(null)} />
            <div
              role="dialog"
              aria-label={t('fleet.notices.licences.title')}
              style={{ top: at.top, left: at.left, width: 340 }}
              className="fixed z-[81] animate-menu-in space-y-2 rounded-xl border border-slate-200 bg-white p-3 shadow-2xl dark:border-slate-700 dark:bg-[#111827]"
            >
              <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
                {t('fleet.notices.licences.title')}
              </p>
              {line('vehicleLicense')}
              {line('driverLicense')}
            </div>
          </>,
          document.body,
        )}
    </>
  );
};
