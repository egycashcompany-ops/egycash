// «إعدادات الكارنيه» — what the company ID card prints under its signature, and the signature.
//
// One row for the whole company, keyed `'default'`, absent until somebody saves (production's row
// was written once by the deploy that moved the signer out of the web code). It holds:
//
//   * the signer's name and title, printed under the signature — '' prints nothing;
//   * the link to the signature's picture (`signatureFileId`), a private Files entity of its own
//     type (`id-card-signature.files.ts`). The bytes are never in the public web assets: the card's
//     artwork ships unsigned and the picture is drawn onto the card only in a session holding the
//     card's print grant.
import { Schema, model, type Types } from 'mongoose';
import {
  baseFields,
  baseSchemaOptions,
  type BaseDocFields,
} from '../../../../../shared/base/base.model';

export const ID_CARD_SETTINGS_KEY = 'default';

export interface IdCardSettingsDoc extends BaseDocFields {
  /** Always {@link ID_CARD_SETTINGS_KEY} — the one row's key. */
  key: string;
  signerName: string;
  signerTitle: string;
  /** The current signature's file, or null: a card then prints unsigned. */
  signatureFileId: Types.ObjectId | null;
  signatureUploadedAt: Date | null;
}

const idCardSettingsSchema = new Schema<IdCardSettingsDoc>(
  {
    key: { type: String, required: true, default: ID_CARD_SETTINGS_KEY },
    signerName: { type: String, default: '' },
    signerTitle: { type: String, default: '' },
    signatureFileId: { type: Schema.Types.ObjectId, default: null },
    signatureUploadedAt: { type: Date, default: null },
    ...baseFields,
  },
  { ...baseSchemaOptions, minimize: false },
);

idCardSettingsSchema.index(
  { key: 1 },
  {
    name: 'ux_id_card_settings_key',
    unique: true,
    partialFilterExpression: { isDeleted: false },
  },
);

export const IdCardSettingsModel = model<IdCardSettingsDoc>(
  'HrIdCardSettings',
  idCardSettingsSchema,
  'hr_id_card_settings',
);

let indexes: Promise<unknown> | null = null;

/**
 * The unique key BEFORE the first write: `autoIndex` is off in production, and the index is what
 * turns a second, racing first save into a refusal instead of a second row. Built once per process.
 */
export const ensureIdCardSettingsIndexes = async (): Promise<void> => {
  indexes ??= IdCardSettingsModel.createIndexes().catch((error: unknown) => {
    indexes = null;
    throw error;
  });
  await indexes;
};
