// The integrity report, proven against what it renders (P5 plan §7.15, §9.4): read by its press alone, for
// one store or for all; drawn for whoever holds the stock's key for the whole company, and a sentence, with
// nothing asked, for anybody else; what it says of itself before and after; the four checks whether they ran
// or not, how much each compared and what it found; a difference in words, its document a link where the
// reader has a key of its own; the first hundred told from all there are; and what a failure says here, where
// the shared words would mislead. How the press reads is in `reports-queries.spec.ts`.
//
// The suite runs in node with no DOM, so nothing is pressed in a page: the report's hook is watched, and what
// it holds is given to it.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as RouterModule from 'react-router-dom';
import type * as ButtonModule from '../../../shared/ui/Button';
import type * as DataTableModule from '../../../shared/ui/DataTable';
import type * as ErrorStateModule from '../../../shared/ui/states/ErrorState';
import type * as LinkChipModule from '../components/LinkChip';
import type * as ReferencePickerModule from '../components/ReferencePicker';
import type * as ReportsQueriesModule from '../api/reports-queries';
import {
  ErrorCodes,
  type AdministrationStockDifferenceDto,
  type AdministrationStockIntegrityCheck,
  type AdministrationStockIntegrityCheckDto,
  type AdministrationStockIntegrityDto,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { formatBusinessDateTime } from '../../../shared/lib/format';
import { Button } from '../../../shared/ui/Button';
import { DataTable } from '../../../shared/ui/DataTable';
import { ErrorState } from '../../../shared/ui/states/ErrorState';
import { warehouseKey } from '../api/administration-keys';
import { useStockIntegrity } from '../api/reports-queries';
import { useWarehouseFilterSearch } from '../api/warehouses-queries';
import { LinkChip } from '../components/LinkChip';
import { ReferencePicker } from '../components/ReferencePicker';
import {
  ar,
  headings,
  renderScreen,
  rowOf,
  text,
  warehouse,
  withBranchChosen,
} from '../screen-fixtures';
import { stockIntegrity } from '../stock-fixtures';
import { StockIntegrityPage } from './StockIntegrityPage';

const goTo = vi.hoisted(() => vi.fn<(sp: URLSearchParams) => void>());
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof RouterModule>();
  return { ...actual, useSearchParams: () => [actual.useSearchParams()[0], goTo] };
});
vi.mock('../api/reports-queries', async (importOriginal) => ({
  ...(await importOriginal<typeof ReportsQueriesModule>()),
  useStockIntegrity: vi.fn(),
}));
vi.mock('../../../shared/ui/Button', async (importOriginal) => {
  const actual = await importOriginal<typeof ButtonModule>();
  return { ...actual, Button: vi.fn(actual.Button) };
});
vi.mock('../../../shared/ui/DataTable', async (importOriginal) => {
  const actual = await importOriginal<typeof DataTableModule>();
  return { ...actual, DataTable: vi.fn(actual.DataTable) };
});
vi.mock('../../../shared/ui/states/ErrorState', async (importOriginal) => {
  const actual = await importOriginal<typeof ErrorStateModule>();
  return { ...actual, ErrorState: vi.fn(actual.ErrorState) };
});
vi.mock('../components/LinkChip', async (importOriginal) => {
  const actual = await importOriginal<typeof LinkChipModule>();
  return { ...actual, LinkChip: vi.fn(actual.LinkChip) };
});
vi.mock('../components/ReferencePicker', async (importOriginal) => {
  const actual = await importOriginal<typeof ReferencePickerModule>();
  return { ...actual, ReferencePicker: vi.fn(actual.ReferencePicker) };
});

const VIEW = 'administrationStock.view';
const WAREHOUSES = 'administrationWarehouse.view';
const P = 'administration.stock';
const I = `${P}.integrity`;
const PATH = '/administration/reports/stock-integrity';
const run = vi.fn();

