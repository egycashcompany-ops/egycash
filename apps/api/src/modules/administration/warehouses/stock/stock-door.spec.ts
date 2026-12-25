// The lint block that keeps the ledger's one door shut (`eslint.config.js`; ADR-050 decision 2), asked of
// the config itself: what it would answer for a file in each place. Nothing else says so when it stops
// working, since a pattern that matches nothing passes every file. Flat config also REPLACES a rule's
// options, so a block that forgot the automation seam would switch that off for this module.
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint, Linter } from 'eslint';
import { beforeAll, describe, expect, it } from 'vitest';

const ROOT = resolve(fileURLToPath(import.meta.url), '../../../../../../../..');
const MODULE = 'apps/api/src/modules/administration';
const RULE = 'no-restricted-imports';

/** The rule's options for each file asked of, as the repository's config resolves them. */
const options = new Map<string, Linter.RuleEntry>();
const FILES = {
  receipt: `${MODULE}/warehouses/goods-receipts/goods-receipt.service.ts`,
  order: `${MODULE}/procurement/purchase-orders/purchase-order.service.ts`,
  root: `${MODULE}/administration.module.ts`,
  ledger: `${MODULE}/warehouses/stock/stock-posting.ts`,
  indexes: `${MODULE}/administration-indexes.ts`,
};

beforeAll(async () => {
  const eslint = new ESLint({ cwd: ROOT });
  for (const file of Object.values(FILES)) {
    const config = (await eslint.calculateConfigForFile(join(ROOT, file))) as Linter.Config;
    const rule = config.rules?.[RULE];
    expect(rule, `${file} has the rule`).toBeDefined();
    options.set(file, rule as Linter.RuleEntry);
  }
}, 60_000);

/** What the rule says of one import in `file`. */
const refusals = (file: string, specifier: string): string[] =>
  new Linter()
    .verify(`import { thing } from '${specifier}';\nthing();\n`, {
      languageOptions: { ecmaVersion: 2022, sourceType: 'module' },
      rules: { [RULE]: options.get(file) as Linter.RuleEntry },
    })
    .map((message) => message.message);

describe('the ledger’s door', () => {
  it.each([
    'stock-movement.model',
    'stock-movement.repository',
    'stock-balance.model',
    'stock-balance.data',
    'stock-posting',
  ])('no other folder of the module imports `%s`', (inner) => {
    for (const [file, specifier] of [
      [FILES.receipt, `../stock/${inner}`],
      [FILES.order, `../../warehouses/stock/${inner}`],
      [FILES.root, `./warehouses/stock/${inner}`],
    ] as const) {
      const said = refusals(file, specifier);
      expect(said, `${file} → ${specifier}`).toHaveLength(1);
      expect(said[0]).toContain('postStockLegs');
    }
  });

  it('they import its index, and the folder’s own files one another', () => {
    expect(refusals(FILES.receipt, '../stock/index')).toEqual([]);
    expect(refusals(FILES.root, './warehouses/stock/index')).toEqual([]);
    expect(refusals(FILES.ledger, './stock-movement.repository')).toEqual([]);
    // The list the seed syncs names the models, and writes through none (`stock-guards.spec.ts`).
    expect(refusals(FILES.indexes, './warehouses/stock/stock-movement.model')).toEqual([]);
  });

  it('the adjustments’ folder, whose name begins the same, is not behind it', () => {
    expect(refusals(FILES.root, './warehouses/stock-adjustments/index')).toEqual([]);
  });

  it('the automation seam still stands for every file of the module', () => {
    for (const file of Object.values(FILES)) {
      for (const inner of ['automation.service', 'providers/anthropic']) {
        const said = refusals(file, `../../../../platform/automation/${inner}`);
        expect(said, `${file} → ${inner}`).toHaveLength(1);
        expect(said[0]).toContain('platform/automation');
      }
    }
  });
});
