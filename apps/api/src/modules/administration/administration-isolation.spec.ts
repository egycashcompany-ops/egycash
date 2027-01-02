// The module's boundary, held by source (design §3.6–§3.7, RK-02; Fleet's
// `drivers-are-derived.spec.ts` guard, widened from one import to the whole folder).
//
// Lint allows `modules → modules`, and its element-types rule does not stop the imports it
// disallows, so nothing in the build notices a file here reaching into IT's stores or Fleet's
// counter. This scan does: every import of every file in the module is resolved, and must land in
// this module, in `apps/api/src/shared`, in a platform barrel (or a kernel file — the kernel has no
// barrel), in the logger or env, or in a package. Inside the module, the feature graph of §3.6
// holds: `shared/` imports no feature, `catalog/` imports no other sub-module, and a feature
// reaches another only through its `index.ts`, never its model or repository (§3.4).
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = resolve(HERE, '../..');
const MODULES = resolve(SRC, 'modules');

const walk = (dir: string, out: string[] = []): string[] => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.name.endsWith('.ts')) out.push(full);
  }
  return out;
};

/** Every specifier a file imports, re-exports, imports dynamically or mocks. */
const specifiersOf = (source: string): string[] => [
  ...[...source.matchAll(/\bfrom\s+'([^']+)'/g)].map((m) => m[1] ?? ''),
  ...[...source.matchAll(/\bimport\(\s*'([^']+)'\s*\)/g)].map((m) => m[1] ?? ''),
  ...[...source.matchAll(/\bvi\.mock\(\s*'([^']+)'/g)].map((m) => m[1] ?? ''),
];

interface Import {
  file: string;
  specifier: string;
  /** Relative to `apps/api/src`, without extension; null for a package. */
  target: string | null;
}

const imports: Import[] = walk(HERE).flatMap((file) =>
  specifiersOf(readFileSync(file, 'utf8')).map((specifier) => ({
    file: relative(HERE, file),
    specifier,
    target: specifier.startsWith('.')
      ? relative(SRC, resolve(dirname(file), specifier))
          .split(sep)
          .join('/')
      : null,
  })),
);

/** The sub-module and feature a module file belongs to: `catalog/catalog-items`, `shared`, or root. */
const featureOf = (path: string): string => {
  const parts = path.split('/');
  if (parts.length === 1) return '';
  if (parts[0] === 'shared') return 'shared';
  return parts.length > 2 ? `${parts[0]}/${parts[1]}` : (parts[0] ?? '');
};

const OWN = 'modules/administration/';
/** The doc → DTO mapping every controller uses (§3.2) — the one root file a feature imports. */
const MAPPERS = 'administration.mappers';

describe('the scan', () => {
  it('reads the module’s imports at all — a scan that matched nothing would pass', () => {
    expect(imports.filter((entry) => entry.target !== null).length).toBeGreaterThan(30);
    expect(MODULES.endsWith(`${sep}modules`)).toBe(true);
  });
});

describe('no file imports another module (§3.7)', () => {
  it('every import that lands in modules/ lands in this module', () => {
    const foreign = imports
      .filter((entry) => entry.target?.startsWith('modules/') === true)
      .filter((entry) => !(entry.target ?? '').startsWith(OWN))
      .map((entry) => `${entry.file} → ${entry.specifier}`);
    expect(foreign).toEqual([]);
  });

  it('reaches the platform through its barrels — or a kernel file, which has none', () => {
    const deep = imports
      .filter((entry) => entry.target?.startsWith('platform/') === true)
      .filter((entry) => {
        const parts = (entry.target ?? '').split('/');
        return !(parts.length === 2 || (parts.length === 3 && parts[1] === 'kernel'));
      })
      .map((entry) => `${entry.file} → ${entry.specifier}`);
    expect(deep).toEqual([]);
  });

  it('takes from infrastructure only the logger and the env', () => {
    const other = imports
      .filter((entry) => entry.target?.startsWith('infrastructure/') === true)
      .filter(
        (entry) =>
          entry.target !== 'infrastructure/logging/logger' &&
          entry.target !== 'infrastructure/config/env',
      )
      .map((entry) => `${entry.file} → ${entry.specifier}`);
    expect(other).toEqual([]);
  });

  it('names no other module even by package path', () => {
    const named = imports
      .filter((entry) => entry.target === null)
      .filter((entry) => /(^|\/)modules\/(?!administration\/)/.test(entry.specifier))
      .map((entry) => `${entry.file} → ${entry.specifier}`);
    expect(named).toEqual([]);
  });
});

describe('the feature graph inside the module (§3.6)', () => {
  const internal = imports
    .filter((entry) => (entry.target ?? '').startsWith(OWN))
    .map((entry) => ({
      ...entry,
      from: featureOf(entry.file),
      to: featureOf((entry.target ?? '').slice(OWN.length)),
      targetPath: (entry.target ?? '').slice(OWN.length),
    }));

  it('`shared/` imports no feature of the module', () => {
    const leaks = internal
      .filter((entry) => entry.from === 'shared' && entry.to !== 'shared')
      .map((entry) => `${entry.file} → ${entry.specifier}`);
    expect(leaks).toEqual([]);
  });

  it('`catalog/` imports no other sub-module — it is the leaf everyone reads', () => {
    const leaks = internal
      .filter((entry) => entry.from.startsWith('catalog/'))
      .filter((entry) => entry.to !== 'shared' && !entry.to.startsWith('catalog/'))
      .filter((entry) => entry.targetPath !== MAPPERS)
      .map((entry) => `${entry.file} → ${entry.specifier}`);
    expect(leaks).toEqual([]);
  });

  it('`purchase-requests` never imports `rfqs`, which imports it — each asks the other through a registry (P3 plan §7.3)', () => {
    const between = internal.filter(
      (entry) => entry.from === 'procurement/purchase-requests' && entry.to === 'procurement/rfqs',
    );
    expect(between.map((entry) => `${entry.file} → ${entry.specifier}`)).toEqual([]);
    expect(
      internal.some(
        (entry) =>
          entry.from === 'procurement/rfqs' && entry.to === 'procurement/purchase-requests',
      ),
      'the scan sees the direction that is allowed',
    ).toBe(true);
  });

  it('`quotations` never imports `rfqs`, which writes them, and `purchase-requests` neither (P3 plan §12.3)', () => {
    const between = internal.filter(
      (entry) =>
        (entry.from === 'procurement/quotations' && entry.to === 'procurement/rfqs') ||
        (entry.from === 'procurement/purchase-requests' && entry.to === 'procurement/quotations'),
    );
    expect(between.map((entry) => `${entry.file} → ${entry.specifier}`)).toEqual([]);
    expect(
      internal.some(
        (entry) => entry.from === 'procurement/rfqs' && entry.to === 'procurement/quotations',
      ),
      'the scan sees the direction that is allowed',
    ).toBe(true);
  });

  it('`purchase-orders` imports the features its lines cite, and none of them imports it (P4 plan §7.7, §7.8)', () => {
    const ORDERS = 'procurement/purchase-orders';
    const cited = [
      'procurement/purchase-requests',
      'procurement/rfqs',
      'procurement/suppliers',
      'catalog/items',
      'warehouses/warehouses',
    ];
    // The quotations too, which the orders reach only through the RFQ's answer.
    const never = [...cited, 'procurement/quotations'];
    const between = internal.filter((entry) => never.includes(entry.from) && entry.to === ORDERS);
    expect(between.map((entry) => `${entry.file} → ${entry.specifier}`)).toEqual([]);
    const imported = internal.filter((entry) => entry.from === ORDERS).map((entry) => entry.to);
    expect([...new Set(imported)], 'the scan sees the direction that is allowed').toEqual(
      expect.arrayContaining(cited),
    );
  });

  it('nobody but `rfqs` imports `quotations`, whose prices it alone shows (P4 plan §1.4 item 5, §12.3)', () => {
    const importers = internal
      .filter((entry) => entry.to === 'procurement/quotations' && entry.from !== entry.to)
      .map((entry) => entry.from);
    // The module's root maps what `rfqs` read.
    expect([...new Set(importers)].sort()).toEqual(['', 'procurement/rfqs']);
  });

  it('`stock` imports what a posting and its lists ask of, and no document that moves stock: each of those imports it (P5 plan §7.6, §12.3)', () => {
    const STOCK = 'warehouses/stock';
    const imported = internal
      .filter((entry) => entry.from === STOCK && entry.to !== STOCK)
      .map((entry) => entry.to);
    // The posting asks the items and the stores. The lists ask the units and the categories too, and the
    // orders for what is still to come; the module's root maps their rows (P5.2).
    expect([...new Set(imported)].sort()).toEqual([
      '',
      'catalog/catalog-items',
      'catalog/item-categories',
      'catalog/items',
      'procurement/purchase-orders',
      'shared',
      'warehouses/warehouses',
    ]);
    // No feature among them imports it back: they answer what they are asked, and know nothing of the
    // ledger. The module's root alone does, for its routers and its topic.
    const back = internal.filter(
      (entry) => entry.to === STOCK && entry.from !== STOCK && imported.includes(entry.from),
    );
    expect([...new Set(back.map((entry) => entry.from))]).toEqual(['']);
  });

  it('…and of the orders one function alone: what is still to come of them', () => {
    const named = internal.filter(
      (entry) =>
        entry.from === 'warehouses/stock' &&
        entry.to === 'procurement/purchase-orders' &&
        !entry.file.endsWith('.spec.ts'),
    );
    expect(named.map((entry) => entry.file)).toEqual(['warehouses/stock/stock.service.ts']);
    expect(readFileSync(join(HERE, named[0]?.file ?? ''), 'utf8')).toContain(
      "import { purchaseOrdersToCome } from '../../procurement/purchase-orders/index';",
    );
  });

  it('`goods-receipts` imports the order, the supplier, the store, its keeper, the ledger and the items it copies, and none of them imports it: the order asks it through a registry (P5 plan §7.10, §12.3)', () => {
    const RECEIPTS = 'warehouses/goods-receipts';
    const imported = new Set(
      internal
        .filter((entry) => entry.from === RECEIPTS && entry.to !== RECEIPTS)
        .map((entry) => entry.to),
    );
    // The people and the ledger are its posting's: who keeps the store, and what enters it (P5.8).
    expect([...imported].sort()).toEqual([
      '',
      'catalog/items',
      'people',
      'procurement/purchase-orders',
      'procurement/suppliers',
      'shared',
      'warehouses/stock',
      'warehouses/warehouses',
    ]);
    const importers = internal
      .filter((entry) => entry.to === RECEIPTS && entry.from !== RECEIPTS)
      .map((entry) => entry.from);
    // The module's root, for its router, its counter, its category and its files; and the returns, which
    // are written on one (P5.7) and which it asks through a registry in its turn; and the reports, which
    // name whom its goods came from (P5.10).
    expect([...new Set(importers)].sort()).toEqual(['', 'reports', 'warehouses/supplier-returns']);
  });

  it('`supplier-returns` imports the receipt it is written on, its order, its store, its keeper and the ledger, and nothing imports it but the root and the reports (P5 plan §7.9, §12.3)', () => {
    const RETURNS = 'warehouses/supplier-returns';
    const imported = new Set(
      internal
        .filter((entry) => entry.from === RETURNS && entry.to !== RETURNS)
        .map((entry) => entry.to),
    );
    // The people and the ledger are its posting's: who keeps the store, and what leaves it (P5.7b).
    expect([...imported].sort()).toEqual([
      '',
      'people',
      'procurement/purchase-orders',
      'shared',
      'warehouses/goods-receipts',
      'warehouses/stock',
      'warehouses/warehouses',
    ]);
    const importers = internal
      .filter((entry) => entry.to === RETURNS && entry.from !== RETURNS)
      .map((entry) => entry.from);
    expect([...new Set(importers)].sort()).toEqual(['', 'reports']);
  });

  it('`material-requests` imports its items, its requester and its store, and nothing of `procurement`; and nothing imports it but the root, the reports and the issues written on one, which it asks through a registry (P6 plan §1.3, §12.3)', () => {
    const REQUESTS = 'warehouses/material-requests';
    const imported = new Set(
      internal
        .filter((entry) => entry.from === REQUESTS && entry.to !== REQUESTS)
        .map((entry) => entry.to),
    );
    expect([...imported].sort()).toEqual([
      '',
      'catalog/items',
      'people',
      'shared',
      'warehouses/warehouses',
    ]);
    const importers = internal
      .filter((entry) => entry.to === REQUESTS && entry.from !== REQUESTS)
      .map((entry) => entry.from);
    expect([...new Set(importers)].sort()).toEqual(['', 'reports', 'warehouses/stock-issues']);
  });

  it('`stock-issues` imports the request it is written on, its items, its recipient, its store and the ledger, and nothing of `procurement`; and nothing imports it but the root, the reports, and the returns written on one, which it asks through a registry (P6 plan §1.3 item 2, §12.3)', () => {
    const ISSUES = 'warehouses/stock-issues';
    const imported = new Set(
      internal
        .filter((entry) => entry.from === ISSUES && entry.to !== ISSUES)
        .map((entry) => entry.to),
    );
    // Of the items it takes the unit each is counted in now.
    expect([...imported].sort()).toEqual([
      '',
      'catalog/items',
      'people',
      'shared',
      'warehouses/material-requests',
      'warehouses/stock',
      'warehouses/warehouses',
    ]);
    const importers = internal
      .filter((entry) => entry.to === ISSUES && entry.from !== ISSUES)
      .map((entry) => entry.from);
    expect([...new Set(importers)].sort()).toEqual(['', 'reports', 'warehouses/stock-returns']);
  });

  it('`stock-returns` imports the issue it is written on, its items, who hands the goods back, its store and the ledger, and nothing of `procurement`; and nothing imports it but the root and the reports (P6 plan §1.3 item 2, §12.3)', () => {
    const RETURNS = 'warehouses/stock-returns';
    const imported = new Set(
      internal
        .filter((entry) => entry.from === RETURNS && entry.to !== RETURNS)
        .map((entry) => entry.to),
    );
    // What may still come back is its issue's to say, so it asks the requests nothing; of the items it
    // takes the unit each is counted in now.
    expect([...imported].sort()).toEqual([
      '',
      'catalog/items',
      'people',
      'shared',
      'warehouses/stock',
      'warehouses/stock-issues',
      'warehouses/warehouses',
    ]);
    const importers = internal
      .filter((entry) => entry.to === RETURNS && entry.from !== RETURNS)
      .map((entry) => entry.from);
    expect([...new Set(importers)].sort()).toEqual(['', 'reports']);
  });

  it('`reports` imports the ledger, the documents that move it, and those that a receipt or an issue moves; and nothing imports it but the root (P5 plan §2.2, §6.12, §7.15)', () => {
    const REPORTS = 'reports';
    const imported = new Set(
      internal
        .filter((entry) => entry.from === REPORTS && entry.to !== REPORTS)
        .map((entry) => entry.to),
    );
    // They meet here, where all of them may be asked: the ledger imports none of them. The item and the
    // store are asked for their names.
    expect([...imported].sort()).toEqual([
      '',
      'catalog/items',
      'procurement/purchase-orders',
      'procurement/purchase-requests',
      'shared',
      'warehouses/goods-receipts',
      'warehouses/material-requests',
      'warehouses/opening-balances',
      'warehouses/stock',
      'warehouses/stock-adjustments',
      'warehouses/stock-issues',
      'warehouses/stock-returns',
      'warehouses/supplier-returns',
      'warehouses/warehouses',
    ]);
    const importers = internal
      .filter((entry) => entry.to === REPORTS && entry.from !== REPORTS)
      .map((entry) => entry.from);
    // The manifest, for its router, and the mappers, for a type.
    expect([...new Set(importers)]).toEqual(['']);
  });

  it('a feature takes from the module root only the mappers — never the manifest or the seed', () => {
    const leaks = internal
      .filter((entry) => entry.from !== '' && entry.to === '')
      .filter((entry) => entry.targetPath !== MAPPERS)
      .map((entry) => `${entry.file} → ${entry.specifier}`);
    expect(leaks).toEqual([]);
  });

  it('a feature reaches another feature only through its index — never its model or repository', () => {
    const leaks = internal
      .filter((entry) => entry.from !== '' && entry.from !== 'shared')
      .filter((entry) => entry.to !== '' && entry.to !== 'shared' && entry.to !== entry.from)
      .filter((entry) => entry.targetPath !== `${entry.to}/index` && entry.targetPath !== entry.to)
      .map((entry) => `${entry.file} → ${entry.specifier}`);
    expect(leaks).toEqual([]);
  });
});
