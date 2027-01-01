// The material request's source-scan guards (P6 plan §12.1), in the shape of the stock adjustment's. Each
// holds a rule no type can: a status written from a second place, a write that skips its version, its key's
// scope or its draft condition, a filter that spells statuses a guard set already names, a place or a unit
// taken from a body, or an act that answers in another order than the plan's §4.2.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ADMINISTRATION_MATERIAL_REQUEST_STATUSES } from '@ecms/contracts';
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
const FEATURE = 'warehouses/material-requests/';
const SERVICE = `${FEATURE}material-request.service.ts`;
const FILES = `${FEATURE}material-request-files.ts`;
const REPOSITORY = `${FEATURE}material-request.repository.ts`;
const STORES = `${FEATURE}material-request-warehouses.ts`;
const service = read(SERVICE);
const repository = read(REPOSITORY);
const stores = read(STORES);

/** The text of one method, from its signature to its closing brace. */
const body = (source: string, signature: string): string => {
  const start = source.indexOf(`  ${signature}(`);
  expect(start, signature).toBeGreaterThan(0);
  return source.slice(start, source.indexOf('\n  }\n', start));
};
const method = (name: string): string => body(service, `async ${name}`);
/** The text of one function of a file, from its name to its closing brace. */
const fn = (source: string, name: string): string => {
  const start = source.indexOf(`const ${name} = async (`);
  expect(start, name).toBeGreaterThan(0);
  return source.slice(start, source.indexOf('\n};\n', start));
};

const inOrder = (text: string, steps: string[]): void => {
  const order = steps.map((step) => [step, text.indexOf(step)] as const);
  for (const [step, at] of order) expect(at, step).toBeGreaterThan(0);
  expect(order.map(([, at]) => at)).toEqual(
    [...order.map(([, at]) => at)].sort((left, right) => left - right),
  );
};

