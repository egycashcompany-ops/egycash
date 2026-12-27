// The supplier filter of a list's bar (P5.W3a), lifted out of the purchase orders' register, proven against
// what it hands the reference box: every supplier found, the retired ones marked; the one an address holds
// named by whatever can say the name, else in the list's own words; and a sentence, never a 403, for whoever
// may not search them. What the orders' register draws of it is that register's own spec.
//
// The suite runs in node with no DOM: React's `useState` is replaced by one that keeps the filter's pick
// between two drawings, and the reference box is watched.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import { type AdministrationSupplierDto } from '@ecms/contracts';
import { supplierKey } from '../api/administration-keys';
import { useSupplierFilterSearch } from '../api/suppliers-queries';
import { ar, renderScreen, text } from '../screen-fixtures';
import { supplier } from '../supplier-fixtures';
import { ReferencePicker } from './ReferencePicker';
import { useSupplierFilter } from './SupplierFilter';
import { SUPPLIER_PICKER_GRANT } from './SupplierPicker';

const state = vi.hoisted(() => ({
  /** The reference box, as the last drawing drew it. */
  box: null as {
    onChange: (id: string, label: string, row?: unknown) => void;
    useSearch?: unknown;
  } | null,
  /** What the filter keeps of the last pick. */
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
        : actual.useState(initial),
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

const P = 'administration.purchaseOrders.filters';
const CLEAR = 'administration.rfqs.suppliers.clearPick';
const UNNAMED = 'مورد محدَّد';
const PENS = supplier({ code: 'SUP-00031', name: { ar: 'مورد الأقلام', en: 'Pens supplier' } });
const RETIRED = supplier({
  id: 's-9',
  code: 'SUP-00009',
  name: { ar: 'مورد سابق', en: 'Former supplier' },
  isActive: false,
});

type Asked = Parameters<typeof useSupplierFilter>[0];
let filter: ReturnType<typeof useSupplierFilter> | undefined;
const onChange = vi.fn();
/** As a list's page writes it: the box under its own name, the pick told before the address. */
const Filter = (asked: Asked): JSX.Element => {
  const chosen = useSupplierFilter(asked);
  filter = chosen;
  return (
    <ReferencePicker
      {...chosen.box}
      searchLabel="المورد"
      onChange={(id, _label, row) => {
        chosen.pick(id, row);
        onChange(id);
      }}
    />
  );
};
const bar = (
  asked: Partial<Asked> = {},
  {
    keys = [SUPPLIER_PICKER_GRANT],
    seed = [],
  }: {
    keys?: readonly string[];
    seed?: readonly (readonly [readonly unknown[], unknown])[];
  } = {},
): string =>
  renderScreen({
    element: <Filter id="" ofRow={undefined} noRow={false} unnamed={UNNAMED} {...asked} />,
    route: '/',
    path: '/',
    keys,
    seed,
  });

beforeEach(() => {
  state.picked = null;
  onChange.mockClear();
});

describe('the supplier filter of a list’s bar', () => {
  it('finds the retired suppliers too, each marked, by the filter’s own search', () => {
    bar();
    // The picker's search asks for the active ones alone: the documents written on a retired one stay.
    expect(state.box?.useSearch).toBe(useSupplierFilterSearch);
    const row = (one: AdministrationSupplierDto): string =>
      renderScreen({
        element: <>{filter?.box.renderRow(one)}</>,
        route: '/',
        path: '/',
        keys: [],
      });
    const mark = ar('administration.status.inactive');
    expect(text(row(RETIRED))).toBe(`مورد سابق${mark}SUP-00009`);
    expect(row(RETIRED)).toMatch(
      /<span class="shrink-0 whitespace-nowrap font-mono [^"]*" dir="ltr">SUP-00009<\/span>/u,
    );
    expect(row(PENS)).not.toContain(mark);
    expect([filter?.box.rowId(PENS), filter?.box.rowLabel(PENS)]).toEqual(['s-1', 'مورد الأقلام']);
    // «نشط» would be false of what it looks through.
    const { noResults, placeholder } = filter?.box.texts ?? { noResults: '', placeholder: '' };
    expect([noResults, placeholder]).toEqual([`${P}.supplierNone`, `${P}.supplierPlaceholder`]);
    expect(`${ar(noResults)} ${ar(placeholder)}`).not.toContain('نشط');
  });

  it('stands on the bar’s one line, on the supplier the address holds', () => {
    const html = bar({ id: 's-1', ofRow: PENS.name });
    expect(filter?.box).toMatchObject({ inBar: true, value: 's-1', valueLabel: 'مورد الأقلام' });
    expect(html).toContain('title="مورد الأقلام"');
    expect(html).toContain(`title="${ar(CLEAR)}"`);
  });

  it('names them by the pick, else a row of the list, else their own record, asked with no row alone', () => {
    const seed = [[supplierKey('s-1'), { id: 's-1', name: RETIRED.name }]] as const;
    const label = (asked: Partial<Asked>): string | undefined => {
      bar({ id: 's-1', ...asked }, { seed });
      return filter?.label;
    };
    expect(label({ ofRow: PENS.name })).toBe('مورد الأقلام');
    expect(label({ noRow: true })).toBe('مورد سابق');
    // Until one says it, no name is said, and the filter is said still, in the list's own words.
    expect(label({})).toBe(UNNAMED);
    // The pick is known before any row of it is read.
    state.box?.onChange('s-1', 'x', RETIRED);
    expect(state.picked).toEqual({ id: 's-1', name: RETIRED.name });
    expect(onChange).toHaveBeenLastCalledWith('s-1');
    expect(label({})).toBe('مورد سابق');
    // Back to another supplier: the address is named, and not the last pick.
    expect(label({ id: 's-2' })).toBe(UNNAMED);
    state.box?.onChange('', '');
    expect(state.picked).toEqual({ id: '', name: null });
  });

  it('is a sentence for whoever may not search, who is still told them by a row, and asks no record', () => {
    const seed = [[supplierKey('s-1'), PENS]] as const;
    expect(bar({}, { keys: [] })).toContain(ar(`${P}.supplierNoAccess`));
    expect(filter?.allowed).toBe(false);
    bar({ id: 's-1', ofRow: PENS.name }, { keys: [] });
    expect(filter?.label).toBe('مورد الأقلام');
    bar({ id: 's-1', noRow: true }, { keys: [], seed });
    expect(filter?.label).toBe(UNNAMED);
  });
});
