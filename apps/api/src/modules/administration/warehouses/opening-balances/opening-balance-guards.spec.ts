// The opening's source-scan guards (design §5.16 specs 8, 9, 10 and 13; P5 plan §12.1), in the shape of
// `stock-adjustment-guards.spec.ts`. Each holds a rule no type can: a status written from a second place,
// a write that skips its version or its draft condition, an act that reads before it asks for the
// company's level, an edit that leaves its editor free to post, a store or a currency taken from a body,
// a posting that checks, numbers or moves in another order than P5 plan §7.7's, or anything told from
// inside its transaction, whose callback may run twice.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ADMINISTRATION_POSTING_STATUSES } from '@ecms/contracts';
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
const FEATURE = 'warehouses/opening-balances/';
const SERVICE = `${FEATURE}opening-balance.service.ts`;
const FILES = `${FEATURE}opening-balance-files.ts`;
const REPOSITORY = `${FEATURE}opening-balance.repository.ts`;
const service = read(SERVICE);
const repository = read(REPOSITORY);
const feature = sources().filter((file) => file.startsWith(FEATURE));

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

describe('spec 9: one writer of an opening’s status', () => {
  it('no file outside the feature reaches its repository, and only the index list its model', () => {
    expect(feature).toContain(SERVICE);
    const outside = sources().filter((file) => !file.startsWith(FEATURE));
    expect(outside.filter((file) => read(file).includes('opening-balance.repository'))).toEqual([]);
    expect(
      outside.filter((file) => /\bAdministrationOpeningBalanceModel\b/.test(read(file))),
    ).toEqual(['administration-indexes.ts']);
  });

  it('inside the feature every write is the service’s but the files’ links, and none is raw', () => {
    const calls =
      /\brepository\.(create|updateById|moveStatus|softDeleteById|restoreById|createManyUnordered)\(/;
    const links = /\brepository\.(pushAttachment|pullAttachment)\(/;
    const raw = /\.(findOneAndUpdate|updateOne|updateMany|bulkWrite)\(/g;
    expect(feature.filter((file) => calls.test(read(file)))).toEqual([SERVICE]);
    expect(feature.filter((file) => links.test(read(file)))).toEqual([FILES]);
    expect(feature.filter((file) => read(file).match(raw) !== null)).toEqual([REPOSITORY]);
    // A status moves by it; a draft's evidence is added or taken off by the shared link write.
    expect(repository.match(raw)).toEqual(['.findOneAndUpdate(']);
    expect(body(repository, 'private async linkWrite')).toContain('return writeLink(');
    expect(service).not.toContain('AdministrationOpeningBalanceModel');
    // An opening is never deleted: it ends in a status.
    expect(service).not.toMatch(/softDelete|restoreById/);
  });

  it('writes a status where an act of the table does, each once', () => {
    const written = (text: string) => [...text.matchAll(/\bstatus: '(\w+)'/g)].map((m) => m[1]);
    expect(written(service)).toHaveLength(3);
    expect(written(method('create'))).toEqual(['draft']);
    expect(written(method('post'))).toEqual(['posted']);
    expect(written(method('cancel'))).toEqual(['cancelled']);
    expect(service).not.toMatch(/set\.status/);
    expect(repository).not.toMatch(/set\.status/);
  });
});

describe('the posting (ADR-050; P5 plan §7.7)', () => {
  const post = method('post');

  it('one method asks the ledger and moves it', () => {
    for (const asks of ['postStockLegs', 'ensureStockRows', 'stockReady', 'signalStock']) {
      const call = new RegExp(`\\b${asks}\\(`, 'g');
      expect(
        feature.filter((file) => read(file).match(call) !== null),
        asks,
      ).toEqual([SERVICE]);
      expect(service.match(call), asks).toHaveLength(1);
      expect(post, asks).toMatch(call);
    }
  });

  it('answers its load, its preparers, then its lines; makes the rows, stops at its hook, then takes the number, the status and the legs together', () => {
    inOrder(post, [
      'this.loadFor(',
      "postingPairRefusal('OB1', before.preparedByUserIds, ctx.userId)",
      'postingRefusal(before.lines)',
      "documentNumberAt('openingBalance', new Date())",
      'await repository.ensureCollection()',
      'await ensureSeriesCounter(series)',
      'await stockReady()',
      'await ensureStockRows(',
      "runAdministrationHook('openingBalance.post.beforeWrite')",
      'unitOfWork(async (session)',
      'const at = new Date()',
      'nextNumber(series.key, session)',
      'repository.moveStatus(',
      'throw await this.moveMiss(',
      'openingSourceOf(posted)',
      'postStockLegs(openingLegsOf(posted), source, { at, byUserId: by }, session)',
      'auditOpeningBalancePosted(before, after)',
      'signalStock(branchId)',
    ]);
  });

  it('leaves what already moved to the ledger, or of one draft posted twice the later would meet its twin’s movements', () => {
    expect(post).not.toContain('alreadyMovedRefusal');
    expect(service.match(/\balreadyMovedRefusal\(/g)).toHaveLength(1);
    expect(body(service, 'private async linesFrom')).toContain('alreadyMovedRefusal(');
  });

  it('tells nobody anything, runs no hook and swallows nothing inside its transaction, which may run twice', () => {
    const callbacks = [
      ...service.matchAll(/unitOfWork\(async \(session\) => \{([\s\S]*?)\n {4}\}\)/g),
    ];
    expect(service.match(/\bunitOfWork\(/g)).toHaveLength(1);
    expect(callbacks).toHaveLength(1);
    const inside = callbacks[0]?.[1] ?? '';
    expect(inside).not.toMatch(
      /audit|announce|signal|\bemit|notify|runAdministrationHook|\bcatch\b/i,
    );
    // One instant an attempt, its movements' and its own (OD-74 A).
    expect(inside.match(/new Date\(\)/g)).toHaveLength(1);
    expect(inside).toContain('postedAt: at,');
    // A miss throws there: a null given back would commit the number.
    expect(inside).toContain(
      'if (posted === null) throw await this.moveMiss(id, POSTING_CONTENT_EDITABLE, scope);',
    );
  });

  it('is no event and no notice, and neither is any other act of an opening (P5 plan §10.3)', () => {
    for (const file of feature) {
      expect(read(file), file).not.toMatch(
        /kernel\/event-bus|platform\/notifications|\bemit\(|\bannounce\w*\(|\bnotify\w*\(/,
      );
    }
  });
});

describe('specs 8 and 13: a write’s statuses come from a guard set', () => {
  it('the draft condition is `POSTING_CONTENT_EDITABLE`, in every write’s filter and in its refusal', () => {
    expect(repository).toMatch(
      /writeConditions\(\)[^{]*\{\s*return \{ status: \{ \$in: statusesWhere\(POSTING_CONTENT_EDITABLE\) \} \};/,
    );
    expect(repository).toContain(
      'if (!POSTING_CONTENT_EDITABLE[current.status]) throw invalidTransition(current.status);',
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
    for (const act of ['update', 'post', 'cancel']) {
      expect(method(act), act).toContain(
        'const { before, scope } = await this.loadFor(OPEN, POSTING_CONTENT_EDITABLE, id, input, ctx);',
      );
    }
    for (const act of ['post', 'cancel']) {
      expect(method(act), act).toContain(
        '{ version: input.version, from: POSTING_CONTENT_EDITABLE },',
      );
    }
    expect(method('cancel')).toContain(
      'if (after === null) throw await this.moveMiss(id, POSTING_CONTENT_EDITABLE, scope);',
    );
    expect(body(repository, 'async moveStatus')).toContain(
      'status: { $in: statusesWhere(read.from) },',
    );
  });

  it('no filter spells a status: the repository names none, and a store’s question its own set', () => {
    for (const status of ADMINISTRATION_POSTING_STATUSES) {
      expect(repository, status).not.toContain(`'${status}'`);
    }
    expect(body(repository, 'async namesWarehouse')).toContain(
      'status: { $in: statusesWhere(POSTING_HOLDS_WAREHOUSE) },',
    );
  });
});

describe('what a body cannot say', () => {
  it('the branch is the store’s, the currency the module’s, and the unit the item’s own or the line’s (OD-07)', () => {
    const create = method('create');
    expect(create).toContain('const branchId = String(store.branchId);');
    expect(create).toContain('currency: ADMINISTRATION_QUOTATION_CURRENCY,');
    expect(service).not.toMatch(/input\.(branchId|currency)/);
    // The unit a body names is one its writer was shown: `itemCopyOf` alone says whether it stands. A
    // draft no line of which is sent keeps its own.
    expect(service.match(/itemCopyOf\([^)]*\)/g)).toEqual([
      'itemCopyOf(named, unitId, kept)',
      'itemCopyOf(named, line.unitId, line)',
    ]);
    expect(service).toMatch(/\.\.\.copy,\s+qty,/);
  });

  it('an edit never changes the store, its branch, the currency or the number', () => {
    expect(method('update')).not.toMatch(/\b(warehouseId|branchId|currency|number):/);
    expect(method('update')).not.toMatch(/set\.(warehouse|branch|currency|number)/);
  });
});

describe('whoever prepared an opening does not post it (OB1; P5 plan §6.6)', () => {
  it('its writer is the first, every accepted edit adds its editor, and nothing else names one', () => {
    expect(method('create')).toContain('preparedByUserIds: [new Types.ObjectId(ctx.userId)],');
    // In the edit's one `$set`, whatever the edit changed.
    expect(method('update')).toMatch(
      /const set: Partial<AdministrationOpeningBalanceDoc> = \{[^;]*?preparedByUserIds: preparersWith\(before, ctx\.userId\),\s*\};/,
    );
    expect(service.match(/\bpreparedByUserIds: /g)).toHaveLength(2);
    // Filing the counted sheet is no edit (P5 plan §4.3).
    expect(repository).not.toContain('preparedByUserIds');
    expect(read(FILES)).not.toContain('preparedByUserIds');
  });
});

describe('what a reader is told (P5 plan §4.1, §9.3)', () => {
  it('a day asked of the register is a Cairo day of the posting, so a draft is in none', () => {
    const list = method('list');
    expect(list).toContain('filter.postedAt = {');
    expect(list).toContain('$gte: cairoDayStart(query.from)');
    expect(list).toContain('$lt: cairoDayStart(addDaysYmd(query.to, 1))');
    expect(list).not.toMatch(/filter\.(createdAt|asOfDate|businessDate)/);
  });

  it('a cost is shown to whoever types it and to whoever sees every order, each at the company’s level (OD-73 A)', () => {
    expect(service).toContain("const PRICES = 'administrationPurchaseOrder.view';");
    expect(method('recordOf')).toContain(
      "showsCosts: [OPEN, PRICES].some((key) => scopeOf(ctx, key) === 'organization'),",
    );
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
    // The posting's in the transaction that takes its number and moves its stock; a cancel's alone.
    expect(moves.map(([, sent]) => /\n\s*session,$/.test(sent ?? ''))).toEqual([true, false]);
    expect(body(repository, 'async moveStatus')).toContain('__v: read.version,');
    expect(body(repository, 'private async linkWrite')).toContain('__v: version,');
  });

  it('the company’s level is asked before anything is read, then the opening, its status and its version', () => {
    inOrder(method('loadFor'), [
      'assertAdministrationOrgAuthority(ctx, key)',
      'repository.findById(id, scope)',
      'throw new NotFoundError(',
      'from[before.status]',
      'assertCurrentVersion(before, input.version)',
    ]);
    expect(service.match(/\bassertAdministrationOrgAuthority\(/g)).toHaveLength(2);
    // A move that matched nothing answers in the same order.
    inOrder(body(service, 'private async moveMiss'), [
      'new NotFoundError(',
      'from[current.status]',
      'new StaleDocumentError()',
      'invalidTransition(current.status)',
    ]);
  });

  it('a create answers the company’s level, the store, the top bar, the store’s state, then its lines, then writes', () => {
    inOrder(method('create'), [
      'assertAdministrationOrgAuthority(ctx, OPEN)',
      'warehouseToFileOn(input.warehouseId)',
      "new NotFoundError('warehouse not found')",
      'narrowToBranch(',
      'retiredStoreRefusal(store, ',
      'this.linesFrom(',
      'repository.ensureCollection()',
      'repository.create(',
      'auditOpeningBalanceCreated(',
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
      'auditOpeningBalanceEdited(',
    ]);
  });

  it('a line names an item that exists and is in use, then the draft is judged, then what has moved', () => {
    inOrder(body(service, 'private async linesFrom'), [
      'itemSnapsOf(',
      'item not found',
      'retiredItemsRefusal(',
      'draftRefusal(',
      'cairoYmd(new Date())',
      'alreadyMovedRefusal(',
    ]);
  });

  it('a cancel is audited after its write', () => {
    inOrder(method('cancel'), [
      'this.loadFor(',
      'repository.ensureCollection()',
      'repository.moveStatus(',
      'this.moveMiss(',
      'auditOpeningBalanceCancelled(',
    ]);
  });
});
