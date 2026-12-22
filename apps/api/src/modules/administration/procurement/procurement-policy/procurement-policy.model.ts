// The procurement policy, «سياسة المشتريات» (P3 plan §6.3; OD-23 A): how many quotations must be in
// hand before a supplier is chosen, by value band. ONE document for the whole company, never a
// second and never deleted: `ux_key` holds it to one. A record of the module's and not a platform
// setting, so that no `setting.edit` holder can rewrite the bands (P3 plan §1.4 item 4).
import { Schema, model } from 'mongoose';
import {
  baseFields,
  baseSchemaOptions,
  type BaseDocFields,
} from '../../../../shared/base/base.model';

/** The key of the one row. */
export const PROCUREMENT_POLICY_KEY = 'organization';

/** One value band; P4 adds its approval type beside the minimum. */
export interface AdministrationQuotationBandSub {
  /** The highest awarded total it covers, in minor units; null on the open band, the last. */
  upToMinor: number | null;
  minimumQuotations: number;
}

export interface AdministrationProcurementPolicyDoc extends BaseDocFields {
  key: typeof PROCUREMENT_POLICY_KEY;
  /** In the order of their limits, 1 to 10 of them, the last one open: the contract's rule. */
  quotationBands: AdministrationQuotationBandSub[];
  currency: 'EGP';
}

const quotationBandSchema = new Schema<AdministrationQuotationBandSub>(
  {
    upToMinor: { type: Number, default: null },
    minimumQuotations: { type: Number, required: true },
  },
  { _id: false },
);

const procurementPolicySchema = new Schema<AdministrationProcurementPolicyDoc>(
  {
    key: { type: String, enum: [PROCUREMENT_POLICY_KEY], required: true },
    quotationBands: { type: [quotationBandSchema], required: true },
    currency: { type: String, enum: ['EGP'], required: true },
    ...baseFields,
  },
  baseSchemaOptions,
);

// Unique across every row ever written, deleted ones included: there is only ever one policy.
procurementPolicySchema.index({ key: 1 }, { unique: true, name: 'ux_key' });

export const AdministrationProcurementPolicyModel = model<AdministrationProcurementPolicyDoc>(
  'AdministrationProcurementPolicy',
  procurementPolicySchema,
  'administration_procurement_policies',
);
