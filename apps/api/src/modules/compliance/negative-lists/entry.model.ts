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
   * Null on every row written now. On its first day (2026-12-30) the table let the folder's people
   * enter rows of their own, and one of those still names its writer here. It is a row of the list
   * like any other: nothing reads this but the index below.
   */
  ownerEmployeeId: Types.ObjectId | null;
  values: ComplianceEntryValues;
  /** What makes two rows of a list one (`complianceEntryKey`). */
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

// One live row per key — the race guard of two uploads at once. The owner is part of it for the rows
// of the first day only: two people could enter one name then, and an index without the owner would
// not build over them. Every row written since has none, so for those it is one per key.
entrySchema.index(
  { folderId: 1, list: 1, ownerEmployeeId: 1, key: 1 },
  { unique: true, name: 'ux_owner_key', partialFilterExpression: { isDeleted: false } },
);
// The whole list in its order — down to the id every order ends with, or the whole list would be read
// and sorted for each page of it.
entrySchema.index(
  { folderId: 1, list: 1, isDeleted: 1, nameKey: 1, _id: 1 },
  { name: 'ix_list_name' },
);

export const ComplianceEntryModel = model<ComplianceEntryDoc>(
  'ComplianceListEntry',
  entrySchema,
  'compliance_list_entries',
);
