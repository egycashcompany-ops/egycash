// Thin HTTP mapping only (ADR-003).
import { type Request, type Response } from 'express';
import {
  type ApproveFleetFuelCharge,
  type CreateFleetFuelCard,
  type FleetFuelCardSummaryQuery,
  type ListFleetFuelCardMovementsQuery,
  type ListFleetFuelCardsQuery,
  type RequestFleetFuelCharge,
  type TransferFleetFuelBalance,
  type TransferFleetFuelBatch,
  type UpdateFleetFuelCardMovement,
  type UpdateFleetFuelCard,
} from '@ecms/contracts';
import { created, noContent, ok, okPage, validated } from '../../../platform/web';
import { NotFoundError, ValidationError } from '../../../shared/errors';
import { authContext } from '../../../platform/auth';
import {
  assertCarReach,
  assertCardReach,
  cardsInReach,
  confineQuery,
  fleetReadBranches,
  fleetWriteBranchesAny,
} from '../fleet-reach';
import { fleetFuelCardService, toFuelCardDto, toFuelMovementDto } from './fuel-card.service';
import { thumbRequired } from './fuel-card-thumbs';
import { partOf } from './fuel-card-upload';

type IdParam = { id: string };

export const listFuelCards = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, ListFleetFuelCardsQuery>(req);
  // A card by its current car's branch (A1): the board's «الفرع» narrowed to the reach.
  const reach = fleetReadBranches(authContext(req), 'fleetFuelCard.view');
  const { codes, ...page } = await fleetFuelCardService.list(confineQuery(query, reach));
  okPage(res, page, (doc) =>
    toFuelCardDto({ doc, vehicleCode: codes.get(String(doc.vehicleId)) ?? null }),
  );
};

export const fuelCardSummary = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, FleetFuelCardSummaryQuery>(req);
  const reach = fleetReadBranches(authContext(req), 'fleetFuelCard.view');
  ok(res, await fleetFuelCardService.summary(confineQuery(query, reach)));
};

export const getFuelCard = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  await assertCardReach(authContext(req), 'fleetFuelCard.view', 'read', [params.id]);
  ok(res, toFuelCardDto(await fleetFuelCardService.get(params.id)));
};

export const revealFuelCardPassword = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  await assertCardReach(authContext(req), 'fleetFuelCard.reveal', 'read', [params.id]);
  res.setHeader('Cache-Control', 'private, no-store');
  ok(res, { password: await fleetFuelCardService.reveal(params.id) });
};

export const createFuelCard = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body } = validated<CreateFleetFuelCard>(req);
  // A card on no car is a company-wide holder's (A2).
  await assertCarReach(ctx, 'fleetFuelCard.create', 'write', body.vehicleId);
  created(res, toFuelCardDto(await fleetFuelCardService.create(body, ctx.userId)));
};

export const updateFuelCard = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body, params } = validated<UpdateFleetFuelCard, never, IdParam>(req);
  // The card as it is, and the car it is moved to.
  await assertCardReach(ctx, 'fleetFuelCard.edit', 'write', [params.id]);
  if (body.vehicleId !== undefined) {
    await assertCarReach(ctx, 'fleetFuelCard.edit', 'write', body.vehicleId);
  }
  ok(res, toFuelCardDto(await fleetFuelCardService.update(params.id, body, ctx.userId)));
};

export const deleteFuelCard = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { params } = validated<never, never, IdParam>(req);
  await assertCardReach(ctx, 'fleetFuelCard.delete', 'write', [params.id]);
  await fleetFuelCardService.remove(params.id, ctx.userId);
  noContent(res);
};

export const requestFuelCharge = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body, params } = validated<RequestFleetFuelCharge, never, IdParam>(req);
  await assertCardReach(ctx, 'fleetFuelCharge.request', 'write', [params.id]);
  ok(res, toFuelCardDto(await fleetFuelCardService.request(params.id, body, ctx.userId)));
};

export const approveFuelCharge = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body, params } = validated<ApproveFleetFuelCharge, never, IdParam>(req);
  await assertCardReach(ctx, 'fleetFuelCharge.approve', 'write', [params.id]);
  ok(res, toFuelCardDto(await fleetFuelCardService.approve(params.id, body, ctx.userId)));
};

export const transferFuelBalance = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body } = validated<TransferFleetFuelBalance>(req);
  await assertCardReach(ctx, 'fleetFuelCharge.transfer', 'write', [body.fromCardId, body.toCardId]);
  ok(res, await fleetFuelCardService.transfer(body, ctx.userId));
};

export const transferFuelBatch = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body } = validated<TransferFleetFuelBatch>(req);
  // Every card the batch gives from or into.
  await assertCardReach(
    ctx,
    'fleetFuelCharge.transfer',
    'write',
    body.transfers.flatMap((transfer) => [
      transfer.fromCardId,
      ...transfer.targets.map((target) => target.toCardId),
    ]),
  );
  ok(res, await fleetFuelCardService.transferBatch(body, ctx.userId));
};

