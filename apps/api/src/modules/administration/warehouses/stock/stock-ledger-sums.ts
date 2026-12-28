// The ledger's side of the integrity report (P5 plan §7.15; design §2.4.8): what the movements add up to, by
// store and item and by document, and what the balances say. NO SCOPE, unlike all that a person reads of the
// stock (`stock-reads.ts`, `stock-cards.ts`): `reports/` alone asks, for whoever holds the whole company's.
// It reads, and corrects nothing.
import {
  ADMINISTRATION_STOCK_DOCUMENT_KINDS,
  type AdministrationStockDirection,
  type AdministrationStockDocumentKind,
  type AdministrationStockMovementKind,
} from '@ecms/contracts';
import { Types, type ClientSession } from 'mongoose';
import { type ClosableCursor } from '../../../../shared/utils/stream-rows';
import { WHOLE_READ } from '../../shared/whole-read';
import { pairKey, type StockPair } from './stock-balance.data';
import {
  AdministrationStockBalanceModel,
  type AdministrationStockBalanceDoc,
} from './stock-balance.model';
import {
  AdministrationStockMovementModel,
  type AdministrationStockMovementDoc,
} from './stock-movement.model';
import { SIGNED_QTY } from './stock-movement.repository';

const MOVEMENTS = { isDeleted: false, bucket: 'onHand' } as const;
const AN_ID = { $type: 'objectId' } as const;

/** What a store has of an item, and how many movements made it so. */
export interface StockBook extends StockPair {
  onHandQty: number;
  moveSeq: number;
}

/** By `pairKey`. */
export type StockBooks = ReadonlyMap<string, StockBook>;

/** Every store's, or one's; or the pairs that `keys` name, as a transaction sees them. */
export type StockBooksOf =
  { warehouseId?: string | undefined } | { keys: readonly string[]; session: ClientSession };

/** Whether `keys` may name it: a row that a hand wrote may have no id, or something else in its place. */
export const isPairKey = (key: string): boolean =>
  key.split(':').every((id) => Types.ObjectId.isValid(id));

const pairsOf = (of: StockBooksOf): Record<string, unknown> => {
  if ('keys' in of) {
    return {
      $or: of.keys.map((key) => {
        const [warehouseId, itemId] = key.split(':');
        return {
          warehouseId: new Types.ObjectId(warehouseId),
          itemId: new Types.ObjectId(itemId),
        };
      }),
    };
  }
  return of.warehouseId === undefined ? {} : { warehouseId: new Types.ObjectId(of.warehouseId) };
};

const sessionOf = (of: StockBooksOf): ClientSession | null => ('keys' in of ? of.session : null);

/**
 * What stands for an id. One that a hand wrote as text keeps its quotes: no other read of the stock meets
 * that row, so it is not the pair that has the same id as an id.
 */
const idOf = (id: unknown): string => (typeof id === 'string' ? JSON.stringify(id) : String(id));

const booksFrom = (
  rows: readonly Pick<
    AdministrationStockBalanceDoc,
    'warehouseId' | 'itemId' | 'onHandQty' | 'moveSeq'
  >[],
): StockBooks =>
  new Map(
    rows.map(({ onHandQty, moveSeq, ...row }) => {
      const pair = { warehouseId: idOf(row.warehouseId), itemId: idOf(row.itemId) };
      return [pairKey(pair.warehouseId, pair.itemId), { ...pair, onHandQty, moveSeq }];
    }),
  );

/** What the movements say: their sum, and their number. A pair that never moved is absent. */
export const booksOfMovements = async (of: StockBooksOf): Promise<StockBooks> => {
  const rows = await AdministrationStockMovementModel.aggregate<{
    _id: { warehouseId: Types.ObjectId; itemId: Types.ObjectId };
    onHandQty: number;
    moveSeq: number;
  }>([
    { $match: { ...MOVEMENTS, ...pairsOf(of) } },
    {
      $group: {
        _id: { warehouseId: '$warehouseId', itemId: '$itemId' },
        onHandQty: { $sum: SIGNED_QTY },
        moveSeq: { $sum: 1 },
      },
    },
  ])
    .option(WHOLE_READ)
    .session(sessionOf(of))
    .exec();
  return booksFrom(rows.map(({ _id, ...book }) => ({ ..._id, ...book })));
};

