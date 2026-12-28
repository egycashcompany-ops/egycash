// The life of a contract and of an annex (docs/12-planning/marketing-module-design.md §7), written once
// for both: submitted, withdrawn, decided, reopened, signed or registered, and a contract ended early.
//
// Each act is one conditional write on the version its person saw, which every write of the document
// moves, its price table's save included: so of two acts at once one is refused as stale, and nobody
// submits, approves or signs what they did not see.
//
// ACTIVATION is the one act judged against other documents: the contract's other tables, and the
// client's other contracts. Its transaction takes its number first, from one counter, and writing that
// one row makes any two of them wait for each other. A termination can move a last day later, so it
// takes a number too, which nothing keeps.
import {
  MARKETING_ACT_FROM,
  cairoYmd,
  latestMarketingTableOn,
  marketingPeriodsMeet,
  marketingPriceProblems,
  marketingTerminationProblem,
  type DecideMarketingAgreement,
  type MarketingAgreementAct,
  type MarketingRoundEnding,
  type SignMarketingAgreement,
  type TerminateMarketingContract,
} from '@ecms/contracts';
import { Types, type ClientSession } from 'mongoose';
import { approvalService } from '../../../platform/approvals';
import { deciderNameOf, storedEntriesOf } from '../../../platform/approval-hosts';
import { type UploadedBinary } from '../../../platform/files';
import { unitOfWork } from '../../../platform/kernel/unit-of-work';
import { assertCurrentVersion } from '../../../shared/base/master-data';
import {
  BusinessRuleError,
  ForbiddenError,
  NotFoundError,
  StaleDocumentError,
} from '../../../shared/errors';
import { type AuthContext } from '../../../shared/types';
import { marketingAnnexRepository } from '../annexes/annex.repository';
import { contractDatesOf, type MarketingContractDoc } from '../contracts/contract.model';
import { marketingContractRepository } from '../contracts/contract.repository';
import { lastRegisteredSigningDay } from '../marketing.settings';
import { contractTables, isOutdated, tableOf } from '../price-tables/contract-tables';
import { wirePrices } from '../price-tables/price-table.mapping';
import { marketingPriceTableRepository } from '../price-tables/price-table.repository';
import { pricedServiceIds } from '../price-tables/priced-services';
import { type AgreementDoc } from './agreement';
import { auditAgreement } from './agreement-audit';
import { barredReason, chainForSubmission, subjectOf } from './agreement-chain';
import { contractAgreement, type Agreement } from './agreement-kinds';
import { tellApproved, tellApprovers, tellRejected } from './agreement-notices';
import { ensureCounter, nextNumber } from './counter';
import {
  datesRefusal,
  decisionRefusal,
  periodTakenRefusal,
  priceTableRefusal,
  registrationClosedRefusal,
  tableOutdatedRefusal,
  transitionRefusal,
} from './refusals';

export const assertActFrom = (act: MarketingAgreementAct, document: AgreementDoc): void => {
  if (!MARKETING_ACT_FROM[act].includes(document.status)) throw transitionRefusal(document.status);
};

/** The document an act starts on: as its person saw it, and in a state the act leaves. */
const readFor = async <D extends AgreementDoc>(
  of: Agreement<D>,
  act: MarketingAgreementAct,
  id: string,
  version: number,
): Promise<D> => {
  const document = await of.repository.getById(id);
  // The state first: a newer copy of a document in the wrong one would not help.
  assertActFrom(act, document);
  assertCurrentVersion(document, version);
  return document;
};

const auditStatus = <D extends AgreementDoc>(
  of: Agreement<D>,
  before: D,
  after: D,
  more: { field: string; new: unknown }[] = [],
): Promise<void> =>
  auditAgreement(of.refOf(String(after._id)), 'statusChange', [
    { field: 'status', old: before.status, new: after.status },
    ...more.map((change) => ({ ...change, old: null })),
  ]);

// ── What a document is refused for, whichever way it goes forward ───────────

