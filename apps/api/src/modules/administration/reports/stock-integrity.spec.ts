// The integrity report (P5 plan §7.15): four checks over what the features answer it, whatever differs read
// again in a transaction before it is told, and nothing read for whoever may not have it. The features are
// mocked by one small set of books, which a transaction may see otherwise than the first pass did; what
// their own functions read is their own specs', and the whole path on a real database the integration suite's.
import {
  ADMINISTRATION_STOCK_DOCUMENT_KINDS,
  type AdministrationStockDocumentKind,
  type AdministrationStockIntegrityCheck,
  type AdministrationStockIntegrityDto,
  type DataScope,
} from '@ecms/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '../../../shared/types';
import type { CountedDocument, PostedDocument, ReportRead } from '../shared/report-read';
import { setAdministrationHookForTests } from '../shared/test-hooks';
import type { booksOfMovements, MovedLeg } from '../warehouses/stock/index';

interface Books {
  movements: Record<string, [onHandQty: number, moveSeq: number]>;
  balances: Record<string, [onHandQty: number, moveSeq: number]>;
  posted: Record<AdministrationStockDocumentKind, PostedDocument[]>;
  legs: Record<AdministrationStockDocumentKind, MovedLeg[]>;
  /** What moved and cites none of those. */
  uncited: { warehouseId: string; itemId: string; qty: number }[];
  received: CountedDocument[];
  accepted: Record<string, number>;
  givenBack: Record<string, number>;
  ordered: CountedDocument[];
  held: Record<string, number>;
  returned: CountedDocument[];
  tookBack: Record<string, number>;
  approved: { id: string; number: string; served: boolean; claimed: boolean }[];
  /** What the requests for material say was issued of them, and what the issues say came back. */
  issued: CountedDocument[];
  gaveOut: Record<string, number>;
  cameBack: CountedDocument[];
  broughtBack: Record<string, number>;
  asked: { id: string; number: string; served: boolean }[];
}

const mocks = vi.hoisted(() => ({
  first: null as unknown,
  second: null as unknown,
  reads: [] as string[],
  /** How many times the driver runs a transaction's callback. */
  runs: 1,
  transactions: 0,
}));
const SESSION = vi.hoisted(() => ({ id: 'the transaction' }));

/** What a read sees: the first pass's books, or the transaction's. */
const seen = (name: string, session: unknown): Books => {
  mocks.reads.push(session === SESSION ? `${name} again` : name);
  return (session === SESSION ? mocks.second : mocks.first) as Books;
};
const asked = <T extends { id: string }>(
  name: string,
  read: ReportRead,
  of: (books: Books) => T[],
): Promise<T[]> => {
  const rows = of(seen(name, 'session' in read ? read.session : null));
  if ('ids' in read) return Promise.resolve(rows.filter(({ id }) => read.ids.includes(id)));
  const { after } = read;
  // Two at a time, so that a walk has more than one batch.
  return Promise.resolve(rows.filter(({ id }) => after === null || id > after).slice(0, 2));
};
const sums = (name: string, of: (books: Books) => Record<string, number>) =>
  vi.fn((_: readonly string[], session: unknown) =>
    Promise.resolve(new Map(Object.entries(of(seen(name, session))))),
  );
const posted =
  (kind: AdministrationStockDocumentKind) => (read: ReportRead, warehouseId?: string) =>
    asked(kind, read, (books) =>
      books.posted[kind].filter(
        (one) => warehouseId === undefined || one.warehouseId === warehouseId,
      ),
    );
const booksOf =
  (side: 'movements' | 'balances') => (of: Parameters<typeof booksOfMovements>[0]) => {
    const rows = Object.entries(seen(side, 'session' in of ? of.session : null)[side])
      .filter(([key]) =>
        'keys' in of
          ? of.keys.includes(key)
          : of.warehouseId === undefined || key.startsWith(of.warehouseId),
      )
      .map(([key, [onHandQty, moveSeq]]) => {
        const [warehouseId, itemId] = key.split(':');
        return [key, { warehouseId, itemId, onHandQty, moveSeq }] as const;
      });
    return Promise.resolve(new Map(rows));
  };
