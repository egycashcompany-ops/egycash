// The stock issue's source-scan guards (design §5.16 specs 8, 9, 10 and 13; P6 plan §12.1), in the shape of
// `supplier-return-guards.spec.ts`. Each holds a rule no type can: a status written from a second place, a
// write that skips its version or its draft condition, a filter that spells statuses a guard set already
// names, a request, a store or a department that an edit changes, lines that an act stores without asking
// the request first, an act that answers in another order than P6 plan §4.2's, a draft that moves stock or a
// request, or tells anybody, or what the store holds told to a reader who asked about a request. How the
// service answers is `stock-issue.service.spec.ts`'s.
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
const loadFor = body(service, 'private async loadFor');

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

  it('inside the feature every write is the service’s, and none is raw', () => {
    const calls =
      /\brepository\.(create|updateById|moveStatus|softDeleteById|restoreById|createManyUnordered)\(/;
    const raw = /\.(findOneAndUpdate|updateOne|updateMany|bulkWrite)\(/g;
    expect(feature.filter((file) => calls.test(read(file)))).toEqual([SERVICE]);
    expect(feature.filter((file) => read(file).match(raw) !== null)).toEqual([REPOSITORY]);
    // Its own status moves by the first; what the stock returns bring back of its lines by the second.
    expect(repository.match(raw)).toEqual(['.findOneAndUpdate(', '.findOneAndUpdate(']);
    expect(service).not.toContain('AdministrationStockIssueModel');
    // An issue is never deleted: it ends in a status.
    expect(service).not.toMatch(/softDelete|restoreById/);
  });

  it('writes a status where an act of the table does, each once, and posts nothing yet (P6.5)', () => {
    const written = (text: string) => [...text.matchAll(/\bstatus: '(\w+)'/g)].map((m) => m[1]);
    expect(written(service)).toHaveLength(2);
    expect(written(method('create'))).toEqual(['draft']);
    expect(written(method('cancel'))).toEqual(['cancelled']);
    expect(service).not.toMatch(/set\.status/);
    expect(repository).not.toMatch(/set\.status/);
  });
});

describe('a draft moves nothing and tells nobody (P6 plan §7.3)', () => {
  it('writes no movement and no request, opens no transaction, and is no event and no notice', () => {
    for (const file of feature) {
      expect(read(file), file).not.toMatch(
        /postStockLegs|ensureStockRows|issueMaterialRequestLines|issuedQty|unitOfWork|runAdministrationHook/,
      );
      expect(read(file), file).not.toMatch(
        /kernel\/event-bus|platform\/notifications|\bemit\(|\bannounce\w*\(|\bnotify\w*\(/,
      );
    }
    // Its number is the posting's to take: here its counter is only made ready.
    expect(service).not.toMatch(/nextNumber|businessDate:|postedAt:|keeperName:/);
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
    expect(method('cancel')).toContain(`const { before, scope } = await ${load};`);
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
    const moves = [...service.matchAll(/repository\.moveStatus\(([\s\S]*?)\n {4,6}\);/g)];
    expect(moves).toHaveLength(1);
    expect(moves[0]?.[1]).toMatch(
      /^\s*id,\s*\{ version: input\.version[\s\S]*ctx\.userId,\s*scope,$/,
    );
    expect(body(repository, 'async moveStatus')).toContain('__v: read.version,');
  });

  it('an issue is found, reached, in its status and at its version, in that order', () => {
    inOrder(loadFor, [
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
    inOrder(body(service, 'private async recipientNamed'), [
      'administrationPeopleService.find(employeeId)',
      "new NotFoundError('employee not found')",
      "administrationPeopleService.get(employeeId, peopleScopesOf(ctx, 'stockIssue'))",
      'refuseIf(recipientRefusal(person))',
      'personCopied(person)',
    ]);
    expect(service.match(/this\.recipientNamed\(/g)).toHaveLength(2);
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
});
