// Contracts (docs/12-planning/marketing-module-design.md §5.5): with whom, for which services, from when
// to when, and on what terms. What it charges is its price table (`price-tables/`), and what changes it
// afterwards is an annex (`annexes/`).
//
// Days are 'YYYY-MM-DD' text, which sorts and compares as the days do.
import { Schema, model, type Types } from 'mongoose';
import {
  MARKETING_RENEWAL_MODES,
  type MarketingContractDates,
  type MarketingRenewal,
  type MarketingSignatory,
} from '@ecms/contracts';
import { baseFields, baseSchemaOptions } from '../../../shared/base/base.model';
import { agreementFields, type AgreementDoc } from '../shared/agreement';

export interface MarketingContractDoc extends AgreementDoc {
  /** «MC-00001», generated; never changes. */
  code: string;
  clientId: Types.ObjectId;
  serviceIds: Types.ObjectId[];
  title: string;
  clientReference: string | null;
  startsOn: string;
  termMonths: number | null;
  endsOn: string;
  /** The end the latest active annex that states one gives; it stands before `endsOn`. */
  annexEndsOn: string | null;
  terminatedOn: string | null;
  terminationReason: string | null;
  renewal: MarketingRenewal;
  vatBasisPoints: number | null;
  paymentTerms: string | null;
  penalties: string | null;
  notes: string | null;
  ourSignatory: MarketingSignatory | null;
  clientSignatories: MarketingSignatory[];
}

const signatorySchema = new Schema<MarketingSignatory>(
  { name: { type: String, required: true }, role: { type: String, default: null } },
  { _id: false },
);

const renewalSchema = new Schema<MarketingRenewal>(
  {
    mode: { type: String, required: true, enum: MARKETING_RENEWAL_MODES },
    noticeDays: { type: Number, default: null },
    increaseBasisPoints: { type: Number, default: null },
    note: { type: String, default: null },
  },
  { _id: false },
);

const contractSchema = new Schema<MarketingContractDoc>(
  {
    code: { type: String, required: true },
    clientId: { type: Schema.Types.ObjectId, required: true },
    serviceIds: { type: [Schema.Types.ObjectId], required: true },
    title: { type: String, required: true },
    clientReference: { type: String, default: null },
    startsOn: { type: String, required: true },
    termMonths: { type: Number, default: null },
    endsOn: { type: String, required: true },
    annexEndsOn: { type: String, default: null },
    terminatedOn: { type: String, default: null },
    terminationReason: { type: String, default: null },
    renewal: { type: renewalSchema, required: true },
    vatBasisPoints: { type: Number, default: null },
    paymentTerms: { type: String, default: null },
    penalties: { type: String, default: null },
    notes: { type: String, default: null },
    ourSignatory: { type: signatorySchema, default: null },
    clientSignatories: { type: [signatorySchema], required: true, default: [] },
    ...agreementFields,
    ...baseFields,
  },
  baseSchemaOptions,
);

// A code is never reused, so it is unique across every row; the counter's floor is read through it.
contractSchema.index({ code: 1 }, { unique: true, name: 'ux_code' });
// A client's contracts, and which of them share a day.
contractSchema.index({ clientId: 1, status: 1 }, { name: 'ix_client_status' });
contractSchema.index({ status: 1, submittedAt: 1 }, { name: 'ix_status_submitted' });

export const MarketingContractModel = model<MarketingContractDoc>(
  'MarketingContract',
  contractSchema,
  'marketing_contracts',
);

/** The dates a contract is read by, as the shared rules take them. */
export const contractDatesOf = (contract: MarketingContractDoc): MarketingContractDates => ({
  startsOn: contract.startsOn,
  endsOn: contract.endsOn,
  termMonths: contract.termMonths,
  renewalMode: contract.renewal.mode,
  annexEndsOn: contract.annexEndsOn,
  terminatedOn: contract.terminatedOn,
});
