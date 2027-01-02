// What a document copies of the warehouse it names (design §2.1, Snapshots; §3.5): the copy's one
// builder, owned by the row it copies, in the shape of the item's (`itemSnapsOf`) and the supplier's.
import { type LocalizedString } from '@ecms/contracts';
import { type Types } from 'mongoose';
import { branchRepository } from '../../../../platform/organization';
import { NotFoundError } from '../../../../shared/errors';
import { type AdministrationWarehouseDoc } from './warehouse.model';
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

/** The one builder of that copy, `branchName` as it reads now. */
const snapOf = (
  { code, name }: Pick<AdministrationWarehouseDoc, 'code' | 'name'>,
  branchName: LocalizedString | null,
): AdministrationWarehouseSnap => ({ code, name: { ar: name.ar, en: name.en }, branchName });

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
        snap: snapOf(warehouse, names.get(String(warehouse.branchId)) ?? null),
      },
    ]),
  );
};

/** A store as a document that moves its stock is filed on it (P5 plan §6.7). */
export interface FiledWarehouse extends NamedWarehouse {
  /** Its branch, which the document is a record of. */
  branch: { code: string; name: LocalizedString };
  /** Reference-only: for the Unit of an approval. Null where the store names no department. */
  departmentId: Types.ObjectId | null;
  /** Its keeper, whom a document names once it leaves draft (P5 plan §6.9). */
  responsibleEmployeeId: Types.ObjectId | null;
}

/** The store `warehouseId` names, whoever asks and whether it is in use or not; null when none is. */
export const warehouseToFileOn = async (warehouseId: string): Promise<FiledWarehouse | null> => {
  const [warehouse] = await repository.findByIdsSystem([warehouseId]);
  if (warehouse === undefined) return null;
  const [branch] = await branchRepository.findByIdsSystem([String(warehouse.branchId)]);
  if (branch === undefined) throw new NotFoundError('branch not found');
  const branchName = { ar: branch.name.ar, en: branch.name.en };
  return {
    warehouseId: warehouse._id,
    branchId: warehouse.branchId,
    branch: { code: branch.code, name: branchName },
    departmentId: warehouse.departmentId,
    responsibleEmployeeId: warehouse.responsibleEmployeeId,
    isActive: warehouse.isActive,
    snap: snapOf(warehouse, branchName),
  };
};

/** A store as a box offers it. */
export interface OfferedWarehouse {
  warehouseId: string;
  code: string;
  name: LocalizedString;
}

/**
 * Every store in use of one branch, by its code, for a feature that settled who may ask itself: a
 * requester picks the store of their branch without a key to the stores (P6 plan §4.1).
 */
export const activeWarehousesOf = async (branchId: string): Promise<OfferedWarehouse[]> =>
  (await repository.activeIn([branchId])).map(({ _id, code, name }) => ({
    warehouseId: String(_id),
    code,
    name: { ar: name.ar, en: name.en },
  }));
