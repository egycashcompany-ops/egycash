// What a document copies of the store it is written on (design §2.1), as every one of them stores it.
import { Schema } from 'mongoose';
import { type LocalizedString } from '@ecms/contracts';

/** A localized copy that is always there. */
export const localized = () => ({
  ar: { type: String, required: true },
  en: { type: String, required: true },
});

/** A localized copy that may be null: a unit no longer on file, a branch that could not be named. */
export const optionalLocalized = () => ({ ar: { type: String }, en: { type: String } });

/**
 * The store as the document's day had it. Its type is the warehouses' `AdministrationWarehouseSnap`, said
 * again by its shape: `shared/` imports no feature.
 */
export const warehouseSnapSchema = new Schema<{
  code: string;
  name: LocalizedString;
  branchName: LocalizedString | null;
}>(
  {
    code: { type: String, required: true },
    name: localized(),
    branchName: optionalLocalized(),
  },
  { _id: false },
);
