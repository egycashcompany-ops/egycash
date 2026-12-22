// Thin HTTP mapping only (ADR-003).
import { type Request, type Response } from 'express';
import {
  type CreateFleetNotice,
  type FleetNoticeImageKind,
  type FleetNoticesSummaryQuery,
  type FleetNoticeTemplate,
  type ListFleetNoticesQuery,
  type SaveFleetNoticeSettings,
  type SetFleetNoticeDone,
  type UpdateFleetNotice,
} from '@ecms/contracts';
import { created, noContent, ok, okPage, validated } from '../../../platform/web';
import { authContext } from '../../../platform/auth';
import { ValidationError } from '../../../shared/errors';
import {
  assertCarReach,
  assertCarsWritable,
  confineQuery,
  fleetReadBranches,
} from '../fleet-reach';
import { fleetNoticeService, toNoticeDto } from './notice.service';

type IdParam = { id: string };
type ImageParam = { id: string; kind: FleetNoticeImageKind };
type TemplateParam = { template: FleetNoticeTemplate };

export const listNotices = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { query } = validated<never, ListFleetNoticesQuery>(req);
  const confined = confineQuery(query, fleetReadBranches(ctx, 'fleetNotice.view'));
  okPage(res, await fleetNoticeService.list(confined, ctx), toNoticeDto);
};

export const noticesSummary = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { query } = validated<never, FleetNoticesSummaryQuery>(req);
  const confined = confineQuery(query, fleetReadBranches(ctx, 'fleetNotice.view'));
  ok(res, await fleetNoticeService.summary(confined, ctx));
};

export const getNotice = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { params } = validated<never, never, IdParam>(req);
  const car = await fleetNoticeService.vehicleIdOf(params.id);
  await assertCarReach(ctx, 'fleetNotice.view', 'read', car);
  ok(res, toNoticeDto(await fleetNoticeService.get(params.id, ctx)));
};

export const createNotice = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body } = validated<CreateFleetNotice>(req);
  // A notice on no car is a company-wide holder's (A2).
  await assertCarReach(ctx, 'fleetNotice.create', 'write', body.vehicleId ?? null);
  const doc = await fleetNoticeService.create(body, ctx.userId);
  created(res, toNoticeDto(await fleetNoticeService.get(String(doc._id), ctx)));
};

export const updateNotice = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body, params } = validated<UpdateFleetNotice, never, IdParam>(req);
  // The car it is on now, and the car it is moved to.
  await assertCarsWritable(ctx, 'fleetNotice.edit', [
    await fleetNoticeService.vehicleIdOf(params.id),
    ...(body.vehicleId === undefined ? [] : [body.vehicleId]),
  ]);
  await fleetNoticeService.update(params.id, body, ctx.userId);
  ok(res, toNoticeDto(await fleetNoticeService.get(params.id, ctx)));
};

export const deleteNotice = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { params } = validated<never, never, IdParam>(req);
  const car = await fleetNoticeService.vehicleIdOf(params.id);
  await assertCarReach(ctx, 'fleetNotice.delete', 'write', car);
  await fleetNoticeService.remove(params.id, ctx.userId);
  noContent(res);
};

export const setNoticeDone = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body, params } = validated<SetFleetNoticeDone, never, IdParam>(req);
  const car = await fleetNoticeService.vehicleIdOf(params.id);
  await assertCarReach(ctx, 'fleetNotice.edit', 'write', car);
  ok(res, toNoticeDto(await fleetNoticeService.setDone(params.id, body, ctx.userId, ctx)));
};

export const uploadNoticeImage = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { params } = validated<never, never, ImageParam>(req);
  const car = await fleetNoticeService.vehicleIdOf(params.id);
  await assertCarReach(ctx, 'fleetNotice.edit', 'write', car);
  const uploaded = req.file;
  if (uploaded === undefined) {
    throw new ValidationError([
      { field: 'file', code: 'REQUIRED', message: 'a file part named "file" is required' },
    ]);
  }
  const row = await fleetNoticeService.setImage(ctx, params.id, params.kind, {
    originalName: uploaded.originalname,
    mime: uploaded.mimetype,
    size: uploaded.size,
    buffer: uploaded.buffer,
  });
  ok(res, toNoticeDto(row));
};

export const getNoticeImage = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { params } = validated<never, never, ImageParam>(req);
  const car = await fleetNoticeService.vehicleIdOf(params.id);
  await assertCarReach(ctx, 'fleetNotice.view', 'read', car);
  const image = await fleetNoticeService.readImage(ctx, params.id, params.kind);
  res.setHeader('Content-Type', image.mime);
  res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(image.fileName)}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(image.buffer);
};

export const deleteNoticeImage = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { params } = validated<never, never, ImageParam>(req);
  const car = await fleetNoticeService.vehicleIdOf(params.id);
  await assertCarReach(ctx, 'fleetNotice.edit', 'write', car);
  ok(res, toNoticeDto(await fleetNoticeService.deleteImage(ctx, params.id, params.kind)));
};

export const getNoticeSettings = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, TemplateParam>(req);
  ok(res, await fleetNoticeService.getSettings(params.template));
};

export const saveNoticeSettings = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<SaveFleetNoticeSettings, never, TemplateParam>(req);
  ok(res, await fleetNoticeService.saveSettings(params.template, body, authContext(req).userId));
};
