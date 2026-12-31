// A table sheet's opt-in look — «تعديل شكل استخراج الـ Excel» → «الui يعنى مش الداتا» (owner,
// 2026-12-08), the owner's «الشكل 2». Three things are held here:
//   1. a book with no look is the file it always was: the byte pins below were taken from main's
//      writer (09d65ab5, unchanged on b5826c18) before the look existed, for the callers
//      `xlsx-writer.spec.ts` does not pin — a grid sheet (ATM's REP. TAPE), a grid beside a table,
//      and a money table with totals (Operations' reports). The Fleet book's pin stays in
//      `xlsx-writer.spec.ts`;
//   2. the look changes the look and not the data: every cell keeps its value and its type;
//   3. what the look adds is there: the header's colour, the borders and the band, the frozen
//      header, the filter arrows, the print setup, the fitted widths, the tints, and the day
//      format of a date column (`[$-409]yyyy/mm/dd`).
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  DAY_FORMAT,
  LOOK_BRAND,
  buildXlsx,
  buildXlsxBook,
  excelDaySerial,
  textWidth,
  type XlsxGridSheet,
  type XlsxSheet,
  type XlsxTableLook,
} from './xlsx-writer';

const HERE = dirname(fileURLToPath(import.meta.url));

/** The parts of a STORED zip (the writer never deflates), by name. */
const parts = async (blob: Blob): Promise<Map<string, string>> => {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const out = new Map<string, string>();
  let at = 0;
  while (view.getUint32(at, true) === 0x04034b50) {
    const size = view.getUint32(at + 18, true);
    const nameLength = view.getUint16(at + 26, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 30, at + 30 + nameLength));
    const start = at + 30 + nameLength;
    out.set(name, new TextDecoder().decode(bytes.subarray(start, start + size)));
    at = start + size;
  }
  return out;
};

const blobSha = async (blob: Blob): Promise<string> =>
  createHash('sha256')
    .update(new Uint8Array(await blob.arrayBuffer()))
    .digest('hex');

const sheetOf = async (blob: Blob, n = 1): Promise<string> =>
  (await parts(blob)).get(`xl/worksheets/sheet${String(n)}.xml`) ?? '';

/** Every cell: its column, its row moved up by `shift`, its type and what it holds — no style. */
const cellsOf = (xml: string, shift = 0): string[] =>
  [...xml.matchAll(/<c r="([A-Z]+)(\d+)" s="\d+"(?: t="(\w+)")?(?:\/>|>(.*?)<\/c>)/gsu)].map(
    (m) => `${m[1] ?? ''}${String(Number(m[2]) - shift)} ${m[3] ?? 'n'} ${m[4] ?? ''}`,
  );

/** The style id of the cell at `ref`. */
const styleAt = (xml: string, ref: string): number =>
  Number(new RegExp(`<c r="${ref}" s="(\\d+)"`, 'u').exec(xml)?.[1] ?? -1);

/** Every `<xf>` of `cellXfs`, in id order. */
const xfs = (styles: string): string[] =>
  [...(/<cellXfs[^>]*>(.*)<\/cellXfs>/u.exec(styles)?.[1] ?? '').matchAll(/<xf .*?<\/xf>/gu)].map(
    (m) => m[0],
  );
const listOf = (styles: string, tag: 'font' | 'fill' | 'border'): string[] =>
  [
    ...(new RegExp(`<${tag}s count="\\d+">(.*?)</${tag}s>`, 'u').exec(styles)?.[1] ?? '').matchAll(
      new RegExp(`<${tag}>.*?</${tag}>|<${tag}/>`, 'gu'),
    ),
  ].map((m) => m[0]);

// ── 1. The other callers' books are the files they were ─────────────────────────────────────────