const inStore = (legs: readonly MovedLeg[], warehouseId?: string) =>
  legs.filter((leg) => warehouseId === undefined || leg.warehouseId === warehouseId);

vi.mock('../../../platform/kernel/unit-of-work', () => ({
  unitOfWork: async (fn: (session: unknown) => Promise<unknown>) => {
    mocks.transactions += 1;
    let answer: unknown;
    for (let run = 0; run < mocks.runs; run += 1) answer = await fn(SESSION);
    return answer;
  },
}));
vi.mock('../warehouses/stock/index', () => ({
  pairKey: (store: unknown, item: unknown) => `${String(store)}:${String(item)}`,
  isPairKey: (key: string) => !key.includes('null'),
  booksOfMovements: booksOf('movements'),
  booksOfBalances: booksOf('balances'),
  legsOfDocuments: (
    kind: AdministrationStockDocumentKind,
    ids: readonly string[],
    session: unknown,
    warehouseId?: string,
  ) =>
    Promise.resolve(
      inStore(seen('legs', session).legs[kind], warehouseId).filter(({ docId }) =>
        ids.includes(docId),
      ),
    ),
  documentsThatMoved: async function* (
    kind: AdministrationStockDocumentKind,
    warehouseId?: string,
  ) {
    const legs = inStore(seen('others', null).legs[kind], warehouseId);
    for (const _id of new Set(legs.map(({ docId }) => docId))) yield await Promise.resolve({ _id });
  },
  movedByNoDocument: (warehouseId?: string) =>
    Promise.resolve(
      seen('uncited', null).uncited.filter(
        (one) => warehouseId === undefined || one.warehouseId === warehouseId,
      ),
    ),
}));
vi.mock('../warehouses/goods-receipts/index', () => ({
  postedReceiptLines: posted('goodsReceipt'),
  acceptedOfOrders: sums('accepted', ({ accepted }) => accepted),
  returnedCounters: (read: ReportRead) => asked('returned', read, ({ returned }) => returned),
}));
vi.mock('../warehouses/supplier-returns/index', () => ({
  postedReturnLines: posted('supplierReturn'),
  givenBackOfOrders: sums('givenBack', ({ givenBack }) => givenBack),
  returnedOfReceipts: sums('tookBack', ({ tookBack }) => tookBack),
}));
vi.mock('../warehouses/opening-balances/index', () => ({
  postedOpeningLines: posted('openingBalance'),
}));
vi.mock('../warehouses/stock-adjustments/index', () => ({
  postedAdjustmentLines: posted('stockAdjustment'),
}));
vi.mock('../warehouses/stock-issues/index', () => ({
  postedStockIssueLines: posted('stockIssue'),
  issuedOfRequests: sums('gaveOut', ({ gaveOut }) => gaveOut),
  returnedOfIssueCounters: (read: ReportRead) =>
    asked('cameBack', read, ({ cameBack }) => cameBack),
}));
vi.mock('../warehouses/stock-returns/index', () => ({
  postedStockReturnLines: posted('stockReturn'),
  returnedOfIssues: sums('broughtBack', ({ broughtBack }) => broughtBack),
}));
vi.mock('../warehouses/material-requests/index', () => ({
  issuedCounters: (read: ReportRead) => asked('issued', read, ({ issued }) => issued),
  approvedMaterialRequests: (read: ReportRead) => asked('asked', read, (books) => books.asked),
  materialRequestsLeftOpen: (ids: readonly string[], session: unknown) =>
    Promise.resolve(
      seen('left unissued', session).asked.filter(({ id, served }) => ids.includes(id) && served),
    ),
}));
vi.mock('../procurement/purchase-orders/index', () => ({
  receivedCounters: (read: ReportRead) => asked('received', read, ({ received }) => received),
  heldOfRequests: sums('held', ({ held }) => held),
}));
vi.mock('../procurement/purchase-requests/index', () => ({
  orderedCounters: (read: ReportRead) => asked('ordered', read, ({ ordered }) => ordered),
  approvedRequests: (read: ReportRead) => asked('approved', read, ({ approved }) => approved),
  requestsLeftOpen: (ids: readonly string[], session: unknown) =>
    Promise.resolve(
      seen('left open', session).approved.filter(
        ({ id, served, claimed }) => ids.includes(id) && served && !claimed,
      ),
    ),
}));
const named = (code: string) => ({ ar: `اسم ${code}`, en: `Name ${code}` });
/** What is on file: whatever is in the books, but what begins with «gone». */
const onFile = <T>(ids: readonly string[], of: (id: string) => T) => {
  mocks.reads.push('names');
  return Promise.resolve(
    new Map(ids.filter((id) => !id.startsWith('gone')).map((id) => [id, of(id)])),
  );
};
vi.mock('../warehouses/warehouses/index', () => ({
  warehouseSnapsOf: (ids: readonly string[]) =>
    onFile(ids, (id) => ({
      warehouseId: id,
      snap: { code: id.toUpperCase(), name: named(id), branchName: null },
    })),
}));
vi.mock('../catalog/items/index', () => ({
  itemSnapsOf: (ids: readonly string[]) =>
    onFile(ids, (id) => ({ snap: { itemCode: id.toUpperCase(), itemName: named(id) } })),
}));