/** What the balances say of themselves. */
export const booksOfBalances = async (of: StockBooksOf): Promise<StockBooks> =>
  booksFrom(
    await AdministrationStockBalanceModel.find(pairsOf(of))
      .select({ warehouseId: 1, itemId: 1, onHandQty: 1, moveSeq: 1 })
      .session(sessionOf(of))
      .setOptions(WHOLE_READ)
      .lean<AdministrationStockBalanceDoc[]>()
      .exec(),
  );

/** What was moved of one line of a document, one way, in one store: its movements together. */
export interface MovedLeg extends StockPair {
  docId: string;
  docNumber: string;
  lineId: string;
  kind: AdministrationStockMovementKind;
  direction: AdministrationStockDirection;
  qty: number;
}

/** What these documents of `docType` moved, in any store or in one. Served by `ix_source`. */
export const legsOfDocuments = async (
  docType: AdministrationStockDocumentKind,
  docIds: readonly string[],
  session: ClientSession | null,
  warehouseId?: string,
): Promise<MovedLeg[]> => {
  const rows = await AdministrationStockMovementModel.aggregate<{
    _id: Record<'docId' | 'lineId' | 'warehouseId' | 'itemId', Types.ObjectId> &
      Pick<MovedLeg, 'kind' | 'direction'>;
    docNumber: string;
    qty: number;
  }>([
    {
      $match: {
        ...MOVEMENTS,
        'source.docType': docType,
        'source.docId': { $in: docIds.map((id) => new Types.ObjectId(id)) },
        ...pairsOf({ warehouseId }),
      },
    },
    {
      $group: {
        _id: {
          docId: '$source.docId',
          lineId: '$source.lineId',
          warehouseId: '$warehouseId',
          itemId: '$itemId',
          kind: '$kind',
          direction: '$direction',
        },
        docNumber: { $first: '$source.docNumber' },
        qty: { $sum: '$qty' },
      },
    },
  ])
    .option(WHOLE_READ)
    .session(session)
    .exec();
  return rows.map(({ _id, docNumber, qty }) => ({
    docId: String(_id.docId),
    lineId: String(_id.lineId),
    warehouseId: String(_id.warehouseId),
    itemId: String(_id.itemId),
    kind: _id.kind,
    direction: _id.direction,
    docNumber,
    qty,
  }));
};

/**
 * Every document of `docType` that a movement cites by an id, in any store or in one, each once. A cursor,
 * and no `distinct`: that is one answer, which outgrows what MongoDB sends in one as the ledger grows.
 */
export const documentsThatMoved = (
  docType: AdministrationStockDocumentKind,
  warehouseId?: string,
): ClosableCursor<{ _id: Types.ObjectId }> =>
  AdministrationStockMovementModel.aggregate<{ _id: Types.ObjectId }>([
    {
      $match: {
        ...MOVEMENTS,
        ...{ 'source.docType': docType, 'source.docId': AN_ID },
        ...pairsOf({ warehouseId }),
      },
    },
    { $group: { _id: '$source.docId' } },
  ])
    .option(WHOLE_READ)
    .cursor() as ClosableCursor<{ _id: Types.ObjectId }>;

/** Every movement that `documentsThatMoved` meets under no kind: it cites none of them, or none by an id. */
export const movedByNoDocument = async (
  warehouseId?: string,
): Promise<(StockPair & Pick<MovedLeg, 'qty'>)[]> => {
  const rows = await AdministrationStockMovementModel.aggregate<
    Pick<AdministrationStockMovementDoc, 'warehouseId' | 'itemId' | 'qty'>
  >([
    {
      $match: {
        ...MOVEMENTS,
        $nor: [
          {
            'source.docType': { $in: ADMINISTRATION_STOCK_DOCUMENT_KINDS },
            'source.docId': AN_ID,
          },
        ],
        ...pairsOf({ warehouseId }),
      },
    },
    { $project: { warehouseId: 1, itemId: 1, qty: 1 } },
  ])
    .option(WHOLE_READ)
    .exec();
  return rows.map(({ warehouseId: store, itemId, qty }) => ({
    ...{ warehouseId: String(store), itemId: String(itemId), qty },
  }));
};
