// The ministry's own sheets, read as rows.
//
// «بيان كشف السلاح» and «بيان كشف المزاولة» arrive as Word documents, one per branch, and they
// will keep arriving that way: of the twenty-nine files the owner has sent for these registers, not
// one was a spreadsheet. So this reads `.docx`, and the button on each register takes the sheets
// that register is kept from.
//
// IT DOES NOT PARSE WORD. `modules/compliance/documents/preview.ts` already walks a document's
// `word/document.xml` into its blocks — headings, paragraphs and top-level tables, in order — with
// the zip-bomb guards and the deadline that reading an uploaded archive needs. A second walker
// would be a second place to fix the same bug, so this calls that one and maps what comes back.
//
// WHAT THE SHEETS LOOK LIKE, read from the owner's own eleven files:
//
//   · One document holds MANY TABLES — six to twenty-four of them, a page each — and every table
//     repeats the header row, so the header is skipped wherever it appears rather than once.
//   · The header is seven columns: «م · الاسم · الوظيفة · رقم الرخصة · تاريخ الاصدار ·
//     تاريخ الانتهاء · ملاحظات». The name's heading is spelled «الاسم», «الإسم» and
//     «الإســـــــــم» across the files, which is why columns are found by the FOLDED heading:
//     `normalizeArabic` takes the hamza and the kashida off and the three become one.
//   · The last column's heading is «مغادرة» instead of «ملاحظات» on the tables of people who have
//     left. That heading is the only thing that says so, so it is what marks the rows as leavers —
//     and their licences are imported like anybody else's, because the owner was explicit
//     (2026-12-24): «كل اللي ساب الشركه بردو هنحط معلوماتهه».
//   · Blank rows sit between the filled ones. A row with no name is not a row.
//
// READING THE DOCUMENT BEATS CONVERTING IT. A cell reads «اسامه محمد علي حسن محمد / اسيوط» — a
// name and the branch written beside it — and a converter turned that into «اسامه محمد علي حسن
// الاسيوطي», one word that matches nobody. Read here and handed to `readNameCell`, the same cell
// resolves to the man and his branch. On the owner's set this reader found seven people a
// conversion of the same files had lost, and lost none of its own.
import JSZip from 'jszip';
import { readDocxBlocks, previewBudget } from '../modules/compliance/documents/preview';
import { normalizeArabic } from '../modules/hr/shared/arabic';
import { type SourceRow } from './run';

/** One uploaded file: what it was called, and its bytes. */
export interface SheetFile {
  readonly name: string;
  readonly bytes: Buffer;
}

/** A sheet that could not be read at all, and why. Reported; never guessed around. */
export interface UnreadableSheet {
  readonly name: string;
  readonly reason: 'not-a-word-file' | 'no-tables';
}

/**
 * The column a heading names, by its folded text. Only the five that carry data are looked for:
 * «م» is the sheet's own serial and the register has no use for it.
 */
const COLUMNS = {
  name: ['الاسم'],
  job: ['الوظيفه'],
  licenceNumber: ['رقم الرخصه'],
  issued: ['تاريخ الاصدار'],
  expiry: ['تاريخ الانتهاء'],
  note: ['ملاحظات', 'مغادره'],
} as const satisfies Record<string, readonly string[]>;

/** The heading that says this table's people have left. */
const LEAVERS_HEADING = normalizeArabic('مغادرة');

type Column = keyof typeof COLUMNS;

/** Where each column sits in THIS table, or absent when its heading is not among the cells. */
interface Header {
  readonly at: Readonly<Partial<Record<Column, number>>>;
  /** The last column's heading was «مغادرة»: every row under it is a leaver. */
  readonly leavers: boolean;
}

/**
 * Read a row of cells as a header, or say it is not one.
 *
 * A table is only read when its header names the COLUMN THE WHOLE IMPORT TURNS ON — the name. A
 * table of something else that happens to sit in the same document is left alone rather than read
 * as licences with every field missing.
 */
const headerOf = (cells: readonly string[]): Header | null => {
  const at: Partial<Record<Column, number>> = {};
  let leavers = false;
  for (let index = 0; index < cells.length; index++) {
    const folded = normalizeArabic(cells[index] ?? '');
    if (folded === '') continue;
    for (const [column, headings] of Object.entries(COLUMNS) as [Column, readonly string[]][]) {
      if (at[column] === undefined && headings.includes(folded)) at[column] = index;
    }
    if (folded === LEAVERS_HEADING) leavers = true;
  }
  return at.name === undefined ? null : { at, leavers };
};

