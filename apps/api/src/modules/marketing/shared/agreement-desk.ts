// Contracts and annexes on management's desk (`platform/approvals/decision-desk.ts`; design §7.1, §12.2
// M2.4), one desk a type. The list says what waits, whose client it is and who submitted it, and no
// price; deciding there is the module's own act.
//
// Both steps are the company's, so level says nothing here: a document is listed once it waits on its
// last step, or on this reader. Whoever stands on a later step may decide early, from the contract's own
// page, which says what that cancels.
import { DecideMarketingAgreementSchema } from '@ecms/contracts';
import {
  DECISION_DESK_SCAN,
  inBatches,
  registerDecisionDesk,
  type WaitingRequest,
} from '../../../platform/approvals';
import { marketingClientService } from '../clients';
import { nameOf } from '../marketing.mappers';
import { type AgreementDoc } from './agreement';
import { decideAgreement } from './agreement-acts';
import { agreementTrail, awaitedApprovers } from './agreement-chain';
import { annexAgreement, contractAgreement, type Agreement } from './agreement-kinds';

const waitingRow = async <D extends AgreementDoc>(
  of: Agreement<D>,
  document: D,
  ctx: Parameters<typeof agreementTrail>[2],
): Promise<WaitingRequest | null> => {
  const trail = await agreementTrail(of.requestType, document, ctx);
  if (trail === null || trail.currentStep === null) return null;
  const isLast = trail.currentStep === trail.steps.length - 1;
  const isReaders = trail.viewerMayDecide && trail.viewerStep === trail.currentStep;
  if (!isLast && !isReaders) return null;

  const contract = await of.contractOf(document);
  const client = (await marketingClientService.byIds([String(contract.clientId)])).get(
    String(contract.clientId),
  );
  const id = String(document._id);
  return {
    id,
    number: of.numberOf(document, contract),
    requesterName: document.submittedByName ?? '',
    departmentName: null,
    branchId: null,
    detail: {
      kind: of.kind === 'contract' ? 'marketingContract' : 'marketingAnnex',
      title: of.titleOf(document),
      clientName: client === undefined ? { ar: '', en: '' } : nameOf(client.name),
    },
    waitingSince: (document.submittedAt ?? document.createdAt).toISOString(),
    path: of.pathOf(id),
    // Stepping in by the override is an act of the document's own page, which says so.
    mayDecide: trail.viewerMayDecide,
    version: document.__v,
  };
};

const registerDesk = <D extends AgreementDoc>(of: Agreement<D>): void => {
  registerDecisionDesk({
    requestType: of.requestType,
    waiting: async (ctx) => {
      const waiting = await of.repository.underApproval(DECISION_DESK_SCAN);
      const rows = await inBatches(waiting, (document) => waitingRow(of, document, ctx));
      return rows.filter((row) => row !== null);
    },
    decide: async (id, input, ctx) => {
      await decideAgreement(of, id, DecideMarketingAgreementSchema.parse(input), ctx);
    },
    waitsOn: async (id) => {
      const document = await of.repository.findById(id);
      return document?.status === 'underApproval'
        ? awaitedApprovers(of.requestType, document)
        : null;
    },
    recordOf: (id) => of.refOf(id),
  });
};

export const registerAgreementDesks = (): void => {
  registerDesk(contractAgreement);
  registerDesk(annexAgreement);
};
