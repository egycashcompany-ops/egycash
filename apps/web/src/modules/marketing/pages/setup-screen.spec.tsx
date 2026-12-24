// «البيانات المرجعية», proven against what it renders (design §5.3): a tab for each list, a service's
// line on the services alone, the gate on every write, and the row's form.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { MARKETING_LISTS, rowListKey, type MarketingList } from '../api/marketing-keys';
import { ListRowDialog } from '../components/ListRowDialog';
import { ar, headings, listRow, pageOf, renderScreen, rowOf, text } from '../screen-fixtures';
import { SetupPage } from './SetupPage';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

const SOURCE = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'SetupPage.tsx'), 'utf8');
const VIEW = 'marketingCatalog.view';
const MANAGE = 'marketingCatalog.manage';
const PARAMS = { page: 1, pageSize: 25, sortBy: 'sortOrder', sortDir: 'asc' };

const render = (list: MarketingList, keys: string[], rows = [listRow()]): string =>
  renderScreen({
    element: <SetupPage />,
    route: '/marketing/setup',
    path: `/marketing/setup?tab=${list}`,
    keys,
    seed: [[rowListKey(list, PARAMS), pageOf(rows)]],
  });

describe('the reference lists', () => {
  it('have a tab each, and the services open first', () => {
    const html = renderScreen({
      element: <SetupPage />,
      route: '/marketing/setup',
      path: '/marketing/setup',
      keys: [VIEW],
      seed: [[rowListKey('services', PARAMS), pageOf([listRow({ line: 'atm' })])]],
    });
    for (const list of MARKETING_LISTS) expect(html).toContain(ar(`marketing.setup.tab.${list}`));
    expect(text(rowOf(html, 'القاهرة الكبرى')[3] ?? '')).toBe(ar('marketing.lines.atm'));
  });

  it('show a line of business for a service, and for nothing else', () => {
    const line = ar('marketing.setup.fields.line');
    expect(headings(render('services', [VIEW], [listRow({ line: 'gold' })]))).toContain(line);
    expect(headings(render('areas', [VIEW]))).not.toContain(line);
    expect(headings(render('paperKinds', [VIEW]))).not.toContain(line);
  });

  it('show the larger area an area is inside, and for nothing else', () => {
    const inside = ar('marketing.setup.fields.insideArea');
    const rows = [
      listRow({ insideAreaId: 'a-2', insideAreaName: { ar: 'الوجه البحري', en: 'Lower Egypt' } }),
    ];
    const html = render('areas', [VIEW], rows);
    expect(headings(html)).toContain(inside);
    expect(rowOf(html, 'القاهرة الكبرى').map(text)).toContain('الوجه البحري');
    expect(headings(render('services', [VIEW]))).not.toContain(inside);
    expect(headings(render('paperKinds', [VIEW]))).not.toContain(inside);
  });

  it('offer adding and editing to who may manage them, and to nobody else', () => {
    const manager = render('areas', [VIEW, MANAGE]);
    expect(manager).toContain(ar('marketing.setup.areas.add'));
    expect(manager).toContain(`${ar('marketing.setup.areas.edit')} — القاهرة الكبرى`);
    const reader = render('areas', [VIEW]);
    expect(reader).toContain('القاهرة الكبرى');
    expect(reader).not.toContain(ar('marketing.setup.areas.add'));
    expect(reader).not.toContain(ar('marketing.setup.areas.edit'));
  });

  it('mark a retired row, which still names itself', () => {
    const html = render('areas', [VIEW], [listRow({ isActive: false })]);
    expect(rowOf(html, 'القاهرة الكبرى').map(text)).toContain(ar('marketing.status.inactive'));
  });
});

describe('a row’s form', () => {
  it('belongs to the tab it was opened on: another tab closes it', () => {
    expect(SOURCE).toContain('open={dialog?.list === tab}');
  });

  const form = (list: MarketingList, row: ReturnType<typeof listRow> | null): string =>
    renderScreen({
      element: <ListRowDialog open onClose={() => undefined} list={list} row={row} />,
      route: '/',
      path: '/',
      keys: [VIEW, MANAGE],
    });

  it('chooses a service’s line once: an edit shows it and does not change it', () => {
    expect(form('services', null)).toContain(ar('marketing.setup.fields.lineHint'));
    const edit = form('services', listRow({ line: 'cashTransport' }));
    expect(edit).toContain(ar('marketing.setup.fields.lineFixed'));
    expect(edit).not.toContain(ar('marketing.setup.fields.lineHint'));
    expect(form('areas', null)).not.toContain(ar('marketing.setup.fields.line'));
  });

  it('chooses an area’s larger one once: an edit shows it and does not change it', () => {
    expect(form('areas', null)).toContain(ar('marketing.setup.fields.insideAreaHint'));
    const edit = form(
      'areas',
      listRow({ insideAreaId: 'a-2', insideAreaName: { ar: 'الوجه البحري', en: 'Lower Egypt' } }),
    );
    expect(edit).toContain(ar('marketing.setup.fields.insideAreaFixed'));
    expect(edit).toContain('الوجه البحري');
    expect(edit).not.toContain(ar('marketing.setup.fields.insideAreaHint'));
    expect(form('paperKinds', null)).not.toContain(ar('marketing.setup.fields.insideArea'));
  });
});
