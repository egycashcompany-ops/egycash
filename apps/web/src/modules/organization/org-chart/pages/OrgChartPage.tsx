// «شجرة الهيكل التنظيمي» — the company org chart (P-ORG-3, docs/12-planning/org-chart-design.md §2).
//
// «عبارة عن شارت بالشركة كلها .. فيه الإدارات والأقسام والمسميات الوظيفية … فوق كل الإدارات جنب بعض
// فى كروت ولما أختار إدارة بالضغط على كارت يجيب تحتها الشارت بتاع هيكلها التنظيمي». The tiles are every
// company department (branch copies folded by the server); the chart below is the picked one's
// sections and the jobs placed in each.
//
// EDIT MODE saves each gesture at once (the organize board's model). A job's place is the job's own
// update — the same write the job form makes — so the two screens never disagree (§5.2, ADR-038).
// One change is in flight at a time, and the controls wait until the chart in the cache carries the
// job's new version, so the next gesture never sends a stale one (§2.2, §6.1).
//
// TWO STRUCTURES (§12): «المهندسين (المقر الرئيسي) ليه هيكل .. وباقى الأفرع ليهم هيكل مختلف (بس واحد
// للأفرع)». The switch beside «طباعة» says which one is on the page. It is the tiles, the chart, the
// edits and the printed sheets alike: an edit in one leaves the other as it was.
//
// PRINTING (§2.4): «إمكانية طباعة كل إدارة بشكل A4 بالعرض وزرار لطباعة الكل أو اللى أحدده .. حطهم فوق
// بجانب زر تعديل الهيكل». «طباعة» sits beside «تعديل الهيكل» and prints every department, or the
// ones ticked, each on its own landscape sheet, from the chart already on the page.
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  type Locale,
  type OrgChartJobDto,
  type OrgChartSectionDto,
  type OrgStructure,
} from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { useAppSelector } from '../../../../store';
import { useCan } from '../../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../../platform/layout/PageContainer';
import { Button, EmptyState } from '../../../../shared/ui';
import { PrinterIcon } from '../../../../shared/ui/icons';
import { Card, CardBody, CardHeader } from '../../../../shared/ui/Card';
import { LoadingState } from '../../../../shared/ui/states/LoadingState';
import { ErrorState } from '../../../../shared/ui/states/ErrorState';
import { toast } from '../../../../shared/ui/toast/toast-store';
import { localized } from '../../../../shared/lib/format';
import { pluralKey } from '../../../../shared/lib/plural';
import { openPrintDocument } from '../../../../shared/lib/print-window';
import { toastFailure } from '../../../../shared/lib/query-client';
import { useHealedGroupKeys } from '../../../../shared/lib/useHealedGroupKeys';
import {
  useAddChartSection,
  useChangeJobPlaces,
  useOrderChartColumn,
  useOrgChart,
  useRenameChartSection,
  useReportingState,
  useSetReportingLine,
  useStopChartSection,
} from '../org-chart-queries';
import {
  boxesWithoutLine,
  columnsOf,
  departmentsIn,
  pickDepartment,
  pickStructure,
  placesAfter,
  type PlaceChange,
  type StructureDepartment,
} from '../lib/chart-model';
import { DepartmentTiles } from '../components/DepartmentTiles';
import { ChartBoard, type ChartActions } from '../components/ChartBoard';
import { PrintChartDialog } from '../components/PrintChartDialog';
import { ReportingLineDialog } from '../components/ReportingLineDialog';
import { ReportingNotice } from '../components/ReportingNotice';
import { StructureSwitch } from '../components/StructureSwitch';
import { chartPaperHtml } from '../lib/chart-print';
import {
  AddJobDialog,
  AddSectionDialog,
  RenameSectionDialog,
  StopSectionDialog,
} from '../components/ChartDialogs';

type Open =
  | { kind: 'addSection' }
  | { kind: 'rename'; section: OrgChartSectionDto }
  | { kind: 'stop'; section: OrgChartSectionDto }
  | { kind: 'addJob'; sectionCatalogId: string | null }
  | { kind: 'print' }
  | { kind: 'line'; placeId: string }
  | null;

