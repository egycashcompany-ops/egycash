// The integrity report, «مطابقة الأرصدة» (P5 plan §7.15, §12.2; design §2.4.8), end to end: the balances, the
// documents, the counters and the requests of a company, each set beside what it follows from. Every act that
// moves one of those figures has moved it here by its own route, and the report finds nothing; then a hand
// changes one thing at a time in the database, and the check that is of it finds that, and no other does.
// What differs is read again in a transaction, so a posting that lands meanwhile is no difference. Beside it,
// the hook that asks the same report after every case of the suites of the stores.
import mongoose, { mongo, Types } from 'mongoose';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type AdministrationStockDifferenceDto,
  type AdministrationStockDocumentKind,
  type AdministrationStockIntegrityCheck,
  type AdministrationStockIntegrityDto,
} from '@ecms/contracts';
import { administrationStockIntegrity } from '../../src/modules/administration/reports/index';
import { setAdministrationHookForTests } from '../../src/modules/administration/shared/test-hooks';
import {
  stockIntegrityHeld,
  stopAdministration,
  type KnownDifference,
} from './helpers/administration-fixtures';
import { explainAggregate, explainFind, type SentCommand } from './helpers/explain-plan';
import { begun, came, orderOf, posted } from './helpers/goods-receipt-world';
import { answered, as, type Answer } from './helpers/order-closing-world';
import {
  balances,
  bootStockIntegrity,
  booksNow,
  byHand,
  commandsIn,
  movementOf,
  movements,
  oid,
  orders,
  pairOf,
  put,
  putBalance,
  receipts,
  requests,
  returns,
  type StockIntegrityWorld,
} from './helpers/stock-integrity-world';
import { returnsHeldAfterEach } from './helpers/supplier-return-world';

const emits = vi.hoisted(() => ({
  toBranch: vi.fn(),
  toOrganization: vi.fn(),
  toUser: vi.fn(),
  toUsers: vi.fn(),
}));
vi.mock('../../src/infrastructure/notifications/socket-server', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getRealtimeEmitter: () => emits,
}));

const PATH = '/reports/stock-integrity';
const AT_THE_BALANCES = 'stockIntegrity.balances.betweenReads';

let here: StockIntegrityWorld;

beforeAll(async () => {
  here = await bootStockIntegrity('stock-integrity');
}, 240_000);
afterAll(async () => {
  await stopAdministration();
}, 60_000);
beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(async () => {
  setAdministrationHookForTests(AT_THE_BALANCES, null);
  vi.restoreAllMocks();
  await returnsHeldAfterEach();
});

// ── What the report says ────────────────────────────────────────────────────

const asked = (
  query = '',
  who: { token: string } = here.reader,
  activeBranchId?: string,
): Promise<Answer> => as(who, activeBranchId).get(`${PATH}${query}`);
const report = async (
  query = '',
  who?: { token: string },
  activeBranchId?: string,
): Promise<AdministrationStockIntegrityDto> => answered(await asked(query, who, activeBranchId));
const ofStore = ({ id }: { id: string }): string => `?warehouseId=${id}`;

const checkOf = ({ checks }: AdministrationStockIntegrityDto, name: string) => {
  const check = checks.find((one) => one.check === name);
  if (check === undefined) throw new Error(`no ${name}`);
  return check;
};
/** A difference in one line: its figure, its store, its item, its document, and the two sides of it. */
type Side = string | number;
type Doc = readonly [kind: string, doc: { number: string | null }];
interface Place {
  store?: { code: string };
  item?: { code: string };
  doc?: Doc;
}
const differs = (
  figure: string,
  { store, item, doc }: Place,
  expected: Side,
  actual: Side,
): string =>
  [
    ...[figure, store?.code ?? '-', item?.code ?? '-'],
    doc === undefined ? '-' : `${doc[0]} ${String(doc[1].number)}`,
    `${String(expected)} → ${String(actual)}`,
  ].join(' | ');
const toldAs = (one: AdministrationStockDifferenceDto): string =>
  differs(
    one.figure,
    {
      ...(one.warehouse === null ? {} : { store: { code: String(one.warehouse.code) } }),
      ...(one.item === null ? {} : { item: { code: String(one.item.code) } }),
      ...(one.document === null ? {} : { doc: [one.document.kind, one.document] }),
    },
    one.expected,
    one.actual,
  );

type Found = Partial<Record<AdministrationStockIntegrityCheck, readonly string[]>>;
/** That the report finds these of each check and nothing else, whether of every store or of one. */
const finds = async (found: Found, query = ''): Promise<void> => {
  const { checks } = await report(query);
  expect(
    Object.fromEntries(
      checks.map(({ check, ran, differences }) => [
        check,
        ran ? differences.map(toldAs).sort() : 'not run',
      ]),
    ),
  ).toEqual({
    balances: [...(found.balances ?? [])].sort(),
    documents: [...(found.documents ?? [])].sort(),
    counters: query === '' ? [...(found.counters ?? [])].sort() : 'not run',
    requests: query === '' ? [...(found.requests ?? [])].sort() : 'not run',
  });
  expect(checks.map(({ found: count }) => count)).toEqual(
    checks.map(({ differences }) => differences.length),
  );
};

