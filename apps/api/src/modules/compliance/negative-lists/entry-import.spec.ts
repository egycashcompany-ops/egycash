import JSZip from 'jszip';
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { type ComplianceEntryField, type ComplianceEntryValues } from '@ecms/contracts';
import { AppError } from '../../../shared/errors';
import { entryFacts } from './entry-rules';
import { listOfHeadings, planList, readLists, type SheetList } from './entry-import';
import { type StoredRow } from './entry.repository';

type Cell = string | { serial: number };
interface Sheet {
  name: string;
  rows: Cell[][];
  hidden?: boolean;
}

const escape = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const letter = (column: number): string => String.fromCharCode(65 + column);

/** A workbook as Excel lays one out, its cells inline; style 1 prints a serial as a date. */
const workbook = async (sheets: readonly Sheet[]): Promise<Buffer> => {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<Types/>');
  zip.file(
    'xl/workbook.xml',
    `<workbook xmlns:r="r"><sheets>${sheets
      .map(
        (sheet, i) =>
          `<sheet name="${sheet.name}" sheetId="${i + 1}"${sheet.hidden === true ? ' state="hidden"' : ''} r:id="rId${i + 1}"/>`,
      )
      .join('')}</sheets></workbook>`,
  );
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<Relationships>${sheets
      .map((_, i) => `<Relationship Id="rId${i + 1}" Target="worksheets/sheet${i + 1}.xml"/>`)
      .join('')}</Relationships>`,
  );
  zip.file(
    'xl/styles.xml',
    '<styleSheet><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>',
  );
  sheets.forEach((sheet, i) => {
    const rows = sheet.rows
      .map(
        (cells, r) =>
          `<row r="${r + 1}">${cells
            .map((cell, c) =>
              typeof cell === 'string'
                ? `<c r="${letter(c)}${r + 1}" t="inlineStr"><is><t>${escape(cell)}</t></is></c>`
                : `<c r="${letter(c)}${r + 1}" s="1"><v>${cell.serial}</v></c>`,
            )
            .join('')}</row>`,
      )
      .join('');
    zip.file(
      `xl/worksheets/sheet${i + 1}.xml`,
      `<worksheet><sheetData>${rows}</sheetData></worksheet>`,
    );
  });
  return zip.generateAsync({ type: 'nodebuffer' });
};

const refusal = async (buffer: Buffer): Promise<string | undefined> => {
  try {
    await readLists(buffer);
    return undefined;
  } catch (error) {
    return error instanceof AppError ? error.details?.[0]?.code : 'other';
  }
};

describe('which list a sheet is', () => {
  it('is told by its headings, however they are spelled and in whatever order', () => {
    const found = listOfHeadings(['م', 'الجنسيه ', 'الإسم', 'رقم القضية', 'الرقم القومى']);
    expect(found?.list).toBe('persons');
    expect(Object.fromEntries(found?.columns ?? [])).toEqual({
      nationality: 1,
      name: 2,
      caseNo: 3,
      nationalId: 4,
    });
    expect(listOfHeadings(['اسم الكيان', 'الدولة'])?.list).toBe('entities');
    expect(listOfHeadings(['اسم الشخص الاعتباري', 'المقر'])?.list).toBe('companies');
  });

  it('reads a heading past the note written under it', () => {
    const found = listOfHeadings([
      'اسم الكيان',
      'الاسم بالإنجليزية (الصيغة الأساسية)\nترجمة غير رسمية',
      'الاسم بلغة البلد / الأجنبي\nترجمة غير رسمية',
    ]);
    expect(Object.fromEntries(found?.columns ?? [])).toEqual({ name: 0, nameEn: 1, nameLocal: 2 });
  });

  it('is none for a sheet with a name column alone, or with none', () => {
    expect(listOfHeadings(['الاسم', 'الوظيفة'])).toBeNull();
    expect(listOfHeadings(['رقم القضية', 'الجنسية'])).toBeNull();
  });
});

describe('a workbook read as the lists', () => {
  it('reads each list under its headings, past a title, and names the sheets it does not know', async () => {
    const read = await readLists(
      await workbook([
        {
          name: 'أشخاص',
          rows: [
            ['الاسم ', 'الرقم القومي', 'تاريخ النشر'],
            ['اسم  تجريبي', '**********0001', { serial: 43216 }],
            ['', '', ''],
            ['اسم آخر', '', '1/2/2020\n مد القرار '],
          ],
        },
        {
          name: 'كيانات',
          rows: [['قائمة الكيانات'], ['م', 'اسم الكيان', 'الدولة'], ['1', 'كيان', 'مصر'], ['2']],
        },
        { name: 'ملاحظات', rows: [['نص حر']] },
        {
          name: 'سري',
          hidden: true,
          rows: [
            ['الاسم', 'الجنسية'],
            ['مخفي', 'مصري'],
          ],
        },
      ]),
    );
    expect(read.unknownSheets).toEqual(['ملاحظات']);
    expect(read.lists).toEqual([
      {
        list: 'persons',
        sheets: ['أشخاص'],
        rows: [
          {
            sheet: 'أشخاص',
            row: 2,
            // A real date cell is written day first, as the text cells are.
            values: { name: 'اسم تجريبي', nationalId: '**********0001', publishedOn: '26/4/2018' },
          },
          {
            sheet: 'أشخاص',
            row: 4,
            values: { name: 'اسم آخر', nationalId: null, publishedOn: '1/2/2020\nمد القرار' },
          },
        ],
      },
      {
        list: 'entities',
        sheets: ['كيانات'],
        // The row that holds a serial number and nothing else is no row.
        rows: [{ sheet: 'كيانات', row: 3, values: { name: 'كيان', country: 'مصر' } }],
      },
    ]);
  });

  it('reads a workbook that writes its letters by number and its sheets by their full path', async () => {
    const byNumber = (text: string): string =>
      [...text].map((letterOf) => `&#${letterOf.codePointAt(0)};`).join('');
    const zip = await JSZip.loadAsync(
      await workbook([{ name: 'ورقة', rows: [['HEADINGS'], ['VALUES']] }]),
    );
    const row = (at: number, cells: string[]): string =>
      `<row r="${at}">${cells
        .map(
          (text, c) =>
            `<c r="${letter(c)}${at}" t="inlineStr"><is><t>${byNumber(text)}</t></is></c>`,
        )
        .join('')}</row>`;
    zip.file(
      'xl/worksheets/sheet1.xml',
      `<worksheet><sheetData>${row(1, ['الاسم', 'الرقم القومي'])}${row(2, ['اسم تجريبي', '1'])}</sheetData></worksheet>`,
    );
    zip.file(
      'xl/_rels/workbook.xml.rels',
      '<Relationships><Relationship Id="rId1" Target="/xl/worksheets/sheet1.xml"/></Relationships>',
    );
    const { lists } = await readLists(await zip.generateAsync({ type: 'nodebuffer' }));
    expect(lists[0]?.rows[0]?.values).toMatchObject({ name: 'اسم تجريبي', nationalId: '1' });
  });

  it('says which columns it does not read, the running number and the empty ones aside', async () => {
    const read = await readLists(
      await workbook([
        {
          name: 'أشخاص',
          rows: [
            ['مسلسل', 'الاسم', 'الجنسية', 'ملاحظات\nداخلية', 'فارغ', ''],
            ['1', 'اسم', 'مصري', 'نص', '', 'بلا عنوان'],
          ],
        },
      ]),
    );
    expect(read.unknownColumns).toEqual([
      { sheet: 'أشخاص', column: 'D', heading: 'ملاحظات داخلية' },
      { sheet: 'أشخاص', column: 'F', heading: '' },
    ]);
  });

  it('refuses a workbook with no list in it, and one that does not open', async () => {
    expect(await refusal(await workbook([{ name: 'x', rows: [['أ', 'ب']] }]))).toBe('noList');
    expect(await refusal(Buffer.from('PK\u0003\u0004 not a workbook'))).toBe('unreadable');
  });

  it('compares no essay with the headings', () => {
    expect(listOfHeadings([`الاسم${' '.repeat(400)}`, 'الجنسية', 'رقم القضية'])).toBeNull();
  });

  it('says a cell longer than Excel keeps is too long, though its spaces go when it is tidied', async () => {
    const read = await readLists(
      await workbook([
        {
          name: 'x',
          rows: [
            ['اسم الكيان', 'الدولة', 'التحديثات'],
            ['كيان طويل', 'مصر', 'كلمة     '.repeat(4_000)],
            ['كيان واسع', 'مصر', 'كلمة     '.repeat(1_500)],
          ],
        },
      ]),
    );
    const [list] = read.lists;
    const plan = planList(list as SheetList, []);
    expect(plan.problems).toEqual([{ sheet: 'x', row: 2, problem: 'tooLong' }]);
    // The other is whole, and within its length once its spaces are single.
    expect(plan.adds.map((values) => values.updates?.length)).toEqual([1_500 * 5 - 1]);
  });

  it('knows a number Excel made a date of, and stores no such number', async () => {
    const read = await readLists(
      await workbook([
        {
          name: 'أشخاص',
          rows: [
            ['الاسم', 'رقم القضية', 'قرار الإدراج', 'تاريخ النشر'],
            // «8-2017» typed in an ordinary cell: the first of August.
            ['اسم أول', '1', { serial: 42_948 }, '1/2/2018'],
            ['اسم ثان', '2', '8-2017', { serial: 43_132 }],
            // Text that reads as a date is text: nothing was lost in it.
            ['اسم ثالث', '3', '2017-08-01', { serial: 43_132.5 }],
          ],
        },
      ]),
    );
    const plan = planList(read.lists[0] as SheetList, []);
    expect(plan.problems).toEqual([{ sheet: 'أشخاص', row: 2, problem: 'madeDate' }]);
    expect(plan.leftOut).toBe(1);
    // A real date where the list writes a day is a day.
    expect(plan.adds).toMatchObject([
      { name: 'اسم ثان', decisionNo: '8-2017', publishedOn: '1/2/2018' },
      { name: 'اسم ثالث', decisionNo: '2017-08-01', publishedOn: '1/2/2018' },
    ]);
  });

  it('refuses sheets that together are more than one upload reads', async () => {
    const blank = '<c/>'.repeat(2_000_000);
    const zip = new JSZip();
    zip.file(
      'xl/workbook.xml',
      `<workbook xmlns:r="r"><sheets>${[1, 2, 3, 4].map((n) => `<sheet name="s${n}" sheetId="${n}" r:id="rId${n}"/>`).join('')}</sheets></workbook>`,
    );
    zip.file(
      'xl/_rels/workbook.xml.rels',
      `<Relationships>${[1, 2, 3, 4].map((n) => `<Relationship Id="rId${n}" Target="worksheets/sheet${n}.xml"/>`).join('')}</Relationships>`,
    );
    for (const n of [1, 2, 3, 4]) {
      zip.file(
        `xl/worksheets/sheet${n}.xml`,
        `<worksheet><sheetData><row r="1">${blank}</row></sheetData></worksheet>`,
      );
    }
    const small = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    expect(await refusal(small)).toBe('tooLarge');
  }, 30_000);

  it('refuses a list longer than one upload takes, rather than reading a part of it', async () => {
    const zip = await JSZip.loadAsync(
      await workbook([
        {
          name: 'أشخاص',
          rows: [
            ['الاسم', 'الجنسية'],
            ['اسم', 'مصري'],
          ],
        },
      ]),
    );
    const part = 'xl/worksheets/sheet1.xml';
    const xml = (await zip.file(part)?.async('string')) ?? '';
    zip.file(
      part,
      xml.replace(
        '</sheetData>',
        '<row r="20001"><c r="A20001" t="inlineStr"><is><t>بعيد</t></is></c></row></sheetData>',
      ),
    );
    expect(await refusal(await zip.generateAsync({ type: 'nodebuffer' }))).toBe('tooLarge');
  });
});

