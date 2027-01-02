import { Types, type ClientSession, type PipelineStage, type QueryFilter } from 'mongoose';
import {
  ADMINISTRATION_STOCK_MOVEMENT_KINDS,
  type AdministrationStockDocumentKind,
  type AdministrationStockMovementKind,
  type LocalizedString,
} from '@ecms/contracts';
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
  /** The documents of one kind that the movements cite, each once. */
  documents: (kind: AdministrationStockDocumentKind) => Promise<string[]>;
}

/** A movement as an item's card says it. */
export type StockCardMovement = Pick<
  AdministrationStockMovementDoc,
  | '_id'
  | 'warehouseId'
  | 'branchId'
  | 'kind'
  | 'direction'
  | 'qty'
  | 'source'
  | 'at'
  | 'reasonCode'
  | 'reason'
>;

/** What one item did in a store: before a range, and in it, by direction and by kind. */
export interface StockItemSums {
  itemId: Types.ObjectId;
  item: {
    code: string;
    name: LocalizedString;
    unitId: Types.ObjectId;
    categoryId: Types.ObjectId;
  };
  openingQty: number;
  inQty: number;
  outQty: number;
  byKind: Record<AdministrationStockMovementKind, number>;
}

/** A movement's quantity, what went out below nought. The row says which way it went. */
export const SIGNED_QTY = {
  $cond: [{ $eq: ['$direction', 'in'] }, '$qty', { $multiply: ['$qty', -1] }],
} as const;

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
      documents: async (kind) =>
        (
          await this.model
            .distinct('source.docId', { $and: [found, { 'source.docType': kind }] })
            .exec()
        ).map(String),
    };
  }

  // ── The two cards (P5 plan §7.13), for `stock-cards.ts` alone ───────────────

  /** What the movements that `filter` finds within `scope` left on hand between them. */
  async netQty(
    filter: QueryFilter<AdministrationStockMovementDoc>,
    scope: ScopeSelector,
  ): Promise<number> {
    const [net] = await this.model
      .aggregate<{ qty: number }>([
        { $match: this.baseFilter(scope, filter) },
        { $group: { _id: null, qty: { $sum: SIGNED_QTY } } },
      ])
      .option(WHOLE_READ)
      .exec();
    return net?.qty ?? 0;
  }

  /** Every movement that `filter` finds within `scope`, in `order`. */
  async forCard(
    filter: QueryFilter<AdministrationStockMovementDoc>,
    order: Record<string, 1>,
    scope: ScopeSelector,
  ): Promise<StockCardMovement[]> {
    return this.model
      .find(this.baseFilter(scope, filter))
      .sort(order)
      .select({
        warehouseId: 1,
        branchId: 1,
        kind: 1,
        direction: 1,
        qty: 1,
        source: 1,
        at: 1,
        reasonCode: 1,
        reason: 1,
      })
      .setOptions(WHOLE_READ)
      .lean<StockCardMovement[]>()
      .exec();
  }

  /**
   * The movements that `filter` finds within `scope` added up by item, what came before `start` apart from
   * what came from it on; by the item's code, and of `categoryIds` alone where they are given.
   */
  async sumsByItem(
    filter: QueryFilter<AdministrationStockMovementDoc>,
    {
      start,
      categoryIds,
      page,
    }: {
      start: Date;
      categoryIds?: readonly string[] | undefined;
      page: { page: number; pageSize: number } | null;
    },
    scope: ScopeSelector,
  ): Promise<{ items: StockItemSums[]; totalItems: number }> {
    /** The quantity of the range's movements whose `field` is `value`. */
    const inRange = (field: 'direction' | 'kind', value: string) => ({
      $sum: {
        $cond: [{ $and: [{ $gte: ['$at', start] }, { $eq: [`$${field}`, value] }] }, '$qty', 0],
      },
    });
    const found: PipelineStage[] = [
      { $match: this.baseFilter(scope, filter) },
      {
        $group: {
          _id: '$itemId',
          openingQty: { $sum: { $cond: [{ $lt: ['$at', start] }, SIGNED_QTY, 0] } },
          inQty: inRange('direction', 'in'),
          outQty: inRange('direction', 'out'),
          ...Object.fromEntries(
            ADMINISTRATION_STOCK_MOVEMENT_KINDS.map((kind) => [kind, inRange('kind', kind)]),
          ),
        },
      },
      {
        $lookup: {
          from: 'administration_items',
          localField: '_id',
          foreignField: '_id',
          as: 'item',
        },
      },
      { $unwind: '$item' },
      ...(categoryIds === undefined
        ? []
        : [
            {
              $match: {
                'item.categoryId': { $in: categoryIds.map((id) => new Types.ObjectId(id)) },
              },
            },
          ]),
      // Codes are unique, so the order is whole.
      { $sort: { 'item.code': 1 } },
    ];
    const said: PipelineStage.Project = {
      $project: {
        _id: 0,
        itemId: '$_id',
        'item.code': 1,
        'item.name': 1,
        'item.unitId': 1,
        'item.categoryId': 1,
        openingQty: 1,
        inQty: 1,
        outQty: 1,
        byKind: Object.fromEntries(
          ADMINISTRATION_STOCK_MOVEMENT_KINDS.map((kind) => [kind, `$${kind}`]),
        ),
      },
    };
    if (page === null) {
      const items = await this.model
        .aggregate<StockItemSums>([...found, said])
        .option(WHOLE_READ)
        .exec();
      return { items, totalItems: items.length };
    }
    const [paged] = await this.model
      .aggregate<{ items: StockItemSums[]; total: { count: number }[] }>([
        ...found,
        {
          $facet: {
            items: [{ $skip: (page.page - 1) * page.pageSize }, { $limit: page.pageSize }, said],
            total: [{ $count: 'count' }],
          },
        },
      ])
      .option(WHOLE_READ)
      .exec();
    return { items: paged?.items ?? [], totalItems: paged?.total[0]?.count ?? 0 };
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
