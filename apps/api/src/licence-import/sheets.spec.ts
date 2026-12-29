// Which cell is which, and which row is not a row.
//
// The sheets are Word documents, so the cases here build one: a `word/document.xml` with the
// tables a case is about, zipped the way Word zips it. That is the whole path the upload takes,
// rather than a stand-in for it — the reader's job is to survive what a real document does, and a
// test against a hand-made array of cells would not have caught the header repeating per table.
//
// Every name is synthetic, per the header of `scripts/check-secrets.mjs`.
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { branchInFileName, readSheets } from './sheets';

const BRANCHES = ['المهندسين', 'طنطا', 'اسيوط', 'اكتوبر', 'الاسكندرية', 'بورسعيد', 'الشروق'];

const HEADER = [
  'م',
  'الإســـــــــم',
  'الوظيفة',
  'رقم الرخصة',
  'تاريخ الاصدار',
  'تاريخ الانتهاء',
  'ملاحظات',
];
const LEAVERS_HEADER = [...HEADER.slice(0, 6), 'مغادرة'];

/** One `<w:tc>` — a cell holding one paragraph of text. */
const cell = (text: string): string =>
  `<w:tc><w:p><w:r><w:t xml:space="preserve">${text
    .replace(/&/gu, '&amp;')
    .replace(/</gu, '&lt;')}</w:t></w:r></w:p></w:tc>`;

const tableXml = (rows: readonly (readonly string[])[]): string =>
  `<w:tbl>${rows.map((row) => `<w:tr>${row.map(cell).join('')}</w:tr>`).join('')}</w:tbl>`;

/** A Word document holding the given tables, as the bytes an upload would carry. */
const docx = async (...tables: readonly (readonly (readonly string[])[])[]): Promise<Buffer> => {
  const zip = new JSZip();
  zip.file(
    'word/document.xml',
    `<?xml version="1.0"?><w:document xmlns:w="x"><w:body>${tables
      .map(tableXml)
      .join('')}</w:body></w:document>`,
  );
  return await zip.generateAsync({ type: 'nodebuffer' });
};

const read = async (
  bytes: Buffer,
  over: Partial<Parameters<typeof readSheets>[0]> = {},
): ReturnType<typeof readSheets> =>
  await readSheets({
    files: [{ name: 'بيان كشف المزاولة طنطا.docx', bytes }],
    register: 'practice',
    branches: BRANCHES,
    fallbackBranch: null,
    ...over,
  });

