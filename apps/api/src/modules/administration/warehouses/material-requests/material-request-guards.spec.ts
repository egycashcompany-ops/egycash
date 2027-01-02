// The material request's source-scan guards (P6 plan §12.1), in the shape of the stock adjustment's. Each
// holds a rule no type can: a status written from a second place, a write that skips its version, its key's
// scope or its draft condition, a filter that spells statuses a guard set already names, a place or a unit
// taken from a body, an act that answers in another order than the plan's §4.2, or the engine asked from
// inside a transaction.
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
const LEAVERS = `${FEATURE}material-request-leavers.ts`;
const ISSUING = `${FEATURE}material-request-issuing.ts`;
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

  it('inside the feature every write is the service’s but the files’ links and a leaver’s drafts, and none is raw', () => {
    const calls =
      /\brepository\.(create|updateById|appendDecision|archiveRound|cancelWrite|cancelRemainderWrite|softDeleteById|restoreById|createManyUnordered)\(/;
    const links = /\brepository\.(pushAttachment|pullAttachment)\(/;
    const raw = /\.(findOneAndUpdate|updateOne|updateMany|bulkWrite)\(/;
    const feature = sources().filter((file) => file.startsWith(FEATURE));
    expect(feature.filter((file) => calls.test(read(file)))).toEqual([SERVICE]);
    expect(feature.filter((file) => links.test(read(file)))).toEqual([FILES]);
    // One file hands the repository on: the cancel of a leaver's drafts is written for both kinds of request at
    // once, in `shared/leaver-drafts.ts`, whose own spec holds what it writes (P6.7).
    const handed = feature.filter((file) =>
      /: administrationMaterialRequestRepository\b/.test(read(file)),
    );
    expect(handed).toEqual([LEAVERS]);
    // Four raw writes, the repository's own: the cancel of a request past draft, the cancel of what is left of
    // one, what an issue gives out of its lines, and what those then say of it.
    expect(feature.filter((file) => raw.test(read(file)))).toEqual([REPOSITORY]);
    expect(repository.match(/\.(findOneAndUpdate|updateOne|updateMany|bulkWrite)\(/g)).toEqual([
      '.findOneAndUpdate(',
      '.findOneAndUpdate(',
      '.findOneAndUpdate(',
      '.updateOne(',
    ]);
    expect(body(repository, 'async cancelWrite')).toContain('.findOneAndUpdate(');
    expect(body(repository, 'async cancelRemainderWrite')).toContain('.findOneAndUpdate(');
    expect(body(repository, 'async moveIssued')).toContain('.findOneAndUpdate(');
    expect(body(repository, 'async storeIssued')).toContain('.updateOne(');
    for (const write of ['moveIssued', 'storeIssued']) {
      const callers = feature.filter((file) => read(file).includes(`repository.${write}(`));
      expect(callers, write).toEqual([ISSUING]);
    }
    for (const link of ['async pushAttachment', 'async pullAttachment']) {
      expect(body(repository, link), link).toContain('return writeLink(');
      expect(body(repository, link), link).toContain('this.draftAt(id, version, scope, {');
    }
    // A request is never deleted: it ends in a status.
    expect(service).not.toMatch(/softDelete|restoreById/);
  });

  it('writes a status where an act of the table does, each once', () => {
    const written = (text: string) => [...text.matchAll(/\bstatus: '(\w+)'/g)].map((m) => m[1]);
    expect(written(service)).toEqual([
      'draft',
      'pendingApproval',
      'approved',
      'rejected',
      'draft',
      'cancelled',
      'closed',
    ]);
    expect(written(method('create'))).toEqual(['draft']);
    expect(written(method('submit'))).toEqual(['pendingApproval']);
    expect(written(method('decide'))).toEqual(['approved', 'rejected']);
    expect(written(method('returnForAmendment'))).toEqual(['draft']);
    expect(written(method('cancel'))).toEqual(['cancelled']);
    // Only where nothing of it is left to issue, as the store's own act closes it too.
    expect(method('cancelRemainder')).toContain(
      "...(closes && { status: 'closed' as const, closedAt: at }),",
    );
    expect(method('cancelRemainder')).toContain("const closes = issueStatus === 'fullyIssued';");
    // What the store gave out of it moves with the store's own act, and with the cut of what it did not give,
    // each as the lines then say: a draft only starts at nothing.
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

  it('the cancel past draft holds the version, what may be cancelled and nothing issued in its filter', () => {
    const write = body(repository, 'async cancelWrite');
    inOrder(write, [
      'this.baseFilter(scope, {',
      '__v: version,',
      'status: { $in: statusesWhere(MR_CANCELLABLE) },',
      'lines: { $not: { $elemMatch: { issuedQty: { $gt: 0 } } } },',
      '$set: { ...set, updatedBy: new Types.ObjectId(by) }, $inc: { __v: 1 }',
      'session: session ?? null',
    ]);
    // The version is the one the caller's own was held to. What was written is asked after before it is
    // kept: a stock issue in draft takes it back, and a request that had moved is told that instead.
    inOrder(body(service, 'private async cancelSubmitted'), [
      'unitOfWork(async (session) => {',
      'repository.cancelWrite(id, before.__v, set, ctx.userId, scope, session)',
      'if (written === null) throw await this.cancelMiss(id, scope);',
      // A request that gives nothing out has none, and is not asked about one.
      'if (MR_ISSUABLE[before.status])',
      'draftIssuesRefusal(await draftIssuesOf(id, session))',
      'return written;',
    ]);
  });

  it('the cancel of what is left holds the version, what may be issued and the room of each line in its filter, and no scope', () => {
    const write = body(repository, 'async cancelRemainderWrite');
    inOrder(write, [
      "counterMoves('cancelledQty', cuts)",
      'this.baseFilter(undefined, {',
      '__v: version,',
      'status: { $in: statusesWhere(MR_ISSUABLE) },',
      "...everyLineHasRoom(cuts, 'cancelledQty', 'issuedQty'),",
      '$set: { ...set, updatedBy: new Types.ObjectId(by) }, $inc: { ...inc, __v: 1 }',
      'session }',
    ]);
    // Its one write first; a stock issue in draft is asked about only where nothing would be left of it.
    const act = method('cancelRemainder');
    const start = act.indexOf('unitOfWork(async (session) => {');
    const block = act.slice(start, act.indexOf('\n    });\n', start));
    inOrder(block, [
      'repository.cancelRemainderWrite(',
      'input.version,',
      'if (written === null) throw await this.remainderMiss(id, input);',
      'if (closes) refuseIf(draftIssuesRefusal(await draftIssuesOf(id, session)));',
      'return written;',
    ]);
    // Nothing is told from inside it, for it may run again.
    expect(block).not.toMatch(/audit[A-Za-z]*\(|notify[A-Za-z]*\(|announce[A-Za-z]*\(/);
  });

  it('a decision and a return write on the version they were judged at and the round as it was read', () => {
    for (const [name, write, version] of [
      ['decide', 'repository.appendDecision(', 'version: input.version'],
      ['returnForAmendment', 'repository.archiveRound(', 'version'],
    ] as const) {
      const act = method(name);
      expect(act.slice(act.indexOf(write)), name).toContain(
        `{ ${version}, entries: before.approvalSteps.length },`,
      );
    }
    // What the chain's write asks of the version, the pending set and the round is every document's, in
    // `shared/approval-host.ts`; the repository hands it on, and names no status.
    expect(body(repository, 'async appendDecision')).toContain('return this.appendToRound(');
    expect(body(repository, 'async archiveRound')).toContain('return this.archiveAndSet(');
  });

  it('no filter spells a status but the one a cancelled draft is told apart by', () => {
    // The sets a decision and a return hand in are typed by the names of their fields, and no more.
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
      // A submission compares the line's unit with the item's own of today; a save keeps what it had.
      'itemCopyOf(named, line.unitId)',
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
  it('every versioned write carries the body’s version and the act’s own scope: the edit, the submission, a draft’s cancel', () => {
    const updates = service.split('repository.updateById(').slice(1);
    expect(updates).toHaveLength(3);
    expect(updates[0]).toMatch(
      /^id, set, \{\s*by: ctx\.userId,\s*version: input\.version,\s*scope,/,
    );
    expect(updates[1]).toContain('{ by: ctx.userId, version: input.version, scope, session },');
    expect(updates[2]).toMatch(/^id, set, \{ by: ctx\.userId, version, scope \}\)/);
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

  it('a draft’s two acts answer reach, whose draft it is, its status and its version, each under its own key', () => {
    inOrder(body(service, 'private async ownDraft'), [
      'scopeSelector(ctx, key)',
      'repository.findById(id, scope)',
      "new NotFoundError('material request not found')",
      'keyCoversUnit(ctx, key,',
      'isRequester(before, ctx.userId)',
      'MR_CONTENT_EDITABLE[before.status]',
      'assertCurrentVersion(before, version)',
    ]);
    expect(method('update')).toContain('await this.ownDraft(EDIT, id, input, ctx);');
    expect(method('submit')).toContain('await this.ownDraft(CREATE, id, input, ctx);');
  });

  it('an edit then answers its rules, and then writes', () => {
    inOrder(method('update'), [
      'this.ownDraft(',
      'storeToAsk(',
      'this.linesFrom(',
      'repository.ensureCollection()',
      'repository.updateById(',
      'auditMaterialRequestEdited(',
    ]);
  });

  it('a submission then answers its store, its items, their units, and whether anybody can decide it, and then writes', () => {
    const submit = method('submit');
    inOrder(submit, [
      'this.ownDraft(',
      'storeToAsk(String(before.warehouseId), branchId)',
      'this.linesToSubmit(before.lines)',
      'chainForSubmission(',
      'repository.ensureCollection()',
      'ensureSeriesCounter(',
      "runAdministrationHook('materialRequest.submit.beforeWrite')",
      'unitOfWork(',
      'auditMaterialRequestSubmitted(',
      'notifyAwaitingDecision(',
      'announceMaterialRequestSubmitted(',
    ]);
    inOrder(body(service, 'private async linesToSubmit'), [
      'itemSnapsOf(',
      'submitProblem(',
      'itemCopyOf(named, line.unitId)',
      'unitChangedRefusal(outdated)',
    ]);
    // A submission before its first number takes one, as the transaction's first write, so a lost race
    // gives it back; and nothing is told, nor the engine asked, from inside it, for it may run again.
    const start = submit.indexOf('unitOfWork(async (session) => {');
    const block = submit.slice(start, submit.indexOf('\n    });\n', start));
    inOrder(block, [
      'await nextNumber(key, session)',
      'repository.updateById(',
      'scope, session }',
    ]);
    expect(block).not.toMatch(
      /audit[A-Za-z]*\(|notify[A-Za-z]*\(|announce[A-Za-z]*\(|chainForSubmission\(|OnChain\(/,
    );
  });

  it('a decision and a return start from what waits on one, under the key that approves or the override', () => {
    const door = service.slice(service.indexOf('const ON_CHAIN: ChainDoor<'));
    const bound = door.slice(0, door.indexOf('\n};\n'));
    expect(bound).toContain('approve: APPROVE,');
    expect(bound).toContain('pending: MR_APPROVAL_PENDING,');
    expect(bound).toContain('find: (id, scope) => repository.findById(id, scope),');
  });

  it('a decision answers reach, the status, the version, the pairs, its rules, then the engine and its write', () => {
    inOrder(method('decide'), [
      // The status, then the version: `shared/decision-steps.spec.ts`.
      'await loadOnChain(ON_CHAIN, id, input, ctx)',
      "separationOfDutiesRefusal(before, ctx.userId, 'decide')",
      'rejectionReasonRefusal(input)',
      'cutsRefusal(before.lines, cuts)',
      'materialRequestSubject(before)',
      'decideOnChain(',
      'repository.ensureCollection()',
      "runAdministrationHook('materialRequest.decide.beforeWrite')",
      'repository.appendDecision(',
      'auditMaterialRequestDecided(',
      'this.tellAfterDecision(',
    ]);
    // Decided once, outside any transaction, and through the adapter alone.
    expect(service.match(/\bdecideOnChain\(/g)).toHaveLength(1);
    // The submission, the cancel past draft and the cancel of what is left open the only three.
    expect(service.match(/\bunitOfWork\(/g)).toHaveLength(3);
    expect(service).not.toMatch(/\bapprovalService\b|platform\/approvals/);
  });

  it('a return answers the same, by pair A1 alone, then the reader’s place on the chain, and then writes', () => {
    inOrder(method('returnForAmendment'), [
      'await loadOnChain(ON_CHAIN, id, { version }, ctx)',
      "separationOfDutiesRefusal(before, ctx.userId, 'return')",
      'trailOnChain(',
      'approvalNotYourStep()',
      'foldCuts(before.lines)',
      'repository.ensureCollection()',
      "runAdministrationHook('materialRequest.return.beforeWrite')",
      'repository.archiveRound(',
      'auditMaterialRequestReturned(',
      'notifyReturned(',
    ]);
  });

  it('what each miss answers: gone, then its status, then its version', () => {
    inOrder(body(service, 'private async chainMiss'), [
      'repository.findById(id, scope)',
      'new NotFoundError(',
      'MR_APPROVAL_PENDING[current.status]',
      'new StaleDocumentError()',
      'approvalNotPending(current.status)',
    ]);
    inOrder(body(service, 'private async cancelMiss'), [
      'repository.findById(id, scope)',
      'new NotFoundError(',
      'MR_CANCELLABLE[current.status]',
      'invalidTransition(current.status)',
      'issuedRefusal(current.lines)',
      'new StaleDocumentError()',
    ]);
    inOrder(body(service, 'private async remainderMiss'), [
      'repository.findById(id)',
      'new NotFoundError(',
      'MR_ISSUABLE[current.status]',
      'invalidTransition(current.status)',
      'remainderRefusal(current.lines, lines)',
      'new StaleDocumentError()',
    ]);
  });

  it('a cancel of what is left answers its reach, its status, its version, its rules, and then writes, and tells after', () => {
    inOrder(method('cancelRemainder'), [
      'repository.findById(id)',
      'remainderDoorOf(this.reachOver(before, ctx))',
      "new NotFoundError('material request not found')",
      'MR_ISSUABLE[before.status]',
      'assertCurrentVersion(before, input.version)',
      'remainderRefusal(before.lines, input.lines)',
      'repository.ensureCollection()',
      "runAdministrationHook('materialRequest.cancelRemainder.beforeWrite')",
      'unitOfWork(',
      'auditMaterialRequestRemainderCancelled(',
      'notifyUnissuedCancelled(',
      'if (closes) await announceMaterialRequestClosed(after);',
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
      'issuedRefusal(before.lines)',
      'repository.ensureCollection()',
      "runAdministrationHook('materialRequest.cancel.beforeWrite')",
      'this.cancelDraft(',
      'this.cancelSubmitted(',
      'auditMaterialRequestCancelled(',
      // A draft's tells nobody and is no event.
      'if (wasDraft) return after;',
      'notifyCancelled(',
      'notifyUnissuedCancelled(',
      'announceMaterialRequestCancelled(',
    ]);
    // The key's own cover of the request's department, and not that it is held at all.
    expect(method('cancel')).toMatch(/coversCancel: keyCoversUnit\(\s*ctx,\s*CANCEL,/u);
    // A miss of the draft's write is read again in the cancel's words.
    inOrder(body(service, 'private async cancelDraft'), [
      'repository.updateById(',
      'instanceof AppError',
      'throw await this.cancelMiss(id, scope)',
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