const { administrationStockIntegrity, stockIntegrityFor } = await import('./stock-integrity');

const doc = (
  kind: AdministrationStockDocumentKind,
  lineKind: PostedDocument['lines'][number]['kind'],
  qty: number,
): PostedDocument => ({
  ...{ id: `${kind}1`, number: `${kind} 1`, warehouseId: 's1' },
  lines: [{ lineId: `${kind}L`, itemId: 'pen', kind: lineKind, qty }],
});
const legOf = (
  { id, number, warehouseId, lines: [line] }: PostedDocument,
  direction: 'in' | 'out',
  over: Partial<MovedLeg> = {},
): MovedLeg => ({
  ...{ docId: id, docNumber: String(number), warehouseId, direction },
  ...{ lineId: line?.lineId ?? '', itemId: 'pen', kind: line?.kind ?? 'goodsReceipt' },
  qty: line?.qty ?? 0,
  ...over,
});
const counts = (id: string, counted: number): CountedDocument => ({
  ...{ id, number: `N-${id}` },
  lines: [{ lineId: `${id}L`, itemId: 'pen', counted }],
});

/** Books in which everything agrees: one document of each kind, three orders, two requests of each kind. */
const clean = (): Books => {
  const [receipt, back, opening, adjustment, handedOut, handedBack] = [
    doc('goodsReceipt', 'goodsReceipt', 12),
    doc('supplierReturn', 'supplierReturn', 5),
    doc('openingBalance', 'openingBalance', 40),
    doc('stockAdjustment', 'adjustmentOut', 9),
    doc('stockIssue', 'issue', 3),
    doc('stockReturn', 'issueReturn', 2),
  ];
  return {
    movements: { 's1:pen': [38, 4], 's2:ink': [6, 1] },
    // The last was made before its first use.
    balances: { 's1:pen': [38, 4], 's2:ink': [6, 1], 's2:glue': [0, 0] },
    posted: {
      goodsReceipt: [receipt],
      supplierReturn: [back],
      openingBalance: [opening],
      stockAdjustment: [adjustment],
      stockIssue: [handedOut],
      stockReturn: [handedBack],
    },
    legs: {
      goodsReceipt: [legOf(receipt, 'in')],
      supplierReturn: [legOf(back, 'out')],
      openingBalance: [legOf(opening, 'in')],
      stockAdjustment: [legOf(adjustment, 'out')],
      stockIssue: [legOf(handedOut, 'out')],
      stockReturn: [legOf(handedBack, 'in')],
    },
    uncited: [],
    received: [counts('po1', 7), counts('po2', 0), counts('po3', 4)],
    accepted: { po1L: 12, po3L: 4 },
    givenBack: { po1L: 5 },
    ordered: [counts('pr1', 8), counts('pr2', 0)],
    held: { pr1L: 8 },
    returned: [counts('gr1', 5)],
    tookBack: { gr1L: 5 },
    approved: [
      { id: 'pr1', number: 'PR 1', served: true, claimed: true },
      { id: 'pr2', number: 'PR 2', served: false, claimed: false },
      { id: 'pr3', number: 'PR 3', served: false, claimed: false },
    ],
    issued: [counts('mr1', 3), counts('mr2', 0)],
    gaveOut: { mr1L: 3 },
    cameBack: [counts('si1', 2)],
    broughtBack: { si1L: 2 },
    asked: [{ id: 'mr1', number: 'MR 1', served: false }],
  };
};
/** The first pass's books changed, and the transaction's: the same, unless the case says otherwise. */
const plant = (change: (books: Books) => void, again: (books: Books) => void = change): void => {
  const [first, second] = [clean(), clean()];
  change(first);
  again(second);
  [mocks.first, mocks.second] = [first, second];
};
const asIs = (): void => undefined;
const of = (report: AdministrationStockIntegrityDto, check: AdministrationStockIntegrityCheck) => {
  const found = report.checks.find((one) => one.check === check);
  if (found === undefined) throw new Error(check);
  return found;
};
const founds = ({ checks }: AdministrationStockIntegrityDto) =>
  Object.fromEntries(checks.flatMap(({ check, found }) => (found === 0 ? [] : [[check, found]])));

