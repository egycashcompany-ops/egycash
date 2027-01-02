// The integrity report, «مطابقة الأرصدة» (P5 plan §7.15; design §2.4.8): the balances, the documents, the
// counters and the requests, each set beside what it follows from. It reads, and corrects nothing: a
// difference is a fault of the system or a hand on its database, which people look into, and an adjustment
// closes none. Nor does it leave an audit row.
//
// The first pass is many reads, and a posting between two of them looks like a difference. So whatever
// differs is read once more, both sides in one transaction, and only what still differs is told. What no
// posting can write, a row without the ids that every one of them has, is told as it was read.
import {
  ADMINISTRATION_STOCK_DOCUMENT_KINDS,
  ADMINISTRATION_STOCK_INTEGRITY_CHECKS,
  ADMINISTRATION_STOCK_INTEGRITY_LISTED_MAX,
  type AdministrationStockDifferenceDto,
  type AdministrationStockDocumentKind,
  type AdministrationStockIntegrityCheck,
  type AdministrationStockIntegrityCheckDto,
  type AdministrationStockIntegrityDto,
  type AdministrationStockIntegrityQuery,
} from '@ecms/contracts';
import type { ClientSession } from 'mongoose';
import { unitOfWork } from '../../../platform/kernel/unit-of-work';
import { assertOrganizationScope } from '../../../shared/base/org-authority';
import { NotFoundError } from '../../../shared/errors';
import type { AuthContext } from '../../../shared/types';
import { itemSnapsOf } from '../catalog/items/index';
import { heldOfRequests, receivedCounters } from '../procurement/purchase-orders/index';
import {
  approvedRequests,
  orderedCounters,
  requestsLeftOpen,
} from '../procurement/purchase-requests/index';
import type { CountedDocument, PostedDocument, ReportRead } from '../shared/report-read';
import { runAdministrationHook } from '../shared/test-hooks';
import {
  acceptedOfOrders,
  postedReceiptLines,
  returnedCounters,
} from '../warehouses/goods-receipts/index';
import {
  approvedMaterialRequests,
  issuedCounters,
  materialRequestsLeftOpen,
} from '../warehouses/material-requests/index';
import { postedOpeningLines } from '../warehouses/opening-balances/index';
import { postedAdjustmentLines } from '../warehouses/stock-adjustments/index';
import {
  issuedOfRequests,
  postedStockIssueLines,
  returnedOfIssueCounters,
} from '../warehouses/stock-issues/index';
import { postedStockReturnLines, returnedOfIssues } from '../warehouses/stock-returns/index';
import {
  booksOfBalances,
  booksOfMovements,
  documentsThatMoved,
  isPairKey,
  legsOfDocuments,
  movedByNoDocument,
  pairKey,
} from '../warehouses/stock/index';
import {
  givenBackOfOrders,
  postedReturnLines,
  returnedOfReceipts,
} from '../warehouses/supplier-returns/index';
import { warehouseSnapsOf } from '../warehouses/warehouses/index';
import {
  compareBooks,
  compareCounters,
  compareDocuments,
  inReportOrder,
  leftOpen,
  type Compared,
  type StockDifference,
} from './stock-integrity-rules';

/** How many are read again in one transaction, which has to end well before the server ends it. */
const AGAIN_BATCH = 100;

/** All of a feature's documents, a batch at a time. */
const walk = async function* <Doc extends { id: string }>(
  next: (read: ReportRead) => Promise<Doc[]>,
): AsyncGenerator<Doc[]> {
  let batch = await next({ after: null });
  for (let last = batch.at(-1); last !== undefined; last = batch.at(-1)) {
    yield batch;
    batch = await next({ after: last.id });
  }
};

const batchesOf = (ids: readonly string[]): string[][] =>
  Array.from({ length: Math.ceil(ids.length / AGAIN_BATCH) }, (_, at) =>
    ids.slice(at * AGAIN_BATCH, (at + 1) * AGAIN_BATCH),
  );

/**
 * What still differs of these, read `again` in a transaction. All of them, for a false one would be counted;
 * and what a batch found is what its transaction answers, since the driver may run one twice.
 */
const settled = async (
  candidates: readonly string[],
  again: (ids: readonly string[], session: ClientSession) => Promise<StockDifference[]>,
): Promise<StockDifference[]> => {
  const found: StockDifference[] = [];
  for (const ids of batchesOf([...new Set(candidates)])) {
    found.push(...(await unitOfWork((session) => again(ids, session))));
  }
  return found;
};

const documentsOf = (differences: readonly StockDifference[]): string[] =>
  differences.flatMap(({ document }) => (document === null ? [] : [document.id]));

