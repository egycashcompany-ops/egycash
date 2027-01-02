// The purchase request's source-scan guards (design §5.16 specs 9 to 13; P2 plan §12.1). Each
// holds a rule no type can: a status written from a second place, a write that skips its version,
// a decision that skips its pairs, the engine asked a question the host must not ask, or a content
// write that could reach a request already ended. P2.2 wrote the draft's; P2.3 adds the
// submission's conditional write, the repository's like every other, and its transaction — the
// number first, nothing announced inside it; P2.6 adds the file links, which write the list alone;
// P2.4 adds the chain's write — the decision's append and the return's — held to the version, the
// pending set and the round as read, its status the service's, and spec 11's pairs; P2.5 adds the
// cancel — a draft's through the draft's versioned update, one past draft through its own write,
// held to the version, the cancellable set and nothing ordered — and its order of checks. P3.2 adds
// the RFQs that still hold an approved request, the last of those checks. P4.3 adds what orders move
// of an approved request, from one file, and the cancel of what is left of it. P5.5 adds the two acts
// that close a request, and nothing else that does.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ADMINISTRATION_PURCHASE_REQUEST_STATUSES, CONTENT_EDITABLE } from '@ecms/contracts';
import { describe, expect, it } from 'vitest';
import { statusesWhere, transitionsFrom } from '../../shared/lifecycle';
import { PURCHASE_REQUEST_TRANSITIONS } from './purchase-request-lifecycle';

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
const FEATURE = 'procurement/purchase-requests/';
const SERVICE = `${FEATURE}purchase-request.service.ts`;
const REPOSITORY = `${FEATURE}purchase-request.repository.ts`;
/** The chain's writes, every approval document's (P4.1). */
const HOST = '../../platform/approval-hosts/document.ts';
const FILES = `${FEATURE}purchase-request-files.ts`;
const LEAVERS = `${FEATURE}purchase-request-leavers.ts`;
const PROGRESS = `${FEATURE}purchase-request-progress.ts`;

/**
 * Each call of `callee` in `source`, from its name to the parenthesis that closes it — the
 * arguments read whole, however the call is indented or wrapped.
 */
const callsOf = (source: string, callee: string): string[] =>
  [...source.matchAll(new RegExp(`${callee.replace(/[.$]/g, '\\$&')}\\(`, 'g'))].map((match) => {
    let depth = 0;
    for (let at = match.index + match[0].length - 1; at < source.length; at += 1) {
      if (source[at] === '(') depth += 1;
      else if (source[at] === ')' && --depth === 0) return source.slice(match.index, at + 1);
    }
    return source.slice(match.index);
  });

describe('the scan', () => {
  it('reads the module’s sources at all — a scan that matched nothing would pass', () => {
    expect(sources().length).toBeGreaterThan(30);
    expect(sources()).toContain(SERVICE);
  });
});

