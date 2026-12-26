// `/gold/signed-papers/<kind>`: the same four routes for every kind of signed paper, each behind
// that kind's own grants, so a report's copy is never one permission away from a receipt's.
import { Router } from 'express';
import { z } from 'zod';
import {
  GOLD_SIGNED_PAPER_KINDS,
  goldSignedPaperRefSchema,
  listGoldSignedPapersQuerySchema,
  objectId,
} from '@ecms/contracts';
import { authenticate } from '../../../platform/auth';
import { authorize } from '../../../platform/rbac';
import { asyncHandler, validate } from '../../../platform/web';
import { PAPER_KINDS } from './paper-kinds';
import {
  fileGoldSignedPaper,
  listGoldSignedPapers,
  readGoldSignedPaper,
  signedPaperUpload,
  withdrawGoldSignedPaper,
} from './signed-paper.controller';

const IdParamSchema = z.object({ id: objectId() }).strict();

export const buildGoldSignedPapersRouter = (): Router => {
  const router = Router();
  for (const kind of GOLD_SIGNED_PAPER_KINDS) {
    const { grants } = PAPER_KINDS[kind];
    router.get(
      `/${kind}`,
      authenticate,
      authorize(grants.view),
      validate({ query: listGoldSignedPapersQuerySchema(kind) }),
      asyncHandler(listGoldSignedPapers(kind)),
    );
    router.post(
      `/${kind}/:ref`,
      authenticate,
      authorize(grants.file),
      validate({ params: z.object({ ref: goldSignedPaperRefSchema(kind) }).strict() }),
      signedPaperUpload(),
      asyncHandler(fileGoldSignedPaper(kind)),
    );
    router.get(
      `/${kind}/:id/file`,
      authenticate,
      authorize(grants.view),
      validate({ params: IdParamSchema }),
      asyncHandler(readGoldSignedPaper(kind)),
    );
    router.delete(
      `/${kind}/:id`,
      authenticate,
      authorize(grants.withdraw),
      validate({ params: IdParamSchema }),
      asyncHandler(withdrawGoldSignedPaper(kind)),
    );
  }
  return router;
};