const checkBalances = async (warehouseId?: string): Promise<Compared> => {
  const movements = await booksOfMovements({ warehouseId });
  await runAdministrationHook('stockIntegrity.balances.betweenReads');
  const { compared, differences } = compareBooks(movements, await booksOfBalances({ warehouseId }));
  const keyOf = ({ warehouseId: store, itemId }: StockDifference): string => pairKey(store, itemId);
  const again = await settled(differences.map(keyOf).filter(isPairKey), async (keys, session) => {
    const moved = await booksOfMovements({ keys, session });
    return compareBooks(moved, await booksOfBalances({ keys, session })).differences;
  });
  return {
    compared,
    differences: [...differences.filter((one) => !isPairKey(keyOf(one))), ...again],
  };
};

/** What each kind of document should have moved, by the feature that posts it. */
const POSTED: Record<
  AdministrationStockDocumentKind,
  (read: ReportRead, warehouseId?: string) => Promise<PostedDocument[]>
> = {
  goodsReceipt: postedReceiptLines,
  supplierReturn: postedReturnLines,
  openingBalance: postedOpeningLines,
  stockAdjustment: postedAdjustmentLines,
  stockIssue: postedStockIssueLines,
  stockReturn: postedStockReturnLines,
};

/** The movements that cite no document of any kind that moves stock. */
const checkUncited = async (warehouseId?: string): Promise<Compared> => {
  const moved = await movedByNoDocument(warehouseId);
  return {
    compared: moved.length,
    differences: moved.map(({ qty, ...pair }) => ({
      ...{ ...pair, figure: 'movedQty', document: null, expected: 0, actual: qty },
    })),
  };
};

/** Every posted document of one kind and its movements; then the movements of any other document. */
const checkDocumentsOf = async (
  kind: AdministrationStockDocumentKind,
  warehouseId?: string,
): Promise<Compared> => {
  const posted = POSTED[kind];
  const compare = async (
    ids: readonly string[],
    session: ClientSession | null,
    documents?: readonly PostedDocument[],
  ): Promise<Compared> =>
    compareDocuments(
      kind,
      documents ?? (await posted({ ids, session }, warehouseId)),
      await legsOfDocuments(kind, ids, session, warehouseId),
    );
  const first: Compared[] = [];
  const walked = new Set<string>();
  for await (const documents of walk((read) => posted(read, warehouseId))) {
    const ids = documents.map(({ id }) => id);
    for (const id of ids) walked.add(id);
    first.push(await compare(ids, null, documents));
  }
  const others: string[] = [];
  for await (const { _id } of documentsThatMoved(kind, warehouseId)) {
    if (!walked.has(String(_id))) others.push(String(_id));
  }
  for (const ids of batchesOf(others)) first.push(await compare(ids, null));
  return {
    compared: first.reduce((sum, { compared }) => sum + compared, 0),
    differences: await settled(
      first.flatMap(({ differences }) => documentsOf(differences)),
      async (ids, session) => (await compare(ids, session)).differences,
    ),
  };
};

/** A counter of a document's lines: what each line says, and what the documents that move it add up to. */
interface Counter {
  of: Parameters<typeof compareCounters>[0];
  said: (read: ReportRead) => Promise<CountedDocument[]>;
  added: (
    ids: readonly string[],
    session: ClientSession | null,
  ) => Promise<ReadonlyMap<string, number>>;
}

const COUNTERS: readonly Counter[] = [
  {
    of: { kind: 'purchaseOrder', figure: 'receivedQty' },
    said: receivedCounters,
    added: async (ids, session) => {
      const accepted = await acceptedOfOrders(ids, session);
      const givenBack = await givenBackOfOrders(ids, session);
      return new Map(
        [...new Set([...accepted.keys(), ...givenBack.keys()])].map((line) => [
          line,
          (accepted.get(line) ?? 0) - (givenBack.get(line) ?? 0),
        ]),
      );
    },
  },
  {
    of: { kind: 'purchaseRequest', figure: 'orderedQty' },
    said: orderedCounters,
    added: heldOfRequests,
  },
  {
    of: { kind: 'goodsReceipt', figure: 'returnedQty' },
    said: returnedCounters,
    added: returnedOfReceipts,
  },
  {
    of: { kind: 'materialRequest', figure: 'issuedQty' },
    said: issuedCounters,
    added: issuedOfRequests,
  },
  {
    of: { kind: 'stockIssue', figure: 'returnedQty' },
    said: returnedOfIssueCounters,
    added: returnedOfIssues,
  },
];

const checkCounter = async ({ of, said, added }: Counter): Promise<Compared> => {
  let compared = 0;
  const differing: string[] = [];
  for await (const documents of walk(said)) {
    const ids = documents.map(({ id }) => id);
    const batch = compareCounters(of, documents, await added(ids, null));
    compared += batch.compared;
    differing.push(...documentsOf(batch.differences));
  }
  return {
    compared,
    differences: await settled(differing, async (ids, session) => {
      const documents = await said({ ids, session });
      return compareCounters(of, documents, await added(ids, session)).differences;
    }),
  };
};

/** A kind of request that closes by itself: whether nothing is left of each, and those left open for all that. */
interface Requests {
  kind: Parameters<typeof leftOpen>[0];
  approved: (read: ReportRead) => Promise<{ id: string; served: boolean }[]>;
  open: (
    ids: readonly string[],
    session: ClientSession,
  ) => Promise<{ id: string; number: string | null }[]>;
}

