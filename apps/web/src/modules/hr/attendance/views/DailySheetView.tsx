// «الحضور اليومي»: when people came as a wave, the filters, and the people as rows or as punch cards. A person's recent days open when their name is pressed. Presentational: the page owns the data.
import type { AttendanceRegistration, AttendanceSheetMethod } from '@ecms/contracts';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  ChevronEndIcon,
  ChevronStartIcon,
  CloseIcon,
  CogIcon,
  DownloadIcon,
  FingerprintIcon,
  GridIcon,
  MenuIcon,
  PhoneIcon,
  SearchIcon,
} from '../../../../shared/ui/icons';
import { FLOOR_CSS } from '../../../it/components/fp-floor';
import { SignalStyles } from '../../../it/components/fp-signal';
import { ArrivalWave } from './ArrivalWave';
import type { CameBetween } from './arrival-graph';
import { AttendanceCanvas, Sheet } from './view-parts';
import { num, timeSpan } from './view-format';
import { useViewLabels } from './view-labels';
import { PlaceColumns } from './PlaceColumns';
import { SHEET_CSS } from './sheet-look';
import { bucketName, cameIn } from '../sheet-buckets';
import { OnePerson } from './OnePerson';
import { PeopleRows } from './PeopleRows';
import { PunchCards } from './PunchCards';
import { useSheetLayout } from './sheet-layout';
import { Dropdown, SortMenu } from './toolbar';
import { STATUS_ON_CARD } from './status-light';
import { StatusTabs } from './StatusTabs';
import type { SheetFilter, SheetRow, SheetSort, SheetSortKey, SheetSummary } from './view-types';

export interface DailySheetViewProps {
  /** «الثلاثاء، 17 نوفمبر 2026», already formatted. */
  dateTitle: string;
  /** The page's own date input; it lies over the written date, so pressing that opens it. */
  dateInput: ReactNode;
  onPrevDay: () => void;
  onNextDay: () => void;
  /** Back to today; absent when today is what is shown. */
  onToday?: () => void;
  /** The one way of checking in the page is narrowed to. */
  method: AttendanceSheetMethod | null;
  onMethod: (method: AttendanceSheetMethod) => void;
  /** Only those with a way to check in, or only those with none: a link's question, taken off here. */
  registered: AttendanceRegistration | null;
  onAnyRegistration: () => void;
  /** The branch and section lists. */
  places: ReactNode;
  /** The page's search box. */
  search: ReactNode;
  /** The whole filtered day's counts; `null` until they are known. */
  summary: SheetSummary | null;
  /** Hours are in force, or the day still carries a lateness from when they were. */
  measured: boolean;
  activeFilter: SheetFilter;
  onFilter: (f: SheetFilter) => void;
  /** The time pressed on the graph. */
  came: CameBetween | null;
  onCame: (next: CameBetween | null) => void;
  /** Narrows the page to one branch, pressed where the graph is of branches. */
  onBranch: (branchId: string) => void;
  /** Takes off every filter and the search; absent when none is on. */
  onClear?: () => void;
  /** The day shown is not over yet. */
  live: boolean;
  rows: SheetRow[];
  stale: boolean;
  /** Stands in the rows' place while they load, or when they could not be read. */
  instead?: ReactNode;
  footer?: ReactNode;
  onExport?: (format: 'pdf' | 'csv') => void;
  /** Opens the report of a week or a month. */
  onPeriodReport?: () => void;
  exporting: boolean;
  onOpenEmployee: (id: string) => void;
  /** The order the rows arrived in, and how to ask for another — the server sorts the whole day. */
  sort: SheetSort;
  /** Where the hours the late are judged by are set; only for somebody who may set them. */
  hoursPage?: string;
  onSort: (by: SheetSortKey, dir: 'asc' | 'desc') => void;
}

/** The card's number: everybody who came, or the people asked for. */
const shown = (summary: SheetSummary, filter: SheetFilter): number =>
  filter === 'all' ? cameIn(summary.counts) : summary.counts[filter];

/** How many people the list is about. */
const listed = (summary: SheetSummary, filter: SheetFilter, came: CameBetween | null): number => {
  if (came !== null) {
    return (summary.graph?.arrivals ?? [])
      .filter((one) => one.slot >= came.from && one.slot < came.to)
      .reduce((sum, one) => sum + one.count, 0);
  }
  return filter === 'all' ? summary.employees : summary.counts[filter];
};