/** A cell's text, trimmed, or null where the sheet left it empty. */
const cellAt = (
  cells: readonly string[],
  at: Readonly<Partial<Record<Column, number>>>,
  column: Column,
): string | null => {
  const index = at[column];
  if (index === undefined) return null;
  const text = (cells[index] ?? '').trim();
  return text === '' ? null : text;
};

/**
 * The branch a file's own name says, or null.
 *
 * Matched against the branches the company actually has, folded — a sheet called «بيان كشف السلاح
 * طنطا» is Tanta's. A file whose name says no branch gets the one the operator chose on the
 * screen: the owner's own practice set has a sheet named for no branch at all, and it is 543 rows
 * of Mohandessin («بيان كشف المزاوله اللي مش جمبو بلد دا لفرع المهندسيين», 2026-12-24).
 */
export const branchInFileName = (fileName: string, branches: readonly string[]): string | null => {
  const folded = normalizeArabic(fileName.replace(/\.docx$/iu, ''));
  // WITH AND WITHOUT «ال», because the sheets and the branch list disagree about it: the file is
  // called «بيان كشف السلاح إسكندرية» and the branch is «الاسكندرية», and matching the one against
  // the other filed fifty rows under the wrong branch until this looked for both.
  const says = (branch: string): boolean => {
    const name = normalizeArabic(branch);
    if (name === '') return false;
    if (folded.includes(name)) return true;
    const bare = name.startsWith('ال') ? name.slice(2) : name;
    return bare.length >= 3 && folded.includes(bare);
  };
  // The longest match wins, so a short branch name never shadows a longer one that contains it.
  const found = branches.filter(says).sort((a, b) => b.length - a.length);
  return found[0] ?? null;
};

/** The tables of one `.docx`, or null when it is not a Word document this can open. */
const tablesOf = async (bytes: Buffer): Promise<string[][][] | null> => {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch {
    return null;
  }
  const part = zip.file('word/document.xml');
  if (part === null) return null;
  const { blocks } = readDocxBlocks(await part.async('string'), new Set(), previewBudget());
  const tables: string[][][] = [];
  for (const block of blocks) if (block.type === 'table') tables.push(block.rows);
  return tables;
};

/**
 * Every row the uploaded sheets hold, in the order they are written.
 *
 * `register` is the page the operator is standing on, not something read out of the document: the
 * weapon sheets and the practice sheets are separate files, and the page already says which is
 * meant. `fallbackBranch` is what a file whose name names no branch belongs to.
 *
 * Nothing here interprets a value. A date is carried as the sheet wrote it and parsed by
 * `dates.ts`; a name is carried whole and split by `readNameCell`. This file's whole job is
 * «which cell is which».
 */
export const readSheets = async (opts: {
  readonly files: readonly SheetFile[];
  readonly register: 'weapon' | 'practice';
  readonly branches: readonly string[];
  readonly fallbackBranch: string | null;
}): Promise<{ rows: SourceRow[]; unreadable: UnreadableSheet[] }> => {
  const rows: SourceRow[] = [];
  const unreadable: UnreadableSheet[] = [];

  for (const file of opts.files) {
    const tables = await tablesOf(file.bytes);
    if (tables === null) {
      unreadable.push({ name: file.name, reason: 'not-a-word-file' });
      continue;
    }
    const branch = branchInFileName(file.name, opts.branches) ?? opts.fallbackBranch;
    let read = 0;

    for (const table of tables) {
      // Every table repeats the header, so the header is found per table rather than once per file.
      let header: Header | null = null;
      for (const cells of table) {
        const maybe = headerOf(cells);
        if (maybe !== null) {
          header = maybe;
          continue;
        }
        if (header === null) continue; // rows before this table's header say nothing
        const name = cellAt(cells, header.at, 'name');
        if (name === null) continue; // a row with no name is not a row
        rows.push({
          register: opts.register,
          name,
          branch,
          job: cellAt(cells, header.at, 'job'),
          licenceNumber: cellAt(cells, header.at, 'licenceNumber'),
          issued: cellAt(cells, header.at, 'issued'),
          expiry: cellAt(cells, header.at, 'expiry'),
          note: cellAt(cells, header.at, 'note'),
          leaver: header.leavers,
        });
        read += 1;
      }
    }

    // A Word file this found no licence table in is reported rather than counted as zero rows: the
    // operator uploaded it meaning something, and silence would read as "there was nothing in it".
    if (read === 0) unreadable.push({ name: file.name, reason: 'no-tables' });
  }

  return { rows, unreadable };
};
