// What a person has once they open a file that the API sent: the suites of the CSV exports read one by it.
import { Readable } from 'node:stream';
import ExcelJS from 'exceljs';
import { expect } from 'vitest';

interface Sent {
  status: number;
  text: string;
}

/** What Excel would hold, the headings first: each cell the text it was sent as, an empty one ''. */
export const tableOf = async (res: Sent): Promise<string[][]> => {
  expect(res.status, res.text).toBe(200);
  const sheet = await new ExcelJS.Workbook().csv.read(Readable.from([res.text]), {
    map: (cell: string) => cell,
  });
  const rows = sheet
    .getSheetValues()
    .slice(1)
    .map((row) => (row as string[]).slice(1));
  // A row says nothing of the empty cells at its end.
  return rows.map((row) => (rows[0] ?? []).map((_, at) => row[at] ?? ''));
};

/** The same, a row for each row under the headings, its cells by the heading over them. */
export const sheetOf = async (res: Sent): Promise<Record<string, string>[]> => {
  const [headings = [], ...rows] = await tableOf(res);
  return rows.map((row) => Object.fromEntries(headings.map((name, at) => [name, row[at] ?? ''])));
};