/** §5.7's refusals, and §5.6's of an annex's days, before it is put to anybody. */
const assertReady = async <D extends AgreementDoc>(
  of: Agreement<D>,
  document: D,
): Promise<void> => {
  const contract = await of.contractOf(document);
  const wrong = of.dateProblem(document, contract);
  if (wrong !== null) throw datesRefusal(wrong);

  const all = await contractTables(contract);
  const annexId = of.annexIdOf(document);
  const table = await marketingPriceTableRepository.ofDocument(contract._id, annexId);
  if (table === null) return; // an annex that changes no price
  const problems = marketingPriceProblems(wirePrices(table), await pricedServiceIds(contract));
  if (problems.length > 0) throw priceTableRefusal(problems);
  const dated = tableOf(all, annexId);
  if (dated !== null && isOutdated(all, dated)) throw tableOutdatedRefusal();
};

// ── Approval ────────────────────────────────────────────────────────────────

export const submitAgreement = async <D extends AgreementDoc>(
  of: Agreement<D>,
  id: string,
  version: number,
  ctx: AuthContext,
): Promise<D> => {
  const before = await readFor(of, 'submit', id, version);
  await assertReady(of, before);
  const pin = await chainForSubmission(of.requestType, ctx.userId);
  await of.repository.ensureCollection();
  const after = await of.repository.updateById(
    id,
    {
      status: 'underApproval',
      ...pin,
      approvalSteps: [],
      submittedByUserId: new Types.ObjectId(ctx.userId),
      submittedByName: deciderNameOf(ctx),
      submittedAt: new Date(),
    } as Parameters<typeof of.repository.updateById>[1],
    { by: ctx.userId, version },
  );
  await auditStatus(of, before, after);
  await tellApprovers(of, after);
  return after;
};

/** The round filed with the way it ended, and the document a draft its submitter may correct. */
const endRound = async <D extends AgreementDoc>(
  of: Agreement<D>,
  before: D,
  endedBy: MarketingRoundEnding,
  steps: D['approvalSteps'],
  ctx: AuthContext,
): Promise<D> => {
  await of.repository.ensureCollection();
  const after = await of.repository.endRound(
    String(before._id),
    { version: before.__v, entries: before.approvalSteps.length },
    {
      set: { status: 'draft', approvalWorkflowId: null, approvalChainShape: [] },
      round: { round: before.approvalRounds.length + 1, endedBy, at: new Date(), steps },
    },
    ctx.userId,
  );
  if (after === null) throw new StaleDocumentError();
  return after;
};

export const withdrawAgreement = async <D extends AgreementDoc>(
  of: Agreement<D>,
  id: string,
  version: number,
  ctx: AuthContext,
): Promise<D> => {
  const before = await readFor(of, 'withdraw', id, version);
  if (String(before.submittedByUserId) !== ctx.userId) {
    throw new ForbiddenError('withdrawn by whoever submitted it alone');
  }
  const after = await endRound(of, before, 'withdrawn', before.approvalSteps, ctx);
  await auditStatus(of, before, after, [{ field: 'endedBy', new: 'withdrawn' }]);
  return after;
};

/** An approved document changed before it is signed: its approval is void. */
export const reopenAgreement = async <D extends AgreementDoc>(
  of: Agreement<D>,
  id: string,
  version: number,
  ctx: AuthContext,
): Promise<D> => {
  const before = await readFor(of, 'reopen', id, version);
  const after = await endRound(of, before, 'reopened', before.approvalSteps, ctx);
  await auditStatus(of, before, after, [{ field: 'endedBy', new: 'reopened' }]);
  return after;
};

/** The engine's refusals in the module's words; it has no codes of its own, only these keys. */
const decisionOf = async <D extends AgreementDoc>(
  of: Agreement<D>,
  document: D,
  input: DecideMarketingAgreement,
  ctx: AuthContext,
): ReturnType<typeof approvalService.decide> => {
  try {
    return await approvalService.decide(subjectOf(of.requestType, document), ctx, {
      decision: input.decision,
      comment: input.comment,
    });
  } catch (error) {
    if (error instanceof BusinessRuleError) {
      if (error.message === 'approvals.notYourStep') throw decisionRefusal('notYourStep');
      if (/^approvals\.(alreadyDecided|nothingToDecide)$/u.test(error.message)) {
        throw transitionRefusal(document.status);
      }
    }
    throw error;
  }
};

