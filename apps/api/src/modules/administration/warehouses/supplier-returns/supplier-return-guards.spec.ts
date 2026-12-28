// The supplier return's source-scan guards (design §5.16 specs 8, 9, 10 and 13; P5 plan §12.1), in the
// shape of `goods-receipt-guards.spec.ts`. Each holds a rule no type can: a status written from a second
// place, a write that skips its version or its draft condition, a filter that spells statuses a guard set
// already names, a receipt, a store or a price's branch that an edit changes, lines that an act stores
// without asking the receipt first, an act that answers in another order than P5 plan §4.2's, a posting
// that writes in another order than §7.7's or tells anybody from inside its transaction, or another act
// than it that moves stock, a receipt or an order. How the service answers is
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
    const links = /\brepository\.(pushAttachment|pullAttachment|linkSignedCopy)\(/;
    const raw = /\.(findOneAndUpdate|updateOne|updateMany|bulkWrite)\(/g;
    expect(feature.filter((file) => calls.test(read(file)))).toEqual([SERVICE]);
    expect(feature.filter((file) => links.test(read(file)))).toEqual([FILES]);
    expect(feature.filter((file) => read(file).match(raw) !== null)).toEqual([REPOSITORY]);
    // A status moves by the first, and the signed copy's link with it, which moves none; a posting writes
    // what it learnt of its order by the second; a draft's files are added or taken off by the shared link
    // write.
    expect(repository.match(raw)).toEqual(['.findOneAndUpdate(', '.updateOne(']);
    expect(body(repository, 'async storeGaveBack')).toMatch(
      /\.updateOne\(\{ _id: new Types\.ObjectId\(id\) \}, \{ \$set: \{ gaveBack \} \}, \{ session \}\)/,
    );
    expect(body(repository, 'private async linkWrite')).toContain('return writeLink(');
    expect(body(repository, 'async linkSignedCopy')).toContain(
      'return this.moveStatus(id, read, { signedCopy }, by, scope);',
    );
    expect(service).not.toContain('AdministrationSupplierReturnModel');
    // A return is never deleted: it ends in a status.
    expect(service).not.toMatch(/softDelete|restoreById/);
  });

  it('writes a status where an act of the table does, each once', () => {
    const written = (text: string) => [...text.matchAll(/\bstatus: '(\w+)'/g)].map((m) => m[1]);
    expect(written(service)).toHaveLength(3);
    expect(written(method('create'))).toEqual(['draft']);
    expect(written(method('post'))).toEqual(['posted']);
    expect(written(method('cancel'))).toEqual(['cancelled']);
    expect(service).not.toMatch(/set\.status/);
    expect(repository).not.toMatch(/set\.status/);
  });
});

