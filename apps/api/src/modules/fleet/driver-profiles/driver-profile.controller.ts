// Thin HTTP mapping only (ADR-003). The DTO carries the fleet-owned facts plus the employeeId
// join key; personal data is fetched by the frontend from HR with HR's own permissions.
import { type Request, type Response } from 'express';
import {
  type CreateFleetDriverProfile,
  type ListFleetDriversQuery,
  type UpdateFleetDriverProfile,
} from '@ecms/contracts';
import { created, ok, okPage, validated } from '../../../platform/web';
import { authContext } from '../../../platform/auth';
import { ValidationError } from '../../../shared/errors';
import { toDriverProfileDto } from '../fleet.mappers';
import { fleetReadBranches, fleetWriteBranches } from '../fleet-reach';
import { fleetDriverProfileService } from './driver-profile.service';

type IdParam = { id: string };

/**
 * The registry — every DRIVER, with what Fleet knows about them.
 *
 * A row is a person, not a profile: the roster is the org chart (whoever holds a seat requiring a
 * driving test) and the profile is what Fleet has recorded, which may be nothing yet. Before this
 * the list returned profiles alone, so a company could hire fifty drivers and see none of them —
 * there was no screen that could create a profile.
 *
 * HR's facts about each person are still read by the BROWSER under HR's own permission (FR-11);
 * this hands over the employee id and Fleet's own half, exactly as it did.
 */
export const listDriverProfiles = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, ListFleetDriversQuery>(req);
  // A1 — the reader's drivers only: their HR branch inside `fleetDriver.view`'s reach (the top bar
  // folded in), as «السيارات» lists the reader's cars.
  const reach = fleetReadBranches(authContext(req), 'fleetDriver.view');
  okPage(res, await fleetDriverProfileService.listRoster(query, reach), (row) => ({
    employeeId: row.employeeId,
    profile: row.profile === null ? null : toDriverProfileDto(row.profile),
  }));
};

export const getDriverProfile = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  const reach = fleetReadBranches(authContext(req), 'fleetDriver.view');
  ok(res, toDriverProfileDto(await fleetDriverProfileService.getById(params.id, reach)));
};

export const createDriverProfile = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<CreateFleetDriverProfile>(req);
  const ctx = authContext(req);
  const doc = await fleetDriverProfileService.create(
    body,
    ctx.userId,
    fleetWriteBranches(ctx, 'fleetDriver.manage'),
  );
  created(res, toDriverProfileDto(doc));
};

export const updateDriverProfile = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<UpdateFleetDriverProfile, never, IdParam>(req);
  const ctx = authContext(req);
  const doc = await fleetDriverProfileService.update(
    params.id,
    body,
    ctx.userId,
    fleetWriteBranches(ctx, 'fleetDriver.manage'),
  );
  ok(res, toDriverProfileDto(doc));
};

export const uploadDriverLicenseImage = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  const ctx = authContext(req);
  // Multer put the part on the request; a caller who forgot the field gets a named 400 rather
  // than a crash on `.buffer`. `ValidationError`, not a hand-rolled AppError: a malformed request
  // is a 400 everywhere else in the platform, and 422 is reserved for a well-formed request that
  // breaks a business rule (which is what the file category's mime and size refusals are).
  const uploaded = req.file;
  if (uploaded === undefined) {
    throw new ValidationError([
      { field: 'file', code: 'REQUIRED', message: 'a file part named "file" is required' },
    ]);
  }
  const doc = await fleetDriverProfileService.setLicenseImage(
    ctx,
    params.id,
    {
      originalName: uploaded.originalname,
      mime: uploaded.mimetype,
      size: uploaded.size,
      buffer: uploaded.buffer,
    },
    fleetWriteBranches(ctx, 'fleetDriver.manage'),
  );
  ok(res, toDriverProfileDto(doc));
};

/**
 * The bytes themselves, not a signed URL: the file is GUARDED by fleet's ADR-023 authorizer, and a
 * guarded file's signed URL requires a bearer token that an `<img src>` cannot carry. Streaming
 * through the authenticated endpoint is what lets the registry actually display the image.
 */
export const getDriverLicenseImage = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  const ctx = authContext(req);
  const image = await fleetDriverProfileService.readLicenseImage(
    ctx,
    params.id,
    fleetReadBranches(ctx, 'fleetDriver.view'),
  );
  res.setHeader('Content-Type', image.mime);
  res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(image.fileName)}"`);
  // Private document: no shared cache may keep a copy.
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(image.buffer);
};

export const deleteDriverLicenseImage = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  const ctx = authContext(req);
  const doc = await fleetDriverProfileService.deleteLicenseImage(
    ctx,
    params.id,
    fleetWriteBranches(ctx, 'fleetDriver.manage'),
  );
  ok(res, toDriverProfileDto(doc));
};
