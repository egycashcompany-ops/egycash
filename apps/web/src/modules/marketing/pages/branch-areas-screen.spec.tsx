// «تعيين المناطق», proven against what it renders (design §5.4): nothing before a bank is chosen, a box
// for who may set an area and its name for who may not, a retired area kept on its branch alone, the
// suggestion as a button and never a choice made, and the count of the branches still without one.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { branchAreaBanksKey, branchAreaListKey, wholeListKey } from '../api/marketing-keys';
import { ar, branchArea, headings, listRow, renderScreen, rowOf, text } from '../screen-fixtures';
import { BranchAreasPage } from './BranchAreasPage';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

const SOURCE = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), 'BranchAreasPage.tsx'),
  'utf8',
);
const VIEW = 'marketingCatalog.view';
const MANAGE = 'marketingCatalog.manage';
const CAIRO = listRow();
const DELTA = listRow({ id: 'a-2', name: { ar: 'الدلتا', en: 'Delta' } });
const RETIRED = listRow({
  id: 'a-9',
  name: { ar: 'منطقة قديمة', en: 'Old area' },
  isActive: false,
});
const BANKS = [{ id: 'b-1', name: { ar: 'بنك النيل', en: 'Nile Bank' }, isActive: true }];

const BRANCHES = [
  branchArea({ suggestion: { id: CAIRO.id, name: CAIRO.name } }),
  branchArea({
    branchId: 'br-2',
    code: '102',
    name: 'فرع طنطا',
    areaId: DELTA.id,
    areaName: DELTA.name,
  }),
  branchArea({
    branchId: 'br-3',
    code: '103',
    name: 'فرع قديم',
    areaId: RETIRED.id,
    areaName: RETIRED.name,
  }),
];

const render = (
  keys: string[],
  {
    path = '?bank=b-1',
    areas = [CAIRO, DELTA, RETIRED],
    unset = 1,
    areasRead = 'done' as 'done' | 'pending' | 'failed',
  } = {},
): string =>
  renderScreen({
    element: <BranchAreasPage />,
    route: '/marketing/branch-areas',
    path: `/marketing/branch-areas${path}`,
    keys,
    seed: [
      [branchAreaBanksKey(), BANKS],
      ...(areasRead === 'done' ? [[wholeListKey('areas'), areas] as const] : []),
      [
        branchAreaListKey('b-1', { page: 1, pageSize: 100, sortBy: 'name', sortDir: 'asc' }),
        { items: BRANCHES, meta: { page: 1, pageSize: 100, totalItems: 3, totalPages: 1, unset } },
      ],
    ],
    failing: areasRead === 'failed' ? [wholeListKey('areas')] : [],
  });

/** What a branch's box offers: each option's words, and the one it shows. */
const boxOf = (html: string, marker: string): { offered: string[]; shown: string | undefined } => {
  const cell = rowOf(html, marker).find((markup) => markup.includes('data-branch-area=')) ?? '';
  const options = [...cell.matchAll(/<option\b([^>]*)>([^<]*)<\/option>/gu)];
  return {
    offered: options.map((m) => m[2] ?? ''),
    shown: options.find((m) => (m[1] ?? '').includes('selected'))?.[2],
  };
};