const REQUESTS: readonly Requests[] = [
  // Most of these wait for an order that holds some of them, which the second read alone asks.
  { kind: 'purchaseRequest', approved: approvedRequests, open: requestsLeftOpen },
  { kind: 'materialRequest', approved: approvedMaterialRequests, open: materialRequestsLeftOpen },
];

const checkRequests = async ({ kind, approved, open }: Requests): Promise<Compared> => {
  let compared = 0;
  const served: string[] = [];
  for await (const requests of walk(approved)) {
    compared += requests.length;
    served.push(...requests.filter((request) => request.served).map(({ id }) => id));
  }
  return {
    compared,
    differences: await settled(served, async (ids, session) =>
      (await open(ids, session)).map(leftOpen(kind)),
    ),
  };
};

/** One after another, for each reads much. */
const oneByOne = async <Of>(
  all: readonly Of[],
  check: (one: Of) => Promise<Compared>,
): Promise<Compared> => {
  const whole: Compared = { compared: 0, differences: [] };
  for (const one of all) {
    const { compared, differences } = await check(one);
    whole.compared += compared;
    whole.differences.push(...differences);
  }
  return whole;
};

/** The checks of design §2.4.8, in its order. The counters and the requests are not of one store. */
const CHECKS: Record<
  AdministrationStockIntegrityCheck,
  { ofOneStore: boolean; run: (warehouseId?: string) => Promise<Compared> }
> = {
  balances: { ofOneStore: true, run: checkBalances },
  documents: {
    ofOneStore: true,
    run: (warehouseId) =>
      oneByOne([...ADMINISTRATION_STOCK_DOCUMENT_KINDS, null], (kind) =>
        kind === null ? checkUncited(warehouseId) : checkDocumentsOf(kind, warehouseId),
      ),
  },
  counters: { ofOneStore: false, run: () => oneByOne(COUNTERS, checkCounter) },
  requests: { ofOneStore: false, run: () => oneByOne(REQUESTS, checkRequests) },
};

/** In their order, and the first of them, each with its store and its item named as they are now. */
const listed = async (
  differences: readonly StockDifference[],
): Promise<AdministrationStockDifferenceDto[]> => {
  const idsOf = (key: 'warehouseId' | 'itemId'): string[] => [
    ...new Set(differences.flatMap(({ [key]: id }) => (id === null ? [] : [id]))),
  ];
  const stores = await warehouseSnapsOf(idsOf('warehouseId'));
  const items = await itemSnapsOf(idsOf('itemId'));
  return differences
    .map(({ warehouseId, itemId, ...difference }) => {
      const store = warehouseId === null ? undefined : stores.get(warehouseId)?.snap;
      const item = itemId === null ? undefined : items.get(itemId)?.snap;
      return {
        ...difference,
        warehouse:
          warehouseId === null
            ? null
            : { id: warehouseId, code: store?.code ?? null, name: store?.name ?? null },
        item:
          itemId === null
            ? null
            : { id: itemId, code: item?.itemCode ?? null, name: item?.itemName ?? null },
      };
    })
    .sort(inReportOrder)
    .slice(0, ADMINISTRATION_STOCK_INTEGRITY_LISTED_MAX);
};

const storeOf = async (
  warehouseId: string,
): Promise<NonNullable<AdministrationStockIntegrityDto['warehouse']>> => {
  const [store] = (await warehouseSnapsOf([warehouseId])).values();
  if (store === undefined) throw new NotFoundError('warehouse not found');
  return { id: String(store.warehouseId), code: store.snap.code, name: store.snap.name };
};

/** The report, of every store or of one, whoever asks. */
export const administrationStockIntegrity = async ({
  warehouseId,
}: AdministrationStockIntegrityQuery): Promise<AdministrationStockIntegrityDto> => {
  const checkedAt = new Date().toISOString();
  const warehouse = warehouseId === undefined ? null : await storeOf(warehouseId);
  const checks: AdministrationStockIntegrityCheckDto[] = [];
  for (const check of ADMINISTRATION_STOCK_INTEGRITY_CHECKS) {
    const { ofOneStore, run } = CHECKS[check];
    const ran = warehouse === null || ofOneStore;
    const { compared, differences } = ran
      ? await run(warehouse?.id)
      : { compared: 0, differences: [] };
    checks.push({
      check,
      ran,
      compared,
      found: differences.length,
      differences: await listed(differences),
    });
  }
  return { checkedAt, warehouse, checks };
};

/**
 * The report as a person asks for it: under a key held for the whole company, which the top bar does not
 * narrow, for a store's holder would read there what other branches order and have.
 */
export const stockIntegrityFor = async (
  query: AdministrationStockIntegrityQuery,
  ctx: AuthContext,
): Promise<AdministrationStockIntegrityDto> => {
  assertOrganizationScope(ctx, 'administrationStock.view', 'the report is of the whole company');
  return administrationStockIntegrity(query);
};