export const decideAgreement = async <D extends AgreementDoc>(
  of: Agreement<D>,
  id: string,
  input: DecideMarketingAgreement,
  ctx: AuthContext,
): Promise<D> => {
  const before = await readFor(of, 'decide', id, input.version);
  const barred = barredReason(before, ctx.userId);
  if (barred !== null) throw decisionRefusal(barred);
  const decision = await decisionOf(of, before, input, ctx);
  const entries = storedEntriesOf(before, decision, deciderNameOf(ctx));

  let after: D | null;
  if (decision.status === 'rejected') {
    after = await endRound(of, before, 'rejected', [...before.approvalSteps, ...entries], ctx);
  } else {
    await of.repository.ensureCollection();
    after = await of.repository.appendDecision(
      id,
      { version: input.version, entries: before.approvalSteps.length },
      { set: decision.status === 'approved' ? { status: 'approved' } : {}, entries },
      ctx.userId,
    );
    if (after === null) throw new StaleDocumentError();
  }

  await auditAgreement(of.refOf(id), 'approvalDecision', [
    ...decision.auditChanges,
    ...(after.status === before.status
      ? []
      : [{ field: 'status', old: before.status, new: after.status }]),
  ]);
  if (after.status === 'approved') await tellApproved(of, after);
  else if (after.status === 'draft') await tellRejected(of, after);
  else await tellApprovers(of, after);
  return after;
};

// ── Activation (§5.7, §7.1, §7.2) ───────────────────────────────────────────

const ACTIVATION_COUNTER = 'marketing.activation';

/** Raised to the highest number any document became active in: at every boot, and before each. */
export const ensureActivationCounter = async (): Promise<void> => {
  const highest = await Promise.all([
    marketingContractRepository.highestActivationNo(),
    marketingAnnexRepository.highestActivationNo(),
  ]);
  await ensureCounter(ACTIVATION_COUNTER, Math.max(...highest));
};

/** 409: another contract of the client covers one of the services on a day this one covers. */
const assertDaysFree = async (
  contract: MarketingContractDoc,
  session: ClientSession,
): Promise<void> => {
  const dates = contractDatesOf(contract);
  const others = await marketingContractRepository.inForceBeside(contract, session);
  const taken = others.find((other) => marketingPeriodsMeet(dates, contractDatesOf(other)));
  if (taken !== undefined) throw periodTakenRefusal(taken.code);
};

const signingDayRefusal = (signedOn: string) =>
  signedOn > cairoYmd(new Date()) ? datesRefusal({ field: 'signedOn', problem: 'inFuture' }) : null;

const activate = async <D extends AgreementDoc>(
  of: Agreement<D>,
  before: D,
  signing: { signedOn: string; registered: boolean },
  signedCopy: UploadedBinary,
  ctx: AuthContext,
): Promise<D> => {
  const id = String(before._id);
  await of.repository.ensureCollection();
  await ensureActivationCounter();
  // Uploaded before the transaction, and withdrawn if it refuses.
  const after = await of.papers.withUpload(
    ctx,
    before,
    signedCopy.originalName,
    signedCopy,
    (file) =>
      unitOfWork(async (session) => {
        const activationNo = await nextNumber(ACTIVATION_COUNTER, session);
        const all = await contractTables(await of.contractOf(before, session), session);
        // Its contract may have been ended since this annex was approved.
        const wrong = of.dateProblem(before, all.contract);
        if (wrong !== null) throw datesRefusal(wrong);
        const table = tableOf(all, of.annexIdOf(before));
        if (table !== null && isOutdated(all, table)) throw tableOutdatedRefusal();

        const active = await of.repository.activate(
          id,
          before.__v,
          {
            set: { status: 'active', activationNo, ...signing },
            paper: { ...file, kindId: null, label: signedCopy.originalName, isSignedCopy: true },
          },
          ctx.userId,
          session,
        );
        if (active === null) throw new StaleDocumentError();

        const contract = await contractAsItStands(all.contract, ctx.userId, session);
        await assertDaysFree(contract, session);
        return active;
      }),
  );
  await auditStatus(of, before, after, [
    { field: 'signedOn', new: signing.signedOn },
    { field: 'registered', new: signing.registered },
  ]);
  return after;
};

