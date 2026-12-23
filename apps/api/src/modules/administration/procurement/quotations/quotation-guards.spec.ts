// The quotation's source-scan guards (design §5.16 specs 8, 9, 10 and 13; P3 plan §12.1), in the
// shape of `rfq-guards.spec.ts`. Each holds a rule no type can: a status written from a second
// place, a write that skips its version, its status or its transaction, or a filter that spells
// statuses a guard set already names. The order of each act's checks is the RFQ feature's, which
// runs them, and so are the transactions: `rfq-guards.spec.ts` holds both.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ADMINISTRATION_QUOTATION_STATUSES } from '@ecms/contracts';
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
const FEATURE = 'procurement/quotations/';
const SERVICE = `${FEATURE}quotation.service.ts`;
const REPOSITORY = `${FEATURE}quotation.repository.ts`;
const service = read(SERVICE);
const repository = read(REPOSITORY);

/** One method of a source, from its signature to its closing brace. */
const method = (source: string, name: string): string => {
  const start = source.indexOf(`  async ${name}(`);
  expect(start, `${name} is in the source`).toBeGreaterThan(0);
  return source.slice(start, source.indexOf('\n  }\n', start));
};

describe('spec 9: one writer of a quotation’s status', () => {
  it('no file outside the feature reaches its repository, and only the index list its model', () => {
    expect(sources()).toContain(SERVICE);
    const outside = sources().filter((file) => !file.startsWith(FEATURE));
    expect(outside.filter((file) => read(file).includes('quotation.repository'))).toEqual([]);
    expect(outside.filter((file) => /\bAdministrationQuotationModel\b/.test(read(file)))).toEqual([
      'administration-indexes.ts',
    ]);
  });

  it('inside the feature every write is the service’s, and the repository has one of its own', () => {
    const calls =
      /\brepository\.(create|updateById|settle|softDeleteById|restoreById|createManyUnordered)\(/;
    const raw = /\.(findOneAndUpdate|updateOne|updateMany|bulkWrite)\(/g;
    const feature = sources().filter((file) => file.startsWith(FEATURE));
    expect(feature.filter((file) => calls.test(read(file)))).toEqual([SERVICE]);
    // `settle`, the one write of many rows: every offer still in hand when its RFQ ends.
    expect(feature.filter((file) => read(file).match(raw) !== null)).toEqual([REPOSITORY]);
    expect(repository.match(raw)).toEqual(['.updateMany(']);
    expect(service).not.toContain('AdministrationQuotationModel');
  });

  it('writes a status in four places: the recording, the withdrawal, the award and the cancel', () => {
    // An edit and a file's link set none, and nothing revives one. The award settles every offer in
    // hand in one of two ways (P3.6), and a cancel in the second of them.
    expect([...service.matchAll(/\bstatus: '(\w+)'/g)].map((m) => m[1])).toEqual([
      'received',
      'withdrawn',
      'selected',
      'notSelected',
      'notSelected',
    ]);
    expect(service).not.toMatch(/set\.status/);
    expect(repository).not.toMatch(/set\.status/);
  });

  it('nothing deletes a quotation: it is withdrawn, or settled', () => {
    for (const file of sources()) {
      expect(read(file), file).not.toMatch(/quotations\.(delete|remove)\w*\(/);
    }
    expect(service).not.toMatch(/deleteOne|deleteMany|softDelete/);
  });
});

describe('specs 8 and 13: a write’s statuses come from a guard set', () => {
  it('the condition is `QUOTATION_EDITABLE`, in every write’s filter, in its refusal and in the settlement', () => {
    expect(repository).toMatch(
      /writeConditions\(\)[^{]*\{\s*return \{ status: \{ \$in: statusesWhere\(QUOTATION_EDITABLE\) \} \};/,
    );
    expect(repository).toContain(
      'if (!QUOTATION_EDITABLE[current.status]) throw quotationInvalidTransition(current.status);',
    );
    expect(method(repository, 'settle')).toContain('...this.writeConditions(),');
  });

  it('no filter or index spells a status: neither the repository nor the model’s indexes name one', () => {
    const model = read(`${FEATURE}quotation.model.ts`);
    const indexes = model.slice(model.indexOf('quotationSchema.index('));
    expect(indexes.match(/statusesWhere\(QUOTATION_LIVE\)/g)).toHaveLength(2);
    for (const status of ADMINISTRATION_QUOTATION_STATUSES) {
      expect(repository, status).not.toContain(`'${status}'`);
      expect(indexes, status).not.toContain(`'${status}'`);
    }
  });
});

describe('spec 10: every write is version-checked, and joins the transaction its caller opened', () => {
  it('each `updateById` carries the version its caller judged, and the session', () => {
    const calls = service.split('repository.updateById(').slice(1);
    expect(calls).toHaveLength(3);
    for (const call of calls) {
      expect(call.slice(0, call.indexOf(');\n'))).toContain('version: before.__v, session');
    }
  });

  it('the create and the settlement join it as well', () => {
    expect(method(service, 'insert')).toContain('{ by, session },');
    // The settlement checks no version: no quotation changes but behind its RFQ, just written.
    const settle = method(repository, 'settle');
    expect(settle).toContain('.session(session)');
    expect(settle).toContain('{ session },');
    expect(settle).toContain('$inc: { __v: 1 }');
    // It counts instead: what it wrote is what it read, and every one it was asked for (P3.6).
    expect(settle).toContain(
      'if (matchedCount !== (ids ?? before).length) throw new StaleDocumentError();',
    );
  });

  it('the award settles its choices first, by their ids, then whatever is left (P3.6)', () => {
    const award = method(service, 'settleForAward');
    const chosen = 'repository.settle(rfqId, chosen, by, session, selectedIds);';
    expect(award.indexOf(chosen)).toBeGreaterThan(0);
    expect(award.indexOf('repository.settle(rfqId, others, by, session);')).toBeGreaterThan(
      award.indexOf(chosen),
    );
  });

  it('the session is never optional: a quotation is written inside its RFQ’s transaction, or not at all', () => {
    for (const write of [
      'insert',
      'edit',
      'linkFile',
      'withdraw',
      'settleForAward',
      'settleForCancel',
    ]) {
      expect(method(service, write), write).toContain('session: ClientSession,\n  )');
    }
    // It opens none of its own: that is the RFQ feature's, which writes the RFQ first.
    expect(service).not.toContain('unitOfWork');
  });
});

describe('a quotation’s figures are the server’s (P3 plan §6.2)', () => {
  it('a line’s total is counted where the lines are stored, and nowhere else', () => {
    expect(service.match(/lineTotalMinor:/g)).toHaveLength(1);
    expect(service).toContain(
      'lineTotalMinor: scaleMinorUnits(line.unitPriceMinor, line.offeredQty),',
    );
  });
});