// ── What the cases move ─────────────────────────────────────────────────────

/** The first line of `one`: 12 of the paper into the first store, of which 5 and 1 went back. */
const paperIn = () => movementOf(here.one, here.paper);
const onPaper = (doc?: Doc): Place => ({
  ...{ store: here.first, item: here.paper },
  ...(doc === undefined ? {} : { doc }),
});
const receiptOf = (doc: { number: string | null }): Doc => ['goodsReceipt', doc];

/** One more movement like that of the paper, of this source, and its store's balance made to go with it. */
const movedFor = async (source: unknown): Promise<void> => {
  const row = await paperIn();
  await movements.insertOne({ ...row, _id: new Types.ObjectId(), moveSeq: 90, source });
  await putBalance(here.first, here.paper, { onHandQty: 12, moveSeq: 1 });
};
/** One more, whose source is the paper's own but for this. */
const alsoMoved = async (source: Record<string, unknown>, docType?: string): Promise<void> =>
  movedFor({
    ...{ ...(await paperIn()).source, ...source },
    ...(docType === undefined ? {} : { docType }),
  });
const changed = async (update: Record<string, unknown>): Promise<void> => {
  const { _id } = await paperIn();
  await put(movements, { id: String(_id) }, { $set: update });
};

/** That a read may take a minute and the server's disk, as whatever takes all that its filter finds. */
const isWhole = ({ maxTimeMS, allowDiskUse }: SentCommand['command']): boolean =>
  maxTimeMS === 60_000 && allowDiskUse === true;
/** The commands on the collections that the report compares, each by its name and its collection's. */
const COMPARED = [movements, balances, receipts, returns, orders, requests].map((rows) =>
  rows.collectionName.replace('administration_', ''),
);
const onBooks = (sent: readonly SentCommand[]) =>
  sent.flatMap(({ commandName, command }) => {
    const name = String(command[commandName]).replace('administration_', '');
    return COMPARED.includes(name) ? [{ of: `${commandName} ${name}`, commandName, command }] : [];
  });
const inTransaction = ({ command }: Pick<SentCommand, 'command'>): boolean =>
  command.autocommit === false;

describe('books that nobody has touched', () => {
  it('are four checks, each over all that there is, with nothing found', async () => {
    const before = Date.now();
    const { warehouse, checkedAt, checks } = await report();
    expect(warehouse).toBeNull();
    expect(Date.parse(checkedAt)).toBeGreaterThanOrEqual(before);
    expect(Date.parse(checkedAt)).toBeLessThanOrEqual(Date.now());
    const [, pairs, came, went, began, putRight, bought, wanted] = await booksNow();
    const lines = (...of: (readonly Record<string, unknown>[] | undefined)[]): number =>
      of.flatMap((rows) => (rows ?? []).flatMap((row) => row.lines)).length;
    const only = (rows: typeof came, status: string) =>
      rows?.filter((row) => row.status === status);
    const said = (check: string, compared: number | undefined) => ({
      ...{ check, compared, ran: true, found: 0, differences: [] },
    });
    expect(checks).toEqual([
      said('balances', pairs?.length),
      said(
        'documents',
        lines(...[came, went, began, putRight].map((rows) => only(rows, 'posted'))),
      ),
      said('counters', lines(bought, wanted, came)),
      said('requests', only(wanted, 'approved')?.length),
    ]);
    // And there is something of each to go wrong: what ended and what waits, what moves stock and what not.
    const statuses = (rows: typeof came) => [...new Set(rows?.map((row) => String(row.status)))];
    expect(statuses(came).sort()).toEqual(['cancelled', 'draft', 'posted']);
    expect(statuses(went).sort()).toEqual(['cancelled', 'draft', 'posted']);
    expect(statuses(putRight).sort()).toEqual(['pendingApproval', 'posted']);
    expect(statuses(bought).sort()).toEqual(['closed', 'issued']);
    const nowOf = ({ id }: { id: string }) =>
      wanted?.find(({ _id }) => String(_id) === id)?.status as unknown;
    expect([here.boughtWhole, here.cutShort, here.onItsWay, here.newer].map(nowOf)).toEqual([
      ...['closed', 'closed', 'approved', 'approved'],
    ]);
  });

  it('are two checks of one store, over what is its own; the other two say that they did not run', async () => {
    const { first, second, storeB } = here;
    const of = async (query: string) => {
      const { warehouse, checks } = await report(query);
      const told = checks.map(({ check, ran, compared, found, differences }) => [
        ...[check, ran, compared, found, differences.length],
      ]);
      return { warehouse, told };
    };
    const without = [
      ['counters', false, 0, 0, 0],
      ['requests', false, 0, 0, 0],
    ];
    // Four items; the receipts' two, two and one, and the lines of the returns.
    expect(await of(ofStore(first))).toEqual({
      warehouse: { id: first.id, code: first.code, name: first.name },
      told: [['balances', true, 4, 0, 0], ['documents', true, 8, 0, 0], ...without],
    });
    expect(await of(ofStore({ id: second.id.toUpperCase() }))).toEqual({
      warehouse: { id: second.id, code: second.code, name: second.name },
      told: [['balances', true, 1, 0, 0], ['documents', true, 1, 0, 0], ...without],
    });
    expect((await of(ofStore(storeB))).told).toEqual([
      ...[['balances', true, 2, 0, 0], ['documents', true, 2, 0, 0], ...without],
    ]);
  });

  it('are whoever’s who holds the stock’s view for the whole company, whatever the top bar says', async () => {
    const { atA, atB, first, inBranch, inUnit, mona, ofNone, reader } = here;
    const nowhere = { id: String(new Types.ObjectId()) };
    for (const who of [inBranch, inUnit, ofNone, mona]) {
      // Refused before the store is asked, so that nobody learns which there are.
      for (const query of ['', ofStore(first), ofStore(nowhere)]) {
        expect((await asked(query, who)).status, query).toBe(403);
      }
    }
    expect((await asked(ofStore(nowhere))).status).toBe(404);
    for (const query of ['?warehouseId=x', '?warehouseId=', `?itemId=${here.paper.id}`]) {
      expect((await asked(query)).status, query).toBe(400);
    }
    const { checks } = await report();
    for (const { branchId } of [atA, atB]) {
      expect((await report('', reader, branchId)).checks).toEqual(checks);
      expect((await report(ofStore(first), reader, branchId)).warehouse?.id).toBe(first.id);
    }
  });
});

