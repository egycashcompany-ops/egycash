// The stock return's source-scan guards (design §5.16 specs 8, 9, 10 and 13; P6 plan §12.1), in the shape of
// `stock-issue-guards.spec.ts`. Each holds a rule no type can: a status written from a second place, a write
// that skips its version or its draft condition, a filter that spells statuses a guard set already names, an
// issue, a store or a department that an edit changes, lines that an act stores without asking the issue
// first, an act that answers in another order than P6 plan §4.2's, or a draft that moves stock, an issue or a
// request, or tells anybody. How the service answers is `stock-return.service.spec.ts`'s.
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
    const links = /\brepository\.(pushAttachment|pullAttachment)\(/;
    const raw = /\.(findOneAndUpdate|updateOne|updateMany|bulkWrite)\(/g;
    expect(feature.filter((file) => calls.test(read(file)))).toEqual([SERVICE]);
    expect(feature.filter((file) => links.test(read(file)))).toEqual([FILES]);
    expect(feature.filter((file) => read(file).match(raw) !== null)).toEqual([REPOSITORY]);
    // A status moves by the one; a draft's files are added or taken off by the shared link write.
    expect(repository.match(raw)).toEqual(['.findOneAndUpdate(']);
    expect(repository.match(/\bwriteLink\(/g)).toHaveLength(1);
    expect(service).not.toContain('AdministrationStockReturnModel');
    // A return is never deleted: it ends in a status.
    expect(service).not.toMatch(/softDelete|restoreById/);
  });

  it('writes a status where an act of the table does, each once, and posts nothing yet (P6.4b)', () => {
    const written = (text: string) => [...text.matchAll(/\bstatus: '(\w+)'/g)].map((m) => m[1]);
    expect(written(service)).toHaveLength(2);
    expect(written(method('create'))).toEqual(['draft']);
    expect(written(method('cancel'))).toEqual(['cancelled']);
    expect(service).not.toMatch(/set\.status/);
    expect(repository).not.toMatch(/set\.status/);
  });
});

describe('a draft moves nothing and tells nobody (P6 plan §7.7)', () => {
  it('writes no movement, no issue and no request, opens no transaction, and is no event and no notice', () => {
    for (const file of feature) {
      expect(read(file), file).not.toMatch(
        /postStockLegs|ensureStockRows|takeBackIssued|returnedQty|unitOfWork|runAdministrationHook/,
      );
      expect(read(file), file).not.toMatch(
        /kernel\/event-bus|platform\/notifications|\bemit\(|\bannounce\w*\(|\bnotify\w*\(/,
      );
      // Nor does it signal another document: nothing of its issue has changed.
      expect(read(file), file).not.toMatch(/signalStockIssue|signalMaterialRequest/);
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
    const moves = [...service.matchAll(/repository\.moveStatus\(([\s\S]*?)\n {4,6}\);/g)];
    expect(moves).toHaveLength(1);
    expect(moves[0]?.[1]).toMatch(
      /^\s*id,\s*\{ version: input\.version[\s\S]*ctx\.userId,\s*scope,$/,
    );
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
    const named = body(service, 'private async returnerNamed');
    inOrder(named, [
      'administrationPeopleService.find(employeeId)',
      "new NotFoundError('employee not found')",
      'recipientEmployeeId.equals(returnedByEmployeeId)',
      'if (!isKnown) {',
      "administrationPeopleService.get(employeeId, peopleScopesOf(ctx, 'stockReturn'))",
      'personCopied(person)',
    ]);
    expect(named).not.toMatch(/exited|\.status\b|refuseIf/);
    expect(service.match(/this\.returnerNamed\(/g)).toHaveLength(2);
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
