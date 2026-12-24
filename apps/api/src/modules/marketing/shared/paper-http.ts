// A paper over HTTP: the one file a multipart form carries, and one paper's bytes. A client's papers, a
// contract's and an annex's arrive and leave alike.
import { type Request, type Response } from 'express';
import { uploadedFileName, type UploadedBinary } from '../../../platform/files';
import { ValidationError } from '../../../shared/errors';
import { type PaperContent } from './papers';

/** The part named `file`, which the route's `multipartUpload` has read. */
export const uploadedPaper = (req: Request): UploadedBinary => {
  const uploaded = req.file;
  if (uploaded === undefined) {
    throw new ValidationError([
      { field: 'file', code: 'REQUIRED', message: 'a file part named "file" is required' },
    ]);
  }
  return {
    originalName: uploadedFileName(uploaded.originalname),
    mime: uploaded.mimetype,
    size: uploaded.size,
    buffer: uploaded.buffer,
  };
};

/** The bytes inline, never cached by anything between the server and the reader. */
export const sendPaper = (res: Response, paper: PaperContent): void => {
  res.setHeader('Content-Type', paper.mime);
  res.setHeader(
    'Content-Disposition',
    `inline; filename*=UTF-8''${encodeURIComponent(paper.fileName)}`,
  );
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(paper.buffer);
};
