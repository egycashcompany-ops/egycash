// The paths a contract and an annex have alike (design §9): the record itself, its papers and its acts.
// An annex has a contract's own paths under `/annexes/:id`, with the same keys. Every answer is the
// whole detail, so the screen that wrote holds the document's new version and what may be done next.
import { Router, type Request, type RequestHandler, type Response } from 'express';
import { z, type ZodType } from 'zod';
import {
  AddMarketingClientPaperSchema,
  DecideMarketingAgreementSchema,
  MARKETING_CONTRACT_PAPER_MAX_MB,
  MarketingAgreementActSchema,
  MarketingAgreementVersionQuerySchema,
  SignMarketingAgreementSchema,
  objectId,
  type AddMarketingClientPaper,
  type DecideMarketingAgreement,
  type MarketingAgreementActBody,
  type MarketingAgreementVersionQuery,
  type SignMarketingAgreement,
} from '@ecms/contracts';
import { APPROVAL_OVERRIDE_KEY } from '../../../platform/approvals';
import { authContext } from '../../../platform/auth';
import { multipartUpload } from '../../../platform/files';
import { companyWide } from '../../../platform/rbac';
import { asyncHandler, created, noContent, ok, validate, validated } from '../../../platform/web';
import { type AuthContext } from '../../../shared/types';
import { type AgreementDoc } from './agreement';
import {
  decideAgreement,
  registerAgreement,
  reopenAgreement,
  signAgreement,
  submitAgreement,
  withdrawAgreement,
} from './agreement-acts';
import { type Agreement } from './agreement-kinds';
import { sendPaper, uploadedPaper } from './paper-http';
import { assertSeesPrices } from './price-access';

export const AgreementIdSchema = z.object({ id: objectId() }).strict();
const PaperParamSchema = z.object({ id: objectId(), paperId: objectId() }).strict();
export type IdParam = { id: string };
type PaperParam = { id: string; paperId: string };

export interface AgreementRoutes<D extends AgreementDoc, Update extends { version: number }, Dto> {
  of: Agreement<D>;
  updateSchema: ZodType<Update>;
  update(id: string, input: Update, ctx: AuthContext): Promise<D>;
  remove(id: string, version: number, ctx: AuthContext): Promise<void>;
  detail(document: D, ctx: AuthContext): Promise<Dto>;
}

export const buildAgreementRouter = <
  D extends AgreementDoc,
  Update extends { version: number },
  Dto,
