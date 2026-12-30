import { describe, expect, it } from 'vitest';
import {
  COMPLIANCE_LISTS,
  COMPLIANCE_LIST_FIELDS,
  COMPLIANCE_LIST_HEADINGS,
  CreateComplianceEntrySchema,
  ListComplianceEntriesQuerySchema,
  UpdateComplianceEntrySchema,
  complianceDaysIn,
  complianceEntryKey,
  complianceEntryProblems,
  complianceHeadingKey,
  complianceSearchText,
  complianceSearchWords,
  tidyComplianceText,
} from './compliance-lists.js';
import { CreateComplianceFolderSchema, UpdateComplianceFolderSchema } from './compliance.js';

describe('the days a text names', () => {
  it.each([
    ['1/2/2018', ['2018-02-01']],
    ['01-02-2018', ['2018-02-01']],
    ['2018/2/1', ['2018-02-01']],
    ['1 فبراير 2018', ['2018-02-01']],
    ['العدد ٣ في ١ أكتوبر ٢٠٢١ م', ['2021-10-01']],
    ['16 يونية 2020', ['2020-06-16']],
    ['1/2/2018\nمد القرار\n3/4/2023', ['2018-02-01', '2023-04-03']],
    ['3/4/2023 ثم 1/2/2018 ثم 3/4/2023', ['2018-02-01', '2023-04-03']],
    // A period: the year that ends the one day does not begin a third.
    ['1/2/2018 - 3/4/2023', ['2018-02-01', '2023-04-03']],
    ['31/12/2018-1/2/2019', ['2018-12-31', '2019-02-01']],
    ['2018-02-01 - 2019-03-04', ['2018-02-01', '2019-03-04']],
    ['لسنة 2018 - 1/2/2019', ['2019-02-01']],
    // A year of something else, before a day written with the same mark.
    ['العدد 48 لسنة 2018 - 29-11-2018', ['2018-11-29']],
    ['العدد 48/2018 - 29-11-2018', ['2018-11-29']],
    ['لسنة 2018 / 29/11/2018', ['2018-11-29']],
    ['لسنة 2018 - 1-2-2019', ['2019-02-01']],
    ['5/2 - 2018/11/29', ['2018-11-29']],
    ['2018-11-29-2020-3-4', ['2018-11-29', '2020-03-04']],
    ['1/2/2018 - 3-4 مكرر', ['2018-02-01']],
    ['لسنة 2018 - 1-2-2019 - 3-4-2020', ['2019-02-01', '2020-04-03']],
    // A day with its year first, beside another day or another year.
    ['2018-11-29 - 2023/4/3', ['2018-11-29', '2023-04-03']],
    ['2018-2-1 - 2023/4/3', ['2018-02-01', '2023-04-03']],
    ['2018-11-29 - 2023', ['2018-11-29']],
    ['2023-12-30 - 2017/48', ['2023-12-30']],
    ['2018 /2/ 1', ['2018-02-01']],
    ['1/2-2018 - 3-4-2023', ['2018-02-01', '2023-04-03']],
    ['1.2.2018. 3/4/2023', ['2018-02-01', '2023-04-03']],
  ])('%j', (text, days) => {
    expect(complianceDaysIn(text)).toEqual(days);
  });

  it('reads a cell of nothing but digits, or of nothing but marks, in no time', () => {
    const at = performance.now();
    for (const text of ['1'.repeat(200_000), '1/'.repeat(100_000), '2018-1-2-'.repeat(20_000)]) {
      complianceDaysIn(text);
    }
    // Read again from each digit it took a quarter of a minute.
    expect(performance.now() - at).toBeLessThan(2_000);
  });

  it.each(['', null, undefined, 'غير معلوم', '31/2/2020', '1/13/2020', '10 لسنة 2020', '12345678'])(
    'reads none in %j',
    (text) => {
      expect(complianceDaysIn(text)).toEqual([]);
    },
  );
});

describe('a cell’s text', () => {
  it('loses its unseen marks, its doubled spaces and its empty lines, and keeps its lines', () => {
    expect(tidyComplianceText('\u200f اسم   تجريبي \r\n\r\n مد  القرار ')).toBe(
      'اسم تجريبي\nمد القرار',
    );
  });
});

describe('two rows that are one', () => {
  it('a person is one per case, however the name and the digits are typed', () => {
    const row = { name: 'أحمد عبد الله', nationalId: '**********0001', caseNo: '10 لسنة 2020' };
    expect(
      complianceEntryKey('persons', { ...row, name: 'احمد عبدالله', caseNo: '١٠ لسنة ٢٠٢٠' }),
    ).toBe(complianceEntryKey('persons', row));
    expect(complianceEntryKey('persons', { ...row, caseNo: '11 لسنة 2020' })).not.toBe(
      complianceEntryKey('persons', row),
    );
    expect(complianceEntryKey('persons', { ...row, nationalId: '**********0002' })).not.toBe(
      complianceEntryKey('persons', row),
    );
  });

  it('an entity is its name', () => {
    expect(complianceEntryKey('entities', { name: 'كيان', caseNo: '1' })).toBe(
      complianceEntryKey('entities', { name: 'كيان', caseNo: '2' }),
    );
  });
});

