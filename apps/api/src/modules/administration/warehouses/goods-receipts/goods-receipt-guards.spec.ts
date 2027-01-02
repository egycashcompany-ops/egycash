// The goods receipt's source-scan guards (design §5.16 specs 8, 9, 10 and 13; P5 plan §12.1), in the shape
// of `opening-balance-guards.spec.ts`. Each holds a rule no type can: a status written from a second
// place, a write that skips its version or its draft condition, a filter that spells statuses a guard set
// already names, an order, a store or a price's branch that an edit changes, lines that an act stores
// without asking the order first, an act that answers in another order than P5 plan §4.2's, what returns
// took back written from a second place, a posting that writes in another order than §7.7's or tells anybody
// from inside its transaction, another act than it that moves stock or an order, or a print whose number is
// not the one its own write gave it. How the service answers is `goods-receipt.service.spec.ts`'s and
// `goods-receipt-print.spec.ts`'s.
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
const FEATURE = 'warehouses/goods-receipts/';
const SERVICE = `${FEATURE}goods-receipt.service.ts`;
const FILES = `${FEATURE}goods-receipt-files.ts`;
const RETURNING = `${FEATURE}goods-receipt-returning.ts`;
const REPOSITORY = `${FEATURE}goods-receipt.repository.ts`;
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

const inOrder = (text: string, steps: string[]): void => {
  const order = steps.map((step) => [step, text.indexOf(step)] as const);
  for (const [step, at] of order) expect(at, step).toBeGreaterThan(0);
  expect(order.map(([, at]) => at)).toEqual(
    [...order.map(([, at]) => at)].sort((left, right) => left - right),
  );
};

