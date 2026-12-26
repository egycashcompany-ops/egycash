// Who signed the module's papers on the day a document left draft, as the document keeps them (design
// §11.6.5): what `signatoriesInForce` answered then. Moved from the RFQ's model before a second
// document needed it (P4.4).
import { Schema } from 'mongoose';
import { type AdministrationSignatoryRole } from '@ecms/contracts';

/** One signatory's title and name, copied: a title, never a person of the directory. */
export interface AdministrationSignatorySub {
  role: AdministrationSignatoryRole;
  title: string;
  name: string | null;
}

export const signatorySchema = new Schema<AdministrationSignatorySub>(
  {
    role: { type: String, required: true },
    title: { type: String, required: true },
    name: { type: String, default: null },
  },
  { _id: false },
);
