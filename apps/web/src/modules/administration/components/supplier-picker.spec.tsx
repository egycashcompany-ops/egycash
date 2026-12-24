// The box that invites a supplier to an RFQ (P3 plan §9.4), the module's third reference picker,
// proven against what it renders: open to exactly the key the supplier list takes, and a sentence —
// never a 403 — to anyone else; the active suppliers only, narrowed by a category where the reader
// may read the categories; a supplier already on the list marked; its code whole, left to right; and
// a pick handing the caller what its list holds, then the focus back to the box.
//
// The suite runs in node with no DOM, so nothing can be typed: React's `useState` is replaced by one
// that starts an empty string as `state.typed`, as the item picker's own spec does. The category is
// an empty string too, so a typed search is seeded under the category the same word names. The shared
// picker is watched, and a pick is handed over as it would hand one.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type * as PickerModule from './ReferencePicker';
import { type AdministrationSupplierDto, type Paginated } from '@ecms/contracts';
import { supplierListKey } from '../api/administration-keys';
import { ar, pageOf, renderScreen } from '../screen-fixtures';
import { supplier } from '../supplier-fixtures';
import { ReferencePicker } from './ReferencePicker';
import { SUPPLIER_PICKER_GRANT, SupplierPicker, type PickedSupplier } from './SupplierPicker';

const state = vi.hoisted(() => ({ typed: '' }));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    useState: (initial: unknown) => actual.useState(initial === '' ? state.typed : initial),
  };
});

vi.mock('./ReferencePicker', async (importOriginal) => {
  const actual = await importOriginal<typeof PickerModule>();
  return { ...actual, ReferencePicker: vi.fn(actual.ReferencePicker) };
});

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'SupplierPicker.tsx'), 'utf8');
const QUERIES = readFileSync(join(HERE, '../api/suppliers-queries.ts'), 'utf8');
/** One hook of them as written, and no other's. */
const hook = (name: string): string =>
  QUERIES.slice(QUERIES.indexOf(`export const ${name} =`)).split('\n  });')[0] ?? '';

const VIEW = 'administrationSupplier.view';
const P = 'administration.rfqs.suppliers';

const PAPER = supplier({ id: 's-paper', code: 'SUP-00012' });
const PENS = supplier({
  id: 's-pens',
  code: 'SUP-00031',
  name: { ar: 'مورد الأقلام', en: 'Pens supplier' },
});

const drawn = (
  keys: readonly string[] = [VIEW],
  found: readonly (readonly [string, Paginated<AdministrationSupplierDto>])[] = [],
  invited: readonly string[] = [],
  onPick: (supplier: PickedSupplier) => void = () => undefined,
): string =>
  renderScreen({
    element: <SupplierPicker invited={invited} onPick={onPick} />,
    route: '/',
    path: '/',
    keys,
    seed: found.map(([search, page]) => [
      supplierListKey({ picker: search, isActive: true, categoryId: state.typed }),
      page,
    ]),
  });

beforeEach(() => {
  state.typed = '';
});

describe('the supplier box', () => {
  it('opens to the supplier read alone, and says so in a sentence to anyone else', () => {
    expect(SUPPLIER_PICKER_GRANT).toBe(VIEW);
    expect(drawn()).toContain(`placeholder="${ar(`${P}.placeholder`)}"`);
    const closed = drawn(['administrationRfq.edit', 'administrationCatalog.manage']);
    expect(closed).toContain(ar(`${P}.noAccess`));
    expect(closed).not.toContain('placeholder=');
    // No category to narrow by either, over a box that answers nothing.
    expect(closed).not.toContain('<select');
  });

  it('offers the category filter only to a reader who may read the categories', () => {
    const buyer = drawn([VIEW, 'administrationItem.view']);
    expect(buyer).toContain('<select');
    expect(buyer).toContain(ar('administration.suppliers.allCategories'));
    // The supplier read alone does not open the categories: the search stands without it.
    expect(drawn([VIEW])).not.toContain('<select');
    expect(SOURCE).toMatch(/value=\{categoryId\}\s+onChange=\{setCategoryId\}/u);
  });

  it('asks the server for the active suppliers only, once something is typed', () => {
    const search = hook('useSupplierSearch');
    // Said to the server, not only in the key the answer is kept under.
    expect(search.slice(search.indexOf('api.listSuppliers('))).toContain('isActive: true');
    expect(search).toMatch(/enabled: enabled && search\.trim\(\) !== ''/u);
    // The category alone lists nothing, and is not sent while none is chosen.
    expect(search).toMatch(/categoryId === '' \? \{\} : \{ categoryId \}/u);
  });

  it('is apart from the search of a register’s filter, which asks for retired suppliers too (P4.W1)', () => {
    const filter = hook('useSupplierFilterSearch');
    expect(filter).toContain('api.listSuppliers({ search, page: 1');
    expect(filter).not.toContain('isActive');
    // Under a key of its own, so neither answers for the other; and once something is typed.
    expect(filter).toContain('supplierListKey({ picker: search, all: true })');
    expect(filter).toMatch(/enabled: enabled && search\.trim\(\) !== ''/u);
  });

  it('draws each supplier by name with its code whole, and marks one already invited', () => {
    state.typed = 'مورد';
    const html = drawn([VIEW], [['مورد', pageOf([PAPER, PENS])]], ['s-pens']);
    expect(html).toContain('>مورد الأقلام<');
    expect(html).toContain(
      '<span class="shrink-0 whitespace-nowrap font-mono text-xs text-slate-500 dark:text-slate-400" dir="ltr">SUP-00012</span>',
    );
    // The mark on the one invited, alone.
    expect(html.match(new RegExp(`>${ar(`${P}.invited`)}<`, 'gu'))).toHaveLength(1);
    const at = html.indexOf('SUP-00012');
    expect(html.indexOf(`>${ar(`${P}.invited`)}<`)).toBeGreaterThan(at);
  });

  it('says when no active supplier matches', () => {
    state.typed = 'لا شيء';
    expect(drawn([VIEW], [['لا شيء', pageOf([])]])).toContain(ar(`${P}.noResults`));
  });

  it('hands the caller the id, the code and the name, and keeps no pick of its own', () => {
    const onPick = vi.fn();
    drawn(undefined, undefined, undefined, onPick);
    const picker = vi.mocked(ReferencePicker).mock.lastCall?.[0];
    picker?.onChange('s-pens', 'مورد الأقلام', PENS as never);
    expect(onPick.mock.calls).toEqual([
      [{ supplierId: 's-pens', code: 'SUP-00031', name: PENS.name }],
    ]);
    // A pick taken back hands nothing over.
    picker?.onChange('', '', undefined);
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(SOURCE).toMatch(/value=""\s+valueLabel=""/u);
  });

  it('takes the focus back after a pick, whose row goes with the results', () => {
    expect(SOURCE).toMatch(
      /onPick\(\{[^}]*\}\);\s+rootRef\.current\?\.querySelector<HTMLInputElement>\('input\[type="search"\]'\)\?\.focus\(\);/u,
    );
    expect(SOURCE).toMatch(/<div\s+ref=\{rootRef\}/u);
    // The one search box under it.
    expect(drawn([VIEW, 'administrationItem.view']).match(/<input type="search"/gu)).toHaveLength(
      1,
    );
  });

  it('sends nothing on Enter in its search box, inside the RFQ’s form', () => {
    expect(SOURCE).toContain(
      "if (e.key === 'Enter' && e.target instanceof HTMLInputElement) e.preventDefault();",
    );
  });
});
