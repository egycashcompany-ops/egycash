// The stock issue's source-scan guards (design §5.16 specs 8, 9, 10 and 13; P6 plan §12.1), in the shape of
// `supplier-return-guards.spec.ts`. Each holds a rule no type can: a status written from a second place, a
// write that skips its version or its draft condition, a filter that spells statuses a guard set already
// names, a request, a store or a department that an edit changes, lines that an act stores without asking
// the request first, an act that answers in another order than P6 plan §4.2's, an act other than the posting
// that moves stock or a request, or tells anybody, a posting that writes outside its one transaction or tells
// before its commit, a print whose number is not its own, or what the store holds told to a reader who asked
// about a request. How the service answers is `stock-issue.service.spec.ts`'s and
// `stock-issue-print.spec.ts`'s.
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
const FEATURE = 'warehouses/stock-issues/';
const SERVICE = `${FEATURE}stock-issue.service.ts`;
const FILES = `${FEATURE}stock-issue-files.ts`;
const REPOSITORY = `${FEATURE}stock-issue.repository.ts`;
const RULES = `${FEATURE}stock-issue-rules.ts`;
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
const reached = body(service, 'private async reached');
const loadFor = method('loadFor');

const inOrder = (text: string, steps: string[]): void => {
  let from = 0;
  for (const step of steps) {
    const at = text.indexOf(step, from);
    expect(at, step).toBeGreaterThanOrEqual(0);
    from = at + step.length;
  }
};

