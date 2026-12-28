// A file in and out of a request (design §11.1, §11.5): what every document's controller takes from
// an upload, and how it answers a file's bytes. Three controllers each wrote both out before the
// purchase order's signed copy needed them (P4.6).
import { type Request, type Response } from 'express';
import { type UploadedBinary } from '../../../platform/files';
import { ValidationError } from '../../../shared/errors';
import { type LinkedFileContent } from './file-store';
import { uploadedFileName } from './file-upload';

/** The one file of a multipart body, or 400: `file` is the part's name, and an empty one is no file. */
export const uploadedFile = (req: Request): UploadedBinary => {
  const uploaded = req.file;
  if (uploaded === undefined) {
    throw new ValidationError([
      { field: 'file', code: 'REQUIRED', message: 'a file part named "file" is required' },
    ]);
  }
  if (uploaded.size === 0) {
    throw new ValidationError([{ field: 'file', code: 'INVALID', message: 'the file is empty' }]);
  }
  return {
    originalName: uploadedFileName(uploaded.originalname),
    mime: uploaded.mimetype,
    size: uploaded.size,
    buffer: uploaded.buffer,
  };
};

/** The bytes inline, never cached by anything between the server and the reader (design §11.5). */
export const sendFile = (res: Response, file: LinkedFileContent): void => {
  res.setHeader('Content-Type', file.mime);
  res.setHeader(
    'Content-Disposition',
    `inline; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
  );
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(file.buffer);
};
