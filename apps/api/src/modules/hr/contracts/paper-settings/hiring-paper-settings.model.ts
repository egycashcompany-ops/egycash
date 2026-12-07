// «بيانات الشركة في أوراق التعيين» — what the hiring papers print about the company (A29).
//
// One row for the whole company, keyed `'default'`, absent until somebody saves (or until the
// deploy that moved these facts out of the code copied them, once, from the template rows stored
// in the database). It holds the eight facts `HIRING_PAPER_SETTING_FIELDS` lists: who represents
// the company in the contract and its head office, the establishment's social-insurance number and
// address and the insured basic wage on «نموذج رقم (1)», the payroll bank and the company's code
// there on the bank letter. '' prints a dotted line or empty boxes. The code holds none of them.
import { Schema, model } from 'mongoose';
import { type HiringPaperSettingsValues } from '@ecms/contracts';
import {
  baseFields,
  baseSchemaOptions,
  type BaseDocFields,
} from '../../../../shared/base/base.model';

export const HIRING_PAPER_SETTINGS_KEY = 'default';

export interface HiringPaperSettingsDoc extends BaseDocFields, HiringPaperSettingsValues {
  /** Always {@link HIRING_PAPER_SETTINGS_KEY} — the one row's key. */
  key: string;
}

const fact = { type: String, default: '' } as const;

const hiringPaperSettingsSchema = new Schema<HiringPaperSettingsDoc>(
  {
    key: { type: String, required: true, default: HIRING_PAPER_SETTINGS_KEY },
    headOfficeAddress: fact,
    legalRepresentativeName: fact,
    signatoryName: fact,
    insuranceNumber: fact,
    insuredBasicWage: fact,
    insuranceAddress: fact,
    payrollBankName: fact,
    payrollBankCode: fact,
    ...baseFields,
  },
  { ...baseSchemaOptions, minimize: false },
);

hiringPaperSettingsSchema.index(
  { key: 1 },
  {
    name: 'ux_hiring_paper_settings_key',
    unique: true,
    partialFilterExpression: { isDeleted: false },
  },
);

export const HiringPaperSettingsModel = model<HiringPaperSettingsDoc>(
  'HrHiringPaperSettings',
  hiringPaperSettingsSchema,
  'hr_hiring_paper_settings',
);

let indexes: Promise<unknown> | null = null;

/**
 * The unique key BEFORE the first write: `autoIndex` is off in production, and the index is what
 * turns a second, racing first save into a refusal instead of a second row. Built once per process.
 */
export const ensureHiringPaperSettingsIndexes = async (): Promise<void> => {
  indexes ??= HiringPaperSettingsModel.createIndexes().catch((error: unknown) => {
    indexes = null;
    throw error;
  });
  await indexes;
};
