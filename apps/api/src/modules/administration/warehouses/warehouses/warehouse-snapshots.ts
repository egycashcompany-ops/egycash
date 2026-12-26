// What a document copies of the warehouse it names (design §2.1, Snapshots; §3.5): the copy's one
// builder, owned by the row it copies, in the shape of the item's (`itemSnapsOf`) and the supplier's.
import { type LocalizedString } from '@ecms/contracts';
import { type Types } from 'mongoose';
import { branchRepository } from '../../../../platform/organization';
import { administrationWarehouseRepository as repository } from './warehouse.repository';

/** The warehouse as a document's line and its paper name it. */
export interface AdministrationWarehouseSnap {
  code: string;
  name: LocalizedString;
  /**
   * Its branch's name, which an order's paper prints beside its own (P4 plan §8.3). Null on a copy
   * taken before P4.6.
   */
  branchName: LocalizedString | null;
}

export interface NamedWarehouse {
  warehouseId: Types.ObjectId;
  branchId: Types.ObjectId;
  /** A retired warehouse takes no new delivery (OD-70 B). */
  isActive: boolean;
  snap: AdministrationWarehouseSnap;
}

/** Branches' names, by id, read unfiltered: the switcher's names, retired ones included. */
export const branchNamesOf = async (
  branchIds: readonly string[],
): Promise<ReadonlyMap<string, LocalizedString>> => {
  const branches = await branchRepository.findByIdsSystem([...new Set(branchIds)]);
  return new Map(
    branches.map((branch) => [String(branch._id), { ar: branch.name.ar, en: branch.name.en }]),
  );
};

/**
 * The warehouses `warehouseIds` name, by id, whatever their branch, since one department buys for all
 * of them (P4 plan §6.3). An id that names none is absent, which the document answers itself.
 */
export const warehouseSnapsOf = async (
  warehouseIds: readonly string[],
): Promise<ReadonlyMap<string, NamedWarehouse>> => {
  const warehouses = await repository.findByIdsSystem(warehouseIds);
  const names = await branchNamesOf(warehouses.map(({ branchId }) => String(branchId)));
  return new Map(
    warehouses.map((warehouse) => [
      String(warehouse._id),
      {
        warehouseId: warehouse._id,
        branchId: warehouse.branchId,
        isActive: warehouse.isActive,
        snap: {
          code: warehouse.code,
          name: { ar: warehouse.name.ar, en: warehouse.name.en },
          branchName: names.get(String(warehouse.branchId)) ?? null,
        },
      },
    ]),
  );
};
