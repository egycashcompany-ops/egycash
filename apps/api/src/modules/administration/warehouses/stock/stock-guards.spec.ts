// The ledger's guards, held by source and by the repository itself (P5 plan §12.1; design §5.16 spec 14;
// ADR-050 decisions 1 and 2): a movement is written once and never again, one function moves a balance,
// and the documents that post are known by name. What lint refuses is `stock-door.spec.ts`; what the
// database refuses, `administration-stock.spec.ts`.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Types } from 'mongoose';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BaseRepository } from '../../../../shared/base/base.repository';
import {
  AdministrationStockMovementModel,
  type AdministrationStockMovementDoc,
} from './stock-movement.model';
import { administrationStockMovementRepository as movements } from './stock-movement.repository';

const HERE = dirname(fileURLToPath(import.meta.url));
const MODULE = resolve(HERE, '../..');
const API = resolve(MODULE, '../..');

/** Every source file of the module that is no spec, relative to its folder. */
const sources = (dir = MODULE, out: string[] = []): string[] => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) sources(full, out);
    else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts')) {
      out.push(relative(MODULE, full));
    }
  }
  return out;
};

/** A file without its comments, so that a scan reads what it does and not what it says. */
const codeOf = (file: string): string =>
  readFileSync(join(MODULE, file), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/\s\/\/ .*$/gm, '');

const naming = (word: RegExp): string[] =>
  sources()
    .filter((file) => word.test(codeOf(file)))
    .sort();

