// The order's source-scan guards (design §5.16 specs 8, 9, 10 and 13; P4 plan §12.1), in the shape of
// `rfq-guards.spec.ts`. Each holds a rule no type can: a status written from a second place, a write
// that skips its version or its draft condition, a filter that spells statuses a guard set already
// names, a price or a supplier taken from the body, or an act that answers in another order than
// P4 plan §4.2's.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ADMINISTRATION_PURCHASE_ORDER_STATUSES } from '@ecms/contracts';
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
const FEATURE = 'procurement/purchase-orders/';
const SERVICE = `${FEATURE}purchase-order.service.ts`;
const REPOSITORY = `${FEATURE}purchase-order.repository.ts`;
const service = read(SERVICE);
const repository = read(REPOSITORY);

/** The text of one method of the service, from its signature to its closing brace. */
const method = (signature: string): string => {
  const start = service.indexOf(`  async ${signature}(`);
  expect(start, `${signature} is in the service`).toBeGreaterThan(0);
  return service.slice(start, service.indexOf('\n  }\n', start));
};
const helper = (name: string): string => {
  const start = service.indexOf(`  private async ${name}(`);
  expect(start, `${name} is in the service`).toBeGreaterThan(0);
  return service.slice(start, service.indexOf('\n  }\n', start));
};

const inOrder = (body: string, steps: string[]): void => {
  const order = steps.map((step) => [step, body.indexOf(step)] as const);
  for (const [step, at] of order) expect(at, step).toBeGreaterThan(0);
  expect(order.map(([, at]) => at)).toEqual(
    [...order.map(([, at]) => at)].sort((left, right) => left - right),
  );
};