describe('the posting (ADR-050; P5 plan §7.7, §7.9, §10.3)', () => {
  const post = method('post');
  const [outside = '', rest = ''] = post.split('unitOfWork(async (session) => {');
  const inside = rest.slice(0, rest.indexOf('\n    });'));
  const committed = rest.slice(rest.indexOf('\n    });'));

  it('it alone moves stock, a receipt and an order, takes a number, and tells anybody of it', () => {
    // The service past its imports, without the one method.
    const others = service.slice(service.indexOf('const ensureSeriesCounter = ')).replace(post, '');
    expect(others).toContain('async cancel(');
    expect(others).not.toContain('async post(');
    expect(others).not.toMatch(
      /StockLegs\(|StockRows\(|stockReady\(|takeBackReturned\(|giveBackReceivedLines\(|unitOfWork\(|runAdministrationHook\(/,
    );
    expect(others).not.toMatch(
      /nextNumber\(|businessDate:|postedAt:|gaveBack:|keeperName:|\bannounce\w*\(|\bsignal\w+\(/,
    );
    for (const file of feature.filter((name) => name !== SERVICE)) {
      expect(read(file), file).not.toMatch(
        /receivePurchaseOrderLines|giveBackReceivedLines|returnedQty|unitOfWork|signalGoodsReceipt|signalPurchaseOrder/,
      );
      // Its files run the one hook beside the posting's, before the signed copy's link.
      expect(read(file).match(/runAdministrationHook\([^)]*\)/g) ?? [], file).toEqual(
        file === FILES ? ["runAdministrationHook('supplierReturn.signedCopy.beforeWrite')"] : [],
      );
    }
    // The posting alone is a notice, which one file sends, and what it emits is one file's to say too.
    const notices = `${FEATURE}supplier-return-notices.ts`;
    const naming = (what: RegExp) => feature.filter((file) => what.test(read(file)));
    expect(others).not.toMatch(/\bnotify\w*\(/);
    expect(naming(/\bnotify\w*\(/)).toEqual([notices, SERVICE]);
    expect(naming(/platform\/notifications/)).toEqual([notices]);
    expect(naming(/kernel\/event-bus|\bemit\(/)).toEqual([`${FEATURE}supplier-return-events.ts`]);
  });

  it('tells its own status before what its lines or its receipt refuse, then waits, names, numbers and makes the rows', () => {
    inOrder(outside, [
      'this.loadFor(',
      'const refused = await this.refusalOf(before);',
      'if (refused !== null) {',
      'await this.loadFor(CREATE, POSTING_CONTENT_EDITABLE, id, input, ctx);\n      throw refused;',
      'await repository.ensureCollection();',
      'await goodsReceiptsReady();',
      'await purchaseOrdersReady();',
      'warehouseToFileOn(String(before.warehouseId))',
      'administrationPeopleService.nameOfKeeper(keeperEmployeeId)',
      "documentNumberAt('supplierReturn', new Date())",
      'await ensureSeriesCounter(series);',
      'await stockReady();',
      'await ensureStockRows(',
      "await runAdministrationHook('supplierReturn.post.beforeWrite');",
    ]);
  });

  it('takes its number, its status, its receipt’s lines, its order’s and its stock together, in that order', () => {
    inOrder(inside, [
      'const at = new Date();',
      'nextNumber(series.key, session)',
      'repository.moveStatus(',
      'if (posted === null) throw await this.moveMiss(id, POSTING_CONTENT_EDITABLE, scope);',
      'takeBackReturned(goodsReceiptId, lines, act, session)',
      'this.refusalOf(posted, session)',
      'giveBackReceivedLines(',
      'postStockLegs(',
      'repository.storeGaveBack(id, given.gaveBack, session)',
    ]);
    // The attempt's one instant is the document's, its order's and its movements'.
    expect(inside.match(/new Date\(/g)).toHaveLength(1);
    expect(inside).toContain('postedAt: at,');
    expect(inside).toContain('const act = { userId: ctx.userId, at };');
    expect(inside).toContain('{ at, byUserId: by },');
  });

  it('tells nobody anything, runs no hook and swallows nothing inside its transaction, which may run twice', () => {
    expect(inside).not.toMatch(
      /\baudit\w*\(|\bannounce\w*\(|\bsignal\w*\(|\bnotify\w*\(|runAdministrationHook|\bcatch\b/,
    );
    inOrder(committed, [
      'await auditSupplierReturnPosted(before, after, given.sources);',
      'await auditReceivedLinesGivenBack(given, {',
      'signalStock(branchId)',
      'signalGoodsReceipt(String(after.goodsReceiptId), String(after.branchId));',
      'await notifyBuyerReturned(given.order);',
      'await notifyRequestersGivenBack(given);',
      'await announceSupplierReturnPosted(after);',
      'await announceItemsBelowMin(',
    ]);
  });
});

describe('its form (OD-59 A; P5 plan §8.1)', () => {
  it('writes nothing, tells nobody, and asks no more than to be read: only its status is left to judge', () => {
    const print = method('print');
    inOrder(print, [
      'await this.get(id, ctx);',
      'if (!POSTING_IS_POSTED[doc.status]) throw printRefusal();',
      'return supplierReturnPaper(doc);',
    ]);
    // Nothing is read but the return, not what an item or a store is called today.
    expect(print.match(/\bawait /g)).toHaveLength(1);
    expect(print).not.toMatch(
      /repository\.|\baudit\w*\(|\bannounce\w*\(|\bsignal\w*\(|\bpublish\w*\(|runAdministrationHook|keyReachesBranch/,
    );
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
    for (const act of ['update', 'post', 'cancel']) {
      expect(method(act), act).toContain(
        'const { before, scope } = await this.loadFor(CREATE, POSTING_CONTENT_EDITABLE, id, input, ctx);',
      );
    }
    for (const act of ['post', 'cancel']) {
      expect(method(act), act).toContain(
        '{ version: input.version, from: POSTING_CONTENT_EDITABLE },',
      );
      expect(method(act), act).toMatch(
        /if \((?:after|posted) === null\) throw await this\.moveMiss\(id, POSTING_CONTENT_EDITABLE, scope\);/,
      );
    }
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
    // The posting's in the transaction that takes its number and moves its stock; a cancel's alone.
    const moves = [...service.matchAll(/repository\.moveStatus\(([\s\S]*?)\n {4,6}\);/g)];
    expect(moves).toHaveLength(2);
    expect(moves.map(([, args = '']) => /ctx\.userId,\s*scope,([\s\S]*)$/.exec(args)?.[1])).toEqual(
      ['\n        session,', ''],
    );
    for (const [, args] of moves) expect(args).toMatch(/^\s*id,\s*\{ version: input\.version/);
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

  it('the receipt judges the lines of every save before they are copied, and those of a posting as it stands', () => {
    inOrder(linesJudged, [
      'refuseIf(draftRefusal(',
      'returningProblems(receipt, sent)',
      'linesFrom(',
    ]);
    expect(service.match(/\blinesJudged\(/g)).toHaveLength(2);
    // The posting's two askings, before its transaction and in it, are one rule's.
    const refusal = body(service, 'private async refusalOf');
    inOrder(refusal, [
      'goodsReceiptForReturn(String(goodsReceiptId), session)',
      "new NotFoundError('goods receipt not found')",
      'postingRefusal(lines, returningProblems(receipt, goingBack(lines)))',
    ]);
    expect(service.match(/\breturningProblems\(/g)).toHaveLength(2);
    expect(method('post').match(/this\.refusalOf\(/g)).toHaveLength(2);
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
