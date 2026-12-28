// Price tables (docs/12-planning/marketing-module-design.md §5.7): one for a contract, and one for each
// annex that changes prices, each complete and never a difference. A table has no state and no date of
// its own: it is edited while its document is a draft, and counts from its document's first day.
//
// Money is in whole hundredths, as everywhere in the database; `price-table.mapping.ts` turns it.
import { Schema, model, type Types } from 'mongoose';
import {
  MARKETING_CHARGES,
  MARKETING_MEASURES,
  MARKETING_UNIT_COVERS,
  type MarketingCharge,
  type MarketingMeasure,
  type MarketingUnitCovers,
} from '@ecms/contracts';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../shared/base/base.model';

/** «الوحدة المحاسبية». The fields of the other measure are null, or empty. */
export interface PriceUnitSub {
  key: string;
  name: string;
  roundUp: boolean;
  measure: MarketingMeasure;
  /** So many cartons. */
  cartons: number | null;
  /** So much money, in hundredths of `currencyId`. */
  sizeMinor: number | null;
  currencyId: Types.ObjectId | null;
  covers: MarketingUnitCovers | null;
  coveredCurrencyIds: Types.ObjectId[];
}

export interface PriceLineSub {
  unitKey: string;
  charge: MarketingCharge;
  priceMinor: number;
  currencyId: Types.ObjectId;
  minimumUnits: number;
  first: { units: number; priceMinor: number } | null;
}

export interface PriceRowSub {
  key: string;
  name: string;
  serviceId: Types.ObjectId;
  /** Null: everywhere. */
  route: { fromAreaIds: Types.ObjectId[]; toAreaIds: Types.ObjectId[]; bothWays: boolean } | null;
  fixed: { amountMinor: number; currencyId: Types.ObjectId } | null;
  lines: PriceLineSub[];
}

export interface MarketingPriceTableDoc extends BaseDocFields {
  contractId: Types.ObjectId;
  /** Null for the contract's own. */
  annexId: Types.ObjectId | null;
  /** The table it was copied from; null for a contract's own. */
  basedOnTableId: Types.ObjectId | null;
  units: PriceUnitSub[];
  rows: PriceRowSub[];
}

const wholeNumber = { type: Number, required: true, min: 0, validate: Number.isSafeInteger };

const unitSchema = new Schema<PriceUnitSub>(
  {
    key: { type: String, required: true },
    name: { type: String, required: true },
    roundUp: { type: Boolean, required: true },
    measure: { type: String, required: true, enum: MARKETING_MEASURES },
    cartons: { type: Number, default: null },
    sizeMinor: { type: Number, default: null },
    currencyId: { type: Schema.Types.ObjectId, default: null },
    covers: { type: String, enum: [...MARKETING_UNIT_COVERS, null], default: null },
    coveredCurrencyIds: { type: [Schema.Types.ObjectId], required: true, default: [] },
  },
  { _id: false },
);

const lineSchema = new Schema<PriceLineSub>(
  {
    unitKey: { type: String, required: true },
    charge: { type: String, required: true, enum: MARKETING_CHARGES },
    priceMinor: wholeNumber,
    currencyId: { type: Schema.Types.ObjectId, required: true },
    minimumUnits: wholeNumber,
    first: {
      type: new Schema({ units: wholeNumber, priceMinor: wholeNumber }, { _id: false }),
      default: null,
    },
  },
  { _id: false },
);

const rowSchema = new Schema<PriceRowSub>(
  {
    key: { type: String, required: true },
    // A row may be left unnamed, which a required string would refuse.
    name: { type: String, default: '' },
    serviceId: { type: Schema.Types.ObjectId, required: true },
    route: {
      type: new Schema(
        {
          fromAreaIds: { type: [Schema.Types.ObjectId], required: true },
          toAreaIds: { type: [Schema.Types.ObjectId], required: true },
          bothWays: { type: Boolean, required: true },
        },
        { _id: false },
      ),
      default: null,
    },
    fixed: {
      type: new Schema(
        { amountMinor: wholeNumber, currencyId: { type: Schema.Types.ObjectId, required: true } },
        { _id: false },
      ),
      default: null,
    },
    lines: { type: [lineSchema], required: true, default: [] },
  },
  { _id: false },
);

const priceTableSchema = new Schema<MarketingPriceTableDoc>(
  {
    contractId: { type: Schema.Types.ObjectId, required: true },
    annexId: { type: Schema.Types.ObjectId, default: null },
    basedOnTableId: { type: Schema.Types.ObjectId, default: null },
    units: { type: [unitSchema], required: true, default: [] },
    rows: { type: [rowSchema], required: true, default: [] },
    ...baseFields,
  },
  baseSchemaOptions,
);

// One table a document.
priceTableSchema.index(
  { contractId: 1, annexId: 1 },
  { unique: true, name: 'ux_contract_annex', partialFilterExpression: { isDeleted: false } },
);

export const MarketingPriceTableModel = model<MarketingPriceTableDoc>(
  'MarketingPriceTable',
  priceTableSchema,
  'marketing_price_tables',
);
