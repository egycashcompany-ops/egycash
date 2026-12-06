// Router for «إعدادات الكارنيه»: authenticate → authorize → validate → controller. Mounted by the HR
// manifest under `/api/v1/hr/id-card`.
//
// Every route asks for the card's print grant (`employee.editPersonal`) — the permission that
// already prints the card. Changing the settings or the signature also needs that grant
// company-wide; the service decides that, because a route guard asks for a key, not its scope.
import {
  Router,
  type NextFunction,
  type Request,
  type RequestHandler,
  type Response,
} from 'express';
import multer from 'multer';
import { SaveIdCardSettingsSchema } from '@ecms/contracts';
import { ValidationError } from '../../../../../shared/errors';
import { asyncHandler, validate } from '../../../../../platform/web';
import { authenticate } from '../../../../../platform/auth';
import { authorize } from '../../../../../platform/rbac';
import {
  getIdCardSettings,
  getIdCardSignature,
  removeIdCardSignature,
  saveIdCardSettings,
  uploadIdCardSignature,
} from './id-card-settings.controller';
import {
  ID_CARD_SIGNATURE_MAX_BYTES,
  ID_CARD_SIGNATURE_SIZE_RULE,
} from './id-card-signature.files';

const PART_RULE = 'send exactly one picture, in a part named "file"';

/**
 * One picture, under the field name `file`, held in memory: it goes straight on to the Files
 * service. The cap is the signature's own, so an oversized body is refused before it is buffered,
 * with the same words the service uses; every other multipart refusal is a malformed request.
 */
const signatureUpload = (): RequestHandler => {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: ID_CARD_SIGNATURE_MAX_BYTES, files: 1 },
  }).single('file');
  return (req: Request, res: Response, next: NextFunction): void => {
    upload(req, res, (error: unknown) => {
      if (error === undefined || error === null) {
        next();
        return;
      }
      if (error instanceof multer.MulterError) {
        next(
          error.code === 'LIMIT_FILE_SIZE'
            ? new ValidationError(
                [{ field: 'file', code: 'TOO_LARGE', message: ID_CARD_SIGNATURE_SIZE_RULE }],
                ID_CARD_SIGNATURE_SIZE_RULE,
              )
            : new ValidationError(
                [{ field: 'file', code: error.code, message: PART_RULE }],
                PART_RULE,
              ),
        );
        return;
      }
      next(error);
    });
  };
};

export const buildIdCardSettingsRouter = (): Router => {
  const router = Router();

  router.get(
    '/settings',
    authenticate,
    authorize('employee.editPersonal'),
    asyncHandler(getIdCardSettings),
  );
  router.put(
    '/settings',
    authenticate,
    authorize('employee.editPersonal'),
    validate({ body: SaveIdCardSettingsSchema }),
    asyncHandler(saveIdCardSettings),
  );
  router.get(
    '/signature',
    authenticate,
    authorize('employee.editPersonal'),
    asyncHandler(getIdCardSignature),
  );
  router.post(
    '/signature',
    authenticate,
    authorize('employee.editPersonal'),
    signatureUpload(),
    asyncHandler(uploadIdCardSignature),
  );
  router.delete(
    '/signature',
    authenticate,
    authorize('employee.editPersonal'),
    asyncHandler(removeIdCardSignature),
  );

  return router;
};