>({
  of,
  updateSchema,
  update,
  remove,
  detail,
}: AgreementRoutes<D, Update, Dto>): Router => {
  const router = Router();
  const params = AgreementIdSchema;

  /** An act on a version, answered with the document as it stands after it. */
  const act = <Body>(
    run: (id: string, body: Body, ctx: AuthContext, req: Request) => Promise<D>,
    answer: (res: Response, data: Dto) => void = ok,
  ): RequestHandler =>
    asyncHandler(async (req: Request, res: Response) => {
      const { body, params: at } = validated<Body, never, IdParam>(req);
      const ctx = authContext(req);
      answer(res, await detail(await run(at.id, body, ctx, req), ctx));
    });

  router.get(
    '/:id',
    ...companyWide('marketingContract.view'),
    validate({ params }),
    asyncHandler(async (req: Request, res: Response) => {
      const { params: at } = validated<never, never, IdParam>(req);
      ok(res, await detail(await of.repository.getById(at.id), authContext(req)));
    }),
  );
  router.patch(
    '/:id',
    ...companyWide('marketingContract.edit'),
    validate({ body: updateSchema, params }),
    act<Update>((id, body, ctx) => update(id, body, ctx)),
  );
  router.delete(
    '/:id',
    ...companyWide('marketingContract.delete'),
    validate({ params, query: MarketingAgreementVersionQuerySchema }),
    asyncHandler(async (req: Request, res: Response) => {
      const { params: at, query } = validated<never, MarketingAgreementVersionQuery, IdParam>(req);
      await remove(at.id, query.version, authContext(req));
      noContent(res);
    }),
  );

  // ── Papers. The multipart part comes first, so its text fields are the body the schema reads.
  router.post(
    '/:id/papers',
    ...companyWide('marketingContract.edit'),
    multipartUpload(MARKETING_CONTRACT_PAPER_MAX_MB),
    validate({ body: AddMarketingClientPaperSchema, params }),
    act<AddMarketingClientPaper>(
      (id, body, ctx, req) => of.papers.add(ctx, id, body, uploadedPaper(req)),
      created,
    ),
  );
  router.get(
    '/:id/papers/:paperId',
    ...companyWide('marketingContract.view'),
    validate({ params: PaperParamSchema }),
    asyncHandler(async (req: Request, res: Response) => {
      const { params: at } = validated<never, never, PaperParam>(req);
      const ctx = authContext(req);
      assertSeesPrices(ctx, await of.repository.getById(at.id));
      sendPaper(res, await of.papers.read(ctx, at.id, at.paperId));
    }),
  );
  router.delete(
    '/:id/papers/:paperId',
    ...companyWide('marketingContract.edit'),
    validate({ params: PaperParamSchema, query: MarketingAgreementVersionQuerySchema }),
    asyncHandler(async (req: Request, res: Response) => {
      const { params: at, query } = validated<never, MarketingAgreementVersionQuery, PaperParam>(
        req,
      );
      const ctx = authContext(req);
      // One who cannot open a paper does not know which one they would be taking away.
      assertSeesPrices(ctx, await of.repository.getById(at.id));
      ok(res, await detail(await of.papers.remove(ctx, at.id, at.paperId, query.version), ctx));
    }),
  );

  // ── Approval
  router.post(
    '/:id/submission',
    ...companyWide('marketingContract.edit'),
    validate({ body: MarketingAgreementActSchema, params }),
    act<MarketingAgreementActBody>((id, { version }, ctx) => submitAgreement(of, id, version, ctx)),
  );
  router.delete(
    '/:id/submission',
    ...companyWide('marketingContract.edit'),
    validate({ params, query: MarketingAgreementVersionQuerySchema }),
    asyncHandler(async (req: Request, res: Response) => {
      const { params: at, query } = validated<never, MarketingAgreementVersionQuery, IdParam>(req);
      const ctx = authContext(req);
      ok(res, await detail(await withdrawAgreement(of, at.id, query.version, ctx), ctx));
    }),
  );
  router.post(
    '/:id/approval-decisions',
    ...companyWide(
      'marketingContract.approve',
      'marketingContract.approveFinal',
      APPROVAL_OVERRIDE_KEY,
    ),
    validate({ body: DecideMarketingAgreementSchema, params }),
    act<DecideMarketingAgreement>((id, body, ctx) => decideAgreement(of, id, body, ctx)),
  );
  router.post(
    '/:id/reopening',
    ...companyWide('marketingContract.edit'),
    validate({ body: MarketingAgreementActSchema, params }),
    act<MarketingAgreementActBody>((id, { version }, ctx) => reopenAgreement(of, id, version, ctx)),
  );

  // ── Signing and registering: the day and the signed copy, in one request
  router.post(
    '/:id/signing',
    ...companyWide('marketingContract.sign'),
    multipartUpload(MARKETING_CONTRACT_PAPER_MAX_MB),
    validate({ body: SignMarketingAgreementSchema, params }),
    act<SignMarketingAgreement>((id, body, ctx, req) =>
      signAgreement(of, id, body, uploadedPaper(req), ctx),
    ),
  );
  router.post(
    '/:id/registration',
    ...companyWide('marketingContract.register'),
    multipartUpload(MARKETING_CONTRACT_PAPER_MAX_MB),
    validate({ body: SignMarketingAgreementSchema, params }),
    act<SignMarketingAgreement>((id, body, ctx, req) =>
      registerAgreement(of, id, body, uploadedPaper(req), ctx),
    ),
  );
  return router;
};
