// Who an act on a contract or an annex tells (design §12.2, M2.4), after its commit and best-effort: a
// notice never undoes an act that was recorded. Each carries the document's number, and no price.
//
// The daily sweep's is the exception: telling is all its run does, so it throws, and the scheduler tries
// again.
import { MarketingTemplates } from '@ecms/contracts';
import { logger } from '../../../infrastructure/logging/logger';
import { notificationsService } from '../../../platform/notifications';
import { rbacService } from '../../../platform/rbac';
import { contractRef } from '../contracts/contract-audit';
import { type MarketingContractDoc } from '../contracts/contract.model';
import { type AgreementDoc } from './agreement';
import { awaitedApprovers } from './agreement-chain';
import { type Agreement } from './agreement-kinds';

/** The holders of `marketingContract.sign` for the whole company who can open what they are told of. */
const signers = async (): Promise<string[]> => {
  const [holders, readers] = await Promise.all([
    rbacService.listUserIdsWithPermission('marketingContract.sign', 'organization'),
    rbacService.listUserIdsWithPermission('marketingContract.view', 'organization'),
  ]);
  const able = new Set(readers);
  return holders.filter((id) => able.has(id));
};

const tell = async <D extends AgreementDoc>(
  of: Agreement<D>,
  document: D,
  template: string,
  userIds: readonly string[],
): Promise<void> => {
  if (userIds.length === 0) return;
  await notificationsService.notify({
    template,
    to: { userIds: [...userIds] },
    data: { number: of.numberOf(document, await of.contractOf(document)) },
    entityRef: of.refOf(String(document._id)),
  });
};

const submitter = (document: AgreementDoc): string[] =>
  document.submittedByUserId === null ? [] : [String(document.submittedByUserId)];

const bestEffort = async (send: () => Promise<void>): Promise<void> => {
  try {
    await send();
  } catch (err) {
    logger.warn({ module: 'marketing', err }, 'a notice of a contract was not sent');
  }
};

/** After a submission, and after a decision that left a step waiting. */
export const tellApprovers = <D extends AgreementDoc>(
  of: Agreement<D>,
  document: D,
): Promise<void> =>
  bestEffort(async () =>
    tell(
      of,
      document,
      MarketingTemplates.AwaitingDecision,
      await awaitedApprovers(of.requestType, document),
    ),
  );

export const tellApproved = <D extends AgreementDoc>(
  of: Agreement<D>,
  document: D,
): Promise<void> =>
  bestEffort(async () => {
    await tell(of, document, MarketingTemplates.Approved, submitter(document));
    await tell(of, document, MarketingTemplates.ReadyToSign, await signers());
  });

export const tellRejected = <D extends AgreementDoc>(
  of: Agreement<D>,
  document: D,
): Promise<void> =>
  bestEffort(() => tell(of, document, MarketingTemplates.Rejected, submitter(document)));

/** Once for each end of a term, whatever day the sweep finds it on. */
export const sendTermEnding = async (
  contract: MarketingContractDoc,
  termEndsOn: string,
): Promise<void> => {
  const userIds = await signers();
  if (userIds.length === 0) return;
  const id = String(contract._id);
  await notificationsService.notify(
    {
      template: MarketingTemplates.TermEnding,
      to: { userIds },
      data: { number: contract.code, endsOn: termEndsOn },
      entityRef: contractRef(id),
    },
    { idempotencyKey: [MarketingTemplates.TermEnding, id, termEndsOn].join(':') },
  );
};