type Held = Partial<Omit<ReturnType<typeof useStockIntegrity>, 'run'>>;
/** The page with what its query holds now: nothing yet, unless said. */
const render = (
  held: Held = {},
  {
    query = '',
    keys = [VIEW],
    ...more
  }: { query?: string } & Partial<
    Omit<Parameters<typeof renderScreen>[0], 'element' | 'path' | 'route'>
  > = {},
): string => {
  vi.mocked(useStockIntegrity).mockReturnValue({
    data: undefined,
    error: null,
    isFetching: false,
    run,
    ...held,
  });
  return renderScreen({
    element: <StockIntegrityPage />,
    route: PATH,
    path: `${PATH}${query}`,
    keys,
    ...more,
  });
};

const STORE = {
  id: 'w-1',
  code: 'CAI-01',
  name: { ar: 'مخزن القاهرة الرئيسي', en: 'Cairo main store' },
};
const PAPER = { id: 'i-1', code: 'ITM-00001', name: { ar: 'ورق تصوير', en: 'Copy paper' } };
const difference = (
  over: Partial<AdministrationStockDifferenceDto> = {},
): AdministrationStockDifferenceDto => ({
  figure: 'onHandQty',
  warehouse: STORE,
  item: PAPER,
  document: null,
  expected: 1200,
  actual: 1190,
  ...over,
});
const receipt = { kind: 'goodsReceipt', id: 'gr-1', number: 'GRN-2026-000001' } as const;

/** Every check clean but `check`. */
const finding = (
  check: AdministrationStockIntegrityCheck,
  over: Partial<AdministrationStockIntegrityCheckDto>,
  report: Partial<AdministrationStockIntegrityDto> = {},
): AdministrationStockIntegrityDto =>
  stockIntegrity({
    ...report,
    checks: stockIntegrity().checks.map((one) => (one.check === check ? { ...one, ...over } : one)),
  });
const with1 = (
  check: AdministrationStockIntegrityCheck,
  ...differences: AdministrationStockDifferenceDto[]
) => finding(check, { found: differences.length, differences });

const last = <Props,>(calls: readonly (readonly [Props, ...unknown[]])[]): Props | undefined =>
  calls.map(([props]) => props).at(-1);
const press = () =>
  vi
    .mocked(Button)
    .mock.calls.map(([props]) => props)
    .findLast((props) => 'data-stock-integrity-run' in props);