beforeEach(() => {
  plant(asIs);
  mocks.reads.length = 0;
  mocks.runs = 1;
  mocks.transactions = 0;
});

describe('books that agree', () => {
  it('are four checks in their order, each with all that it compared and nothing found', async () => {
    const { checkedAt, warehouse, checks } = await administrationStockIntegrity({});
    expect(Number.isNaN(Date.parse(checkedAt))).toBe(false);
    expect(warehouse).toBeNull();
    expect(checks).toEqual([
      { check: 'balances', ran: true, compared: 3, found: 0, differences: [] },
      { check: 'documents', ran: true, compared: 6, found: 0, differences: [] },
      { check: 'counters', ran: true, compared: 9, found: 0, differences: [] },
      { check: 'requests', ran: true, compared: 4, found: 0, differences: [] },
    ]);
  });

  it('are read again for one thing alone: a request that is bought whole and still waits for an order', async () => {
    await administrationStockIntegrity({});
    expect(mocks.reads.filter((read) => read.endsWith(' again'))).toEqual(['left open again']);
  });
});

describe('what differs is found by its own check, and by no other', () => {
  it.each<
    [string, (books: Books) => void, [string, string | null, string | null, number, number][]]
  >([
    [
      'a balance',
      (books) => (books.balances['s1:pen'] = [41, 4]),
      [['onHandQty', 'S1', null, 38, 41]],
    ],
    [
      'how many moved it',
      (books) => (books.balances['s1:pen'] = [38, 3]),
      [['moveSeq', 'S1', null, 4, 3]],
    ],
    [
      'a balance that is not there',
      (books) => delete books.balances['s2:ink'],
      [
        ['onHandQty', 'S2', null, 6, 0],
        ['moveSeq', 'S2', null, 1, 0],
      ],
    ],
    [
      'a balance that nothing moved',
      (books) => (books.balances['s2:glue'] = [2, 1]),
      [
        ['onHandQty', 'S2', null, 0, 2],
        ['moveSeq', 'S2', null, 0, 1],
      ],
    ],
  ])('%s', async (_, change, expected) => {
    plant(change);
    const report = await administrationStockIntegrity({});
    expect(founds(report)).toEqual({ balances: expected.length });
    expect(
      of(report, 'balances').differences.map((one) => [
        ...[one.figure, one.warehouse?.code, one.document, one.expected, one.actual],
      ]),
    ).toEqual(expected);
  });

  it.each(ADMINISTRATION_STOCK_DOCUMENT_KINDS)(
    'a movement that is missing, twice, or in another store: %s',
    async (kind) => {
      const moved = (change: (leg: MovedLeg) => MovedLeg[]) => {
        plant((books) => (books.legs[kind] = books.legs[kind].flatMap(change)));
        return administrationStockIntegrity({});
      };
      const said = (report: AdministrationStockIntegrityDto) =>
        of(report, 'documents').differences.map((one) => [
          ...[one.figure, one.warehouse?.code, one.document, one.expected, one.actual],
        ]);
      const qty = clean().legs[kind][0]?.qty ?? 0;
      const document = { kind, id: `${kind}1`, number: `${kind} 1` };

      const missing = await moved(() => []);
      expect(founds(missing)).toEqual({ documents: 1 });
      expect(said(missing)).toEqual([['movedQty', 'S1', document, qty, 0]]);

      const twice = await moved((leg) => [leg, leg]);
      expect(founds(twice)).toEqual({ documents: 1 });
      expect(said(twice)).toEqual([['movedQty', 'S1', document, qty, 2 * qty]]);

      const elsewhere = await moved((leg) => [{ ...leg, warehouseId: 's2' }]);
      expect(founds(elsewhere)).toEqual({ documents: 2 });
      expect(said(elsewhere)).toEqual([
        ['movedQty', 'S1', document, qty, 0],
        ['movedQty', 'S2', document, 0, qty],
      ]);
    },
  );

  it('a movement of a document that is not posted, or not there at all', async () => {
    plant((books) => {
      const [leg] = books.legs.goodsReceipt;
      if (leg !== undefined) {
        books.legs.goodsReceipt.push({ ...leg, docId: 'draft1', docNumber: 'GRN 9' });
      }
    });
    const report = await administrationStockIntegrity({});
    expect(founds(report)).toEqual({ documents: 1 });
    expect(of(report, 'documents')).toMatchObject({
      compared: 7,
      differences: [
        {
          document: { kind: 'goodsReceipt', id: 'draft1', number: 'GRN 9' },
          ...{ expected: 0, actual: 12 },
        },
      ],
    });
  });

  it('a movement that cites no document, told once and by the report of its own store', async () => {
    plant((books) => (books.uncited = [{ warehouseId: 's2', itemId: 'ink', qty: 12 }]));
    const row = {
      ...{ figure: 'movedQty', document: null, expected: 0, actual: 12 },
      warehouse: { id: 's2', code: 'S2', name: named('s2') },
      item: { id: 'ink', code: 'INK', name: named('ink') },
    };
    const report = await administrationStockIntegrity({});
    expect(founds(report)).toEqual({ documents: 1 });
    expect(of(report, 'documents')).toMatchObject({ compared: 7, differences: [row] });
    for (const [warehouseId, found] of [
      ['s1', 0],
      ['s2', 1],
    ] as const) {
      expect(of(await administrationStockIntegrity({ warehouseId }), 'documents').found).toBe(
        found,
      );
    }
  });

  it.each<[string, (books: Books) => void, [string, string, string, number, number]]>([
    [
      'what an order received, less what went back to it',
      (books) => (books.received[0] = counts('po1', 12)),
      ['receivedQty', 'purchaseOrder', 'po1', 7, 12],
    ],
    [
      'what went back of an order’s line that no receipt accepted anything of',
      (books) => (books.givenBack.po2L = 3),
      ['receivedQty', 'purchaseOrder', 'po2', -3, 0],
    ],
    [
      'an order of the walk’s second batch',
      (books) => (books.received[2] = counts('po3', 0)),
      ['receivedQty', 'purchaseOrder', 'po3', 4, 0],
    ],
    [
      'what was ordered of a request',
      (books) => (books.ordered[0] = counts('pr1', 9)),
      ['orderedQty', 'purchaseRequest', 'pr1', 8, 9],
    ],
    [
      'what went back of a receipt',
      (books) => (books.returned[0] = counts('gr1', 0)),
      ['returnedQty', 'goodsReceipt', 'gr1', 5, 0],
    ],
    [
      'what was issued of a request for material',
      (books) => (books.issued[0] = counts('mr1', 4)),
      ['issuedQty', 'materialRequest', 'mr1', 3, 4],
    ],
    [
      'what came back of an issue',
      (books) => (books.broughtBack = {}),
      ['returnedQty', 'stockIssue', 'si1', 0, 2],
    ],
  ])('a counter: %s', async (_, change, [figure, kind, id, expected, actual]) => {
    plant(change);
    const report = await administrationStockIntegrity({});
    expect(founds(report)).toEqual({ counters: 1 });
    // The lines of three orders, two requests of each kind, a receipt and an issue, each compared once though
    // one is read again.
    expect(of(report, 'counters').compared).toBe(9);
    expect(of(report, 'counters').differences).toEqual([
      {
        ...{ figure, warehouse: null, item: { id: 'pen', code: 'PEN', name: named('pen') } },
        ...{ document: { kind, id, number: `N-${id}` }, expected, actual },
      },
    ]);
  });

  it('an approved request that should have closed, and not one that waits for an order', async () => {
    plant((books) => {
      books.approved = [
        { id: 'pr1', number: 'PR 1', served: true, claimed: true },
        { id: 'pr2', number: 'PR 2', served: true, claimed: false },
      ];
    });
    const report = await administrationStockIntegrity({});
    expect(founds(report)).toEqual({ requests: 1 });
    expect(of(report, 'requests').differences).toEqual([
      {
        ...{ figure: 'status', warehouse: null, item: null },
        document: { kind: 'purchaseRequest', id: 'pr2', number: 'PR 2' },
        ...{ expected: 'closed', actual: 'approved' },
      },
    ]);
  });

  it('a request for material with nothing left to issue, which nothing holds open', async () => {
    plant((books) => {
      books.asked = [
        { id: 'mr1', number: 'MR 1', served: true },
        { id: 'mr2', number: 'MR 2', served: false },
      ];
    });
    const report = await administrationStockIntegrity({});
    expect(founds(report)).toEqual({ requests: 1 });
    expect(of(report, 'requests')).toMatchObject({
      compared: 5,
      differences: [
        {
          document: { kind: 'materialRequest', id: 'mr1', number: 'MR 1' },
          ...{ expected: 'closed', actual: 'approved' },
        },
      ],
    });
  });
});

