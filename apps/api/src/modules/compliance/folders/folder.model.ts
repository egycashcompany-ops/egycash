// A folder on the Compliance files shelf (design §3.1): its name, the picture on its front, and the
// people it is shown to. The files inside are their own records (`compliance_documents`), each
// naming its folder; a folder holds no copy of them.
import { Schema, model, type Types } from 'mongoose';
import { COMPLIANCE_FOLDER_TABLES, type ComplianceFolderTable } from '@ecms/contracts';
import { baseFields, baseSchemaOptions, type BaseDocFields } from '../../../shared/base/base.model';

export interface ComplianceFolderCoverSub {
  fileId: Types.ObjectId;
  setAt: Date;
}

export interface ComplianceFolderDoc extends BaseDocFields {
  name: string;
  /** `foldName(name)`, written by the service on every create and rename: one name, one folder. */
  nameKey: string;
  cover: ComplianceFolderCoverSub | null;
  /**
   * The EMPLOYEES the folder is shown to — whichever login is linked to each, now or later. The
   * responsible person sees every folder anyway. (Until the people picker listed every employee it
   * held their user accounts, `viewerUserIds`; the seed moves an old row over, `viewer-migration.ts`.)
   */
  viewerEmployeeIds: Types.ObjectId[];
  /**
   * The table the folder opens on, or null for one that opens on its files. Read through `tableOf`:
   * a folder saved before there were tables has no such field until the seed settles it
   * (`table-migration.ts`), which is why nothing is defaulted here — a default would hide that.
   */
  table?: ComplianceFolderTable | null;
}

const coverSchema = new Schema<ComplianceFolderCoverSub>(
  {
    fileId: { type: Schema.Types.ObjectId, required: true },
    setAt: { type: Date, required: true },
  },
  { _id: false },
);

const folderSchema = new Schema<ComplianceFolderDoc>(
  {
    name: { type: String, required: true },
    nameKey: { type: String, required: true },
    cover: { type: coverSchema, default: null },
    viewerEmployeeIds: { type: [Schema.Types.ObjectId], required: true, default: [] },
    table: { type: String, enum: [...COMPLIANCE_FOLDER_TABLES, null] },
    ...baseFields,
  },
  baseSchemaOptions,
);

// One live folder per name — the race guard of two people naming two folders alike at once.
folderSchema.index(
  { nameKey: 1 },
  { unique: true, name: 'ux_name_key', partialFilterExpression: { isDeleted: false } },
);
// A reader's shelf: the folders whose list names them. A new name, not `ix_viewer`: that one indexed
// the old field and is dropped by the migration, and the sync never replaces an index by name.
folderSchema.index({ viewerEmployeeIds: 1, isDeleted: 1 }, { name: 'ix_viewer_employee' });

export const ComplianceFolderModel = model<ComplianceFolderDoc>(
  'ComplianceFolder',
  folderSchema,
  'compliance_folders',
);
