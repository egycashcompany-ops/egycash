// What a contract's page and an annex's page read alike (design §8, §9): the signing, the papers, the
// chain with its earlier rounds, and what this reader may do now.
//
// PRICES ARE WITHHELD HERE. A reader who may not see them gets no paper, since the signed copy shows
// them, and no comment of a decision, since one may state an amount.
import {
  MARKETING_ACT_FROM,
  type ApprovalTrailDto,
  type MarketingAgreementAct,
  type MarketingAgreementDto,
} from '@ecms/contracts';
import { toApprovalEntryDto } from '../../../platform/approval-hosts';
import { type AuthContext } from '../../../shared/types';
import { type MarketingContractDoc } from '../contracts/contract.model';
import { marketingPaperKinds } from '../lists';
import { toMarketingAgreementPaperDto } from '../marketing.mappers';
import { lastRegisteredSigningDay } from '../marketing.settings';
import { type AgreementDoc } from './agreement';
import { agreementTrail } from './agreement-chain';
import { type Agreement } from './agreement-kinds';
import { paperScanStates } from './papers';
import { holdsForCompany, seesPrices } from './price-access';

/** The key each act is asked for; a decision is the chain's own answer. */
const KEY_OF: Readonly<Record<Exclude<MarketingAgreementAct, 'decide'>, string>> = {
  edit: 'marketingContract.edit',
  delete: 'marketingContract.delete',
  submit: 'marketingContract.edit',
  withdraw: 'marketingContract.edit',
  reopen: 'marketingContract.edit',
  sign: 'marketingContract.sign',
  register: 'marketingContract.register',
  addAnnex: 'marketingContract.create',
  terminate: 'marketingContract.sign',
};
const CONTRACT_ACTS: readonly MarketingAgreementAct[] = ['addAnnex', 'terminate'];

const actsOf = async <D extends AgreementDoc>(
  of: Agreement<D>,
  document: D,
  contract: MarketingContractDoc,
  trail: ApprovalTrailDto | null,
  ctx: AuthContext,
): Promise<MarketingAgreementAct[]> => {
  const acts = (Object.keys(MARKETING_ACT_FROM) as MarketingAgreementAct[]).filter((act) => {
    if (!MARKETING_ACT_FROM[act].includes(document.status)) return false;
    if (of.kind === 'annex' && CONTRACT_ACTS.includes(act)) return false;
    if (act === 'decide') {
      return trail !== null && (trail.viewerMayDecide || trail.viewerMayOverride);
    }
    if (!holdsForCompany(ctx, KEY_OF[act])) return false;
    if (act === 'withdraw') return String(document.submittedByUserId) === ctx.userId;
    if (act === 'register') return of.kind === 'contract' || contract.registered;
    return true;
  });
  return acts.includes('register') && (await lastRegisteredSigningDay()) === null
    ? acts.filter((act) => act !== 'register')
    : acts;
};

export const agreementView = async <D extends AgreementDoc>(
  of: Agreement<D>,
  document: D,
  contract: MarketingContractDoc,
  ctx: AuthContext,
): Promise<MarketingAgreementDto> => {
  const pricesShown = seesPrices(ctx, document);
  const papers = pricesShown ? document.papers : [];
  const [trail, scanStates, kindNames] = await Promise.all([
    agreementTrail(of.requestType, document, ctx),
    paperScanStates(papers),
    marketingPaperKinds.names(
      papers.flatMap((paper) => (paper.kindId === null ? [] : [String(paper.kindId)])),
    ),
  ]);
  const withoutComment = <T extends { comment: string | null }>(step: T): T =>
    pricesShown ? step : { ...step, comment: null };
  return {
    signedOn: document.signedOn,
    submittedAt: document.submittedAt?.toISOString() ?? null,
    submittedByName: document.submittedByName,
    pricesShown,
    papers: papers.map((paper) => toMarketingAgreementPaperDto(paper, { scanStates, kindNames })),
    trail: trail === null ? null : { ...trail, steps: trail.steps.map(withoutComment) },
    rounds: document.approvalRounds.map(({ round, endedBy, at, steps }) => ({
      round,
      endedBy,
      at: at.toISOString(),
      steps: steps.map((step) => withoutComment(toApprovalEntryDto(step))),
    })),
    acts: await actsOf(of, document, contract, trail, ctx),
  };
};
