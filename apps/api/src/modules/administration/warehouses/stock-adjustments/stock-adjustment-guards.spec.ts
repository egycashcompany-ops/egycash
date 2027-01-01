// The adjustment's source-scan guards (design §5.16 specs 8, 9, 10 and 13; P5 plan §12.1), in the shape
// of `purchase-order-guards.spec.ts`. Each holds a rule no type can: a status written from a second
// place, a write that skips its version or its draft condition, a filter that spells statuses a guard set
// already names, a store or a unit taken from an edit's body, an act that answers in another order than
// P5 plan §4.2's, stock asked of or moved before the approval that settles the chain, or anything told
// from inside a transaction, whose callback may run twice.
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
const ACTS = 'shared/decision-steps.ts';
const service = read(SERVICE);
const repository = read(REPOSITORY);

/** The text of one method, from its signature to its closing brace. */
const body = (source: string, signature: string): string => {
  const start = source.indexOf(`  ${signature}(`);
  expect(start, signature).toBeGreaterThan(0);
  return source.slice(start, source.indexOf('\n  }\n', start));
};
const method = (name: string): string => body(service, `async ${name}`);

/** How a decision and a return reach the document, as handed to the shared load (P6.0). */
const onChain = (): string => {
  const door = service.slice(service.indexOf('const ON_CHAIN: ChainDoor<'));
  const text = door.slice(0, door.indexOf('\n};\n'));
  expect(text.length, 'the scan found it').toBeGreaterThan(50);
  return text;
};
const post = body(service, 'private async post');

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

  it('inside the feature every write is the service’s but the files’ links, and none is raw', () => {
    const calls =
      /\brepository\.(create|updateById|moveStatus|appendDecision|archiveRound|softDeleteById|restoreById|createManyUnordered)\(/;
    const links = /\brepository\.(pushAttachment|pullAttachment|linkSignedCopy)\(/;
    const raw = /\.(findOneAndUpdate|updateOne|updateMany|bulkWrite)\(/g;
    const feature = sources().filter((file) => file.startsWith(FEATURE));
    expect(feature.filter((file) => calls.test(read(file)))).toEqual([SERVICE]);
    expect(feature.filter((file) => links.test(read(file)))).toEqual([FILES]);
    expect(feature.filter((file) => read(file).match(raw) !== null)).toEqual([REPOSITORY]);
    // A status moves by it, and the signed copy's link with it, which moves none; a draft's evidence is
    // added or taken off by the shared link write.
    expect(repository.match(raw)).toEqual(['.findOneAndUpdate(']);
    expect(body(repository, 'private async linkWrite')).toContain('return writeLink(');
    expect(body(repository, 'async linkSignedCopy')).toContain(
      'return this.moveStatus(id, read, { signedCopy }, by, scope);',
    );
    expect(service).not.toContain('AdministrationStockAdjustmentModel');
    // An adjustment is never deleted: it ends in a status.
    expect(service).not.toMatch(/softDelete|restoreById/);
  });

  it('writes a status where an act of the table does, each once', () => {
    const written = (text: string) => [...text.matchAll(/\bstatus: '(\w+)'/g)].map((m) => m[1]);
    expect(written(service)).toHaveLength(6);
    expect(written(method('create'))).toEqual(['draft']);
    expect(written(method('submit'))).toEqual(['pendingApproval']);
    // A rejection is the decision's own; `posted` is the posting's, which moves the stock with it.
    expect(written(method('decide'))).toEqual(['rejected']);
    expect(written(post)).toEqual(['posted']);
    expect(written(method('returnForAmendment'))).toEqual(['draft']);
    expect(written(method('cancel'))).toEqual(['cancelled']);
    expect(service).not.toMatch(/set\.status/);
    expect(repository).not.toMatch(/set\.status/);
  });
});

describe('the stock moves with the approval that settles the chain, and no earlier (ADR-050; P5 plan §7.6)', () => {
  it('one method asks the ledger and moves it, and only a chain just settled reaches it', () => {
    const feature = sources().filter((file) => file.startsWith(FEATURE));
    for (const asks of [
      'postStockLegs',
      'ensureStockRows',
      'stockReady',
      'stockShortageRefusal',
      'signalStock',
      'announceItemsBelowMin',
    ]) {
      const call = new RegExp(`\\b${asks}\\(`, 'g');
      expect(
        feature.filter((file) => read(file).match(call) !== null),
        asks,
      ).toEqual([SERVICE]);
      expect(service.match(call), asks).toHaveLength(1);
      expect(post, asks).toMatch(call);
    }
    expect(service.match(/\bthis\.post\(/g)).toHaveLength(1);
    // By the engine's answer, never by the caller's word: an `approved` may leave a rung to come.
    expect(method('decide')).toMatch(
      /if \(decision\.status === 'approved'\) \{\s*return this\.post\(/,
    );
  });

  it('asks what is on hand, makes the rows, stops at its hook, then writes the decision and its legs together', () => {
    inOrder(post, [
      'stockLegsOf(before)',
      'await stockShortageRefusal(legs)',
      'await waits()',
      'throw short',
      'await stockReady()',
      'await ensureStockRows(',
      "runAdministrationHook('stockAdjustment.decide.beforeWrite')",
      'unitOfWork(async (session)',
      'const at = new Date()',
      "append({ status: 'posted', postedAt: at, postedByUserId: by }, session)",
      'postStockLegs(legs, source, { at, byUserId: by }, session)',
      'auditStockAdjustmentDecided(',
      'signalStock(branchId)',
      'await notifyApproved(after)',
      'announceStockAdjustmentPosted(after)',
      // Last: what an item below its minimum is told of comes after the adjustment's own.
      'announceItemsBelowMin(',
    ]);
  });

  it('tells nobody anything, runs no hook and swallows nothing inside a transaction, which may run twice', () => {
    const callbacks = [
      ...service.matchAll(/unitOfWork\(async \(session\) => \{([\s\S]*?)\n {4}\}\)/g),
    ];
    expect(callbacks).toHaveLength(2);
    expect(service.match(/\bunitOfWork\(/g)).toHaveLength(2);
    for (const [, inside] of callbacks) {
      expect(inside).not.toMatch(
        /audit|announce|signal|\bemit|notify|runAdministrationHook|\bcatch\b/i,
      );
    }
    // A miss throws there: a null given back would commit what was written before it.
    expect(callbacks[0]?.[1]).toContain('if (after === null) throw await this.moveMiss(');
    expect(method('decide')).toMatch(
      /if \(after !== null\) return after;\s*throw await this\.moveMiss\(id, ADJ_APPROVAL_PENDING, scope, approvalNotPending\);/,
    );
  });
});

describe('its form (OD-59 A; P5 plan §8.1)', () => {
  it('writes nothing, tells nobody, and is found under `.view` alone, whoever else may open the record', () => {
    const print = method('print');
    inOrder(print, [
      'repository.findById(id, scopeSelector(ctx, VIEW))',
      'new NotFoundError(',
      'if (!ADJ_TAKES_SIGNED_COPY[doc.status]) throw printRefusal();',
      'return stockAdjustmentPaper(doc);',
    ]);
    // Nothing is read but the adjustment, not what an item or a store is called today.
    expect(print.match(/\bawait /g)).toHaveLength(1);
    expect(print).not.toMatch(
      /repository\.(?!findById\()|\baudit\w*\(|\bannounce\w*\(|\bsignal\w*\(|\bpublish\w*\(|runAdministrationHook|keyReachesBranch|this\./,
    );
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
      '{ [LAST_ATTACHMENT_SLOT]: { $exists: false } },',
    );
  });

  it('each act is loaded, and a status moved, from the set its act starts from', () => {
    expect(method('loadFor')).toContain(
      'if (!from[before.status]) throw invalidTransition(before.status);',
    );
    for (const [act, set] of [
      ['update', 'ADJ_CONTENT_EDITABLE'],
      ['submit', 'ADJ_CONTENT_EDITABLE'],
      ['cancel', 'ADJ_CANCELLABLE'],
    ] as const) {
      expect(method(act), act).toContain(
        `const { before, scope } = await this.loadFor(CREATE, ${set}, id, input, ctx);`,
      );
    }
    expect(method('submit')).toContain('{ version: input.version, from: ADJ_CONTENT_EDITABLE },');
    expect(method('submit')).toContain('this.moveMiss(id, ADJ_CONTENT_EDITABLE, scope)');
    // A decision and a return start from what waits, which the shared base's two writes ask of the set
    // named below.
    expect(onChain()).toContain('pending: ADJ_APPROVAL_PENDING,');
    expect(body(repository, 'async appendDecision')).toContain('return this.appendToRound(id,');
    expect(body(repository, 'async archiveRound')).toContain('return this.archiveAndSet(id,');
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
  it('the branch and the department are the store’s, and the unit the item’s own or the line’s (OD-07)', () => {
    const create = method('create');
    expect(create).toContain('const branchId = String(store.branchId);');
    expect(create).toContain('departmentId: store.departmentId,');
    // The unit a body names is one its writer was shown: `itemCopyOf` alone says whether it stands. A
    // draft no line of which is sent keeps its own.
    expect(service.match(/itemCopyOf\([^)]*\)/g)).toEqual([
      'itemCopyOf(named, unitId, kept)',
      'itemCopyOf(named, line.unitId, line)',
    ]);
    expect(service).toContain('...copy, qty,');
    expect(service).not.toMatch(/input\.(branchId|departmentId)/);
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
    const moves = [...service.matchAll(/repository\.moveStatus\(([\s\S]*?)\n {4,6}\);/g)];
    expect(moves).toHaveLength(2);
    for (const [, sent] of moves) {
      expect(sent).toMatch(
        /^\s*id,\s*\{ version: input\.version[\s\S]*ctx\.userId,\s*scope,(\s*session,)?$/,
      );
    }
    // The submission's in the transaction that takes its number; a cancel's alone.
    expect(moves.map(([, sent]) => /\n\s*session,$/.test(sent ?? ''))).toEqual([true, false]);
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
      'ended(current.status)',
    ]);
    expect(service).toContain('=> AppError = invalidTransition,');
  });

  it('a decision and a return are loaded under `.approve`, then the override, and neither asks a key to reach the branch', () => {
    // The load is every approval document's since P6.0: `shared/decision-steps.spec.ts` holds its order.
    expect(onChain()).toContain('approve: APPROVE,');
    expect(onChain()).toContain('find: (id, scope) => repository.findById(id, scope),');
    // A rung may be held at a level below the branch.
    expect(read(ACTS)).toContain('for (const key of [door.approve, APPROVAL_OVERRIDE]) {');
    expect(read(ACTS)).not.toContain('keyReachesBranch');
  });

  it('a create answers the store, the key’s reach, the top bar, the store’s state, then its lines, then writes', () => {
    inOrder(method('create'), [
      'warehouseToFileOn(input.warehouseId)',
      "new NotFoundError('warehouse not found')",
      'keyReachesBranch(ctx, CREATE, branchId)',
      'narrowToBranch(',
      'retiredStoreRefusal(store, ',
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
      'retiredStoreRefusal(store, ',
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

  it('a submission answers its rules, its store’s Unit, its chain, then takes its number and is told', () => {
    inOrder(method('submit'), [
      'this.loadFor(',
      'this.toSubmit(before)',
      'stockAdjustmentUnit({ branchId: before.branchId, departmentId })',
      "barredFrom({ ...before, submittedBy: ctx.userId }, 'decide')",
      'repository.ensureCollection()',
      'ensureSeriesCounter(numbering.series)',
      "runAdministrationHook('stockAdjustment.submit.beforeWrite')",
      'unitOfWork(async (session)',
      'nextNumber(key, session)',
      'repository.moveStatus(',
      'auditStockAdjustmentSubmitted(',
      'await notifyAwaitingDecision(after, approvers)',
      'announceStockAdjustmentSubmitted(',
    ]);
    // Whom it waits on as the chain was read for its pin: not a second reading, which could name others.
    expect(method('submit')).toContain('const { pin, approvers } = await chainForSubmission(');
    const rules = body(service, 'private async toSubmit');
    inOrder(rules, ['retiredStoreRefusal(store, ', 'submissionRefusal(']);
    // Whoever submits it need not hold the key that opens its files.
    expect(rules).toContain('fileService.statesOf(fileIds)');
    expect(rules).not.toContain('scanStates');
  });

  it('a decision answers the pairs, its reason, then the engine once, and writes what it answered', () => {
    inOrder(method('decide'), [
      'loadOnChain(ON_CHAIN, id, input, ctx)',
      "separationOfDutiesRefusal(before, ctx.userId, 'decide')",
      'rejectionReasonRefusal(input)',
      'stockAdjustmentSubject(before)',
      'decideOnChain(',
      'repository.ensureCollection()',
      'storedEntriesOf(',
      'repository.appendDecision(',
      'this.post(',
      "runAdministrationHook('stockAdjustment.decide.beforeWrite')",
      'auditStockAdjustmentDecided(',
      'await notifyRejected(after)',
      'announceStockAdjustmentRejected(',
      'await tellNextRung(after, NEXT_RUNG)',
    ]);
    expect(service.match(/\bdecideOnChain\(/g)).toHaveLength(1);
  });

  it('a rung that leaves another to come tells the next one’s approvers, or, with nobody left, those who may step in; a failed read of them tells nobody', () => {
    // Whom the shared step tells, and when nobody: `shared/decision-steps.spec.ts` (P6.0).
    const from = service.slice(service.indexOf('const NEXT_RUNG: NextRung<'));
    const rung = from.slice(0, from.indexOf('\n};\n'));
    expect(rung).toContain('approversOf: stockAdjustmentApprovers,');
    expect(rung).toContain('awaiting: notifyAwaitingDecision,');
    expect(rung).toContain('stuck: notifyStuck,');
    expect(service.match(/\btellNextRung\(/g)).toHaveLength(1);
  });

  it('a return answers pair A1, then the reader’s place on the chain, then its write, and is no event', () => {
    const act = method('returnForAmendment');
    inOrder(act, [
      'loadOnChain(ON_CHAIN, id, input, ctx)',
      "separationOfDutiesRefusal(before, ctx.userId, 'return')",
      'trailOnChain(await stockAdjustmentSubject(before), ctx)',
      'approvalNotYourStep()',
      'repository.ensureCollection()',
      "runAdministrationHook('stockAdjustment.return.beforeWrite')",
      'repository.archiveRound(',
      'this.moveMiss(',
      'auditStockAdjustmentReturned(',
      'await notifyReturned(after)',
    ]);
    expect(act).not.toContain('announce');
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
      // Nothing that happens to a draft is told or is an event, one that was returned among them.
      'if (ADJ_APPROVAL_PENDING[before.status]) {',
      'await notifyCancelled(after, (await stockAdjustmentApprovers(after).catch(() => null)) ?? []);',
      'await announceStockAdjustmentCancelled(after);',
    ]);
  });
});
