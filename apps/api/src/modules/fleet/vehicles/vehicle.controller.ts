// Thin HTTP mapping only (ADR-003). Data scopes resolve per permission at the boundary and are
// passed down; the DERIVED `inWorkshop` flag is computed here from the service seam (FR-12) so
// the stored document never carries it.
import { type Request, type Response } from 'express';
import {
  type ChangeFleetVehicleStatus,
  type CreateFleetVehicle,
  type FleetVehicleLicenseFixDto,
  type ListFleetVehiclesQuery,
  type UpdateFleetVehicle,
} from '@ecms/contracts';
import { created, noContent, ok, okPage, validated } from '../../../platform/web';
import { authContext } from '../../../platform/auth';
import { ValidationError } from '../../../shared/errors';
import { type AuthContext } from '../../../shared/types';
import { fleetScope, fleetWritesBranch } from '../fleet-reach';
import { toVehicleDto } from '../fleet.mappers';
import { cairoTodayAsUtcDay } from '../fleet-cairo-day';
import { fleetVehicleService } from './vehicle.service';
import { type FleetVehicleDoc } from './vehicle.model';

type IdParam = { id: string };

/**
 * FR-12's `inWorkshop` as the person in Cairo lives it TODAY (D07): only a visit already open by
 * the end of Cairo today puts a car in the workshop — the roster's covering-day rule, and the
 * dashboard's «في الورشة الآن» (`/fleet/maintenance?state=open&to=<today>`). A check-in recorded
 * for a later day is still accepted; the car simply is not in the workshop before that day.
 */
const openToday = (vehicleIds: readonly string[]): Promise<ReadonlySet<string>> =>
  fleetVehicleService.openVisitVehicleIds(vehicleIds, cairoTodayAsUtcDay());

/**
 * A3 — a car is filed only into a branch the key writes: «طنطا»'s supervisor cannot register a car
 * to «أسيوط», or move one there. A 400 that names the field, as a branch the company does not have
 * is (`assertBranch`), never a silent save.
 */
const assertBranchWritable = (
  ctx: AuthContext,
  key: string,
  branchId: string | undefined,
): void => {
  if (branchId === undefined || fleetWritesBranch(ctx, key, branchId)) return;
  throw new ValidationError([
    { field: 'body.branchId', code: 'OUT_OF_REACH', message: 'the branch is outside your reach' },
  ]);
};

const respondOne = async (res: Response, doc: FleetVehicleDoc, status = 200): Promise<void> => {
  const open = await openToday([String(doc._id)]);
  const dto = toVehicleDto(doc, open.has(String(doc._id)));
  if (status === 201) created(res, dto);
  else ok(res, dto);
};

export const listVehicles = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, ListFleetVehiclesQuery>(req);
  const scope = fleetScope(authContext(req), 'fleetVehicle.view', 'read');
  const page = await fleetVehicleService.list(query, scope);
  const open = await openToday(page.items.map((doc) => String(doc._id)));
  okPage(res, page, (doc) => toVehicleDto(doc, open.has(String(doc._id))));
};

export const getVehicle = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  const scope = fleetScope(authContext(req), 'fleetVehicle.view', 'read');
  await respondOne(res, await fleetVehicleService.getById(params.id, scope));
};

export const createVehicle = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<CreateFleetVehicle>(req);
  const ctx = authContext(req);
  assertBranchWritable(ctx, 'fleetVehicle.create', body.branchId);
  const doc = await fleetVehicleService.create(body, ctx.userId);
  await respondOne(res, doc, 201);
};

export const updateVehicle = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<UpdateFleetVehicle, never, IdParam>(req);
  const ctx = authContext(req);
  assertBranchWritable(ctx, 'fleetVehicle.edit', body.branchId);
  const doc = await fleetVehicleService.update(
    params.id,
    body,
    ctx.userId,
    fleetScope(ctx, 'fleetVehicle.edit', 'write'),
    { asPerson: true },
  );
  await respondOne(res, doc);
};

export const changeVehicleStatus = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<ChangeFleetVehicleStatus, never, IdParam>(req);
  const ctx = authContext(req);
  const doc = await fleetVehicleService.changeStatus(
    params.id,
    body,
    ctx.userId,
    fleetScope(ctx, 'fleetVehicle.changeStatus', 'write'),
  );
  await respondOne(res, doc);
};

export const deleteVehicle = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  const ctx = authContext(req);
  await fleetVehicleService.softDelete(
    params.id,
    ctx.userId,
    fleetScope(ctx, 'fleetVehicle.delete', 'write'),
  );
  noContent(res);
};

/** The create form's branch default (§2.1) — live data, resolved by name from the setting. */
export const getDefaultBranch = async (_req: Request, res: Response): Promise<void> => {
  ok(res, await fleetVehicleService.defaultBranch());
};

export const uploadVehicleLicenseImage = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  const ctx = authContext(req);
  // Multer put the part on the request; a caller who forgot the field gets a named 422 rather
  // than a crash on `.buffer`.
  const uploaded = req.file;
  if (uploaded === undefined) {
    // `ValidationError`, not a hand-rolled AppError: a malformed request is a 400 everywhere else
    // in the platform, and 422 is reserved for a well-formed request that breaks a business rule
    // (which is what the file category's mime and size refusals are).
    throw new ValidationError([
      { field: 'file', code: 'REQUIRED', message: 'a file part named "file" is required' },
    ]);
  }
  const doc = await fleetVehicleService.setLicenseImage(
    ctx,
    params.id,
    {
      originalName: uploaded.originalname,
      mime: uploaded.mimetype,
      size: uploaded.size,
      buffer: uploaded.buffer,
    },
    fleetScope(ctx, 'fleetVehicle.edit', 'write'),
  );
  await respondOne(res, doc);
};

/**
 * The bytes themselves, not a signed URL: the file is GUARDED by fleet's ADR-023 authorizer, and a
 * guarded file's signed URL requires a bearer token that an `<img src>` cannot carry. Streaming
 * through the authenticated endpoint is what lets the registry actually display the image.
 */
export const getVehicleLicenseImage = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  const ctx = authContext(req);
  const image = await fleetVehicleService.readLicenseImage(
    ctx,
    params.id,
    fleetScope(ctx, 'fleetVehicle.view', 'read'),
  );
  res.setHeader('Content-Type', image.mime);
  res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(image.fileName)}"`);
  // Private document: no shared cache may keep a copy.
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(image.buffer);
};

/** The wand in the licence preview: cut the licence out of its photo and stand it upright. */
export const fixVehicleLicenseImage = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  const ctx = authContext(req);
  const result = await fleetVehicleService.fixLicenseImage(
    ctx,
    params.id,
    fleetScope(ctx, 'fleetVehicle.edit', 'write'),
  );
  const open = await openToday([String(result.doc._id)]);
  const body: FleetVehicleLicenseFixDto = {
    outcome: result.outcome,
    notWhole: result.notWhole,
    vehicle: toVehicleDto(result.doc, open.has(String(result.doc._id))),
  };
  ok(res, body);
};

export const deleteVehicleLicenseImage = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  const ctx = authContext(req);
  const doc = await fleetVehicleService.deleteLicenseImage(
    ctx,
    params.id,
    fleetScope(ctx, 'fleetVehicle.edit', 'write'),
  );
  await respondOne(res, doc);
};
