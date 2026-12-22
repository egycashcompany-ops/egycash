// «القطاعات والخطوط» (docs/12-planning/atm-crew-lists.md §6.1) — «عاوز بيدج اقدر اعدل او اضيف او الغى
// تفعيل قطاع او اتجاه او النوع». Server-rendered on a seeded cache, as the module's other page specs:
// what the page draws for the company's manager, for a branch's, and for a reader; its forms; and that
// every write re-reads the page and stales both boards. Every id and name below is invented.
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import {
  type AtmCrewListsDto,
  type AtmCrewListsSectorDto,
  type AtmCrewTypeDto,
  type Locale,
  type MeDto,
} from '@ecms/contracts';
import { localeSlice } from '../../store/localeSlice';
import { authSlice } from '../../store/authSlice';
import { uiSlice } from '../../store/uiSlice';
import { translate } from '../../platform/localization/i18n';
import * as api from './api/crew-api';
import { atmCrewKeys, atmCrewListsKey, useAddAtmCrewLines } from './api/crew-queries';
import { SectorDialog } from './components/crew-lists/CrewListDialogs';
import { LinePicker } from './components/crew/LinePicker';
import { AtmCrewListsPage } from './pages/AtmCrewListsPage';

vi.mock('./api/crew-api', async (importOriginal) => ({
  ...(await importOriginal<typeof api>()),
  addAtmCrewLines: vi.fn(),
}));
(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

const t = (key: string, params?: Record<string, string | number>): string =>
  translate('ar', key, params);

const A = 'b8000000000000000000a001';
const B = 'b8000000000000000000a002';
const sector = (
  id: string,
  over: Partial<AtmCrewListsSectorDto> = {},
  lines: [string, boolean?][] = [],
): AtmCrewListsSectorDto => ({
  id,
  branchId: A,
  name: `قطاع ${id}`,
  nameEn: null,
  isActive: true,
  version: 3,
  ...over,
  lines: lines.map(([name, isActive = true], at) => ({
    id: `${id}-${at}`,
    name,
    isActive,
    version: 1,
  })),
});
const TYPE: AtmCrewTypeDto = {
  id: 't1',
  name: 'نوع تجريبي',
  nameEn: null,
  colour: null,
  sortOrder: 0,
  isActive: true,
  version: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};
const lists = (over: Partial<AtmCrewListsDto> = {}): AtmCrewListsDto => ({
  branches: [
    { id: A, name: { ar: 'فرع تجريبي', en: 'Test branch' }, canManage: true },
    { id: B, name: { ar: 'فرع آخر', en: 'Other branch' }, canManage: true },
  ],
  sectors: [
    sector('s1', {}, [['خط أول'], ['خط ثان'], ['خط واقف', false]]),
    sector('s2', { isActive: false }),
    sector('s3', { branchId: B }, [['خط بعيد']]),
    sector('old', { branchId: null }),
  ],
  types: [TYPE],
  canManageCompany: true,
  ...over,
});
/** A branch manager's answer: his own branch, nothing of the company's. */
const OF_A: Partial<AtmCrewListsDto> = {
  branches: [{ id: A, name: { ar: 'فرع تجريبي', en: 'Test branch' }, canManage: true }],
  canManageCompany: false,
};
const READER: Partial<AtmCrewListsDto> = {
  branches: lists().branches.map((branch) => ({ ...branch, canManage: false })),
  canManageCompany: false,
};

const store = () =>
  configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale: 'ar' as Locale, dir: 'rtl' as const },
      auth: {
        me: { id: 'u-1', permissions: {} } as unknown as MeDto,
        status: 'signedIn' as const,
      },
      ui: { theme: 'dark' as const, sidebarOpen: false },
    },
  });
const wrap = (node: JSX.Element, qc = new QueryClient(), url = '/atm/crew-lists'): string =>
  renderToStaticMarkup(
    <Provider store={store()}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[url]}>{node}</MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