describe('a balance is what its movements add up to', () => {
  it('and one that holds another quantity is found, by the report of its own store as well', async () => {
    const { first, paper, second } = here;
    await byHand(
      () => putBalance(first, paper, { onHandQty: 3 }),
      async () => {
        const row = {
          ...{ figure: 'onHandQty', document: null, expected: 6, actual: 9 },
          warehouse: { id: first.id, code: first.code, name: first.name },
          item: { id: paper.id, code: paper.code, name: paper.name },
        };
        expect(checkOf(await report(), 'balances')).toMatchObject({ found: 1, differences: [row] });
        const balance = [differs('onHandQty', onPaper(), 6, 9)];
        await finds({ balances: balance });
        await finds({ balances: balance }, ofStore(first));
        await finds({}, ofStore(second));
      },
    );
  });

  it('and so is one that has counted another number of them', async () => {
    const { first, paper } = here;
    await byHand(
      () => putBalance(first, paper, { moveSeq: -1 }),
      () => finds({ balances: [differs('moveSeq', onPaper(), 3, 2)] }),
    );
  });

  it('and so is one that is gone, or that nothing moved; one that is not used yet is no difference', async () => {
    const { glue, pen, second, toner } = here;
    const row = { branchId: oid(second.branchId), lastMovementAt: null, isDeleted: false };
    await byHand(
      async () => {
        await balances.deleteOne(pairOf(second, glue));
        await balances.insertMany([
          { ...row, ...pairOf(second, pen), onHandQty: 6, moveSeq: 1 },
          { ...row, ...pairOf(second, toner), onHandQty: 0, moveSeq: 0 },
        ]);
      },
      async () => {
        const found = {
          balances: [
            differs('onHandQty', { store: second, item: glue }, 6, 0),
            differs('moveSeq', { store: second, item: glue }, 1, 0),
            differs('onHandQty', { store: second, item: pen }, 0, 6),
            differs('moveSeq', { store: second, item: pen }, 0, 1),
          ],
        };
        await finds(found);
        await finds(found, ofStore(second));
        expect(checkOf(await report(ofStore(second)), 'balances').compared).toBe(3);
      },
    );
  });
});