/**
 * The contract with the end its annexes give now: of the active ones that state an end, the
 * latest-dated decides, and of two of one date the one activated last (§5.6), as for tables.
 */
const contractAsItStands = async (
  contract: MarketingContractDoc,
  by: string,
  session: ClientSession,
): Promise<MarketingContractDoc> => {
  const annexes = await marketingAnnexRepository.ofContract(contract._id, session);
  const stating = annexes.filter((annex) => annex.newEndsOn !== null);
  const annexEndsOn = latestMarketingTableOn(stating, '9999-12-31')?.newEndsOn ?? null;
  if (annexEndsOn === contract.annexEndsOn) return contract;
  const after = await marketingContractRepository.setAnnexEnd(
    String(contract._id),
    annexEndsOn,
    by,
    session,
  );
  if (after === null) throw new NotFoundError();
  return after;
};

export const signAgreement = async <D extends AgreementDoc>(
  of: Agreement<D>,
  id: string,
  input: SignMarketingAgreement,
  signedCopy: UploadedBinary,
  ctx: AuthContext,
): Promise<D> => {
  const before = await readFor(of, 'sign', id, input.version);
  const refusal = signingDayRefusal(input.signedOn);
  if (refusal !== null) throw refusal;
  return activate(of, before, { signedOn: input.signedOn, registered: false }, signedCopy, ctx);
};

/** §7.2: signed before the system, so straight from a draft, refused for all but the chain. */
export const registerAgreement = async <D extends AgreementDoc>(
  of: Agreement<D>,
  id: string,
  input: SignMarketingAgreement,
  signedCopy: UploadedBinary,
  ctx: AuthContext,
): Promise<D> => {
  const before = await readFor(of, 'register', id, input.version);
  const contract = await of.contractOf(before);
  if (of.kind === 'annex' && !contract.registered) {
    throw registrationClosedRefusal('contractNotRegistered');
  }
  const lastDay = await lastRegisteredSigningDay();
  if (lastDay === null) throw registrationClosedRefusal('closed');
  if (input.signedOn > lastDay) throw registrationClosedRefusal('afterLastDay');
  const refusal = signingDayRefusal(input.signedOn);
  if (refusal !== null) throw refusal;
  await assertReady(of, before);
  return activate(of, before, { signedOn: input.signedOn, registered: true }, signedCopy, ctx);
};

// ── A contract ended early ──────────────────────────────────────────────────

export const terminateContract = async (
  id: string,
  input: TerminateMarketingContract,
  ctx: AuthContext,
): Promise<MarketingContractDoc> => {
  const before = await readFor(contractAgreement, 'terminate', id, input.version);
  const wrong = marketingTerminationProblem(input.terminatedOn, contractDatesOf(before));
  if (wrong !== null) throw datesRefusal(wrong);
  await marketingContractRepository.ensureCollection();
  await ensureActivationCounter();
  const after = await unitOfWork(async (session) => {
    await nextNumber(ACTIVATION_COUNTER, session);
    const ended = await marketingContractRepository.updateById(
      id,
      {
        status: 'terminated',
        terminatedOn: input.terminatedOn,
        terminationReason: input.reason,
      },
      { by: ctx.userId, version: input.version, session },
    );
    await assertDaysFree(ended, session);
    return ended;
  });
  await auditAgreement(contractAgreement.refOf(id), 'statusChange', [
    { field: 'status', old: before.status, new: after.status },
    { field: 'terminatedOn', old: before.terminatedOn, new: after.terminatedOn },
    { field: 'terminationReason', old: before.terminationReason, new: after.terminationReason },
  ]);
  return after;
};
