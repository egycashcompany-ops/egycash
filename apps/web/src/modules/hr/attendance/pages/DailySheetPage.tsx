// «الحضور اليومي» — one day, read from the database and drawn by `DailySheetView`.
//
// THE PAGE OWNS THE DATA AND THE CONTROLS; THE VIEW ONLY DRAWS. Every figure on the screen comes
// from the API: the counters and every row. Nothing is assumed — a day whose people have no roster
// calls nobody early or late.
//
// IT LISTS PEOPLE, NOT ROWS. `listDays` filters day DOCUMENTS, so an employee the engine has
// written no row for would be missing from the answer instead of shown as absent from work — and
// the branch servers recompute only the people who scanned, so the ones this screen exists to find
// are exactly the ones with no row. `/days/sheet` starts from the employees and resolves «لم يحضر
// بعد» / «غائب» from the clock against the hour they were due, writing nothing.
import { Children, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ATTENDANCE_SHEET_SORTS,
  AttendanceSheetMethodSchema,
  type AttendanceDayDto,
  type AttendanceSheetMethod,
  type AttendanceSheetRowDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { PageContainer } from '../../../../platform/layout/PageContainer';
import { useCan } from '../../../../platform/rbac/Can';
import { useAppSelector } from '../../../../store';
import { Button, Pagination } from '../../../../shared/ui';
import { MultiSelect } from '../../../../shared/ui/MultiSelect';
import { ErrorState } from '../../../../shared/ui/states/ErrorState';
import { LoadingState } from '../../../../shared/ui/states/LoadingState';
import { DebouncedInput } from '../../../../shared/ui/DebouncedInput';
import { Input } from '../../../../shared/ui/form';
import { getActiveBranch } from '../../../../shared/lib/api-client';
import { readList, writeList } from '../../../../shared/lib/list-param';
import { formatDate, localized } from '../../../../shared/lib/format';
import { useRememberedFilters } from '../../../../shared/lib/useRememberedFilters';
import {
  useBranchOptions,
  useDepartmentReferenceOptions,
  useSectionOptions,
} from '../../../organization/shared/references';
import { pickedInReach, readerBranchesFor } from '../../../fleet/lib/reader-branches';
import { OvertimeApprovalDialog } from '../components/OvertimeApprovalDialog';
import { DayDecisionDialog } from '../components/DayDecisionDialog';
import { attendanceSheetReport, downloadAttendanceExport } from '../api/attendance-api';
import {
  useAttendanceSheet,
  useAttendanceSheetSummary,
  useWorkingTimesInForce,
} from '../api/attendance-queries';
import { addDays } from '../components/period';
import { cairoToday, toSheetRow } from '../view-model';
import {
  boardOrder,
  DailySheetView,
  type SheetFilter,
  type SheetRow,
  type SheetSortKey,
} from '../views';
import type { CameBetween } from '../views/arrival-graph';
import { shortDuration, timeSpan } from '../views/view-format';
import { useViewLabels } from '../views/view-labels';
import { bucketOf, bucketQueries, countsOf, isBucket, isIn, MEASURED } from '../sheet-buckets';
import { buildSheetReportHtml } from '../sheet-report-print';
import { openPrintWindow, writePrintWindow } from '../../../../shared/lib/print-window';
import { PeriodReportDialog } from '../components/PeriodReportDialog';
import { arrivalsOf } from '../views/arrival-graph';
import { EmployeeQuickPanel } from '../components/EmployeeQuickPanel';
import { EmployeeFace } from '../components/EmployeeFace';
import { exportBaseName, exportedBranches, exportFileName, soleBranchName } from '../export-name';
import { carrySections, isPicked, sectionChoicesOf, sectionsWithin } from '../sheet-places';

/**
 * Remembered across visits: this screen's filters AND its order. `page` is derived, never kept.
 *
 * The order belongs here with the filters rather than being reset on every visit, for the same
 * reason the tile does: it is how a particular person reads this screen. A supervisor who
 * opens the sheet to find the shortfalls wants them first tomorrow too. The default — check-in
 * ascending — is never written to the URL, so a reader who has chosen nothing still opens on it.
 */
const REMEMBERED_FILTERS = ['branch', 'section', 'show', 'by', 'q', 'sort', 'dir'] as const;

/** The time pressed on the graph, kept in the address as «535-540». */
const readCame = (value: string | null): CameBetween | null => {
  const [from, to] = (/^(\d{1,4})-(\d{1,4})$/.exec(value ?? '') ?? []).slice(1).map(Number);
  if (from === undefined || to === undefined || from >= to || to > 1440) return null;
  return { from, to };
};

export const DailySheetPage = (): JSX.Element => {
  const t = useT();
  const words = useViewLabels();
  const label = words.t;
  const can = useCan();
  const navigate = useNavigate();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [date, setDate] = useState(cairoToday);
  // The filters live in the URL so the screen is shareable and survives a reload — and so the
  // remembered-filters hook has something to remember. Written with `replace`, because narrowing a
  // list is a view of this screen rather than a place to go Back to.
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);
  const patch = (updates: Record<string, string | null>, resetPage = true): void => {
    const next = new URLSearchParams(sp);
    for (const [name, value] of Object.entries(updates)) {
      if (value === null || value === '') next.delete(name);
      else next.set(name, value);
    }
    if (resetPage && !('page' in updates)) next.delete('page');
    setSp(next, { replace: true });
  };

  // «هنخلي كل الفلترز multi»: several branches and several sections, each ORed, as comma lists.
  // Kept to the branches this reader is being shown (their permission, then the command bar's choice):
  // one remembered from before a switch would otherwise empty the page.
  const me = useAppSelector((state) => state.auth.me);
  const reach = readerBranchesFor(me, 'attendance.view', getActiveBranch());
  const branchIds = pickedInReach(readList(sp, 'branch'), reach);
  // No `can(...)` gate: these read `/platform/<unit>/options`, which is authenticated and NOT gated
  // on `<unit>.view`.
  const branches = useBranchOptions();
  const departments = useDepartmentReferenceOptions();
  const sections = useSectionOptions(undefined);
  /** The branches a choice of sections is made in: the picked ones, else all the reader sees. */
  const within = (picked: readonly string[]): readonly string[] =>
    picked.length > 0 ? picked : (reach ?? []);
  const sectionIds = sectionsWithin(
    readList(sp, 'section'),
    sections.data ?? [],
    departments.data ?? [],
    within(branchIds),
  );
  const today = cairoToday();
  /** The day shown is not over yet. */
  const live = date >= today;
  // The tile's NAME is what the address keeps: the statuses behind «late» are not the same today as
  // on a day that is over.
  const shown = sp.get('show');
  const queries = bucketQueries(live);
  const search = sp.get('q') ?? '';
  /** Fingerprint or phone; pressing the one applied takes it off. */
  const method = AttendanceSheetMethodSchema.safeParse(sp.get('by')).data ?? null;
  const came = readCame(sp.get('at'));
  const onMethod = (next: AttendanceSheetMethod): void =>
    patch({ by: next === method ? null : next });
  /**
   * THE ORDER, IN THE URL — so a refresh, the Back button and a pasted link all keep it, which is
   * what the owner asked for. Read defensively: anything the vocabulary does not contain falls
   * back to the default rather than travelling to the server to be refused.
   */
  const askedSort: SheetSortKey = (ATTENDANCE_SHEET_SORTS as readonly string[]).includes(
    sp.get('sort') ?? '',
  )
    ? (sp.get('sort') as SheetSortKey)
    : 'checkIn';
  const onSort = (by: SheetSortKey, dir: 'asc' | 'desc'): void =>
    patch({
      // The default order is left OUT of the URL rather than written into it, so the address stays
      // clean until somebody actually changes something.
      sort: by === 'checkIn' && dir === 'asc' ? null : by,
      dir: by === 'checkIn' && dir === 'asc' ? null : dir,
    });
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);
  const setPage = (next: number): void => patch({ page: next <= 1 ? null : String(next) }, false);
  const [approving, setApproving] = useState<AttendanceDayDto | null>(null);
  const [deciding, setDeciding] = useState<AttendanceSheetRowDto | null>(null);
  const [exporting, setExporting] = useState(false);
  const [reporting, setReporting] = useState(false);
  /** The person whose pop-up is open, by id — so a refetch that reorders the board keeps them. */
  const [peek, setPeek] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  /** What both reads narrow by. The status filter is the sheet's alone — the counts never narrow. */
  const narrowed = useMemo(
    () => ({
      ...(branchIds.length === 0 ? {} : { branchId: branchIds }),
      ...(sectionIds.length === 0 ? {} : { sectionId: sectionIds }),
      ...(search === '' ? {} : { search }),
      ...(method === null ? {} : { method }),
    }),
    // Keyed by the lists' text: a fresh array each render is not a new filter.
    [branchIds.join(','), sectionIds.join(','), search, method],
  );
  const scopeFilters = useMemo(() => ({ date, ...narrowed }), [date, narrowed]);
  // Everybody's, whatever status is pressed: the counts are what the filter is chosen FROM, so pressing
  // «غائب» must not collapse every other count to zero.
  const summary = useAttendanceSheetSummary(scopeFilters, date !== '');
  const counts = summary.data;
  // Working times off, nobody is late: the tiles and orders that say so are drawn only where a day
  // still carries it, as one payroll closed before they were switched off.
  const workingTimes = useWorkingTimesInForce();
  const measured =
    workingTimes ||
    (counts !== undefined &&
      counts.cameLate + counts.cameLateDone + counts.byStatus.earlyLeave > 0);
  /** Remembered from when hours were in force, such a tile or order would open an empty page. */
  const unmeasured = counts !== undefined && !measured;
  const activeFilter: SheetFilter =
    isBucket(shown) && queries[shown].status.length > 0 && !(unmeasured && MEASURED.includes(shown))
      ? shown
      : 'all';
  const picked = activeFilter === 'all' ? null : queries[activeFilter];
  const byDefault = unmeasured && (askedSort === 'late' || askedSort === 'shortfall');
  const sortBy: SheetSortKey = byDefault ? 'checkIn' : askedSort;
  const sortDir: 'asc' | 'desc' = sp.get('dir') === 'desc' && !byDefault ? 'desc' : 'asc';
  const cameQuery = came === null ? {} : { cameFrom: came.from, cameTo: came.to };
  const filters = useMemo(
    () => ({
      ...scopeFilters,
      page,
      pageSize: 50,
      sortBy,
      sortDir,
      ...(picked ?? {}),
      ...cameQuery,
    }),
    [scopeFilters, page, sortBy, sortDir, activeFilter, live, came?.from, came?.to],
  );
  /** A file holds what is on screen: the same day, branches, sections, tile, search and order. */
  const exported = {
    from: date,
    to: date,
    sortBy,
    sortDir,
    ...narrowed,
    ...(picked ?? {}),
    ...cameQuery,
  };
  const days = useAttendanceSheet(filters, date !== '');
  // On time and late are told apart in everybody's arrivals already, so the graph has them at the press.
  // The other states are asked for.
  const arrivedAs =
    activeFilter === 'all' ||
    activeFilter === 'onTime' ||
    activeFilter === 'late' ||
    activeFilter === 'lateDone'
      ? activeFilter
      : null;
  const theirs = useAttendanceSheetSummary(
    { ...scopeFilters, ...(picked ?? {}) },
    date !== '' && arrivedAs === null,
  );
  const everyArrival = summary.data?.arrivals;
  const graph = useMemo(() => {
    if (everyArrival === undefined) return null;
    if (arrivedAs !== null) return { arrivals: arrivalsOf(everyArrival, arrivedAs), places: [] };
    // The answer before this one is about other people.
    return theirs.data === undefined || theirs.isPlaceholderData ? null : theirs.data;
  }, [everyArrival, arrivedAs, theirs.data, theirs.isPlaceholderData]);

  // Only the branches this reader is being shown, and only the sections those have.
  const branchChoices = (branches.data ?? []).filter((b) => reach === null || reach.includes(b.id));
  const sectionsIn = (picked: readonly string[]) =>
    sectionChoicesOf(sections.data ?? [], departments.data ?? [], within(picked));
  const sectionChoices = sectionsIn(branchIds);
  /** The sections follow the branches: a picked one the new branches have too stays picked. */
  const pickBranches = (next: string[]): void =>
    patch({
      branch: writeList(next),
      section: writeList(carrySections(sectionIds, sectionChoices, sectionsIn(next))),
    });

  /** Pressing the applied tile again clears back to everybody. Its people have arrivals of their own. */
  const onFilter = (next: SheetFilter): void =>
    patch({ show: next === 'all' || next === activeFilter ? null : next, at: null });
  const onCame = (next: CameBetween | null): void =>
    patch({ at: next === null ? null : `${String(next.from)}-${String(next.to)}` });
  /** Another day has other arrivals. */
  const newDay = (): void => patch({ at: null });

  const goToDay = (step: number): void => {
    setDate((current) => addDays(current, step));
    newDay();
  };

  /** The PDF is laid out in a tab of its own, opened inside the press: later, a browser would block it. */
  const printReport = async (): Promise<void> => {
    const win = openPrintWindow(label('reportWaiting'));
    if (win === null) throw new Error(label('reportBlocked'));
    try {
      const { rows: people, narrowedTo } = await attendanceSheetReport(exported);
      const held = exportedBranches(branchIds, narrowedTo);
      const names = (all: string, picked: string[]): string =>
        picked.length === 0 ? all : picked.join('، ');
      const only = [
        ...(activeFilter === 'all' ? [] : [label(activeFilter)]),
        ...(came === null ? [] : [label('cameBetween', { time: timeSpan(came.from, came.to) })]),
      ];
      writePrintWindow(
        win,
        buildSheetReportHtml(
          {
            fileName: exportBaseName(date, date, soleBranchName(held, branches.data, locale)),
            date,
            live,
            rows: people,
            only: only.length === 0 ? null : only.join(' · '),
            narrowed: [
              names(
                label('allBranches'),
                branchChoices
                  .filter((b) => held.includes(b.id))
                  .map((b) => localized(b.name, locale)),
              ),
              names(
                label('allSections'),
                sectionChoices
                  .filter((s) => isPicked(s, sectionIds))
                  .map((s) => localized(s.name, locale)),
              ),
              ...(method === null ? [] : [label(method === 'phone' ? 'byPhone' : 'byFingerprint')]),
              ...(search === '' ? [] : [`${label('searchLabel')}: ${search}`]),
            ],
          },
          { ...words, mark: t },
        ),
      );
    } catch (error) {
      win.close();
      throw error;
    }
  };

  const runExport = (format: 'pdf' | 'csv'): void => {
    // A second press while the first file is still being built would make the same day twice.
    if (exporting) return;
    setExporting(true);
    setExportError(null);
    const made =
      format === 'pdf'
        ? printReport()
        : // Named once the answer is here: only the server knows whether it kept to the branch chosen.
          downloadAttendanceExport(exported, (narrowedTo) =>
            exportFileName(
              date,
              date,
              soleBranchName(exportedBranches(branchIds, narrowedTo), branches.data, locale),
            ),
          );
    made
      .catch((error: unknown) => {
        setExportError(error instanceof Error ? error.message : String(error));
      })
      .finally(() => setExporting(false));
  };

  /** `needs` is the button for what the day is waiting on; the rest go under the line's menu. */
  const rowActions = (
    row: AttendanceSheetRowDto,
  ): { needs?: JSX.Element; actions?: JSX.Element } => {
    const day = row.day;
    // Deciding needs no day row — the commonest case for it is somebody with no row at all — but
    // a frozen day is refused by the server, so it is not offered.
    const decide =
      can('attendance.decide') && day?.frozenAt == null ? (
        <Button size="sm" variant="secondary" onClick={() => setDeciding(row)}>
          {t('attendance.decision.action')}
        </Button>
      ) : undefined;
    // The approval is offered only where it can succeed: a derived surplus (or minutes approved before
    // working times were switched off, to be lowered), an unfrozen row, and the key in hand. A line with no day row has nothing to approve — no version, no overtime.
    const approve =
      can('attendance.approveOvertime') &&
      day !== null &&
      (day.overtimeMinutes > 0 || day.approvedOvertimeMinutes > 0) &&
      day.frozenAt === null ? (
        <Button size="sm" variant="secondary" onClick={() => setApproving(day)}>
          {t('attendance.overtime.approve')}{' '}
          <bdi>{shortDuration(day.overtimeMinutes || day.approvedOvertimeMinutes)}</bdi>
        </Button>
      ) : undefined;
    const open =
      isIn('absent', row, live) || isIn('noCheckOut', row, live) || isIn('noCheckIn', row, live);
    const needs =
      day !== null && day.approvedOvertimeMinutes === 0 && approve !== undefined
        ? approve
        : open
          ? decide
          : undefined;
    const rest = [decide, approve].filter((b) => b !== undefined && b !== needs);
    return {
      ...(needs === undefined ? {} : { needs }),
      ...(rest.length === 0 ? {} : { actions: <>{Children.toArray(rest)}</> }),
    };
  };

  const filtered =
    branchIds.length + sectionIds.length > 0 ||
    activeFilter !== 'all' ||
    came !== null ||
    method !== null ||
    search !== '';
  const toRow = (row: AttendanceSheetRowDto): SheetRow => {
    const r = toSheetRow(row, { today, locale, label: t, ...rowActions(row) });
    return {
      ...r,
      bucket: bucketOf(row, live),
      // The profile photo where there is one — the same face the Employees list shows.
      avatar: <EmployeeFace id={r.id} photoFileId={r.photoFileId} name={r.name} />,
    };
  };
  const rows = (days.data?.items ?? []).map(toRow);
  const dateTitle = formatDate(`${date}T00:00:00.000Z`, locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

  return (
    // `fill`: the sheet reaches the bottom of a tall screen instead of leaving dead space
    // under it, and a screen it already overflows scrolls exactly as before.
    <PageContainer fill>
      {exportError !== null && (
        <p role="alert" className="mb-3 text-sm text-red-600">
          {exportError}
        </p>
      )}

      <DailySheetView
        dateTitle={dateTitle}
        dateInput={
          <Input
            type="date"
            value={date}
            onChange={(e) => {
              if (e.target.value === '') return;
              setDate(e.target.value);
              newDay();
            }}
            aria-label={t('attendance.daily.date')}
            dir="ltr"
            // The written date is under this box, so a press anywhere on it opens the calendar.
            onClick={(e) => e.currentTarget.showPicker()}
          />
        }
        onPrevDay={() => goToDay(-1)}
        onNextDay={() => goToDay(1)}
        {...(date === today
          ? {}
          : {
              onToday: () => {
                setDate(today);
                newDay();
              },
            })}
        method={method}
        onMethod={onMethod}
        places={
          <>
            {branchChoices.length > 1 && (
              <div className="ds-field">
                <span>{t('attendance.daily.branch')}</span>
                <MultiSelect
                  label={t('attendance.daily.branch')}
                  placeholder={t('attendanceView.allBranches')}
                  value={branchIds}
                  onChange={pickBranches}
                  options={branchChoices.map((b) => ({
                    value: b.id,
                    label: localized(b.name, locale),
                  }))}
                  showSelectedValues
                  clearable
                  fullWidth
                />
              </div>
            )}
            <div className="ds-field">
              <span>{t('attendance.daily.section')}</span>
              <MultiSelect
                label={t('attendance.daily.section')}
                placeholder={t('attendanceView.allSections')}
                value={sectionChoices.filter((s) => isPicked(s, sectionIds)).map((s) => s.key)}
                onChange={(keys) =>
                  patch({
                    section: writeList(
                      sectionChoices.filter((s) => keys.includes(s.key)).flatMap((s) => s.ids),
                    ),
                  })
                }
                options={sectionChoices.map((s) => ({
                  value: s.key,
                  label: localized(s.name, locale),
                }))}
                showSelectedValues
                clearable
                fullWidth
              />
            </div>
          </>
        }
        search={
          <DebouncedInput
            value={search}
            onValueChange={(value) => patch({ q: value })}
            placeholder={t('attendance.daily.search')}
            aria-label={t('attendance.daily.search')}
            className="w-full"
          />
        }
        summary={
          counts === undefined
            ? null
            : {
                employees: counts.total,
                counts: countsOf(counts, live),
                byMethod: counts.byMethod,
                arrivals: counts.arrivals,
                graph,
                dayStart: counts.dayStart,
                shiftStarts: counts.shiftStarts,
                // The scans this sheet CANNOT show: machine ids linked to nobody. Not part of
                // `total`, because ECMS does not know who they are — so the page has to say it.
                unlinked: counts.unlinkedScans,
              }
        }
        activeFilter={activeFilter}
        onFilter={onFilter}
        came={came}
        onCame={onCame}
        onBranch={(id) => pickBranches([id])}
        live={live}
        rows={rows}
        stale={days.isPlaceholderData}
        {...(filtered
          ? {
              onClear: () =>
                patch({ branch: null, section: null, show: null, by: null, at: null, q: null }),
            }
          : {})}
        {...(days.isError
          ? { instead: <ErrorState error={days.error} onRetry={() => void days.refetch()} /> }
          : days.isLoading
            ? { instead: <LoadingState /> }
            : {})}
        exporting={exporting}
        footer={
          days.data === undefined || days.data.meta.totalPages < 2 ? undefined : (
            <Pagination meta={days.data.meta} onPageChange={setPage} />
          )
        }
        measured={measured}
        sort={{ by: sortBy, dir: sortDir }}
        onSort={onSort}
        {...(workingTimes && can('attendance.manageWorkingHours')
          ? { hoursPage: '/hr-settings/working-hours' }
          : {})}
        {...(can('attendance.export')
          ? { onExport: runExport, onPeriodReport: () => setReporting(true) }
          : {})}
        // A POP-UP of the person's recent days, over the board; «Open profile» inside it goes on to
        // the profile's attendance tab.
        onOpenEmployee={setPeek}
      />

      {peek !== null &&
        (() => {
          const ordered = boardOrder(rows);
          const index = ordered.findIndex((r) => r.id === peek);
          return index < 0 ? null : (
            <EmployeeQuickPanel
              rows={ordered}
              index={index}
              date={date}
              dayTitle={dateTitle}
              live={live}
              onIndex={(i) => setPeek(ordered[i]?.id ?? null)}
              onOpenProfile={(id) => navigate(`/employees/${id}?tab=attendance`)}
              onClose={() => setPeek(null)}
            />
          );
        })()}

      {reporting && (
        <PeriodReportDialog
          branches={branchChoices}
          sectionsIn={sectionsIn}
          startWith={{ branchIds, sectionIds }}
          onClose={() => setReporting(false)}
        />
      )}

      {approving !== null && (
        <OvertimeApprovalDialog day={approving} onClose={() => setApproving(null)} />
      )}

      {deciding !== null && <DayDecisionDialog row={deciding} onClose={() => setDeciding(null)} />}
    </PageContainer>
  );
};
