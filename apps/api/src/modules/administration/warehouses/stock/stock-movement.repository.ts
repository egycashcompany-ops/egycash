import { Types, type ClientSession, type QueryFilter } from 'mongoose';
import { type AdministrationStockMovementKind } from '@ecms/contracts';
import { type BaseDocFields } from '../../../../shared/base/base.model';
import { BaseRepository } from '../../../../shared/base/base.repository';
import { branchScopeMatch } from '../../../../shared/base/branch-scope';
import { InternalError } from '../../../../shared/errors';
import { type ScopeSelector } from '../../../../shared/types';
import { type ClosableCursor } from '../../../../shared/utils/stream-rows';
import { collectionReady } from '../../shared/collection-ready';
import { WHOLE_READ } from '../../shared/whole-read';
import {
  AdministrationStockMovementModel,
  type AdministrationStockMovementDoc,
} from './stock-movement.model';

/** A movement as a posting hands it over: the row less what every row carries. */
export type NewStockMovement = Omit<AdministrationStockMovementDoc, keyof BaseDocFields>;

/** The movements of a whole file, and what they name, each once. */
export interface StockMovementsToExport {
  cursor: () => ClosableCursor<AdministrationStockMovementDoc>;
  refs: () => Promise<{ warehouseIds: string[]; itemIds: string[]; userIds: string[] }>;
}

class AdministrationStockMovementRepository extends BaseRepository<AdministrationStockMovementDoc> {
  /** Awaited before a posting begins: an insert inside a transaction must not create a collection. */
  readonly ensureCollection = collectionReady(AdministrationStockMovementModel);

  constructor() {
    super(AdministrationStockMovementModel, { branchField: 'branchId' }); // the ledger, by its stores' branch (§7.1)
  }

  /** Every scoped read through the shared fail-closed rule (§7.2), for the warehouses' reason. */
  protected override scopeFilter(
    selector: ScopeSelector | undefined,
  ): QueryFilter<AdministrationStockMovementDoc> {
    if (selector === undefined) return {};
    // The shared rule answers a plain filter over `branchId`; this collection's field is that name.
    return branchScopeMatch(selector) as QueryFilter<AdministrationStockMovementDoc>;
  }

  /** No row is ever written again (ADR-050 decision 1): the condition matches none of them. */
  protected override writeConditions(): QueryFilter<AdministrationStockMovementDoc> {
    return { _id: { $in: [] } };
  }

  /** Whoever tried is a bug of ours, never something a reader did. */
  protected override assertWritable(): void {
    throw new InternalError(new Error('a stock movement is never changed or deleted'));
  }

  /** Whether anything of an item ever moved, in any store, whoever asks: `ix_item_at` finds it. */
  async namesItem(itemId: string): Promise<boolean> {
    if (!Types.ObjectId.isValid(itemId)) return false;
    return this.exists({ itemId: new Types.ObjectId(itemId) });
  }

  /** How much moved by each kind, over the movements `filter` finds within `scope`: a list's totals. */
  async totalsByKind(
    filter: QueryFilter<AdministrationStockMovementDoc>,
    scope: ScopeSelector,
  ): Promise<Partial<Record<AdministrationStockMovementKind, number>>> {
    const rows = await this.model
      .aggregate<{ _id: AdministrationStockMovementKind; qty: number }>([
        { $match: this.baseFilter(scope, filter) },
        { $group: { _id: '$kind', qty: { $sum: '$qty' } } },
      ])
      .exec();
    return Object.fromEntries(rows.map(({ _id, qty }) => [_id, qty]));
  }

  /** Every movement `filter` finds within `scope`, for the list's file, in the list's order. */
  toExport(
    filter: QueryFilter<AdministrationStockMovementDoc>,
    scope: ScopeSelector,
  ): StockMovementsToExport {
    const found = this.baseFilter(scope, filter);
    const named = async (field: 'warehouseId' | 'itemId' | 'byUserId'): Promise<string[]> =>
      (await this.model.distinct(field, found).exec()).map(String);
    return {
      cursor: () =>
        this.model
          .find(found)
          .sort({ at: -1, _id: -1 })
          .setOptions(WHOLE_READ)
          .lean<AdministrationStockMovementDoc[]>()
          .cursor() as ClosableCursor<AdministrationStockMovementDoc>,
      refs: async () => {
        const [warehouseIds, itemIds, userIds] = await Promise.all([
          named('warehouseId'),
          named('itemId'),
          named('byUserId'),
        ]);
        return { warehouseIds, itemIds, userIds };
      },
    };
  }

  /**
   * The one write: a posting's movements, in one insert of its transaction, each checked against the
   * schema before any is sent. Only `postStockLegs` calls it, beside the balances it moved.
   */
  async insertLegs(rows: readonly NewStockMovement[], session: ClientSession): Promise<void> {
    await this.model.insertMany(
      rows.map((row) => ({ ...row, createdBy: row.byUserId, updatedBy: row.byUserId })),
      { session, ordered: true },
    );
  }
}

export const administrationStockMovementRepository = new AdministrationStockMovementRepository();
