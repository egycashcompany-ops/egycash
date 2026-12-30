// One row of a folder's negative lists (compliance-negative-lists-design.md §2): the cells as they
// were written, and beside them what is read out of the text for searching, filtering and telling
// two rows apart. Everything derived is written by `entry-rules.ts` on every write, never by hand.
import { Schema, model, type Types } from 'mongoose';
import {
  COMPLIANCE_CHOICE_FIELDS,
  COMPLIANCE_ENTRY_FIELDS,
  COMPLIANCE_LISTS,
  type ComplianceChoiceField,
  type ComplianceEntryValues,
  type ComplianceList,
} from '@ecms/contracts';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../shared/base/base.model';

export interface ComplianceEntryDoc extends BaseDocFields {
  folderId: Types.ObjectId;
  list: ComplianceList;
  /**
   * The employee who entered the row — the one person who sees it, beside the responsible person.
   * Null for the department's own rows, which the responsible person entered or uploaded.
   */
  ownerEmployeeId: Types.ObjectId | null;
  values: ComplianceEntryValues;
  /** What makes two rows of one owner's list one (`complianceEntryKey`). */
  key: string;
  /** The name folded, which is what the list is ordered by. */
  nameKey: string;
  searchText: string;
  /** Every day the row's text names, `yyyy-mm-dd`, earliest first; and the first of them. */
  days: string[];
  firstDay: string | null;
  /** The folded values the list is filtered by. */
  choices: Partial<Record<ComplianceChoiceField, string | null>>;
}

const textFields = (names: readonly string[]) =>
  Object.fromEntries(names.map((name) => [name, { type: String }]));

const entrySchema = new Schema<ComplianceEntryDoc>(
  {
    folderId: { type: Schema.Types.ObjectId, required: true },
    list: { type: String, enum: [...COMPLIANCE_LISTS], required: true },
    ownerEmployeeId: { type: Schema.Types.ObjectId, default: null },
    values: {
      type: new Schema(textFields(COMPLIANCE_ENTRY_FIELDS), { _id: false }),
      required: true,
    },
    // Not `required`, which refuses an empty string: what a row folds to is no reason to lose it.
    key: { type: String, default: '' },
    nameKey: { type: String, default: '' },
    searchText: { type: String, default: '' },
    days: { type: [String], required: true, default: [] },
    firstDay: { type: String, default: null },
    choices: {
      type: new Schema(textFields(COMPLIANCE_CHOICE_FIELDS), { _id: false }),
      required: true,
    },
    ...baseFields,
  },
  baseSchemaOptions,
);

// One live row per key, per owner — the race guard of two uploads at once. The owner is part of it:
// a row somebody else entered never blocks, or tells of itself to, the person writing.
entrySchema.index(
  { folderId: 1, list: 1, ownerEmployeeId: 1, key: 1 },
  { unique: true, name: 'ux_owner_key', partialFilterExpression: { isDeleted: false } },
);
// The whole list in its order, for the responsible person — down to the id every order ends with, or
// the whole list would be read and sorted for each page of it.
entrySchema.index(
  { folderId: 1, list: 1, isDeleted: 1, nameKey: 1, _id: 1 },
  { name: 'ix_list_name' },
);

export const ComplianceEntryModel = model<ComplianceEntryDoc>(
  'ComplianceListEntry',
  entrySchema,
  'compliance_list_entries',
);
