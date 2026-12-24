// The daily board's pop-up, with its data: one person's recent days, read from the SAME endpoints
// and turned into days by the SAME `toEmployeeDay` as their profile, so the pop-up and the profile
// can never tell two stories. The period ends on the board's date, or is any two dates the reader picks.
// The PDF and the CSV hold that period.
import { useMemo, useState } from 'react';
import { useCan } from '../../../../platform/rbac/Can';
import { openPrintWindow, writePrintWindow } from '../../../../shared/lib/print-window';
import { attendanceEmployeeReport, downloadEmployeeAttendance } from '../api/attendance-api';
import { buildEmployeeReportHtml } from '../employee-report-print';
import { exportBaseName, exportFileName } from '../export-name';
import { useViewLabels } from '../views/view-labels';
import type {
  AttendanceEmployeeDayDto,
  AttendanceEmployeeSummaryDto,
  Locale,
} from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { useAppSelector } from '../../../../store';
import {
  useAttendanceEmployeePeriod,
  useAttendanceEmployeeSummary,
  useWorkingTimesInForce,
} from '../api/attendance-queries';
import { cairoToday, datesBetween, toEmployeeDay } from '../view-model';
import { EmployeeQuickView, type EmployeeDay, type QuickViewKpis, type SheetRow } from '../views';
import { addDays, MAX_PERIOD_DAYS, type PeriodRange } from './period';
import { PunchPlaceDialog, type OpenedPunch } from '../mobile/components/PunchPlaceDialog';
import { useEmployeePhotoUrl } from '../../employee-management/employees/api/employee-photo';

type QuickPeriod = '7' | '14' | '30';