describe('a search', () => {
  it('finds a name however it is spaced and spelled', () => {
    const text = complianceSearchText('persons', {
      name: 'عبدالرحمن أحمد',
      caseNo: '10 لسنة 2020',
    });
    for (const typed of ['عبد الرحمن', 'احمد عبدالرحمن', '٢٠٢٠', 'أحمد 10']) {
      expect(
        complianceSearchWords(typed).every((word) => text.includes(word)),
        typed,
      ).toBe(true);
    }
    expect(complianceSearchWords('***  ')).toEqual([]);
  });

  it('finds a name printed with a drawn-out letter or a joined sign, and by one', () => {
    const finds = (name: string, typed: string): boolean => {
      const text = complianceSearchText('persons', { name });
      const words = complianceSearchWords(typed);
      return words.length > 0 && words.every((word) => text.includes(word));
    };
    expect(finds('محـــمد سالم', 'محمد سالم')).toBe(true);
    expect(finds('محمد سالم', 'محـمد ســالم')).toBe(true);
    // U+FEFB, one sign for lam and alef.
    expect(finds('\uFEFBشين', 'لاشين')).toBe(true);
    expect(finds('لاشين', '\uFEFBشين')).toBe(true);
  });
});

describe('what a person may save', () => {
  it('asks for a name, the list’s own columns, and a publishing date with a day in it', () => {
    expect(complianceEntryProblems('persons', { caseNo: '1' })).toEqual([
      { field: 'name', problem: 'required' },
    ]);
    expect(complianceEntryProblems('companies', { name: 'شركة', nationality: 'مصري' })).toEqual([
      { field: 'nationality', problem: 'notInList' },
    ]);
    expect(complianceEntryProblems('persons', { name: 'اسم', publishedOn: 'قريبا' })).toEqual([
      { field: 'publishedOn', problem: 'noDay' },
    ]);
    expect(complianceEntryProblems('persons', { name: 'اسم', publishedOn: null })).toEqual([]);
  });

  it('takes no dash, star or bare stroke for a name', () => {
    for (const name of ['-', '***', '  .  ', 'ـــ']) {
      expect(complianceEntryProblems('persons', { name }), name).toEqual([
        { field: 'name', problem: 'required' },
      ]);
    }
    expect(complianceEntryProblems('entities', { name: '«7»' })).toEqual([]);
  });

  it('asks an edit about the cells it names alone — and never lets it clear the name', () => {
    expect(complianceEntryProblems('persons', { caseNo: '2' }, true)).toEqual([]);
    expect(complianceEntryProblems('persons', { name: null }, true)).toEqual([
      { field: 'name', problem: 'required' },
    ]);
  });

  it('is tidied as it is parsed, an empty cell null', () => {
    const parsed = CreateComplianceEntrySchema.parse({
      list: 'persons',
      values: { name: ' اسم  تجريبي ', alias: '  ' },
    });
    expect(parsed.values).toEqual({ name: 'اسم تجريبي', alias: null });
  });

  it('is refused with a cell too long, a column nobody has, or an edit of nothing', () => {
    const create = (values: Record<string, unknown>): boolean =>
      CreateComplianceEntrySchema.safeParse({ list: 'persons', values }).success;
    expect(create({ name: 'ا'.repeat(501) })).toBe(false);
    expect(create({ name: 'اسم', owner: 'x' })).toBe(false);
    expect(create({ name: 'اسم', updates: 'ا'.repeat(10_000) })).toBe(true);
    expect(UpdateComplianceEntrySchema.safeParse({ values: {}, version: 0 }).success).toBe(false);
    expect(
      UpdateComplianceEntrySchema.safeParse({ values: { alias: null }, version: 0 }).success,
    ).toBe(true);
  });
});

describe('the columns and their headings', () => {
  it('are compared without what is in brackets, in no more time than their length asks', () => {
    const name = complianceHeadingKey('الاسم');
    for (const heading of ['الاسم (رباعي)', 'الاسم (رباعي (كامل))', '(1) الاسم', 'الاسم (رباعي']) {
      expect(complianceHeadingKey(heading), heading).toBe(name);
    }
    expect(complianceHeadingKey('الاسم) رباعي')).toBe(complianceHeadingKey('الاسم رباعي'));
    const at = performance.now();
    complianceHeadingKey('('.repeat(200_000));
    // Read again from each bracket it took minutes.
    expect(performance.now() - at).toBeLessThan(2_000);
  });

  it('head every column of every list, no two of one list alike', () => {
    for (const list of COMPLIANCE_LISTS) {
      const keys = COMPLIANCE_LIST_FIELDS[list].flatMap((field) =>
        (COMPLIANCE_LIST_HEADINGS[list][field] ?? []).map(complianceHeadingKey),
      );
      expect(new Set(keys).size, list).toBe(keys.length);
      for (const field of COMPLIANCE_LIST_FIELDS[list]) {
        expect(COMPLIANCE_LIST_HEADINGS[list][field]?.length, `${list}.${field}`).toBeGreaterThan(
          0,
        );
      }
    }
  });
});

describe('the list’s query', () => {
  it('orders by name unless asked, and takes one person, the department, or nobody', () => {
    const parse = (query: Record<string, unknown>) =>
      ListComplianceEntriesQuerySchema.safeParse({ list: 'persons', ...query });
    expect(parse({}).data).toMatchObject({ sortBy: 'name', sortDir: 'asc', page: 1 });
    expect(parse({ owner: 'department' }).success).toBe(true);
    expect(parse({ owner: '64b7f0f0f0f0f0f0f0f0f0f0' }).success).toBe(true);
    expect(parse({ owner: 'me' }).success).toBe(false);
    expect(parse({ from: '1/2/2020' }).success).toBe(false);
  });
});

describe('a folder’s table', () => {
  it('is none unless chosen, and may be the only change', () => {
    expect(CreateComplianceFolderSchema.parse({ name: 'مجلد' }).table).toBeNull();
    expect(
      UpdateComplianceFolderSchema.safeParse({ table: 'negativeLists', version: 1 }).success,
    ).toBe(true);
    expect(UpdateComplianceFolderSchema.safeParse({ table: null, version: 1 }).success).toBe(true);
    expect(UpdateComplianceFolderSchema.safeParse({ version: 1 }).success).toBe(false);
  });
});
