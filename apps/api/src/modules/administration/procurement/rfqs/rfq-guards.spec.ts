// The RFQ's source-scan guards (design §5.16 specs 8, 9, 10 and 13; P3 plan §12.1), in the shape of
// `purchase-request-guards.spec.ts`. Each holds a rule no type can: a status written from a second
// place, a write that skips its version or its draft condition, a filter that spells statuses a
// guard set already names, or an act that answers in another order than its table's. P3.3 adds the
// issue's transaction — the number first, nothing announced inside it — and the conditional write
// that moves a status, the close's and every cancel's; P3.4 adds the write of the version alone.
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
const loadFor = service.slice(service.indexOf('  private async loadFor('));
const moveMiss = service.slice(service.indexOf('  private async moveMiss('));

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

  it('inside the feature every write is the service’s, and the repository has one of its own', () => {
    const calls =
      /\brepository\.(create|updateById|moveStatus|softDeleteById|restoreById|createManyUnordered)\(/;
    const raw = /\.(findOneAndUpdate|updateOne|updateMany|bulkWrite)\(/g;
    const feature = sources().filter((file) => file.startsWith(FEATURE));
    expect(feature.filter((file) => calls.test(read(file)))).toEqual([SERVICE]);
    // `moveStatus`, the one conditional write a versioned update cannot make (P3.3).
    expect(feature.filter((file) => read(file).match(raw) !== null)).toEqual([REPOSITORY]);
    expect(read(REPOSITORY).match(raw)).toHaveLength(1);
    expect(service).not.toContain('AdministrationRfqModel');
  });

  it('writes a status in four places: a create’s draft, the issue, the close and the cancel', () => {
    // An edit sets none, nothing un-cancels, and the award's is P3.6's.
    expect([...service.matchAll(/\bstatus: '(\w+)'/g)].map((m) => m[1])).toEqual([
      'draft',
      'issued',
      'evaluating',
      'cancelled',
    ]);
    expect(service).not.toMatch(/set\.status/);
    expect(read(REPOSITORY)).not.toMatch(/set\.status/);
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
  });

  it('each act is loaded, and a status moved, from the set its act starts from', () => {
    expect(loadFor).toContain('if (!from[before.status]) throw invalidTransition(before.status);');
    expect(repository).toContain('status: { $in: statusesWhere(read.from) }');
    for (const [act, key, set] of [
      ['update', 'EDIT', 'RFQ_CONTENT_EDITABLE'],
      ['issue', 'CREATE', 'RFQ_CONTENT_EDITABLE'],
      ['closeBidding', 'EDIT', 'RFQ_TAKES_QUOTATIONS'],
      ['cancel', 'EDIT', 'RFQ_CANCELLABLE'],
    ] as const) {
      const body = method(act);
      expect(body, act).toContain(
        `const { before, scope } = await this.loadFor(${key}, ${set}, id, input, ctx);`,
      );
      // The write and its miss name the set the load judged.
      if (body.includes('repository.moveStatus(')) {
        expect(body, act).toContain(`{ version: input.version, from: ${set} }`);
        expect(body, act).toContain(
          `if (after === null) throw await this.moveMiss(id, ${set}, scope);`,
        );
      }
    }
  });

  it('no filter spells a status: the repository names none', () => {
    for (const status of ADMINISTRATION_RFQ_STATUSES) {
      expect(repository, status).not.toContain(`'${status}'`);
    }
    expect(repository).toContain('status: { $in: statusesWhere(RFQ_CITES_LINES) }');
  });
});