const GRID: XlsxGridSheet = {
  kind: 'grid',
  name: 'REP. TAPE',
  rightToLeft: false,
  font: 'tahoma10',
  columns: [
    { index: 3, width: 40 },
    { index: 2, width: 15 },
  ],
  merges: ['B6:C6', 'D4:E4'],
  cells: [
    { row: 7, col: 3, value: 'location', style: 'head' },
    { row: 7, col: 2, value: 'Reference', style: 'head' },
    { row: 4, col: 4, value: 46322, style: 'dateLong' },
    { row: 8, col: 12, value: 800000, style: 'totalInt' },
    { row: 8, col: 2, value: 'BRKN9001' },
  ],
};
const MONEY_TABLE: XlsxSheet = {
  name: 'تقرير: الفروع',
  serialHeader: 'م',
  header: ['الفرع', 'العدد', 'المبلغ'],
  rows: [
    ['فرع أ', 3, 1500.5],
    ['فرع ب', 0, ''],
  ],
  totals: ['الإجمالي', 3, 1500.5],
  moneyColumns: [2],
};

/** Taken from main's writer (09d65ab5), before the look. */
const MAIN = {
  grid: 'bface4547b8f577866c1ac5331949c5fc7ccd7de682d24811c3cbebf85ca9366',
  gridAndTable: 'ae91c4cbe7ffba1aadfce503ad802ad04775e5e1f280f50ec3bb29b6e812b27b',
  moneyTable: '47f57d6f229c0f29733c6cfab664be8f66121d6307c40b52d0efe2c8e677646f',
} as const;

describe('a book with no look is the file it always was', () => {
  it('a grid sheet, a grid beside a table, and a money table with totals: byte for byte', async () => {
    expect(await blobSha(buildXlsxBook([GRID]))).toBe(MAIN.grid);
    expect(await blobSha(buildXlsxBook([GRID, MONEY_TABLE]))).toBe(MAIN.gridAndTable);
    expect(await blobSha(buildXlsx(MONEY_TABLE))).toBe(MAIN.moneyTable);
  });

  it('writes none of the look’s parts', async () => {
    const book = await parts(buildXlsx(MONEY_TABLE));
    const sheet = book.get('xl/worksheets/sheet1.xml') ?? '';
    for (const part of ['<pane', '<autoFilter', '<pageSetup', '<sheetPr', '<mergeCells']) {
      expect(sheet, part).not.toContain(part);
    }
    expect(book.get('xl/workbook.xml')).not.toContain('definedNames');
    expect(book.get('xl/styles.xml')).not.toContain(LOOK_BRAND);
    expect(book.get('xl/styles.xml')).not.toContain(DAY_FORMAT);
  });
});

// ── 2. The look changes the look, not the data ─────────────────────────────────────────────────

const VEHICLES: XlsxSheet = {
  name: 'السيارات',
  serialHeader: 'م',
  header: ['النوع', 'الكود', 'الحالة', 'ملاحظة طويلة', 'المبلغ'],
  rows: [
    ['تويوتا هايس', '9900001', 'نشطة', 'نص طويل يتكرر '.repeat(8).trim(), 1500.5],
    ['', '9900002', 'خارج الخدمة', '', 0],
    ['مرسيدس', '9900003', 'مكهنة', 'ثالث', 12],
  ],
  moneyColumns: [4],
};
const TONES: NonNullable<XlsxTableLook['tones']> = [
  [undefined, undefined, 'success'],
  [undefined, undefined, 'warning', undefined, 'danger'],
  [undefined, 'info', 'neutral'],
];
/** The same sheet with a day column (F): two days and a blank, the second one tinted. */
const DATED: XlsxSheet = {
  ...VEHICLES,
  header: [...VEHICLES.header, 'انتهاء الترخيص'],
  rows: [
    [...(VEHICLES.rows[0] ?? []), excelDaySerial('2027-08-31')],
    [...(VEHICLES.rows[1] ?? []), excelDaySerial('2026-12-08')],
    [...(VEHICLES.rows[2] ?? []), ''],
  ],
};
const DATED_LOOK: XlsxTableLook = {
  tones: [[], [undefined, undefined, undefined, undefined, undefined, 'danger'], []],
  dateColumns: [5],
};

