// The done pages' statement files — the workbook sheet and the printed page — are files the
// browser makes, so Latin for everyone, whoever makes them (the owner's answer C of 8 December
// 2026), though the table they are made from writes its times and durations in the reader's
// digits. The PDF's filter line names a pick as the file writes it — the duration's too.
import { describe, expect, it } from 'vitest';
import { type AtmMaintenanceDto, type AtmReplenishmentDto } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { cellValue } from '../../../shared/lib/column-filter';
import {
  ARABIC_INDIC_FIGURE,
  builtForBothReaders,
  withReaderDigits,
} from '../../../shared/lib/reader-digits-fixture';
import {
  columnFilterEntries,
  maintenanceColumns,
  replenishmentColumns,
  statementFilterLine,
} from './operation-sheet';
import { statementPdfHtml, statementWorkbookSheet, type StatementFile } from './statement-files';

const ar = (key: string, params?: Record<string, string | number>): string =>
  translate('ar', key, params);

/** Invented values only. */
const base = {
  branchId: 'b',
  machineId: 'm',
  bankName: 'SYN NBE',
  machineName: 'SYN ONE',
  zone: '',
  area: 'SYN Smouha',
  openedAt: '2026-11-02T07:23:00.000Z',
  closedAt: '2026-11-02T10:33:00.000Z',
  leaderName: 'SYN LEADER',
  openedByName: 'SYN OPENER',
  closedByName: 'SYN CLOSER',
  version: 1,
  createdAt: '2026-11-02T07:23:00.000Z',
  updatedAt: '2026-11-02T10:33:00.000Z',
};
const rep = {
  ...base,
  id: 'r1',
  machineCode: '70493',
  scheduleTime: '10:00',
} as AtmReplenishmentDto;
const maint = {
  ...base,
  id: 'm1',
  machineCode: '70494',
  serviceType: null,
  notes: null,
  referenceNumber: 'REF-1',
  source: 'manual',
  mailTicketId: null,
} as unknown as AtmMaintenanceDto;

const repFile = (): StatementFile<AtmReplenishmentDto> => ({
  kind: 'replenishment',
  sheetName: ar('atm.done.repTitle'),
  range: { from: '2026-11-01', to: '2026-11-02' },
  rows: [rep],
  columns: replenishmentColumns(ar, 'ar', 'done'),
  filterLine: '',
});

describe('the statement files', () => {
  it('write the times and the duration in Latin digits for a reader who chose Arabic-Indic', () => {
    const { latin, arabic } = builtForBothReaders(() => ({
      sheet: statementWorkbookSheet(ar, repFile()),
      page: statementPdfHtml(ar, repFile()),
    }));
    expect(arabic).toEqual(latin);
    expect(JSON.stringify(arabic)).not.toMatch(ARABIC_INDIC_FIGURE);
    expect(arabic.page).toContain('3h : 10m');
    // …while the table beside them writes the duration in the reader's digits.
    const duration = repFile().columns.find((column) => column.key === 'duration');
    expect(withReaderDigits('arab', () => duration?.text(rep, ''))).toBe('٣h : ١٠m');
  });

  it('name a duration picked in the table as the files write it, in the PDF’s filter line', () => {
    const columns = maintenanceColumns(ar, 'ar', 'done');
    const duration = columns.find((column) => column.key === 'duration');
    // The pick as the filter keeps it: the screen's text, in the reader's digits.
    const line = withReaderDigits('arab', () => {
      const picked = cellValue(duration?.text(maint, '') ?? '');
      expect(picked).toBe('٣h : ١٠m');
      return statementFilterLine(ar, 'ar', {
        banks: [],
        areas: [],
        columns: columnFilterEntries(columns, { duration: [picked] }, [maint]),
      });
    });
    expect(line).toBe(`${ar('atm.common.takenTime')}: «3h : 10m»`);
    expect(line).not.toMatch(ARABIC_INDIC_FIGURE);
  });
});
