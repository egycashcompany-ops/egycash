// An annex is made on its contract's path; here is all it has of its own (design §9).
import { type Router } from 'express';
import { UpdateMarketingAnnexSchema } from '@ecms/contracts';
import { annexAgreement } from '../shared/agreement-kinds';
import { buildAgreementRouter } from '../shared/agreement.routes';
import { annexDetail } from './annex-view';
import { marketingAnnexService as service } from './annex.service';

export const buildMarketingAnnexesRouter = (): Router =>
  buildAgreementRouter({
    of: annexAgreement,
    updateSchema: UpdateMarketingAnnexSchema,
    update: (id, input, ctx) => service.update(id, input, ctx),
    remove: (id, version, ctx) => service.remove(id, version, ctx),
    detail: annexDetail,
  });
