// The supplier return's source-scan guards (design §5.16 specs 8, 9, 10 and 13; P5 plan §12.1), in the
// shape of `goods-receipt-guards.spec.ts`. Each holds a rule no type can: a status written from a second
// place, a write that skips its version or its draft condition, a filter that spells statuses a guard set
// already names, a receipt, a store or a price's branch that an edit changes, lines that an act stores
// without asking the receipt first, an act that answers in another order than P5 plan §4.2's, or a draft
// that moves stock, a receipt or an order, or tells anybody. How the service answers is
// `supplier-return.service.spec.ts`'s.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ADMINISTRATION_POSTING_STATUSES } from '@ecms/contracts';
import { describe, expect, it } from 'vitest';

const HERE = dirname(fileURLToPath(import.meta.url));
const MODULE = join(HERE, '..', '..');

/** Every non-spec source file of the module, relative to the module's folder. */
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
const read = (file: string): string => readFileSync(join(MODULE, file), 'utf8');
const FEATURE = 'warehouses/supplier-returns/';
const SERVICE = `${FEATURE}supplier-return.service.ts`;
const FILES = `${FEATURE}supplier-return-files.ts`;
const REPOSITORY = `${FEATURE}supplier-return.repository.ts`;
const service = read(SERVICE);
const repository = read(REPOSITORY);
const feature = sources().filter((file) => file.startsWith(FEATURE));

/** The text of one method, from its signature to its closing brace. */
const body = (source: string, signature: string): string => {
  const start = source.indexOf(`  ${signature}(`);
  expect(start, signature).toBeGreaterThan(0);
  return source.slice(start, source.indexOf('\n  }\n', start));
};
const method = (name: string): string => body(service, `async ${name}`);
const linesJudged = service.slice(
  service.indexOf('const linesJudged = ('),
  service.indexOf('class AdministrationSupplierReturnService'),
);

const inOrder = (text: string, steps: string[]): void => {
  const order = steps.map((step) => [step, text.indexOf(step)] as const);
  for (const [step, at] of order) expect(at, step).toBeGreaterThan(0);
  expect(order.map(([, at]) => at)).toEqual(
    [...order.map(([, at]) => at)].sort((left, right) => left - right),
  );
};