describe('the second read', () => {
  /** One fault for each check, and for each of its parts. */
  const faults = (books: Books): void => {
    books.balances['s1:pen'] = [41, 4];
    books.legs.openingBalance = [];
    books.received[0] = counts('po1', 12);
    books.ordered[0] = counts('pr1', 9);
    books.returned[0] = counts('gr1', 0);
    books.issued[0] = counts('mr1', 4);
    books.cameBack[0] = counts('si1', 0);
    books.approved = [{ id: 'pr2', number: 'PR 2', served: true, claimed: false }];
    books.asked = [{ id: 'mr1', number: 'MR 1', served: true }];
  };

  it('is what is told: a difference that is gone by then was a posting that landed', async () => {
    plant(faults, asIs);
    expect(founds(await administrationStockIntegrity({}))).toEqual({});
  });

  it('is both sides of what differed and of nothing else, in the transaction', async () => {
    plant(faults);
    expect(founds(await administrationStockIntegrity({}))).toEqual({
      ...{ balances: 1, documents: 1, counters: 5, requests: 2 },
    });
    expect(mocks.reads.filter((read) => read.endsWith(' again'))).toEqual([
      ...['movements again', 'balances again', 'openingBalance again', 'legs again'],
      ...['received again', 'accepted again', 'givenBack again', 'ordered again', 'held again'],
      ...['returned again', 'tookBack again', 'issued again', 'gaveOut again'],
      ...['cameBack again', 'broughtBack again', 'left open again', 'left unissued again'],
    ]);
  });

  it('is of no pair without its two ids, which no posting writes: that one is told as it was read', async () => {
    plant((books) => {
      books.movements['s1:null'] = [12, 1];
      books.balances['s1:pen'] = [41, 4];
    }, asIs);
    const { differences } = of(await administrationStockIntegrity({}), 'balances');
    expect(differences).toMatchObject([
      { figure: 'onHandQty', item: { id: 'null' }, expected: 12, actual: 0 },
      { figure: 'moveSeq', item: { id: 'null' }, expected: 1, actual: 0 },
    ]);
  });

  it('tells a difference once, however often the driver runs its transaction', async () => {
    plant(faults);
    mocks.runs = 3;
    expect(founds(await administrationStockIntegrity({}))).toEqual({
      ...{ balances: 1, documents: 1, counters: 5, requests: 2 },
    });
  });

  it('tells a pair or a document once, whichever two figures of it differ', async () => {
    plant((books) => {
      books.balances['s1:pen'] = [41, 9];
      const [receipt] = books.posted.goodsReceipt;
      receipt?.lines.push({ lineId: 'L2', itemId: 'ink', kind: 'goodsReceipt', qty: 3 });
      books.legs.goodsReceipt = [];
    });
    expect(founds(await administrationStockIntegrity({}))).toEqual({ balances: 2, documents: 2 });
  });

  it('follows a pause between the ledger and the balances, where a posting may land', async () => {
    const order: string[] = [];
    setAdministrationHookForTests('stockIntegrity.balances.betweenReads', async () => {
      order.push(...mocks.reads);
      // A receipt of 5 pens is posted now: the balances read next have it, the movements had not.
      const { movements, balances } = mocks.first as Books;
      movements['s1:pen'] = [43, 5];
      balances['s1:pen'] = [43, 5];
      mocks.second = mocks.first;
      return Promise.resolve();
    });
    expect(founds(await administrationStockIntegrity({}))).toEqual({});
    expect(order).toEqual(['movements']);
    expect(mocks.reads).toContain('balances again');
  });
});

