// The RFQ's source-scan guards (design §5.16 specs 8, 9, 10 and 13; P3 plan §12.1), in the shape of
// `purchase-request-guards.spec.ts`. Each holds a rule no type can: a status written from a second
// place, a write that skips its version or its draft condition, a filter that spells statuses a
// guard set already names, or an act that answers in another order than its table's. P3.3 adds the
// issue's transaction and its order; P3.4 the write of the version alone.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ADMINISTRATION_RFQ_STATUSES } from '@ecms/contracts';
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
const FEATURE = 'procurement/rfqs/';
const SERVICE = `${FEATURE}rfq.service.ts`;
const REPOSITORY = `${FEATURE}rfq.repository.ts`;
const service = read(SERVICE);

/** The text of one method of the service, from its signature to its closing brace. */
const method = (signature: string): string => {
  const start = service.indexOf(`  async ${signature}(`);
  expect(start, `${signature} is in the service`).toBeGreaterThan(0);
  return service.slice(start, service.indexOf('\n  }\n', start));
};
const loadDraft = service.slice(service.indexOf('  private async loadDraft('));

const inOrder = (body: string, steps: string[]): void => {
  const order = steps.map((step) => [step, body.indexOf(step)] as const);
  for (const [step, at] of order) expect(at, step).toBeGreaterThan(0);
  expect(order.map(([, at]) => at)).toEqual(
    [...order.map(([, at]) => at)].sort((left, right) => left - right),
  );
};

describe('spec 9: one writer of an RFQ’s status', () => {
  it('no file outside the feature reaches its repository, and only the index list its model', () => {
    expect(sources()).toContain(SERVICE);
    const outside = sources().filter((file) => !file.startsWith(FEATURE));
    expect(outside.filter((file) => read(file).includes('rfq.repository'))).toEqual([]);
    expect(outside.filter((file) => /\bAdministrationRfqModel\b/.test(read(file)))).toEqual([
      'administration-indexes.ts',
    ]);
  });

  it('inside the feature every write is the service’s, and the repository writes nothing itself', () => {
    const writes =
      /\brepository\.(create|updateById|softDeleteById|restoreById|createManyUnordered)\(|\.(findOneAndUpdate|updateOne|updateMany|bulkWrite)\(/;
    expect(
      sources()
        .filter((file) => file.startsWith(FEATURE))
        .filter((file) => writes.test(read(file))),
    ).toEqual([SERVICE]);
    expect(service).not.toMatch(/\.(findOneAndUpdate|updateOne|updateMany|bulkWrite)\(/);
    expect(service).not.toContain('AdministrationRfqModel');
  });

  it('writes a status in two places: the draft a create makes, and the cancel of one', () => {
    // `status: 'draft'` and `status: 'cancelled'`; an edit sets none, and nothing un-cancels.
    expect([...service.matchAll(/\bstatus: '(\w+)'/g)].map((m) => m[1])).toEqual([
      'draft',
      'cancelled',
    ]);
    expect(service).not.toMatch(/set\.status/);
  });
});

describe('specs 8 and 13: a write’s statuses come from a guard set', () => {
  const repository = read(REPOSITORY);

  it('the draft condition is `RFQ_CONTENT_EDITABLE`, in every write’s filter and in its refusal', () => {
    expect(repository).toMatch(
      /writeConditions\(\)[^{]*\{\s*return \{ status: \{ \$in: statusesWhere\(RFQ_CONTENT_EDITABLE\) \} \};/,
    );
    expect(repository).toContain(
      'if (!RFQ_CONTENT_EDITABLE[current.status]) throw invalidTransition(current.status);',
    );
    expect(loadDraft).toContain(
      'if (!RFQ_CONTENT_EDITABLE[before.status]) throw invalidTransition(before.status);',
    );
  });

  it('no filter spells a status: the repository names none', () => {
    for (const status of ADMINISTRATION_RFQ_STATUSES) {
      expect(repository, status).not.toContain(`'${status}'`);
    }
    expect(repository).toContain('status: { $in: statusesWhere(RFQ_CITES_LINES) }');
  });
});

describe('spec 10: every write is version-checked', () => {
  it('each `updateById` carries the body’s version — the edit’s and a draft’s cancel', () => {
    const calls = service.split('repository.updateById(').slice(1);
    expect(calls).toHaveLength(2);
    for (const call of calls) {
      expect(call.slice(0, call.indexOf(');'))).toMatch(/version: input\.version,\s*scope\b/);
    }
  });

  it('a draft is loaded, reached, in its status and at its version, in that order (P3 plan §4.2)', () => {
    inOrder(loadDraft, [
      'repository.findById(id, scope)',
      'throw new NotFoundError(',
      'keyReachesBranch(ctx, EDIT,',
      'RFQ_CONTENT_EDITABLE[before.status]',
      'assertCurrentVersion(before, version)',
    ]);
    for (const act of ['update', 'cancel']) {
      expect(method(act)).toContain(
        'const { before, scope } = await this.loadDraft(id, input.version, ctx);',
      );
    }
  });

  it('a create answers the creator’s place, the key’s reach, the top bar, then its lines, then writes', () => {
    inOrder(method('create'), [
      'creatorPlacement(ctx.userId)',
      'creatorRefusal(',
      'keyReachesBranch(ctx, CREATE, branchId)',
      'narrowToBranch(',
      'this.linesFrom(',
      'inactiveReferencesRefusal(',
      'repository.ensureCollection()',
      'repository.create(',
      'auditRfqCreated(',
    ]);
  });

  it('an edit answers its rules after its load, and is audited after its write', () => {
    inOrder(method('update'), [
      'this.loadDraft(',
      'this.linesFrom(',
      'this.suppliersFrom(',
      'inactiveReferencesRefusal(',
      'repository.ensureCollection()',
      'repository.updateById(',
      'auditRfqEdited(',
    ]);
  });
});
