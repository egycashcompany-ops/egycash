// The balances' data access (P5 plan §7.6), in place of a repository, since the row carries no version
// and no delete stamp (`stock-balance.model.ts`). Two writes, and no third: a row is made at zero before
// its first use, outside any transaction, and moved by one leg of a posting, inside it. The lists a
// person reads of it are in `stock-reads.ts`, under their scope.
import { Types, type ClientSession, type UpdateQuery } from 'mongoose';
import { NotFoundError } from '../../../../shared/errors';
import { collectionReady } from '../../shared/collection-ready';
import { warehousePostingFactsOf } from '../warehouses/index';
import {
  AdministrationStockBalanceModel,
  type AdministrationStockBalanceDoc,
} from './stock-balance.model';

/** A store and an item: what one balance row is of. */
export interface StockPair {
  warehouseId: string;
  itemId: string;
}

/** One key for a pair, whatever the case its ids were written in. */
export const pairKey = (warehouseId: unknown, itemId: unknown): string =>
  `${String(warehouseId)}:${String(itemId)}`.toLowerCase();

/** Awaited before a row is made: `ux_warehouse_item` is what two first uses of a pair meet. */
export const balancesReady = collectionReady(AdministrationStockBalanceModel);

const isDuplicateKey = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 11000;

/**
 * The rows a posting will move, made to exist at zero. Outside its transaction, and before it: a first
 * use met inside one would be a duplicate key, which nothing retries. Rows that exist are read and left
 * alone, for a write would wait behind every posting that holds one (plan §1.5 C13). A twin that made a
 * row first left just what was wanted.
 */
export const ensureStockRows = async (pairs: readonly StockPair[]): Promise<void> => {
  await balancesReady();
  const wanted = new Map(pairs.map((pair) => [pairKey(pair.warehouseId, pair.itemId), pair]));
  if (wanted.size === 0) return;
  const standing = await AdministrationStockBalanceModel.find({
    warehouseId: { $in: [...new Set(pairs.map((pair) => pair.warehouseId))] },
    itemId: { $in: [...new Set(pairs.map((pair) => pair.itemId))] },
  })
    .select('warehouseId itemId')
    .lean<Pick<AdministrationStockBalanceDoc, '_id' | 'warehouseId' | 'itemId'>[]>()
    .exec();
  for (const row of standing) wanted.delete(pairKey(row.warehouseId, row.itemId));
  if (wanted.size === 0) return;
  const stores = await warehousePostingFactsOf(
    [...new Set([...wanted.values()].map((pair) => pair.warehouseId.toLowerCase()))],
    null,
  );
  await Promise.all(
    [...wanted.values()].map(async ({ warehouseId, itemId }) => {
      const store = stores.get(warehouseId.toLowerCase());
      if (store === undefined) throw new NotFoundError('Warehouse not found');
      try {
        await AdministrationStockBalanceModel.create({
          warehouseId,
          itemId,
          branchId: store.branchId,
        });
      } catch (error) {
        if (!isDuplicateKey(error)) throw error;
      }
    }),
  );
};

/** How far one leg moves its row, and what the row must hold for it (ADR-050 decision 3). */
export interface BalanceMove {
  warehouseId: Types.ObjectId;
  itemId: Types.ObjectId;
  direction: 'in' | 'out';
  qty: number;
  /** Accepted only as the row's first movement: an opening balance (decision 6). */
  onlyFirst: boolean;
  at: Date;
}

/**
 * One leg, in one guarded write of its transaction: the row after it, or null when the row is not there
 * or does not hold what the leg asks. The filter is the guard, never a figure read before it.
 */
export const moveBalance = async (
  { warehouseId, itemId, direction, qty, onlyFirst, at }: BalanceMove,
  session: ClientSession,
): Promise<AdministrationStockBalanceDoc | null> => {
  const update: UpdateQuery<AdministrationStockBalanceDoc> = {
    $inc: { onHandQty: direction === 'in' ? qty : -qty, moveSeq: 1 },
    $max: { lastMovementAt: at },
  };
  return AdministrationStockBalanceModel.findOneAndUpdate(
    {
      warehouseId,
      itemId,
      ...(direction === 'out' ? { onHandQty: { $gte: qty } } : {}),
      ...(onlyFirst ? { lastMovementAt: null } : {}),
    },
    update,
    { returnDocument: 'after', session },
  )
    .lean<AdministrationStockBalanceDoc>()
    .exec();
};

/**
 * What a store holds of each of `itemIds`, by item, for a document of that store to show beside its
 * lines (P5 plan §6.12): its reader may open it, so nobody's reach is asked here. An item with no
 * row there is absent, and one whose row never moved is 0. A figure to look at; a posting is guarded by
 * the row itself.
 */
export const onHandOf = async (
  warehouseId: Types.ObjectId,
  itemIds: readonly Types.ObjectId[],
): Promise<ReadonlyMap<string, number>> => {
  const rows = await AdministrationStockBalanceModel.find({ warehouseId, itemId: { $in: itemIds } })
    .select('itemId onHandQty')
    .lean<Pick<AdministrationStockBalanceDoc, '_id' | 'itemId' | 'onHandQty'>[]>()
    .exec();
  return new Map(rows.map(({ itemId, onHandQty }) => [String(itemId), onHandQty]));
};

/** Whether a store still holds something of any item, whoever asks (OD-70 B). */
export const holdsStock = async (warehouseId: string): Promise<boolean> => {
  if (!Types.ObjectId.isValid(warehouseId)) return false;
  const row = await AdministrationStockBalanceModel.exists({
    warehouseId: new Types.ObjectId(warehouseId),
    onHandQty: { $gt: 0 },
  }).exec();
  return row !== null;
};

/**
 * The rows of `pairs` that stand, by `pairKey`: with a session, as its transaction sees them, its own
 * writes included.
 */
export const balancesOf = async (
  pairs: readonly { warehouseId: Types.ObjectId; itemId: Types.ObjectId }[],
  session: ClientSession | null,
): Promise<ReadonlyMap<string, AdministrationStockBalanceDoc>> => {
  const rows = await AdministrationStockBalanceModel.find({
    warehouseId: { $in: pairs.map((pair) => pair.warehouseId) },
    itemId: { $in: pairs.map((pair) => pair.itemId) },
  })
    .session(session)
    .lean<AdministrationStockBalanceDoc[]>()
    .exec();
  return new Map(rows.map((row) => [pairKey(row.warehouseId, row.itemId), row]));
};