describe('spec 9: one writer of a receipt’s status', () => {
  it('no file outside the feature reaches its repository, and only the index list its model', () => {
    expect(feature).toContain(SERVICE);
    const outside = sources().filter((file) => !file.startsWith(FEATURE));
    expect(outside.filter((file) => read(file).includes('goods-receipt.repository'))).toEqual([]);
    expect(
      outside.filter((file) => /\bAdministrationGoodsReceiptModel\b/.test(read(file))),
    ).toEqual(['administration-indexes.ts']);
  });

  it('inside the feature every write is the service’s but the files’ links and what returns take back, and the repository has four of its own', () => {
    const calls =
      /\brepository\.(create|updateById|moveStatus|storeMovedStock|recordPrint|softDeleteById|restoreById|createManyUnordered)\(/;
    const links = /\brepository\.(pushAttachment|pullAttachment|linkSignedCopy)\(/;
    const returns = /\brepository\.moveReturned\(/;
    const raw = /\.(findOneAndUpdate|updateOne|updateMany|bulkWrite)\(/g;
    expect(feature.filter((file) => calls.test(read(file)))).toEqual([SERVICE]);
    expect(feature.filter((file) => links.test(read(file)))).toEqual([FILES]);
    expect(feature.filter((file) => returns.test(read(file)))).toEqual([RETURNING]);
    expect(feature.filter((file) => read(file).match(raw) !== null)).toEqual([REPOSITORY]);
    // A status moves by the first, and the signed copy's link with it, which moves none; whether each line
    // moved stock is kept by the second, a print counts by the third, and what a return takes back of the
    // lines is raised by the fourth; a draft's files are added or taken off by the shared link write.
    expect(repository.match(raw)).toEqual([
      '.findOneAndUpdate(',
      '.updateOne(',
      '.findOneAndUpdate(',
      '.findOneAndUpdate(',
    ]);
    expect(body(repository, 'private async linkWrite')).toContain('return writeLink(');
    expect(body(repository, 'async linkSignedCopy')).toContain(
      'return this.moveStatus(id, read, { signedCopy }, by, scope);',
    );
    expect(service).not.toContain('AdministrationGoodsReceiptModel');
    // A receipt is never deleted: it ends in a status.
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

describe('the posting (ADR-050; P5 plan §7.7, §7.8, §10)', () => {
  const post = method('post');
  const [outside = '', rest = ''] = post.split('unitOfWork(async (session) => {');
  const inside = rest.slice(0, rest.indexOf('\n    });'));
  const committed = rest.slice(rest.indexOf('\n    });'));

  it('it alone moves stock and an order, takes a number, and tells anybody of it', () => {
    // The service past its imports and its counter, without the one method.
    const others = service
      .slice(service.indexOf('export interface GoodsReceiptOrder'))
      .replace(post, '');
    expect(others).toContain('async cancel(');
    expect(others).not.toContain('async post(');
    expect(others).not.toMatch(
      /StockLegs\(|StockRows\(|\bstockReady\(|receivePurchaseOrderLines\(|receivingProblems\(|unitOfWork\(/,
    );
    // Its hook has one other beside it: a print's own.
    expect(others.match(/runAdministrationHook\([^)]*\)/g)).toEqual([
      "runAdministrationHook('goodsReceipt.print.beforeWrite')",
    ]);
    expect(others).not.toMatch(
      /nextNumber\(|businessDate:|postedAt:|keeperName:|movedStock|\bannounce\w*\(|\bsignal\w+\(/,
    );
    for (const file of feature.filter((name) => name !== SERVICE)) {
      // The rules name the ledger's types alone, for the legs that the posting hands it.
      const code = read(file).replace(/^import type [^;]+;$/gm, '');
      expect(code, file).not.toMatch(
        /\.\.\/stock\/|receivePurchaseOrderLines|giveBackReceivedLines|unitOfWork/,
      );
      // And the files one, before the signed copy's link.
      expect(code.match(/runAdministrationHook\([^)]*\)/g) ?? [], file).toEqual(
        file === FILES ? ["runAdministrationHook('goodsReceipt.signedCopy.beforeWrite')"] : [],
      );
    }
    // The posting alone is a notice, which one file sends, and what it emits is one file's to say too.
    const notices = `${FEATURE}goods-receipt-notices.ts`;
    const naming = (what: RegExp) => feature.filter((file) => what.test(read(file)));
    expect(others).not.toMatch(/\bnotify\w*\(/);
    expect(naming(/\bnotify\w*\(/)).toEqual([notices, SERVICE]);
    expect(naming(/platform\/notifications/)).toEqual([notices]);
    expect(naming(/kernel\/event-bus|\bemit\(/)).toEqual([`${FEATURE}goods-receipt-events.ts`]);
  });

  it('asks the pair, then the order and the draft at once, tells its own status before what they refuse, then waits, names, numbers and makes the rows', () => {
    inOrder(outside, [
      'const { before, scope } = await standing();',
      'purchaseOrderForReceipt(String(before.purchaseOrderId))',
      "refuseIf(postingPairRefusal('A2', order === null ? [] : approversOf(order), ctx.userId));",
      'postingRefusal(before, receivingProblems(order, receivedOf(before)))',
      'if (refused !== null) {\n      await standing();\n      throw refused;\n    }',
      'await repository.ensureCollection();',
      'await purchaseOrdersReady();',
      'warehouseToFileOn(String(before.warehouseId))',
      'administrationPeopleService.nameOfKeeper(keeperEmployeeId)',
      "documentNumberAt('goodsReceipt', new Date())",
      'await ensureSeriesCounter(series);',
      'await stockReady();',
      'await ensureStockRows(',
      "await runAdministrationHook('goodsReceipt.post.beforeWrite');",
    ]);
    expect(post.match(/purchaseOrderForReceipt\(/g)).toHaveLength(1);
  });

  it('takes its number, its status, its order’s lines and its stock together, in that order, and keeps which lines moved', () => {
    inOrder(inside, [
      'const at = new Date();',
      'nextNumber(series.key, session)',
      'repository.moveStatus(',
      'if (posted === null) throw await this.moveMiss(id, POSTING_CONTENT_EDITABLE, scope);',
      'receivePurchaseOrderLines(',
      'postStockLegs(',
      'repository.storeMovedStock(id, moved.posted, session)',
    ]);
    // Every line to the order, as the write itself just answered them, and none left out on the way.
    expect(inside).toContain(
      '{ purchaseOrderId: String(posted.purchaseOrderId), ...receivedOf(posted) },',
    );
    expect(inside).toMatch(/receiptLegsOf\(posted\),\s*receiptSourceOf\(posted\),/);
    expect(post).not.toMatch(/\.filter\(|\bcrossed\b/);
    // The attempt's one instant is the document's, its order's and its movements'.
    expect(inside.match(/new Date\(/g)).toHaveLength(1);
    expect(inside).toContain('postedAt: at,');
    expect(inside).toContain('{ userId: ctx.userId, at },');
    expect(inside).toContain('{ at, byUserId: by },');
  });

  it('tells nobody anything, runs no hook and swallows nothing inside its transaction, which may run twice', () => {
    expect(inside).not.toMatch(
      /\baudit\w*\(|\bannounce\w*\(|\bsignal\w*\(|\bnotify\w*\(|runAdministrationHook|\bcatch\b/,
    );
    inOrder(committed, [
      'await auditGoodsReceiptPosted(before, after, receiptStatus);',
      'await auditPurchaseOrderReceived(received, {',
      'signalStock(branchId)',
      'await notifyBuyerReceived(received.order);',
      'await notifyRequestersReceived(received.order, receivedOf(after).lines);',
      'await announceGoodsReceiptPosted(after, receiptStatus);',
      'await announcePurchaseOrderReceived(received);',
    ]);
    // The order's signal is the orders' own, so that one posting says it once.
    expect(service).not.toMatch(/signalPurchaseOrder/);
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
    const load = 'this.loadFor(CREATE, POSTING_CONTENT_EDITABLE, id, input, ctx);';
    expect(method('cancel')).toContain(`const { before, scope } = await ${load}`);
    // These two are asked it again, before what their order refuses is told.
    for (const act of ['update', 'post']) {
      expect(method(act), act).toContain(
        `const standing = () => ${load}\n    const { before, scope } = await standing();`,
      );
      expect(method(act), act).toMatch(/await standing\(\);\s*throw refused;/);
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
      // A cancelled one never came to be, neither for its order nor for its supplier's paper.
      ['standingOn', 'POSTING_STANDS'],
      ['withNote', 'POSTING_STANDS'],
      ['draftsAt', 'POSTING_CONTENT_EDITABLE'],
      // A draft's preview is no print of record.
      ['recordPrint', 'POSTING_IS_POSTED'],
      // Goods go back of what came in: a draft took nothing in yet.
      ['moveReturned', 'POSTING_IS_POSTED'],
    ] as const) {
      expect(body(repository, `async ${question}`), question).toContain(
        `status: { $in: statusesWhere(${set}) },`,
      );
    }
  });
});

describe('what others ask of the receipts (P5 plan §6.12, §7.10)', () => {
  it('is asked of the whole company, the oldest first, and an order’s on the session of the act that asks', () => {
    const refs = body(repository, 'private async refsWhere');
    expect(refs).toContain('.find(this.baseFilter(undefined, filter))');
    expect(refs).toContain('.session(session ?? null)');
    expect(refs).toContain('.sort({ createdAt: 1, _id: 1 })');
    // Whoever began it, never whoever saved it last.
    expect(refs).toContain('createdBy: 1,');
    // The whole of the store's copy, which an order's page names it by, and nothing of a price.
    expect(refs).toContain('warehouse: 1,');
    expect(refs).not.toMatch(/updatedBy|unitPrice|currency|lines/);
    expect(body(repository, 'async standingOn')).toMatch(/\},\s*session,\s*\);/);
    expect(repository.match(/this\.refsWhere\(/g)).toHaveLength(3);
  });

  it('and of an order by its own page: by the order’s id, and through the order, for the reader who asks', () => {
    expect(read(`${FEATURE}goods-receipt.routes.ts`)).toMatch(
      /router\.get\(\s*'\/of-order\/:id',(?:(?!router\.)[\s\S])*asyncHandler\(listAdministrationOrderGoodsReceipts\)/,
    );
    expect(read(`${FEATURE}goods-receipt.controller.ts`)).toMatch(
      /export const listAdministrationOrderGoodsReceipts = (?:(?!export )[\s\S])*ok\(res, await receiptsOfOrder\(params\.id, authContext\(req\)\)\);/,
    );
  });

  it('a note’s number is its supplier’s, as it was typed, and the receipt that asks is not its own answer', () => {
    expect(body(repository, 'async withNote')).toMatch(
      /this\.refsWhere\(\{\s*supplierId,\s*deliveryNoteNo,\s*_id: \{ \$ne: exceptId \},/,
    );
  });
});

describe('what a posting keeps of its own movements (P5 plan §7.8)', () => {
  it('is said on every line, by the lines’ ids and never by their places, on the posting’s session, and raises no version', () => {
    const write = body(repository, 'async storeMovedStock');
    expect(write).toContain('posted: ReadonlySet<string>,');
    expect(write).toContain('{ _id: new Types.ObjectId(id) },');
    expect(write).toContain(
      "{ $set: { 'lines.$[moved].movedStock': true, 'lines.$[still].movedStock': false } },",
    );
    expect(write).toContain(
      "{ arrayFilters: [{ 'moved._id': { $in: ids } }, { 'still._id': { $nin: ids } }], session },",
    );
    // The status was written, and the version raised, by the write before it in the same transaction.
    expect(write).not.toContain('__v');
  });
});

describe('what supplier returns take back of a receipt (P5 plan §7.9)', () => {
  it('has one writer in the whole module, beside a new line’s nought; a stock issue’s lines have a counter of that name, and a writer, of their own', () => {
    // Every value given to the field, by name or by a counter's: its types, its schema and its reads apart.
    const given = /(?<!everyLineHasRoom\(moves, )'returnedQty'(?= ?[,\]:])|\breturnedQty: \d+/g;
    const found = sources().flatMap((file) =>
      [...read(file).matchAll(given)].map(([text]) => `${file}: ${text}`),
    );
    expect(found).toEqual([
      `${FEATURE}goods-receipt-rules.ts: returnedQty: 0`,
      `${REPOSITORY}: 'returnedQty'`,
      // What the stock returns of an issue brought back (P6 plan §6.2, §7.7).
      'warehouses/stock-issues/stock-issue-rules.ts: returnedQty: 0',
      "warehouses/stock-issues/stock-issue.repository.ts: 'returnedQty'",
    ]);
    expect(body(repository, 'async moveReturned')).toContain("counterMoves('returnedQty', moves)");
    expect(service).not.toMatch(/returnedQty/);
  });

  it('is bound by what was accepted, on the return’s session, and raises the version once; no scope, for the return was reached by its own', () => {
    const write = body(repository, 'async moveReturned');
    expect(write).toContain('this.baseFilter(undefined, {');
    expect(write).toContain("...everyLineHasRoom(moves, 'returnedQty', null, 'acceptedQty'),");
    expect(write.match(/__v[^,}]*/g)).toEqual(['__v: 1 ']);
    expect(write).toContain("{ returnDocument: 'after', arrayFilters, session },");
    const again = body(repository, 'async inTransaction');
    expect(again).toContain(
      '.findOne(this.baseFilter(undefined, { _id: new Types.ObjectId(id) }))',
    );
    expect(again).toContain('.session(session)');
  });
});

describe('what a body cannot say', () => {
  it('the branch is the store’s, and the supplier, the currency and the buyer’s branch are the order’s', () => {
    const create = method('create');
    expect(create).toContain('const branchId = String(store.branchId);');
    expect(create).toContain('branchId: new Types.ObjectId(branchId),');
    expect(create).toContain('...orderFactsOf(order),');
    expect(service).not.toMatch(/input\.(branchId|supplierId|currency|purchaseOrderBranchId)/);
    expect(service.match(/\borderFactsOf\(/g)).toHaveLength(1);
  });

  it('a line is the order’s, its item, its unit and its price, and never the item’s as it is now', () => {
    expect(service).not.toMatch(/itemCopyOf|unitChangedRefusal|\bunitId\b|unitPrice/);
    expect(service.match(/\blinesFrom\(/g)).toHaveLength(1);
    expect(body(service, 'private async linesJudged')).toContain(
      'const lines = linesFrom(order, sent, stored);',
    );
  });

  it('an edit never changes the order, the store, its branch, the supplier, the currency or the number', () => {
    const update = method('update');
    expect(update).not.toMatch(
      /\b(purchaseOrder\w*|warehouseId|branchId|supplier\w*|currency|number):/,
    );
    expect(update).not.toMatch(/set\.(purchaseOrder|warehouse|branch|supplier|currency|number)/);
    // What it leaves out is kept: its lines are written only when it sends them.
    expect(update).toContain('if (input.lines !== undefined) set.lines = sent;');
    expect(update.match(/\blines:|set\.lines\b/g)).toEqual(['set.lines']);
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

  it('a receipt is found, reached, in its status and at its version, in that order', () => {
    inOrder(body(service, 'private async reached'), [
      'repository.findById(id, scope)',
      'throw new NotFoundError(',
      'keyReachesBranch(ctx, key,',
    ]);
    inOrder(method('loadFor'), [
      'await this.reached(key, id, ctx);',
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

  it('a create answers the order, its store, the key’s reach, the top bar, then its lines, then writes', () => {
    inOrder(method('create'), [
      'purchaseOrderForReceipt(input.purchaseOrderId)',
      '!receivesOf(ctx, order)',
      "new NotFoundError('purchase order not found')",
      'otherWarehouseRefusal(order, canonicalId(input.warehouseId))',
      'warehouseToFileOn(input.warehouseId)',
      "new NotFoundError('warehouse not found')",
      'keyReachesBranch(ctx, CREATE, branchId)',
      'narrowToBranch(',
      'this.linesJudged(',
      'repository.ensureCollection()',
      'repository.create(',
      'auditGoodsReceiptCreated(',
    ]);
  });

  it('an edit reads its store and its order again after its load, and is audited after its write', () => {
    inOrder(method('update'), [
      'await standing();',
      'warehouseToFileOn(String(before.warehouseId))',
      'purchaseOrderForReceipt(String(before.purchaseOrderId))',
      'this.linesJudged(order, before.warehouseId, input.lines ?? [], before.lines)',
      'repository.ensureCollection()',
      'repository.updateById(',
      'auditGoodsReceiptEdited(',
    ]);
  });

  it('the order judges the lines of every save before they are copied, and their items after it', () => {
    inOrder(body(service, 'private async linesJudged'), [
      'receivingRefusal(order, {',
      'linesFrom(order, sent, stored)',
      'itemSnapsOf(',
      'retiredItemsRefusal(',
    ]);
    expect(service.match(/\breceivingRefusal\(/g)).toHaveLength(1);
    expect(service.match(/\bthis\.linesJudged\(/g)).toHaveLength(2);
  });

  it('a cancel asks nothing of its order, and is audited after its write', () => {
    const cancel = method('cancel');
    inOrder(cancel, [
      'this.loadFor(',
      'repository.ensureCollection()',
      'repository.moveStatus(',
      'this.moveMiss(',
      'auditGoodsReceiptCancelled(',
    ]);
    expect(cancel).not.toMatch(/purchaseOrder|receivingRefusal|warehouseToFileOn/);
  });

  it('a print answers whether there is a paper, then counts it, and composes it of what the count answered (P5 plan §8.1)', () => {
    const print = method('print');
    inOrder(print, [
      'this.reached(PRINT, id, ctx)',
      'if (kind === null) throw printRefusal();',
      "if (kind === 'preview') return goodsReceiptPaper(before, null);",
      'repository.ensureCollection()',
      "runAdministrationHook('goodsReceipt.print.beforeWrite')",
      'repository.recordPrint(id, new Date(), scope)',
      'auditGoodsReceiptPrinted(printed)',
      'return goodsReceiptPaper(printed, printed.printCount);',
    ]);
    expect(service.match(/\brepository\.recordPrint\(/g)).toHaveLength(1);
    // Nothing is read but the receipt, not what an item or a store is called today: those five are all it
    // waits for. Its write raises no version, so it refuses nobody who has the record open, and it is
    // nobody's edit.
    expect(print.match(/\bawait /g)).toHaveLength(5);
    expect(print).not.toMatch(/purchaseOrder|this\.loadFor|invalidTransition/);
    const count = body(repository, 'async recordPrint');
    expect(count).toContain('{ $inc: { printCount: 1 }, $set: { lastPrintedAt: at } },');
    expect(count).not.toMatch(/__v|updatedBy|session/);
  });

  it('each route asks the service’s act of its own name, and a write’s answer is the record for whoever may open it alone', () => {
    const controller = read(`${FEATURE}goods-receipt.controller.ts`);
    const routes = read(`${FEATURE}goods-receipt.routes.ts`);
    for (const [act, route] of [
      ['create', "post\\(\\s*'/',"],
      ['update', "patch\\(\\s*'/:id',"],
      ['post', "post\\(\\s*'/:id/post',"],
      ['cancel', "post\\(\\s*'/:id/cancel',"],
    ] as const) {
      const name = `${act}AdministrationGoodsReceipt`;
      expect(routes, act).toMatch(
        new RegExp(`router\\.${route}(?:(?!router\\.)[\\s\\S])*asyncHandler\\(${name}\\)`),
      );
      const [, rest = ''] = controller.split(`export const ${name} = `);
      const handler = rest.slice(0, rest.indexOf('\n};\n'));
      expect(handler, act).toContain(`await answerWrite(res, ctx, await service.${act}(`);
      expect(handler.match(/\bservice\.|\banswerWrite\(|\bdetail\(|\bok\(/g), act).toHaveLength(2);
    }
  });

  it('the register’s file is sent by what was asked, in the reader’s language (P5 plan §8.3)', () => {
    expect(read(`${FEATURE}goods-receipt.routes.ts`)).toMatch(
      /router\.get\(\s*'\/export',(?:(?!router\.)[\s\S])*asyncHandler\(exportAdministrationGoodsReceipts\)/,
    );
    expect(read(`${FEATURE}goods-receipt.controller.ts`)).toContain(
      'await streamGoodsReceiptExport(res, service.toExport(query, ctx), query, ctx.locale);',
    );
  });
});
