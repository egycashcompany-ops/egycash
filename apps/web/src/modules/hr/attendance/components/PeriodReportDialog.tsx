// «تقرير أسبوع أو شهر»: some days of some branches, departments and sections, as a PDF with a line for each person or a
// CSV with a line for each of their days. It opens on what the page is narrowed to and changes nothing there.
import { useState } from 'react';
import type { Locale, OrgUnitOptionDto } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { useAppSelector } from '../../../../store';
import { DownloadIcon } from '../../../../shared/ui/icons';
import { formatDate, localized } from '../../../../shared/lib/format';
import { openPrintWindow, writePrintWindow } from '../../../../shared/lib/print-window';
import { attendancePeriodReport, downloadAttendanceExport } from '../api/attendance-api';
import { useWorkingTimesInForce } from '../api/attendance-queries';
import { exportBaseName, exportedBranches, exportFileName, soleBranchName } from '../export-name';
import { buildPeriodReportHtml } from '../period-report-print';
import { placeChoices, placeNames, type Places, type PlaceUnits } from '../sheet-places';
import { DatesBetween } from '../views/EmployeeQuickView';
import { SheetWindow } from '../views/SheetWindow';
import { useViewLabels } from '../views/view-labels';
import { PlacePickers } from './PlacePickers';
import { addDays, cairoToday, periodRange, type PeriodRange } from './period';

/** The server's cap for a report of many people. */
const MOST_DAYS = 92;

export const PeriodReportDialog = ({
  branches,
  units,
  startWith,
  onClose,
}: {
  /** The branches this reader is being shown. */
  branches: readonly OrgUnitOptionDto[];
  units: PlaceUnits;
  startWith: Places;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const words = useViewLabels();
  const label = words.t;
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const today = cairoToday();
  const workingTimes = useWorkingTimesInForce();
  const ready: [string, PeriodRange][] = [
    [label('last7', { n: 7 }), { from: addDays(today, -6), to: today }],
    [t('attendance.period.thisMonth'), periodRange('thisMonth', today)],
    [t('attendance.period.lastMonth'), periodRange('lastMonth', today)],
  ];
  const [range, setRange] = useState<PeriodRange>(() => periodRange('thisMonth', today));
  /** The reader asked for dates of their own. */
  const [ownDates, setOwnDates] = useState(false);
  const [places, setPlaces] = useState(startWith);
  const { branchIds, departmentIds, sectionIds } = places;
  const [making, setMaking] = useState<'pdf' | 'csv' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const tooLong = (Date.parse(range.to) - Date.parse(range.from)) / 86_400_000 > MOST_DAYS;
  /** The other end follows when the two would cross. */
  const setEnd = (end: 'from' | 'to', value: string): void => {
    if (value === '') return;
    const day = value > today ? today : value;
    setRange((now) =>
      end === 'from'
        ? { from: day, to: now.to < day ? day : now.to }
        : { from: now.from > day ? day : now.from, to: day },
    );
  };

  const query = {
    ...range,
    ...(branchIds.length === 0 ? {} : { branchId: branchIds }),
    ...(departmentIds.length === 0 ? {} : { departmentId: departmentIds }),
    ...(sectionIds.length === 0 ? {} : { sectionId: sectionIds }),
  };
  const branchOf = (narrowedTo: string | null): string | undefined =>
    soleBranchName(exportedBranches(branchIds, narrowedTo), [...branches], locale);

  /** Laid out in a tab opened inside the press: later, a browser would block it. */
  const print = async (): Promise<void> => {
    const win = openPrintWindow(label('reportWaiting'));
    if (win === null) throw new Error(label('reportBlocked'));
    try {
      const { employees, narrowedTo } = await attendancePeriodReport(query);
      const held = exportedBranches(branchIds, narrowedTo);
      writePrintWindow(
        win,
        buildPeriodReportHtml(
          {
            fileName: exportBaseName(range.from, range.to, branchOf(narrowedTo)),
            period: range,
            narrowed: placeNames(
              branches.filter((b) => held.includes(b.id)).map((b) => localized(b.name, locale)),
              places,
              placeChoices(places, units),
              (unit) => localized(unit.name, locale),
              { branches: label('allBranches'), departments: label('allDepartments') },
            ),
            people: employees,
            workingTimes,
          },
          words,
        ),
      );
    } catch (failure) {
      win.close();
      throw failure;
    }
  };
  const make = (format: 'pdf' | 'csv'): void => {
    setMaking(format);
    setError(null);
    (format === 'pdf'
      ? print()
      : downloadAttendanceExport(query, (narrowedTo) =>
          exportFileName(range.from, range.to, branchOf(narrowedTo)),
        )
    )
      .catch((failure: unknown) =>
        setError(failure instanceof Error ? failure.message : String(failure)),
      )
      .finally(() => setMaking(null));
  };

  const day = (iso: string): string =>
    formatDate(`${iso}T00:00:00Z`, locale, {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });

  return (
    <SheetWindow
      title={label('exportPeriod')}
      about={label('reportPeriod', { from: day(range.from), to: day(range.to) })}
      lists
      onClose={onClose}
      footer={
        <div className="dsq-get">
          {(['pdf', 'csv'] as const).map((format) => (
            <button
              key={format}
              type="button"
              aria-busy={making === format}
              disabled={tooLong || making !== null}
              onClick={() => make(format)}
            >
              <DownloadIcon />
              <span>
                <b>{label(format === 'pdf' ? 'exportPdf' : 'exportCsv')}</b>
                <small>{label(format === 'pdf' ? 'reportPdfNote' : 'reportCsvNote')}</small>
              </span>
            </button>
          ))}
        </div>
      }
    >
      <section>
        <h3>{label('reportDays')}</h3>
        <div className="dsq-pick" role="group" aria-label={label('reportDays')}>
          {ready.map(([name, one]) => (
            <button
              key={name}
              type="button"
              aria-pressed={!ownDates && one.from === range.from && one.to === range.to}
              onClick={() => {
                setOwnDates(false);
                setRange(one);
              }}
            >
              {name}
            </button>
          ))}
          <button type="button" aria-pressed={ownDates} onClick={() => setOwnDates(true)}>
            {label('otherDates')}
          </button>
        </div>
        {ownDates && (
          <DatesBetween
            from={range.from}
            to={range.to}
            max={today}
            onDates={(next) => {
              if (next.from !== undefined) setEnd('from', next.from);
              if (next.to !== undefined) setEnd('to', next.to);
            }}
          />
        )}
        {tooLong && (
          <p role="alert" className="dsq-error">
            {label('reportTooLong')}
          </p>
        )}
      </section>
      <section>
        <h3>{label('reportWhere')}</h3>
        <div className="dsq-where">
          <PlacePickers branches={branches} units={units} picked={places} onPick={setPlaces} />
        </div>
        {error !== null && (
          <p role="alert" className="dsq-error">
            {error}
          </p>
        )}
      </section>
    </SheetWindow>
  );
};
