// The contracts' routes (design §9): the register, a new contract, a new annex of one, and its ending.
// What a contract and an annex have alike is `shared/agreement.routes.ts`. Every key counts for the
// whole company only.
import { Router, type Request, type Response } from 'express';
import {
  CreateMarketingAnnexSchema,
  CreateMarketingContractSchema,
  ExportMarketingContractsQuerySchema,
  ListMarketingContractsQuerySchema,
  TerminateMarketingContractSchema,
  UpdateMarketingContractSchema,
  type CreateMarketingAnnex,
  type CreateMarketingContract,
  type ExportMarketingContractsQuery,
  type ListMarketingContractsQuery,
  type TerminateMarketingContract,
} from '@ecms/contracts';
import { authContext } from '../../../platform/auth';
import { companyWide } from '../../../platform/rbac';
import { asyncHandler, created, ok, okPage, validate, validated } from '../../../platform/web';
import { annexDetail } from '../annexes/annex-view';
import { marketingAnnexService } from '../annexes/annex.service';
import { terminateContract } from '../shared/agreement-acts';
import { contractAgreement } from '../shared/agreement-kinds';
import { AgreementIdSchema, buildAgreementRouter, type IdParam } from '../shared/agreement.routes';
import { sendContractExport } from './contract-export';
import { contractDetail } from './contract-view';
import { marketingContractService as service } from './contract.service';

export const buildMarketingContractsRouter = (): Router => {
  const router = Router();
  const params = AgreementIdSchema;
  router.get(
    '/',
    ...companyWide('marketingContract.view'),
    validate({ query: ListMarketingContractsQuerySchema }),
    asyncHandler(async (req: Request, res: Response) => {
      const { query } = validated<never, ListMarketingContractsQuery>(req);
      okPage(res, await service.list(query), (row) => row);
    }),
  );
  // Before `/:id`, which would read the word as an id.
  router.get(
    '/export',
    ...companyWide('marketingContract.export'),
    validate({ query: ExportMarketingContractsQuerySchema }),
    asyncHandler(async (req: Request, res: Response) => {
      await sendContractExport(res, validated<never, ExportMarketingContractsQuery>(req).query);
    }),
  );
  router.post(
    '/',
    ...companyWide('marketingContract.create'),
    validate({ body: CreateMarketingContractSchema }),
    asyncHandler(async (req: Request, res: Response) => {
      const { body } = validated<CreateMarketingContract>(req);
      const ctx = authContext(req);
      created(res, await contractDetail(await service.create(body, ctx), ctx));
    }),
  );
  router.post(
    '/:id/annexes',
    ...companyWide('marketingContract.create'),
    validate({ body: CreateMarketingAnnexSchema, params }),
    asyncHandler(async (req: Request, res: Response) => {
      const { body, params: at } = validated<CreateMarketingAnnex, never, IdParam>(req);
      const ctx = authContext(req);
      created(res, await annexDetail(await marketingAnnexService.create(at.id, body, ctx), ctx));
    }),
  );
  router.post(
    '/:id/termination',
    ...companyWide('marketingContract.sign'),
    validate({ body: TerminateMarketingContractSchema, params }),
    asyncHandler(async (req: Request, res: Response) => {
      const { body, params: at } = validated<TerminateMarketingContract, never, IdParam>(req);
      const ctx = authContext(req);
      ok(res, await contractDetail(await terminateContract(at.id, body, ctx), ctx));
    }),
  );
  router.use(
    buildAgreementRouter({
      of: contractAgreement,
      updateSchema: UpdateMarketingContractSchema,
      update: (id, input, ctx) => service.update(id, input, ctx),
      remove: (id, version, ctx) => service.remove(id, version, ctx),
      detail: contractDetail,
    }),
  );
  return router;
};