describe('spec 9: one writer of a return’s status', () => {
  it('no file outside the feature reaches its repository, and only the index list its model', () => {
    expect(feature).toContain(SERVICE);
    const outside = sources().filter((file) => !file.startsWith(FEATURE));
    expect(outside.filter((file) => read(file).includes('supplier-return.repository'))).toEqual([]);
    expect(
      outside.filter((file) => /\bAdministrationSupplierReturnModel\b/.test(read(file))),
    ).toEqual(['administration-indexes.ts']);
  });

  it('inside the feature every write is the service’s but the files’ links, and none is raw', () => {
    const calls =
      /\brepository\.(create|updateById|moveStatus|softDeleteById|restoreById|createManyUnordered)\(/;
    const links = /\brepository\.(pushAttachment|pullAttachment)\(/;
    const raw = /\.(findOneAndUpdate|updateOne|updateMany|bulkWrite)\(/g;
    expect(feature.filter((file) => calls.test(read(file)))).toEqual([SERVICE]);
    expect(feature.filter((file) => links.test(read(file)))).toEqual([FILES]);
    expect(feature.filter((file) => read(file).match(raw) !== null)).toEqual([REPOSITORY]);
    // A status moves by it; a draft's files are added or taken off by the shared link write.
    expect(repository.match(raw)).toEqual(['.findOneAndUpdate(']);
    expect(body(repository, 'private async linkWrite')).toContain('return writeLink(');
    expect(service).not.toContain('AdministrationSupplierReturnModel');
    // A return is never deleted: it ends in a status.
    expect(service).not.toMatch(/softDelete|restoreById/);
  });

  it('writes a status where an act of the table does, each once, and posts nothing yet (P5.7b)', () => {
    const written = (text: string) => [...text.matchAll(/\bstatus: '(\w+)'/g)].map((m) => m[1]);
    expect(written(service)).toHaveLength(2);
    expect(written(method('create'))).toEqual(['draft']);
    expect(written(method('cancel'))).toEqual(['cancelled']);
    expect(service).not.toMatch(/set\.status/);
    expect(repository).not.toMatch(/set\.status/);
  });
});

describe('a draft moves nothing and tells nobody (P5 plan §7.2, §10.3)', () => {
  it('asks nothing of the ledger, writes no receipt and no order, opens no transaction and is no event', () => {
    for (const file of feature) {
      expect(read(file), file).not.toMatch(
        /\.\.\/stock\/|receivePurchaseOrderLines|giveBackReceivedLines|returnedQty|unitOfWork|runAdministrationHook/,
      );
      expect(read(file), file).not.toMatch(
        /kernel\/event-bus|platform\/notifications|\bemit\(|\bannounce\w*\(|\bnotify\w*\(/,
      );
      // It holds nothing of its receipt and changes nothing of its order: neither has news of it.
      expect(read(file), file).not.toMatch(/signalGoodsReceipt|signalPurchaseOrder/);
    }
    // Its number is the posting's to take: here its counter is only made ready.
    expect(service).not.toMatch(/nextNumber|businessDate:|postedAt:|gaveBack:|keeperName:/);
  });
});

describe('specs 8 and 13: a write’s statuses come from a guard set', () => {
  it('the draft condition is `POSTING_CONTENT_EDITABLE`, in every write’s filter and in its refusal', () => {
    expect(repository).toMatch(
      /writeConditions\(\)[^{]*\{\s*return \{ status: \{ \$in: statusesWhere\(POSTING_CONTENT_EDITABLE\) \} \};/,
    );
    expect(repository).toContain(
      'if (!POSTING_CONTENT_EDITABLE[current.status]) throw invalidTransition(current.status);',
    );
    expect(body(repository, 'private async linkWrite')).toContain('...this.writeConditions(),');
    // The list's bound rides in the write that links (design §11.4).
    expect(body(repository, 'async pushAttachment')).toContain(
      '{ [LAST_ATTACHMENT_SLOT]: { $exists: false } },',
    );
  });

  it('each act is loaded, and a status moved, from the set its act starts from', () => {
    expect(method('loadFor')).toContain(
      'if (!from[before.status]) throw invalidTransition(before.status);',
    );
    for (const act of ['update', 'cancel']) {
      expect(method(act), act).toContain(
        'const { before, scope } = await this.loadFor(CREATE, POSTING_CONTENT_EDITABLE, id, input, ctx);',
      );
    }
    expect(method('cancel')).toContain(
      '{ version: input.version, from: POSTING_CONTENT_EDITABLE },',
    );
    expect(method('cancel')).toContain(
      'if (after === null) throw await this.moveMiss(id, POSTING_CONTENT_EDITABLE, scope);',
    );
    expect(body(repository, 'async moveStatus')).toContain(
      'status: { $in: statusesWhere(read.from) },',
    );
  });

  it('no filter spells a status: the repository names none, and each question asks its own set', () => {
    for (const status of ADMINISTRATION_POSTING_STATUSES) {
      expect(repository, status).not.toContain(`'${status}'`);
    }
    for (const [question, set] of [
      ['namesWarehouse', 'POSTING_HOLDS_WAREHOUSE'],
      // A draft holds nothing of a receipt, and a cancelled one never came to be.
      ['postedOn', 'POSTING_IS_POSTED'],
    ] as const) {
      expect(body(repository, `async ${question}`), question).toContain(
        `status: { $in: statusesWhere(${set}) },`,
      );
    }
  });
});

describe('what a receipt asks of its returns (P5 plan §6.12)', () => {
  it('is asked of the whole company, the oldest first, and is told no price, no writer and no quantity', () => {
    const postedOn = body(repository, 'async postedOn');
    expect(postedOn).toContain('this.baseFilter(undefined, {');
    expect(postedOn).toContain('.sort({ postedAt: 1, _id: 1 })');
    expect(postedOn).not.toMatch(/unitPrice|currency|createdBy|postedBy|lines\.qty/);
  });
});

describe('what a body cannot say', () => {
  it('the branch is the receipt’s, and the order, the supplier, the currency and the buyer’s branch with it', () => {
    const create = method('create');
    expect(create).toContain('const branchId = String(receipt.branchId);');
    expect(create).toContain('branchId: new Types.ObjectId(branchId),');
    expect(create).toContain('...receiptFactsOf(receipt),');
    expect(service).not.toMatch(
      /input\.(branchId|warehouseId|purchaseOrder\w*|supplierId|currency)/,
    );
    expect(service.match(/\breceiptFactsOf\(/g)).toHaveLength(1);
  });

  it('a line is the receipt’s, its item, its unit, its price and whether it moved stock, and never the item’s as it is now', () => {
    for (const file of feature) {
      expect(read(file), file).not.toMatch(/catalog\/items|itemSnapsOf|itemCopyOf/);
    }
    expect(service).not.toMatch(/\bunitId\b|unitPrice|movedStock|isStockable/);
    expect(service.match(/\blinesFrom\(/g)).toHaveLength(1);
    expect(linesJudged).toContain('return linesFrom(receipt, sent, stored);');
  });

  it('an edit never changes the receipt, the order, the store, its branch, the supplier, the currency or the number', () => {
    const update = method('update');
    expect(update).not.toMatch(
      /\b(goodsReceipt\w*|purchaseOrder\w*|warehouseId|branchId|supplier\w*|currency|number):/,
    );
    expect(update).not.toMatch(
      /set\.(goodsReceipt|purchaseOrder|warehouse|branch|supplier|currency|number)/,
    );
    // What it leaves out is kept: its lines are judged and written only when it sends them.
    expect(update.match(/\blines:|set\.lines\b/g)).toEqual(['set.lines']);
    expect(update).toMatch(
      /if \(input\.lines !== undefined\) \{[^}]*set\.lines = linesJudged\(receipt, input\.lines, before\.lines\);\s*\}/,
    );
  });
});

describe('spec 10: every write is version-checked, and answers in one order (P5 plan §4.2)', () => {
  it('every write carries the body’s version and the act’s own scope', () => {
    const updates = service.split('repository.updateById(').slice(1);
    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatch(
      /^id, set, \{\s*by: ctx\.userId,\s*version: input\.version,\s*scope,/,
    );
    const moves = [...service.matchAll(/repository\.moveStatus\(([\s\S]*?)\n {4,6}\);/g)];
    expect(moves).toHaveLength(1);
    expect(moves[0]?.[1]).toMatch(
      /^\s*id,\s*\{ version: input\.version[\s\S]*ctx\.userId,\s*scope,$/,
    );
    expect(body(repository, 'async moveStatus')).toContain('__v: read.version,');
    expect(body(repository, 'private async linkWrite')).toContain('__v: version,');
  });

  it('a return is found, reached, in its status and at its version, in that order', () => {
    inOrder(method('loadFor'), [
      'repository.findById(id, scope)',
      'throw new NotFoundError(',
      'keyReachesBranch(ctx, key,',
      'from[before.status]',
      'assertCurrentVersion(before, input.version)',
    ]);
    // A move that matched nothing answers in the same order.
    inOrder(body(service, 'private async moveMiss'), [
      'new NotFoundError(',
      'from[current.status]',
      'new StaleDocumentError()',
      'invalidTransition(current.status)',
    ]);
  });

  it('a create answers the receipt, the key’s reach, the top bar, then its lines, then writes', () => {
    inOrder(method('create'), [
      // Under the returns' own key: whoever holds it need open no receipt.
      'goodsReceiptWithin(input.goodsReceiptId, scopeSelector(ctx, CREATE))',
      "new NotFoundError('goods receipt not found')",
      'keyReachesBranch(ctx, CREATE, branchId)',
      'narrowToBranch(',
      'linesJudged(receipt, input.lines, [])',
      'warehouseToFileOn(String(receipt.warehouseId))',
      'repository.ensureCollection()',
      'repository.create(',
      'auditSupplierReturnCreated(',
    ]);
  });

  it('an edit reads its store and its receipt again after its load, and is audited after its write', () => {
    inOrder(method('update'), [
      'this.loadFor(',
      'warehouseToFileOn(String(before.warehouseId))',
      'goodsReceiptForReturn(String(before.goodsReceiptId))',
      'linesJudged(receipt, input.lines, before.lines)',
      'repository.ensureCollection()',
      'repository.updateById(',
      'auditSupplierReturnEdited(',
    ]);
  });

  it('the receipt judges the lines of every save before they are copied, and nowhere but there', () => {
    inOrder(linesJudged, [
      'refuseIf(draftRefusal(',
      'returningProblems(receipt, sent)',
      'linesFrom(',
    ]);
    expect(service.match(/\breturningProblems\(/g)).toHaveLength(1);
    expect(service.match(/\blinesJudged\(/g)).toHaveLength(2);
  });

  it('a cancel asks nothing of its receipt, and is audited after its write', () => {
    const cancel = method('cancel');
    inOrder(cancel, [
      'this.loadFor(',
      'repository.ensureCollection()',
      'repository.moveStatus(',
      'this.moveMiss(',
      'auditSupplierReturnCancelled(',
    ]);
    expect(cancel).not.toMatch(/goodsReceipt|linesJudged|warehouseToFileOn/);
  });
});