const render = (over: Partial<AtmCrewListsDto> = {}, query = ''): string => {
  const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  qc.setQueryData(atmCrewListsKey(), lists(over));
  return wrap(
    <Routes>
      <Route path="/atm/crew-lists" element={<AtmCrewListsPage />} />
    </Routes>,
    qc,
    `/atm/crew-lists${query}`,
  );
};
/** One sector's card. */
const cardOf = (html: string, id: string): string => {
  const at = html.indexOf(`data-atm-sector="${id}"`);
  expect(at, id).toBeGreaterThan(-1);
  return html.slice(html.lastIndexOf('<section', at), html.indexOf('</section>', at));
};
const marks = (html: string, mark: string): string[] =>
  [...html.matchAll(new RegExp(`${mark}="([^"]+)"`, 'gu'))].map((m) => m[1] as string);

describe('the sectors with their lines inside them', () => {
  const html = render();

  it('under each branch in its order, the ones no branch owns first', () => {
    expect(marks(html, 'data-atm-sectors-of')).toEqual(['none', A, B]);
    expect(marks(html, 'data-atm-sector')).toEqual(['old', 's1', 's2', 's3']);
    expect(html).toContain(t('atm.crewLists.noBranch'));
    expect(html).toContain('فرع تجريبي');
    expect(html).toContain(t('atm.crewLists.counts', { sectors: '2', lines: '3' }));
  });

  it('a card: its lines in order, each with a grip, a pen, a stop or a start, and the arrows', () => {
    const card = cardOf(html, 's1');
    expect(marks(card, 'data-atm-line')).toEqual(['s1-0', 's1-1', 's1-2']);
    expect(marks(card, 'data-drag-handle')).toHaveLength(3);
    expect(marks(card, 'data-atm-line-toggle')).toEqual(['archive', 'archive', 'restore']);
    // A stopped line stays, and says so.
    expect(card).toContain(t('operations.common.inactive'));
    expect(card).toContain('data-atm-sector-next="lines"');
    expect(card).toMatch(new RegExp(`aria-label="${t('atm.crewLists.line.up')}"[^>]*disabled=""`));
    // The stopped sector is started again from its card, and says it holds no line.
    const stopped = cardOf(html, 's2');
    expect(stopped).toContain('data-atm-sector-toggle="restore"');
    expect(stopped).toContain(t('atm.crewLists.lines.empty'));
  });

  it('CL-4 — a sector with no branch asks for one, and takes no line', () => {
    const card = cardOf(html, 'old');
    expect(card).toContain('data-atm-sector-next="branch"');
    expect(card).toContain(t('atm.crewLists.sector.looseHint'));
    expect(card).not.toContain(t('atm.crewLists.lines.add'));
  });

  it('`?branch=` shows one branch and what every branch is offered; a stranger’s is no filter', () => {
    expect(marks(render({}, `?branch=${B}`), 'data-atm-sector')).toEqual(['old', 's3']);
    expect(marks(render({}, '?branch=elsewhere'), 'data-atm-sector')).toHaveLength(4);
  });
});

describe('who may change what (CL-8)', () => {
  it('a branch’s manager: his sectors and lines — not a shared one, not the types', () => {
    const html = render({ ...OF_A, sectors: lists().sectors.filter((s) => s.id !== 's3') });
    expect(html).toContain('data-crew-lists-add="sectors"');
    expect(cardOf(html, 's1')).toContain('data-atm-sector-actions');
    expect(cardOf(html, 'old')).not.toContain('<button');
    const types = render(OF_A, '?tab=types');
    expect(types).toContain('نوع تجريبي');
    expect(types).not.toContain('data-crew-lists-add');
    expect(types).not.toContain('data-shift-type-toggle');
    expect(types).toContain('data-crew-view-only="true"');
  });

  it('another branch shown: no add, and no button on its cards', () => {
    const html = render(
      { branches: lists().branches.map((b) => ({ ...b, canManage: b.id === A })) },
      `?branch=${B}`,
    );
    expect(html).not.toContain('data-crew-lists-add');
    expect(cardOf(html, 's3')).not.toContain('<button');
  });

  it('a reader: everything, and no button', () => {
    const html = render(READER);
    expect(marks(html, 'data-atm-sector')).toHaveLength(4);
    for (const id of ['old', 's1', 's2', 's3']) expect(cardOf(html, id)).not.toContain('<button');
    expect(html).not.toContain('draggable');
    expect(html).toContain(t('atm.crewLists.viewOnly'));
  });
});

