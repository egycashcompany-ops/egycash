// Thin HTTP mapping only (ADR-003). Every single-client answer is the detail — its links as their
// lists answer now, its papers with their scan states — so the screen that wrote it holds the
// client's new version.
import { type Request, type Response } from 'express';
import {
  type AddMarketingClientLink,
  type AddMarketingClientPaper,
  type CreateMarketingClient,
  type ListMarketingClientsQuery,
  type MarketingClientDetailDto,
  type MarketingClientLink,
  type MarketingClientVersionQuery,
  type UpdateMarketingClient,
} from '@ecms/contracts';
import { authContext } from '../../../platform/auth';
import { uploadedFileName } from '../../../platform/files';
import { created, ok, okPage, validated } from '../../../platform/web';
import { ValidationError } from '../../../shared/errors';
import { marketingPaperKinds } from '../lists';
import { toMarketingClientDetailDto, toMarketingClientDto } from '../marketing.mappers';
import { paperScanStates } from '../shared/papers';
import { marketingClientLinks as links } from './client-links';
import { marketingClientPapers as papers } from './client-papers';
import { type MarketingClientDoc } from './client.model';
import { marketingClientService as service } from './client.service';

type IdParam = { id: string };
type PaperParam = { id: string; paperId: string };

const detail = async (client: MarketingClientDoc): Promise<MarketingClientDetailDto> => {
  const [linkStates, scanStates, kindNames] = await Promise.all([
    links.states(client),
    paperScanStates(client.papers),
    marketingPaperKinds.names(client.papers.map((paper) => String(paper.kindId))),
  ]);
  return toMarketingClientDetailDto(client, { links: linkStates, scanStates, kindNames });
};

export const listMarketingClients = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, ListMarketingClientsQuery>(req);
  okPage(res, await service.list(query), toMarketingClientDto);
};

export const getMarketingClient = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  ok(res, await detail(await service.getById(params.id)));
};

export const createMarketingClient = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<CreateMarketingClient>(req);
  created(res, await detail(await service.create(body, authContext(req))));
};

export const updateMarketingClient = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<UpdateMarketingClient, never, IdParam>(req);
  ok(res, await detail(await service.update(params.id, body, authContext(req))));
};

export const addMarketingClientPaper = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<AddMarketingClientPaper, never, IdParam>(req);
  const uploaded = req.file;
  if (uploaded === undefined) {
    throw new ValidationError([
      { field: 'file', code: 'REQUIRED', message: 'a file part named "file" is required' },
    ]);
  }
  const client = await papers.add(authContext(req), params.id, body, {
    originalName: uploadedFileName(uploaded.originalname),
    mime: uploaded.mimetype,
    size: uploaded.size,
    buffer: uploaded.buffer,
  });
  created(res, await detail(client));
};

/** The bytes inline, never cached by anything between the server and the reader. */
export const getMarketingClientPaper = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, PaperParam>(req);
  const paper = await papers.read(authContext(req), params.id, params.paperId);
  res.setHeader('Content-Type', paper.mime);
  res.setHeader(
    'Content-Disposition',
    `inline; filename*=UTF-8''${encodeURIComponent(paper.fileName)}`,
  );
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(paper.buffer);
};

export const removeMarketingClientPaper = async (req: Request, res: Response): Promise<void> => {
  const { params, query } = validated<never, MarketingClientVersionQuery, PaperParam>(req);
  ok(
    res,
    await detail(await papers.remove(authContext(req), params.id, params.paperId, query.version)),
  );
};

export const addMarketingClientLink = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<AddMarketingClientLink, never, IdParam>(req);
  created(res, await detail(await links.add(authContext(req), params.id, body)));
};

export const removeMarketingClientLink = async (req: Request, res: Response): Promise<void> => {
  const { params, query } = validated<
    never,
    MarketingClientVersionQuery,
    IdParam & MarketingClientLink
  >(req);
  const { id, ...link } = params;
  ok(res, await detail(await links.remove(authContext(req), id, link, query.version)));
};

export const listUnlinkedClientRows = async (_req: Request, res: Response): Promise<void> => {
  ok(res, await links.unlinked());
};