export const OrgChartPage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [params, setParams] = useSearchParams();
  const [editing, setEditing] = useState(false);
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<Open>(null);

  const chart = useOrgChart();
  const addSection = useAddChartSection();
  const renameSection = useRenameChartSection();
  const stopSection = useStopChartSection();
  const changePlaces = useChangeJobPlaces();
  const orderColumn = useOrderChartColumn();
  const setLine = useSetReportingLine();

  // The server asks the key company-wide (a line covers every branch), so it is offered only there.
  const canReport = useAppSelector(
    (state) => state.auth.me?.permissions['jobTitle.manageReporting'] === 'organization',
  );
  const reporting = useReportingState(canReport);

  const canPlace = can('jobTitle.edit');
  const canAddSection = can('section.create');
  const canEditSection = can('section.edit');
  const mayEdit = canPlace || canAddSection || canEditSection;
  // Busy from the click until the refetched chart lands: the next gesture reads the new version.
  const busy =
    addSection.isPending ||
    renameSection.isPending ||
    stopSection.isPending ||
    changePlaces.isPending ||
    orderColumn.isPending ||
    setLine.isPending ||
    chart.isFetching;

  const structure = pickStructure(chart.data, params.get('structure'));
  const twoStructures = chart.data !== undefined && chart.data.headOfficeBranchId !== null;
  // By name in the current language (§2.1); the server's order is by the Arabic name.
  const departments = useMemo(
    () =>
      (chart.data === undefined ? [] : departmentsIn(chart.data, structure)).sort((a, b) =>
        localized(a.name, locale).localeCompare(localized(b.name, locale), locale),
      ),
    [chart.data, structure, locale],
  );
  const jobs = chart.data?.jobs ?? [];
  // A link to a department from before it was linked to the company list still opens it.
  useHealedGroupKeys(
    [params, setParams],
    [
      {
        param: 'dept',
        choices: departments,
        read: (raw) => (raw === '' ? [] : [raw]),
        write: (keys) => keys[0] ?? null,
      },
    ],
  );
  const department = pickDepartment(departments, params.get('dept'));
  const jobCounts = useMemo(
    () => new Map(departments.map((d) => [d.key, columnsOf(d, jobs).jobCount])),
    [departments, jobs],
  );
  const columns = useMemo(
    () => (department === null ? null : columnsOf(department, jobs)),
    [department, jobs],
  );

  const select = (key: string): void => {
    const next = new URLSearchParams(params);
    next.set('dept', key);
    setParams(next, { replace: true });
  };
  /** The other structure, on the same department where it has it. */
  const show = (next: OrgStructure): void => {
    const url = new URLSearchParams(params);
    if (next === 'branches') url.set('structure', next);
    else url.delete('structure');
    setParams(url, { replace: true });
    // What was typed was for these departments; the others may be too few to have a box to clear it in.
    setSearch('');
  };

  /** One change of one job's places, through the job's own update; the chart refreshes after it. */
  const change = (job: OrgChartJobDto, placeChange: PlaceChange, after?: () => void): void => {
    changePlaces.mutate(
      { id: job.id, version: job.version, places: placesAfter(job, placeChange) },
      {
        onSuccess: () => {
          toast.success(t('organization.chart.saved'));
          after?.();
        },
        // The shared error toast words the refusal; a stale version also brings the chart up to date.
        onError: () => void chart.refetch(),
      },
    );
  };

  const departmentCatalogId = department?.departmentCatalogId ?? '';
  const actions: ChartActions = {
    canPlace,
    canAddSection,
    canEditSection,
    busy,
    onMove: (job, from, to) =>
      change(job, { kind: 'move', structure, departmentCatalogId, from, to }),
    // The column's new order, the whole of it (§5.7); a chart that moved on meanwhile is refused
    // with STALE_DOCUMENT and refetched, as a stale job version is.
    onReorder: (sectionCatalogId, jobTitleIds) =>
      orderColumn.mutate(
        { structure, departmentCatalogId, sectionCatalogId, jobTitleIds },
        {
          onSuccess: () => toast.success(t('organization.chart.orderSaved')),
          onError: () => void chart.refetch(),
        },
      ),
    onRemove: (job, sectionCatalogId) =>
      change(job, { kind: 'remove', structure, departmentCatalogId, sectionCatalogId }),
    onAddJob: (sectionCatalogId) => setOpen({ kind: 'addJob', sectionCatalogId }),
    onAddSection: () => setOpen({ kind: 'addSection' }),
    onRename: (section) => setOpen({ kind: 'rename', section }),
    onStop: (section) => setOpen({ kind: 'stop', section }),
    canReport,
    onReport: (_job, place) => setOpen({ kind: 'line', placeId: place.id }),
  };

  const close = (): void => setOpen(null);
  // The box the window is about, from the chart as it is now: read again, it carries the line
  // somebody else saved meanwhile. A box that is gone closes the window.
  const lineJob =
    open?.kind === 'line'
      ? jobs.find((job) => job.places.some((place) => place.id === open.placeId))
      : undefined;
  const linePlace =
    open?.kind === 'line' ? lineJob?.places.find((place) => place.id === open.placeId) : undefined;
  const withoutLine = canReport && department !== null ? boxesWithoutLine(department, jobs) : 0;

  /** One landscape sheet per department, from the chart on the page (§2.4). */
  const print = (chosen: readonly StructureDepartment[]): void => {
    // A paper is Latin for everyone, whoever prints it: built, its printed-on day included,
    // inside `withLatinFigures` (`chartPaperHtml`).
    const html = chartPaperHtml({ chosen, jobs, locale, t });
    // Opened inside the click: a tab opened later is one a popup blocker refuses.
    if (openPrintDocument(html) === null) toast.error(t('organization.chart.popupBlocked'));
    else close();
  };
  /** Each section act says what it did, as the organize board's do. */
  const doneThenClose = (message: string) => ({
    onSuccess: () => {
      toast.success(message);
      close();
    },
  });

  const header = (
    <PageHeader
      title={t('organization.chart.title')}
      breadcrumbs={[
        { label: t('organization.title'), to: '/organization' },
        { label: t('organization.chart.title') },
      ]}
      // Only over a chart on screen: the error state renders no dialog, so its buttons would do nothing.
      actions={
        !chart.isError && (twoStructures || departments.length > 0) ? (
          <div className="flex flex-wrap items-center gap-2">
            {twoStructures && <StructureSwitch value={structure} onChange={show} />}
            {departments.length > 0 && (
              <Button
                size="sm"
                variant="secondary"
                leftIcon={<PrinterIcon className="h-4 w-4" />}
                onClick={() => setOpen({ kind: 'print' })}
              >
                {t('organization.chart.print')}
              </Button>
            )}
            {departments.length > 0 && mayEdit && (
              <Button size="sm" onClick={() => setEditing((on) => !on)}>
                {editing ? t('organization.chart.doneEditing') : t('organization.chart.edit')}
              </Button>
            )}
          </div>
        ) : undefined
      }
    />
  );

  if (chart.isLoading) {
    return (
      <PageContainer>
        {header}
        <LoadingState />
      </PageContainer>
    );
  }
  if (chart.isError || chart.data === undefined) {
    return (
      <PageContainer>
        {header}
        <ErrorState error={chart.error} onRetry={() => void chart.refetch()} />
      </PageContainer>
    );
  }

  return (
    <PageContainer>
      {header}

      {departments.length === 0 || department === null || columns === null ? (
        <EmptyState
          title={t('organization.chart.empty')}
          action={
            can('department.create') ? (
              <Link
                to="/organization/departments"
                className="text-sm font-medium text-brand-700 hover:underline dark:text-brand-300"
              >
                {t('organization.chart.goToDepartments')}
              </Link>
            ) : undefined
          }
        />
      ) : (
        <>
          <DepartmentTiles
            departments={departments}
            jobCounts={jobCounts}
            selectedKey={department.key}
            onSelect={select}
            search={search}
            onSearch={setSearch}
            locale={locale}
          />

          {editing && (
            <p className="mb-3 rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-sm text-brand-700 dark:border-brand-800 dark:bg-brand-950/50 dark:text-brand-300">
              {t('organization.chart.editingBanner')}
            </p>
          )}

          {canReport && reporting.data !== undefined && (
            <ReportingNotice state={reporting.data} locale={locale} />
          )}

          <Card>
            <CardHeader
              title={t('organization.chart.structureOf', {
                name: localized(department.name, locale),
              })}
              description={[
                department.sections.length === 0
                  ? t('organization.chart.noSections')
                  : t('organization.chart.sectionsCount', { n: department.sections.length }),
                t('organization.chart.jobsCount', { n: columns.jobCount }),
                ...(department.editable
                  ? []
                  : [
                      department.departmentCatalogId === null
                        ? t('organization.chart.notEditable')
                        : t('organization.chart.stoppedInList'),
                    ]),
              ].join(' · ')}
              {...(withoutLine === 0
                ? {}
                : {
                    actions: (
                      <span className="text-xs text-amber-600 dark:text-amber-400">
                        {t(pluralKey('organization.chart.reporting.missing', locale, withoutLine), {
                          n: withoutLine,
                        })}
                      </span>
                    ),
                  })}
            />
            <CardBody>
              <ChartBoard
                department={department}
                columns={columns}
                editing={editing}
                actions={actions}
                locale={locale}
              />
            </CardBody>
          </Card>
        </>
      )}

      {open?.kind === 'print' && (
        <PrintChartDialog
          departments={departments}
          currentKey={department?.key ?? null}
          locale={locale}
          onClose={close}
          onPrint={print}
        />
      )}
      {open?.kind === 'addSection' && department !== null && (
        <AddSectionDialog
          department={department}
          locale={locale}
          pending={addSection.isPending}
          onClose={close}
          onSubmit={(name, branchIds) =>
            addSection.mutate(
              { departmentCatalogId, name, branchIds },
              doneThenClose(t('organization.chart.sectionAdded')),
            )
          }
        />
      )}
      {open?.kind === 'rename' && (
        <RenameSectionDialog
          section={open.section}
          locale={locale}
          pending={renameSection.isPending}
          onClose={close}
          onSubmit={(name) =>
            renameSection.mutate(
              {
                id: open.section.sectionCatalogId ?? '',
                body: { name, version: open.section.catalogVersion ?? 0 },
              },
              doneThenClose(t('organization.chart.sectionRenamed')),
            )
          }
        />
      )}
      {open?.kind === 'stop' && (
        <StopSectionDialog
          section={open.section}
          structure={twoStructures ? structure : null}
          locale={locale}
          pending={stopSection.isPending}
          onClose={close}
          onConfirm={() =>
            stopSection.mutate(
              {
                id: open.section.sectionCatalogId ?? '',
                body: { structure, version: open.section.catalogVersion ?? 0 },
              },
              doneThenClose(t('organization.chart.sectionStopped')),
            )
          }
        />
      )}
      {lineJob !== undefined && linePlace !== undefined && department !== null && (
        <ReportingLineDialog
          // Another version of the line is another form: what was chosen over the old one is not
          // what its author would choose over the new.
          key={`${linePlace.id}:${String(linePlace.reporting?.version ?? 0)}`}
          chart={chart.data}
          department={department}
          job={lineJob}
          place={linePlace}
          locale={locale}
          pending={setLine.isPending}
          onClose={close}
          onStale={(error) => {
            toastFailure(error);
            void chart.refetch();
          }}
          onSubmit={(line) =>
            setLine.mutate(
              { placeId: linePlace.id, body: line },
              {
                ...doneThenClose(t('organization.chart.reporting.saved')),
                onError: () => void chart.refetch(),
              },
            )
          }
        />
      )}
      {open?.kind === 'addJob' && department !== null && (
        <AddJobDialog
          chart={chart.data}
          department={department}
          sectionCatalogId={open.sectionCatalogId}
          locale={locale}
          pending={changePlaces.isPending}
          onClose={close}
          onSubmit={(jobId) => {
            const job = jobs.find((entry) => entry.id === jobId);
            if (job === undefined) return;
            change(
              job,
              {
                kind: 'add',
                structure,
                departmentCatalogId,
                sectionCatalogId: open.sectionCatalogId,
              },
              close,
            );
          }}
        />
      )}
    </PageContainer>
  );
};
