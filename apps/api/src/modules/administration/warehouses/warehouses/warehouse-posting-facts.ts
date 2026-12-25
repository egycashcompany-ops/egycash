// What a posting asks of the stores it moves stock in (P5 plan §7.6), inside its own transaction and on
// its session. Owned here, since the ledger may reach a store through this feature's index alone.
import { type ClientSession, type Types } from 'mongoose';
import { administrationWarehouseRepository as repository } from './warehouse.repository';

export interface WarehousePostingFacts {
  /** Copied onto its movements and its balances, for a reader's scope. A store never changes it. */
  branchId: Types.ObjectId;
  /** A retired store takes no movement at all (OD-70 B). */
  isActive: boolean;
}

/** The facts of the stores `warehouseIds` name, by id, as the transaction reads them. */
export const warehousePostingFactsOf = async (
  warehouseIds: readonly string[],
  session: ClientSession | null,
): Promise<ReadonlyMap<string, WarehousePostingFacts>> => {
  const warehouses = await repository.postingFacts(warehouseIds, session);
  return new Map(
    warehouses.map(({ _id, branchId, isActive }) => [String(_id), { branchId, isActive }]),
  );
};