export const DailySheetView = (p: DailySheetViewProps): JSX.Element => {
  const { t } = useViewLabels();
  const { measured } = p;
  const unlinked = p.summary?.unlinked ?? null;
  const [layout, setLayout] = useSheetLayout();
  /** The one person the page is narrowed to, once it is known who. */
  const alone = p.summary?.employees === 1 && !p.stale ? (p.rows[0] ?? null) : null;
  const List = layout === 'rows' ? PeopleRows : PunchCards;
  return (
    <AttendanceCanvas fill>
      <SignalStyles />
      <style>{FLOOR_CSS + SHEET_CSS}</style>
      <div className="fps fpo ds">
        <section className="ds-stage">
          <header className="ds-top">
            <h1 className="fpo-h1">{t('dailyAttendance')}</h1>
            <div className="ds-day">
              <button
                type="button"
                className="ds-step"
                onClick={p.onPrevDay}
                aria-label={t('prevDay')}
              >
                <ChevronStartIcon className="h-5 w-5 rtl:-scale-x-100" />
              </button>
              <div className="ds-date">
                <span>{p.dateTitle}</span>
                {p.dateInput}
              </div>
              <button
                type="button"
                className="ds-step"
                onClick={p.onNextDay}
                aria-label={t('nextDay')}
              >
                <ChevronEndIcon className="h-5 w-5 rtl:-scale-x-100" />
              </button>
            </div>
            {p.onToday !== undefined && (
              <button type="button" className="ds-btn" onClick={p.onToday}>
                {t('today')}
              </button>
            )}
            {p.hoursPage !== undefined && (
              <Link className="ds-btn ds-hours" to={p.hoursPage}>
                <CogIcon className="h-[18px] w-[18px]" />
                {t('sectionHours')}
              </Link>
            )}
            {p.onExport !== undefined && (
              <div className="ds-export" aria-busy={p.exporting}>
                <Dropdown
                  trigger={
                    <>
                      <DownloadIcon className="h-4 w-4" />
                      {t('export')}
                    </>
                  }
                >
                  {(['pdf', 'csv'] as const).map((format) => (
                    <button
                      key={format}
                      type="button"
                      role="menuitem"
                      disabled={p.exporting}
                      onClick={() => p.onExport?.(format)}
                    >
                      <b>{t(format === 'pdf' ? 'exportPdf' : 'exportCsv')}</b>
                      <small>{t(format === 'pdf' ? 'exportPdfNote' : 'exportCsvNote')}</small>
                    </button>
                  ))}
                  {p.onPeriodReport !== undefined && (
                    <button type="button" role="menuitem" onClick={p.onPeriodReport}>
                      <b>{t('exportPeriod')}</b>
                      <small>{t('exportPeriodNote')}</small>
                    </button>
                  )}
                </Dropdown>
              </div>
            )}
          </header>

          {alone !== null ? (
            <OnePerson row={alone} live={p.live} />
          ) : (
            <>
              <button
                type="button"
                className="ds-say"
                aria-pressed={p.activeFilter === 'all' && p.came === null}
                onClick={() => p.onFilter('all')}
              >
                <b>{p.summary === null ? '—' : num(shown(p.summary, p.activeFilter))}</b>{' '}
                {p.summary !== null && (
                  <span>
                    {p.activeFilter !== 'all' && (
                      <strong>{t(bucketName(p.activeFilter, measured))}</strong>
                    )}
                    {p.method !== null && p.activeFilter === 'all'
                      ? t(p.method === 'phone' ? 'cameByPhone' : 'cameByFingerprint')
                      : p.activeFilter === 'all'
                        ? t('cameIn', { total: num(p.summary.employees) })
                        : t('ofEmployees', { n: num(p.summary.employees) })}
                  </span>
                )}
              </button>
              {p.summary !== null &&
                (p.summary.graph === null ? (
                  <div className="aw-none" />
                ) : p.activeFilter !== 'all' && p.summary.graph.arrivals.length === 0 ? (
                  <PlaceColumns
                    places={p.summary.graph.places}
                    color={STATUS_ON_CARD[p.activeFilter]}
                    label={t(bucketName(p.activeFilter, measured))}
                    onPick={p.onBranch}
                  />
                ) : (
                  <ArrivalWave
                    arrivals={p.summary.graph.arrivals}
                    among={p.summary.arrivals}
                    dayStart={p.summary.dayStart}
                    shiftStarts={p.summary.shiftStarts}
                    measured={measured}
                    came={p.came}
                    onCame={p.onCame}
                  />
                ))}
            </>
          )}
        </section>
        <StatusTabs
          measured={measured}
          summary={p.summary}
          active={p.activeFilter}
          onPick={p.onFilter}
        />

        <Sheet className="ds-sheet flex flex-1 flex-col">
          <div className="ds-filters">
            <label className="ds-field ds-find">
              <span>{t('searchLabel')}</span>
              {p.search}
              <SearchIcon />
            </label>
            {p.places}
            <div className="ds-field">
              <span>{t('method')}</span>
              <div className="ds-seg" role="group" aria-label={t('method')}>
                {METHODS.map(([method, key, Icon]) => (
                  <button
                    key={method}
                    type="button"
                    aria-pressed={p.method === method}
                    onClick={() => p.onMethod(method)}
                  >
                    <Icon />
                    {t(key)}
                    <b>{p.summary === null ? '—' : num(p.summary.byMethod[method])}</b>
                  </button>
                ))}
              </div>
            </div>
            {p.registered !== null && (
              <div className="ds-field">
                <span>{t('registration')}</span>
                <div className="ds-seg" role="group" aria-label={t('registration')}>
                  <button type="button" aria-pressed onClick={p.onAnyRegistration}>
                    {t(p.registered === 'none' ? 'registeredNone' : 'registeredAny')}
                    <CloseIcon />
                  </button>
                </div>
              </div>
            )}
          </div>
          <div className="ds-list">
            <h2>
              {[
                p.activeFilter === 'all'
                  ? p.came === null && t('everyone')
                  : t(bucketName(p.activeFilter, measured)),
                p.came !== null && t('cameBetween', { time: timeSpan(p.came.from, p.came.to) }),
              ]
                .filter(Boolean)
                .join(' · ')}{' '}
              {p.summary !== null && <b>{num(listed(p.summary, p.activeFilter, p.came))}</b>}
            </h2>
            {p.onClear !== undefined && (
              <button type="button" className="ds-link" onClick={p.onClear}>
                {t('clearFilters')}
              </button>
            )}
            <div className="ds-order">
              <SortMenu
                options={SORTS.filter(
                  ([key]) => measured || (key !== 'late' && key !== 'shortfall'),
                ).map(([key, labelKey]) => ({ key, label: t(labelKey) }))}
                by={p.sort.by}
                dir={p.sort.dir}
                onSort={p.onSort}
                sortByLabel={t('sortBy')}
                reverseLabel={t('reverseOrder')}
                hint={(dir) => t(dir === 'asc' ? 'sortAscending' : 'sortDescending')}
              />
            </div>
            <span className="ds-seg" role="group" aria-label={t('layout')}>
              {(['rows', 'cards'] as const).map((pick) => (
                <button
                  key={pick}
                  type="button"
                  aria-pressed={layout === pick}
                  onClick={() => setLayout(pick)}
                >
                  {pick === 'rows' ? <MenuIcon /> : <GridIcon />}
                  {t(pick)}
                </button>
              ))}
            </span>
          </div>
          {unlinked !== null && unlinked.identities > 0 && (
            <p className="ds-note">
              {t('unlinkedScans', { people: num(unlinked.identities), rows: num(unlinked.rows) })}
            </p>
          )}
          {p.instead ??
            (p.rows.length === 0 ? (
              <p className="ds-none flex-1">
                {t(p.onClear === undefined ? 'nobodyToday' : 'noRows')}
              </p>
            ) : (
              <List rows={p.rows} live={p.live} stale={p.stale} onOpen={p.onOpenEmployee} />
            ))}
          {p.footer !== undefined && <div className="ds-foot">{p.footer}</div>}
        </Sheet>
      </div>
    </AttendanceCanvas>
  );
};

const METHODS = [
  ['fingerprint', 'byFingerprint', FingerprintIcon],
  ['phone', 'byPhone', PhoneIcon],
] as const;

const SORTS: [
  SheetSortKey,
  (
    | 'arrived'
    | 'left'
    | 'hoursWorked'
    | 'lateCol'
    | 'shortfallCol'
    | 'employee'
    | 'codeCol'
    | 'status'
  ),
][] = [
  ['checkIn', 'arrived'],
  ['checkOut', 'left'],
  ['worked', 'hoursWorked'],
  ['late', 'lateCol'],
  ['shortfall', 'shortfallCol'],
  ['name', 'employee'],
  ['code', 'codeCol'],
  ['status', 'status'],
];

/** The rows in the order the list draws them (the server's order), for previous/next in the pop-up. */
export const boardOrder = (rows: SheetRow[]): SheetRow[] => rows;