describe('spec 9: one writer of a request’s status', () => {
  it('no file outside the feature reaches its repository, and only the index list its model', () => {
    const repository = sources().filter(
      (file) => !file.startsWith(FEATURE) && read(file).includes('purchase-request.repository'),
    );
    expect(repository).toEqual([]);
    const model = sources().filter(
      (file) =>
        !file.startsWith(FEATURE) && /\bAdministrationPurchaseRequestModel\b/.test(read(file)),
    );
    expect(model).toEqual(['administration-indexes.ts']);
  });

  it('inside the feature, every write of a request is the service’s — but the file links’ and a leaver’s drafts’', () => {
    const writes =
      /\brepository\.(create|updateById|softDeleteById|restoreById|createManyUnordered)\(|\.(findOneAndUpdate|updateOne|updateMany|bulkWrite)\(/;
    const writers = sources()
      .filter((file) => file.startsWith(FEATURE))
      .filter((file) => writes.test(read(file)));
    // The repository writes for one caller: the file links (P2.6), below.
    expect(writers).toEqual([REPOSITORY, SERVICE]);
    // One file hands the repository on: the cancel of a leaver's drafts is written for both kinds of request at
    // once, in `shared/leaver-drafts.ts`, whose own spec holds what it writes (P6.7).
    const handed = sources()
      .filter((file) => file.startsWith(FEATURE))
      .filter((file) => /: administrationPurchaseRequestRepository\b/.test(read(file)));
    expect(handed).toEqual([LEAVERS]);
  });

  it('the repository’s own writes are the two cancels’, what orders move and the file links’, and the chain’s is every approval document’s (P2.4–P2.6; P4.1; P4.3)', () => {
    const repository = read(REPOSITORY);
    expect(
      repository.match(/\.findOneAndUpdate\(/g),
      'the cancel write, the remainder’s, the orders’ move, the link write',
    ).toHaveLength(4);
    expect(repository.match(/\.(updateOne|updateMany|bulkWrite)\(/g), 'the order status').toEqual([
      '.updateOne(',
    ]);
    expect(repository).toContain(
      'extends ApprovalHostRepository<AdministrationPurchaseRequestDoc>',
    );
    const host = read(HOST);
    expect(host.match(/\.findOneAndUpdate\(/g), 'the chain write').toHaveLength(1);
    expect(host.slice(host.indexOf('private async chainWrite('))).toMatch(/\.findOneAndUpdate\(/);
    // Whatever status the chain's write sets is the service's: neither repository names one.
    expect(host).toMatch(/\$set: \{ \.\.\.change\.set, /);
    expect(host).not.toMatch(/status: '/);
    const chain = repository.slice(
      repository.indexOf('async appendDecision('),
      repository.indexOf('private async linkWrite('),
    );
    expect(chain).toContain('this.appendToRound(');
    expect(chain).toContain('this.archiveAndSet(');
    expect(chain).not.toMatch(/status: '/);
    const callers = sources()
      .filter((file) => file.startsWith(FEATURE))
      .filter((file) => /\brepository\.(appendDecision|archiveRound)\(/.test(read(file)));
    expect(callers).toEqual([SERVICE]);
  });

  it('the cancel’s write sets what the service hands it, for the service alone (P2.5)', () => {
    const repository = read(REPOSITORY);
    const cancel = repository.slice(
      repository.indexOf('async cancelWrite('),
      repository.indexOf('async cancelRemainderWrite('),
    );
    expect(cancel).toMatch(/\.findOneAndUpdate\(/);
    // Whatever status it sets is the service's: the repository names none.
    expect(cancel).toMatch(/\$set: \{ \.\.\.set, updatedBy: new Types\.ObjectId\(by\) \}/);
    expect(cancel).not.toMatch(/status: '/);
    const callers = sources()
      .filter((file) => file.startsWith(FEATURE))
      .filter((file) => /\brepository\.cancelWrite\(/.test(read(file)));
    expect(callers).toEqual([SERVICE]);
  });

  it('the remainder’s cancel, what orders move and the order status spell no status: each sets what it is handed (P4.3; P5.5)', () => {
    const repository = read(REPOSITORY);
    const slice = (from: string, to: string) =>
      repository.slice(repository.indexOf(from), repository.indexOf(to));
    const remainder = slice('async cancelRemainderWrite(', 'async moveOrdered(');
    expect(remainder).toMatch(
      /\$set: \{ \.\.\.change\.set, updatedBy: new Types\.ObjectId\(by\) \}/,
    );
    // What the service may hand it is typed, and a status only with the day it closed on.
    expect(slice('export type RemainderSet', 'export type ReturnSet')).toMatch(
      /Partial<Pick<AdministrationPurchaseRequestDoc, 'status' \| 'closedAt'>>;/,
    );
    const moved = slice('async moveOrdered(', 'async storeOrderStatus(');
    expect(moved).toMatch(/\{ \$inc: \{ \.\.\.inc, __v: 1 \} \}/);
    expect(moved).not.toMatch(/\$set/);
    const stored = slice('async storeOrderStatus(', 'async appendDecision(');
    expect(stored).toMatch(/\{ \$set: set \}, \{ session \}/);
    // Right after the move, which raised the version: a second time would cost its reader a 409.
    expect(stored).not.toMatch(/__v|\$inc/);
    for (const write of [remainder, moved, stored]) expect(write).not.toMatch(/status: '/);
    // Under whatever name a file imports it: the desk's is the repository's own.
    const callersOf = (write: RegExp) =>
      sources()
        .filter((file) => file.startsWith('procurement/'))
        .filter((file) => write.test(read(file)));
    // An order has a remainder of its own, and a repository of its own that cancels it (P4.7).
    expect(callersOf(/[rR]epository\.cancelRemainderWrite\(/)).toEqual([
      'procurement/purchase-orders/purchase-order.service.ts',
      SERVICE,
    ]);
    expect(callersOf(/[rR]epository\.(moveOrdered|storeOrderStatus)\(/)).toEqual([PROGRESS]);
  });

  it('two acts close a request, each only where nothing is left to buy and no order claims it (P5 plan §7.11)', () => {
    const closes = /status: 'closed'(?= as const| \})/g;
    const closers = sources().filter((file) => file.startsWith(FEATURE) && closes.test(read(file)));
    closes.lastIndex = 0;
    expect(closers).toEqual([PROGRESS, SERVICE]);
    for (const file of closers) {
      const [write, ...others] = read(file).match(/\.\.\.\(closes && \{[^}]*\}\)/g) ?? [];
      expect([write, others], file).toEqual([
        "...(closes && { status: 'closed' as const, closedAt: at })",
        [],
      ]);
      expect(read(file).match(closes), file).toHaveLength(1);
      expect(read(file), file).toContain('closeCondition({ lines');
    }
    // The settlement judges the lines its own writes answered, and asks of claims after them.
    const settle = read(PROGRESS);
    const at = [
      'await returnTo(id, back, session)',
      'PR_SOURCEABLE[status] && closeCondition(',
      'await stillClaimed(bought, session)',
      'await repository.storeOrderStatus(id, set, session)',
    ].map((step) => settle.indexOf(step, settle.indexOf('export const settlePurchaseRequests')));
    expect(at.every((place) => place > 0)).toBe(true);
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });

  it('one file moves what is ordered of a line: nowhere else is `orderedQty` written but on a draft’s line, as it was or at 0 (P4 plan §7.5)', () => {
    // A write names the counter whole in quotes, as the helper's argument; at the end of a path, as
    // a key; or as a key with a value. A read names it after a dot, or as the key of a query (`$gt`,
    // `$gte`), or copies a line's as it is.
    const writes =
      /'orderedQty'|\.orderedQty['"`]\]?: [^,}\n]+|orderedQty: (?!\{ \$|number|line\.orderedQty\s*[,}\n])[^,}\n]+/g;
    for (const write of [
      "{ $inc: { 'lines.$[line].orderedQty': 1 } }",
      '{ $inc: { [`lines.${i}.orderedQty`]: qty } }',
      '{ ...line, orderedQty: line.orderedQty + 1 }',
      '{ ...line, orderedQty: 4 }',
    ]) {
      expect(write.match(writes), write).toHaveLength(1);
    }
    for (const read of [
      'line.orderedQty > 0',
      '{ orderedQty: { $gt: 0 } }',
      '{ qty: line.qty, orderedQty: line.orderedQty }',
      'orderedQty: line.orderedQty,',
      'orderedQty: number;',
    ]) {
      expect(read.match(writes), read).toBeNull();
    }
    // The lines' arithmetic is every request's, in a shared file (P6.0): it writes none of it either.
    const found = sources()
      .filter((file) => file.startsWith('procurement/') || file === 'shared/line-cuts.ts')
      .flatMap((file) => (read(file).match(writes) ?? []).map((text) => `${file}: ${text}`))
      .filter((text) => !text.includes('.model.ts: '));
    expect(found.map((text) => text.trimEnd()).sort()).toEqual([
      // What a claim raises, the room its filter asks for, and what a release's asks to be there; then
      // what a release lowers, of an approved request and of a closed one (P5.5).
      `${PROGRESS}: 'orderedQty'`,
      `${PROGRESS}: 'orderedQty'`,
      `${PROGRESS}: 'orderedQty'`,
      `${PROGRESS}: orderedQty: -1`,
      `${PROGRESS}: orderedQty: -1`,
      `${SERVICE}: orderedQty: line.kept?.orderedQty ?? 0`,
    ]);
    // The one write moves whatever counters it is handed.
    expect(
      callsOf(read(REPOSITORY), 'counterMoves').filter((c) => !c.includes("'cancelledQty'")),
    ).toEqual(['counterMoves(counter, moves)']);
    expect(callsOf(read(PROGRESS), 'everyLineHasRoom')).toEqual([
      "everyLineHasRoom(moves, 'orderedQty', 'cancelledQty')",
    ]);
    expect(callsOf(read(PROGRESS), 'everyLineHolds')).toEqual([
      "everyLineHolds(moves, 'orderedQty')",
    ]);
  });

  it('what orders move is written in the order’s own transaction, and never outside one (P4.3)', () => {
    const progress = read(PROGRESS);
    // A claim, and a give-back to an approved request or to one that has closed; then what each leaves,
    // and what a settlement does.
    for (const [write, times] of [
      ['repository.moveOrdered', 3],
      ['repository.storeOrderStatus', 2],
    ] as const) {
      const calls = callsOf(progress, write);
      expect(calls, write).toHaveLength(times);
      for (const call of calls) expect(call, write).toMatch(/,\s*session,?\s*\)$/);
    }
    // The session is no option a caller may forget: every act takes it, and none opens one.
    expect(progress.match(/ {2}session: ClientSession,\n\): Promise</g)).toHaveLength(5);
    expect(progress).not.toMatch(/unitOfWork\(|startSession/);
  });

  it('what an order says of its requests, and the signals its end sends them, are read under no scope (P5 plan §6.12, §10.1)', () => {
    // Whoever reads an order need not reach its requests' branches: what cannot be ordered again, and
    // whose pages are to be read again, does not depend on the reader.
    const service = read(SERVICE);
    for (const name of ['closedRequestNumbers', 'signalPurchaseRequests']) {
      const start = service.indexOf(`export const ${name} = async (ids: readonly string[])`);
      expect(start, name).toBeGreaterThan(0);
      expect(callsOf(service.slice(start), 'repository.findByIds')[0], name).toBe(
        'repository.findByIds(ids)',
      );
    }
  });

  it('the file links write the list and never the status (P2.6)', () => {
    const repository = read(REPOSITORY);
    const link = repository.slice(repository.indexOf('private async linkWrite('));
    expect(link).toMatch(/\.findOneAndUpdate\(/);
    // Its two callers change the list alone, and the write itself sets only who wrote and moves
    // the version: no status is ever written here.
    expect([...repository.matchAll(/\{ \$(push|pull): \{ attachments: /g)]).toHaveLength(2);
    expect(link).toMatch(
      /\{ \.\.\.change, \$set: \{ updatedBy: new Types\.ObjectId\(by\) \}, \$inc: \{ __v: 1 \} \}/,
    );
    // And inside the feature, only the request's files call them.
    const callers = sources()
      .filter((file) => file.startsWith(FEATURE))
      .filter((file) => /\brepository\.(pushAttachment|pullAttachment)\(/.test(read(file)));
    expect(callers).toEqual([FILES]);
  });
});

describe('spec 10: every write is version-checked or status-filtered', () => {
  const service = read(SERVICE);

  it('every `updateById` carries the body’s version — the edit’s, the submission’s and a draft’s cancel', () => {
    const calls = callsOf(service, 'repository.updateById');
    expect(calls.length, 'the scan found the edit, the submission and the draft’s cancel').toBe(3);
    for (const call of calls) expect(call).toMatch(/version: input\.version/);
  });

  it('the cancel’s write holds the version, the cancellable set and nothing ordered in its filter (P2.5)', () => {
    const repository = read(REPOSITORY);
    const filter = /async cancelWrite\([\s\S]*?this\.baseFilter\(scope, \{([\s\S]*?)\}\),\n/.exec(
      repository,
    )?.[1];
    expect(filter, 'the scan read the filter').toBeDefined();
    expect(filter).toMatch(/__v: version/);
    expect(filter).toMatch(/status: \{ \$in: statusesWhere\(PR_CANCELLABLE\) \}/);
    // OD-28 A: a cancel while nothing is ordered — an order that lands first makes it miss.
    expect(filter).toMatch(
      /lines: \{ \$not: \{ \$elemMatch: \{ orderedQty: \{ \$gt: 0 \} \} \} \}/,
    );
    const [call] = callsOf(service, 'repository.cancelWrite');
    expect(call).toMatch(/repository\.cancelWrite\(id, input\.version, /);
  });

  it('the remainder’s cancel holds the version and the statuses that still buy in its filter (P4.3)', () => {
    const filter =
      /async cancelRemainderWrite\([\s\S]*?this\.baseFilter\(scope, \{([\s\S]*?)\}\),\n/.exec(
        read(REPOSITORY),
      )?.[1];
    expect(filter, 'the scan read the filter').toBeDefined();
    // The version alone keeps what was open open: a claim and a give-back each raise it.
    expect(filter).toMatch(/__v: version/);
    expect(filter).toMatch(/status: \{ \$in: statusesWhere\(PR_SOURCEABLE\) \}/);
    const [call] = callsOf(service, 'repository.cancelRemainderWrite');
    expect(call).toMatch(/repository\.cancelRemainderWrite\(\s*id,\s*input\.version,/);
  });

  it('the service builds no query: every write is the repository’s conditional one', () => {
    // Coding standards §2: a service builds no Mongoose query, so no write can leave out the
    // version or the draft condition the repository's seam puts in every filter.
    expect(service).not.toMatch(/\.(findOneAndUpdate|updateOne|updateMany|bulkWrite)\(/);
    expect(service).not.toMatch(/\bAdministrationPurchaseRequestModel\b/);
    const seam = readFileSync(
      join(MODULE, '..', '..', 'shared', 'base', 'base.repository.ts'),
      'utf8',
    );
    const [updateById] = callsOf(seam, 'this.baseFilter').filter((call) =>
      call.includes('__v: meta.version'),
    );
    expect(updateById, 'the seam’s version-held filter').toBeDefined();
    expect(updateById).toMatch(/\.\.\.this\.writeConditions\(\)/);
  });

  it('the file link holds the version and the draft status in its filter (P2.6)', () => {
    const repository = read(REPOSITORY);
    const filter =
      /private async linkWrite\([\s\S]*?this\.baseFilter\(scope, \{([\s\S]*?)\}\)/.exec(
        repository,
      )?.[1];
    expect(filter, 'the scan read the filter').toBeDefined();
    expect(filter).toMatch(/__v: version/);
    // `writeConditions()` is the draft set (spec 13).
    expect(filter).toMatch(/\.\.\.this\.writeConditions\(\)/);
  });

  it('a file write answers the requester and the status before the version, and the version before the list’s bound (P2 plan §4.2)', () => {
    // The flow is every draft's, in one shared file (P5.3a); who may write is every request's, in another
    // (P6.0).
    const files = read(FILES);
    expect(files).toContain('new DraftAttachments<AdministrationPurchaseRequestDoc>({');
    const flow = read('shared/attachments.ts');
    const add = flow.slice(flow.indexOf('\n  async add('), flow.indexOf('\n  async remove('));
    const load = add.indexOf('await this.host.loadForWrite(');
    const version = add.indexOf('assertCurrentVersion(doc, input.version)');
    const bound = add.indexOf('isListFull(doc.attachments.length)');
    expect(load).toBeGreaterThan(0);
    expect(version).toBeGreaterThan(load);
    expect(bound).toBeGreaterThan(version);
    // In which order is every request's (P6.0); when the request's content ends is its own.
    const access = read('shared/request-attachments.ts');
    const refusal = access.slice(access.indexOf('\n  const writeRefusal = '));
    const requester = refusal.indexOf('!isRequester(doc, userId)');
    expect(requester).toBeGreaterThan(0);
    expect(requester).toBeLessThan(refusal.indexOf('return host.ended(doc);'));
    const ended = files.slice(files.indexOf('\nconst ended = '));
    expect(ended.slice(0, ended.indexOf(';\n'))).toContain(
      'CONTENT_EDITABLE[status] ? null : invalidTransition(status)',
    );
    expect(files).toContain('export const attachmentWriteRefusal = access.writeRefusal;');
    expect(files).toMatch(/requestFileAccess<[\s\S]*?\n {2}ended,\n\}\);/);
  });

  it('the chain’s write holds the version, the pending set and the round as read in its filter (P2.4)', () => {
    const filter =
      /private async chainWrite\([\s\S]*?this\.baseFilter\(scope, \{([\s\S]*?)\}\)/.exec(
        read(HOST),
      )?.[1];
    expect(filter, 'the scan read the filter').toBeDefined();
    expect(filter).toMatch(/__v: read\.version/);
    // The pending set (spec 13's rule, for a write that is not a content write).
    expect(filter).toMatch(/status: \{ \$in: \[\.\.\.this\.awaitingDecision\] \}/);
    expect(read(REPOSITORY)).toMatch(/awaitingDecision = statusesWhere\(APPROVAL_PENDING\);/);
    // No entry at the index the next one takes: a decision or a return landed since makes it miss.
    expect(filter).toMatch(
      /\[`approvalSteps\.\$\{String\(read\.entries\)\}`\]: \{ \$exists: false \}/,
    );
    const calls = [
      ...callsOf(service, 'repository.appendDecision'),
      ...callsOf(service, 'repository.archiveRound'),
    ];
    expect(calls.length, 'the decision and the return').toBe(2);
    for (const call of calls) {
      expect(call).toMatch(/\{ version: input\.version, entries: before\.approvalSteps\.length \}/);
    }
  });

  /** The text of one method of the service, from its signature to its closing brace. */
  const method = (signature: string): string => {
    const start = service.indexOf(`  async ${signature}(`);
    return service.slice(start, service.indexOf('\n  }\n', start));
  };
  const inOrder = (body: string, steps: string[]): void => {
    const order = steps.map((step) => [step, body.indexOf(step)] as const);
    for (const [step, at] of order) expect(at, step).toBeGreaterThan(0);
    expect(order.map(([step]) => step)).toEqual(
      [...order].sort((a, b) => a[1] - b[1]).map(([step]) => step),
    );
  };

  it('a decision and a return start from what waits on one (P6.0: the shared load asks it)', () => {
    const door = service.slice(service.indexOf('const ON_CHAIN: ChainDoor<'));
    const bound = door.slice(0, door.indexOf('\n};\n'));
    expect(bound).toContain('approve: APPROVE,');
    expect(bound).toContain('pending: APPROVAL_PENDING,');
    expect(bound).toContain('find: (id, scope) => repository.findById(id, scope),');
  });

  it('a decision answers reach, the status, the version, the pairs, its rules, then the engine and its write (P2 plan §8.3)', () => {
    inOrder(method('decide'), [
      // The status, then the version: `shared/decision-steps.spec.ts` (P6.0).
      'await loadOnChain(ON_CHAIN, id, input, ctx)',
      'separationOfDutiesRefusal(',
      'rejectionReasonRefusal(',
      'cutsRefusal(',
      'approvalUnitOf(before)',
      'decideOnChain(',
      'repository.ensureCollection()',
      "runAdministrationHook('purchaseRequest.decide.beforeWrite')",
      'repository.appendDecision(',
      'auditPurchaseRequestDecided(',
      'this.tellAfterDecision(',
    ]);
  });

  it('a return answers reach, the status, the version, pair A1, the reader’s place on the chain, then its write (P2 plan §8.5)', () => {
    inOrder(method('returnForAmendment'), [
      // The status, then the version: `shared/decision-steps.spec.ts` (P6.0).
      'await loadOnChain(ON_CHAIN, id, input, ctx)',
      'separationOfDutiesRefusal(',
      'approvalUnitOf(before)',
      'trailOnChain(',
      'approvalNotYourStep()',
      'repository.ensureCollection()',
      "runAdministrationHook('purchaseRequest.return.beforeWrite')",
      'repository.archiveRound(',
      'auditPurchaseRequestReturned(',
      'notifyReturned(',
    ]);
  });

  it('a cancel answers its load, the caller’s right and the status, the version, its rules, then its write (P2 plan §4.2, §7.4)', () => {
    // The right is the cancel key's cover — never `.view`'s, which only loads the request.
    expect(callsOf(method('cancel'), 'keyCoversUnit')).toEqual([
      expect.stringMatching(/^keyCoversUnit\(\s*ctx,\s*CANCEL,/),
    ]);
    inOrder(method('cancel'), [
      'scopeSelector(ctx, VIEW)',
      'keyCoversUnit(',
      'isRequester(before, ctx.userId)',
      'cancelAuthorityRefusal(',
      'assertCurrentVersion(before, input.version)',
      'cancelRuleRefusal(',
      // P4.4: the orders that hold a line, named to a caller who may open them; and P3.2: an approved
      // request an RFQ still holds. Both asked last, for each reads another collection.
      'this.orderedRefusal(',
      'citedRefusal(',
      'repository.ensureCollection()',
      'this.cancelDraft(',
      'repository.cancelWrite(',
      'auditPurchaseRequestCancelled(',
      'notifyCancelled(',
      'announcePurchaseRequestCancelled(',
    ]);
    // A draft's write is its versioned update, and its miss is the cancel's to answer, never the
    // edit's 422: a submission that lands first leaves the request cancellable (P2 plan §4.4).
    const draft = service.slice(
      service.indexOf('  private async cancelDraft('),
      service.indexOf('  private async cancelMiss('),
    );
    expect(callsOf(draft, 'repository.updateById')).toHaveLength(1);
    expect(draft).toMatch(/throw await this\.cancelMiss\(id, scope, ctx\)/);
  });

  it('a remainder’s cancel answers its load, the key’s cover, the status, the version, its rules with what an RFQ holds, then its write (P4 plan §4.2)', () => {
    const act = method('cancelRemainder');
    inOrder(act, [
      'scopeSelector(ctx, CANCEL)',
      'keyCoversUnit(ctx, CANCEL,',
      'PR_SOURCEABLE[before.status]',
      'assertCurrentVersion(before, input.version)',
      'rfqCitationsOf(',
      'remainderRefusal(',
      'repository.ensureCollection()',
      "runAdministrationHook('purchaseRequest.cancelRemainder.beforeWrite')",
      'await unitOfWork(async (session) => {',
      // Read where the write is made: an order's end and this write meet on the request (P5.5).
      'openClaimsOf([requestId], session)',
      'repository.cancelRemainderWrite(',
      'throw await this.remainderMiss(',
      'auditPurchaseRequestRemainderCancelled(',
      // Its requester is told, whoever cancelled it (P4.8); the event is a close's alone.
      'notifyRemainderCancelled(after)',
      "if (after.status === 'closed') await announcePurchaseRequestClosed(after);",
    ]);
    expect(act.match(/announce[A-Z]\w*\(/g)).toEqual(['announcePurchaseRequestClosed(']);
    const [write] = callsOf(act, 'repository.cancelRemainderWrite');
    expect(write).toMatch(/\bsession,\s*\)$/);
  });

  it('the version is answered before the act’s rules, and after the status (P2 plan §4.2)', () => {
    const update = service.slice(service.indexOf('  async update('));
    const status = update.indexOf('CONTENT_EDITABLE[before.status]');
    const version = update.indexOf('assertCurrentVersion(before, input.version)');
    const rules = update.indexOf('this.linesFor(');
    expect(status).toBeGreaterThan(0);
    expect(version).toBeGreaterThan(status);
    expect(rules).toBeGreaterThan(version);
  });

  it('so is a submission’s: reach and ownership, the status, the version, then its rules', () => {
    const submit = service.slice(
      service.indexOf('  async submit('),
      service.indexOf('\n  }\n', service.indexOf('  async submit(')),
    );
    const order = [
      'keyCoversUnit(ctx, CREATE',
      'isRequester(before, ctx.userId)',
      'assertSubmittable(before)',
      'assertCurrentVersion(before, input.version)',
      'submitProblem(',
      'approvalUnitOf(before)',
      'chainForSubmission(',
      'unitOfWork(',
    ].map((step) => [step, submit.indexOf(step)] as const);
    for (const [step, at] of order) expect(at, step).toBeGreaterThan(0);
    expect(order.map(([step]) => step)).toEqual(
      [...order].sort((a, b) => a[1] - b[1]).map(([step]) => step),
    );
  });
});

describe('spec 11: the separation-of-duties pairs on every decide and return path (OD-21 B)', () => {
  const service = read(SERVICE);
  const rules = read('shared/separation-of-duties.ts');

  it('a decision and a return each name their act, once, of the caller’s login', () => {
    const decide = service.slice(service.indexOf('  async decide('));
    const returned = service.slice(service.indexOf('  async returnForAmendment('));
    expect(callsOf(decide, 'separationOfDutiesRefusal')[0]).toBe(
      "separationOfDutiesRefusal(before, ctx.userId, 'decide')",
    );
    expect(callsOf(returned, 'separationOfDutiesRefusal')[0]).toBe(
      "separationOfDutiesRefusal(before, ctx.userId, 'return')",
    );
    expect(callsOf(service, 'separationOfDutiesRefusal')).toHaveLength(2);
  });

  it('A1 binds every act that asks, B1 and B3 only the act that decides a rung, and A1 names all three roles', () => {
    expect(rules).toMatch(/decide: \['A1', 'B1', 'B3'\],\s*return: \['A1'\],/);
    expect(rules).toMatch(
      /\[document\.requesterUserId, document\.createdBy, document\.submittedBy\]/,
    );
  });
});

describe('spec 12: the engine is asked only what the host may ask', () => {
  it('no file of the module asks `approvalService.statusFor(` (P2 plan §1.2 item 17)', () => {
    expect(sources().filter((file) => read(file).includes('statusFor('))).toEqual([]);
  });

  /**
   * Each `unitOfWork(` callback, from the call to the line that closes it at the call's own indent
   * — or to the end of the file, which reads too much rather than too little.
   */
  const transactions = (source: string): string[] =>
    [...source.matchAll(/^( *).*\bunitOfWork\(/gm)].map((call) => {
      const end = source.indexOf(`\n${call[1] ?? ''}})`, call.index);
      return source.slice(call.index, end === -1 ? undefined : end);
    });

  it('the service reaches the engine through the adapter alone, and decides once per decision', () => {
    const service = read(SERVICE);
    expect(service).not.toMatch(/\bapprovalService\b|platform\/approvals/);
    expect(callsOf(service, 'decideOnChain')).toHaveLength(1);
    const adapter = read('shared/approvals.ts');
    const decide = adapter.slice(adapter.indexOf('export const decideOnChain'));
    expect(
      callsOf(decide.slice(0, decide.indexOf('\n};\n')), 'approvalService.decide'),
    ).toHaveLength(1);
  });

  it('no `decide(` of the engine runs inside a `unitOfWork(` callback', () => {
    // The module's code series open transactions, and the request's submission opens its first.
    const blocks = sources().flatMap((file) =>
      transactions(read(file)).map((block) => ({ file, block })),
    );
    expect(blocks.length, 'the scan found transactions at all').toBeGreaterThan(0);
    expect(blocks.map(({ file }) => file)).toContain(SERVICE);
    for (const { file, block } of blocks) {
      expect(block, file).not.toMatch(/approvalService\.decide\(/);
    }
  });

  it('the submission’s transaction takes the number first, and announces nothing inside it', () => {
    // Design §5.1.3, T: the counter is the first write, so a lost race gives its number back; the
    // callback may run more than once, so the audit, the notice and the event wait for the commit.
    const [block] = transactions(read(SERVICE));
    expect(block, 'the submission’s transaction').toBeDefined();
    const number = block?.indexOf('nextNumber(') ?? -1;
    expect(number).toBeGreaterThan(0);
    const [write] = callsOf(block ?? '', 'repository.updateById');
    expect(write, 'the conditional write inside it').toBeDefined();
    expect(block?.indexOf('repository.updateById(')).toBeGreaterThan(number);
    // Written on the transaction's session, so an abort takes the move back with the number.
    expect(write).toMatch(/\bsession\b/);
    expect(block).not.toMatch(/audit[A-Za-z]*\(|notify[A-Za-z]*\(|announce[A-Za-z]*\(|\bemit\(/);
    // The engine's chain and its approvers are read before the transaction begins (P2 plan §8.2).
    expect(block).not.toMatch(/chainForSubmission\(|approvalService\./);
  });
});

describe('spec 13: no content write can match a request that has ended', () => {
  const terminal = ADMINISTRATION_PURCHASE_REQUEST_STATUSES.filter(
    (status) => transitionsFrom(PURCHASE_REQUEST_TRANSITIONS, status).length === 0,
  );

  it('the content set holds no terminal status', () => {
    expect(terminal).toEqual(['rejected', 'cancelled', 'closed']);
    expect(statusesWhere(CONTENT_EDITABLE).filter((s) => terminal.includes(s))).toEqual([]);
  });

  it('the repository’s every content write is filtered by that set, and names the refusal', () => {
    const repository = read(`${FEATURE}purchase-request.repository.ts`);
    expect(repository).toMatch(
      /protected override writeConditions\(\)[^{]*\{\s*return \{ status: \{ \$in: statusesWhere\(CONTENT_EDITABLE\) \} \};/,
    );
    expect(repository).toMatch(
      /protected override assertWritable\([\s\S]*?if \(!CONTENT_EDITABLE\[current\.status\]\) throw invalidTransition/,
    );
  });
});