describe('a row that a hand left without an id, or with something else in its place', () => {
  it('is found, and hides nothing: its item’s code for its id, or no item at all', async () => {
    const { first, one, paper, second } = here;
    const nameless: Place = { store: first, item: { code: 'null' } };
    await byHand(
      async () => {
        const row = await paperIn();
        await movements.insertOne({ ...row, _id: new Types.ObjectId(), moveSeq: 90, itemId: null });
        await balances.insertOne({
          ...{ ...pairOf(first, paper), itemId: paper.code, branchId: oid(first.branchId) },
          ...{ onHandQty: 5, moveSeq: 0, lastMovementAt: null, isDeleted: false },
        });
        await putBalance(second, here.glue, { onHandQty: 1 });
      },
      async () => {
        const ofFirst = {
          balances: [
            differs('onHandQty', nameless, 12, 0),
            differs('moveSeq', nameless, 1, 0),
            differs('onHandQty', nameless, 0, 5),
          ],
          documents: [differs('movedQty', { ...nameless, doc: receiptOf(one) }, 0, 12)],
        };
        const ofSecond = [differs('onHandQty', { store: second, item: here.glue }, 6, 7)];
        await finds({ ...ofFirst, balances: [...ofFirst.balances, ...ofSecond] });
        await finds(ofFirst, ofStore(first));
        await finds({ balances: ofSecond }, ofStore(second));
      },
    );
  });

  it('is found where the balance names its own item, or its own store, by the text of the id', async () => {
    const { first, paper } = here;
    const row = pairOf(first, paper);
    const held = [differs('onHandQty', onPaper(), 6, 0), differs('moveSeq', onPaper(), 3, 0)];
    for (const [set, place, ofItsStore] of [
      [{ itemId: paper.id }, { store: first, item: { code: 'null' } }, true],
      [{ warehouseId: first.id }, { store: { code: 'null' }, item: paper }, false],
    ] as const) {
      const alone = [differs('onHandQty', place, 0, 6), differs('moveSeq', place, 0, 3)];
      await byHand(
        async () => {
          await balances.updateOne(row, { $set: set });
        },
        async () => {
          await finds({ balances: [...held, ...alone] });
          await finds({ balances: ofItsStore ? [...held, ...alone] : held }, ofStore(first));
        },
      );
    }
  });

  it('is found where a movement has no document to cite, whose balance was made to agree', async () => {
    const { first, one, second } = here;
    const { docId, ...source } = (await paperIn()).source;
    for (const by of [
      ...[null, source, { ...source, docId: null }, { ...source, docId: one.number }],
      // An id, but written as text; and a kind that no document of the store is of.
      ...[
        { ...source, docId: String(docId) },
        { ...source, docId, docType: 'issueVoucher' },
      ],
    ]) {
      await byHand(
        () => movedFor(by),
        async () => {
          const found = { documents: [differs('movedQty', onPaper(), 0, 12)] };
          await finds(found);
          await finds(found, ofStore(first));
          await finds({}, ofStore(second));
        },
      );
    }
  });
});

