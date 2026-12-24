// What a document copies of the warehouse it names (design §2.1, Snapshots; §3.5): the copy's one
// builder, owned by the row it copies, in the shape of the item's (`itemSnapsOf`) and the supplier's.
import { type LocalizedString } from '@ecms/contracts';
import { type Types } from 'mongoose';
import { administrationWarehouseRepository as repository } from './warehouse.repository';

/** The warehouse as a document's line and its paper name it. */
export interface AdministrationWarehouseSnap {
  code: string;
  name: LocalizedString;
}

export interface NamedWarehouse {
  warehouseId: Types.ObjectId;
  branchId: Types.ObjectId;
  /** A retired warehouse takes no new delivery (OD-70 B). */
  isActive: boolean;
  snap: AdministrationWarehouseSnap;
}

/**
 * The warehouses `warehouseIds` name, by id: one read, whatever their branch, since one department
 * buys for all of them (P4 plan §6.3). An id that names none is absent, which the document answers
 * itself.
 */
export const warehouseSnapsOf = async (
  warehouseIds: readonly string[],
): Promise<ReadonlyMap<string, NamedWarehouse>> => {
  const warehouses = await repository.findByIdsSystem(warehouseIds);
  return new Map(
    warehouses.map((warehouse) => [
      String(warehouse._id),
      {
        warehouseId: warehouse._id,
        branchId: warehouse.branchId,
        isActive: warehouse.isActive,
        snap: { code: warehouse.code, name: { ar: warehouse.name.ar, en: warehouse.name.en } },
      },
    ]),
  );
};
