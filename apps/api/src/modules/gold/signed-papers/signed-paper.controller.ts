// Thin HTTP mapping only (ADR-003), plus the multipart intake: one file, one field name, an
// oversized body refused before it is buffered.
import { type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import multer from 'multer';
import {
  ErrorCodes,
  type GoldSignedPaperDto,
  type GoldSignedPaperKind,
  type ListGoldSignedPapersQuery,
} from '@ecms/contracts';
import { authContext } from '../../../platform/auth';
import { directoryProfileService } from '../../../platform/directory';
import { noContent, ok, validated } from '../../../platform/web';
import { AppError, ValidationError } from '../../../shared/errors';
import { type GoldSignedPaperDoc } from './signed-paper.model';
import { goldSignedPaperService } from './signed-paper.service';

/** The outer cap; the file category's 10 MB stays the limit the user is told. */
const UPLOAD_MAX_MB = 15;

export const signedPaperUpload = (): RequestHandler => {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: UPLOAD_MAX_MB * 1024 * 1024, files: 1 },
  }).single('file');
  return (req: Request, res: Response, next: NextFunction): void => {
    upload(req, res, (error: unknown) => {
      if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
        next(
          new AppError(
            ErrorCodes.FILE_TOO_LARGE,
            422,
            `File exceeds the ${String(UPLOAD_MAX_MB)} MB cap`,
          ),
        );
        return;
      }
      next(error ?? undefined);
    });
  };
};

const toDtos = async (docs: GoldSignedPaperDoc[]): Promise<GoldSignedPaperDto[]> => {
  const people = await directoryProfileService.resolve([
    ...new Set(docs.map((doc) => String(doc.uploadedByUserId))),
  ]);
  const names = new Map([...people.values()].map((p) => [p.userId, p.displayName.ar]));
  return docs.map((doc) => ({
    id: String(doc._id),
    kind: doc.kind,
    ref: doc.ref,
    fileName: doc.fileName,
    mime: doc.mime,
    size: doc.size,
    uploadedAt: doc.uploadedAt.toISOString(),
    uploadedByName: names.get(String(doc.uploadedByUserId)) ?? null,
  }));
};

export const listGoldSignedPapers =
  (kind: GoldSignedPaperKind) =>
  async (req: Request, res: Response): Promise<void> => {
    const { query } = validated<never, ListGoldSignedPapersQuery>(req);
    ok(res, await toDtos(await goldSignedPaperService.list(authContext(req), kind, query.refs)));
  };

export const fileGoldSignedPaper =
  (kind: GoldSignedPaperKind) =>
  async (req: Request, res: Response): Promise<void> => {
    const { params } = validated<never, never, { ref: string }>(req);
    const uploaded = req.file;
    if (uploaded === undefined) {
      throw new ValidationError([
        { field: 'file', code: 'REQUIRED', message: 'a file part named "file" is required' },
      ]);
    }
    const doc = await goldSignedPaperService.file(authContext(req), kind, params.ref, {
      originalName: uploaded.originalname,
      mime: uploaded.mimetype,
      size: uploaded.size,
      buffer: uploaded.buffer,
    });
    const [dto] = await toDtos([doc]);
    ok(res, dto);
  };

export const readGoldSignedPaper =
  (kind: GoldSignedPaperKind) =>
  async (req: Request, res: Response): Promise<void> => {
    const { params } = validated<never, never, { id: string }>(req);
    const copy = await goldSignedPaperService.read(authContext(req), kind, params.id);
    res.setHeader('Content-Type', copy.mime);
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(copy.fileName)}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(copy.buffer);
  };

export const withdrawGoldSignedPaper =
  (kind: GoldSignedPaperKind) =>
  async (req: Request, res: Response): Promise<void> => {
    const { params } = validated<never, never, { id: string }>(req);
    await goldSignedPaperService.withdraw(authContext(req), kind, params.id);
    noContent(res);
  };