describe('a posted document moved what its lines say, and nothing else moved', () => {
  it('a movement that is gone is found, of each kind of document, in or out', async () => {
    const { first, mop, one, opened, paper, put: putRight, soap, spoiled, storeA } = here;
    for (const [kind, doc, item, store, by] of [
      ['goodsReceipt', one, paper, first, 12],
      ['supplierReturn', spoiled, paper, first, -5],
      ['openingBalance', opened[0], mop, storeA, 5],
      ['stockAdjustment', putRight, soap, storeA, -2],
      ['stockAdjustment', putRight, mop, storeA, 1],
    ] as const) {
      await byHand(
        async () => {
          await movements.deleteOne({ _id: (await movementOf(doc, item))._id });
          await putBalance(store, item, { onHandQty: -by, moveSeq: -1 });
        },
        async () => {
          expect(checkOf(await report(), 'documents').differences).toEqual([
            {
              ...{ figure: 'movedQty', expected: Math.abs(by), actual: 0 },
              warehouse: { id: store.id, code: store.code, name: store.name },
              item: { id: item.id, code: item.code, name: item.name },
              document: { kind, id: doc.id, number: doc.number },
            },
          ]);
          const found = {
            documents: [differs('movedQty', { store, item, doc: [kind, doc] }, Math.abs(by), 0)],
          };
          await finds(found);
          await finds(found, ofStore(store));
        },
      );
    }
  });

  it('one that is there twice is found', async () => {
    const { one } = here;
    await byHand(
      () => alsoMoved({}),
      () => finds({ documents: [differs('movedQty', onPaper(receiptOf(one)), 12, 24)] }),
    );
  });

  it('one in another store is two differences, and each store’s report has its own', async () => {
    const { first, glue, second, storeA, two } = here;
    await byHand(
      async () => {
        const { _id } = await movementOf(two, glue);
        await put(
          movements,
          { id: String(_id) },
          { $set: { warehouseId: oid(first.id), moveSeq: 90 } },
        );
        await putBalance(second, glue, { onHandQty: -6, moveSeq: -1 });
        await putBalance(first, glue, { onHandQty: 6, moveSeq: 1 });
      },
      async () => {
        const of = { item: glue, doc: receiptOf(two) };
        const inFirst = differs('movedQty', { ...of, store: first }, 0, 6);
        const inSecond = differs('movedQty', { ...of, store: second }, 6, 0);
        await finds({ documents: [inFirst, inSecond] });
        await finds({ documents: [inFirst] }, ofStore(first));
        await finds({ documents: [inSecond] }, ofStore(second));
        await finds({}, ofStore(storeA));
      },
    );
  });

  it('one of a document that is not posted, or not there, is found by the number that it cites', async () => {
    const { waiting } = here;
    const of = async (rows: typeof receipts, status: string): Promise<{ id: string }> => {
      const found = await rows.findOne({ status, 'lines.0': { $exists: true } });
      return { id: String(found?._id) };
    };
    const cases: readonly [AdministrationStockDocumentKind, { id: string }][] = [
      ['goodsReceipt', await of(receipts, 'draft')],
      ['goodsReceipt', await of(receipts, 'cancelled')],
      ['supplierReturn', await of(returns, 'draft')],
      ['supplierReturn', await of(returns, 'cancelled')],
      ['stockAdjustment', waiting],
      ['openingBalance', { id: String(new Types.ObjectId()) }],
    ];
    for (const [kind, { id }] of cases) {
      const cited = { number: 'CITED' };
      const [line] = (await receipts.findOne({ _id: oid(id) }))?.lines ?? [];
      await byHand(
        () =>
          alsoMoved(
            {
              ...{ docId: oid(id), docNumber: cited.number },
              ...(line === undefined ? {} : { lineId: line._id }),
            },
            kind,
          ),
        async () => {
          const found = { documents: [differs('movedQty', onPaper([kind, cited]), 0, 12)] };
          await finds(found);
          await finds(found, ofStore(here.first));
        },
      );
    }
  });

  it('one that cites another line, or none, of its own document is found', async () => {
    const { first, one, toner } = here;
    const place = { store: first, item: toner, doc: receiptOf(one) };
    const [paperLine] = one.lines;
    for (const lineId of [paperLine?.lineId ?? '', String(new Types.ObjectId())]) {
      await byHand(
        async () => {
          const { _id } = await movementOf(one, toner);
          await put(movements, { id: String(_id) }, { $set: { 'source.lineId': oid(lineId) } });
        },
        () =>
          finds({
            documents: [differs('movedQty', place, 18, 0), differs('movedQty', place, 0, 18)],
          }),
      );
    }
  });

  it('one that cites another document with the line of this one is a difference of each', async () => {
    const { first, one, second, two } = here;
    await byHand(
      () => changed({ 'source.docId': oid(two.id), 'source.docNumber': two.number }),
      async () => {
        const found = {
          documents: [
            differs('movedQty', onPaper(receiptOf(one)), 12, 0),
            differs('movedQty', onPaper(receiptOf(two)), 0, 12),
          ],
        };
        await finds(found);
        await finds(found, ofStore(first));
        await finds({}, ofStore(second));
      },
    );
    // And so where only the kind of the document is another's.
    await byHand(
      () => changed({ 'source.docType': 'supplierReturn' }),
      () =>
        finds({
          documents: [
            differs('movedQty', onPaper(receiptOf(one)), 12, 0),
            differs('movedQty', onPaper(['supplierReturn', one]), 0, 12),
          ],
        }),
    );
  });

  it('one of another kind is a difference, though it went the same way, and one the other way', async () => {
    const { first, one, paper } = here;
    const found = {
      documents: [
        differs('movedQty', onPaper(receiptOf(one)), 12, 0),
        differs('movedQty', onPaper(receiptOf(one)), 0, 12),
      ],
    };
    await byHand(
      () => changed({ kind: 'adjustmentIn' }),
      () => finds(found),
    );
    await byHand(
      async () => {
        await changed({ direction: 'out' });
        await putBalance(first, paper, { onHandQty: -24 });
      },
      () => finds(found),
    );
  });

  it('a line that says another quantity is found, and by its order’s counter too', async () => {
    const { mixed, one, paper } = here;
    const ordered: Place = { item: paper, doc: ['purchaseOrder', mixed] };
    await byHand(
      () => put(receipts, one, { $inc: { 'lines.0.acceptedQty': 1 } }),
      () =>
        finds({
          documents: [differs('movedQty', onPaper(receiptOf(one)), 13, 12)],
          counters: [differs('receivedQty', ordered, 8, 7)],
        }),
    );
  });

  it('a line whose item the store does not keep moved nothing; one that says neither is held to have', async () => {
    const { inA, one, storeA, visit } = here;
    const said = (doc: { id: string }, line: number, movedStock: boolean | null) =>
      put(receipts, doc, { $set: { [`lines.${String(line)}.movedStock`]: movedStock } });
    await byHand(
      () => said(one, 0, false),
      () => finds({ documents: [differs('movedQty', onPaper(receiptOf(one)), 0, 12)] }),
    );
    await byHand(
      () => said(inA, 2, null),
      () =>
        finds({
          documents: [
            differs('movedQty', { store: storeA, item: visit, doc: receiptOf(inA) }, 2, 0),
          ],
        }),
    );
  });
});

