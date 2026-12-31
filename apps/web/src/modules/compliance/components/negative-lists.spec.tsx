// The negative lists on the screen: the button above a folder's drawing, the table, and who is
// offered what on it. The page is rendered with `renderToStaticMarkup` (no DOM in the web specs),
// its reads seeded in the query cache; the shared `Dialog` portals to `document.body`, so it is
// drawn in place while open.
import { describe, expect, it, vi } from 'vitest';
import { type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  type ComplianceEntryDto,
  type ComplianceFolderDto,
  type ComplianceImportReportDto,
  type MeDto,
} from '@ecms/contracts';
import { localeSlice } from '../../../store/localeSlice';
import { authSlice } from '../../../store/authSlice';
import { entryListKey, entryOptionsKey, folderKey, folderListKey } from '../api/compliance-keys';
import { filtersInAddress } from '../lib/negative-lists';
import { NegativeListsPage } from '../pages/NegativeListsPage';
import { ComplianceFolders } from './ComplianceFolders';
import { ImportReport } from './EntriesImportDialog';

vi.mock('../../../shared/ui/Dialog', async () => {
  const { createElement } = await import('react');
  return {
    Dialog: (props: { open: boolean; title: string; children?: unknown }) =>
      props.open
        ? createElement('div', { role: 'dialog' }, props.title, props.children as never)
        : null,
  };
});

const AT = '2026-12-30T10:00:00.000Z';
const FOLDER: ComplianceFolderDto = {
  id: 'f-1',
  name: 'القوائم السلبية',
  hasCover: false,
  coverVersion: null,
  documentCount: 1,
  lastUploadedAt: AT,
  viewers: [],
  table: 'negativeLists',
  tableRows: 2,
  createdAt: AT,
  updatedAt: AT,
  version: 0,
};
const row = (over: Partial<ComplianceEntryDto>): ComplianceEntryDto => ({
  id: 'r-1',
  folderId: 'f-1',
  list: 'persons',
  values: { name: 'اسم تجريبي', nationalId: '**********0001', caseNo: '1 لسنة 2020' },
  createdAt: AT,
  updatedAt: AT,
  version: 0,
  ...over,
});
const meta = (totalItems: number, pageSize: number) => ({
  page: 1,
  pageSize,
  totalItems,
  totalPages: 1,
});

const draw = (
  node: ReactElement,
  permissions: readonly string[],
  seed: (qc: QueryClient) => void = () => undefined,
): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer },
    preloadedState: {
      locale: { locale: 'ar' as const, dir: 'rtl' as const },
      auth: {
        me: {
          id: 'u-1',
          permissions: Object.fromEntries(permissions.map((key) => [key, 'organization'])),
        } as unknown as MeDto,
        status: 'signedIn' as const,
      },
    },
  });
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnMount: false } },
  });
  seed(qc);
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={qc}>{node}</QueryClientProvider>
    </Provider>,
  );
};

const MANAGER = ['complianceFile.manage'];
const READER = ['complianceFile.view'];

const page = (
  permissions: readonly string[],
  rows: ComplianceEntryDto[],
  query = '',
  folder: ComplianceFolderDto = FOLDER,
): string =>
  draw(
    <MemoryRouter initialEntries={[`/compliance/files/f-1${query}`]}>
      <Routes>
        <Route path="/compliance/files/:folderId" element={<NegativeListsPage />} />
        <Route path="/compliance/files" element={<p>الرف</p>} />
      </Routes>
    </MemoryRouter>,
    permissions,
    (qc) => {
      const filters = filtersInAddress(new URLSearchParams(query));
      qc.setQueryData(folderKey('f-1'), folder);
      qc.setQueryData(entryListKey('f-1', { ...filters, page: 1, pageSize: 25 }), {
        items: rows,
        meta: meta(rows.length, 25),
      });
      qc.setQueryData(entryOptionsKey('f-1', filters.list), {
        choices: { nationality: [], country: [], caseNo: [], decisionNo: [] },
      });
    },
  );

const headings = (html: string): string[] =>
  [...html.matchAll(/<th[^>]*>(.*?)<\/th>/g)]
    .map((match) => (match[1] ?? '').replace(/<[^>]*>/g, ''))
    .filter((text) => text !== '');

