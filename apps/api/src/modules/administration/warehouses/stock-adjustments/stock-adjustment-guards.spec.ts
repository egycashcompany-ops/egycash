// The adjustment's source-scan guards (design §5.16 specs 8, 9, 10 and 13; P5 plan §12.1), in the shape
// of `purchase-order-guards.spec.ts`. Each holds a rule no type can: a status written from a second
// place, a write that skips its version or its draft condition, a filter that spells statuses a guard set
// already names, a store or a unit taken from an edit's body, or an act that answers in another order
// than P5 plan §4.2's.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES } from '@ecms/contracts';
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
const FEATURE = 'warehouses/stock-adjustments/';
const SERVICE = `${FEATURE}stock-adjustment.service.ts`;
const FILES = `${FEATURE}stock-adjustment-files.ts`;
const REPOSITORY = `${FEATURE}stock-adjustment.repository.ts`;
const service = read(SERVICE);
const repository = read(REPOSITORY);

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

describe('spec 9: one writer of an adjustment’s status', () => {
  it('no file outside the feature reaches its repository, and only the index list its model', () => {
    expect(sources()).toContain(SERVICE);
    const outside = sources().filter((file) => !file.startsWith(FEATURE));
    expect(outside.filter((file) => read(file).includes('stock-adjustment.repository'))).toEqual(
      [],
    );
    expect(
      outside.filter((file) => /\bAdministrationStockAdjustmentModel\b/.test(read(file))),
    ).toEqual(['administration-indexes.ts']);
  });

  it('inside the feature every write is the service’s but the evidence’s links, and none is raw', () => {
    const calls =
      /\brepository\.(create|updateById|moveStatus|appendDecision|archiveRound|softDeleteById|restoreById|createManyUnordered)\(/;
    const links = /\brepository\.(pushAttachment|pullAttachment)\(/;
    const raw = /\.(findOneAndUpdate|updateOne|updateMany|bulkWrite)\(/g;
    const feature = sources().filter((file) => file.startsWith(FEATURE));
    expect(feature.filter((file) => calls.test(read(file)))).toEqual([SERVICE]);
    expect(feature.filter((file) => links.test(read(file)))).toEqual([FILES]);
    expect(feature.filter((file) => read(file).match(raw) !== null)).toEqual([REPOSITORY]);
    // A status moves by the first; a link is added or taken off by the second.
    expect(repository.match(raw)).toEqual(['.findOneAndUpdate(', '.findOneAndUpdate(']);
    expect(service).not.toContain('AdministrationStockAdjustmentModel');
    // An adjustment is never deleted: it ends in a status.
    expect(service).not.toMatch(/softDelete|restoreById/);
  });

  it('writes a status where an act of the table does: a create and a cancel', () => {
    const written = (act: string) =>
      [...method(act).matchAll(/\bstatus: '(\w+)'/g)].map((m) => m[1]);
    expect([...service.matchAll(/\bstatus: '(\w+)'/g)]).toHaveLength(2);
    expect(written('create')).toEqual(['draft']);
    expect(written('cancel')).toEqual(['cancelled']);
    expect(service).not.toMatch(/set\.status/);
    expect(repository).not.toMatch(/set\.status/);
  });

  it('moves no stock from a draft: what it asks of the ledger is what is on hand', () => {
    expect(service).toContain("import { onHandOf } from '../stock/index';");
    const feature = sources().filter((file) => file.startsWith(FEATURE));
    expect(feature.filter((file) => /postStockLegs|ensureStockRows/.test(read(file)))).toEqual([]);
  });
});

describe('specs 8 and 13: a write’s statuses come from a guard set', () => {
  it('the draft condition is `ADJ_CONTENT_EDITABLE`, in every write’s filter and in its refusal', () => {
    expect(repository).toMatch(
      /writeConditions\(\)[^{]*\{\s*return \{ status: \{ \$in: statusesWhere\(ADJ_CONTENT_EDITABLE\) \} \};/,
    );
    expect(repository).toContain(
      'if (!ADJ_CONTENT_EDITABLE[current.status]) throw invalidTransition(current.status);',
    );
    expect(body(repository, 'private async linkWrite')).toContain('...this.writeConditions(),');
    // The list's bound rides in the write that links (design §11.4).
    expect(body(repository, 'async pushAttachment')).toContain(
      '{ [LAST_SLOT]: { $exists: false } },',
    );
  });

  it('each act is loaded, and a status moved, from the set its act starts from', () => {
    expect(method('loadFor')).toContain(
      'if (!from[before.status]) throw invalidTransition(before.status);',
    );
    for (const [act, set] of [
      ['update', 'ADJ_CONTENT_EDITABLE'],
      ['cancel', 'ADJ_CANCELLABLE'],
    ] as const) {
      expect(method(act), act).toContain(
        `const { before, scope } = await this.loadFor(CREATE, ${set}, id, input, ctx);`,
      );
    }
    expect(method('cancel')).toContain('{ version: input.version, from: ADJ_CANCELLABLE },');
    expect(method('cancel')).toContain(
      'if (after === null) throw await this.moveMiss(id, ADJ_CANCELLABLE, scope);',
    );
    const move = body(repository, 'async moveStatus');
    expect(move).toContain('status: { $in: statusesWhere(read.from) },');
    expect(repository).toContain(
      'protected readonly awaitingDecision = statusesWhere(ADJ_APPROVAL_PENDING);',
    );
  });

  it('no filter spells a status: the repository names none, and a store’s question its own set', () => {
    for (const status of ADMINISTRATION_STOCK_ADJUSTMENT_STATUSES) {
      expect(repository, status).not.toContain(`'${status}'`);
    }
    expect(body(repository, 'async namesWarehouse')).toContain(
      'status: { $in: statusesWhere(ADJ_CANCELLABLE) },',
    );
  });
});

describe('what a body cannot say', () => {
  it('the branch and the department are the store’s, and the unit the item’s own (OD-07)', () => {
    const create = method('create');
    expect(create).toContain('const branchId = String(store.branchId);');
    expect(create).toContain('departmentId: store.departmentId,');
    expect(service).toContain('unitId: item.unitId,');
    expect(service).not.toMatch(/input\.(branchId|departmentId)|line\.unitId/);
  });

  it('an edit never changes the store, its branch, its department or the number', () => {
    expect(method('update')).not.toMatch(/\b(warehouseId|branchId|departmentId|number):/);
  });
});

describe('spec 10: every write is version-checked, and answers in one order (P5 plan §4.2)', () => {
  it('every write carries the body’s version and the act’s own scope', () => {
    const updates = service.split('repository.updateById(').slice(1);
    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatch(
      /^id, set, \{\s*by: ctx\.userId,\s*version: input\.version,\s*scope,/,
    );
    const moves = [...service.matchAll(/repository\.moveStatus\(([\s\S]*?)\n {4}\);/g)];
    expect(moves).toHaveLength(1);
    for (const [, sent] of moves) {
      expect(sent).toMatch(/^\s*id,\s*\{ version: input\.version[\s\S]*ctx\.userId,\s*scope,$/);
    }
    expect(body(repository, 'async moveStatus')).toContain('__v: read.version,');
    expect(body(repository, 'private async linkWrite')).toContain('__v: version,');
  });

  it('an adjustment is found, reached, in its status and at its version, in that order', () => {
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

  it('a create answers the store, the key’s reach, the top bar, the store’s state, then its lines, then writes', () => {
    inOrder(method('create'), [
      'warehouseToFileOn(input.warehouseId)',
      "new NotFoundError('warehouse not found')",
      'keyReachesBranch(ctx, CREATE, branchId)',
      'narrowToBranch(',
      'retiredStoreRefusal(store)',
      'this.linesFrom(',
      'repository.ensureCollection()',
      'repository.create(',
      'auditStockAdjustmentCreated(',
    ]);
  });

  it('an edit answers its rules after its load, and is audited after its write', () => {
    inOrder(method('update'), [
      'this.loadFor(',
      'warehouseToFileOn(',
      'retiredStoreRefusal(store)',
      'this.linesFrom(',
      'repository.ensureCollection()',
      'repository.updateById(',
      'auditStockAdjustmentEdited(',
    ]);
  });

  it('a line names an item that exists before the lines are judged together', () => {
    inOrder(body(service, 'private async linesFrom'), [
      'itemSnapsOf(',
      'item not found',
      'draftRefusal(',
    ]);
  });

  it('a cancel asks its reason after its load, and is audited after its write', () => {
    inOrder(method('cancel'), [
      'this.loadFor(',
      'cancelReasonRefusal(before, input.reason)',
      'repository.ensureCollection()',
      "runAdministrationHook('stockAdjustment.cancel.beforeWrite')",
      'repository.moveStatus(',
      'this.moveMiss(',
      'auditStockAdjustmentCancelled(',
    ]);
  });
});