describe('what is told of many', () => {
  const many = (books: Books, store: string): void => {
    for (let n = 0; n < 101; n += 1) {
      books.balances[`${store}:item${String(100 - n).padStart(3, '0')}`] = [1, 0];
    }
  };

  it('a hundred by store and item, and how many there are; read again a hundred at a time', async () => {
    plant((books) => {
      many(books, 's1');
    });
    const { found, compared, differences } = of(await administrationStockIntegrity({}), 'balances');
    expect([found, compared]).toEqual([101, 104]);
    expect(differences.map(({ item }) => item?.code)).toEqual(
      Array.from({ length: 100 }, (_, n) => `ITEM${String(n).padStart(3, '0')}`),
    );
    // Two of them, and the one of the request that waits.
    expect(mocks.transactions).toBe(3);
  });

  it('one with two figures that differ is read again once, wherever a hundred ends', async () => {
    plant((books) => {
      many(books, 's1');
      // The hundredth of what differs, and the one after it.
      books.balances['s1:item001'] = [1, 1];
    });
    expect(of(await administrationStockIntegrity({}), 'balances').found).toBe(102);
  });

  it('a store and an item that are gone are told by their ids', async () => {
    plant((books) => (books.balances['gone1:gone2'] = [1, 0]));
    expect(of(await administrationStockIntegrity({}), 'balances').differences).toEqual([
      {
        ...{ figure: 'onHandQty', document: null, expected: 0, actual: 1 },
        warehouse: { id: 'gone1', code: null, name: null },
        item: { id: 'gone2', code: null, name: null },
      },
    ]);
  });
});

