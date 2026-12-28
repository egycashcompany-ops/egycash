// What the reports may not do, held by source (P5 plan §2.2, §7.13, §7.15, §9.3): they write nothing but the
// audit row of a file that was taken; one of them asks for the whole company and the rest for the reader's
// own reach; and none of them names a cost or a price, which a quantity's reader may not see. Their routes,
// keys and schemas are `administration.module.spec.ts`'s, and whom they import `administration-isolation.spec.ts`'s.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const HERE = dirname(fileURLToPath(import.meta.url));
const files = readdirSync(HERE).filter((file) => file.endsWith('.ts') && !/\.spec\.ts$/.test(file));
/** A file without its comments, so that a scan reads what it does and not what it says. */
const codeOf = (path: string): string =>
  readFileSync(join(HERE, path), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/\s\/\/ .*$/gm, '');
const naming = (word: RegExp): string[] => files.filter((file) => word.test(codeOf(file))).sort();

describe('the reports', () => {
  it('are these files, and none of them is a service or a model', () => {
    expect([...files].sort()).toEqual([
      'card-export.ts',
      'index.ts',
      'item-card.ts',
      'report.controller.ts',
      'report.routes.ts',
      'stock-integrity-rules.ts',
      'stock-integrity.ts',
    ]);
    expect(naming(/Model\b|[rR]epository\b/)).toEqual([]);
  });

  it('write nothing: no row, no event and no notice, and one audit row, of a file alone', () => {
    expect(
      naming(
        /\.(create|save|insert\w*|update\w*|delete\w*|replace\w*|bulkWrite|findOneAnd\w*)\(|publish|notif|signal|\$(merge|out)\b/i,
      ),
    ).toEqual([]);
    expect(naming(/auditService/)).toEqual(['card-export.ts']);
    expect(codeOf('card-export.ts').match(/auditService\.record\(/g)).toHaveLength(1);
  });

  it('ask for the whole company in one place, and read in a transaction in the same one', () => {
    expect(naming(/assertOrganizationScope/)).toEqual(['stock-integrity.ts']);
    expect(naming(/unitOfWork/)).toEqual(['stock-integrity.ts']);
  });

  it('name no cost and no price, for anybody; nor does what the ledger answers their cards and their sums', () => {
    const MONEY = /cost|price|currency|minorUnits|valueMinor/i;
    expect(naming(MONEY)).toEqual([]);
    for (const file of ['stock-cards.ts', 'stock-ledger-sums.ts']) {
      expect(codeOf(`../warehouses/stock/${file}`), file).not.toMatch(MONEY);
    }
    expect(codeOf('../shared/report-read.ts')).not.toMatch(MONEY);
    // The ledger holds a cost, and the cards' reads choose the fields they take of it.
    const repository = codeOf('../warehouses/stock/stock-movement.repository.ts');
    expect(
      repository.slice(
        repository.indexOf('async netQty('),
        repository.indexOf('async insertLegs('),
      ),
    ).not.toMatch(MONEY);
  });
});
