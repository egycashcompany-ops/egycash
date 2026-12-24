// Clients (docs/12-planning/marketing-module-design.md §5.1): who the company contracts with — banks,
// companies, funds — each once, whichever of the three older lists also names it. Those lists stay
// where they are; `links` ties a client to its rows in them (ADR-048).
//
// Never deleted: `isActive: false` retires a client, which keeps its code and its name.
import { Schema, model, type Types } from 'mongoose';
import {
  CLIENT_KINDS,
  CLIENT_SOURCES,
  type ClientKind,
  type ClientSourceKey,
  type LocalizedString,
} from '@ecms/contracts';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../shared/base/base.model';

export interface MarketingClientContactSub {
  name: string;
  role: string | null;
  phone: string | null;
  email: string | null;
}

/** A row of another module's list. */
export interface MarketingClientLinkSub {
  source: ClientSourceKey;
  sourceId: Types.ObjectId;
}

/** One paper. Files owns the bytes; this is the link, with what the card shows without them. */
export interface MarketingClientPaperSub {
  paperId: Types.ObjectId;
  kindId: Types.ObjectId;
  fileId: Types.ObjectId;
  label: string;
  fileName: string;
  mime: string;
  size: number;
  addedByUserId: Types.ObjectId;
  addedAt: Date;
}

export interface MarketingClientDoc extends BaseDocFields {
  /** «CL-00001», generated; never changes. */
  code: string;
  name: LocalizedString;
  /** `foldName(name.ar)`, written by the service. */
  nameKey: string;
  kind: ClientKind;
  address: string | null;
  taxNumber: string | null;
  commercialRegistry: string | null;
  contacts: MarketingClientContactSub[];
  links: MarketingClientLinkSub[];
  papers: MarketingClientPaperSub[];
  notes: string | null;
  isActive: boolean;
}

const contactSchema = new Schema<MarketingClientContactSub>(
  {
    name: { type: String, required: true },
    role: { type: String, default: null },
    phone: { type: String, default: null },
    email: { type: String, default: null },
  },
  { _id: false },
);

const linkSchema = new Schema<MarketingClientLinkSub>(
  {
    source: { type: String, required: true, enum: CLIENT_SOURCES },
    sourceId: { type: Schema.Types.ObjectId, required: true },
  },
  { _id: false },
);

const paperSchema = new Schema<MarketingClientPaperSub>(
  {
    paperId: { type: Schema.Types.ObjectId, required: true },
    kindId: { type: Schema.Types.ObjectId, required: true },
    fileId: { type: Schema.Types.ObjectId, required: true },
    label: { type: String, required: true },
    fileName: { type: String, required: true },
    mime: { type: String, required: true },
    size: { type: Number, required: true, min: 0 },
    addedByUserId: { type: Schema.Types.ObjectId, required: true },
    addedAt: { type: Date, required: true },
  },
  { _id: false },
);

const clientSchema = new Schema<MarketingClientDoc>(
  {
    code: { type: String, required: true },
    name: { ar: { type: String, required: true }, en: { type: String, required: true } },
    nameKey: { type: String, required: true },
    kind: { type: String, required: true, enum: CLIENT_KINDS },
    address: { type: String, default: null },
    taxNumber: { type: String, default: null },
    commercialRegistry: { type: String, default: null },
    contacts: { type: [contactSchema], required: true, default: [] },
    links: { type: [linkSchema], required: true, default: [] },
    papers: { type: [paperSchema], required: true, default: [] },
    notes: { type: String, default: null },
    isActive: { type: Boolean, required: true, default: true },
    ...baseFields,
  },
  baseSchemaOptions,
);

// A code is never reused, so it is unique across every row; the counter's floor is read through it.
clientSchema.index({ code: 1 }, { unique: true, name: 'ux_code' });
clientSchema.index(
  { nameKey: 1 },
  { unique: true, name: 'ux_name_key', partialFilterExpression: { isDeleted: false } },
);
// A row of another list belongs to one client at most. Partial on an id being there: a client with
// no link would otherwise be indexed as an empty pair, and only one such client could exist.
clientSchema.index(
  { 'links.source': 1, 'links.sourceId': 1 },
  {
    unique: true,
    name: 'ux_link',
    partialFilterExpression: { 'links.sourceId': { $type: 'objectId' } },
  },
);

export const MarketingClientModel = model<MarketingClientDoc>(
  'MarketingClient',
  clientSchema,
  'marketing_clients',
);