describe('the look changes the look, not the data', () => {
  it('every cell keeps its value and its type, with tints and without', async () => {
    const before = cellsOf(await sheetOf(buildXlsx(VEHICLES)));
    expect(before).toHaveLength(4 * 6);
    for (const look of [{}, { tones: TONES }]) {
      expect(cellsOf(await sheetOf(buildXlsx({ ...VEHICLES, look })))).toEqual(before);
    }
  });

  it('a day column keeps its serials as numbers, and its blank as a blank cell', async () => {
    const before = cellsOf(await sheetOf(buildXlsx(DATED)));
    const after = cellsOf(await sheetOf(buildXlsx({ ...DATED, look: DATED_LOOK })));
    expect(after).toEqual(before);
    expect(after.filter((cell) => cell.startsWith('G'))).toEqual([
      'G1 inlineStr <is><t xml:space="preserve">انتهاء الترخيص</t></is>',
      `G2 n <v>${String(excelDaySerial('2027-08-31'))}</v>`,
      `G3 n <v>${String(excelDaySerial('2026-12-08'))}</v>`,
      'G4 n ',
    ]);
  });

  it('…and so do a totals row and a signature block', async () => {
    const withEnds: XlsxSheet = {
      ...VEHICLES,
      totals: ['الإجمالي', '', '', '', 1512.5],
      trailer: [['القائم بالأعمال', '', 'مدير إدارة الحركة']],
    };
    const before = cellsOf(await sheetOf(buildXlsx(withEnds)));
    const after = cellsOf(await sheetOf(buildXlsx({ ...withEnds, look: {} })));
    expect(after).toEqual(before);
  });

  it('the sheet’s name and the parts of the book stay the same', async () => {
    const plain = await parts(buildXlsx(VEHICLES));
    const look = await parts(buildXlsx({ ...VEHICLES, look: {} }));
    expect([...look.keys()]).toEqual([...plain.keys()]);
    expect(look.get('[Content_Types].xml')).toBe(plain.get('[Content_Types].xml'));
    expect(look.get('xl/workbook.xml')).toContain(
      '<sheet name="السيارات" sheetId="1" r:id="rId1"/>',
    );
  });
});

// ── 3. What the look adds ──────────────────────────────────────────────────────────────────────