export const listFuelCardMovements = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, ListFleetFuelCardMovementsQuery>(req);
  await assertCardReach(authContext(req), 'fleetFuelCard.view', 'read', [query.cardId]);
  const { numbers, receiptCars, names, ...page } = await fleetFuelCardService.movements(query);
  okPage(res, page, (doc) =>
    toFuelMovementDto(
      doc,
      doc.counterpartCardId == null ? null : (numbers.get(String(doc.counterpartCardId)) ?? null),
      doc.receiptId == null ? null : (receiptCars.get(String(doc.receiptId)) ?? null),
      doc.createdBy == null ? null : (names.get(String(doc.createdBy)) ?? null),
      doc.cancelledBySheet?.by == null
        ? null
        : (names.get(String(doc.cancelledBySheet.by)) ?? null),
    ),
  );
};

export const updateFuelCardMovement = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { body, params } = validated<UpdateFleetFuelCardMovement, never, IdParam>(req);
  await assertMovementReach(ctx, params.id);
  const line = await fleetFuelCardService.changeMovement(ctx, params.id, body.amount);
  if (line === null) {
    noContent(res);
    return;
  }
  ok(res, toFuelMovementDto(line, null));
};

export const deleteFuelCardMovement = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { params } = validated<never, never, IdParam>(req);
  await assertMovementReach(ctx, params.id);
  await fleetFuelCardService.changeMovement(ctx, params.id, null);
  noContent(res);
};

/** A fuel line's cards — its own and a transfer's other half — inside the correcting grant's reach. */
const assertMovementReach = async (ctx: ReturnType<typeof authContext>, id: string) => {
  const reach = fleetWriteBranchesAny(ctx, ['fleetFuelCharge.approve', 'fleetFuelCharge.transfer']);
  if (!(await cardsInReach(reach, await fleetFuelCardService.movementCardsOf(id)))) {
    throw new NotFoundError();
  }
};

const binaryOf = (part: Express.Multer.File) => ({
  originalName: part.originalname,
  mime: part.mimetype,
  size: part.size,
  buffer: part.buffer,
});

/** The photo, and — when the browser made one — its thumbnail beside it (`thumb`). */
export const uploadFuelCardImage = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { params } = validated<never, never, IdParam>(req);
  await assertCardReach(ctx, 'fleetFuelCard.edit', 'write', [params.id]);
  const uploaded = partOf(req, 'file');
  if (uploaded === undefined) {
    throw new ValidationError([
      { field: 'file', code: 'REQUIRED', message: 'a file part named "file" is required' },
    ]);
  }
  const thumb = partOf(req, 'thumb');
  const card = await fleetFuelCardService.setImage(
    ctx,
    params.id,
    binaryOf(uploaded),
    thumb === undefined ? null : binaryOf(thumb),
  );
  ok(res, toFuelCardDto(card));
};

/** A thumbnail for the photo the card already has (6d back-fill). */
export const uploadFuelCardThumb = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { params } = validated<never, never, IdParam>(req);
  await assertCardReach(ctx, 'fleetFuelCard.edit', 'write', [params.id]);
  const thumb = partOf(req, 'thumb');
  if (thumb === undefined) throw thumbRequired();
  ok(res, toFuelCardDto(await fleetFuelCardService.setThumb(ctx, params.id, binaryOf(thumb))));
};

/** The photo's thumbnail — what every reader of the cards may see. */
export const getFuelCardImageThumb = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { params } = validated<never, never, IdParam>(req);
  await assertCardReach(ctx, 'fleetFuelCard.view', 'read', [params.id]);
  const thumb = await fleetFuelCardService.readThumb(ctx, params.id);
  res.setHeader('Content-Type', thumb.mime);
  res.setHeader('Content-Disposition', 'inline; filename="thumb"');
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(thumb.buffer);
};

export const getFuelCardImage = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { params } = validated<never, never, IdParam>(req);
  await assertCardReach(ctx, 'fleetFuelCard.reveal', 'read', [params.id]);
  const image = await fleetFuelCardService.readImage(ctx, params.id);
  res.setHeader('Content-Type', image.mime);
  res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(image.fileName)}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(image.buffer);
};

export const deleteFuelCardImage = async (req: Request, res: Response): Promise<void> => {
  const ctx = authContext(req);
  const { params } = validated<never, never, IdParam>(req);
  await assertCardReach(ctx, 'fleetFuelCard.edit', 'write', [params.id]);
  ok(res, toFuelCardDto(await fleetFuelCardService.deleteImage(ctx, params.id)));
};
