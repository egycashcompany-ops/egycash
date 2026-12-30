import { describe, expect, it } from 'vitest';
import {
  COMPLIANCE_LISTS,
  COMPLIANCE_LIST_FIELDS,
  COMPLIANCE_LIST_HEADINGS,
  type ComplianceEntryDto,
} from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { composeEntriesPaper } from './entries-paper';
import {
  NO_FILTERS,
  carriedCells,
  changedCells,
  emptyWorkbook,
  filtersInAddress,
  narrows,
  readsLeftToRight,
  takesLines,
} from './negative-lists';

const asked = (query: string) => filtersInAddress(new URLSearchParams(query));

describe('what the address asks', () => {
  it('is the persons by name when it says nothing', () => {
    const filters = asked('');
    expect(filters).toMatchObject({ list: 'persons', sortBy: 'name', sortDir: 'asc' });
    expect(narrows(filters)).toBe(false);
  });

  it('drops a choice the list has no column for, and a day that is not one', () => {
    const filters = asked('tab=entities&nat=مصري&country=مصر&from=2020&to=2020-12-31&sort=x:desc');
    expect(filters).toMatchObject({
      list: 'entities',
      nationality: undefined,
      country: 'مصر',
      from: undefined,
      to: '2020-12-31',
      sortBy: 'name',
      sortDir: 'desc',
    });
    expect(narrows(filters)).toBe(true);
  });

  it('asks for a search without the spaces at its ends, and for none when it is all spaces', () => {
    expect(asked('q=%20اسم%20تجريبي%20').search).toBe('اسم تجريبي');
    expect(narrows(asked('q=%20%20'))).toBe(false);
  });

  it('is narrowed by nothing once the filters are taken off, as a change of list takes them', () => {
    const sp = new URLSearchParams(
      'tab=entities&q=x&nat=a&country=b&case=1&decision=2&from=2020-01-01&to=2020-12-31&owner=department',
    );
    expect(narrows(filtersInAddress(sp))).toBe(true);
    for (const name of Object.keys(NO_FILTERS)) sp.delete(name);
    expect(sp.toString()).toBe('tab=entities');
  });

  it('counts no order and no tab as a filter', () => {
    expect(narrows(asked('tab=companies&sort=day:desc'))).toBe(false);
  });
});

describe('what an edit sends', () => {
  const before = { name: 'اسم', alias: 'شهرة', caseNo: '1' };

  it('is the cells whose text changed, an emptied one as null', () => {
    expect(
      changedCells('persons', before, { name: ' اسم ', alias: '', caseNo: '2', passport: '' }),
    ).toEqual({ alias: null, caseNo: '2' });
  });

  it('is nothing when nothing changed', () => {
    expect(changedCells('persons', before, {})).toBeNull();
    expect(changedCells('persons', before, { caseNo: '1 ' })).toBeNull();
  });

  it('goes on over somebody else’s save with what was changed, and not with a box put back', () => {
    const typed = { name: 'اسم', alias: '', passport: 'A1 ' };
    const carried = carriedCells('persons', before, typed);
    expect(carried).toEqual({ alias: '', passport: 'A1 ' });
    const theirs = { ...before, name: 'اسم مصحح' };
    expect(changedCells('persons', theirs, carried)).toEqual({ alias: null, passport: 'A1' });
  });
});

describe('a cell that holds lines', () => {
  it('is typed in a box of lines, or its lines would be joined', () => {
    expect(takesLines('issueNo', '10')).toBe(false);
    expect(takesLines('issueNo', '10\n25')).toBe(true);
    expect(takesLines('publishedOn', '')).toBe(true);
    expect(takesLines('updates', null)).toBe(true);
  });
});

describe('a document’s number', () => {
  it('reads left to right, and the words written where it is not known do not', () => {
    expect(readsLeftToRight('nationalId', '**********0001')).toBe(true);
    expect(readsLeftToRight('passport', 'A0000001')).toBe(true);
    expect(readsLeftToRight('nationalId', '1 يناير 1990')).toBe(false);
    expect(readsLeftToRight('caseNo', '1')).toBe(false);
  });
});

describe('the empty workbook', () => {
  it('is headed with words an upload reads, a sheet for each list', () => {
    const sheets = emptyWorkbook();
    expect(sheets).toHaveLength(COMPLIANCE_LISTS.length);
    COMPLIANCE_LISTS.forEach((list, at) => {
      expect(sheets[at]?.header).toHaveLength(COMPLIANCE_LIST_FIELDS[list].length);
      COMPLIANCE_LIST_FIELDS[list].forEach((field, column) => {
        expect(COMPLIANCE_LIST_HEADINGS[list][field]).toContain(sheets[at]?.header[column]);
      });
      // Or Excel would make a date of a decision's number as it is typed.
      expect(sheets[at]?.look?.textColumns).toBe(true);
    });
  });
});

describe('the printed page', () => {
  const row = (over: Partial<ComplianceEntryDto>): ComplianceEntryDto => ({
    id: 'r-1',
    folderId: 'f-1',
    list: 'persons',
    values: { name: 'اسم <تجريبي>', nationalId: '**********0001', publishedOn: '1/2/2020\nمد' },
    owner: null,
    createdAt: '2026-12-30T10:00:00.000Z',
    updatedAt: '2026-12-30T10:00:00.000Z',
    version: 0,
    ...over,
  });
  const paper = (over: Partial<Parameters<typeof composeEntriesPaper>[0]> = {}): string =>
    composeEntriesPaper(
      {
        folderName: 'القوائم السلبية',
        list: 'persons',
        rows: [row({}), row({ id: 'r-2', owner: { employeeId: 'e-1', name: 'منى حسن' } })],
        total: 2,
        filters: ['الجنسية: مصري', 'من: 01/01/2020'],
        withOwner: true,
        ...over,
      },
      (key, params) => translate('ar', key, params),
      'ar',
    );

  it('says what it is of: the folder, the list, the filters and how many', () => {
    const html = paper();
    expect(html).toContain('القوائم السلبية — الإرهابيين');
    expect(html).toContain('الجنسية: مصري · من: 01/01/2020');
    expect(html).toContain('عدد الصفوف: 2');
  });

  it('tells anyone but the manager that a name missing from it may still be on the lists', () => {
    const own = 'الصفوف التي أدخلها من طبعها فقط، وعدم ظهور اسم فيها لا يعني أنه غير مدرج';
    expect(paper({ withOwner: false })).toContain(own);
    expect(paper({ withOwner: false, rows: [], total: 0 })).toContain(own);
    expect(paper()).not.toContain(own);
  });

  it('writes a cell as text, never as markup, and a hidden number left to right', () => {
    const html = paper();
    expect(html).toContain('اسم &lt;تجريبي&gt;');
    expect(html).not.toContain('<تجريبي>');
    expect(html).toContain('<bdi dir="ltr">**********0001</bdi>');
  });

  it('leaves off a column no row fills, and who entered a row for anyone but the manager', () => {
    const head = (html: string): string[] =>
      [...html.matchAll(/<th>([^<]*)<\/th>/g)].map((match) => match[1] ?? '');
    expect(head(paper())).toEqual(['م', 'الاسم', 'الرقم القومي', 'تاريخ النشر', 'أدخله']);
    expect(head(paper({ withOwner: false }))).toEqual([
      'م',
      'الاسم',
      'الرقم القومي',
      'تاريخ النشر',
    ]);
  });

  it('says so when it holds only the first of them', () => {
    expect(paper({ total: 12_000 })).toContain('أول 2 صف من 12,000');
  });
});
