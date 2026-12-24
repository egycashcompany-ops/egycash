// The warehouse box of a purchase order's form (P4 plan §9.4; P4.W2), proven against what it renders:
// open to the one key the warehouses' read takes, and a sentence, never a 403, to anyone else; the
// active warehouses only, eight for what was typed; each row its name, its branch and its code whole,
// left to right, since the search asks for a code or a name and two branches may use one name; a stored
// line named by what the order says of its warehouse, retired or not; and a pick handing the warehouse
// as an order's line names it.
//
// The suite runs in node with no DOM, so nothing can be typed: React's `useState` is replaced by one
// that starts an empty string as `state.typed`, as the item box's own spec does, and the reference box
// it stands on is watched.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import { type AdministrationWarehouseDto, type Paginated } from '@ecms/contracts';
import { warehouseListKey } from '../api/administration-keys';
import { type OrderStore } from '../lib/purchase-order-form';
import { ar, pageOf, renderScreen, text, warehouse } from '../screen-fixtures';
import { WAREHOUSE_PICKER_GRANT, WarehousePicker, warehousePickerLabel } from './WarehousePicker';

const state = vi.hoisted(() => ({
  typed: '',
  /** The reference box, as the last drawing drew it. */
  box: null as { onChange: (id: string, label: string, row?: unknown) => void } | null,
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    useState: (initial: unknown) => actual.useState(initial === '' ? state.typed : initial),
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
