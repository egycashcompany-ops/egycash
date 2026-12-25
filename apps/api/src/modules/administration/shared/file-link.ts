// A stored file as a document of the module links it (design §2.1, `FileLink`): its shape, its schema,
// and the link made of what Files stored; and the same for an entry of a draft's list of files (design
// §11.4). Apart from `file-store.ts` and `attachments.ts`, so that a model which holds a link loads
// nothing of Files.
import { Schema, Types } from 'mongoose';
import type { FileState } from '../../../platform/files';

/** A stored file as a document links it, its facts Files' own. */
export interface AdministrationFileLinkSub {
  fileId: Types.ObjectId;
  fileName: string;
  mime: string;
  size: number;
  uploadedAt: Date;
}

export const fileLinkSchema = new Schema<AdministrationFileLinkSub>(
  {
    fileId: { type: Schema.Types.ObjectId, required: true },
    fileName: { type: String, required: true },
    mime: { type: String, required: true },
    size: { type: Number, required: true, min: 0 },
    uploadedAt: { type: Date, required: true },
  },
  { _id: false },
);

export const linkOf = (
  fileId: string,
  file: Pick<FileState, 'originalName' | 'mime' | 'size' | 'uploadedAt'>,
): AdministrationFileLinkSub => ({
  fileId: new Types.ObjectId(fileId),
  fileName: file.originalName,
  mime: file.mime,
  size: file.size,
  uploadedAt: file.uploadedAt,
});

/** One file on a document's list (design §11.4, list B), linked only while the document is a draft. */
export interface AdministrationAttachmentSub {
  attachmentId: Types.ObjectId;
  fileId: Types.ObjectId;
  categoryKey: string;
  label: string;
  fileName: string;
  mime: string;
  size: number;
  addedByUserId: Types.ObjectId;
  addedAt: Date;
}

export const attachmentSchema = new Schema<AdministrationAttachmentSub>(
  {
    attachmentId: { type: Schema.Types.ObjectId, required: true },
    fileId: { type: Schema.Types.ObjectId, required: true },
    categoryKey: { type: String, required: true },
    label: { type: String, required: true },
    fileName: { type: String, required: true },
    mime: { type: String, required: true },
    size: { type: Number, required: true, min: 0 },
    addedByUserId: { type: Schema.Types.ObjectId, required: true },
    addedAt: { type: Date, required: true },
  },
  { _id: false },
);
