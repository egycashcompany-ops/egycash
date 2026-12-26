import { type ClientSession, type QueryFilter } from 'mongoose';
import { type BaseDocFields } from '../../../../shared/base/base.model';
import { BaseRepository } from '../../../../shared/base/base.repository';
import { branchScopeMatch } from '../../../../shared/base/branch-scope';
import { InternalError } from '../../../../shared/errors';
import { type ScopeSelector } from '../../../../shared/types';
import { collectionReady } from '../../shared/collection-ready';
import {
  AdministrationStockMovementModel,
  type AdministrationStockMovementDoc,
} from './stock-movement.model';

/** A movement as a posting hands it over: the row less what every row carries. */
export type NewStockMovement = Omit<AdministrationStockMovementDoc, keyof BaseDocFields>;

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