describe('spec 9: one writer of an order’s status', () => {
  it('no file outside the feature reaches its repository, and only the index list its model', () => {
    expect(sources()).toContain(SERVICE);
    const outside = sources().filter((file) => !file.startsWith(FEATURE));
    expect(outside.filter((file) => read(file).includes('purchase-order.repository'))).toEqual([]);
    expect(
      outside.filter((file) => /\bAdministrationPurchaseOrderModel\b/.test(read(file))),
    ).toEqual(['administration-indexes.ts']);
  });

  it('inside the feature every write is the service’s, and the repository has one of its own', () => {
    const calls =
      /\brepository\.(create|updateById|moveStatus|softDeleteById|restoreById|createManyUnordered)\(/;
    const raw = /\.(findOneAndUpdate|updateOne|updateMany|bulkWrite)\(/g;
    const feature = sources().filter((file) => file.startsWith(FEATURE));
    expect(feature.filter((file) => calls.test(read(file)))).toEqual([SERVICE]);
    expect(feature.filter((file) => read(file).match(raw) !== null)).toEqual([REPOSITORY]);
    expect(repository.match(raw)).toEqual(['.findOneAndUpdate(']);
    expect(service).not.toContain('AdministrationPurchaseOrderModel');
    // An order is never deleted: it ends in a status.
    expect(service).not.toMatch(/softDelete|restoreById/);
  });

  it('writes a status in two places so far: a create’s draft and the cancel', () => {
    expect([...service.matchAll(/\bstatus: '(\w+)'/g)].map((m) => m[1])).toEqual([
      'draft',
      'cancelled',
    ]);
    expect(service).not.toMatch(/set\.status/);
    expect(repository).not.toMatch(/set\.status/);
  });
});

describe('specs 8 and 13: a write’s statuses come from a guard set', () => {
  it('the draft condition is `PO_CONTENT_EDITABLE`, in every write’s filter and in its refusal', () => {
    expect(repository).toMatch(
      /writeConditions\(\)[^{]*\{\s*return \{ status: \{ \$in: statusesWhere\(PO_CONTENT_EDITABLE\) \} \};/,
    );
    expect(repository).toContain(
      'if (!PO_CONTENT_EDITABLE[current.status]) throw invalidTransition(current.status);',
    );
  });

  it('each act is loaded, and a status moved, from the set its act starts from', () => {
    expect(helper('loadFor')).toContain(
      'if (!from[before.status]) throw invalidTransition(before.status);',
    );
    expect(repository).toContain('status: { $in: statusesWhere(read.from) },');
    for (const [act, key] of [
      ['update', 'EDIT'],
      ['cancel', 'CLOSE'],
    ] as const) {
      expect(method(act), act).toContain(
        `const { before, scope } = await this.loadFor(${key}, PO_CONTENT_EDITABLE, id, input, ctx);`,
      );
    }
    expect(method('cancel')).toContain('{ version: input.version, from: PO_CONTENT_EDITABLE },');
    expect(method('cancel')).toContain(
      'if (after === null) throw await this.moveMiss(id, PO_CONTENT_EDITABLE, scope);',
    );
  });

  it('no filter spells a status: the repository names none, and each question its own set', () => {
    for (const status of ADMINISTRATION_PURCHASE_ORDER_STATUSES) {
      expect(repository, status).not.toContain(`'${status}'`);
    }
    for (const [question, set] of [
      ['namesItem', 'PO_LOCKS_ITEM_UNIT'],
      ['namesWarehouse', 'PO_HOLDS_WAREHOUSE'],
    ] as const) {
      const body = repository.slice(repository.indexOf(`  async ${question}(`));
      expect(body.slice(0, body.indexOf('\n  }\n')), question).toContain(
        `status: { $in: statusesWhere(${set}) },`,
      );
    }
  });
});

describe('what an order takes from the award, and not from the body (OD-27 A)', () => {
  it('the supplier, the item, the unit and the price are the winning offer’s', () => {
    const create = method('create');
    expect(create).toContain('supplierId: quotation.supplierId,');
    expect(create).toContain('awardedByUserId: award.awardedByUserId,');
    const lines = helper('linesFrom');
    for (const field of ['itemId', 'unitId', 'unitPriceMinor', 'quotationLineId', 'rfqLineId']) {
      expect(lines, field).toContain(`${field}: won.${field},`);
    }
    // Its quantity is its sources’, never a figure of its own.
    expect(lines).toContain('qty: sources.reduce((sum, source) => sum + source.qty, 0),');
  });

  it('a draft’s editor is shown its own quotation, and never another supplier’s prices (OD-73 A)', () => {
    expect(method('awardToOrder')).toContain(
      'draft === null ? whole : { ...whole, quotations: ownQuotation(whole, draft.quotationId) };',
    );
  });

  it('an edit changes neither the award, nor the supplier it names, nor the branch', () => {
    const update = method('update');
    expect(update).not.toMatch(/\b(rfqId|quotationId|supplierId|branchId|departmentId):/);
    expect(update).toContain('branch: await branchSnap(String(before.branchId)),');
  });
});

describe('spec 10: every write is version-checked, and answers in one order (P4 plan §4.2)', () => {
  it('the edit and the cancel carry the body’s version and the act’s own scope', () => {
    const updates = service.split('repository.updateById(').slice(1);
    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatch(
      /^id, set, \{\s*by: ctx\.userId,\s*version: input\.version,\s*scope,/,
    );
    const moves = service.split('repository.moveStatus(').slice(1);
    expect(moves).toHaveLength(1);
    expect(moves[0]?.slice(0, moves[0].indexOf(');'))).toMatch(
      /version: input\.version[\s\S]*ctx\.userId,\s*scope\b/,
    );
    const filter = /async moveStatus\([\s\S]*?this\.baseFilter\(scope, \{([\s\S]*?)\}\),\n/.exec(
      repository,
    )?.[1];
    expect(filter).toContain('__v: read.version,');
  });

  it('an order is loaded, reached, in its status and at its version, in that order', () => {
    inOrder(helper('loadFor'), [
      'repository.findById(id, scope)',
      'throw new NotFoundError(',
      'keyReachesBranch(ctx, key,',
      'from[before.status]',
      'assertCurrentVersion(before, version)',
    ]);
    // A moved status that matched nothing answers in the same order.
    inOrder(helper('moveMiss'), [
      'new NotFoundError(',
      'from[current.status]',
      'new StaleDocumentError()',
    ]);
  });

  it('a create answers the creator’s place, the key’s reach, the top bar, the award, then its lines and its money, then writes', () => {
    inOrder(method('create'), [
      'creatorPlacement(ctx.userId)',
      'creatorRefusal(',
      'keyReachesBranch(ctx, CREATE, branchId)',
      'narrowToBranch(',
      'awardOf(input.rfqId, ctx)',
      'notAwardedRefusal()',
      'notSelectedRefusal()',
      'this.linesFrom(',
      'inactiveReferencesRefusal(',
      'repository.ensureCollection()',
      'repository.create(',
      'auditPurchaseOrderCreated(',
    ]);
  });

  it('the lines sent and the charges beside them are judged in one answer, before what they name is read', () => {
    inOrder(helper('linesFrom'), [
      'draftOf(wanted, storedLineIds, charges)',
      'if (refusal !== null) throw refusal;',
      'itemSnapsOf(',
      'warehouseSnapsOf(',
    ]);
    // An edit that sends no line judges its charges alone, against the lines it keeps.
    expect(method('create')).not.toContain('moneyOf(');
    expect([...service.matchAll(/\bmoneyOf\(([^)]*)\)/g)].map(([, asked]) => asked)).toEqual([
      'before.lines, charges',
    ]);
  });

  it('an edit answers its rules after its load, and is audited after its write', () => {
    inOrder(method('update'), [
      'this.loadFor(',
      'this.offerBehind(before)',
      'moneyOf(',
      'this.linesFrom(',
      'inactiveReferencesRefusal(',
      'repository.ensureCollection()',
      'repository.updateById(',
      'auditPurchaseOrderEdited(',
    ]);
  });

  it('a cancel asks its reason after the load, writes the order once, and is audited after', () => {
    inOrder(method('cancel'), [
      'this.loadFor(',
      'cancelReasonRefusal(',
      'repository.ensureCollection()',
      "runAdministrationHook('purchaseOrder.cancel.beforeWrite')",
      'repository.moveStatus(',
      'this.moveMiss(',
      'auditPurchaseOrderCancelled(',
    ]);
  });

  it('a draft holds nothing: no act of it opens a transaction, nor touches a request or an RFQ', () => {
    expect(service).not.toMatch(/unitOfWork\(|touchAwarded|claimOrdered|giveBack/);
  });
});