const stored = (values: ComplianceEntryValues): StoredRow => {
  const facts = entryFacts('persons', values);
  return { _id: new Types.ObjectId(), key: facts.key, values: facts.values, __v: 3 };
};

const sheetOf = (...rows: ComplianceEntryValues[]): SheetList => ({
  list: 'persons',
  sheets: ['أشخاص'],
  rows: rows.map((values, index) => ({ sheet: 'أشخاص', row: index + 2, values })),
});

describe('an upload set against the rows there are', () => {
  const known = stored({
    name: 'أحمد',
    nationalId: '**********0001',
    caseNo: '1',
    nationality: 'مصري',
  });

  it('adds a new row, corrects a changed one, and leaves an equal one alone', () => {
    const plan = planList(
      sheetOf(
        { name: 'احمد', nationalId: '**********0001', caseNo: '١', nationality: 'سوري' },
        { name: 'سعيد', nationalId: null, caseNo: '1' },
      ),
      [known],
    );
    expect(plan.adds.map((row) => row.name)).toEqual(['سعيد']);
    expect(plan.updates).toHaveLength(1);
    expect(plan.updates[0]?.row).toBe(known);
    expect(plan.updates[0]?.values.nationality).toBe('سوري');
    expect(planList(sheetOf({ ...known.values }), [known])).toMatchObject({
      adds: [],
      updates: [],
      unchanged: 1,
    });
  });

  it('corrects a name stored twice in both places, and counts neither as missing', () => {
    const twin = stored({ ...known.values, alias: 'كُتب باليد' });
    const cells = { ...known.values, nationality: 'سوري' };
    const plan = planList(sheetOf(cells), [known, twin]);
    expect(plan.updates.map(({ row, values }) => [row, values.nationality, values.alias])).toEqual([
      [known, 'سوري', known.values.alias],
      [twin, 'سوري', 'كُتب باليد'],
    ]);
    expect(plan).toMatchObject({ adds: [], unchanged: 0, missing: [] });
  });

  it('never clears a cell the workbook left empty', () => {
    const plan = planList(
      sheetOf({ name: 'أحمد', nationalId: '**********0001', caseNo: '1', nationality: null }),
      [known],
    );
    expect(plan.updates).toEqual([]);
    expect(plan.unchanged).toBe(1);
  });

  it('takes one person’s two cases as two rows, and one written twice as one', () => {
    const plan = planList(
      sheetOf(
        { name: 'أحمد', nationalId: '**********0001', caseNo: '2' },
        { name: 'أحمد', nationalId: '**********0001', caseNo: '3' },
        { name: 'أحمد ', nationalId: '**********0001', caseNo: '3' },
      ),
      [],
    );
    expect(plan.adds).toHaveLength(2);
    expect(plan.leftOut).toBe(1);
    expect(plan.problems).toEqual([{ sheet: 'أشخاص', row: 4, problem: 'repeated' }]);
  });

  it('leaves out a row with no name or a cell too long, and says a date it could not read', () => {
    const plan = planList(
      sheetOf(
        { name: null, caseNo: '1' },
        { name: 'طويل', alias: 'ا'.repeat(501) },
        { name: 'بلا تاريخ', publishedOn: 'غير معلوم' },
      ),
      [],
    );
    expect(plan.leftOut).toBe(2);
    expect(plan.adds.map((row) => row.name)).toEqual(['بلا تاريخ']);
    expect(plan.problems.map(({ row, problem }) => [row, problem])).toEqual([
      [2, 'noName'],
      [3, 'tooLong'],
      [4, 'noDay'],
    ]);
  });

  it('takes a dash in the name’s place for no name', () => {
    const plan = planList(sheetOf({ name: '-', caseNo: '1' }), []);
    expect(plan.adds).toEqual([]);
    expect(plan.problems.map(({ problem }) => problem)).toEqual(['noName']);
  });

  it('counts the rows the workbook no longer has', () => {
    const plan = planList(sheetOf({ name: 'سعيد', caseNo: '1' }), [known]);
    expect(plan.missing).toEqual([known]);
    // A row left out for its length is still in the workbook: it is not missing from it.
    const long = planList(sheetOf({ ...known.values, alias: 'ا'.repeat(501) }), [known]);
    expect(long.missing).toEqual([]);
    // Nor is one whose case Excel made a date of, though the row it is can no longer be told.
    const from = sheetOf({ ...known.values, caseNo: '1/8/2017' });
    const other = stored({ name: 'سعيد', caseNo: '2' });
    const planned = (field: ComplianceEntryField) =>
      planList({ ...from, rows: from.rows.map((row) => ({ ...row, madeDates: [field] })) }, [
        known,
        other,
      ]);
    expect(planned('caseNo')).toMatchObject({ adds: [], leftOut: 1, missing: [other] });
    // With its name made one, it could be any of them.
    expect(planned('name')).toMatchObject({ adds: [], leftOut: 1, missing: [] });
  });
});
