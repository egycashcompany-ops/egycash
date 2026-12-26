// The RFQ's source-scan guards (design §5.16 specs 8, 9, 10 and 13; P3 plan §12.1), in the shape of
// `purchase-request-guards.spec.ts`. Each holds a rule no type can: a status written from a second
// place, a write that skips its version or its draft condition, a filter that spells statuses a
// guard set already names, or an act that answers in another order than its table's. P3.3 adds the
// issue's transaction — the number first, nothing announced inside it — and the conditional write
// that moves a status, the close's and every cancel's; P3.4 adds the write of the version alone,
// which opens every act on a quotation, and the transactions it opens: the acts' and the cancel's;
// P3.6 adds the award's, and the signed copy's link.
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
const FILES = `${FEATURE}rfq-files.ts`;
const service = read(SERVICE);
const files = read(FILES);

/** The text of one method of the service or the files, from its signature to its closing brace. */
const method = (signature: string, source = service): string => {
  const start = source.indexOf(`  async ${signature}(`);
  expect(start, `${signature} is in the source`).toBeGreaterThan(0);
  return source.slice(start, source.indexOf('\n  }\n', start));
};
/** An exported function of the files, from its name to its closing brace. */
const loader = (name: string): string => {
  const start = files.indexOf(`const ${name} = async (`);
  expect(start, `${name} is in the files`).toBeGreaterThan(0);
  return files.slice(start, files.indexOf('\n};\n', start));
};
/** Each transaction of a source, from its call to its closing brace. */
const transactions = (source: string): string[] =>
  [...source.matchAll(/^( *).*\bunitOfWork\(/gm)].map((call) =>
    source.slice(call.index, source.indexOf(`\n${call[1] ?? ''}})`, call.index)),
  );
/** What the RFQ gives the module's one flow of a signed paper (P3.6; shared since P4.1). */
const awardSheet = files.slice(
  files.indexOf('const awardSheet = new SignedPapers'),
  files.indexOf('\n});\n', files.indexOf('const awardSheet = new SignedPapers')),
);
/** An act of that flow, from its name to its closing brace. */
const signedPaper = (signature: string): string => {
  const flow = read('shared/signed-papers.ts');
  const start = flow.indexOf(`  ${signature}(`);
  expect(start, `${signature} is in the flow`).toBeGreaterThan(0);
  return flow.slice(start, flow.indexOf('\n  }\n', start));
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

  it('inside the feature every write of an RFQ’s facts is the service’s, and the repository has two of its own', () => {
    const calls =
      /\brepository\.(create|updateById|moveStatus|softDeleteById|restoreById|createManyUnordered)\(/;
    const raw = /\.(findOneAndUpdate|updateOne|updateMany|bulkWrite)\(/g;
    const feature = sources().filter((file) => file.startsWith(FEATURE));
    expect(feature.filter((file) => calls.test(read(file)))).toEqual([SERVICE]);
    // `moveStatus`, the one conditional write a versioned update cannot make (P3.3), and `touch`,
    // the version alone (P3.4), which a file's replacement makes too, and an order written from the
    // award (P4.4; P4 plan §7.8).
    expect(feature.filter((file) => read(file).includes('repository.touch(')).sort()).toEqual([
      `${FEATURE}rfq-award-reader.ts`,
      FILES,
      SERVICE,
    ]);
    // The signed copy's link (P3.6) is the files' own, by the conditional write of a moved status.
    expect(feature.filter((file) => read(file).includes('repository.linkSignedCopy('))).toEqual([
      FILES,
    ]);
    expect(read(REPOSITORY)).toContain(
      'return this.moveStatus(id, read, { awardSignedCopy }, by, scope);',
    );
    expect(feature.filter((file) => read(file).match(raw) !== null)).toEqual([REPOSITORY]);
    expect(read(REPOSITORY).match(raw)).toEqual(['.findOneAndUpdate(', '.updateOne(']);
    for (const source of [service, files]) expect(source).not.toContain('AdministrationRfqModel');
  });

  it('writes a status in five places: a create’s draft, the issue, the close, the award and the cancel', () => {
    // An edit sets none, and nothing un-cancels. The last here is a settled quotation's, as the
    // trail says it: its write is the quotations' own (P3.4), as the award's two are.
    expect([...service.matchAll(/\bstatus: '(\w+)'/g)].map((m) => m[1])).toEqual([
      'draft',
      'issued',
      'evaluating',
      'awarded',
      'cancelled',
      'notSelected',
    ]);
    expect(service).toMatch(
      /await auditQuotationStatusChanged\(quotation, \{\s*status: 'notSelected',/,
    );
    expect(files).not.toMatch(/\bstatus: '\w+'/);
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
      ['award', 'AWARD', 'RFQ_AWARDABLE'],
      ['cancel', 'EDIT', 'RFQ_CANCELLABLE'],
    ] as const) {
      const body = method(act);
      expect(body, act).toContain(
        `const { before, scope } = await this.loadFor(${key}, ${set}, id, input, ctx);`,
      );
      // The write and its miss name the set the load judged.
      if (body.includes('repository.moveStatus(')) {
        expect(body, act).toContain(`{ version: input.version, from: ${set} }`);
        expect(body, act).toMatch(
          new RegExp(
            `if \\((after|ended) === null\\) throw await this\\.moveMiss\\(id, ${set}, scope\\);`,
          ),
        );
      }
    }
  });

  it('each act on a quotation is judged, written and answered from one set of the RFQ’s statuses (P3.4)', () => {
    expect(loader('quotationToChange')).toContain(
      'if (!from[rfq.status]) throw invalidTransition(rfq.status);',
    );
    expect(loader('rfqTakingQuotations')).toContain(
      'if (!RFQ_TAKES_QUOTATIONS[target.rfq.status]) throw invalidTransition(target.rfq.status);',
    );
    const record = method('recordQuotation');
    expect(record).toContain('await rfqTakingQuotations(ctx, id);');
    expect(record).toContain('const from = statusesWhere(RFQ_TAKES_QUOTATIONS);');
    expect(record).toContain('throw await this.moveMiss(id, RFQ_TAKES_QUOTATIONS, scope);');
    for (const [act, set] of [
      ['updateQuotation', 'RFQ_TAKES_QUOTATIONS'],
      ['withdrawQuotation', 'RFQ_QUOTATION_WITHDRAWABLE'],
    ] as const) {
      const body = method(act);
      expect(body, act).toContain(`const from = ${set};`);
      expect(body, act).toContain('await quotationToChange(ctx, id, quotationId, input, from);');
      expect(body, act).toContain('repository.touch(id, statusesWhere(from), scope, session)');
      expect(body, act).toContain(
        'if (after === null) throw await this.moveMiss(id, from, scope);',
      );
    }
    // A replacement asks for the very status it was judged in: a healthy file is frozen by the close.
    expect(method('replace', files)).toContain(
      'repository.touch(id, [judged.rfq.status], judged.scope, session)',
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
  it('each `updateById` carries the body’s version — the edit’s and the issue’s', () => {
    const calls = service.split('repository.updateById(').slice(1);
    expect(calls).toHaveLength(2);
    for (const call of calls) {
      expect(call.slice(0, call.indexOf(');'))).toMatch(/version: input\.version,\s*scope\b/);
    }
  });

  it('each `moveStatus` carries it too, beside the scope and the statuses, in the filter of its one write', () => {
    const calls = service.split('repository.moveStatus(').slice(1);
    expect(calls).toHaveLength(3);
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

  it('the touch-write raises the version alone and asks for none: two suppliers’ offers may come in at once (P3.4)', () => {
    const repository = read(REPOSITORY);
    const touch = repository.slice(
      repository.indexOf('  async touch('),
      repository.indexOf('  async highestNumber('),
    );
    expect(touch).toContain(
      'this.baseFilter(scope, { _id: new Types.ObjectId(id), status: { $in: [...from] } }),',
    );
    expect(touch).toContain('{ $inc: { __v: 1 } },');
    expect(touch).not.toMatch(/\$set|__v: \w+\.|updatedBy/);
    // It joins the act's transaction, always: alone it would guard nothing.
    expect(touch).toContain('session: ClientSession,');
    expect(touch).toContain('{ session },');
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

  it('a close and a cancel answer their rule after the load, and write the RFQ once; a close tells after (P3.8)', () => {
    inOrder(method('closeBidding'), [
      'this.loadFor(',
      'closeRefusal(',
      'repository.ensureCollection()',
      "runAdministrationHook('rfq.closeBidding.beforeWrite')",
      'repository.moveStatus(',
      'this.moveMiss(',
      'auditRfqStatusChanged(',
      'notifyAwaitingAward(',
    ]);
    inOrder(method('cancel'), [
      'this.loadFor(',
      'cancelReasonRefusal(',
      'repository.ensureCollection()',
      'quotations.ready()',
      "runAdministrationHook('rfq.cancel.beforeWrite')",
      'unitOfWork(',
      'repository.moveStatus(',
      'this.moveMiss(',
      'auditRfqCancelled(',
      'auditQuotationStatusChanged(',
      'announceRfqCancelled(',
    ]);
  });

  it('an award judges what the server reads after its load, writes once, and tells after (P3.6)', () => {
    inOrder(method('award'), [
      'this.loadFor(',
      'this.compare(before, awardedAt)',
      'this.sourcesNow(before.lines)',
      'policy.ensure()',
      'judgeAward(',
      'throw judged.refusal',
      'repository.ensureCollection()',
      'quotations.ready()',
      "runAdministrationHook('rfq.award.beforeWrite')",
      'unitOfWork(',
      'repository.moveStatus(',
      'this.moveMiss(',
      'auditRfqAwarded(',
      'auditQuotationStatusChanged(',
      'notifyAwaitingOrder(after)',
      'announceRfqAwarded(',
    ]);
    // One instant judges the offers' expiry and stamps the award, which is read on its day later.
    expect(method('award').match(/new Date\(/g)).toHaveLength(1);
  });

  it('a signed copy is judged before a byte is stored, and unlinked before its file goes (P3.6)', () => {
    inOrder(awardSheet, [
      'rfqUnder(ctx, AWARD, id)',
      'if (!RFQ_TAKES_SIGNED_COPY[rfq.status]) throw invalidTransition(rfq.status);',
      'assertCurrentVersion(rfq, version)',
      'repository.ensureCollection()',
      '{ version: rfq.__v, from: RFQ_TAKES_SIGNED_COPY }',
      "runAdministrationHook('rfq.signedCopy.beforeWrite')",
      'repository.linkSignedCopy(String(rfq._id), read, link, by, scope)',
      'audit: auditRfqSignedCopy',
    ]);
    inOrder(signedPaper('async file'), [
      'await judge()',
      'this.host.ready()',
      'storeIn(SIGNED_PAPERS_CATEGORY,',
      'this.link(',
      'this.host.audit(',
    ]);
    inOrder(signedPaper('async withdraw'), [
      'await this.host.judge(',
      'throw new NotFoundError(this.host.none)',
      'this.link(ctx, target, null)',
      'fileService.softDelete(',
      'this.host.audit(',
    ]);
    inOrder(signedPaper('private async link'), [
      'this.host.write(target, link, ctx.userId)',
      'await this.host.judge(',
      'throw new StaleDocumentError()',
    ]);
    // The RFQ's own acts are the flow's, and nothing beside it.
    expect(method('fileSignedCopy', files)).toContain('return awardSheet.file(');
    expect(method('withdrawSignedCopy', files)).toContain('return awardSheet.withdraw(');
  });

  it('a quotation’s act is judged by its RFQ, then itself, then its version, then its rules, and tells after (P3.4)', () => {
    inOrder(loader('rfqUnder'), [
      'repository.findById(id, scope)',
      'throw new NotFoundError(',
      'keyReachesBranch(ctx, key,',
    ]);
    inOrder(loader('quotationToChange'), [
      'rfqUnder(ctx, EDIT, id)',
      'quotations.inRfq(',
      'from[rfq.status]',
      'QUOTATION_EDITABLE[quotation.status]',
      'assertCurrentVersion(quotation, version)',
    ]);
    inOrder(method('recordQuotation'), [
      'rfqTakingQuotations(',
      'files.check(',
      'recordingRefusal(',
      'assertNotTaken(',
      'supplierPartySnapOf(',
      'repository.ensureCollection()',
      'quotations.ready()',
      "runAdministrationHook('quotation.record.beforeWrite')",
      'unitOfWork(',
      'explainDuplicate(',
      'this.moveMiss(',
      'auditQuotationRecorded(',
    ]);
    for (const [act, rule, audit] of [
      ['updateQuotation', 'editRefusal(', 'auditQuotationEdited('],
      ['withdrawQuotation', 'withdrawReasonRefusal(', 'auditQuotationStatusChanged('],
    ] as const) {
      inOrder(method(act), [
        'quotationToChange(',
        rule,
        'repository.ensureCollection()',
        'quotations.ready()',
        'unitOfWork(',
        'this.moveMiss(',
        audit,
      ]);
    }
    expect(method('withdrawQuotation')).toContain(
      "await runAdministrationHook('quotation.withdraw.beforeWrite');\n    const after = await unitOfWork(",
    );
    // The upload answers every refusal of the RFQ before a byte is stored; a replacement its file's
    // too, and a second judgement answers one the RFQ overtook.
    inOrder(method('upload', files), ['rfqTakingQuotations(', 'storeIn(QUOTATIONS_CATEGORY,']);
    inOrder(method('replace', files), [
      'const judged = await this.replaceable(',
      'repository.ensureCollection()',
      'quotations.ready()',
      'fileService.replace(',
      "runAdministrationHook('quotation.replaceFile.beforeWrite')",
      'unitOfWork(',
      'await this.replaceable(ctx, id, quotationId, input);\n      throw new StaleDocumentError()',
      'auditQuotationEdited(',
    ]);
  });
});

describe('the transactions (design §5.1.3, T; P3 plan §4.2)', () => {
  const inService = transactions(service);
  const blocks = [...inService, ...transactions(files)];
  const [issue = '', award = '', cancel = '', ...acts] = inService;

  it('are seven: the issue’s, the award’s, the cancel’s, a quotation’s recording, edit and withdrawal, and its file’s', () => {
    expect(inService).toHaveLength(6);
    expect(blocks).toHaveLength(7);
  });

  it('the issue’s takes the number first, and writes the draft on its session', () => {
    // The counter is the first write, so a lost race gives its number back (OD-57 A).
    inOrder(issue, [
      'nextNumber(series.key, session)',
      'repository.updateById(',
      'scope, session }',
    ]);
  });

  it('the award’s ends the RFQ first, then settles its quotations on the same session (P3.6)', () => {
    inOrder(award, [
      'repository.moveStatus(',
      'session,\n      );\n      if (after === null) return null;',
      'quotations.settleForAward(',
      'selectedIds,\n        awardedAt,\n        ctx.userId,\n        session,',
    ]);
  });

  it('the cancel’s ends the RFQ first, then settles its quotations on the same session (P3.4)', () => {
    inOrder(cancel, [
      'repository.moveStatus(',
      'if (after === null) return null;',
      'quotations.settleForCancel(id, cancelledAt, ctx.userId, session)',
    ]);
  });

  it('a quotation’s act writes the RFQ first, and nothing at all when that matched nothing (P3.4)', () => {
    const writes = [...acts, ...transactions(files)];
    expect(writes).toHaveLength(4);
    for (const [i, write] of ['insert(', 'edit(', 'withdraw(', 'linkFile('].entries()) {
      inOrder(writes[i] ?? '', ['repository.touch(', 'return null;', `quotations.${write}`]);
      expect(writes[i]).toMatch(/ctx\.userId, session\);/);
    }
  });

  it('a quotation is written as it was judged, never read again: its version is the one asked (P3.4)', () => {
    expect(method('updateQuotation')).toContain('quotations.edit(quotation, input,');
    expect(method('withdrawQuotation')).toContain('quotations.withdraw(quotation, reason,');
    expect(method('replace', files)).toContain('quotations.linkFile(judged.quotation, link,');
  });

  it('tell nobody and wait for nobody inside: the callback may run more than once', () => {
    expect(blocks.join('')).not.toMatch(
      /audit[A-Za-z]*\(|notify[A-Za-z]*\(|announce[A-Za-z]*\(|\bemit\(|runAdministrationHook\(/,
    );
  });
});

describe('the race hooks (P3 plan §1.4 item 13)', () => {
  it('are set by no source of the module: only a test sets one', () => {
    const setters = sources().filter((file) =>
      read(file).includes('setAdministrationHookForTests'),
    );
    expect(setters).toEqual(['shared/test-hooks.ts']);
  });
});

describe('a print and a comparison write nothing (OD-59 A; design §10.7)', () => {
  it.each(['print', 'comparison'])('%s: no write, no audit row, no event', (read) => {
    expect(method(read)).not.toMatch(
      /repository\.|audit[A-Za-z]*\(|announce[A-Za-z]*\(|unitOfWork\(/,
    );
  });
});

describe('the comparison’s file (P3 plan §8.4)', () => {
  const file = read('procurement/rfqs/rfq-export.ts');

  it('is made of the comparison the screen reads, and judges nothing itself', () => {
    expect(method('comparisonToExport')).toMatch(
      /return \{ rfq, comparison: await this\.compare\(rfq, new Date\(\)\) \};/,
    );
    // Of the feature it knows the comparison's shape and the RFQ's, and calls neither.
    expect([...file.matchAll(/import (.*) from '\.\//g)].map((m) => m[1])).toEqual([
      'type { ComparedOffer, RfqComparison }',
      'type { AdministrationRfqDoc, AdministrationRfqLineSub }',
    ]);
    expect(file).not.toMatch(/quotations\/index|cairo|repository|\.status\b/);
  });

  it('leaves no row of the RFQ’s own and no event: its download alone is audited', () => {
    expect(method('comparisonToExport')).not.toMatch(
      /repository\.(?!findById\()|audit[A-Za-z]*\(|announce[A-Za-z]*\(|unitOfWork\(/,
    );
    expect(file).not.toMatch(/signalRfq|announce[A-Za-z]*\(|rfqEntityRef/);
  });
});