describe('setting the branches’ areas', () => {
  it('waits for a bank, and asks for one', () => {
    const html = render([VIEW, MANAGE], { path: '' });
    expect(html).toContain(ar('marketing.branchAreas.chooseBankTitle'));
    expect(html).not.toContain('<table');
  });

  it('shows each branch beside what Operations wrote as its area', () => {
    const html = render([VIEW, MANAGE]);
    expect(headings(html).filter((heading) => heading !== '')).toEqual([
      ar('marketing.branchAreas.columns.code'),
      ar('marketing.branchAreas.columns.branch'),
      ar('marketing.branchAreas.columns.areaText'),
      ar('marketing.branchAreas.columns.area'),
      ar('common.status'),
    ]);
    expect(text(rowOf(html, 'فرع المعادي')[3] ?? '')).toBe('القاهرة الكبرى');
  });

  it('offers the active areas, and keeps a retired one on its own branch only, said retired', () => {
    const html = render([VIEW, MANAGE]);
    const none = ar('marketing.branchAreas.none');
    const retired = ar('marketing.branchAreas.retiredArea', { area: 'منطقة قديمة' });
    expect(boxOf(html, 'فرع المعادي')).toEqual({
      offered: [none, 'القاهرة الكبرى', 'الدلتا'],
      shown: none,
    });
    expect(boxOf(html, 'فرع طنطا').shown).toBe('الدلتا');
    expect(boxOf(html, 'فرع قديم')).toEqual({
      offered: [none, retired, 'القاهرة الكبرى', 'الدلتا'],
      shown: retired,
    });
  });

  it('suggests an area as a button, chooses nothing by itself, and has nothing to save yet', () => {
    const html = render([VIEW, MANAGE]);
    expect(html.split('data-branch-suggestion=')).toHaveLength(2);
    expect(html).toContain(ar('marketing.branchAreas.suggested', { area: 'القاهرة الكبرى' }));
    expect(html).not.toContain('data-branch-areas-unsaved');
    expect(html).not.toContain(`>${ar('marketing.branchAreas.discard')}<`);
  });

  it('gives a reader the names alone: no box, no tick, no suggestion', () => {
    const html = render([VIEW]);
    expect(text(rowOf(html, 'فرع طنطا')[3] ?? '')).toBe('الدلتا');
    expect(text(rowOf(html, 'فرع المعادي')[3] ?? '')).toBe(ar('marketing.branchAreas.none'));
    expect(html).not.toContain('data-branch-area=');
    expect(html).not.toContain('data-branch-suggestion=');
    expect(html).not.toContain('type="checkbox"');
  });

  it('says how many branches have no area, and when every one has', () => {
    expect(render([VIEW])).toContain(ar('marketing.branchAreas.unset.one'));
    expect(render([VIEW], { unset: 0 })).toContain(ar('marketing.branchAreas.allSet'));
  });

  it('says there is no active area to choose, where to add one', () => {
    expect(render([VIEW, MANAGE], { areas: [RETIRED] })).toContain('data-branch-areas-no-areas');
    expect(render([VIEW, MANAGE])).not.toContain('data-branch-areas-no-areas');
  });

  it('calls no area retired, and lets none be chosen, before the areas are read', () => {
    const html = render([VIEW, MANAGE], { areasRead: 'pending' });
    expect(boxOf(html, 'فرع طنطا').shown).toBe('الدلتا');
    expect(html).not.toContain('(موقوفة)');
    expect(html.match(/<select[^>]*data-branch-area=[^>]*>/gu)?.length).toBe(3);
    for (const box of html.match(/<select[^>]*data-branch-area=[^>]*>/gu) ?? []) {
      expect(box).toContain('disabled=""');
    }
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*data-branch-suggestion=/u);
  });

  it('says the areas did not load to who sets them, and still names them to who only reads', () => {
    const manager = render([VIEW, MANAGE], { areasRead: 'failed' });
    expect(manager).not.toContain('<table');
    expect(manager).toContain(ar('common.retry'));
    expect(manager).not.toContain('data-branch-areas-no-areas');
    expect(text(rowOf(render([VIEW], { areasRead: 'failed' }), 'فرع طنطا')[3] ?? '')).toBe(
      'الدلتا',
    );
  });

  it('asks before it drops choices — on another bank, on leaving, and on discarding them', () => {
    expect(SOURCE).toContain('const dirty = held.draft.size > 0;');
    expect(SOURCE).toContain('useUnsavedGuard({ dirty, onLeave: discard })');
    expect(SOURCE).toMatch(
      /if \(next === held\.bankId\) go\(\);\s*else \{\s*guard\.confirmLeave\(/u,
    );
    expect(SOURCE).toContain('if (dirty && held.bankId !== bankId) setDiscarding({ then: give });');
    expect(SOURCE).toContain('onClick={() => setDiscarding({})}');
  });
});