describe('the table', () => {
  /** What enters, changes or takes out a row. */
  const WRITES = ['إضافة صف', 'رفع من Excel', 'تعديل — ', 'حذف — '];

  it('has the list’s own columns, and for the manager what writes a row', () => {
    const html = page(MANAGER, [row({})]);
    expect(headings(html)).toEqual([
      'م',
      'الاسم',
      'اسم آخر',
      'الرقم القومي',
      'جواز السفر',
      'الجنسية',
      'رقم القضية',
      'رقم قرار الإدراج',
      'تاريخ النشر',
      'عدد النشر',
      'تاريخ الإدخال',
    ]);
    for (const act of WRITES) expect(html, act).toContain(act);
  });

  it('offers anyone else the same rows, the filters and the print, and nothing that writes', () => {
    const html = page(READER, [row({})]);
    expect(html).toContain('اسم تجريبي');
    expect(headings(html)).toEqual(headings(page(MANAGER, [row({})])));
    for (const act of ['طباعة', 'ملفات المجلد', 'كل الجنسيات', 'كل القضايا']) {
      expect(html, act).toContain(act);
    }
    for (const act of WRITES) expect(html, act).not.toContain(act);
  });

  it('tells only the manager to add rows to an empty list', () => {
    expect(page(MANAGER, [])).toContain('أضف صفًا من «إضافة صف»');
    const html = page(READER, []);
    expect(html).toContain('لا توجد صفوف في هذه القائمة بعد.');
    for (const act of WRITES) expect(html, act).not.toContain(act);
  });

  it('leaves nothing of a long text off for the reader, who has no form to read the rest in', () => {
    const long = [row({ list: 'entities', values: { name: 'كيان', updates: 'سطر\n'.repeat(20) } })];
    expect(page(MANAGER, long, '?tab=entities')).toContain('line-clamp-4');
    expect(page(READER, long, '?tab=entities')).not.toContain('line-clamp');
  });

  it('is the entities’ on their tab, with their filters and not the persons’', () => {
    const html = page(
      MANAGER,
      [row({ list: 'entities', values: { name: 'كيان' } })],
      '?tab=entities',
    );
    expect(html).toMatch(/aria-selected="true"[^>]*data-list-tab="entities"/);
    expect(headings(html)).toContain('العدد بالجريدة الرسمية');
    expect(html).toContain('كل الدول');
    expect(html).not.toContain('كل الجنسيات');
  });

  it('writes a hidden national number left to right, its stars before its digits', () => {
    expect(page(MANAGER, [row({})])).toMatch(/<span[^>]*dir="ltr">\*{10}0001<\/span>/);
  });

  it('keeps the space just typed after a word in the search box, and asks without it', () => {
    const html = page(READER, [row({})], '?q=اسم%20');
    expect(html).toContain('value="اسم "');
    expect(html).toContain('اسم تجريبي');
  });

  it('is not drawn for a folder that opens on its files', () => {
    expect(page(MANAGER, [row({})], '', { ...FOLDER, table: null })).not.toContain('<table');
  });
});

describe('the shelf', () => {
  const shelf = (folder: ComplianceFolderDto): string =>
    draw(
      <ComplianceFolders
        manager
        search=""
        onSearch={() => undefined}
        page={1}
        onPage={() => undefined}
        onOpen={() => undefined}
        onFiles={() => undefined}
        onEdit={() => undefined}
        onDelete={() => undefined}
      />,
      MANAGER,
      (qc) =>
        qc.setQueryData(folderListKey({ page: 1, pageSize: 24 }), {
          items: [folder],
          meta: meta(1, 24),
        }),
    );

  it('carries «ملفات المجلد» above a folder with a table, and above no other', () => {
    expect(shelf(FOLDER)).toContain('data-folder-files');
    const plain = shelf({ ...FOLDER, table: null, tableRows: null });
    expect(plain).toContain('القوائم السلبية');
    expect(plain).not.toContain('data-folder-files');
  });
});

describe('an upload’s report', () => {
  const REPORT: ComplianceImportReportDto = {
    mode: 'preview',
    removedMissing: false,
    lists: [
      {
        list: 'persons',
        sheets: ['الإرهابيين'],
        rows: 4,
        added: 2,
        updated: 1,
        unchanged: 0,
        leftOut: 1,
        missing: 7,
      },
    ],
    unknownSheets: ['ملاحظات'],
    unknownColumns: [{ sheet: 'الإرهابيين', column: 'K', heading: '' }],
    problems: [{ sheet: 'الإرهابيين', row: 5, problem: 'noName' }],
    problemCount: 3,
  };

  it('counts each list, and names what it does not read', () => {
    const html = draw(<ImportReport report={REPORT} />, MANAGER);
    expect([...html.matchAll(/<td[^>]*>([^<]+)<\/td>/g)].map((match) => match[1])).toEqual([
      '4',
      '2',
      '1',
      '0',
      '1',
      '7',
    ]);
    expect(html).toContain('الإرهابيين، صف 5 — بلا اسم، فلن يُرفع');
    expect(html).toContain('و2 غيرها');
    expect(html).toContain('الإرهابيين، عمود K: بلا عنوان');
    expect(html).toContain('ملاحظات');
    expect(html).toContain('في القائمة وليس في الملف');
    expect(html).not.toContain('تم رفع الصفوف.');
  });

  it('says it is done, and that the rows not in the file went when they did', () => {
    const html = draw(
      <ImportReport report={{ ...REPORT, mode: 'applied', removedMissing: true }} />,
      MANAGER,
    );
    expect(html).toContain('تم رفع الصفوف.');
    expect(html).toContain('حُذف من القائمة');
  });
});
