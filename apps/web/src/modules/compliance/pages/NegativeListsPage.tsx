// «القوائم السلبية» — the folder that opens on a table instead of on its files
// (compliance-negative-lists-design.md). Three lists, a tab each, as the department's workbook has
// three sheets: a form for one row, a bulk upload for a workbook, filters, and a printed page of
// what the filters found.
//
// WHO SEES WHAT IS THE SERVER'S TO SAY. The folder's list decides who opens this page, as it decides
// who opens the folder's files. Each of those people enters rows and changes them, and is sent the
// rows they entered and no others — a line above the table tells them so; the responsible person
// is sent every row, with who entered it, and alone deletes one.
//
// «ملفات المجلد» opens the folder as it has always looked: its files, who it is shared with, the
// upload, and — for the responsible person — its edit and its deletion.
import { lazy, Suspense, useState } from 'react';
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  COMPLIANCE_CHOICE_FIELDS,
  COMPLIANCE_DEPARTMENT_OWNER,
  COMPLIANCE_LISTS,
  COMPLIANCE_LIST_FIELDS,
  type ComplianceChoiceField,
  type ComplianceEntryDto,
  type ComplianceEntryField,
  type ComplianceFolderDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { useCan } from '../../../platform/rbac/Can';
import { useAppSelector } from '../../../store';
import { errorMessage } from '../../../shared/lib/errors';
import { formatDate, toReaderNumeral } from '../../../shared/lib/format';
import { openPrintWindow, writePrintWindow } from '../../../shared/lib/print-window';
import { useBackToLastPage } from '../../../shared/lib/useBackToLastPage';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { LoadingState, Pagination, SearchInput } from '../../../shared/ui';
import { Button } from '../../../shared/ui/Button';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { PINNED_ACTIONS, RowActions } from '../../../shared/ui/RowActions';
import { SearchableSelect } from '../../../shared/ui/SearchableSelect';
import { BOARD_FRAME, BOARD_TABLE_FILL_LOW } from '../../../shared/ui/board-scroll';
import {
  EditIcon,
  FolderIcon,
  PlusIcon,
  PrinterIcon,
  TrashIcon,
  UploadIcon,
} from '../../../shared/ui/icons';
import { ErrorState } from '../../../shared/ui/states/ErrorState';
import { toast } from '../../../shared/ui/toast/toast-store';
import { printEntries } from '../api/compliance-api';
import {
  useComplianceFolder,
  useDeleteEntry,
  useEntries,
  useEntryOptions,
} from '../api/compliance-queries';
import { ConfirmDeleteDialog } from '../components/ConfirmDeleteDialog';
import { DayFilter } from '../components/DayFilter';
import { EntryFormDialog } from '../components/EntryFormDialog';
import { FolderDialogs, useFolderDialogs } from '../components/FolderDialogs';
import { composeEntriesPaper } from '../lib/entries-paper';
import {
  CHOICE_PARAM,
  fieldLabelKey,
  filtersInAddress,
  isProse,
  listNamed,
  narrows,
  readsLeftToRight,
} from '../lib/negative-lists';

// Loaded on the click: the lists are read every day, and a workbook is uploaded now and then.
const EntriesImportDialog = lazy(() =>
  import('../components/EntriesImportDialog').then((m) => ({ default: m.EntriesImportDialog })),
);

const FILES = '/compliance/files';
/**
 * Remembered per tab: how the list is laid out, never what was looked for. The memory is the
 * browser's, and the next person to open the page on it may be one who sees only their own rows.
 */
const REMEMBERED_FILTERS = ['size', 'sort'] as const;
const FILTER_PARAMS = ['q', ...Object.values(CHOICE_PARAM), 'from', 'to', 'owner'];
const DEFAULT_PAGE_SIZE = 25;
const DASH = '—';

/** A day of the filters, in words, so that a printed page cannot be read backwards. */
const dayText = (day: string, locale: Locale): string =>
  formatDate(`${day}T00:00:00.000Z`, locale, { dateStyle: 'long', timeZone: 'UTC' });

const Cell = ({ field, value }: { field: ComplianceEntryField; value: string }): JSX.Element =>
  isProse(field) ? (
    // A sentence, or twenty of them: four lines here, the whole of it in the form and on paper.
    <span className="line-clamp-4 min-w-64 max-w-md whitespace-pre-line" dir="auto">
      {value}
    </span>
  ) : readsLeftToRight(field, value) ? (
    <span className="whitespace-pre font-mono text-xs" dir="ltr">
      {value}
    </span>
  ) : (
    <span className="whitespace-pre" dir="auto">
      {value}
    </span>
  );

