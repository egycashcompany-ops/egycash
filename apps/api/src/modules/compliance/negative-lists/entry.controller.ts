// Thin HTTP mapping only (ADR-003).
import { type Request, type Response } from 'express';
import {
  ErrorCodes,
  complianceExtensionOf,
  type ComplianceEntryDto,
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
import { type AuthContext } from '../../../shared/types';
import { toComplianceEntryDto } from '../compliance.mappers';
import { isComplianceManager } from '../shared/authority';
import { documentBinary, requireFile } from '../shared/file-intake';
import { type ComplianceEntryDoc } from './entry.model';
import { complianceEntryService as service } from './entry.service';

type FolderParam = { id: string };
type EntryParam = { id: string; entryId: string };

/** Rows as this caller may see them: who entered each is told to the responsible person only. */
const present = async (
  ctx: AuthContext,
  docs: readonly ComplianceEntryDoc[],
): Promise<ComplianceEntryDto[]> => {
  const owners = isComplianceManager(ctx)
    ? await service.ownersByIds([
        ...new Set(
          docs.flatMap((doc) =>
            doc.ownerEmployeeId === null ? [] : [String(doc.ownerEmployeeId)],
          ),
        ),
      ])
    : null;
  return docs.map((doc) => toComplianceEntryDto(doc, owners));
};

const one = async (ctx: AuthContext, doc: ComplianceEntryDoc): Promise<ComplianceEntryDto> => {
  const [dto] = await present(ctx, [doc]);
  if (dto === undefined) throw new Error('a row presented as nothing');
  return dto;
};

export const listComplianceEntries = async (req: Request, res: Response): Promise<void> => {
  const { query, params } = validated<never, ListComplianceEntriesQuery, FolderParam>(req);
  const ctx = authContext(req);
  const page = await service.list(ctx, params.id, query);
  ok(res, await present(ctx, page.items), page.meta);
};

export const getComplianceEntryOptions = async (req: Request, res: Response): Promise<void> => {
  const { query, params } = validated<never, ComplianceEntryOptionsQuery, FolderParam>(req);
  ok(res, await service.options(authContext(req), params.id, query.list));
};

export const printComplianceEntries = async (req: Request, res: Response): Promise<void> => {
  const { query, params } = validated<never, PrintComplianceEntriesQuery, FolderParam>(req);
  const ctx = authContext(req);
  const { items, total } = await service.print(ctx, params.id, query);
  const answer: CompliancePrintDto = { items: await present(ctx, items), total };
  ok(res, answer);
};

export const createComplianceEntry = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<CreateComplianceEntry, never, FolderParam>(req);
  const ctx = authContext(req);
  created(res, await one(ctx, await service.create(ctx, params.id, body)));
};

export const getComplianceEntry = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, EntryParam>(req);
  const ctx = authContext(req);
  ok(res, await one(ctx, await service.get(ctx, params.id, params.entryId)));
};

export const updateComplianceEntry = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<UpdateComplianceEntry, never, EntryParam>(req);
  const ctx = authContext(req);
  ok(res, await one(ctx, await service.update(ctx, params.id, params.entryId, body)));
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
