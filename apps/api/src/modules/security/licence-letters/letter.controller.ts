// Thin HTTP mapping only (ADR-003).
import { type Request, type Response } from 'express';
import {
  type GenerateSecurityLicenceLetter,
  type ListSecurityLicenceLettersQuery,
} from '@ecms/contracts';
import { authContext } from '../../../platform/auth';
import { created, ok, validated } from '../../../platform/web';
import { securityLicenceLetterService, toLetterDto } from './letter.service';

type IdParam = { id: string };

export const listLicenceLetters = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, ListSecurityLicenceLettersQuery>(req);
  const page = await securityLicenceLetterService.list(query, authContext(req));
  ok(res, page.items.map(toLetterDto), page.meta);
};

export const getLicenceLetter = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  ok(res, toLetterDto(await securityLicenceLetterService.get(params.id, authContext(req))));
};

export const generateLicenceLetter = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<GenerateSecurityLicenceLetter>(req);
  created(res, toLetterDto(await securityLicenceLetterService.generate(body, authContext(req))));
};

/**
 * The letter as a printable page — the export path when no PDF driver is configured, and the
 * «طباعة» button either way. `text/html`, not the envelope: the browser prints this.
 */
export const printLicenceLetter = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  const html = await securityLicenceLetterService.printHtml(params.id, authContext(req));
  res.type('html').send(html);
};
