// What a document copies of the supplier it names (design §2.1, Snapshots; §3.5): the copy's one
// builder, owned by the row it copies, in the shape of the item's (`itemSnapsOf`).
import { type LocalizedString } from '@ecms/contracts';
import { type AdministrationSupplierDoc } from './supplier.model';
import { administrationSupplierRepository as repository } from './supplier.repository';

/** The supplier as an RFQ's list and its paper name them (P3.2). */
export interface AdministrationSupplierSnap {
  code: string;
  name: LocalizedString;
}

/**
 * The suppliers `supplierIds` name, each with its snapshot — one read, unfiltered: a retired one
 * still names itself. An id that names no supplier is absent, which the document answers itself.
 */
export const supplierSnapsOf = async (
  supplierIds: readonly string[],
): Promise<
  ReadonlyMap<string, { supplier: AdministrationSupplierDoc; snap: AdministrationSupplierSnap }>
> => {
  const suppliers = await repository.findByIdsSystem(supplierIds);
  return new Map(
    suppliers.map((supplier) => [
      String(supplier._id),
      {
        supplier,
        snap: { code: supplier.code, name: { ar: supplier.name.ar, en: supplier.name.en } },
      },
    ]),
  );
};

/** The supplier as a quotation names them (P3.4; design §2.1, `SupplierSnap`): never bank data. */
export interface AdministrationSupplierPartySnap extends AdministrationSupplierSnap {
  taxNumber: string | null;
  commercialRegistry: string | null;
  address: string | null;
}

/**
 * The supplier `supplierId` names, as a quotation copies them when it is recorded, or null where the
 * id names none. A retired one is copied all the same: the RFQ invited them, and they answered.
 */
export const supplierPartySnapOf = async (
  supplierId: string,
): Promise<AdministrationSupplierPartySnap | null> => {
  const named = [...(await supplierSnapsOf([supplierId])).values()][0];
  if (named === undefined) return null;
  const { taxNumber, commercialRegistry, address } = named.supplier;
  return { ...named.snap, taxNumber, commercialRegistry, address };
};