describe('what the look adds', () => {
  const build = async (look: XlsxTableLook) => {
    const book = await parts(buildXlsx({ ...VEHICLES, look }));
    return {
      sheet: book.get('xl/worksheets/sheet1.xml') ?? '',
      styles: book.get('xl/styles.xml') ?? '',
      workbook: book.get('xl/workbook.xml') ?? '',
    };
  };

  it('keeps the table’s six formats at ids 0–5', async () => {
    const plain = (await parts(buildXlsx(VEHICLES))).get('xl/styles.xml') ?? '';
    const { styles } = await build({});
    expect(xfs(styles).slice(0, 6)).toEqual(xfs(plain));
  });

  it('the header: the company’s indigo, white bold text, wrapped, centred, taller', async () => {
    const { sheet, styles } = await build({});
    const head = xfs(styles)[styleAt(sheet, 'A1')] ?? '';
    const fonts = listOf(styles, 'font');
    const fills = listOf(styles, 'fill');
    const fontId = Number(/fontId="(\d+)"/u.exec(head)?.[1]);
    const fillId = Number(/fillId="(\d+)"/u.exec(head)?.[1]);
    expect(fills[fillId]).toContain(`<fgColor rgb="${LOOK_BRAND}"/>`);
    expect(fonts[fontId]).toBe(
      '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>',
    );
    expect(head).toContain('<alignment horizontal="center" vertical="center" wrapText="1"/>');
    expect(sheet).toContain('<row r="1" ht="32" customHeight="1">');
    // The whole header row wears it.
    for (const ref of ['A1', 'B1', 'F1'])
      expect(styleAt(sheet, ref), ref).toBe(styleAt(sheet, 'A1'));
  });

  it('is the --brand-700 of the web theme', () => {
    const css = readFileSync(join(HERE, '../../styles.css'), 'utf8');
    const rgb = /--brand-700:\s*(\d+) (\d+) (\d+);/u.exec(css);
    expect(rgb).not.toBeNull();
    const hex = [rgb?.[1], rgb?.[2], rgb?.[3]]
      .map((c) => Number(c).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();
    expect(LOOK_BRAND).toBe(`FF${hex}`);
  });

  it('a thin light border round every cell, centred both ways, long text wrapped', async () => {
    const { sheet, styles } = await build({});
    const borders = listOf(styles, 'border');
    expect(borders).toHaveLength(3);
    expect(borders[2]).toBe(
      '<border><left style="thin"><color rgb="FFCBD5E1"/></left><right style="thin"><color rgb="FFCBD5E1"/></right><top style="thin"><color rgb="FFCBD5E1"/></top><bottom style="thin"><color rgb="FFCBD5E1"/></bottom><diagonal/></border>',
    );
    for (const ref of ['A1', 'A2', 'E2', 'D3', 'F4']) {
      const xf = xfs(styles)[styleAt(sheet, ref)] ?? '';
      expect(xf, ref).toContain('borderId="2"');
      expect(xf, ref).toContain('vertical="center" wrapText="1"');
    }
  });

  it('a light band on every second row; money keeps its two decimals', async () => {
    const { sheet, styles } = await build({});
    const fills = listOf(styles, 'fill');
    const fillOf = (ref: string): string =>
      fills[Number(/fillId="(\d+)"/u.exec(xfs(styles)[styleAt(sheet, ref)] ?? '')?.[1])] ?? '';
    expect(fillOf('B2')).toBe('<fill><patternFill patternType="none"/></fill>');
    expect(fillOf('B3')).toContain('<fgColor rgb="FFEEF2FF"/>');
    expect(fillOf('B4')).toBe('<fill><patternFill patternType="none"/></fill>');
    expect(xfs(styles)[styleAt(sheet, 'F2')]).toContain('numFmtId="2"');
    expect(xfs(styles)[styleAt(sheet, 'E2')]).toContain('numFmtId="0"');
  });

  it('the header frozen, the sheet still right to left', async () => {
    const { sheet } = await build({});
    expect(sheet).toContain(
      '<sheetView rightToLeft="1" workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView>',
    );
  });

  it('Excel’s filter arrows on the header, over the rows and no further', async () => {
    const { sheet, workbook } = await build({});
    expect(sheet).toContain('<autoFilter ref="A1:F4"/>');
    expect(workbook).toContain(
      '<definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">\'السيارات\'!$A$1:$F$4</definedName>',
    );
  });

  it('printed landscape, one page wide, the header on every page', async () => {
    const { sheet, workbook } = await build({});
    expect(sheet).toContain('<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>');
    expect(sheet).toContain(
      '<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>',
    );
    expect(sheet).toContain('<printOptions horizontalCentered="1"/>');
    expect(workbook).toContain(
      '<definedName name="_xlnm.Print_Titles" localSheetId="0">\'السيارات\'!$1:$1</definedName>',
    );
    // The schema's order: sheetData, autoFilter, mergeCells, printOptions, pageMargins, pageSetup.
    const order = ['<sheetData>', '<autoFilter', '<printOptions', '<pageMargins', '<pageSetup'];
    const at = order.map((part) => sheet.indexOf(part));
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });

  it('each column as wide as what it holds, within six and forty-two, the arrow beside the header', async () => {
    const { sheet } = await build({});
    const widths = [
      ...sheet.matchAll(/<col min="(\d+)" max="\d+" width="(\d+)" customWidth="1"\/>/gu),
    ].map((m) => Number(m[2]));
    expect(widths).toHaveLength(6);
    // «م»: one figure → the minimum.
    expect(widths[0]).toBe(6);
    // «تويوتا هايس»: ten Arabic letters and a space → 10 × 1.2 + 1 + 2 = 15.
    expect(widths[1]).toBe(15);
    // «9900001» asks for 7 + 2; its header «الكود» for 5 × 1.2, the filter arrow's 2, and 2 → 10.
    expect(widths[2]).toBe(10);
    // The long note stops at the maximum and wraps.
    expect(widths[4]).toBe(42);
    // Money: «1500.50» asks for 7 + 2, but its header «المبلغ» for 6 × 1.2 + 2 + 2 → 12.
    expect(widths[5]).toBe(12);
  });

  it('a money cell is as wide as its two decimals', async () => {
    const sheet = await sheetOf(
      buildXlsx({
        name: 'مبالغ',
        serialHeader: 'م',
        header: ['م'],
        rows: [[1500]],
        moneyColumns: [0],
        look: {},
      }),
    );
    // «1500.00»: seven figures + 2 → 9. Written as «1500» it would ask for 4 + 2 → 6; its header
    // «م» for 1.2 + the arrow's 2 + 2 → 6.
    expect(Number(/<col min="2" max="2" width="(\d+)"/u.exec(sheet)?.[1])).toBe(9);
  });

  it('a totals row: bold, bordered, money still in two decimals', async () => {
    const book = await parts(
      buildXlsx({ ...VEHICLES, totals: ['الإجمالي', '', '', '', 1512.5], look: {} }),
    );
    const sheet = book.get('xl/worksheets/sheet1.xml') ?? '';
    const styles = book.get('xl/styles.xml') ?? '';
    const fonts = listOf(styles, 'font');
    // Three cars, so the totals are row 5; B5 holds the label, F5 the money.
    for (const ref of ['B5', 'F5']) {
      const xf = xfs(styles)[styleAt(sheet, ref)] ?? '';
      expect(fonts[Number(/fontId="(\d+)"/u.exec(xf)?.[1])], ref).toBe(
        '<font><b/><sz val="11"/><name val="Calibri"/></font>',
      );
      expect(xf, ref).toContain('fillId="0"');
      expect(xf, ref).toContain('borderId="2"');
    }
    expect(xfs(styles)[styleAt(sheet, 'F5')]).toContain('numFmtId="2"');
    expect(xfs(styles)[styleAt(sheet, 'B5')]).toContain('numFmtId="0"');
  });

  it('a header of several words may take two lines, never three', async () => {
    const sheet = await sheetOf(
      buildXlsx({ ...VEHICLES, header: ['تاريخ الانضمام للأسطول'], rows: [['x']], look: {} }),
    );
    const width = Number(/<col min="2" max="2" width="(\d+)"/u.exec(sheet)?.[1]);
    // «تاريخ الانضمام» (5 + 1 + 8 letters → 16.6) over «للأسطول» (8.4): + arrow 2 + pad 2 → 21.
    expect(width).toBe(21);
  });

  it('a mark that takes no room is not counted', () => {
    // A direction mark has no width; nor has a vowel mark.
    expect(textWidth('08\u200F/12\u200F/2026')).toBe(10);
    expect(textWidth('م\u064F')).toBe(1.2);
    expect(textWidth('AB 12')).toBe(5);
  });

  it('the tints: a tone’s light fill under its darker text, on that cell only', async () => {
    const { sheet, styles } = await build({ tones: TONES });
    const fonts = listOf(styles, 'font');
    const fills = listOf(styles, 'fill');
    const look = (ref: string): { font: string; fill: string } => {
      const xf = xfs(styles)[styleAt(sheet, ref)] ?? '';
      return {
        font: fonts[Number(/fontId="(\d+)"/u.exec(xf)?.[1])] ?? '',
        fill: fills[Number(/fillId="(\d+)"/u.exec(xf)?.[1])] ?? '',
      };
    };
    // Row 2 is the first car; column D is `rows[r][2]` (the serial is A).
    expect(look('D2')).toEqual({
      font: '<font><sz val="11"/><color rgb="FF047857"/><name val="Calibri"/></font>',
      fill: '<fill><patternFill patternType="solid"><fgColor rgb="FFD1FAE5"/><bgColor indexed="64"/></patternFill></fill>',
    });
    // Every tone, its fill and its text (Badge.tsx's light colours).
    const tinted = (rgb: string): string =>
      `<font><sz val="11"/><color rgb="${rgb}"/><name val="Calibri"/></font>`;
    expect(look('D3')).toEqual({
      font: tinted('FF92400E'), // amber-800
      fill: '<fill><patternFill patternType="solid"><fgColor rgb="FFFEF3C7"/><bgColor indexed="64"/></patternFill></fill>',
    });
    expect(look('F3')).toEqual({
      font: tinted('FFB91C1C'), // red-700
      fill: '<fill><patternFill patternType="solid"><fgColor rgb="FFFEE2E2"/><bgColor indexed="64"/></patternFill></fill>',
    });
    expect(look('C4')).toEqual({
      font: tinted('FF0369A1'), // sky-700
      fill: '<fill><patternFill patternType="solid"><fgColor rgb="FFE0F2FE"/><bgColor indexed="64"/></patternFill></fill>',
    });
    expect(look('D4')).toEqual({
      font: tinted('FF334155'), // slate-700
      fill: '<fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/><bgColor indexed="64"/></patternFill></fill>',
    });
    // Money keeps its format under a tint.
    expect(xfs(styles)[styleAt(sheet, 'F3')]).toContain('numFmtId="2"');
    // An untinted cell keeps its band: row 3 is the banded one.
    expect(look('B3').fill).toContain('FFEEF2FF');
    expect(look('B2').fill).toBe('<fill><patternFill patternType="none"/></fill>');
  });

  it('a day column: a real date, shown yyyy/mm/dd in Latin figures, tinted or not', async () => {
    const book = await parts(buildXlsx({ ...DATED, look: DATED_LOOK }));
    const sheet = book.get('xl/worksheets/sheet1.xml') ?? '';
    const styles = book.get('xl/styles.xml') ?? '';
    expect(DAY_FORMAT).toBe('[$-409]yyyy/mm/dd');
    expect(styles).toContain(
      '<numFmts count="1"><numFmt numFmtId="165" formatCode="[$-409]yyyy/mm/dd"/></numFmts>',
    );
    const fills = listOf(styles, 'fill');
    for (const ref of ['G2', 'G3', 'G4']) {
      const xf = xfs(styles)[styleAt(sheet, ref)] ?? '';
      expect(xf, ref).toContain('numFmtId="165"');
      expect(xf, ref).toContain('applyNumberFormat="1"');
      expect(xf, ref).toContain('borderId="2"');
    }
    // The run-out licence keeps its red under the format; the others keep the band (or none).
    const fillOf = (ref: string): string =>
      fills[Number(/fillId="(\d+)"/u.exec(xfs(styles)[styleAt(sheet, ref)] ?? '')?.[1])] ?? '';
    expect(fillOf('G3')).toContain('FFFEE2E2');
    expect(fillOf('G2')).toBe('<fill><patternFill patternType="none"/></fill>');
    expect(fillOf('G4')).toBe('<fill><patternFill patternType="none"/></fill>');
    // Every other column keeps the general format (money its two decimals).
    expect(xfs(styles)[styleAt(sheet, 'B2')]).toContain('numFmtId="0"');
    expect(xfs(styles)[styleAt(sheet, 'F2')]).toContain('numFmtId="2"');
    // The filter covers the day column like any other.
    expect(sheet).toContain('<autoFilter ref="A1:G4"/>');
  });

  it('a day column is as wide as the day it shows, not its serial', async () => {
    const sheet = await sheetOf(
      buildXlsx({
        name: 'أيام',
        serialHeader: 'م',
        header: ['يوم'],
        rows: [[excelDaySerial('2027-08-31')]],
        look: { dateColumns: [0] },
      }),
    );
    // «2027/08/31»: ten figures and slashes + 2 → 12. Its serial, five figures, would ask for 7;
    // its header «يوم» for 3 × 1.2 + the arrow's 2 + 2 → 8.
    expect(Number(/<col min="2" max="2" width="(\d+)"/u.exec(sheet)?.[1])).toBe(12);
  });

  it('a look with no day column still declares the format, and uses it nowhere', async () => {
    const book = await parts(buildXlsx({ ...VEHICLES, look: {} }));
    const styles = book.get('xl/styles.xml') ?? '';
    const sheet = book.get('xl/worksheets/sheet1.xml') ?? '';
    const used = new Set([...sheet.matchAll(/ s="(\d+)"/gu)].map((m) => Number(m[1])));
    for (const id of used) expect(xfs(styles)[id], String(id)).not.toContain('numFmtId="165"');
  });

  it('a sheet to fill in has text columns, its serial aside, and changes no other book', async () => {
    const plain = await parts(buildXlsx({ ...VEHICLES, look: {} }));
    const book = await parts(buildXlsx({ ...VEHICLES, rows: [], look: { textColumns: true } }));
    const cols = [
      ...(book.get('xl/worksheets/sheet1.xml') ?? '').matchAll(/<col min="(\d+)"[^>]*>/gu),
    ].map(([tag, at]) => [Number(at), /style="(\d+)"/u.exec(tag)?.[1]] as const);
    expect(cols).toHaveLength(VEHICLES.header.length + 1);
    const formats = xfs(book.get('xl/styles.xml') ?? '');
    for (const [at, style] of cols) {
      if (at === 1) expect(style).toBeUndefined();
      else expect(formats[Number(style)]).toContain('numFmtId="49"');
    }
    // Declared after every other format, and only here.
    expect(formats.slice(0, -1)).toEqual(xfs(plain.get('xl/styles.xml') ?? ''));
    expect(plain.get('xl/worksheets/sheet1.xml')).not.toContain('style=');
  });

  it('beside a grid sheet: the grid keeps its sheet and its ids, the look follows them', async () => {
    const book = await parts(buildXlsxBook([GRID, { ...VEHICLES, look: {} }]));
    const gridAlone = await parts(buildXlsxBook([GRID]));
    expect(book.get('xl/worksheets/sheet1.xml')).toBe(gridAlone.get('xl/worksheets/sheet1.xml'));
    const styles = book.get('xl/styles.xml') ?? '';
    const gridXfs = xfs(gridAlone.get('xl/styles.xml') ?? '');
    expect(xfs(styles).slice(0, gridXfs.length)).toEqual(gridXfs);
    // The grid's date format keeps its id; the day format follows it.
    expect(styles).toContain(
      '<numFmts count="2"><numFmt numFmtId="164" formatCode="[$-409]d/mmm/yy;@"/><numFmt numFmtId="165" formatCode="[$-409]yyyy/mm/dd"/></numFmts>',
    );
    const sheet = book.get('xl/worksheets/sheet2.xml') ?? '';
    expect(styleAt(sheet, 'A1')).toBe(gridXfs.length);
    // Sheet-local names count from 0: the look sheet is the second, and both names are its own.
    const workbook = book.get('xl/workbook.xml') ?? '';
    expect(workbook).toContain(
      '<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="1" hidden="1">\'السيارات\'!$A$1:$F$4</definedName><definedName name="_xlnm.Print_Titles" localSheetId="1">\'السيارات\'!$1:$1</definedName></definedNames>',
    );
    expect(workbook).not.toContain('localSheetId="0"');
  });
});
