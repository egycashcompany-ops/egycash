// «Excel» and «PDF» on the four operation tables — the statement of what the table holds,
// «بيان تغذية/صيانة ماكينات الصراف الآلي عن يوم … / عن الفترة من … إلى …» (2026-10-27).
//
// THE TABLE'S ROWS, AS THEY ARE ON SCREEN. Every one of these tables is already whole in the
// browser (`lib/whole-board.ts`), so the files are made from the rows in hand — the day view, the
// filters and the reader's order already applied — with no second read that could disagree with
// what the reader was looking at.
//
// ONE PAIR OF BUTTONS, ONE WORKBOOK WRITER, ONE REPORT FORM. The buttons are the IT registers'
// (`RegisterExportButtons`: one file at a time, the spinner, the failure named); the workbook is
// the app's own `.xlsx` writer (`shared/lib/xlsx-writer.ts`, a grid sheet: the title above the
// table) and the printed page the company's report form under Fleet, which needed it first — the
// IT registers reuse it the same way.
import { useT } from '../../../platform/localization/useT';
import { saveBlob } from '../../../shared/lib/api-client';
import { openPrintDocument } from '../../../shared/lib/print-window';
import { buildXlsxBook } from '../../../shared/lib/xlsx-writer';
import { RegisterExportButtons } from '../../it/components/RegisterExportButtons';
import { statementFileName, type AtmOperationKind, type SheetColumn } from '../lib/operation-sheet';
import { statementPdfHtml, statementWorkbookSheet } from '../lib/statement-files';

export const StatementExportButtons = <T,>({
  kind,
  name,
  sheetName,
  range,
  rows,
  columns,
  filterLine,
}: {
  kind: AtmOperationKind;
  /** Which table — `data-export` / `data-print` on the buttons. */
  name: string;
  /** The workbook tab's name — the page's own title. */
  sheetName: string;
  /** The day or days the statement is «عن». */
  range: { from: string; to: string };
  /** The table's rows, in its order. */
  rows: readonly T[];
  columns: readonly SheetColumn<T>[];
  /** What narrows the table, under the printed title; '' when nothing does. */
  filterLine: string;
}): JSX.Element => {
  const t = useT();
  const file = { kind, sheetName, range, rows, columns, filterLine };

  // Both files are built inside `withLatinFigures` (`lib/statement-files.ts`): Latin for everyone,
  // whoever makes them — the same columns the table shows in the reader's digits.
  const excel = (): Promise<void> => {
    saveBlob(buildXlsxBook([statementWorkbookSheet(t, file)]), statementFileName(t, kind, range));
    return Promise.resolve();
  };

  const pdf = (): Promise<boolean> => {
    const win = openPrintDocument(statementPdfHtml(t, file));
    return Promise.resolve(win !== null);
  };

  return <RegisterExportButtons name={name} onExcel={excel} onPdf={pdf} />;
};