describe('readSheets', () => {
  it('reads a row under the header into the fields the register needs', async () => {
    const bytes = await docx([
      HEADER,
      ['1', 'حامل تجريبي اول', 'أخصائى', '100/1', '15/3/2025', '31/12/2027', 'مؤمنة'],
    ]);
    const { rows } = await read(bytes);
    expect(rows).toEqual([
      {
        register: 'practice',
        name: 'حامل تجريبي اول',
        branch: 'طنطا',
        job: 'أخصائى',
        licenceNumber: '100/1',
        issued: '15/3/2025',
        expiry: '31/12/2027',
        note: 'مؤمنة',
        leaver: false,
      },
    ]);
  });

  it('carries a date exactly as the sheet wrote it', async () => {
    // `dates.ts` is what reads a date; this file must not «tidy» one on the way past.
    const bytes = await docx([
      HEADER,
      ['1', 'حامل تجريبي اول', '', '', '7/10/2020', 'إعفاء ق . م', ''],
    ]);
    const { rows } = await read(bytes);
    expect(rows[0]?.issued).toBe('7/10/2020');
    expect(rows[0]?.expiry).toBe('إعفاء ق . م');
  });

  it.each([['الاسم'], ['الإسم'], ['الإســـــــــم']])(
    'finds the name column whose heading is spelled %s',
    async (heading) => {
      const bytes = await docx([
        ['م', heading, 'الوظيفة', 'رقم الرخصة', 'تاريخ الاصدار', 'تاريخ الانتهاء', 'ملاحظات'],
        ['1', 'حامل تجريبي اول', '', '', '', '', ''],
      ]);
      const { rows } = await read(bytes);
      expect(rows).toHaveLength(1);
      expect(rows[0]?.name).toBe('حامل تجريبي اول');
    },
  );

  it('skips the header of EVERY table, not just the first', async () => {
    // One document holds a table per page and repeats the header on each. Skipping it once would
    // file every later header as a licence held by somebody called «الإسم».
    const bytes = await docx(
      [HEADER, ['1', 'حامل تجريبي اول', '', '', '', '', '']],
      [HEADER, ['1', 'حامل تجريبي تاني', '', '', '', '', '']],
      [HEADER, ['1', 'حامل تجريبي تالت', '', '', '', '', '']],
    );
    const { rows } = await read(bytes);
    expect(rows.map((row) => row.name)).toEqual([
      'حامل تجريبي اول',
      'حامل تجريبي تاني',
      'حامل تجريبي تالت',
    ]);
  });

  it('does not read a row with no name', async () => {
    // Blank rows sit between the filled ones in every sheet the owner has sent.
    const bytes = await docx([
      HEADER,
      ['1', '', '', '', '', '', ''],
      ['2', 'حامل تجريبي اول', '', '', '', '', ''],
      ['3', '   ', '', '', '', '', ''],
    ]);
    const { rows } = await read(bytes);
    expect(rows).toHaveLength(1);
  });

  it('marks a «مغادرة» table’s rows as leavers, and keeps their licences', async () => {
    // The heading is the only thing that says they have left, and their licences are imported all
    // the same: «كل اللي ساب الشركه بردو هنحط معلوماتهه» (2026-12-24).
    const bytes = await docx(
      [HEADER, ['1', 'حامل تجريبي اول', '', '100/1', '', '', '']],
      [LEAVERS_HEADER, ['1', 'حامل تجريبي تاني', '', '200/1', '', '', 'وفاة']],
    );
    const { rows } = await read(bytes);
    expect(rows.map((row) => [row.name, row.leaver])).toEqual([
      ['حامل تجريبي اول', false],
      ['حامل تجريبي تاني', true],
    ]);
    expect(rows[1]?.licenceNumber).toBe('200/1');
  });

  it('leaves a table that is not a licence table alone', async () => {
    const bytes = await docx(
      [
        ['البند', 'العدد'],
        ['أجهزة', '4'],
      ],
      [HEADER, ['1', 'حامل تجريبي اول', '', '', '', '', '']],
    );
    const { rows } = await read(bytes);
    expect(rows.map((row) => row.name)).toEqual(['حامل تجريبي اول']);
  });

  it('puts the register the page asked for on every row', async () => {
    const bytes = await docx([HEADER, ['1', 'حامل تجريبي اول', '', '', '', '', '']]);
    const { rows } = await read(bytes, { register: 'weapon' });
    expect(rows[0]?.register).toBe('weapon');
  });

  it('falls back to the branch the operator chose when the file name names none', async () => {
    const bytes = await docx([HEADER, ['1', 'حامل تجريبي اول', '', '', '', '', '']]);
    const { rows } = await read(bytes, {
      files: [{ name: 'بيان كشف المزاولة.docx', bytes }],
      fallbackBranch: 'المهندسين',
    });
    expect(rows[0]?.branch).toBe('المهندسين');
  });

  it('reports a file that is not a Word document instead of reading nothing from it', async () => {
    const { rows, unreadable } = await read(Buffer.from('not a zip'));
    expect(rows).toEqual([]);
    expect(unreadable).toEqual([
      { name: 'بيان كشف المزاولة طنطا.docx', reason: 'not-a-word-file' },
    ]);
  });

  it('reports a Word file holding no licence table', async () => {
    // The operator uploaded it meaning something; silence would read as "there was nothing in it".
    const bytes = await docx([
      ['البند', 'العدد'],
      ['أجهزة', '4'],
    ]);
    const { rows, unreadable } = await read(bytes);
    expect(rows).toEqual([]);
    expect(unreadable[0]?.reason).toBe('no-tables');
  });
});

describe('branchInFileName', () => {
  it.each([
    ['بيان كشف السلاح طنطا.docx', 'طنطا'],
    ['بيان كشف المزاولة --أسيوط.docx', 'اسيوط'],
    ['بيان كشف المزاولة - إكتوبر.docx', 'اكتوبر'],
    ['بيان كشف المزاولة -الشروق.docx', 'الشروق'],
    ['بيان كشف المزاولة -بورسعيد.docx', 'بورسعيد'],
  ])('reads %s as %s', (fileName, branch) => {
    expect(branchInFileName(fileName, BRANCHES)).toBe(branch);
  });

  it('matches a branch the sheet writes without its «ال»', () => {
    // THE BUG THIS PINS. The file is «… إسكندرية» and the branch is «الاسكندرية»; matching one
    // against the other filed fifty rows under the wrong branch.
    expect(branchInFileName('بيان كشف السلاح إسكندرية.docx', BRANCHES)).toBe('الاسكندرية');
  });

  it('says nothing for a file whose name names no branch', () => {
    expect(branchInFileName('بيان كشف المزاولة.docx', BRANCHES)).toBeNull();
  });
});
