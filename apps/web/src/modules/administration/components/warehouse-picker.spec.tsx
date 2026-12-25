// The warehouse box of a purchase order's form (P4 plan §9.4; P4.W2), proven against what it renders:
// open to the one key the warehouses' read takes, and a sentence, never a 403, to anyone else; the
// active warehouses only, eight for what was typed; each row its name, its branch and its code whole,
// left to right, since the search asks for a code or a name and two branches may use one name; a stored
// line named by what the order says of its warehouse, retired or not; and a pick handing the warehouse
// as an order's line names it. Then the store filter of a list's bar (P5.W1a): the retired ones found
// too, each marked, and the store an address holds named by whatever can say its name.
//
// The suite runs in node with no DOM, so nothing can be typed: React's `useState` is replaced by one
// that starts an empty string as `state.typed`, as the item box's own spec does, and keeps the filter's
// pick between two drawings; and the reference box they stand on is watched.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import { type AdministrationWarehouseDto, type Paginated } from '@ecms/contracts';
import { warehouseKey, warehouseListKey } from '../api/administration-keys';
import { useWarehouseFilterSearch } from '../api/warehouses-queries';
import { type OrderStore } from '../lib/purchase-order-form';
import { ar, pageOf, renderScreen, text, warehouse } from '../screen-fixtures';
import { ReferencePicker } from './ReferencePicker';
import {
  WAREHOUSE_PICKER_GRANT,
  WarehousePicker,
  useWarehouseFilter,
  warehousePickerLabel,
} from './WarehousePicker';

const state = vi.hoisted(() => ({
  typed: '',
  /** The reference box, as the last drawing drew it. */
  box: null as {
    onChange: (id: string, label: string, row?: unknown) => void;
    useSearch?: unknown;
  } | null,
  /** What a list's filter keeps of the last pick. */
  picked: null as unknown,
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    // The filter's pick is the one state here that starts as an object.
    useState: (initial: unknown) =>
      typeof initial === 'object' && initial !== null
        ? [state.picked ?? initial, (next: unknown) => (state.picked = next)]
        : actual.useState(initial === '' ? state.typed : initial),
  };
});
vi.mock('./ReferencePicker', async (importOriginal) => {
  const actual = await importOriginal<{ ReferencePicker: (props: never) => unknown }>();
  return {
    ...actual,
    ReferencePicker: (props: never) => {
      state.box = props;
      return actual.ReferencePicker(props);
    },
  };
});

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'WarehousePicker.tsx'), 'utf8');
const QUERIES = readFileSync(join(HERE, '../api/warehouses-queries.ts'), 'utf8');

const P = 'administration.warehouses.picker';
const MAIN = warehouse({
  id: 'w-1',
  code: 'CAI-01',
  name: { ar: 'المخزن الرئيسي', en: 'Main store' },
  branchName: { ar: 'القاهرة', en: 'Cairo' },
});
const STORE: OrderStore = {
  warehouseId: 'w-1',
  code: 'CAI-01',
  name: MAIN.name,
  branchName: MAIN.branchName,
};
const onChange = vi.fn();

const drawn = (
  value: OrderStore | null = null,
  {
    keys = [WAREHOUSE_PICKER_GRANT],
    found = [],
    error = false,
  }: {
    keys?: readonly string[];
    found?: readonly (readonly [string, Paginated<AdministrationWarehouseDto>])[];
    error?: boolean;
  } = {},
): string =>
  renderScreen({
    element: (
      <WarehousePicker
        value={value}
        onChange={onChange}
        error={error}
        searchLabel="بند 1 — المخزن"
      />
    ),
    route: '/',
    path: '/',
    keys,
    seed: found.map(([search, page]) => [
      warehouseListKey({ picker: search, isActive: true }),
      page,
    ]),
  });

beforeEach(() => {
  state.typed = '';
  state.picked = null;
  onChange.mockClear();
});

