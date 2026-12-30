// Thin HTTP mapping only (ADR-003).
import { type Request, type Response } from 'express';
import {
  ErrorCodes,
  complianceExtensionOf,
  type ComplianceEntryOptionsQuery,
  type CompliancePrintDto,
  type ComplianceVersionQuery,
  type CreateComplianceEntry,
  type ImportComplianceEntries,
  type ListComplianceEntriesQuery,
  type PrintComplianceEntriesQuery,
  type UpdateComplianceEntry,
} from '@ecms/contracts';
import { authContext } from '../../../platform/auth';
import { created, noContent, ok, validated } from '../../../platform/web';
import { AppError } from '../../../shared/errors';
import { toComplianceEntryDto } from '../compliance.mappers';
import { documentBinary, requireFile } from '../shared/file-intake';
import { complianceEntryService as service } from './entry.service';

type FolderParam = { id: string };
type EntryParam = { id: string; entryId: string };

export const listComplianceEntries = async (req: Request, res: Response): Promise<void> => {
  const { query, params } = validated<never, ListComplianceEntriesQuery, FolderParam>(req);
  const page = await service.list(authContext(req), params.id, query);
  ok(res, page.items.map(toComplianceEntryDto), page.meta);
};

export const getComplianceEntryOptions = async (req: Request, res: Response): Promise<void> => {
  const { query, params } = validated<never, ComplianceEntryOptionsQuery, FolderParam>(req);
  ok(res, await service.options(authContext(req), params.id, query.list));
};

export const printComplianceEntries = async (req: Request, res: Response): Promise<void> => {
  const { query, params } = validated<never, PrintComplianceEntriesQuery, FolderParam>(req);
  const { items, total } = await service.print(authContext(req), params.id, query);
  const answer: CompliancePrintDto = { items: items.map(toComplianceEntryDto), total };
  ok(res, answer);
};

export const createComplianceEntry = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<CreateComplianceEntry, never, FolderParam>(req);
  created(res, toComplianceEntryDto(await service.create(authContext(req), params.id, body)));
};

export const getComplianceEntry = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, EntryParam>(req);
  ok(res, toComplianceEntryDto(await service.get(authContext(req), params.id, params.entryId)));
};

export const updateComplianceEntry = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<UpdateComplianceEntry, never, EntryParam>(req);
  const row = await service.update(authContext(req), params.id, params.entryId, body);
  ok(res, toComplianceEntryDto(row));
};

export const deleteComplianceEntry = async (req: Request, res: Response): Promise<void> => {
  const { query, params } = validated<never, ComplianceVersionQuery, EntryParam>(req);
  await service.remove(authContext(req), params.id, params.entryId, query.version);
  noContent(res);
};

export const importComplianceEntries = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<ImportComplianceEntries, never, FolderParam>(req);
  const { binary } = documentBinary(requireFile(req.file));
  // The older .xls, and every other kind a folder keeps, is not a workbook this reads.
  if (complianceExtensionOf(binary.originalName) !== '.xlsx') {
    throw new AppError(ErrorCodes.FILE_TYPE_NOT_ALLOWED, 422, 'only an .xlsx workbook is read', {
      details: [{ field: 'file', code: 'type', message: '.xlsx' }],
    });
  }
  ok(res, await service.upload(authContext(req), params.id, binary, body));
};