describe('spec 10: every write is version-checked', () => {
  it('each `updateById` carries the body’s version — the edit’s and the issue’s', () => {
    const calls = service.split('repository.updateById(').slice(1);
    expect(calls).toHaveLength(2);
    for (const call of calls) {
      expect(call.slice(0, call.indexOf(');'))).toMatch(/version: input\.version,\s*scope\b/);
    }
  });

  it('each `moveStatus` carries it too, beside the scope and the statuses, in the filter of its one write', () => {
    const calls = service.split('repository.moveStatus(').slice(1);
    expect(calls).toHaveLength(2);
    for (const call of calls) {
      expect(call.slice(0, call.indexOf(');'))).toMatch(
        /version: input\.version[\s\S]*ctx\.userId,\s*scope\b/,
      );
    }
    // The scope is the act's own, so the write reaches no RFQ its load would not have.
    const filter = /async moveStatus\([\s\S]*?this\.baseFilter\(scope, \{([\s\S]*?)\}\),\n/.exec(
      read(REPOSITORY),
    )?.[1];
    expect(filter).toContain('__v: read.version,');
    expect(filter).toContain('status: { $in: statusesWhere(read.from) },');
  });

  it('an RFQ is loaded, reached, in its status and at its version, in that order (P3 plan §4.2)', () => {
    inOrder(loadFor, [
      'repository.findById(id, scope)',
      'throw new NotFoundError(',
      'keyReachesBranch(ctx, key,',
      'from[before.status]',
      'assertCurrentVersion(before, version)',
    ]);
    // A moved status that matched nothing answers in the same order.
    inOrder(moveMiss, ['new NotFoundError(', 'from[current.status]', 'new StaleDocumentError()']);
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
      'this.loadFor(',
      'this.linesFrom(',
      'this.suppliersFrom(',
      'inactiveReferencesRefusal(',
      'repository.ensureCollection()',
      'repository.updateById(',
      'auditRfqEdited(',
    ]);
  });

  it('an issue judges the draft, then its retired references, then numbers it, and tells after', () => {
    inOrder(method('issue'), [
      'this.loadFor(',
      'issueRefusal(',
      'signatoriesInForce()',
      'inactiveReferencesRefusal(',
      'repository.ensureCollection()',
      'ensureSeriesCounter(series)',
      'unitOfWork(',
      'auditRfqStatusChanged(',
      'announceRfqIssued(',
    ]);
    // One instant decides the response time, the stamp, the business date and the number's year.
    expect(method('issue').match(/new Date\(/g)).toHaveLength(1);
  });

  it('a close and a cancel answer their rule after the load, and write once', () => {
    inOrder(method('closeBidding'), [
      'this.loadFor(',
      'closeRefusal(',
      'repository.ensureCollection()',
      'repository.moveStatus(',
      'this.moveMiss(',
      'auditRfqStatusChanged(',
    ]);
    inOrder(method('cancel'), [
      'this.loadFor(',
      'cancelReasonRefusal(',
      'repository.ensureCollection()',
      'repository.moveStatus(',
      'this.moveMiss(',
      'auditRfqCancelled(',
      'announceRfqCancelled(',
    ]);
  });
});

describe('the issue’s transaction (design §5.1.3, T; P3 plan §4.2)', () => {
  const blocks = [...service.matchAll(/^( *).*\bunitOfWork\(/gm)].map((call) =>
    service.slice(call.index, service.indexOf(`\n${call[1] ?? ''}})`, call.index)),
  );

  it('is the feature’s one, takes the number first, and writes the draft on its session', () => {
    expect(blocks).toHaveLength(1);
    const [block = ''] = blocks;
    // The counter is the first write, so a lost race gives its number back (OD-57 A).
    inOrder(block, [
      'nextNumber(series.key, session)',
      'repository.updateById(',
      'scope, session }',
    ]);
  });

  it('tells nobody inside it: the callback may run more than once', () => {
    expect(blocks.join('')).not.toMatch(
      /audit[A-Za-z]*\(|notify[A-Za-z]*\(|announce[A-Za-z]*\(|\bemit\(/,
    );
  });
});

describe('a print writes nothing (OD-59 A)', () => {
  it('no write, no audit row, no event', () => {
    expect(method('print')).not.toMatch(
      /repository\.|audit[A-Za-z]*\(|announce[A-Za-z]*\(|unitOfWork\(/,
    );
  });
});
