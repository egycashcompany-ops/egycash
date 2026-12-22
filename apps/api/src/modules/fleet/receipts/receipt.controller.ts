// Thin HTTP mapping only (ADR-003).
import { type Request, type Response } from 'express';
import {
  type CreateFleetReceipt,
  type FleetReceiptSummaryQuery,
  type ListFleetReceiptsQuery,
  type UpdateFleetReceipt,
} from '@ecms/contracts';
import { created, noContent, ok, okPage, validated } from '../../../platform/web';
import { authContext } from '../../../platform/auth';
import { ValidationError } from '../../../shared/errors';
import {
  assertCarReach,
  assertCardReach,
  assertCarsWritable,
  confineQuery,
  fleetReadBranches,
} from '../fleet-reach';
import { fleetReceiptService, toReceiptDto, type ReceiptWithJoins } from './receipt.service';

type IdParam = { id: string };

export const listReceipts = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, ListFleetReceiptsQuery>(req);
  const reach = fleetReadBranches(authContext(req), 'fleetReceipt.view');
  const { joins, ...page } = await fleetReceiptService.list(confineQuery(query, reach));
  okPage(res, page, (doc) => toReceiptDto(joins.get(String(doc._id)) as ReceiptWithJoins));
};

export const receiptSummary = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, FleetReceiptSummaryQuery>(req);
  const reach = fleetReadBranches(authContext(req), 'fleetReceipt.view');
  ok(res, await fleetReceiptService.summary(confineQuery(query, reach)));
};

export const getReceipt = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  const car = await fleetReceiptService.vehicleIdOf(params.id);
  await assertCarReach(authContext(req), 'fleetReceipt.view', 'read', car);
  ok(res, toReceiptDto(await fleetReceiptService.get(params.id)));
};

export const createReceipt = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body } = validated<CreateFleetReceipt>(req);
  await assertCarReach(ctx, 'fleetReceipt.create', 'write', body.vehicleId);
  // The card it is paid from is a CARD record: its own car's branch (A1).
  if (body.cardId != null) {
    await assertCardReach(ctx, 'fleetReceipt.create', 'write', [body.cardId]);
  }
  created(res, toReceiptDto(await fleetReceiptService.create(body, ctx.userId)));
};

export const updateReceipt = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body, params } = validated<UpdateFleetReceipt, never, IdParam>(req);
  await assertCarsWritable(ctx, 'fleetReceipt.edit', [
    await fleetReceiptService.vehicleIdOf(params.id),
    ...(body.vehicleId === undefined ? [] : [body.vehicleId]),
  ]);
  if (body.cardId != null) await assertCardReach(ctx, 'fleetReceipt.edit', 'write', [body.cardId]);
  ok(res, toReceiptDto(await fleetReceiptService.update(params.id, body, ctx.userId)));
};

export const deleteReceipt = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { params } = validated<never, never, IdParam>(req);
  const car = await fleetReceiptService.vehicleIdOf(params.id);
  await assertCarReach(ctx, 'fleetReceipt.delete', 'write', car);
  await fleetReceiptService.remove(params.id, ctx.userId);
  noContent(res);
};

export const uploadReceiptImage = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { params } = validated<never, never, IdParam>(req);
  const car = await fleetReceiptService.vehicleIdOf(params.id);
  await assertCarReach(ctx, 'fleetReceipt.edit', 'write', car);
  const uploaded = req.file;
  if (uploaded === undefined) {
    throw new ValidationError([
      { field: 'file', code: 'REQUIRED', message: 'a file part named "file" is required' },
    ]);
  }
  const row = await fleetReceiptService.setImage(ctx, params.id, {
    originalName: uploaded.originalname,
    mime: uploaded.mimetype,
    size: uploaded.size,
    buffer: uploaded.buffer,
  });
  ok(res, toReceiptDto(row));
};

export const getReceiptImage = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { params } = validated<never, never, IdParam>(req);
  const car = await fleetReceiptService.vehicleIdOf(params.id);
  await assertCarReach(ctx, 'fleetReceipt.view', 'read', car);
  const image = await fleetReceiptService.readImage(ctx, params.id);
  res.setHeader('Content-Type', image.mime);
  res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(image.fileName)}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(image.buffer);
};

export const deleteReceiptImage = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { params } = validated<never, never, IdParam>(req);
  const car = await fleetReceiptService.vehicleIdOf(params.id);
  await assertCarReach(ctx, 'fleetReceipt.edit', 'write', car);
  ok(res, toReceiptDto(await fleetReceiptService.deleteImage(ctx, params.id)));
};
