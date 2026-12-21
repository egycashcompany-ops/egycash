// Reading the old applicants' workbook: its first visible sheet, in memory, under caps
// (`shared/xlsx/one-sheet-zip.ts`, the same intake as the bank-branch and fuel-card sheets).
// Errors name a column or a limit, never a cell's content: the sheet is people's names.
import { Readable } from 'node:stream';
import {
  ErrorCodes,
  PAST_APPLICATIONS_IMPORT_MAX_ROWS,
  type ApiErrorDetail,
} from '@ecms/contracts';
import { AppError } from '../../../../shared/errors';
import {
  reduceToOneSheet,
  type OneSheetZipErrors,
  type OneSheetZipLimits,
} from '../../../../shared/xlsx/one-sheet-zip';
import { decodeXstring, readSlices } from '../../../../shared/xlsx/stream-text';
import { roleOfHeader, type PastSheetLine, type PastSheetRole } from './past-application-rows';

const MB = 1024 * 1024;
const LIMITS: OneSheetZipLimits = {
  workbookBytes: 2 * MB,
  relsBytes: 2 * MB,
  stylesBytes: 10 * MB,
  sharedStringsBytes: 20 * MB,
  sheetBytes: 50 * MB,
};
const TIME_MS = 30_000;
const HEADER_SEARCH_ROWS = 10;
const MAX_COLUMNS = 100;
const CHUNK_BYTES = 64 * 1024;

const refuse = (message: string, code: string, detail = message): AppError => {
  const details: ApiErrorDetail[] = [{ field: 'file', code, message: detail }];
  return new AppError(ErrorCodes.VALIDATION_FAILED, 422, message, { details });
};
const unreadable = (): AppError => refuse('not a readable .xlsx workbook', 'UNREADABLE');
const tooLarge = (what: string): AppError =>
  refuse('the sheet is larger than this import takes', 'TOO_LARGE', what);
const ZIP_ERRORS: OneSheetZipErrors = {
  unreadable,
  tooLarge,
  missingSheet: () => refuse('the workbook has no visible sheet', 'MISSING_SHEET'),
};

const cellText = (value: unknown): string => {
  if (typeof value === 'string') return decodeXstring(value).trim();
  if (typeof value === 'number') return String(value);
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? '' : value.toISOString().slice(0, 10);
  }
  if (typeof value !== 'object' || value === null) return '';
  const cell = value as { richText?: { text?: unknown }[]; result?: unknown; text?: unknown };
  if (Array.isArray(cell.richText)) {
    return cell.richText
      .map((part) => cellText(part.text))
      .join('')
      .trim();
  }
  return cellText(cell.result ?? cell.text);
};

interface Layout {
  roles: Map<number, PastSheetRole>;
  /** Untitled columns: what is typed there is a note that ran past the notes column. */
  untitled: Set<number>;
}

const layoutOf = (cells: readonly string[]): Layout | null => {
  const roles = new Map<number, PastSheetRole>();
  const bound = new Set<PastSheetRole>();
  const untitled = new Set<number>();
  for (let i = 0; i < MAX_COLUMNS; i += 1) {
    const text = cells[i] ?? '';
    if (text === '') {
      untitled.add(i);
      continue;
    }
    const role = roleOfHeader(text);
    if (role !== null && !bound.has(role)) {
      roles.set(i, role);
      bound.add(role);
    }
  }
  return bound.has('fullName') ? { roles, untitled } : null;
};

export interface PastSheet {
  sheetName: string;
  lines: PastSheetLine[];
}

export const readPastSheet = async (buffer: Buffer): Promise<PastSheet> => {
  const deadline = Date.now() + TIME_MS;
  const reduced = await reduceToOneSheet(buffer, 'firstVisible', LIMITS, deadline, ZIP_ERRORS, {
    joinInlineRuns: true,
  });
  const { default: ExcelJS } = await import('exceljs');
  const source = Readable.from(readSlices(reduced.buffer, CHUNK_BYTES));
  const reader = new ExcelJS.stream.xlsx.WorkbookReader(source, {
    sharedStrings: 'cache',
    hyperlinks: 'ignore',
    styles: 'ignore',
    worksheets: 'emit',
    entries: 'emit',
  });
  const lines: PastSheetLine[] = [];
  let layout: Layout | null = null;
  try {
    sheet: for await (const worksheet of reader) {
      for await (const streamed of worksheet) {
        if (Date.now() > deadline) throw tooLarge('time');
        const { number, values } = streamed as unknown as { number: number; values: unknown };
        const cells = (Array.isArray(values) ? values : []).slice(1, MAX_COLUMNS + 1);
        if (layout === null) {
          if (number > HEADER_SEARCH_ROWS) break sheet;
          layout = layoutOf(Array.from(cells, cellText));
          continue;
        }
        const read: PastSheetLine['values'] = {};
        const extra: string[] = [];
        // `Array.from`, not `forEach`: an empty cell is a hole in what ExcelJS hands over.
        Array.from(cells, cellText).forEach((text, i) => {
          if (text === '') return;
          const role = layout?.roles.get(i);
          if (role !== undefined) read[role] = text;
          else if (layout?.untitled.has(i) === true) extra.push(text);
        });
        if (extra.length > 0) read.notes = [read.notes ?? '', ...extra].filter(Boolean).join(' — ');
        if (Object.keys(read).length === 0) continue;
        if (lines.length >= PAST_APPLICATIONS_IMPORT_MAX_ROWS) throw tooLarge('rows');
        lines.push({ row: number, values: read });
      }
      break;
    }
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw unreadable();
  } finally {
    source.destroy();
  }
  if (layout === null) {
    throw refuse('no header row names the column «الاسم»', 'MISSING_HEADER', 'الاسم');
  }
  return { sheetName: reduced.sheetName, lines };
};
