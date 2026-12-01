// Thin HTTP mapping only (ADR-003).
import { type Request, type Response } from 'express';
import { type UploadSecurityEmployeeDocument } from '@ecms/contracts';
import { authContext } from '../../../platform/auth';
import { type UploadedBinary } from '../../../platform/files';
import { ok, validated } from '../../../platform/web';
import { ValidationError } from '../../../shared/errors';
import { securityEmployeeDocumentsService } from './document.service';

/** The multipart file, as every upload controller in this codebase reads it. */
const binaryOf = (req: Request): UploadedBinary => {
  const file = req.file;
  if (file === undefined) {
    throw new ValidationError([
      { field: 'body.file', code: 'REQUIRED', message: 'multipart field "file" is required' },
    ]);
  }
  return {
    originalName: file.originalname,
    mime: file.mimetype,
    size: file.size,
    buffer: file.buffer,
  };
};

export const getSecurityEmployeeDocuments = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, { employeeId: string }>(req);
  ok(res, await securityEmployeeDocumentsService.forEmployee(authContext(req), params.employeeId));
};

export const uploadSecurityEmployeeDocument = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body, params } = validated<UploadSecurityEmployeeDocument, never, { employeeId: string }>(
    req,
  );
  ok(
    res,
    await securityEmployeeDocumentsService.upload(
      authContext(req),
      params.employeeId,
      body,
      binaryOf(req),
    ),
  );
};