describe('spec 9: one writer of an issue’s status', () => {
  it('no file outside the feature reaches its repository, and only the index list its model', () => {
    expect(feature).toContain(SERVICE);
    const outside = sources().filter((file) => !file.startsWith(FEATURE));
    expect(outside.filter((file) => read(file).includes('stock-issue.repository'))).toEqual([]);
    expect(outside.filter((file) => /\bAdministrationStockIssueModel\b/.test(read(file)))).toEqual([
      'administration-indexes.ts',
    ]);
  });

  it('inside the feature every write is the service’s but the signed copy’s link, and the repository has three of its own', () => {
    const calls =
      /\brepository\.(create|updateById|moveStatus|recordPrint|softDeleteById|restoreById|createManyUnordered)\(/;
    const links = /\brepository\.linkSignedCopy\(/;
    const raw = /\.(findOneAndUpdate|updateOne|updateMany|bulkWrite)\(/g;
    expect(feature.filter((file) => calls.test(read(file)))).toEqual([SERVICE]);
    expect(feature.filter((file) => links.test(read(file)))).toEqual([FILES]);
    expect(feature.filter((file) => read(file).match(raw) !== null)).toEqual([REPOSITORY]);
    // A status moves by the one, and the signed copy's link with it, which moves none; a print counts by
    // another, and what the stock returns bring back of its lines is raised by the third.
    expect(repository.match(raw)).toEqual(Array.from({ length: 3 }, () => '.findOneAndUpdate('));
    expect(body(repository, 'async linkSignedCopy')).toContain(
      'return this.moveStatus(id, read, { signedCopy }, by, scope);',
    );
    expect(service).not.toContain('AdministrationStockIssueModel');
    // An issue is never deleted: it ends in a status.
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

describe('the posting (ADR-050; P6 plan §7.3, §7.6, §10.3, §11.1)', () => {
  const post = method('post');
  const [outside = '', rest = ''] = post.split('unitOfWork(async (session) => {');
  const inside = rest.slice(0, rest.indexOf('\n    });'));
  const committed = rest.slice(rest.indexOf('\n    });'));

  it('it alone moves stock and a request, takes a number, and tells anybody of it: a draft moves nothing', () => {
    // The service past its imports, without the one method.
    const others = service.slice(service.indexOf('const ensureSeriesCounter = ')).replace(post, '');
    expect(others).toContain('async cancel(');
    expect(others).not.toContain('async post(');
    expect(others).not.toMatch(
      /StockLegs\(|StockRows\(|stockReady\(|issueMaterialRequestLines\(|unitOfWork\(/,
    );
    // Its hook has one other beside it: a print's own.
    expect(others.match(/runAdministrationHook\([^)]*\)/g)).toEqual([
      "runAdministrationHook('stockIssue.print.beforeWrite')",
    ]);
    expect(others).not.toMatch(
      /nextNumber\(|businessDate:|postedAt:|keeperName:|\b(?:announce|notify)\w*\(|\bsignal\w+\(/,
    );
    for (const file of feature.filter((name) => name !== SERVICE)) {
      expect(read(file), file).not.toMatch(
        /postStockLegs|issueMaterialRequestLines|issuedQty|unitOfWork/,
      );
      // And the files one, before the signed copy's link.
      expect(read(file).match(/runAdministrationHook\([^)]*\)/g) ?? [], file).toEqual(
        file === FILES ? ["runAdministrationHook('stockIssue.signedCopy.beforeWrite')"] : [],
      );
    }
    // What it emits is one file's to say; whom a notice goes to is the request's.
    const naming = (what: RegExp) => feature.filter((file) => what.test(read(file)));
    expect(naming(/kernel\/event-bus|\bemit\(/)).toEqual([`${FEATURE}stock-issue-events.ts`]);
    expect(naming(/platform\/notifications/)).toEqual([]);
  });

  it('makes everything ready before its transaction: what refuses it, its collections, its people, its number’s counter and its rows', () => {
    inOrder(outside, [
      'await standing()',
      'await recipientNow(String(before.recipientEmployeeId))',
      'recipientRefusal(person)',
      'await this.refusalOf(before)',
      'await stockShortageRefusal(legs)',
      'await standing();',
      'throw refused;',
      'await repository.ensureCollection();',
      'await materialRequestsReady();',
      'await warehouseToFileOn(String(before.warehouseId))',
      'administrationPeopleService.nameOfKeeper(',
      'await recipientCopied(person)',
      "documentNumberAt('stockIssue', new Date())",
      'await ensureSeriesCounter(series);',
      'await stockReady();',
      'await ensureStockRows(',
      "await runAdministrationHook('stockIssue.post.beforeWrite');",
    ]);
  });

  it('moves the issue, then its request, then the stock, each on the one session and at the one instant', () => {
    inOrder(inside, [
      'const at = new Date();',
      'await nextNumber(series.key, session)',
      'await repository.moveStatus(',
      '...recipient,',
      'if (posted === null) throw await this.moveMiss(id, POSTING_CONTENT_EDITABLE, scope);',
      'await issueMaterialRequestLines(',
      'if (issued === null) {',
      'await this.refusalOf(posted, session)',
      'new InternalError(',
      'await postStockLegs(',
    ]);
    expect(inside).toContain('postedAt: at,');
    expect(inside).toContain('{ userId: ctx.userId, at },');
    expect(inside).toContain('{ at, byUserId: by }, session)');
    expect(inside.match(/\bsession,?(?=\n|\))/g)?.length).toBeGreaterThanOrEqual(5);
    // Nobody hears of it before its commit, and no catch turns a refusal of the ledger into a posting.
    expect(inside).not.toMatch(/audit\w*\(|signal\w*\(|notify\w*\(|announce\w*\(|\bcatch\b/);
  });

  it('then tells it: its rows, the stock’s room, whoever asked, its request’s end, its own event, and last what ran down', () => {
    inOrder(committed, [
      'await auditStockIssuePosted(before, after, issued.request);',
      'await auditMaterialRequestIssued(issued, {',
      'signalStock(branchId)',
      'await notifyIssued(issued.request);',
      'if (issued.closed) await announceMaterialRequestClosed(issued.request);',
      'await announceStockIssuePosted(after);',
      'await announceItemsBelowMin(',
      'return after;',
    ]);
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
  });

  it('each act is loaded, and a status moved, from the set its act starts from', () => {
    const load = 'this.loadFor(CREATE, POSTING_CONTENT_EDITABLE, id, input, ctx)';
    expect(loadFor).toContain('if (!from[before.status]) throw invalidTransition(before.status);');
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
  });

  it('no filter spells a status: the repository names none, and each question asks its own set', () => {
    for (const status of ADMINISTRATION_POSTING_STATUSES) {
      expect(repository, status).not.toContain(`'${status}'`);
    }
    expect(body(repository, 'async namesWarehouse')).toContain(
      'status: { $in: statusesWhere(POSTING_HOLDS_WAREHOUSE) },',
    );
    // A request's page lists what stands on it; what holds its end back is a draft alone.
    expect(body(repository, 'async standingOn')).toContain(
      'this.refsOn(materialRequestId, POSTING_STANDS)',
    );
    expect(body(repository, 'async draftsOn')).toContain(
      'this.refsOn(materialRequestId, POSTING_CONTENT_EDITABLE, session)',
    );
    expect(body(repository, 'private async refsOn')).toContain(
      'status: { $in: statusesWhere(among) },',
    );
    // A draft's preview is no print of record.
    expect(body(repository, 'async recordPrint')).toContain(
      'status: { $in: statusesWhere(POSTING_IS_POSTED) },',
    );
  });
});

describe('what a request is told of its issues (P6 plan §4.1, §7.5)', () => {
  it('is asked of the whole company, the oldest first, on the session of the act that asks', () => {
    const refs = body(repository, 'private async refsOn');
    expect(refs).toContain('this.baseFilter(undefined, {');
    expect(refs).toContain('.sort({ createdAt: 1, _id: 1 })');
    expect(refs).toContain('.session(session ?? null)');
    expect(refs).not.toMatch(/recipientEmployeeId|notes|itemName/);
  });

  it('never what the store holds: that is read by the draft’s own record and by what it starts from', () => {
    expect(feature.filter((file) => read(file).includes('onHandOf('))).toEqual([
      `${FEATURE}stock-issue-issuable.ts`,
      SERVICE,
    ]);
    expect(method('recordOf')).toContain(
      'holds(CREATE) && reaches(CREATE) ? onHandOf(doc.warehouseId, itemIds) : null,',
    );
    inOrder(read(`${FEATURE}stock-issue-issuable.ts`), [
      'reaches(CREATE)',
      "new NotFoundError('material request not found')",
      'onHandOf(',
    ]);
  });
});

describe('what a return of it is told (P6 plan §4.1, §7.7)', () => {
  const returnable = read(`${FEATURE}stock-issue-returnable.ts`);

  it('finds the issue by one key’s own reach at a time, and judges it by the one rule, before it says a line', () => {
    inOrder(returnable, [
      'for (const key of [VIEW, RETURN]) {',
      'if (!hasPermission(ctx, key)) continue;',
      'stockIssueWithin(id, scopeSelector(ctx, key))',
      "new NotFoundError('stock issue not found')",
      'returningProblems(issue, [])',
      'returnableOf(issue)',
    ]);
    // What came back is this feature's to count, and the returns' never to work out again.
    expect(
      sources().filter((file) => /\bqty - returnedQty\b/.test(read(file)) && file !== RULES),
    ).toEqual([]);
  });

  it('is told nothing of the store: neither what it holds, nor whether it or an item has retired', () => {
    expect(returnable).not.toMatch(/onHandOf|isActive|isStockable|itemSnapsOf|warehouseToFileOn/);
  });

  it('a posted issue’s record asks the returns’ registry, and opens one by the returns’ own key over its branch', () => {
    inOrder(method('recordOf'), [
      'if (POSTING_IS_POSTED[doc.status]) {',
      'findsBranchOf(ctx, RETURN_VIEW)',
      'stockIssueReturnsOf(String(doc._id))',
      'returnOf(ref, opens(ref.branchId))',
    ]);
  });
});

describe('what a body cannot say', () => {
  it('the store, its branch and the department are the request’s', () => {
    const create = method('create');
    expect(create).toContain('const branchId = String(request.branchId);');
    expect(create).toContain('branchId: new Types.ObjectId(branchId),');
    expect(create).toContain('warehouseToFileOn(String(request.warehouseId))');
    expect(create).toContain('...requestFactsOf(request),');
    expect(service).not.toMatch(/input\.(branchId|warehouseId|department\w*)/);
    expect(service.match(/\brequestFactsOf\(/g)).toHaveLength(1);
  });

  it('a line is the request’s, its item and its unit, and never the item’s as it is now', () => {
    const rules = read(RULES);
    expect(rules).not.toMatch(/catalog\/items/);
    expect(service).not.toMatch(/\bunitId\b|itemName|isStockable/);
    // What the item is now is the record's alone, beside the line and never in it.
    expect(service.match(/\b(itemSnapsOf|unitsNowOf)\(/g)).toEqual(['itemSnapsOf(', 'unitsNowOf(']);
    expect(method('recordOf')).toContain('itemSnapsOf(itemIds.map(String)),');
  });

  it('an edit never changes the request, the store, its branch, the department or the number', () => {
    const update = method('update');
    expect(update).not.toMatch(
      /\b(materialRequestId|materialRequestNumber|warehouseId|branchId|department|number):|requestFactsOf/,
    );
    expect(update).not.toMatch(/set\.(materialRequest|warehouse|branch|department|number)/);
    // What it leaves out is kept: its lines are judged and written only when it sends them.
    expect(update.match(/\blines:|set\.lines\b/g)).toEqual(['lines:', 'set.lines']);
    expect(update).toContain('if (input.lines !== undefined) await judge(input.lines);');
    expect(update).toContain(
      'if (input.lines !== undefined) set.lines = linesFrom(request, input.lines, before.lines);',
    );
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

  it('an issue is found, reached, in its status and at its version, in that order', () => {
    inOrder(reached, [
      'repository.findById(id, scope)',
      'throw new NotFoundError(',
      'keyReachesBranch(ctx, key,',
    ]);
    inOrder(loadFor, [
      'await this.reached(key, id, ctx)',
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

  it('a create answers the request, the key’s reach, the top bar, whether it gives out, the recipient, then its lines', () => {
    inOrder(method('create'), [
      // Whoever holds the issues' key needs none of requests.
      'materialRequestForIssue(input.materialRequestId)',
      "new NotFoundError('material request not found')",
      'keyReachesBranch(ctx, CREATE, branchId)',
      "new NotFoundError('material request not found')",
      'narrowToBranch(',
      'issuingProblems(request, [])',
      'this.recipientNamed(input.recipientEmployeeId, ctx)',
      'issuingProblems(request, input.lines)',
      'warehouseToFileOn(',
      'repository.ensureCollection()',
      'repository.create(',
      'auditStockIssueCreated(',
    ]);
  });

  it('an edit reads its store and its request after its load, and judges in a create’s order', () => {
    inOrder(method('update'), [
      'await standing()',
      'warehouseToFileOn(String(before.warehouseId))',
      'materialRequestForIssue(String(before.materialRequestId))',
      'await judge([])',
      'this.recipientNamed(input.recipientEmployeeId, ctx, before)',
      'await judge(input.lines)',
      'linesFrom(',
      'repository.ensureCollection()',
      'repository.updateById(',
      'auditStockIssueEdited(',
    ]);
    // A draft that ended meanwhile says that, and not what its request then refuses.
    inOrder(method('update'), [
      'draftRefusal(issuingProblems(request, lines))',
      'if (refused === null) return;',
      'await standing();',
      'throw refused;',
    ]);
  });

  it('whoever is named is found, then reached, then asked whether they still work here', () => {
    inOrder(service.slice(service.indexOf('const recipientNow = ')), [
      'administrationPeopleService.find(employeeId)',
      "new NotFoundError('employee not found')",
      'personCopied(person)',
      'class AdministrationStockIssueService',
    ]);
    inOrder(body(service, 'private async recipientNamed'), [
      'await recipientNow(employeeId)',
      "administrationPeopleService.get(employeeId, peopleScopesOf(ctx, 'stockIssue'))",
      'refuseIf(recipientRefusal(person))',
      'recipientCopied(person)',
    ]);
    expect(service.match(/this\.recipientNamed\(/g)).toHaveLength(2);
    // A posting copies them once more, and asks no reach of whoever posts: a save had chosen them within its own.
    expect(service.match(/\brecipientNow\(/g)).toHaveLength(2);
    expect(method('post')).not.toContain('recipientNamed');
  });

  it('the request judges the lines of a posting as it stands, before its transaction and in it, by the one rule of a save', () => {
    inOrder(body(service, 'private async refusalOf'), [
      'materialRequestForIssue(String(materialRequestId), session)',
      "new NotFoundError('material request not found')",
      'postingRefusal(lines, issuingProblems(request, goingOut(lines)))',
    ]);
    expect(method('post').match(/this\.refusalOf\(/g)).toHaveLength(2);
  });

  it('a cancel asks nothing of its request, and is audited after its write', () => {
    const cancel = method('cancel');
    inOrder(cancel, [
      'this.loadFor(',
      'repository.ensureCollection()',
      'repository.moveStatus(',
      'this.moveMiss(',
      'auditStockIssueCancelled(',
    ]);
    expect(cancel).not.toMatch(/materialRequest|issuingProblems|warehouseToFileOn/);
  });

  it('a print answers whether there is a paper, then counts it, and composes it of what the count answered (P6 plan §8)', () => {
    const print = method('print');
    inOrder(print, [
      'this.reached(PRINT, id, ctx)',
      'if (kind === null) throw printRefusal();',
      "if (kind === 'preview') return stockIssuePaper(before, null);",
      'repository.ensureCollection()',
      "runAdministrationHook('stockIssue.print.beforeWrite')",
      'repository.recordPrint(id, new Date(), scope)',
      'auditStockIssuePrinted(printed)',
      'return stockIssuePaper(printed, printed.printCount);',
    ]);
    expect(service.match(/\brepository\.recordPrint\(/g)).toHaveLength(1);
    // Nothing is read but the issue, not what an item or a store is called today: those five are all it waits
    // for. Its write raises no version, so it refuses nobody who has the record open, and it is nobody's edit.
    expect(print.match(/\bawait /g)).toHaveLength(5);
    expect(print).not.toMatch(/materialRequest|this\.loadFor|invalidTransition/);
    const count = body(repository, 'async recordPrint');
    expect(count).toContain('{ $inc: { printCount: 1 }, $set: { lastPrintedAt: at } },');
    expect(count).not.toMatch(/__v|updatedBy|session/);
  });
});
