// A stored file as a document of the module links it (design §2.1, `FileLink`): its shape, its schema,
// and the link made of what Files stored. Apart from `file-store.ts`, so that a model which holds
// a link loads nothing of Files.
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
