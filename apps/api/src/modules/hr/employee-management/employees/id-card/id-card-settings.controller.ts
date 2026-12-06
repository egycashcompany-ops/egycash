// Thin HTTP mapping only (ADR-003) for «إعدادات الكارنيه» — see `id-card-settings.service.ts`.
import { type Request, type Response } from 'express';
import { type SaveIdCardSettings } from '@ecms/contracts';
import { ok, validated } from '../../../../../platform/web';
import { authContext } from '../../../../../platform/auth';
import { ValidationError } from '../../../../../shared/errors';
import { idCardSettingsService } from './id-card-settings.service';

export const getIdCardSettings = async (req: Request, res: Response): Promise<void> => {
  ok(res, await idCardSettingsService.get(authContext(req)));
};

export const saveIdCardSettings = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<SaveIdCardSettings>(req);
  ok(res, await idCardSettingsService.save(authContext(req), body));
};

/**
 * The signature's picture, never cached by the browser or a proxy: it is read by a session that may
 * print the card, to draw the card, and nothing else should keep a copy of it.
 */
export const getIdCardSignature = async (req: Request, res: Response): Promise<void> => {
  const picture = await idCardSettingsService.readSignature(authContext(req));
  res.setHeader('Content-Type', picture.mime);
  res.setHeader('Content-Disposition', 'inline; filename="id-card-signature"');
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(picture.buffer);
};

export const uploadIdCardSignature = async (req: Request, res: Response): Promise<void> => {
  // A request without the part gets a named 400 rather than a crash on `.buffer`.
  const uploaded = req.file;
  if (uploaded === undefined) {
    const message = 'a signature picture is required, in a part named "file"';
    throw new ValidationError([{ field: 'file', code: 'REQUIRED', message }], message);
  }
  ok(
    res,
    await idCardSettingsService.setSignature(authContext(req), {
      originalName: uploaded.originalname,
      mime: uploaded.mimetype,
      size: uploaded.size,
      buffer: uploaded.buffer,
    }),
  );
};

export const removeIdCardSignature = async (req: Request, res: Response): Promise<void> => {
  ok(res, await idCardSettingsService.removeSignature(authContext(req)));
};