export const EmployeeQuickPanel = ({
  rows,
  index,
  date,
  dayTitle,
  live,
  onIndex,
  onOpenProfile,
  onClose,
}: {
  /** The board's rows as shown, so previous/next walk the same order the reader sees. */
  rows: SheetRow[];
  index: number;
  /** The board's date: a ready period ends on it. */
  date: string;
  dayTitle: string;
  live: boolean;
  onIndex: (i: number) => void;
  onOpenProfile: (id: string) => void;
  onClose: () => void;
}): JSX.Element | null => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const words = useViewLabels();
  const can = useCan();
  const [period, setPeriod] = useState<QuickPeriod>('7');
  /** Two dates of the reader's own; they stand until a ready choice is pressed. */
  const [dates, setDates] = useState<PeriodRange | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [placed, setPlaced] = useState<OpenedPunch | null>(null);
  const row = rows[index];
  const { from, to } = dates ?? { from: addDays(date, -(Number(period) - 1)), to: date };
  const params = useMemo(() => ({ from, to, employeeId: row?.id ?? '' }), [from, to, row?.id]);
  const days = useAttendanceEmployeePeriod(params, row !== undefined);
  const summary = useAttendanceEmployeeSummary(params, row !== undefined);
  const photo = useEmployeePhotoUrl(row?.id ?? '', row?.photoFileId ?? null);
  const workingTimes = useWorkingTimesInForce();
  if (row === undefined) return null;

  const today = cairoToday();

  /** Oldest first. */
  const toDays = (read: readonly AttendanceEmployeeDayDto[]): EmployeeDay[] => {
    const byDate = new Map(read.map((d) => [d.date.slice(0, 10), d]));
    return datesBetween(from, to).map((d) =>
      toEmployeeDay(d, byDate.get(d) ?? null, {
        today,
        label: t,
        locale,
        onShowPlace: (scan) => setPlaced({ scan, name: row.name }),
      }),
    );
  };
  const toKpis = (
    s: AttendanceEmployeeSummaryDto,
    read: readonly AttendanceEmployeeDayDto[],
  ): QuickViewKpis => ({
    daysPresent: s.daysPresent,
    daysExpected: s.daysExpected,
    lateDays: s.lateDays,
    lateDoneDays: s.lateDoneDays,
    lateMinutesTotal: s.lateMinutesTotal,
    absentDays: s.absentDays,
    // Somebody who has not checked out today is still at work.
    incompleteDays:
      s.incompleteDays -
      read.filter((d) => d.date.slice(0, 10) === today && d.status === 'checkedIn').length,
    shortfallTotal: s.shortfallMinutesTotal,
    avgWorked: s.avgWorkedMinutes,
  });

  /** The other end follows when the two would cross, or hold more days than one request may. */
  const onDates = (next: { from?: string; to?: string }): void => {
    const longest = MAX_PERIOD_DAYS - 1;
    if (next.from !== undefined) {
      const start = next.from > today ? today : next.from;
      const last = addDays(start, longest);
      setDates({ from: start, to: to < start ? start : to > last ? last : to });
    } else if (next.to !== undefined) {
      const end = next.to > today ? today : next.to;
      const first = addDays(end, -longest);
      setDates({ from: from > end ? end : from < first ? first : from, to: end });
    }
  };

  /** Laid out in a tab opened inside the press: later, a browser would block it. */
  const printRecord = async (): Promise<void> => {
    const win = openPrintWindow(words.t('reportWaiting'));
    if (win === null) throw new Error(words.t('reportBlocked'));
    try {
      const report = await attendanceEmployeeReport({ employeeId: row.id, from, to });
      writePrintWindow(
        win,
        buildEmployeeReportHtml(
          {
            fileName: exportBaseName(from, to, row.code),
            name: row.name,
            about: [row.code, row.jobTitle, row.department, row.branch].filter(
              (one): one is string => typeof one === 'string' && one !== '',
            ),
            period: { from, to },
            kpis: toKpis(report.summary, report.days),
            days: toDays(report.days),
            today,
          },
          words,
        ),
      );
    } catch (error) {
      win.close();
      throw error;
    }
  };
  const onExport = (format: 'pdf' | 'csv'): void => {
    if (exporting) return;
    setExporting(true);
    setExportError(null);
    const made =
      format === 'pdf'
        ? printRecord()
        : downloadEmployeeAttendance(
            { employeeId: row.id, from, to },
            exportFileName(from, to, row.code),
          );
    made
      .catch((error: unknown) => {
        setExportError(error instanceof Error ? error.message : String(error));
      })
      .finally(() => setExporting(false));
  };

  return (
    <>
      {/* First, so that when both close together it gives the page's scroll back first. */}
      {placed !== null && (
        <PunchPlaceDialog punch={placed} overPopUp onClose={() => setPlaced(null)} />
      )}
      <EmployeeQuickView
        workingTimes={workingTimes}
        row={{ ...row, photoUrl: photo.url }}
        dayTitle={dayTitle}
        live={live}
        position={{
          index,
          total: rows.length,
          onPrev: index > 0 ? () => onIndex(index - 1) : null,
          onNext: index < rows.length - 1 ? () => onIndex(index + 1) : null,
        }}
        period={{
          value: dates === null ? period : '',
          options: [
            { value: '7', label: t('attendanceView.last7', { n: 7 }) },
            { value: '14', label: t('attendanceView.last14', { n: 14 }) },
            { value: '30', label: t('attendance.period.last30', { n: 30 }) },
          ],
          onChange: (v) => {
            setPeriod(v as QuickPeriod);
            setDates(null);
          },
          from,
          to,
          max: today,
          onDates,
        }}
        kpis={
          summary.data === undefined || days.data === undefined
            ? null
            : toKpis(summary.data, days.data)
        }
        days={days.data === undefined ? [] : toDays(days.data).reverse()}
        {...(can('attendance.export') ? { onExport } : {})}
        exporting={exporting}
        exportError={exportError}
        loading={days.isLoading || summary.isLoading}
        onOpenProfile={() => onOpenProfile(row.id)}
        onClose={onClose}
      />
    </>
  );
};