describe('the warehouse box', () => {
  it('opens to the one key the warehouses’ read takes, and says so in a sentence to anyone else', () => {
    const open = drawn();
    expect(open).toContain(`placeholder="${ar(`${P}.placeholder`)}"`);
    // Which line it is of, where many boxes repeat.
    expect(open).toContain('aria-label="بند 1 — المخزن"');
    const closed = drawn(null, { keys: ['administrationPurchaseOrder.create'] });
    expect(closed).toContain(ar(`${P}.noAccess`));
    expect(closed).not.toContain('placeholder=');
  });

  it('asks the server for the active warehouses only, eight for what was typed', () => {
    expect(QUERIES).toContain('queryKey: warehouseListKey({ picker: search, isActive: true }),');
    expect(QUERIES).toMatch(
      /api\.listWarehouses\(\{\s*search,\s*isActive: true,\s*page: 1,\s*pageSize: api\.WAREHOUSE_PICKER_ROWS,?\s*\}\),/u,
    );
    expect(QUERIES).toContain("enabled: enabled && search.trim() !== '',");
  });

  it('draws each row with its name, its branch where it is known, and its code whole', () => {
    state.typed = 'مخزن';
    const nameless = warehouse({ id: 'w-2', code: 'ALX-01', branchName: null });
    const html = drawn(null, { found: [['مخزن', pageOf([MAIN, nameless])]] });
    expect(text(html)).toContain('المخزن الرئيسي — القاهرة');
    expect(html).toMatch(
      /<span class="shrink-0 whitespace-nowrap font-mono [^"]*" dir="ltr">CAI-01<\/span>/u,
    );
    const alone = html.split('CAI-01')[1] ?? '';
    expect(alone).toContain('ALX-01');
    expect(alone).not.toContain('—');
    state.typed = 'لا شيء';
    expect(drawn(null, { found: [['لا شيء', pageOf([])]] })).toContain(ar(`${P}.noResults`));
  });

  it('names a stored warehouse by what the order says of it, red while its line is refused', () => {
    expect(warehousePickerLabel(STORE, 'ar')).toBe('المخزن الرئيسي (CAI-01) — القاهرة');
    expect(warehousePickerLabel({ ...STORE, branchName: null }, 'en')).toBe('Main store (CAI-01)');
    const stored = drawn(STORE);
    expect(stored).toContain('المخزن الرئيسي (CAI-01) — القاهرة');
    expect(stored).toContain(`title="${ar(`${P}.clearPick`)}"`);
    expect(stored).not.toContain('border-red-300');
    expect(drawn(STORE, { error: true })).toContain('border-red-300');
  });

  it('hands a pick as an order’s line names it, and a clear as none', () => {
    drawn();
    state.box?.onChange('w-1', 'x', MAIN);
    expect(onChange).toHaveBeenLastCalledWith(STORE);
    state.box?.onChange('', '');
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it('sends nothing on Enter in its search box, inside the order’s form', () => {
    expect(SOURCE).toContain(
      "if (e.key === 'Enter' && e.target instanceof HTMLInputElement) e.preventDefault();",
    );
  });
});

describe('the store filter of a list’s bar', () => {
  const RETIRED = warehouse({
    id: 'w-9',
    code: 'ALX-09',
    name: { ar: 'مخزن الإسكندرية القديم', en: 'Old Alexandria store' },
    isActive: false,
  });
  type Asked = Parameters<typeof useWarehouseFilter>[0];
  let filter: ReturnType<typeof useWarehouseFilter> | undefined;
  /** As a list's page writes it: the box under its own name, the pick told before the address. */
  const Filter = (asked: Asked): JSX.Element => {
    const store = useWarehouseFilter(asked);
    filter = store;
    return (
      <ReferencePicker
        {...store.box}
        searchLabel="المخزن"
        onChange={(id, _label, row) => {
          store.pick(id, row);
          onChange(id);
        }}
      />
    );
  };
  const bar = (
    asked: Partial<Asked> = {},
    {
      keys = [WAREHOUSE_PICKER_GRANT],
      seed = [],
    }: {
      keys?: readonly string[];
      seed?: readonly (readonly [readonly unknown[], unknown])[];
    } = {},
  ): string =>
    renderScreen({
      element: <Filter id="" ofRow={undefined} noRow={false} {...asked} />,
      route: '/',
      path: '/',
      keys,
      seed,
    });
  const NO_NAME = ar('administration.stock.filters.warehouse');

  it('finds the retired warehouses too, each marked, by a search of its own', () => {
    bar();
    expect(state.box?.useSearch).toBe(useWarehouseFilterSearch);
    const row = (one: AdministrationWarehouseDto): string =>
      renderScreen({
        element: <>{filter?.box.renderRow(one)}</>,
        route: '/',
        path: '/',
        keys: [],
      });
    const mark = ar('administration.status.inactive');
    expect(text(row(RETIRED))).toBe(`مخزن الإسكندرية القديم${mark}ALX-09`);
    expect(row(RETIRED)).toMatch(
      /<span class="shrink-0 whitespace-nowrap font-mono [^"]*" dir="ltr">ALX-09<\/span>/u,
    );
    expect(row(MAIN)).not.toContain(mark);
    // «نشط» would be false of what it looks through.
    const { noResults, placeholder } = filter?.box.texts ?? { noResults: '', placeholder: '' };
    expect(noResults).toBe('administration.stock.filters.warehouseNone');
    expect(placeholder).toBe('administration.stock.filters.warehousePlaceholder');
    expect(`${ar(noResults)} ${ar(placeholder)}`).not.toContain('نشط');
  });

  it('stands on the bar’s one line, on the store the address holds', () => {
    const html = bar({ id: 'w-1', ofRow: MAIN.name });
    expect(filter?.box).toMatchObject({ inBar: true, value: 'w-1', valueLabel: 'المخزن الرئيسي' });
    expect(html).toContain('title="المخزن الرئيسي"');
    expect(html).toContain(`title="${ar(`${P}.clearPick`)}"`);
  });

  it('names it by the pick, else a row of the list, else its own record, asked with no row alone', () => {
    const seed = [[warehouseKey('w-1'), warehouse({ id: 'w-1', name: RETIRED.name })]] as const;
    const label = (asked: Partial<Asked>): string | undefined => {
      bar({ id: 'w-1', ...asked }, { seed });
      return filter?.label;
    };
    expect(label({ ofRow: MAIN.name })).toBe('المخزن الرئيسي');
    expect(label({ noRow: true })).toBe('مخزن الإسكندرية القديم');
    // Until one says it, no name is said, and the filter is said still. A movement's row may have lost
    // its store, and says so by null.
    expect(label({})).toBe(NO_NAME);
    expect(label({ ofRow: null })).toBe(NO_NAME);
    // The pick is known before any row of it is read.
    state.box?.onChange('w-1', 'x', RETIRED);
    expect(state.picked).toEqual({ id: 'w-1', name: RETIRED.name });
    expect(onChange).toHaveBeenLastCalledWith('w-1');
    expect(label({})).toBe('مخزن الإسكندرية القديم');
    // Back to another store: the address is named, and not the last pick.
    expect(label({ id: 'w-2' })).toBe(NO_NAME);
    state.box?.onChange('', '');
    expect(state.picked).toEqual({ id: '', name: null });
  });

  it('is a sentence for whoever may not search, who is still told the store by a row, and asks no record', () => {
    const seed = [[warehouseKey('w-1'), MAIN]] as const;
    expect(bar({}, { keys: [] })).toContain(ar(`${P}.noAccess`));
    expect(filter?.allowed).toBe(false);
    bar({ id: 'w-1', ofRow: MAIN.name }, { keys: [] });
    expect(filter?.label).toBe('المخزن الرئيسي');
    bar({ id: 'w-1', noRow: true }, { keys: [], seed });
    expect(filter?.label).toBe(NO_NAME);
  });
});