describe('the report of one store', () => {
  it('runs the two checks that are of one, over what is its own, and says that the others did not run', async () => {
    plant((books) => {
      books.balances['s1:pen'] = [41, 4];
      books.balances['s2:ink'] = [9, 1];
      books.received[0] = counts('po1', 12);
      const [leg] = books.legs.goodsReceipt;
      if (leg !== undefined) books.legs.goodsReceipt = [{ ...leg, warehouseId: 's2' }];
    });
    const { warehouse, checks } = await administrationStockIntegrity({ warehouseId: 's2' });
    expect(warehouse).toEqual({ id: 's2', code: 'S2', name: named('s2') });
    expect(
      checks.map(({ check, ran, compared, found, differences }) => [
        ...[check, ran, compared, found],
        differences.map(({ warehouse: store, actual }) => [store?.code, actual]),
      ]),
    ).toEqual([
      ['balances', true, 2, 1, [['S2', 9]]],
      ['documents', true, 1, 1, [['S2', 12]]],
      ['counters', false, 0, 0, []],
      ['requests', false, 0, 0, []],
    ]);
    for (const read of [
      ...['received', 'ordered', 'returned', 'issued', 'cameBack', 'approved', 'asked'],
    ]) {
      expect(mocks.reads).not.toContain(read);
    }
  });

  it('asks after no document that moved in another store alone', async () => {
    const { checks } = await administrationStockIntegrity({ warehouseId: 's2' });
    expect(checks.map(({ compared }) => compared)).toEqual([2, 0, 0, 0]);
    expect(mocks.reads).toContain('others');
    expect(mocks.reads).not.toContain('legs');
  });

  it('has its own half of a line that moved in another store, and the other store has the other', async () => {
    plant((books) => {
      const [leg] = books.legs.goodsReceipt;
      if (leg !== undefined) books.legs.goodsReceipt = [{ ...leg, warehouseId: 's2' }];
    });
    for (const [warehouseId, expected, actual] of [
      ['s1', 12, 0],
      ['s2', 0, 12],
    ] as const) {
      const { differences } = of(await administrationStockIntegrity({ warehouseId }), 'documents');
      expect(differences, warehouseId).toMatchObject([
        { warehouse: { id: warehouseId }, expected, actual },
      ]);
    }
  });

  it('of a store that is not on file is refused, and is no clean report of nothing', async () => {
    await expect(administrationStockIntegrity({ warehouseId: 'gone1' })).rejects.toMatchObject({
      httpStatus: 404,
      message: 'warehouse not found',
    });
    expect(mocks.reads).toEqual(['names']);
  });
});