const ListsBoard = ({
  folder,
  manager,
  dialogs,
}: {
  folder: ComplianceFolderDto;
  manager: boolean;
  dialogs: ReturnType<typeof useFolderDialogs>;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [sp, setSp] = useSearchParams();
  // The tab is the address's, and the scope of the filters' memory: each list has its own columns.
  const tab = listNamed(sp.get('tab'));
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS, '', tab);
  const [form, setForm] = useState<{ entry: ComplianceEntryDto | null } | null>(null);
  const [removing, setRemoving] = useState<ComplianceEntryDto | null>(null);
  const [importing, setImporting] = useState(false);
  const [printing, setPrinting] = useState(false);

  const patch = (updates: Record<string, string | null>): void => {
    const next = new URLSearchParams(sp);
    for (const [name, value] of Object.entries(updates)) {
      if (value === null || value === '') next.delete(name);
      else next.set(name, value);
    }
    if (!('page' in updates)) next.delete('page');
    setSp(next, { replace: true });
  };
  const filters = filtersInAddress(sp);
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);
  const pageSize = Number(sp.get('size') ?? '') || DEFAULT_PAGE_SIZE;
  const query = useEntries(folder.id, { ...filters, page, pageSize });
  const options = useEntryOptions(folder.id, tab);
  const remove = useDeleteEntry(folder.id);
  const rows = query.data?.items ?? [];
  useBackToLastPage({
    page,
    rows: rows.length,
    totalPages: query.data?.meta.totalPages ?? 1,
    settled: query.data !== undefined && !query.isPlaceholderData,
    onPage: (to) => patch({ page: to <= 1 ? null : String(to) }),
  });

  const fields = COMPLIANCE_LIST_FIELDS[tab];
  const choices = COMPLIANCE_CHOICE_FIELDS.filter((field) => fields.includes(field));
  const choicesOf = (field: ComplianceChoiceField): { value: string; label: string }[] =>
    (options.data?.choices[field] ?? []).map(({ key, label }) => ({ value: key, label }));
  const owners = [
    { value: COMPLIANCE_DEPARTMENT_OWNER, label: t('compliance.lists.ownerDepartment') },
    ...(options.data?.owners ?? []).map((one) => ({
      value: one.employeeId,
      label: one.name ?? DASH,
    })),
  ];
  const active = narrows(filters);

  /** The filters in force, in words: what the printed page says it is a page of. */
  const inWords = (): string[] => {
    const said = (label: string, value: string | undefined): string[] =>
      value === undefined ? [] : [`${label}: ${value}`];
    const chosen = (all: { value: string; label: string }[], value: string | undefined) =>
      value === undefined ? undefined : (all.find((one) => one.value === value)?.label ?? value);
    return [
      ...said(t('common.search'), filters.search),
      ...choices.flatMap((field) =>
        said(t(fieldLabelKey(tab, field)), chosen(choicesOf(field), filters[field])),
      ),
      ...said(
        t('compliance.lists.from'),
        filters.from === undefined ? undefined : dayText(filters.from, locale),
      ),
      ...said(
        t('compliance.lists.to'),
        filters.to === undefined ? undefined : dayText(filters.to, locale),
      ),
      ...said(t('compliance.lists.owner'), manager ? chosen(owners, filters.owner) : undefined),
    ];
  };

  const print = async (): Promise<void> => {
    // Opened on the click itself: a tab opened after the rows have come is one a browser blocks.
    const win = openPrintWindow(t('compliance.lists.printPreparing'));
    if (win === null) {
      toast.error(t('compliance.lists.printBlocked'));
      return;
    }
    setPrinting(true);
    try {
      const found = await printEntries(folder.id, filters);
      const paper = {
        folderName: folder.name,
        list: tab,
        rows: found.items,
        total: found.total,
        filters: inWords(),
        withOwner: manager,
      };
      writePrintWindow(win, composeEntriesPaper(paper, t, locale));
    } catch (error) {
      win.close();
      toast.error(errorMessage(error, locale));
    }
    setPrinting(false);
  };

  const confirmRemove = async (): Promise<void> => {
    if (removing === null) return;
    try {
      await remove.mutateAsync({ id: removing.id, version: removing.version });
      toast.success(t('compliance.lists.deleted'));
    } catch (error) {
      toast.error(errorMessage(error, locale));
    }
    setRemoving(null);
  };

  const columns: Column<ComplianceEntryDto>[] = [
    {
      key: 'serial',
      header: t('compliance.lists.serial'),
      render: (_row, index) => (
        <span className="tabular-nums text-slate-500">
          {toReaderNumeral((page - 1) * pageSize + index + 1, locale)}
        </span>
      ),
    },
    ...fields.map((field): Column<ComplianceEntryDto> => {
      // The rows are ordered by the first day read in them: the column that says it carries the order.
      const dated = field === 'publishedOn' || field === 'gazette';
      return {
        key: field,
        header: t(fieldLabelKey(tab, field)),
        ...(field === 'name' ? { sortable: true, className: 'font-medium' } : {}),
        ...(dated ? { sortable: true, sortKey: 'day' } : {}),
        render: (row) => {
          const value = row.values[field] ?? '';
          return value === '' ? DASH : <Cell field={field} value={value} />;
        },
      };
    }),
    {
      key: 'entered',
      header: t(manager ? 'compliance.lists.owner' : 'compliance.lists.enteredOn'),
      sortable: true,
      sortKey: 'createdAt',
      render: (row) => {
        const on = formatDate(row.createdAt, locale, {
          dateStyle: 'medium',
          timeZone: 'Africa/Cairo',
        });
        if (!manager) return on;
        return (
          <span className="block">
            {row.owner === null ? t('compliance.lists.ownerDepartment') : (row.owner.name ?? DASH)}
            <span className="block text-xs text-slate-500 dark:text-slate-400">{on}</span>
          </span>
        );
      },
    },
    {
      key: 'actions',
      header: '',
      align: 'end',
      className: PINNED_ACTIONS.cell,
      headerClassName: PINNED_ACTIONS.head,
      render: (row) => (
        <RowActions always className="justify-end">
          <Button
            variant="ghost"
            size="icon"
            title={t('common.edit')}
            aria-label={`${t('common.edit')} — ${row.values.name ?? ''}`}
            onClick={() => setForm({ entry: row })}
          >
            <EditIcon className="h-4 w-4" />
          </Button>
          {manager && (
            <Button
              variant="ghost-danger"
              size="icon"
              title={t('common.delete')}
              aria-label={`${t('common.delete')} — ${row.values.name ?? ''}`}
              onClick={() => setRemoving(row)}
            >
              <TrashIcon className="h-4 w-4" />
            </Button>
          )}
        </RowActions>
      ),
    },
  ];

  return (
    <div className={BOARD_FRAME}>
      <PageHeader
        title={folder.name}
        breadcrumbs={[
          { label: t('compliance.module.title'), to: '/' },
          { label: t('compliance.nav.files'), to: FILES },
          { label: folder.name },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<FolderIcon className="h-4 w-4" />}
              onClick={() => dialogs.show(folder)}
            >
              {t('compliance.lists.files')}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<PrinterIcon className="h-4 w-4" />}
              loading={printing}
              disabled={rows.length === 0}
              onClick={() => void print()}
            >
              {t('common.print')}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<UploadIcon className="h-4 w-4" />}
              onClick={() => setImporting(true)}
            >
              {t('compliance.lists.bulk')}
            </Button>
            <Button
              size="sm"
              leftIcon={<PlusIcon className="h-4 w-4" />}
              onClick={() => setForm({ entry: null })}
            >
              {t('compliance.lists.add')}
            </Button>
          </div>
        }
      />

      <div
        className="flex flex-wrap gap-1 border-b border-slate-200 dark:border-slate-800"
        role="tablist"
        aria-label={folder.name}
      >
        {COMPLIANCE_LISTS.map((one) => (
          <button
            key={one}
            type="button"
            role="tab"
            aria-selected={tab === one}
            data-list-tab={one}
            onClick={() => patch({ tab: one === 'persons' ? null : one })}
            className={`rounded-t-lg px-4 py-2 text-sm ${
              tab === one
                ? 'border-b-2 border-brand-600 font-semibold text-brand-700 dark:text-brand-300'
                : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
            }`}
          >
            {t(`compliance.lists.tab.${one}`)}
          </button>
        ))}
      </div>

      <FilterBar
        hasActiveFilters={active}
        onClear={() => patch(Object.fromEntries(FILTER_PARAMS.map((name) => [name, null])))}
      >
        <SearchInput
          value={sp.get('q') ?? ''}
          onChange={(value) => patch({ q: value })}
          placeholder={t(`compliance.lists.search.${tab}`)}
          ariaLabel={t(`compliance.lists.search.${tab}`)}
          className="w-64"
        />
        {choices.map((field) => (
          <div key={field} className="w-48">
            <SearchableSelect
              value={filters[field] ?? ''}
              onChange={(value) => patch({ [CHOICE_PARAM[field]]: value })}
              options={choicesOf(field)}
              placeholder={t(`compliance.lists.every.${field}`)}
              ariaLabel={t(fieldLabelKey(tab, field))}
              loading={options.isPending}
            />
          </div>
        ))}
        {manager && (
          <div className="w-48">
            <SearchableSelect
              value={filters.owner ?? ''}
              onChange={(value) => patch({ owner: value })}
              options={owners}
              placeholder={t('compliance.lists.everyOwner')}
              ariaLabel={t('compliance.lists.owner')}
            />
          </div>
        )}
        {/* One period, so its two ends stay on one line when the bar wraps. */}
        <div className="flex flex-wrap items-center gap-2">
          <DayFilter
            label={t('compliance.lists.from')}
            name={t('compliance.lists.fromName')}
            value={filters.from ?? ''}
            {...(filters.to === undefined ? {} : { max: filters.to })}
            onPick={(day) => patch({ from: day })}
          />
          <DayFilter
            label={t('compliance.lists.to')}
            name={t('compliance.lists.toName')}
            value={filters.to ?? ''}
            {...(filters.from === undefined ? {} : { min: filters.from })}
            onPick={(day) => patch({ to: day })}
          />
        </div>
      </FilterBar>

      {/* Beside the rows it is about: a name looked for and not found here may be on the lists. */}
      {!manager && (
        <p className="text-sm text-slate-500 dark:text-slate-400" data-own-rows="">
          {t('compliance.lists.ownRows')}
        </p>
      )}
      <div className={BOARD_TABLE_FILL_LOW}>
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(row) => row.id}
          loading={query.isPending}
          error={query.isError ? query.error : undefined}
          onRetry={() => void query.refetch()}
          sort={{ by: filters.sortBy, dir: filters.sortDir }}
          onSortChange={(by) => {
            const turned = filters.sortBy === by && filters.sortDir === 'asc' ? 'desc' : 'asc';
            patch({ sort: `${by}:${turned}` });
          }}
          empty={t(active ? 'compliance.lists.emptyFiltered' : 'compliance.lists.empty')}
          stickyHead
          nowrap
        />
      </div>
      {query.data !== undefined && query.data.meta.totalItems > 0 && (
        <Pagination
          meta={query.data.meta}
          onPageChange={(to) => patch({ page: to <= 1 ? null : String(to) })}
          onPageSizeChange={(size) => patch({ size: String(size) })}
        />
      )}

      <EntryFormDialog
        open={form !== null}
        onClose={() => setForm(null)}
        folderId={folder.id}
        list={tab}
        entry={form?.entry ?? null}
      />
      {importing && (
        <Suspense fallback={null}>
          <EntriesImportDialog
            folderId={folder.id}
            manager={manager}
            onClose={() => setImporting(false)}
          />
        </Suspense>
      )}
      <ConfirmDeleteDialog
        open={removing !== null}
        title={t('compliance.lists.deleteTitle', { name: removing?.values.name ?? '' })}
        body={t('compliance.lists.deleteBody')}
        busy={remove.isPending}
        onClose={() => setRemoving(null)}
        onConfirm={() => void confirmRemove()}
      />
    </div>
  );
};

export const NegativeListsPage = (): JSX.Element => {
  const { folderId = '' } = useParams();
  const navigate = useNavigate();
  const manager = useCan()('complianceFile.manage');
  const folder = useComplianceFolder(folderId);
  const dialogs = useFolderDialogs();

  // Its table was turned off, here or by somebody else: the folder is one of files again.
  if (folder.data !== undefined && folder.data.table === null)
    return <Navigate to={FILES} replace />;
  return (
    <PageContainer fullHeight>
      {folder.data !== undefined ? (
        <ListsBoard folder={folder.data} manager={manager} dialogs={dialogs} />
      ) : folder.isError ? (
        <ErrorState error={folder.error} onRetry={() => void folder.refetch()} />
      ) : (
        <LoadingState />
      )}
      <FolderDialogs
        dialogs={dialogs}
        manager={manager}
        onDeleted={() => navigate(FILES, { replace: true })}
      />
    </PageContainer>
  );
};
