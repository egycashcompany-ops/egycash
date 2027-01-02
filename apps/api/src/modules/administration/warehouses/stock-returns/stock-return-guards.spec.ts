// The stock return's source-scan guards (design §5.16 specs 8, 9, 10 and 13; P6 plan §12.1), in the shape of
// `stock-issue-guards.spec.ts`. Each holds a rule no type can: a status written from a second place, a write
// that skips its version or its draft condition, a filter that spells statuses a guard set already names, an
// issue, a store or a department that an edit changes, lines that an act stores without asking the issue
// first, an act that answers in another order than P6 plan §4.2's, a posting that writes in another order than
// §7.7's or tells anybody from inside its transaction, or another act than it that moves stock or an issue. How
// the service answers is `stock-return.service.spec.ts`'s.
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
const FEATURE = 'warehouses/stock-returns/';
const SERVICE = `${FEATURE}stock-return.service.ts`;
const FILES = `${FEATURE}stock-return-files.ts`;
const REPOSITORY = `${FEATURE}stock-return.repository.ts`;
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
  let from = 0;
  for (const step of steps) {
    const at = text.indexOf(step, from);
    expect(at, step).toBeGreaterThanOrEqual(0);
    from = at + step.length;
  }
};

describe('spec 9: one writer of a return’s status', () => {
  it('no file outside the feature reaches its repository, and only the index list its model', () => {
    expect(feature).toContain(SERVICE);
    const outside = sources().filter((file) => !file.startsWith(FEATURE));
    expect(outside.filter((file) => read(file).includes('stock-return.repository'))).toEqual([]);
    expect(outside.filter((file) => /\bAdministrationStockReturnModel\b/.test(read(file)))).toEqual(
      ['administration-indexes.ts'],
    );
  });

  it('inside the feature every write is the service’s but the files’ links, and none is raw', () => {
    const calls =
      /\brepository\.(create|updateById|moveStatus|softDeleteById|restoreById|createManyUnordered)\(/;
    const links = /\brepository\.(pushAttachment|pullAttachment|linkSignedCopy)\(/;
    const raw = /\.(findOneAndUpdate|updateOne|updateMany|bulkWrite)\(/g;
    expect(feature.filter((file) => calls.test(read(file)))).toEqual([SERVICE]);
    expect(feature.filter((file) => links.test(read(file)))).toEqual([FILES]);
    expect(feature.filter((file) => read(file).match(raw) !== null)).toEqual([REPOSITORY]);
    // A status moves by the one, and the signed copy's link with it, which moves none; a draft's files are
    // added or taken off by the shared link write.
    expect(repository.match(raw)).toEqual(['.findOneAndUpdate(']);
    expect(body(repository, 'async linkSignedCopy')).toContain(
      'return this.moveStatus(id, read, { signedCopy }, by, scope);',
    );
    expect(repository.match(/\bwriteLink\(/g)).toHaveLength(1);
    expect(service).not.toContain('AdministrationStockReturnModel');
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

describe('the posting (ADR-050; P6 plan §7.7, §10.3)', () => {
  const post = method('post');
  const [outside = '', rest = ''] = post.split('unitOfWork(async (session) => {');
  const inside = rest.slice(0, rest.indexOf('\n    });'));
  const committed = rest.slice(rest.indexOf('\n    });'));

  it('it alone moves stock and an issue, takes a number, and tells anybody of it', () => {
    // The service past its imports, without the one method.
    const others = service.slice(service.indexOf('const ensureSeriesCounter = ')).replace(post, '');
    expect(others).toContain('async cancel(');
    expect(others).not.toContain('async post(');
    expect(others).not.toMatch(
      /StockLegs\(|StockRows\(|stockReady\(|takeBackIssued\(|unitOfWork\(|runAdministrationHook\(/,
    );
    expect(others).not.toMatch(
      /nextNumber\(|businessDate:|postedAt:|keeperName:|\bannounce\w*\(|\bsignal\w+\(/,
    );
    for (const file of feature.filter((name) => name !== SERVICE)) {
      expect(read(file), file).not.toMatch(
        /postStockLegs|takeBackIssued|returnedQty|unitOfWork|signalStockIssue/,
      );
      // Its files run the one hook beside the posting's, before the signed copy's link.
      expect(read(file).match(/runAdministrationHook\([^)]*\)/g) ?? [], file).toEqual(
        file === FILES ? ["runAdministrationHook('stockReturn.signedCopy.beforeWrite')"] : [],
      );
    }
    // What it emits is one file's to say; and nobody is sent a notice (P6 plan §11.1).
    const naming = (what: RegExp) => feature.filter((file) => what.test(read(file)));
    expect(naming(/kernel\/event-bus|\bemit\(/)).toEqual([`${FEATURE}stock-return-events.ts`]);
    expect(naming(/platform\/notifications|\bnotify\w*\(/)).toEqual([]);
  });

  it('makes everything ready before its transaction: what refuses it, its person, its collections, its number’s counter and its rows', () => {
    inOrder(outside, [
      'await standing()',
      'await returnerNow(String(before.returnedByEmployeeId))',
      'await this.refusalOf(before)',
      'await standing();',
      'throw refused;',
      'await repository.ensureCollection();',
      'await stockIssuesReady();',
      'await warehouseToFileOn(String(before.warehouseId))',
      'administrationPeopleService.nameOfKeeper(',
      "documentNumberAt('stockReturn', new Date())",
      'await ensureSeriesCounter(series);',
      'await stockReady();',
      'await ensureStockRows(',
      "await runAdministrationHook('stockReturn.post.beforeWrite');",
    ]);
  });

  it('moves the return, then its issue, then the stock, each on the one session and at the one instant', () => {
    inOrder(inside, [
      'const at = new Date();',
      'await nextNumber(series.key, session)',
      'await repository.moveStatus(',
      '...returner,',
      'if (posted === null) throw await this.moveMiss(id, POSTING_CONTENT_EDITABLE, scope);',
      'await takeBackIssued(',
      'if (issue === null) {',
      'this.refusalOf(posted, session)',
      'new InternalError(',
      'await postStockLegs(',
    ]);
    expect(inside).toContain('postedAt: at,');
    expect(inside).toContain('{ at, byUserId: by },');
    expect(inside.match(/\bsession,?\n/g)).toHaveLength(3);
    // Nobody hears of it before its commit, and no catch turns a refusal of the ledger into a posting.
    expect(inside).not.toMatch(/audit\w*\(|signal\w*\(|announce\w*\(|\bcatch\b/);
  });

  it('then tells it: its own row, the stock’s room, its issue and its request, and its event last', () => {
    inOrder(committed, [
      'await auditStockReturnPosted(before, after);',
      'signalStock(branchId)',
      'signalStockIssueAndRequest(issue)',
      'await announceStockReturnPosted(after, issue);',
      'return after;',
    ]);
  });

  it('asks nothing of the request behind the issue, and writes none of it: what came back was given out all the same', () => {
    for (const file of feature) {
      expect(read(file), file).not.toMatch(
        /material-requests\/|issuedQty|MaterialRequest(?!Number\b)\w*\(/,
      );
    }
  });
});

describe('its form (P6 plan §8)', () => {
  it('writes nothing, tells nobody, and asks no more than to be read: only its status is left to judge', () => {
    const print = method('print');
    inOrder(print, [
      'await this.get(id, ctx);',
      'if (!POSTING_IS_POSTED[doc.status]) throw printRefusal();',
      'return stockReturnPaper(doc);',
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
    // A file's link carries it too, beside the version it was judged at.
    const linkWrite = body(repository, 'private async linkWrite');
    expect(linkWrite).toContain('...this.writeConditions(),');
    expect(linkWrite).toContain('__v: version,');
  });

  it('each act is loaded, and a status moved, from the set its act starts from', () => {
    const load = 'this.loadFor(CREATE, POSTING_CONTENT_EDITABLE, id, input, ctx)';
    expect(method('loadFor')).toContain(
      'if (!from[before.status]) throw invalidTransition(before.status);',
    );
    expect(method('update')).toContain(`const standing = () => ${load};`);
    expect(method('update')).toContain('const { before, scope } = await standing();');
    expect(method('post')).toContain(`const standing = () => ${load};`);
    expect(method('post')).toContain('const { before, scope } = await standing();');
    expect(method('cancel')).toContain(`const { before, scope } = await ${load};`);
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
    // Its files are judged from the draft's set, by the same loader.
    expect(read(FILES)).toMatch(
      /service\.loadFor\(\s*CREATE,\s*POSTING_CONTENT_EDITABLE,\s*id,\s*\{\},\s*ctx,\s*\)/,
    );
  });

  it('no filter spells a status: the repository names none, and each question asks its own set', () => {
    for (const status of ADMINISTRATION_POSTING_STATUSES) {
      expect(repository, status).not.toContain(`'${status}'`);
    }
    expect(body(repository, 'async namesWarehouse')).toContain(
      'status: { $in: statusesWhere(POSTING_HOLDS_WAREHOUSE) },',
    );
    expect(body(repository, 'async postedOn')).toContain(
      'status: { $in: statusesWhere(POSTING_IS_POSTED) },',
    );
  });
});

describe('what an issue is told of its returns (P6 plan §6.6)', () => {
  it('is asked of the whole company, the oldest first, and never who brought the goods or why', () => {
    const postedOn = body(repository, 'async postedOn');
    expect(postedOn).toContain('this.baseFilter(undefined, {');
    expect(postedOn).toContain('.sort({ postedAt: 1, _id: 1 })');
    expect(postedOn).not.toMatch(/returnedBy|notes|reason|itemName/);
  });
});

describe('what a body cannot say', () => {
  it('the store, its branch and the department are the issue’s', () => {
    const create = method('create');
    expect(create).toContain('const branchId = String(issue.branchId);');
    expect(create).toContain('branchId: new Types.ObjectId(branchId),');
    expect(create).toContain('warehouseToFileOn(String(issue.warehouseId))');
    expect(create).toContain('...issueFactsOf(issue),');
    expect(service).not.toMatch(/input\.(branchId|warehouseId|department\w*)/);
    expect(service.match(/\bissueFactsOf\(/g)).toHaveLength(1);
  });

  it('a line is the issue’s, its item and its unit, and never the item’s as it is now', () => {
    const rules = read(`${FEATURE}stock-return-rules.ts`);
    expect(rules).not.toMatch(/catalog\/items/);
    expect(service).not.toMatch(/\bunitId\b|itemName|isStockable/);
    // What the item is now is the record's alone, beside the line and never in it.
    expect(service.match(/\b(itemSnapsOf|unitsNowOf)\(/g)).toEqual(['itemSnapsOf(', 'unitsNowOf(']);
    expect(method('recordOf')).toContain('itemSnapsOf(');
  });

  it('an edit never changes the issue, the store, its branch, the department or the number', () => {
    const update = method('update');
    expect(update).not.toMatch(
      /\b(stockIssueId|stockIssueNumber|warehouseId|branchId|department|number):|issueFactsOf/,
    );
    expect(update).not.toMatch(/set\.(stockIssue|warehouse|branch|department|number)/);
    // What it leaves out is kept: its lines are judged and written only when it sends them.
    inOrder(update, [
      'if (input.lines !== undefined) {',
      'returningProblems(issue, input.lines)',
      'set.lines = linesFrom(issue, input.lines, before.lines);',
    ]);
    expect(update.match(/\blines:|set\.lines\b/g)).toEqual(['set.lines']);
  });
});

describe('spec 10: every write is version-checked, and answers in one order (P6 plan §4.2)', () => {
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

  it('a create answers the issue, the key’s reach, the top bar, whether it is posted, the returner, then its lines', () => {
    inOrder(method('create'), [
      // Found under the returns' own key: whoever holds it needs none of issues.
      'stockIssueWithin(input.stockIssueId, scopeSelector(ctx, CREATE))',
      "new NotFoundError('stock issue not found')",
      'keyReachesBranch(ctx, CREATE, branchId)',
      'narrowToBranch(',
      'returningProblems(issue, [])',
      'this.returnerNamed(input.returnedByEmployeeId, issue, ctx)',
      'returningProblems(issue, input.lines)',
      'warehouseToFileOn(',
      'repository.ensureCollection()',
      'repository.create(',
      'auditStockReturnCreated(',
    ]);
  });

  it('an edit reads its store and its issue after its load, and its refusal is asked of a draft that still stands', () => {
    inOrder(method('update'), [
      'await standing()',
      'warehouseToFileOn(String(before.warehouseId))',
      'stockIssueForReturn(String(before.stockIssueId))',
      'this.returnerNamed(input.returnedByEmployeeId, issue, ctx, before)',
      'returningProblems(issue, input.lines)',
      'await standing();',
      'throw refused;',
      'linesFrom(',
      'repository.ensureCollection()',
      'repository.updateById(',
      'auditStockReturnEdited(',
    ]);
  });

  it('whoever is named is found, then reached unless they are known to it, and is never asked whether they have left', () => {
    const now = service.slice(
      service.indexOf('const returnerNow = '),
      service.indexOf('class AdministrationStockReturnService'),
    );
    inOrder(now, [
      'administrationPeopleService.find(employeeId)',
      "new NotFoundError('employee not found')",
      'personCopied(person)',
    ]);
    const named = body(service, 'private async returnerNamed');
    inOrder(named, [
      'await returnerNow(employeeId)',
      'recipientEmployeeId.equals(returner.returnedByEmployeeId)',
      'if (!isKnown) {',
      "administrationPeopleService.get(employeeId, peopleScopesOf(ctx, 'stockReturn'))",
    ]);
    for (const text of [now, named]) expect(text).not.toMatch(/exited|\.status\b|refuseIf/);
    expect(service.match(/this\.returnerNamed\(/g)).toHaveLength(2);
    // A posting copies them once more, and asks no reach of whoever posts: a save had chosen them within its own.
    expect(service.match(/\breturnerNow\(/g)).toHaveLength(2);
    expect(method('post')).not.toContain('returnerNamed');
  });

  it('the issue judges the lines of a posting as it stands, before its transaction and in it, by the one rule of a save', () => {
    inOrder(body(service, 'private async refusalOf'), [
      'stockIssueForReturn(String(stockIssueId), session)',
      "new NotFoundError('stock issue not found')",
      'postingRefusal(lines, returningProblems(issue, comingBack(lines)))',
    ]);
    expect(method('post').match(/this\.refusalOf\(/g)).toHaveLength(2);
  });

  it('a cancel asks nothing of its issue, and is audited after its write', () => {
    const cancel = method('cancel');
    inOrder(cancel, [
      'this.loadFor(',
      'repository.ensureCollection()',
      'repository.moveStatus(',
      'this.moveMiss(',
      'auditStockReturnCancelled(',
    ]);
    expect(cancel).not.toMatch(/stockIssue|returningProblems|warehouseToFileOn/);
  });
});