describe('who may ask', () => {
  const holding = (scope: DataScope | null): AuthContext =>
    ({
      permissions: scope === null ? {} : { 'administrationStock.view': scope },
      ...{ roles: [], branches: ['b1'], branchId: 'b1' },
    }) as unknown as AuthContext;

  it('whoever holds the stock’s view for the whole company', async () => {
    const { checks } = await stockIntegrityFor({ warehouseId: 's1' }, holding('organization'));
    expect(checks).toHaveLength(4);
  });

  it('who has chosen a branch in the top bar has the company’s all the same', async () => {
    const report = await stockIntegrityFor(
      {},
      { ...holding('organization'), activeBranchId: 'b1' },
    );
    expect(report.warehouse).toBeNull();
    expect(report.checks.map(({ ran }) => ran)).toEqual([true, true, true, true]);
    expect(report.checks[0]?.compared).toBe(3);
  });

  it.each(['branch', 'department', 'section', 'own', null] as const)(
    'nobody who holds it for less, and nothing is read: %s',
    async (scope) => {
      for (const query of [{}, { warehouseId: 's1' }, { warehouseId: 'gone1' }]) {
        await expect(stockIntegrityFor(query, holding(scope))).rejects.toMatchObject({
          httpStatus: 403,
          code: 'FORBIDDEN',
        });
      }
      expect(mocks.reads).toEqual([]);
    },
  );
});
