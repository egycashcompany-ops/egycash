// `/executive/follow-ups` — validation, permission, and one service call per route.
import { Router, type Request, type Response } from 'express';
import {
  CreateExecutiveFollowUpSchema,
  ExecutiveIdParamSchema,
  ListExecutiveFollowUpsQuerySchema,
  UpdateExecutiveFollowUpSchema,
  type CreateExecutiveFollowUp,
  type ListExecutiveFollowUpsQuery,
  type UpdateExecutiveFollowUp,
} from '@ecms/contracts';
import { authContext } from '../../../platform/auth';
import { asyncHandler, created, noContent, ok, validate, validated } from '../../../platform/web';
import { companyWide } from '../shared/company-wide';
import { executiveFollowUpService } from './follow-up.service';

type IdParam = { id: string };

const list = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, ListExecutiveFollowUpsQuery>(req);
  const page = await executiveFollowUpService.list(query);
  ok(res, page.items, page.meta);
};

const departments = async (_req: Request, res: Response): Promise<void> => {
  ok(res, await executiveFollowUpService.departmentOptions());
};

const create = async (req: Request, res: Response): Promise<void> => {
  const { body } = validated<CreateExecutiveFollowUp>(req);
  created(res, await executiveFollowUpService.create(body, authContext(req).userId));
};

const update = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<UpdateExecutiveFollowUp, never, IdParam>(req);
  ok(res, await executiveFollowUpService.update(params.id, body, authContext(req).userId));
};

const remove = async (req: Request, res: Response): Promise<void> => {
  const { params } = validated<never, never, IdParam>(req);
  await executiveFollowUpService.remove(params.id, authContext(req).userId);
  noContent(res);
};

export const buildExecutiveFollowUpsRouter = (): Router => {
  const router = Router();
  router.get(
    '/',
    ...companyWide('executiveDiary.view'),
    validate({ query: ListExecutiveFollowUpsQuerySchema }),
    asyncHandler(list),
  );
  // Before `/:id`: a word, not an id.
  router.get('/departments', ...companyWide('executiveDiary.view'), asyncHandler(departments));
  router.post(
    '/',
    ...companyWide('executiveDiary.create'),
    validate({ body: CreateExecutiveFollowUpSchema }),
    asyncHandler(create),
  );
  router.patch(
    '/:id',
    ...companyWide('executiveDiary.edit'),
    validate({ params: ExecutiveIdParamSchema, body: UpdateExecutiveFollowUpSchema }),
    asyncHandler(update),
  );
  router.delete(
    '/:id',
    ...companyWide('executiveDiary.delete'),
    validate({ params: ExecutiveIdParamSchema }),
    asyncHandler(remove),
  );
  return router;
};
