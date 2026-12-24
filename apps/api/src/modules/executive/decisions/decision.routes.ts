// `/executive/decisions` — validation, permission, and one service call per route.
//
// `POST …/decide` is gated by `executiveDecision.view` alone: the key opens the page, and deciding
// takes the request's own approval grant, which its own module checks.
import { Router, type Request, type Response } from 'express';
import {
  CreateExecutiveDecisionNoteSchema,
  DecideExecutiveDecisionSchema,
  ExecutiveDecisionParamSchema,
  ListExecutiveDecisionsQuerySchema,
  type CreateExecutiveDecisionNote,
  type DecideExecutiveDecision,
  type ExecutiveDecisionParam,
  type ListExecutiveDecisionsQuery,
} from '@ecms/contracts';
import { authContext } from '../../../platform/auth';
import { asyncHandler, created, noContent, ok, validate, validated } from '../../../platform/web';
import { companyWide } from '../shared/company-wide';
import { executiveDecisionService } from './decision.service';

const list = async (req: Request, res: Response): Promise<void> => {
  const { query } = validated<never, ListExecutiveDecisionsQuery>(req);
  const { items, meta, unavailable } = await executiveDecisionService.list(query, authContext(req));
  ok(res, items, { ...meta, unavailable });
};

const decide = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<DecideExecutiveDecision, never, ExecutiveDecisionParam>(req);
  await executiveDecisionService.decide(params, body, authContext(req));
  noContent(res);
};

const addNote = async (req: Request, res: Response): Promise<void> => {
  const { body, params } = validated<CreateExecutiveDecisionNote, never, ExecutiveDecisionParam>(
    req,
  );
  created(res, await executiveDecisionService.addNote(params, body, authContext(req)));
};

export const buildExecutiveDecisionsRouter = (): Router => {
  const router = Router();
  router.get(
    '/',
    ...companyWide('executiveDecision.view'),
    validate({ query: ListExecutiveDecisionsQuerySchema }),
    asyncHandler(list),
  );
  router.post(
    '/:requestType/:id/decide',
    ...companyWide('executiveDecision.view'),
    validate({ params: ExecutiveDecisionParamSchema, body: DecideExecutiveDecisionSchema }),
    asyncHandler(decide),
  );
  router.post(
    '/:requestType/:id/notes',
    ...companyWide('executiveDecision.note'),
    validate({ params: ExecutiveDecisionParamSchema, body: CreateExecutiveDecisionNoteSchema }),
    asyncHandler(addNote),
  );
  return router;
};
