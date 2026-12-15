// The two files of an operation table's statement — the workbook sheet and the printed page —
// built from the rows the table holds (`components/StatementExportButtons.tsx` saves and opens
// them).
//
// A file the browser makes is Latin for everyone, whoever makes it (the owner's answer C of
// 8 December 2026): the table's cells are in the reader's digits on the screen, so each file is
// built here, every cell, the title and the subtitle included, inside `withLatinFigures`.
import { withLatinFigures } from '../../../shared/lib/format';
import { type XlsxGridSheet } from '../../../shared/lib/xlsx-writer';
import { buildFleetReportHtml } from '../../fleet/lib/fleet-report-print';
import {
  statementLines,
  statementSheet,
  statementTitle,
  type AtmOperationKind,
  type SheetColumn,
} from './operation-sheet';

type Translate = (key: string, params?: Record<string, string | number>) => string;

/** What a statement is over: which table, the day or the days, its rows and columns. */
export interface StatementFile<T> {
  kind: AtmOperationKind;
  /** The workbook tab's name — the page's own title. */
  sheetName: string;
  range: { from: string; to: string };
  rows: readonly T[];
  columns: readonly SheetColumn<T>[];
  /** What narrows the table, under the printed title; '' when nothing does. */
  filterLine: string;
}

/** The statement as the workbook's one sheet. */
export const statementWorkbookSheet = <T>(t: Translate, file: StatementFile<T>): XlsxGridSheet =>
  withLatinFigures(() =>
    statementSheet({
      name: file.sheetName,
      title: statementTitle(t, file.kind, file.range),
      serialHeader: t('atm.export.serial'),
      header: file.columns.map((column) => column.header),
      // An empty cell is a filterable blank in a sheet.
      lines: statementLines(file.rows, file.columns, ''),
    }),
  );

/** The statement as the company's printed report form. */
export const statementPdfHtml = <T>(t: Translate, file: StatementFile<T>): string =>
  withLatinFigures(() =>
    buildFleetReportHtml({
      title: statementTitle(t, file.kind, file.range),
      department: t('atm.export.department'),
      subtitle: file.filterLine,
      header: file.columns.map((column) => column.header),
      // On paper an empty box reads as something left out, so it says «—».
      rows: statementLines(file.rows, file.columns, '—'),
      totals: [],
      serialHeader: t('atm.export.serial'),
      emptyLabel: t('atm.export.empty'),
      orientation: 'landscape',
    }),
  );