/** The card of a check, from its heading to the next one's. */
const cardOf = (html: string, check: AdministrationStockIntegrityCheck): string => {
  const at = html.indexOf(`>${ar(`${I}.check.${check}`)}</h3>`);
  expect(at, check).toBeGreaterThan(-1);
  const next = html.indexOf('<h3', at);
  return html.slice(at, next === -1 ? undefined : next);
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('the integrity report', () => {
  it('stands under the stock’s own crumb, a page read down, and says that it corrects nothing', () => {
    const html = render();
    expect(html).toMatch(new RegExp(`<h1[^>]*>${ar(`${I}.title`)}</h1>`, 'u'));
    expect(html).toContain('href="/administration"');
    expect(html).toMatch(
      new RegExp(`href="/administration/stock"[^>]*>${ar('administration.nav.stock')}<`, 'u'),
    );
    expect(html).not.toContain('min-h-0');
    expect(html).toMatch(new RegExp(`role="note"[^>]*><p>${ar(`${I}.readsOnly`)}</p>`, 'u'));
    // Neither a paper nor a file, and no act but its own press.
    expect(vi.mocked(Button).mock.calls.map(([props]) => props.children)).toEqual([ar(`${I}.run`)]);
  });

  it('is read by its press alone, which stays pressed while it runs', () => {
    const html = render();
    expect(run).not.toHaveBeenCalled();
    expect(text(html)).toContain(ar(`${I}.notRun`));
    press()?.onClick?.({} as never);
    expect(run).toHaveBeenCalledOnce();
    expect(press()?.loading).toBe(false);
    render({ isFetching: true });
    expect(press()?.loading).toBe(true);
  });

  it('is of the whole company: a narrower holder is told so, and nothing is asked for them', () => {
    for (const scope of ['branch', 'department', 'own', 'assigned']) {
      const html = render(
        { data: stockIntegrity() },
        {
          query: '?warehouse=w-1',
          me: { permissions: { [VIEW]: scope, [WAREHOUSES]: scope } as never },
        },
      );
      expect(text(html), scope).toContain(ar(`${I}.orgOnly`));
      expect(html, scope).toContain(`>${ar(`${I}.title`)}</h1>`);
      expect(useStockIntegrity, scope).not.toHaveBeenCalled();
      expect(Button, scope).not.toHaveBeenCalled();
      expect(text(html), scope).not.toContain(ar(`${I}.readsOnly`));
    }
  });

  it('says that the top bar’s branch does not narrow it, while one is chosen and only then', () => {
    expect(text(render())).not.toContain(ar(`${I}.wholeCompany`));
    for (const query of ['', '?warehouse=w-1'])
      expect(text(withBranchChosen(() => render({}, { query }))), query).toContain(
        ar(`${I}.wholeCompany`),
      );
  });
});

describe('the store it is asked for', () => {
  it('is every one until one is picked, which the address holds', () => {
    const every = text(render({}, { keys: [VIEW, WAREHOUSES] }));
    expect(useStockIntegrity).toHaveBeenLastCalledWith(null);
    expect(every).toContain(ar(`${P}.allWarehouses`));
    const box = last(vi.mocked(ReferencePicker).mock.calls);
    expect(box).toMatchObject({ value: '', allowed: true, inBar: true });
    expect(box?.useSearch).toBe(useWarehouseFilterSearch);
    box?.onChange('w-9', 'x', warehouse({ id: 'w-9' }));
    expect(String(goTo.mock.lastCall?.[0])).toBe('warehouse=w-9');
    const one = text(render({}, { query: '?warehouse=w-1', keys: [VIEW, WAREHOUSES] }));
    expect(useStockIntegrity).toHaveBeenLastCalledWith('w-1');
    expect(one).not.toContain(ar(`${P}.allWarehouses`));
    last(vi.mocked(ReferencePicker).mock.calls)?.onChange('', '');
    expect(String(goTo.mock.lastCall?.[0])).toBe('');
    // A pick changes what a press would read, and reads nothing.
    expect(run).not.toHaveBeenCalled();
  });

  it('is named by its record before a report of it is read, and by the report after', () => {
    const query = '?warehouse=w-1';
    const keys = [VIEW, WAREHOUSES];
    const seed = [
      [warehouseKey('w-1'), warehouse({ name: { ar: 'مخزن بسجله', en: 'X' } })],
    ] as const;
    render({}, { query, keys, seed });
    expect(last(vi.mocked(ReferencePicker).mock.calls)?.valueLabel).toBe('مخزن بسجله');
    render({ data: stockIntegrity({ warehouse: STORE }) }, { query, keys, seed });
    expect(last(vi.mocked(ReferencePicker).mock.calls)?.valueLabel).toBe('مخزن القاهرة الرئيسي');
  });

  it('is a chip, or a sentence, for a reader who may not search the stores', () => {
    render({ data: stockIntegrity({ warehouse: STORE }) }, { query: '?warehouse=w-1' });
    const chip = last(vi.mocked(LinkChip).mock.calls);
    expect(chip).toMatchObject({ of: 'warehouse', label: 'مخزن القاهرة الرئيسي' });
    chip?.onClear();
    expect(String(goTo.mock.lastCall?.[0])).toBe('');
    expect(text(render())).toContain(ar('administration.warehouses.picker.noAccess'));
  });
});

describe('what stands in the results’ place', () => {
  const read = finding('balances', { found: 1, differences: [difference()] });
  const failed = (error: Error, query = ''): string =>
    text(render({ data: read, error }, { query }));

  it('is the words of a read that takes long, while it runs, and never the answer before it', () => {
    const html = text(render({ data: read, isFetching: true, error: new Error('boom') }));
    expect(html).toContain(ar(`${I}.running`));
    for (const old of [`${I}.check.balances`, `${I}.remedy`, `${I}.notRun`, 'common.error.title'])
      expect(html, old).not.toContain(ar(old));
  });

  it('is a failure in the shared words, again by the press, and never the answer before it', () => {
    const lost = new ApiError(ErrorCodes.INTERNAL, 'x', 500);
    const html = failed(lost);
    expect(html).toContain(errorMessage(lost, 'ar'));
    expect(html).not.toContain(ar(`${I}.check.balances`));
    last(vi.mocked(ErrorState).mock.calls)?.onRetry?.();
    expect(run).toHaveBeenCalledOnce();
  });

  it('says of a refusal that the report is the whole company’s, as before a press', () => {
    const refused = new ApiError(ErrorCodes.FORBIDDEN, 'x', 403);
    const html = failed(refused);
    expect(html).toContain(ar(`${I}.orgOnly`));
    expect(html).not.toContain(errorMessage(refused, 'ar'));
  });

  it('says of a read too long that one store may be read, and to whom asked for one only that it was', () => {
    const long = new ApiError(ErrorCodes.QUERY_TIMEOUT, 'x', 503);
    const every = failed(long);
    expect(every).toContain(`${ar(`${I}.tooLong`)} ${ar(`${I}.oneWarehouse`)}`);
    const one = failed(long, '?warehouse=w-1');
    expect(one).toContain(ar(`${I}.tooLong`));
    expect(one).not.toContain(ar(`${I}.oneWarehouse`));
    // The shared words narrow a period, and there is none.
    for (const html of [every, one]) expect(html).not.toContain(errorMessage(long, 'ar'));
  });

  it('says that the store was not found, and never that it may be another branch’s', () => {
    const missing = new ApiError(ErrorCodes.NOT_FOUND, 'x', 404);
    const html = withBranchChosen(() => failed(missing, '?warehouse=w-1'));
    expect(html).toContain(ar(`${P}.warehouseCard.notFound`));
    expect(html).not.toContain(ar('administration.refusals.otherBranch'));
    // Of every store, no store was asked for.
    expect(failed(missing)).not.toContain(ar(`${P}.warehouseCard.notFound`));
  });
});

describe('a report that was read', () => {
  it('says when, and of which store, by the answer and never by the box', () => {
    const checkedAt = '2026-12-17T22:30:00.000Z';
    const when = ar(`${I}.readAt`, { at: formatBusinessDateTime(checkedAt, 'ar') });
    const every = text(
      render({ data: stockIntegrity({ checkedAt }) }, { query: '?warehouse=w-1' }),
    );
    expect(every).toContain(`${ar(`${P}.allWarehouses`)}${when}`);
    const one = text(render({ data: stockIntegrity({ checkedAt, warehouse: STORE }) }));
    expect(one).toContain(`مخزن القاهرة الرئيسيCAI-01${when}`);
  });

  it('holds the four checks in order, each with what must be equal and how much it compared', () => {
    const html = render({
      data: stockIntegrity({
        checks: stockIntegrity().checks.map((check, i) => ({ ...check, compared: 1200 + i })),
      }),
    });
    const names = ['balances', 'documents', 'counters', 'requests'] as const;
    expect([...html.matchAll(/<h3[^>]*>([^<]*)<\/h3>/gu)].map((m) => m[1])).toEqual(
      names.map((check) => ar(`${I}.check.${check}`)),
    );
    for (const [i, check] of names.entries()) {
      const said = text(cardOf(html, check).replace(/<\/(?:p|span|h3)>/gu, '|'));
      expect(said, check).toContain(ar(`${I}.checkIs.${check}`));
      expect(said, check).toContain(`${ar(`${I}.compared.${check}`)}|1,20${String(i)}|`);
      expect(said, check).toContain(`${ar(`${I}.found`)}|0|`);
      expect(said, check).toContain(ar(`${I}.none`));
    }
    expect(DataTable).not.toHaveBeenCalled();
  });

  it('is called clean, in green and in words, where every check that ran found nothing', () => {
    const clean = new RegExp(
      `<p role="status" class="[^"]*emerald[^"]*">${ar(`${I}.clean`)}</p>`,
      'u',
    );
    expect(render({ data: stockIntegrity() })).toMatch(clean);
    for (const { check } of stockIntegrity().checks) {
      const html = render({ data: with1(check, difference()) });
      expect(html, check).not.toContain(ar(`${I}.clean`));
      // What is done about it is said once, and nothing here does it.
      for (const words of ['remedy', 'noAdjustment'])
        expect(html.split(ar(`${I}.${words}`)), check).toHaveLength(2);
    }
    const said = text(render({ data: stockIntegrity() }));
    for (const words of ['remedy', 'noAdjustment']) expect(said).not.toContain(ar(`${I}.${words}`));
  });

  it('draws no figure of a check that did not run, for its zeroes compared nothing', () => {
    const notRun = { ran: false, compared: 0, found: 0, differences: [] };
    const html = render({
      data: stockIntegrity({
        warehouse: STORE,
        checks: stockIntegrity().checks.map((check) =>
          check.check === 'counters' || check.check === 'requests'
            ? { ...check, ...notRun }
            : check,
        ),
      }),
    });
    for (const check of ['counters', 'requests'] as const) {
      const said = text(cardOf(html, check));
      expect(said, check).toContain(ar(`${I}.notOfOne`));
      for (const words of [`${I}.compared.${check}`, `${I}.found`, `${I}.none`])
        expect(said, check).not.toContain(ar(words));
      expect(said, check).not.toMatch(/\d/u);
    }
    for (const check of ['balances', 'documents'] as const)
      expect(text(cardOf(html, check)), check).not.toContain(ar(`${I}.notOfOne`));
    // Those that did run are clean, and the two cards say the rest.
    expect(html).toContain(ar(`${I}.clean`));
  });
});

describe('a difference', () => {
  const FIGURE = ar(`${I}.figureColumn`);
  const [EXPECTED, ACTUAL] = [ar(`${I}.expected`), ar(`${I}.actual`)];
  const [DOCUMENT, ITEM, WAREHOUSE] = [
    ar(`${P}.movements.columns.document`),
    ar(`${P}.columns.item`),
    ar(`${P}.columns.warehouse`),
  ];

  it('stands under the columns that its check is of, between what differs and the two figures', () => {
    for (const [check, one, columns, cells] of [
      [
        'balances',
        difference(),
        [ITEM, WAREHOUSE],
        ['الرصيد', 'ورق تصويرITM-00001', 'مخزن القاهرة الرئيسيCAI-01', '1,200', '1,190'],
      ],
      [
        'documents',
        difference({ figure: 'movedQty', document: receipt, expected: 5, actual: 0 }),
        [DOCUMENT, ITEM, WAREHOUSE],
        [
          'الكمية المحرَّكة',
          'إذن استلامGRN-2026-000001',
          'ورق تصويرITM-00001',
          'مخزن القاهرة الرئيسيCAI-01',
          '5',
          '0',
        ],
      ],
      [
        'counters',
        difference({
          figure: 'receivedQty',
          warehouse: null,
          document: { kind: 'purchaseOrder', id: 'po-1', number: 'PO-2026-000001' },
          expected: 7,
          actual: 8,
        }),
        [DOCUMENT, ITEM],
        ['المستلم على أمر الشراء', 'أمر شراءPO-2026-000001', 'ورق تصويرITM-00001', '7', '8'],
      ],
      [
        'requests',
        difference({
          figure: 'status',
          warehouse: null,
          item: null,
          document: { kind: 'purchaseRequest', id: 'pr-1', number: 'PR-2026-000001' },
          expected: 'closed',
          actual: 'approved',
        }),
        [DOCUMENT],
        ['الحالة', 'طلب شراءPR-2026-000001', 'مغلق', 'معتمد'],
      ],
    ] as const) {
      const html = render({ data: with1(check, one) });
      expect(headings(html), check).toEqual([FIGURE, ...columns, EXPECTED, ACTUAL]);
      expect(rowOf(html, text(String(cells[0]))).map(text), check).toEqual(cells);
      expect(text(html), check).not.toContain(ar(`${I}.warehouseGone`));
      expect(last(vi.mocked(DataTable).mock.calls)?.embedded, check).toBe(true);
    }
  });

  it('says of an item or a store that is there no more that it is gone', () => {
    const gone = { code: null, name: null };
    const html = render({
      data: with1(
        'balances',
        difference({ item: { id: 'i-9', ...gone }, warehouse: { id: 'w-9', ...gone } }),
      ),
    });
    expect(rowOf(html, '1,190').map(text).slice(1, 3)).toEqual([
      ar(`${I}.itemGone`),
      ar(`${I}.warehouseGone`),
    ]);
    expect(text(html)).not.toMatch(/null|—/u);
    // One that the row is not of at all is a dash, and nothing is said to be gone.
    const ofNone = render({
      data: with1('documents', difference({ item: null, warehouse: null, document: null })),
    });
    expect(rowOf(ofNone, '1,190').map(text).slice(1, 4)).toEqual(['—', '—', '—']);
  });

  it('says of a movement without a document what it moved, and where, and that the check looks for it', () => {
    const moved = difference({ figure: 'movedQty', expected: 0, actual: 1190 });
    const html = render({ data: with1('documents', moved) });
    const [figure, document, ...rest] = rowOf(html, '1,190').map(text);
    expect([figure, document]).toEqual([ar(`${I}.figure.movedQty`), '—']);
    expect(rest).toEqual([
      expect.stringContaining(PAPER.name.ar),
      expect.stringContaining(STORE.name.ar),
      '0',
      '1,190',
    ]);
    expect(rowOf(html, '1,190').join('')).not.toContain('href=');
    expect(ar(`${I}.checkIs.documents`)).toMatch(/حركة بلا مستند/u);
  });

  it('links its document for a reader with any key of its record, and says one that has no number', () => {
    const link = (keys: string[], document: AdministrationStockDifferenceDto['document']) =>
      /href="([^"]+)"/u.exec(
        rowOf(
          render({ data: with1('documents', difference({ document })) }, { keys: [VIEW, ...keys] }),
          '1,190',
        )[1] ?? '',
      )?.[1];
    expect(link([], receipt)).toBeUndefined();
    expect(link(['administrationGoodsReceipt.view'], receipt)).toBe(
      '/administration/goods-receipts/gr-1',
    );
    const adjustment = { kind: 'stockAdjustment', id: 'adj-1', number: 'ADJ-2026-000001' } as const;
    expect(link(['administrationStockAdjustment.approve'], adjustment)).toBe(
      '/administration/stock-adjustments/adj-1',
    );
    const draft = render({
      data: with1('documents', difference({ document: { ...adjustment, number: null } })),
    });
    expect(text(rowOf(draft, '1,190')[1] ?? '')).toBe(
      `تسوية مخزنية${ar('administration.purchaseRequests.noNumber')}`,
    );
  });

  it('keeps its row where another is alike in all the answer names', () => {
    const twin = difference({
      figure: 'receivedQty',
      warehouse: null,
      document: { kind: 'purchaseOrder', id: 'po-1', number: 'PO-2026-000001' },
      expected: 5,
      actual: 0,
    });
    render({ data: with1('counters', twin, twin) });
    const table = last(vi.mocked(DataTable).mock.calls);
    const keys = table?.rows.map((row) => table.rowKey(row));
    expect(new Set(keys).size).toBe(2);
  });

  it('is one of all that were found, and the list says where it is the first of them alone', () => {
    const listed = Array.from({ length: 100 }, () => difference());
    const some = text(render({ data: finding('balances', { found: 1234, differences: listed }) }));
    expect(some).toContain(ar(`${I}.first`, { listed: '100', found: '1,234' }));
    expect(some).toContain(`${ar(`${I}.found`)}1,234`);
    const all = text(render({ data: with1('balances', ...listed) }));
    expect(all).toContain(`${ar(`${I}.found`)}100`);
    expect(all).not.toContain(ar(`${I}.first`).split('{{')[0]);
  });
});