describe('a line’s counter is what other documents did to it', () => {
  it('received of an order, ordered of a request, returned of a receipt', async () => {
    const { mixed, onItsWay, one, paper, pen } = here;
    for (const [figure, rows, kind, doc, item, by, expected] of [
      ['receivedQty', orders, 'purchaseOrder', mixed, paper, 1, 7],
      ['orderedQty', requests, 'purchaseRequest', onItsWay, pen, -1, 11],
      ['returnedQty', receipts, 'goodsReceipt', one, paper, 1, 6],
    ] as const) {
      await byHand(
        () => put(rows, doc, { $inc: { [`lines.0.${figure}`]: by } }),
        async () => {
          expect(checkOf(await report(), 'counters').differences).toEqual([
            {
              ...{ figure, warehouse: null, expected, actual: expected + by },
              item: { id: item.id, code: item.code, name: item.name },
              document: { kind, id: doc.id, number: doc.number },
            },
          ]);
          await finds({
            counters: [differs(figure, { item, doc: [kind, doc] }, expected, expected + by)],
          });
        },
      );
    }
  });

  it('and nothing of a line that no document did anything to', async () => {
    const { mixed, pen } = here;
    await byHand(
      () => put(orders, mixed, { $inc: { 'lines.3.receivedQty': 1 } }),
      () =>
        finds({
          counters: [differs('receivedQty', { item: pen, doc: ['purchaseOrder', mixed] }, 0, 1)],
        }),
    );
  });

  it('what went back is asked for again only of a return that gave it back', async () => {
    const { mixed, paper, spoiled } = here;
    const ordered: Place = { item: paper, doc: ['purchaseOrder', mixed] };
    await byHand(
      () => put(returns, spoiled, { $set: { gaveBack: false } }),
      () => finds({ counters: [differs('receivedQty', ordered, 12, 7)] }),
    );
  });

  it('what went back to a line that nothing came of is a difference of that line as well', async () => {
    const { mixed, paper, pen, spoiled } = here;
    const nothingCame = mixed.lines[3]?.lineId ?? '';
    const of = (item: { code: string }): Place => ({ item, doc: ['purchaseOrder', mixed] });
    await byHand(
      () => put(returns, spoiled, { $set: { 'lines.0.poLineId': oid(nothingCame) } }),
      () =>
        finds({
          counters: [
            differs('receivedQty', of(paper), 12, 7),
            differs('receivedQty', of(pen), -5, 0),
          ],
        }),
    );
  });
});

describe('a request that nothing is left to buy of has closed', () => {
  it('and one that is still approved is found, bought whole, in part, or not at all', async () => {
    const { boughtWhole, cutShort } = here;
    for (const doc of [boughtWhole, cutShort]) {
      await byHand(
        () => put(requests, doc, { $set: { status: 'approved' } }),
        async () => {
          const row = {
            ...{ figure: 'status', warehouse: null, item: null },
            document: { kind: 'purchaseRequest', id: doc.id, number: doc.number },
            ...{ expected: 'closed', actual: 'approved' },
          };
          expect(checkOf(await report(), 'requests')).toMatchObject({
            ...{ found: 1, differences: [row] },
          });
          await finds({
            requests: [differs('status', { doc: ['purchaseRequest', doc] }, 'closed', 'approved')],
          });
        },
      );
    }
    // Every line of it cut, it reads as one that nothing was ordered of.
    const uncounted = { number: 'ALL-CUT' };
    await byHand(
      async () => {
        const row = await requests.findOne({ _id: oid(cutShort.id) });
        if (row === null) throw new Error('it is there');
        const cutWhole = ({ qty, ...line }: Record<string, unknown>) => ({
          ...{ ...line, qty, _id: new Types.ObjectId(), orderedQty: 0, cancelledQty: qty },
        });
        await requests.insertOne({
          ...{ ...row, ...uncounted, _id: new Types.ObjectId() },
          ...{ status: 'approved', orderStatus: 'notOrdered' },
          lines: (row.lines as Record<string, unknown>[]).map(cutWhole),
        });
      },
      () =>
        finds({
          requests: [
            differs('status', { doc: ['purchaseRequest', uncounted] }, 'closed', 'approved'),
          ],
        }),
    );
  });
});