const STOCK = 'warehouses/stock';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a movement is never changed or deleted (ADR-050 decision 1)', () => {
  const id = String(new Types.ObjectId());
  const meta = { by: String(new Types.ObjectId()) };

  /** Each way `BaseRepository` offers to write a row that is there. */
  const MUTATORS = {
    updateById: () => movements.updateById(id, { qty: 1 }, { ...meta, version: 0 }),
    softDeleteById: () => movements.softDeleteById(id, meta),
    restoreById: () => movements.restoreById(id, meta),
  };

  it.each(Object.entries(MUTATORS))('%s reaches no row, and says why', async (name, write) => {
    const stored = { _id: new Types.ObjectId(id), __v: 0 } as AdministrationStockMovementDoc;
    const asked: object[] = [];
    vi.spyOn(AdministrationStockMovementModel, 'findOneAndUpdate').mockImplementation(((
      filter: object,
    ) => {
      asked.push(filter);
      return { lean: () => ({ exec: async () => null }) };
    }) as never);
    vi.spyOn(movements, 'findById').mockResolvedValue(stored);
    const outcome = await write().then(
      (value) => value,
      (error: unknown) => error,
    );
    // No id is in an empty list, so MongoDB matches nothing, whatever else the filter says.
    expect(asked).toHaveLength(1);
    expect(JSON.stringify(asked)).toContain('"_id":{"$in":[]}');
    if (name === 'restoreById') expect(outcome).toBeNull();
    else expect(outcome).toMatchObject({ httpStatus: 500 });
  });

  it('those are all it offers but for the creates, which this repository never calls', () => {
    const writes = Object.getOwnPropertyNames(BaseRepository.prototype).filter((name) =>
      /^(create|update|softDelete|restore|delete|remove|save|set|insert|replace)/.test(name),
    );
    expect(writes.sort()).toEqual(
      ['create', 'createManyUnordered', ...Object.keys(MUTATORS)].sort(),
    );
    // Neither asks a condition, so a row written by one would stand beside no balance.
    const callers = sources().filter((file) =>
      /\b(movements|administrationStockMovementRepository)\s*\.\s*(create|createManyUnordered)\(/.test(
        codeOf(file),
      ),
    );
    expect(callers).toEqual([]);
  });

  it('it writes through one method, called in one place', () => {
    const repository = codeOf(`${STOCK}/stock-movement.repository.ts`);
    // The first three read for its file, and the fourth for an item's card.
    expect([...repository.matchAll(/this\.model\s*\.(\w+)\(/g)].map(([, call]) => call)).toEqual([
      'distinct',
      'find',
      'distinct',
      'find',
      'insertMany',
    ]);
    expect(naming(/\.insertLegs\(/)).toEqual([`${STOCK}/stock-posting.ts`]);
    expect(codeOf(`${STOCK}/stock-posting.ts`).match(/\.insertLegs\(/g)).toHaveLength(1);
  });

  it('checks a row once more before it is sent: nobody can correct it after', async () => {
    const row = {
      warehouseId: new Types.ObjectId(),
      itemId: new Types.ObjectId(),
      branchId: new Types.ObjectId(),
      kind: 'goodsReceipt',
      bucket: 'onHand',
      direction: 'in',
      qty: 1,
      source: {
        docType: 'goodsReceipt',
        docId: new Types.ObjectId(),
        docNumber: 'GRN-2026-000001',
        lineId: new Types.ObjectId(),
      },
      at: new Date(),
      moveSeq: 1,
      byUserId: new Types.ObjectId(),
    };
    const refused = async (changes: object): Promise<string[]> => {
      const error: unknown = await new AdministrationStockMovementModel({ ...row, ...changes })
        .validate()
        .then(
          () => null,
          (thrown: unknown) => thrown,
        );
      return Object.keys((error as { errors?: object } | null)?.errors ?? {});
    };
    expect(await refused({})).toEqual([]);
    for (const qty of [0, -1, 1.5, 1_000_001]) expect(await refused({ qty })).toEqual(['qty']);
    for (const moveSeq of [0, 1.5]) expect(await refused({ moveSeq })).toEqual(['moveSeq']);
    for (const unitCostMinor of [-1, 12.5]) {
      expect(await refused({ unitCostMinor })).toEqual(['unitCostMinor']);
    }
    expect(await refused({ unitCostMinor: 1250, currency: 'EGP' })).toEqual([]);
    expect(await refused({ kind: 'reserve', direction: 'up' })).toEqual(['kind', 'direction']);
    expect(await refused({ byUserId: null, source: undefined })).toEqual(
      expect.arrayContaining(['byUserId', 'source.docId', 'source.lineId']),
    );
  });
});

describe('the stock’s files (P5 plan §8.3)', () => {
  it('are each sent of their own list, by what was asked, in the reader’s language', () => {
    const controller = codeOf(`${STOCK}/stock.controller.ts`);
    expect(controller).toMatch(
      /await streamStockBalanceExport\(\s*res,\s*await service\.balancesToExport\(query, ctx\),\s*query,\s*ctx\.locale,\s*\)/,
    );
    expect(controller).toMatch(
      /await streamStockMovementExport\(\s*res,\s*service\.movementsToExport\(query, ctx\),\s*query,\s*ctx\.locale,?\s*\)/,
    );
  });
});

describe('one function moves a balance (decision 2)', () => {
  const data = codeOf(`${STOCK}/stock-balance.data.ts`);

  it('two writes, one that makes a row and one that moves it, and neither makes one while it moves', () => {
    const WRITES =
      /AdministrationStockBalanceModel\s*\.(create|insert\w*|update\w*|replace\w*|delete\w*|bulkWrite|findOneAnd\w*|findByIdAnd\w*|save)\(/g;
    expect([...data.matchAll(WRITES)].map(([, call]) => call)).toEqual([
      'create',
      'findOneAndUpdate',
    ]);
    // No upsert anywhere: a row that is not there is an answer (`STOCK_ROW_NOT_READY`), never a guess.
    for (const file of sources().filter((one) => one.startsWith(STOCK))) {
      expect(codeOf(file), file).not.toContain('upsert');
    }
    expect(naming(/\bmoveBalance\(/)).toEqual([`${STOCK}/stock-posting.ts`]);
    expect(codeOf(`${STOCK}/stock-posting.ts`).match(/\bmoveBalance\(/g)).toHaveLength(1);
  });

  it('the two models are named in this folder, and in the list the seed syncs', () => {
    const model = naming(/AdministrationStock(Movement|Balance)Model\b/);
    expect(model).toEqual([
      'administration-indexes.ts',
      `${STOCK}/stock-balance.data.ts`,
      `${STOCK}/stock-balance.model.ts`,
      `${STOCK}/stock-ledger-sums.ts`,
      `${STOCK}/stock-movement.model.ts`,
      `${STOCK}/stock-movement.repository.ts`,
      `${STOCK}/stock-reads.ts`,
    ]);
    // Nor by their collections, which a raw driver call would name.
    expect(naming(/administration_stock_(movements|balances)/)).toEqual([
      'administration.module.ts',
      `${STOCK}/stock-balance.model.ts`,
      `${STOCK}/stock-movement.model.ts`,
    ]);
  });

  it('three calls write in this folder, whatever they hang on, and no aggregation does', () => {
    // The cases above read the two files that write, each by the name it writes through. This one reads
    // them all, so that a write put beside a read, through another name, or by a method that the
    // repository inherits (`createManyUnordered`), is seen too.
    const WRITES =
      /\.(create\w*|save|insert(?:Many|One)|update\w*|replace\w*|delete(?:Many|One)|bulk\w+|findOneAnd\w*|findByIdAnd\w*)\(/g;
    const files = sources().filter((one) => one.startsWith(`${STOCK}/`));
    expect(
      files.flatMap((file) => [...codeOf(file).matchAll(WRITES)].map(([, call]) => [file, call])),
    ).toEqual([
      [`${STOCK}/stock-balance.data.ts`, 'create'],
      [`${STOCK}/stock-balance.data.ts`, 'findOneAndUpdate'],
      [`${STOCK}/stock-movement.repository.ts`, 'insertMany'],
    ]);
    for (const file of files) expect(codeOf(file), file).not.toMatch(/\$(merge|out)\b/);
  });

  it('nothing outside the module reaches the ledger: not its folder, its models or its collections', () => {
    // Lint keeps the module's own files out of the folder (`stock-door.spec.ts`) and says nothing of another
    // module's, which may import this one.
    const outside = sources(API).filter((file) => file.startsWith('../'));
    // The scan sees the other modules at all.
    expect(outside).toContain('../../app.ts');
    expect(outside.length).toBeGreaterThan(500);
    // Each file is read whole, comments too: `codeOf` takes a `/*` inside a string for a comment, and
    // would drop the code after it.
    expect(
      outside.filter((file) =>
        /administration\/warehouses\/stock['/]|AdministrationStock(Movement|Balance)(Model)?\b|administrationStockMovementRepository\b|administration_stock_(movements|balances)\b/.test(
          readFileSync(join(MODULE, file), 'utf8'),
        ),
      ),
    ).toEqual([]);
  });

  it('a posting runs in its caller’s transaction and opens none', () => {
    const posting = codeOf(`${STOCK}/stock-posting.ts`);
    expect(posting).not.toMatch(/unitOfWork|startSession|withTransaction|\bcatch\b/);
    expect(posting).toMatch(
      /export const postStockLegs = async \([\s\S]*?session: ClientSession,\s*\)/,
    );
    for (const call of ['itemPostingFactsOf', 'markItemsFirstMoved', 'moveBalance', 'insertLegs']) {
      expect(posting, call).toMatch(new RegExp(`${call}\\((?:[^;]*?)\\bsession,?\\s*\\)`));
    }
  });

  it('the documents that post are listed here, and no other posts', () => {
    // One for each of `ADMINISTRATION_STOCK_DOCUMENT_KINDS`, and the ledger's own two.
    expect(naming(/\bpostStockLegs\b/)).toEqual([
      'warehouses/goods-receipts/goods-receipt.service.ts',
      'warehouses/opening-balances/opening-balance.service.ts',
      'warehouses/stock-adjustments/stock-adjustment.service.ts',
      'warehouses/stock-issues/stock-issue.service.ts',
      'warehouses/stock-returns/stock-return.service.ts',
      `${STOCK}/index.ts`,
      `${STOCK}/stock-posting.ts`,
      'warehouses/supplier-returns/supplier-return.service.ts',
    ]);
  });
});