describe('«الأنواع»', () => {
  it('is ATM’s own list in the reference data’s table', () => {
    const html = render({}, '?tab=types');
    expect(html).toMatch(/aria-selected="true"[^>]*data-crew-lists-tab="types"/u);
    expect(html).toContain('data-shift-type-actions="t1"');
    expect(html).toContain('data-crew-lists-add="types"');
    expect(html).not.toContain('data-atm-sector=');
  });

  it('an empty page says what to do', () => {
    const html = render({ sectors: [] });
    expect(html).toContain(t('atm.crewLists.empty'));
    expect(html).toContain(t('atm.crewLists.emptyHint'));
  });
});

describe('the sector’s form', () => {
  const form = (value: AtmCrewListsSectorDto | null, branchId: string | null = null): string =>
    wrap(
      <SectorDialog
        open
        sector={value}
        branches={lists().branches}
        defaultBranchId={branchId}
        onClose={() => undefined}
      />,
    );

  it('a new one: a branch to choose, its names, and its lines in one box', () => {
    const html = form(null);
    expect(html).toContain('data-crew-sector-branch="true"');
    expect(html).toContain(t('atm.crew.branchSelect'));
    expect(html).toContain('data-crew-lines-box="true"');
    expect(html).toContain(t('atm.crewLists.lines.namesHint'));
  });

  it('an old one: no lines box — they are added on its card — and what a new branch means', () => {
    const html = form(lists().sectors[0] ?? null);
    expect(html).not.toContain('data-crew-lines-box');
    expect(html).toContain(t('atm.crewLists.sector.branchHint'));
  });
});

describe('a write', () => {
  it('re-reads the page and stales both boards, refused or not', async () => {
    const qc = new QueryClient();
    const invalidate = vi.spyOn(qc, 'invalidateQueries');
    let add: ReturnType<typeof useAddAtmCrewLines> | undefined;
    const Probe = (): null => {
      add = useAddAtmCrewLines();
      return null;
    };
    wrap(<Probe />, qc);
    vi.mocked(api.addAtmCrewLines).mockRejectedValueOnce(new Error('refused'));
    await expect(add?.mutateAsync({ sectorId: 's1', body: { names: ['خط'] } })).rejects.toThrow(
      'refused',
    );
    expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual([
      atmCrewKeys.board,
      atmCrewKeys.standing,
      atmCrewKeys.lists,
    ]);
  });
});

describe('the board’s «الاتجاه» over a sector’s lines (§6.2)', () => {
  const box = (over: Partial<Parameters<typeof LinePicker>[0]>): string =>
    wrap(
      <LinePicker
        rowKey="r1"
        value="خط أول"
        groups={[]}
        sectorId="s1"
        held={null}
        kept={null}
        locale="ar"
        disabled={false}
        onChange={() => undefined}
        {...over}
      />,
    );

  it('shows the line, one stopped since with «(موقوف)», one that is none of them with why', () => {
    expect(box({})).toContain('>خط أول<');
    expect(box({ value: null })).toContain(t('atm.crew.line.choose'));
    expect(box({ kept: 'stopped' })).toContain('خط أول (موقوف)');
    const odd = box({ kept: 'notALine' });
    expect(odd).toContain(t('atm.crew.line.notALine', { name: 'خط أول' }));
    expect(odd).toContain('data-line-kept="notALine"');
  });

  it('a refused save marks the box and says why', () => {
    const html = box({ refused: 'سبب' });
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('title="سبب"');
  });
});