describe('what differs is read again, both sides in one transaction', () => {
  it('so a receipt that is posted between the movements and the balances is no difference', async () => {
    const { order, storeA } = here;
    for (const query of ['', ofStore(storeA)]) {
      const draft = await begun(order, [came(order, 2, 1)]);
      let landed = false;
      setAdministrationHookForTests(AT_THE_BALANCES, async () => {
        landed = (await posted(draft)).status === 'posted';
      });
      const sent = onBooks(await commandsIn(() => finds({}, query)));
      expect(landed).toBe(true);
      // It did differ in the first pass: that pair was read once more, and the posting's own reads are others.
      const again = sent.filter(inTransaction).filter(({ command }) => isWhole(command));
      expect(again.map(({ of }) => of).filter((of) => of.includes('stock_'))).toEqual([
        ...['aggregate stock_movements', 'find stock_balances'],
      ]);
    }
  });

  it('so none is found while receipts are being posted, one after another', async () => {
    const { glue, second } = here;
    const order = await orderOf([[glue, 6, second]]);
    const drafts = [];
    for (let left = 5; left > 0; left -= 1) {
      drafts.push(await begun(order, [came(order, 0, 1)], {}, second));
    }
    let going = true;
    const posting = (async () => {
      for (const draft of drafts) await posted(draft);
    })().finally(() => {
      going = false;
    });
    let read = 0;
    while (going) {
      await finds({});
      read += 1;
    }
    await posting;
    expect(read).toBeGreaterThan(1);
  });

  /** One thing wrong for each check, and for each figure of the counters. */
  const wrong = async (): Promise<void> => {
    const { boughtWhole, glue, mixed, onItsWay, one, second } = here;
    await putBalance(second, glue, { onHandQty: 1 });
    await alsoMoved({});
    await put(orders, mixed, { $inc: { 'lines.0.receivedQty': 1 } });
    await put(requests, onItsWay, { $inc: { 'lines.0.orderedQty': -1 } });
    await put(receipts, one, { $inc: { 'lines.0.returnedQty': 1 } });
    await put(requests, boughtWhole, { $set: { status: 'approved' } });
  };

  it('each side of each check, and every read of a figure ends in a minute and may use the disk', async () => {
    await byHand(wrong, async () => {
      const sent = onBooks(await commandsIn(() => administrationStockIntegrity({})));
      const again = sent.filter(inTransaction);
      expect(again.map(({ of }) => of)).toEqual([
        ...['aggregate stock_movements', 'find stock_balances'],
        ...['find goods_receipts', 'aggregate stock_movements'],
        ...['find purchase_orders', 'aggregate goods_receipts', 'aggregate supplier_returns'],
        ...['find purchase_requests', 'find purchase_orders'],
        ...['find goods_receipts', 'aggregate supplier_returns'],
        ...['find purchase_orders', 'find purchase_requests'],
      ]);
      // Whether an order still waits is a question that every closing of a request asks, under the api's own.
      expect(sent.filter(({ command }) => !isWhole(command))).toEqual([again.at(-2)]);
    });
  });

  it('and is told once, though the database has the transaction run again', async () => {
    const { commitTransaction } = mongo.ClientSession.prototype;
    await byHand(wrong, async () => {
      const once = await administrationStockIntegrity({});
      expect(once.checks.map(({ found }) => found)).toEqual([1, 1, 3, 1]);
      let commits = 0;
      // Every other one of them is undone, as the server undoes one, and the driver begins again.
      vi.spyOn(mongo.ClientSession.prototype, 'commitTransaction').mockImplementation(
        async function (this: mongo.ClientSession) {
          commits += 1;
          if (commits % 2 === 0) return commitTransaction.call(this);
          await this.abortTransaction();
          const error = new mongo.MongoServerError({ message: 'the attempt is undone' });
          error.addErrorLabel(mongo.MongoErrorLabel.TransientTransactionError);
          throw error;
        },
      );
      const { checks } = await administrationStockIntegrity({});
      // The balances', the documents' of one kind, a figure's of each of the three, and the requests'.
      expect(commits).toBe(2 * 6);
      expect(checks).toEqual(once.checks);
    });
  });
});

describe('it reads', () => {
  it('and writes nothing, whatever it finds and whoever asks', async () => {
    const { db } = mongoose.connection;
    if (db === undefined) throw new Error('connected');
    const all = async () => {
      const names = (await db.listCollections().toArray()).map(({ name }) => name).sort();
      const counts = names.map(async (name) => [name, await db.collection(name).countDocuments()]);
      return { counts: await Promise.all(counts), books: await booksNow() };
    };
    await byHand(
      () => putBalance(here.first, here.paper, { onHandQty: 3, moveSeq: 2 }),
      async () => {
        const before = await all();
        const sent = await commandsIn(async () => {
          expect(checkOf(await report(), 'balances').found).toBe(2);
          await report(ofStore(here.first));
          expect((await asked('', here.inBranch)).status).toBe(403);
          await administrationStockIntegrity({});
        });
        expect(new Set(sent.map(({ commandName }) => commandName))).toEqual(
          new Set(['find', 'aggregate', 'commitTransaction']),
        );
        expect(await all()).toEqual(before);
      },
    );
  });

  it('by the indexes of what it asks after', async () => {
    const { first } = here;
    await byHand(
      async () => {
        await putBalance(first, here.paper, { onHandQty: 1 });
        await put(orders, here.mixed, { $inc: { 'lines.0.receivedQty': 1 } });
        await put(requests, here.onItsWay, { $inc: { 'lines.0.orderedQty': -1 } });
        await put(receipts, here.one, { $inc: { 'lines.0.returnedQty': 1 } });
      },
      async () => {
        const plansOf = async (sent: readonly SentCommand[]) => {
          const plans = new Map<string, Set<string>>();
          for (const { of, commandName, command } of onBooks(sent)) {
            const rows = mongoose.connection.collection(String(command[commandName]));
            const plan =
              commandName === 'find'
                ? await explainFind(rows as typeof movements, { commandName, command })
                : await explainAggregate(rows as typeof movements, { commandName, command });
            const said = plan.stages.includes('COLLSCAN') ? 'the whole of it' : '';
            for (const how of [...plan.indexes, said].filter((one) => one !== '')) {
              plans.set(of, (plans.get(of) ?? new Set()).add(how));
            }
          }
          return Object.fromEntries([...plans].map(([of, how]) => [of, [...how].sort()]));
        };
        const sent = await commandsIn(() => administrationStockIntegrity({}));
        const again = await plansOf(sent.filter(inTransaction));
        expect(again).toEqual({
          'aggregate stock_movements': [expect.stringMatching(/^ix_warehouse_item_(seq|at)$/)],
          'find stock_balances': ['ux_warehouse_item'],
          'find purchase_orders': ['_id_', 'ix_pr'],
          'find purchase_requests': ['_id_'],
          'find goods_receipts': ['_id_'],
          'aggregate goods_receipts': ['ix_po'],
          'aggregate supplier_returns': ['ix_po', 'ix_receipt'],
        });
        // A document's movements by the document, in a store as well; a store's pairs by the store.
        const legs = sent.filter(({ command }) =>
          JSON.stringify(command.pipeline ?? '').includes('source.docId":{"$in"'),
        );
        expect(legs.length).toBeGreaterThan(3);
        expect(await plansOf(legs)).toEqual({ 'aggregate stock_movements': ['ix_source'] });
        const ofOne = await commandsIn(() =>
          administrationStockIntegrity({ warehouseId: first.id }),
        );
        const on = (rows: typeof movements) =>
          ofOne.filter(({ commandName, command }) => command[commandName] === rows.collectionName);
        expect(await plansOf(on(balances))).toEqual({
          'find stock_balances': ['ux_warehouse_item'],
        });
        // And what another store moved is not read for it.
        const pipelines = on(movements).map(({ command }) => JSON.stringify(command.pipeline));
        expect(pipelines.length).toBeGreaterThan(5);
        expect(pipelines.filter((pipeline) => !pipeline.includes(first.id))).toEqual([]);
      },
    );
  });
});

