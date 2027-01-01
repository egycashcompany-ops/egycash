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
const FILES = `${FEATURE}purchase-order-files.ts`;
const RECEIVING = `${FEATURE}purchase-order-receiving.ts`;
const REPOSITORY = `${FEATURE}purchase-order.repository.ts`;
const ACTS = 'shared/decision-steps.ts';
const service = read(SERVICE);
const repository = read(REPOSITORY);

/** The text of one method of the service, from its signature to its closing brace. */
const method = (signature: string): string => {
  const start = service.indexOf(`  async ${signature}(`);
  expect(start, `${signature} is in the service`).toBeGreaterThan(0);
  return service.slice(start, service.indexOf('\n  }\n', start));
};

/** How a decision and a return reach the document, as handed to the shared load (P6.0). */
const onChain = (): string => {
  const door = service.slice(service.indexOf('const ON_CHAIN: ChainDoor<'));
  const text = door.slice(0, door.indexOf('\n};\n'));
  expect(text.length, 'the scan found it').toBeGreaterThan(50);
  return text;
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

/** What tells somebody of an act, which waits for the commit. */
const TELLS =
  /audit[A-Za-z]*\(|notify[A-Za-z]*\(|announce[A-Za-z]*\(|\bemit\(|tellAfter[A-Za-z]*\(/;

describe('spec 9: one writer of an order’s status', () => {
  it('no file outside the feature reaches its repository, and only the index list its model', () => {
    expect(sources()).toContain(SERVICE);
    const outside = sources().filter((file) => !file.startsWith(FEATURE));
    expect(outside.filter((file) => read(file).includes('purchase-order.repository'))).toEqual([]);
    expect(
      outside.filter((file) => /\bAdministrationPurchaseOrderModel\b/.test(read(file))),
    ).toEqual(['administration-indexes.ts']);
  });

  it('inside the feature every write is the service’s but the signed copy’s and what goods receipts move, and the repository has five of its own', () => {
    const calls =
      /\brepository\.(create|updateById|moveStatus|cancelRemainderWrite|recordPrint|appendDecision|archiveRound|softDeleteById|restoreById|createManyUnordered)\(/;
    const links = /\brepository\.linkSignedCopy\(/;
    const arrives = /\brepository\.(moveReceived|storeReceipt)\(/;
    const raw = /\.(findOneAndUpdate|updateOne|updateMany|bulkWrite)\(/g;
    const feature = sources().filter((file) => file.startsWith(FEATURE));
    expect(feature.filter((file) => calls.test(read(file)))).toEqual([SERVICE]);
    expect(feature.filter((file) => links.test(read(file)))).toEqual([FILES]);
    expect(feature.filter((file) => arrives.test(read(file)))).toEqual([RECEIVING]);
    expect(feature.filter((file) => read(file).match(raw) !== null)).toEqual([REPOSITORY]);
    // A status, a draft's content and the copy's link go through the first; a print counts by the
    // second, the cancel of a remainder and the short-close cut by the third; and a goods receipt moves
    // its lines by the fourth, then says what arrived by the fifth.
    expect(repository.match(raw)).toEqual([
      '.findOneAndUpdate(',
      '.findOneAndUpdate(',
      '.findOneAndUpdate(',
      '.findOneAndUpdate(',
      '.updateOne(',
    ]);
    expect(service).not.toContain('AdministrationPurchaseOrderModel');
    // An order is never deleted: it ends in a status.
    expect(service).not.toMatch(/softDelete|restoreById/);
  });

  it('writes a status where an act of the table does: a create, a submission, a decision that settles, a return, an issue, a cancel, a short-close, and a posting that ends or reopens', () => {
    const statuses = (text: string) =>
      [...text.matchAll(/\bstatus: '(\w+)'/g)].map(([, status]) => status);
    const written = (act: string) => statuses(method(act));
    expect(statuses(service)).toHaveLength(8);
    expect(written('create')).toEqual(['draft']);
    expect(written('submit')).toEqual(['pendingApproval']);
    expect(written('decide')).toEqual(['approved', 'rejected']);
    expect(written('returnForAmendment')).toEqual(['draft']);
    expect(written('issue')).toEqual(['issued']);
    expect(written('cancel')).toEqual(['cancelled']);
    expect(written('close')).toEqual(['closed']);
    expect(statuses(read(RECEIVING))).toEqual(['closed', 'issued']);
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
    expect(method('loadFor')).toContain(
      'if (!from[before.status]) throw invalidTransition(before.status);',
    );
    expect(repository.split('status: { $in: statusesWhere(read.from) },')).toHaveLength(3);
    for (const [act, key, set] of [
      ['update', 'EDIT', 'PO_CONTENT_EDITABLE'],
      ['submit', 'CREATE', 'PO_CONTENT_EDITABLE'],
      ['issue', 'ISSUE', 'PO_ISSUABLE'],
      ['cancel', 'CLOSE', 'PO_CANCELLABLE'],
      ['close', 'CLOSE', 'PO_RECEIVABLE'],
      ['cancelRemainder', 'CLOSE', 'PO_REMAINDER_CANCELLABLE'],
    ] as const) {
      expect(method(act), act).toContain(
        `const { before, scope } = await this.loadFor(${key}, ${set}, id, input, ctx);`,
      );
    }
    expect(method('submit')).toContain('{ version: input.version, from: PO_CONTENT_EDITABLE },');
    expect(method('issue')).toContain('{ version: input.version, from: PO_ISSUABLE },');
    expect(method('issue')).toContain(
      'if (after === null) throw await this.moveMiss(id, PO_ISSUABLE, scope);',
    );
    expect(method('cancel')).toContain('{ version: input.version, from: PO_CANCELLABLE },');
    expect(method('cancel')).toContain('() => this.moveMiss(id, PO_CANCELLABLE, scope),');
    expect(method('close')).toContain('{ version: input.version, from: PO_RECEIVABLE },');
    expect(method('close')).toContain(
      'if (written === null) throw await this.moveMiss(id, PO_RECEIVABLE, scope);',
    );
    expect(method('cancelRemainder')).toContain(
      '{ version: input.version, from: PO_REMAINDER_CANCELLABLE },',
    );
    expect(helper('remainderMiss')).toContain(
      'if (!PO_REMAINDER_CANCELLABLE[current.status]) return invalidTransition(current.status);',
    );
    // A decision and a return, of what waits on one: as it is read, as it is written, and as a miss.
    expect(onChain()).toContain('pending: PO_APPROVAL_PENDING,');
    expect(repository).toContain(
      'protected readonly awaitingDecision = statusesWhere(PO_APPROVAL_PENDING);',
    );
    for (const act of ['decide', 'returnForAmendment']) {
      expect(method(act), act).toContain(
        '() => this.moveMiss(id, PO_APPROVAL_PENDING, scope, approvalNotPending),',
      );
    }
  });

  it('a goods receipt writes an issued order alone, and what goes back the status it was read in (P5 plan §7.8, §7.9)', () => {
    const receiving = read(RECEIVING);
    expect(receiving).toContain('status: { $in: statusesWhere(PO_RECEIVABLE) },');
    expect(receiving).toContain('{ status: before.status, ...everyLineHolds(moves,');
    // No scope, for whoever posts need not reach the buyer's branch; and the version rises once, with
    // the lines, so whoever read the order meanwhile is refused, and one posting is one version.
    const writes = repository.slice(
      repository.indexOf('  async inTransaction('),
      repository.indexOf('  async appendDecision('),
    );
    expect(writes.match(/this\.baseFilter\(\w+,/g)).toEqual([
      'this.baseFilter(undefined,',
      'this.baseFilter(undefined,',
    ]);
    expect(writes.match(/__v[^,}]*/g)).toEqual(['__v: 1 ']);
    expect(writes).toMatch(/async storeReceipt\([\s\S]*\{ \$set: set \}, \{ session \}\)/);
    // Nor for whoever drafts one, who is told of an order that sends something to a store of theirs, and
    // of its status after that (P5 plan §4.2).
    const drafted = repository.slice(repository.indexOf('  async forReceiving('));
    expect(drafted).toContain(
      '.findOne(this.baseFilter(undefined, { _id: new Types.ObjectId(id) }))',
    );
    expect(drafted).not.toMatch(/status/);
  });

  it('what is due at a store is asked of issued orders by where each line goes, never by who bought it, and says no price (P5 plan §4.1, §9.3)', () => {
    const start = repository.indexOf('  async linesDue(');
    const due = repository.slice(start, repository.indexOf('\n  }\n', start));
    expect(due).toContain('$match: this.baseFilter(undefined, {');
    // The reader's own selector, moved to the line, beside the branches they write in whole: the second
    // is within the first today, and neither stands for the other.
    expect(due).toContain("branchScopeMatchOn(scope, 'lines.deliveryBranchId'),");
    expect(due).toContain("{ 'lines.deliveryBranchId': { $in: branches.map(");
    // Of the orders, and again of each of their lines: an order may go to stores of several branches.
    expect(due).toMatch(
      /\$and: \[\s*within,\s*\{ status: \{ \$in: statusesWhere\(PO_RECEIVABLE\) \} \},/,
    );
    expect(due).toMatch(/\{ \$unwind: '\$lines' \},\s*\{ \$match: within \},/);
    const copied = repository.slice(
      repository.indexOf('const LINE_DUE_FIELDS = ['),
      repository.indexOf('type DecidedStep'),
    );
    expect(`${copied}${due}`).not.toMatch(/Minor|currency/);
  });

  it('the late deliveries’ page is of the orders that still receive and have a date, after the cursor, in `_id` order, 100 rows, unscoped (P5 plan §11.2)', () => {
    expect(repository).toContain('export const LATE_ORDER_PAGE = 100;');
    const start = repository.indexOf('  async datedAfter(');
    const page = repository.slice(start, repository.indexOf('\n  }\n', start));
    expect(page).toContain('this.baseFilter(undefined, {');
    expect(page).toContain('status: { $in: statusesWhere(PO_RECEIVABLE) },');
    expect(page).toContain('expectedDeliveryAt: { $ne: null },');
    expect(page).toContain('...(lastId === null ? {} : { _id: { $gt: lastId } }),');
    expect(page).toContain('.sort({ _id: 1 })');
    expect(page).toContain('.limit(LATE_ORDER_PAGE)');
    expect(page).not.toMatch(/\.skip\(/);
  });

  it('no filter spells a status: the repository names none, and each question its own set', () => {
    for (const status of ADMINISTRATION_PURCHASE_ORDER_STATUSES) {
      expect(repository, status).not.toContain(`'${status}'`);
    }
    for (const [question, set] of [
      ['namesItem', 'PO_LOCKS_ITEM_UNIT'],
      ['namesWarehouse', 'PO_HOLDS_WAREHOUSE'],
      ['recordPrint', 'PO_PRINTS_RECORD'],
    ] as const) {
      const body = repository.slice(repository.indexOf(`  async ${question}(`));
      expect(body.slice(0, body.indexOf('\n  }\n')), question).toContain(
        `status: { $in: statusesWhere(${set}) },`,
      );
    }
    // A cancelled order has a paper only where it was approved first (§8.3).
    const count = repository.slice(repository.indexOf('  async recordPrint('));
    expect(count.slice(0, count.indexOf('\n  }\n'))).toContain('approvedAt: { $ne: null },');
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

  it('neither an edit nor a submission changes the award, the supplier it names, or the branch', () => {
    for (const act of ['update', 'submit']) {
      const body = method(act);
      expect(body, act).not.toMatch(/\b(rfqId|quotationId|supplierId|branchId|departmentId):/);
      expect(body, act).toContain('branch: await branchSnap(String(before.branchId)),');
    }
  });
});

describe('spec 10: every write is version-checked, and answers in one order (P4 plan §4.2)', () => {
  it('every write carries the body’s version and the act’s own scope', () => {
    const updates = service.split('repository.updateById(').slice(1);
    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatch(
      /^id, set, \{\s*by: ctx\.userId,\s*version: input\.version,\s*scope,/,
    );
    const conditional = [
      ...service.matchAll(
        /repository\.(moveStatus|cancelRemainderWrite|appendDecision|archiveRound)\(([\s\S]*?)\n {4,8}\)[,;]/g,
      ),
    ];
    expect(conditional.map((write) => write[1])).toEqual([
      'moveStatus',
      'appendDecision',
      'archiveRound',
      'moveStatus',
      'moveStatus',
      'cancelRemainderWrite',
      'cancelRemainderWrite',
    ]);
    // Every one in its act's transaction but the issue's, which writes the order alone.
    expect(conditional.map(([, , sent]) => /\n\s*session,$/.test(sent ?? ''))).toEqual([
      true,
      true,
      true,
      false,
      true,
      true,
      true,
    ]);
    for (const [, name, sent] of conditional) {
      expect(sent, name).toMatch(
        /^\s*id,\s*\{ version: input\.version[\s\S]*ctx\.userId,\s*scope,(\s*session,)?$/,
      );
      // The chain's two hold the round's length too, so nothing lands on a round that moved on.
      if (name === 'appendDecision' || name === 'archiveRound') {
        expect(sent, name).toContain('entries: before.approvalSteps.length');
      }
    }
    for (const write of ['moveStatus', 'cancelRemainderWrite']) {
      const body = repository.slice(repository.indexOf(`  async ${write}(`));
      const filter = /this\.baseFilter\(scope, \{([\s\S]*?)\}\),\n/.exec(body)?.[1];
      expect(filter, write).toContain('__v: read.version,');
    }
  });

  it('an order is loaded, reached, in its status and at its version, in that order', () => {
    inOrder(helper('reached'), [
      'repository.findById(id, scope)',
      'throw new NotFoundError(',
      'keyReachesBranch(ctx, key,',
    ]);
    inOrder(method('loadFor'), [
      'this.reached(key, id, ctx)',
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
      'draftOf(wanted, storedLineIds, charges, beside)',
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

  it('a submission is judged whole, then finds its band and its chain, then writes, and is told after', () => {
    const submit = method('submit');
    inOrder(submit, [
      'this.loadFor(',
      'this.toSubmit(before, submittedAt)',
      'bandFor(policyBandsOf(await policy.ensure()), money.totalMinor)',
      'purchaseOrderApprovalType(band.approvalBand)',
      'chainForSubmission(',
      'approvalUnitOf(before)',
      "barredFrom({ ...before, submittedBy: ctx.userId }, 'decide')",
      'repository.ensureCollection()',
      'rfqsReady()',
      'administrationPurchaseRequestService.ready()',
      'ensureSeriesCounter(numbering.series)',
      "runAdministrationHook('purchaseOrder.submit.beforeWrite')",
      'unitOfWork(written)',
      'auditPurchaseOrderSubmitted(',
      'notifyAwaitingDecision(after, approvers)',
      'announcePurchaseOrderSubmitted(',
    ]);
    // What a draft lacks is answered with what its lines are refused for, and before what they name.
    inOrder(helper('toSubmit'), [
      'this.offerBehind(doc)',
      'notSelectedRefusal()',
      'this.linesFrom(',
      'submissionProblems(doc, chosen.quotation.validUntil, cairoYmd(at))',
      'this.supplierNow(',
      'inactiveReferencesRefusal(',
    ]);
    // One clock: the day it is judged on, the stamp, and the year its number is of.
    expect(submit.match(/new Date\(\)/g)).toHaveLength(1);
    expect(submit).toContain("documentNumberAt('purchaseOrder', submittedAt)");
  });

  it('a submission numbers, moves the order, touches its RFQ, counts the offers, then claims, in one transaction (P4 plan §7.8)', () => {
    const submit = method('submit');
    const [writes = '', after = ''] = submit.split('done = await unitOfWork(written);');
    inOrder(writes.slice(writes.indexOf('const written = async (')), [
      'nextNumber(key, session)',
      'repository.moveStatus(',
      'if (after === null) throw new StaleDocumentError();',
      'touchAwarded(rfqId, session)',
      'repository.ofRfq(rfqId, session)',
      'if (holdsMoreThanOffered(after, quotation.lines, orders)) throw new StaleDocumentError();',
      // Each request it wrote is told, and its RFQ on the RFQ's own branch (P4 plan §10.1).
      'claimed: { held, requests: await claimPurchaseRequestLines(held, session) }',
    ]);
    // Nothing is told inside it: what it says may yet be taken back, and it may run more than once.
    expect(writes).not.toMatch(TELLS);
    // Only what lost to another act is read again, whole; whatever that finds, or the loss itself, is
    // the answer, and nothing is told of it.
    inOrder(after, [
      'if (!(missed instanceof StaleDocumentError)) throw missed;',
      'this.loadFor(CREATE, PO_CONTENT_EDITABLE, id, input, ctx)',
      'this.toSubmit(now.before, submittedAt)',
      'throw missed;\n    }',
      'auditPurchaseOrderSubmitted(before, after, claimed, String(award.branchId))',
    ]);
    // A number is taken once, and given back by no act.
    expect(submit).toMatch(
      /before\.number === null \? documentNumberAt\('purchaseOrder', submittedAt\) : null;/,
    );
    expect(service.match(/\bnextNumber\(/g)).toHaveLength(1);
  });

  it('an issue judges the status alone, writes the order once, and is told after (design §5.6)', () => {
    const issue = method('issue');
    inOrder(issue, [
      'this.loadFor(',
      'repository.ensureCollection()',
      "runAdministrationHook('purchaseOrder.issue.beforeWrite')",
      'repository.moveStatus(',
      'this.moveMiss(',
      'auditPurchaseOrderIssued(',
      'notifyOrdered(requestsHeldBy(after))',
      'announcePurchaseOrderIssued(',
    ]);
    expect(issue).not.toMatch(/linesFrom|toSubmit|supplierNow|refuseIf/);
  });

  it('a print answers whether there is a paper, then counts it, and composes it of what the count answered (P4 plan §8.3)', () => {
    const print = method('print');
    inOrder(print, [
      'this.reached(PRINT, id, ctx)',
      'if (kind === null) throw printRefusal();',
      "if (kind === 'preview') {",
      'return purchaseOrderPaper(before, signatories, null);',
      'repository.ensureCollection()',
      "runAdministrationHook('purchaseOrder.print.beforeWrite')",
      'repository.recordPrint(id, new Date(), scope)',
      'auditPurchaseOrderPrinted(printed)',
      'return purchaseOrderPaper(printed, printed.signatories, printed.printCount);',
    ]);
    // It raises no version, so it refuses nobody who has the record open.
    const count = repository.slice(repository.indexOf('  async recordPrint('));
    expect(count.slice(0, count.indexOf('\n  }\n'))).not.toContain('__v');
  });

  it('a cancel asks its reason after the load, writes the order once, asks what stands on an issued one in the same transaction, and is told after', () => {
    const cancel = method('cancel');
    inOrder(cancel, [
      'this.loadFor(',
      'cancelReasonRefusal(',
      'repository.ensureCollection()',
      "runAdministrationHook('purchaseOrder.cancel.beforeWrite')",
      'this.writeAndGiveBack(',
      'repository.moveStatus(',
      "endRefusal('cancel',",
      'this.moveMiss(',
      'auditPurchaseOrderCancelled(',
      'this.tellAfterCancel(before, after)',
    ]);
    // Of an order that was never sent there is nothing to ask, nor of one the write missed (P5 plan §7.10).
    expect(cancel).toMatch(
      /if \(written !== null && PO_RECEIVABLE\[before\.status\]\) \{\s*refuseIf\(endRefusal\('cancel', await purchaseOrderReceiptsOf\(id, session\)\)\);\s*\}/,
    );
    // A draft's cancel is no event, and is told to nobody.
    inOrder(helper('tellAfterCancel'), [
      'if (PO_CONTENT_EDITABLE[before.status]) return;',
      // The cancel stands though whom to tell could not be read.
      'notifyCancelled(after, (await purchaseOrderApprovers(after).catch(() => null)) ?? [])',
      'notifyOrderCancelled(',
      'announcePurchaseOrderCancelled(',
    ]);
  });

  it('a short-close writes the order closed, asks what stands on it, then settles its requests, in one transaction, and is told after (P5 plan §7.10)', () => {
    const close = method('close');
    const [before = '', rest = ''] = close.split('await unitOfWork(async (session) => {');
    inOrder(before, [
      'this.loadFor(',
      'repository.ensureCollection()',
      'administrationPurchaseRequestService.ready()',
      "runAdministrationHook('purchaseOrder.close.beforeWrite')",
    ]);
    const [inside = '', after = ''] = rest.split('\n    });\n');
    inOrder(inside, [
      // The instant is the attempt's, for the callback may run again.
      'const at = new Date();',
      'repository.cancelRemainderWrite(',
      'throw await this.moveMiss(',
      "refuseIf(endRefusal('close', await purchaseOrderReceiptsOf(id, session)));",
      'settlePurchaseRequests(',
    ]);
    expect(inside).not.toMatch(TELLS);
    expect(before).not.toContain('new Date()');
    // All it held is settled, what is cut of it given back; and it leaves the remainder's stamps alone.
    expect(inside).toMatch(
      /\{ held: heldSourcesOf\(before\), givenBack \},\s*\{ stillClaimed: openClaimsOf, at \},\s*session,/,
    );
    expect(inside).toContain("receiptStatus: 'fullyReceived',");
    expect(close).not.toMatch(/remainderCancel|totalMinor|giveBackPurchaseRequestLines/i);
    inOrder(after, [
      'auditPurchaseOrderShortClosed(',
      'auditPurchaseRequestClosed(',
      // Every request it cites, those that nothing came back to among them.
      'signalPurchaseRequests(citedRequestIds(before.lines))',
      // And told to the requesters of what came back alone (§11.1).
      'await notifyDeliveryEnded(requestsOf(givenBack));',
      'announcePurchaseOrderClosed(before, after)',
      'announcePurchaseRequestClosed(',
    ]);
  });

  it('those told of what an order held are found by the request, not by the line of it', () => {
    expect(service).toContain(
      'held.map(({ purchaseRequestId }) => purchaseRequestId);\n\n/** The requests an order holds',
    );
  });

  it('the record names as closed the requests it still holds something of, while it is to receive (P5 plan §6.12)', () => {
    // One whose whole part went back has nothing on the order that could be ordered again.
    expect(service).toContain(
      'PO_RECEIVABLE[doc.status] ? closedRequestNumbers(requestsHeldBy(doc)) : [],',
    );
    expect(service.match(/closedRequestNumbers\(/g)).toHaveLength(1);
  });

  it('a cancel of what is left is judged after the load, raises the lines’ counters alone, and is no event (P4 plan §4.2)', () => {
    const act = method('cancelRemainder');
    inOrder(act, [
      'this.loadFor(',
      'remainderRefusal(before.lines, input.lines, await this.endsBy(before, input.lines))',
      'repository.ensureCollection()',
      'administrationPurchaseRequestService.ready()',
      "runAdministrationHook('purchaseOrder.cancelRemainder.beforeWrite')",
      'this.writeAndGiveBack(',
      'releasedSourcesOf(before.lines, cut)',
      'repository.cancelRemainderWrite(',
      'this.remainderMiss(id, input, scope)',
      'auditPurchaseOrderRemainderCancelled(',
      // Only on a request that has closed is it lost: any other can be ordered again (P5 plan §11.1).
      'await notifyDeliveryEndedOfClosed(requestsOf(given.held));',
    ]);
    expect(act).not.toMatch(/announce|status:|totalMinor/i);
    // The goods receipts are asked only where the cut would leave nothing to come.
    inOrder(helper('endsBy'), [
      'if (!PO_RECEIVABLE[status] || !leavesNothingToCome(lines, sent)) return',
      'purchaseOrderReceiptsOf(String(_id))',
    ]);
    // The write holds that each line has the room, whatever was read before it, and names no status.
    const write = repository.slice(repository.indexOf('  async cancelRemainderWrite('));
    const body = write.slice(0, write.indexOf('\n  }\n'));
    expect(body).toContain("...everyLineHasRoom(change.cuts, 'cancelledQty', 'receivedQty'),");
    expect(body).toContain('$inc: { ...inc, __v: 1 },');
    expect(body).toMatch(/\$set: \{ \.\.\.change\.set, updatedBy: new Types\.ObjectId\(by\) \}/);
    inOrder(helper('remainderMiss'), [
      'new NotFoundError(',
      'PO_REMAINDER_CANCELLABLE[current.status]',
      'this.endsBy(current, lines)',
      'remainderRefusal(current.lines, lines, endsBy) ?? new StaleDocumentError()',
    ]);
  });

  it('a decision and a return are loaded under `.approve`, then the override, and neither asks a key to reach the branch', () => {
    // The load is every approval document's since P6.0: `shared/decision-steps.spec.ts` holds its order.
    expect(onChain()).toContain('approve: APPROVE,');
    expect(onChain()).toContain('find: (id, scope) => repository.findById(id, scope),');
    // A rung may be held at a level below the branch (P4 plan §4.2).
    expect(read(ACTS)).toContain('for (const key of [door.approve, APPROVAL_OVERRIDE]) {');
    expect(read(ACTS)).not.toContain('keyReachesBranch');
  });

  it('a decision answers the pairs, its reason, then the engine once, and writes what it answered', () => {
    inOrder(method('decide'), [
      'await loadOnChain(ON_CHAIN, id, input, ctx)',
      "separationOfDutiesRefusal(before, ctx.userId, 'decide')",
      'rejectionReasonRefusal(input)',
      'purchaseOrderSubject(before)',
      'decideOnChain(',
      'storedEntriesOf(',
      'repository.ensureCollection()',
      "runAdministrationHook('purchaseOrder.decide.beforeWrite')",
      'this.writeAndGiveBack(',
      'repository.appendDecision(',
      'auditPurchaseOrderDecided(',
      'this.tellAfterDecision(after)',
    ]);
    inOrder(helper('tellAfterDecision'), [
      'notifyApproved(',
      'announcePurchaseOrderApproved(',
      'notifyRejected(',
      'announcePurchaseOrderRejected(',
      // Whom it tells, and when nobody: `shared/decision-steps.spec.ts`.
      'await tellNextRung(doc, {',
      'approversOf: purchaseOrderApprovers,',
      'awaiting: notifyAwaitingDecision,',
      'stuck: notifyStuck,',
    ]);
    expect(service.match(/\bdecideOnChain\(/g)).toHaveLength(1);
  });

  it('a return answers pair A1, then the reader’s place on the chain, then its write', () => {
    inOrder(method('returnForAmendment'), [
      'await loadOnChain(ON_CHAIN, id, input, ctx)',
      "separationOfDutiesRefusal(before, ctx.userId, 'return')",
      'trailOnChain(await purchaseOrderSubject(before), ctx)',
      'approvalNotYourStep()',
      'repository.ensureCollection()',
      "runAdministrationHook('purchaseOrder.return.beforeWrite')",
      'this.writeAndGiveBack(',
      'repository.archiveRound(',
      'auditPurchaseOrderReturned(',
      'notifyReturned(after)',
    ]);
  });

  it('what an order held goes back in the transaction that ends it, and a miss throws there (P4 plan §7.5)', () => {
    // The submission's own, the short-close's, which settles what it gives back, and this one.
    expect(service.match(/\bunitOfWork\(/g)).toHaveLength(3);
    const write = helper('writeAndGiveBack');
    expect(write).not.toMatch(TELLS);
    inOrder(write, [
      'unitOfWork(async (session)',
      'await write(session)',
      'if (after === null) throw await miss();',
      'giveBackPurchaseRequestLines(held, session)',
    ]);
    // The requests that were written reach the audit, which signals each requester's screen.
    expect(write).toContain(
      'given: { held, requests: await giveBackPurchaseRequestLines(held, session) },',
    );
    // The rejection alone gives back of a decision; a return and a cancel always do.
    expect(method('decide')).toContain(
      "settled.status === 'rejected' ? heldSourcesOf(before) : [],",
    );
    for (const act of ['returnForAmendment', 'cancel']) {
      expect(method(act), act).toMatch(/this\.writeAndGiveBack\(\s*heldSourcesOf\(before\),/);
    }
    // The submission alone claims, and no draft's act writes a request or an RFQ.
    for (const claims of ['touchAwarded', 'claimPurchaseRequestLines']) {
      expect(service.match(new RegExp(`\\b${claims}\\(`, 'g')), claims).toHaveLength(1);
      expect(method('submit'), claims).toContain(`${claims}(`);
    }
    for (const act of ['create', 'update']) {
      expect(method(act), act).not.toMatch(/writeAndGiveBack|heldSourcesOf/);
    }
  });
});