describe('one writer of a request’s status (spec 9)', () => {
  it('no file outside the feature reaches its repository, and only the index list its model', () => {
    expect(sources()).toContain(SERVICE);
    const outside = sources().filter((file) => !file.startsWith(FEATURE));
    expect(outside.filter((file) => read(file).includes('material-request.repository'))).toEqual(
      [],
    );
    expect(
      outside.filter((file) => /\bAdministrationMaterialRequestModel\b/.test(read(file))),
    ).toEqual(['administration-indexes.ts']);
  });

  it('inside the feature every write is the service’s but the files’ links, and none is raw', () => {
    const calls =
      /\brepository\.(create|updateById|appendDecision|archiveRound|softDeleteById|restoreById|createManyUnordered)\(/;
    const links = /\brepository\.(pushAttachment|pullAttachment)\(/;
    const raw = /\.(findOneAndUpdate|updateOne|updateMany|bulkWrite)\(/;
    const feature = sources().filter((file) => file.startsWith(FEATURE));
    expect(feature.filter((file) => calls.test(read(file)))).toEqual([SERVICE]);
    expect(feature.filter((file) => links.test(read(file)))).toEqual([FILES]);
    expect(feature.filter((file) => raw.test(read(file)))).toEqual([]);
    for (const link of ['async pushAttachment', 'async pullAttachment']) {
      expect(body(repository, link), link).toContain('return writeLink(');
      expect(body(repository, link), link).toContain('this.draftAt(id, version, scope, {');
    }
    // A request is never deleted: it ends in a status.
    expect(service).not.toMatch(/softDelete|restoreById/);
  });

  it('writes a status where an act of the table does, each once', () => {
    const written = (text: string) => [...text.matchAll(/\bstatus: '(\w+)'/g)].map((m) => m[1]);
    expect(written(service)).toEqual(['draft', 'cancelled']);
    expect(written(method('create'))).toEqual(['draft']);
    expect(written(body(service, 'private async cancelDraft'))).toEqual(['cancelled']);
    // What the store gave out of it moves with the store's own act: a draft only starts at nothing.
    expect([...service.matchAll(/\bissueStatus: '(\w+)'/g)].map((m) => m[1])).toEqual([
      'notIssued',
    ]);
    for (const source of [service, repository]) {
      expect(source).not.toMatch(/set\.(status|issueStatus)/);
    }
  });
});

describe('a write’s statuses come from a guard set (specs 8 and 13)', () => {
  it('the draft condition is `MR_CONTENT_EDITABLE`, in every write’s filter and in its refusal', () => {
    expect(repository).toMatch(
      /writeConditions\(\)[^{]*\{\s*return \{ status: \{ \$in: statusesWhere\(MR_CONTENT_EDITABLE\) \} \};/,
    );
    expect(repository).toContain(
      'if (!MR_CONTENT_EDITABLE[current.status]) throw invalidTransition(current.status);',
    );
    // A file's link waits for the version, the draft, and the key's own scope; an added one for room too.
    const draftAt = body(repository, 'private draftAt');
    inOrder(draftAt, [
      'return this.baseFilter(scope, {',
      '__v: version,',
      '...this.writeConditions(),',
      '...condition,',
    ]);
    expect(body(repository, 'async pushAttachment')).toContain(
      '{ [LAST_ATTACHMENT_SLOT]: { $exists: false } }',
    );
  });

  it('no filter spells a status but the one a cancelled draft is told apart by', () => {
    const spelled = ADMINISTRATION_MATERIAL_REQUEST_STATUSES.filter((status) =>
      repository.includes(`'${status}'`),
    );
    expect(spelled).toEqual(['cancelled']);
    expect(body(repository, 'async namesItem')).toContain(
      "$nor: [{ status: 'cancelled', number: null }],",
    );
    expect(body(repository, 'async namesWarehouse')).toContain(
      'status: { $in: statusesWhere(MR_HOLDS_WAREHOUSE) },',
    );
    expect(repository).toContain(
      'protected readonly awaitingDecision = statusesWhere(MR_APPROVAL_PENDING);',
    );
  });
});

describe('what a body cannot say', () => {
  it('who asks, and where, are the caller’s own, and the unit the item’s or the line’s (OD-07)', () => {
    expect(service).not.toMatch(/input\.(branchId|departmentId|requester\w*|number|status)/);
    const create = method('create');
    expect(create).toContain('const { employee, copyId, branchId } = await filingPlaceOf(ctx);');
    expect(create).toContain('requesterUserId: new Types.ObjectId(ctx.userId),');
    expect(service.match(/itemCopyOf\([^)]*\)/g)).toEqual([
      'itemCopyOf(named, unitId, kept)',
      'itemCopyOf(named, line.unitId, line)',
    ]);
  });

  it('an edit may change the store for another of its branch, and never where the request was filed', () => {
    const update = method('update');
    expect(update).toContain('await storeToAsk(input.warehouseId ??');
    expect(update).not.toMatch(
      /\b(branchId|departmentId|requesterUserId|requesterEmployeeId|number):/,
    );
  });

  it('a line keeps its counters with its id: an edit sends neither', () => {
    expect(body(service, 'private async linesFrom')).toContain(
      'const { _id = new Types.ObjectId(), issuedQty = 0, cancelledQty = 0 } = kept ?? {};',
    );
    expect(service.match(/issuedQty|cancelledQty/g)).toHaveLength(4);
  });
});

describe('every write is version-checked, and answers in one order (spec 10; P6 plan §4.2)', () => {
  it('both writes carry the body’s version and the act’s own scope', () => {
    const updates = service.split('repository.updateById(').slice(1);
    expect(updates).toHaveLength(2);
    expect(updates[0]).toMatch(
      /^id, set, \{\s*by: ctx\.userId,\s*version: input\.version,\s*scope,/,
    );
    expect(updates[1]).toContain('{ by: ctx.userId, version, scope },');
  });

  it('a create answers where its caller works, then the store, then its lines, and then writes', () => {
    inOrder(method('create'), [
      'filingPlaceOf(ctx)',
      'storeToAsk(input.warehouseId, branchId)',
      'this.linesFrom(input.lines, [])',
      'repository.ensureCollection()',
      'repository.create(',
      'auditMaterialRequestCreated(',
    ]);
    inOrder(fn(stores, 'filingPlaceOf'), [
      'creatorPlacement(ctx.userId)',
      'requesterRefusal(',
      'keyCoversUnit(ctx, CREATE, branchId, copyId)',
      'narrowToBranch(',
    ]);
    inOrder(fn(stores, 'storeToAsk'), [
      "new NotFoundError('warehouse not found')",
      'otherBranchRefusal(store, branchId)',
      'retiredStoreRefusal(store, ',
    ]);
    // The box reads the same place, so it offers no store that the create would refuse.
    expect(fn(stores, 'requestableWarehouses')).toContain('(await filingPlaceOf(ctx)).branchId');
    // And of a draft, only what its holder may edit.
    expect(fn(stores, 'branchOfDraft')).toContain('findById(id, scopeSelector(ctx, EDIT))');
  });

  it('an edit answers reach, whose draft it is, its status, its version, then its rules, and then writes', () => {
    inOrder(method('update'), [
      'repository.findById(id, scope)',
      "new NotFoundError('material request not found')",
      'keyCoversUnit(ctx, EDIT,',
      'isRequester(before, ctx.userId)',
      'MR_CONTENT_EDITABLE[before.status]',
      'assertCurrentVersion(before, input.version)',
      'storeToAsk(',
      'this.linesFrom(',
      'repository.ensureCollection()',
      'repository.updateById(',
      'auditMaterialRequestEdited(',
    ]);
  });

  it('a cancel answers its load, the caller’s right and the status, its version, its rules, and then writes', () => {
    inOrder(method('cancel'), [
      'scopeSelector(ctx, VIEW)',
      'repository.findById(id, scope)',
      "new NotFoundError('material request not found')",
      'cancelAuthorityOf(',
      'cancelAuthorityRefusal(before.status, authority)',
      'assertCurrentVersion(before, input.version)',
      'cancelRuleRefusal(',
      'repository.ensureCollection()',
      "runAdministrationHook('materialRequest.cancel.beforeWrite')",
      'this.cancelDraft(',
      'auditMaterialRequestCancelled(',
    ]);
    // The key's own cover of the request's department, and not that it is held at all.
    expect(method('cancel')).toMatch(/coversCancel: keyCoversUnit\(\s*ctx,\s*CANCEL,/u);
    // A miss of the draft's write is read again in the cancel's words.
    inOrder(body(service, 'private async cancelDraft'), [
      'repository.updateById(',
      'instanceof AppError',
      'repository.findById(id, scope)',
      'new NotFoundError(',
      'MR_CANCELLABLE[current.status]',
      'new StaleDocumentError()',
      'invalidTransition(current.status)',
    ]);
  });

  it('a line names an item that exists before the lines are judged, and its retirement before its unit', () => {
    inOrder(body(service, 'private async linesFrom'), [
      'itemSnapsOf(',
      'item not found',
      'draftLinesRefusal(',
      'inactiveItemsRefusal(',
      'unitChangedRefusal(',
    ]);
  });
});