describe('however many there are', () => {
  it('counts all that differ and lists the first hundred, by their numbers', async () => {
    const numbers = Array.from(
      { length: 101 },
      (_, at) => `NONE-${String(at + 1).padStart(3, '0')}`,
    );
    await byHand(
      async () => {
        const row = await paperIn();
        await movements.insertMany(
          // The last number first, so that no order of the database is theirs.
          [...numbers].reverse().map((docNumber, at) => ({
            ...{ ...row, _id: new Types.ObjectId(), qty: 1, moveSeq: 90 + at },
            source: { ...row.source, docId: new Types.ObjectId(), docNumber },
          })),
        );
        await putBalance(here.first, here.paper, { onHandQty: 101, moveSeq: 101 });
      },
      async () => {
        const { checks } = await report();
        expect(checks.map(({ found }) => found)).toEqual([0, 101, 0, 0]);
        const [, { differences } = { differences: [] }] = checks;
        expect(differences.map(({ document }) => document?.number)).toEqual(numbers.slice(0, 100));
      },
    );
  });

  it('asks every document, however many batches they come in', async () => {
    const { compared } = checkOf(await report(), 'documents');
    await byHand(
      async () => {
        const found = await receipts.findOne({ _id: oid(here.one.id) });
        if (found === null) throw new Error('it is there');
        const { _id, lines, ...row } = found;
        expect(String(_id)).toBe(here.one.id);
        await receipts.insertMany(
          Array.from({ length: 1001 }, (_, at) => ({
            ...{ ...row, number: `WALK-${String(at)}`, purchaseOrderId: new Types.ObjectId() },
            lines: [{ ...(lines as object[])[0], _id: new Types.ObjectId(), returnedQty: 0 }],
          })),
        );
      },
      async () => {
        const { checks } = await report();
        expect(checks.map(({ found }) => found)).toEqual([0, 1001, 0, 0]);
        expect(checks[1]?.compared).toBe(compared + 1001);
      },
    );
  });
});

describe('the hook that asks it after every case of the suites of the stores', () => {
  it('fails for a difference of any check that it was not told of, and for one that it was and is not there', async () => {
    const { boughtWhole, first, mixed, one, paper } = here;
    const nothing = { documentId: null, warehouseId: null, itemId: null };
    const onIt = { warehouseId: first.id, itemId: paper.id };
    const each: readonly [hand: () => Promise<void>, known: KnownDifference][] = [
      [
        () => putBalance(first, paper, { onHandQty: 3 }),
        { ...nothing, ...onIt, check: 'balances', figure: 'onHandQty', expected: 6, actual: 9 },
      ],
      [
        () => alsoMoved({}),
        {
          ...{ ...onIt, documentId: one.id, check: 'documents', figure: 'movedQty' },
          ...{ expected: 12, actual: 24 },
        },
      ],
      [
        () => put(orders, mixed, { $inc: { 'lines.0.receivedQty': 1 } }),
        {
          ...{ ...nothing, documentId: mixed.id, itemId: paper.id },
          ...{ check: 'counters', figure: 'receivedQty', expected: 7, actual: 8 },
        },
      ],
      [
        () => put(requests, boughtWhole, { $set: { status: 'approved' } }),
        {
          ...{ ...nothing, documentId: boughtWhole.id, check: 'requests', figure: 'status' },
          ...{ expected: 'closed', actual: 'approved' },
        },
      ],
    ];
    await stockIntegrityHeld();
    for (const [hand, known] of each) {
      await expect(stockIntegrityHeld([known]), known.check).rejects.toThrow(/all that one did/);
      await byHand(hand, async () => {
        await stockIntegrityHeld([known]);
        await expect(stockIntegrityHeld(), known.check).rejects.toThrow(/no world planted/);
        await expect(stockIntegrityHeld([{ ...known, actual: 1 }])).rejects.toThrow(
          /no world planted/,
        );
      });
    }
  });
});
