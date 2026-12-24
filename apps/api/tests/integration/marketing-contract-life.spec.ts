// The life of Marketing's contracts and annexes, over real HTTP, real RBAC, the real approval engine and
// a real database (docs/12-planning/marketing-module-design.md §7, §12.2 M2.4 and M2.5): submitted,
// decided, reopened, signed or registered, ended early, renewed, and told of before their terms end.
//
// What a mocked spec cannot see: two contracts of one client signed at one moment, and a decision
// against a withdrawal, where only the database can let one through; the order documents become active
// in deciding between two of one date; and a signed copy leaving no file behind when its write failed.
import { type Types } from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  MARKETING_ACT_FROM,
  MARKETING_AGREEMENT_STATUSES,
  MARKETING_APPROVAL_TYPES,
  MarketingSettingKeys,
  MarketingTemplates,
  addDaysYmd,
  type ExecutiveDecisionDto,
  type MarketingAgreementAct,
  type MarketingAgreementStatus,
  type MarketingAnnexDetailDto,
  type MarketingContractDetailDto,
  type MarketingPriceTableDto,
} from '@ecms/contracts';
import { MarketingContractModel } from '../../src/modules/marketing/contracts/contract.model';
import { sweepContractsEnding } from '../../src/modules/marketing/contracts/contract-sweep';
import { decisionDesks } from '../../src/platform/approvals';
import { ApprovalWorkflowModel } from '../../src/platform/approvals/workflow.model';
import { FileModel } from '../../src/platform/files/file.model';
import { NotificationModel } from '../../src/platform/notifications/notification.model';
import {
  TODAY,
  bootContractsWorld,
  data,
  done,
  errorOf,
  inDays,
  refused,
  type Api,
  type ContractsWorld,
} from './helpers/marketing-contracts-world';

let world: ContractsWorld;
let specialist: Api;
let manager: Api;
let director: Api;

const told = async (templateKey: string, entityId: string): Promise<string[]> =>
  (
    await NotificationModel.find({ templateKey, 'entityRef.entityId': entityId })
      .lean<{ recipientUserId: Types.ObjectId }[]>()
      .exec()
  ).map((row) => String(row.recipientUserId));

const filesOf = (entityId: string): Promise<number> =>
  FileModel.countDocuments({ 'entityRef.entityId': entityId, isDeleted: false });

beforeAll(async () => {
  world = await bootContractsWorld('life');
  ({ specialist, manager, director } = world.people);
}, 240_000);

afterAll(async () => {
  await world.stop();
});

describe('approval', () => {
  it('goes through its two steps, each telling the next, and is then signed', async () => {
    const waiting = await world.submitted(await world.pricedDraft());
    expect(waiting).toMatchObject({ status: 'underApproval', acts: ['withdraw'] });
    expect(waiting.trail?.steps.map(({ outcome }) => outcome)).toEqual(['pending', 'pending']);
    expect(await told(MarketingTemplates.AwaitingDecision, waiting.id)).toEqual([manager.userId]);

    const half = await world.decided(manager, waiting, { comment: 'راجعته' });
    expect(half).toMatchObject({ status: 'underApproval' });
    expect(half.trail?.currentStep).toBe(1);
    expect(half.trail?.steps[0]).toMatchObject({ outcome: 'approved', comment: 'راجعته' });
    expect(await told(MarketingTemplates.AwaitingDecision, waiting.id)).toEqual([
      manager.userId,
      director.userId,
    ]);

    const ready = await world.decided(director, half);
    expect(ready.status).toBe('approved');
    expect(await told(MarketingTemplates.Approved, ready.id)).toEqual([specialist.userId]);
    expect(await told(MarketingTemplates.ReadyToSign, ready.id)).toEqual([manager.userId]);

    refused(
      await manager.signed(`/contracts/${ready.id}`, ready.version, inDays(1)),
      422,
      'MARKETING_DATES_INVALID',
      { field: 'signedOn', code: 'inFuture' },
    );
    const active = done<MarketingContractDetailDto>(
      await manager.signed(`/contracts/${ready.id}`, ready.version, inDays(-3)),
    );
    expect(active).toMatchObject({ status: 'active', signedOn: inDays(-3), registered: false });
    expect(active.tables[0]).toMatchObject({ inForceToday: true });
    expect(active.papers).toHaveLength(1);
    const [copy] = active.papers;
    expect(copy).toMatchObject({ isSignedCopy: true, kindId: null });
    refused(
      await specialist.delete(
        `/contracts/${active.id}/papers/${copy?.paperId ?? ''}?version=${String(active.version)}`,
      ),
      422,
      'MARKETING_INVALID_TRANSITION',
    );
  });

  it('is refused while the prices have a problem, naming the row', async () => {
    const empty = await world.draft();
    refused(
      await specialist.post(`/contracts/${empty.id}/submission`, { version: empty.version }),
      422,
      'MARKETING_PRICE_TABLE_INVALID',
      { code: 'serviceUnpriced', message: world.cash },
    );
    const [row] = world.prices().rows;
    const twice = await world.pricedDraft(
      {},
      {
        ...world.prices(),
        rows: [row, { ...row, key: 'again', route: null }].flatMap((r) => r ?? []) as never,
      },
    );
    refused(
      await specialist.post(`/contracts/${twice.id}/submission`, { version: twice.version }),
      422,
      'MARKETING_PRICE_TABLE_INVALID',
      { code: 'linesMeet', field: 'row,thousand,again,thousand' },
    );
    // A service that takes no rows yet needs none.
    const other = await world.draft({ serviceIds: [await world.service('gold')] });
    expect((await world.submitted(other)).status).toBe('underApproval');
  });

  it('needs a chain, somebody on every step, and somebody beside the submitter on the first', async () => {
    const made = await world.pricedDraft();
    const submit = (by: Api) =>
      by.post(`/contracts/${made.id}/submission`, { version: made.version });
    const chain = { requestType: MARKETING_APPROVAL_TYPES.contract };
    const withSteps = async (keys: string[], run: () => Promise<void>): Promise<void> => {
      const before = await ApprovalWorkflowModel.findOne(chain).orFail().lean().exec();
      await ApprovalWorkflowModel.updateOne(chain, {
        steps: keys.map((permissionKey) => ({ permissionKey, level: 'organization', label: null })),
      });
      try {
        await run();
      } finally {
        await ApprovalWorkflowModel.updateOne(chain, { steps: before.steps });
      }
    };

    await ApprovalWorkflowModel.updateOne(chain, { isActive: false });
    refused(await submit(specialist), 422, 'MARKETING_APPROVAL_CHAIN_MISSING', {
      field: 'chain',
      code: 'noChain',
    });
    await ApprovalWorkflowModel.updateOne(chain, { isActive: true });
    await withSteps(['marketingContract.approve', 'marketingContract.register'], async () => {
      refused(await submit(specialist), 422, 'MARKETING_APPROVAL_CHAIN_MISSING', {
        field: '1',
        code: 'emptyStep',
      });
    });
    // The manager alone holds the first step's key, so what they submit has nobody to go to.
    refused(await submit(manager), 422, 'MARKETING_APPROVAL_CHAIN_MISSING', {
      field: '0',
      code: 'onlySubmitter',
    });
  });

  it('is never decided by its submitter, nor twice by one person, in another’s place too', async () => {
    const both = await world.holder('both', {
      keys: [
        'marketingContract.view',
        'marketingContract.edit',
        'marketingContract.approve',
        'marketingContract.approveFinal',
        'marketingPrice.view',
        'approval.override',
      ],
    });
    const made = await world.pricedDraft();
    const decision = (by: Api, version: number) =>
      by.post(`/contracts/${made.id}/approval-decisions`, { decision: 'approved', version });
    const waiting = done<MarketingContractDetailDto>(
      await both.post(`/contracts/${made.id}/submission`, { version: made.version }),
    );
    expect(waiting.acts).toEqual(['withdraw']);
    refused(await decision(both, waiting.version), 422, 'MARKETING_APPROVAL_REFUSED', {
      code: 'ownSubmission',
    });

    const second = await world.submitted(await world.pricedDraft());
    const half = await world.decided(both, second);
    // Both keys are theirs and one step is: a contract is approved by two people.
    expect(half).toMatchObject({ status: 'underApproval', acts: [] });
    refused(
      await both.post(`/contracts/${second.id}/approval-decisions`, {
        decision: 'approved',
        version: half.version,
      }),
      422,
      'MARKETING_APPROVAL_REFUSED',
      { code: 'decidedAnotherStep' },
    );

    const third = await world.submitted(await world.pricedDraft());
    const first = await world.decided(manager, third);
    refused(
      await manager.post(`/contracts/${third.id}/approval-decisions`, {
        decision: 'approved',
        version: first.version,
      }),
      422,
      'MARKETING_APPROVAL_REFUSED',
      { code: 'decidedAnotherStep' },
    );
    expect((await world.contractOf(third.id, manager)).acts).not.toContain('decide');
  });

  it('may be given early by the last step, or in an approver’s place, and says so', async () => {
    const early = await world.submitted(await world.pricedDraft());
    const seen = await world.contractOf(early.id, director);
    expect(seen).toMatchObject({ pricesShown: true, acts: ['decide'] });
    expect(seen.trail).toMatchObject({ viewerStep: 1, viewerCovers: [0] });
    const settled = await world.decided(director, early);
    expect(settled.status).toBe('approved');
    expect(settled.trail?.steps.map(({ outcome }) => outcome)).toEqual(['covered', 'approved']);

    const standIn = await world.holder('stand-in', {
      keys: ['marketingContract.view', 'approval.override'],
    });
    const waiting = await world.submitted(await world.pricedDraft());
    const half = await world.decided(standIn, waiting);
    expect(half.trail?.steps[0]).toMatchObject({
      outcome: 'approved',
      overriddenWith: 'approval.override',
    });
    expect(half.acts).toEqual([]);
  });

  it('refused, says why and gives the draft back with its round kept', async () => {
    const waiting = await world.submitted(await world.pricedDraft());
    const path = `/contracts/${waiting.id}/approval-decisions`;
    refused(
      await manager.post(path, { decision: 'rejected', version: waiting.version }),
      400,
      'VALIDATION_FAILED',
    );
    const back = await world.decided(manager, waiting, {
      decision: 'rejected',
      comment: 'السعر 7313 قليل',
    });
    expect(back).toMatchObject({ status: 'draft', trail: null });
    expect(back.rounds).toHaveLength(1);
    expect(back.rounds[0]).toMatchObject({ round: 1, endedBy: 'rejected' });
    expect(back.rounds[0]?.steps[0]).toMatchObject({ comment: 'السعر 7313 قليل' });
    expect(await told(MarketingTemplates.Rejected, back.id)).toEqual([specialist.userId]);

    // Its approvers go on seeing what was put to them; a draft that never was, they do not.
    expect((await world.contractOf(back.id, director)).pricesShown).toBe(true);
    done(await director.get(`/price-tables/${back.tables[0]?.id ?? ''}`));
    const never = await world.pricedDraft();
    expect((await world.contractOf(never.id, director)).pricesShown).toBe(false);
    refused(await director.get(`/price-tables/${never.tables[0]?.id ?? ''}`), 403, 'FORBIDDEN');

    // A comment may state an amount, so it is withheld with the prices.
    const blind = await world.holder('comment-blind', { keys: ['marketingContract.view'] });
    const read = await blind.get(`/contracts/${back.id}`);
    expect(read.text).not.toContain('7313');
    expect(data<MarketingContractDetailDto>(read).rounds[0]?.steps[0]).toMatchObject({
      outcome: 'rejected',
      comment: null,
    });

    const again = await world.submitted(back);
    expect(again.trail?.steps[0]).toMatchObject({ outcome: 'pending' });
  });

  it('lets one of a decision and a withdrawal through', async () => {
    const waiting = await world.submitted(await world.pricedDraft());
    refused(
      await manager.delete(
        `/contracts/${waiting.id}/submission?version=${String(waiting.version)}`,
      ),
      403,
      'FORBIDDEN',
    );
    const [decision, withdrawal] = await Promise.all([
      manager.post(`/contracts/${waiting.id}/approval-decisions`, {
        decision: 'approved',
        version: waiting.version,
      }),
      specialist.delete(`/contracts/${waiting.id}/submission?version=${String(waiting.version)}`),
    ]);
    const statuses = [decision.status, withdrawal.status];
    expect(statuses.filter((status) => status === 200)).toHaveLength(1);
    expect((await world.contractOf(waiting.id)).status).toBe(
      withdrawal.status === 200 ? 'draft' : 'underApproval',
    );
  });

  it('is void once an approved document is opened again', async () => {
    const ready = await world.approved(await world.pricedDraft());
    const open = done<MarketingContractDetailDto>(
      await specialist.post(`/contracts/${ready.id}/reopening`, { version: ready.version }),
    );
    expect(open).toMatchObject({ status: 'draft', trail: null });
    expect(open.rounds[0]).toMatchObject({ endedBy: 'reopened' });
    expect(open.rounds[0]?.steps).toHaveLength(2);
  });
});

describe('every act', () => {
  it('starts only from the states it leaves', async () => {
    // Every key there is, so that nothing but the state refuses.
    const every = await world.holder(
      'every',
      {
        keys: ['view', 'create', 'edit', 'delete', 'approve', 'sign', 'register'].map(
          (verb) => `marketingContract.${verb}`,
        ),
      },
      { keys: ['marketingPrice.view'] },
    );
    const draft = await world.pricedDraft();
    const waiting = await world.submitted(await world.pricedDraft());
    const ready = await world.approved(await world.pricedDraft());
    const active = await world.active(await world.pricedDraft());
    const ending = await world.active(await world.pricedDraft());
    const ended = done<MarketingContractDetailDto>(
      await manager.post(`/contracts/${ending.id}/termination`, {
        terminatedOn: TODAY,
        reason: 'اتفاق الطرفين',
        version: ending.version,
      }),
    );
    const inState: Record<MarketingAgreementStatus, MarketingContractDetailDto> = {
      draft,
      underApproval: waiting,
      approved: ready,
      active,
      terminated: ended,
    };
    const act: Record<
      MarketingAgreementAct,
      (path: string, version: number) => ReturnType<Api['get']>
    > = {
      edit: (path, version) => every.patch(path, { title: 'عنوان', version }),
      delete: (path, version) => every.delete(`${path}?version=${String(version)}`),
      submit: (path, version) => every.post(`${path}/submission`, { version }),
      withdraw: (path, version) => every.delete(`${path}/submission?version=${String(version)}`),
      decide: (path, version) =>
        every.post(`${path}/approval-decisions`, { decision: 'approved', version }),
      reopen: (path, version) => every.post(`${path}/reopening`, { version }),
      sign: (path, version) => every.signed(path, version, TODAY),
      register: (path, version) => every.signed(path, version, TODAY, 'registration'),
      terminate: (path, version) =>
        every.post(`${path}/termination`, { terminatedOn: TODAY, reason: 'سبب', version }),
      addAnnex: (path) =>
        every.post(`${path}/annexes`, {
          kind: 'amendment',
          subject: 'تعديل',
          effectiveFrom: TODAY,
          changesPrices: false,
        }),
    };
    for (const status of MARKETING_AGREEMENT_STATUSES) {
      const { id, version } = inState[status];
      for (const [name, run] of Object.entries(act)) {
        if (MARKETING_ACT_FROM[name as MarketingAgreementAct].includes(status)) continue;
        const res = await run(`/contracts/${id}`, version);
        expect(res.status, `${name} from ${status}: ${JSON.stringify(res.body)}`).toBe(422);
        expect(errorOf(res)).toMatchObject({
          code: 'MARKETING_INVALID_TRANSITION',
          details: [{ field: 'status', code: status }],
        });
      }
      expect(await world.contractOf(id)).toMatchObject({ status, version });
    }
  });
});

describe('two papers filed at once on a contract in force', () => {
  it('keep one, and leave no file that the contract does not name', async () => {
    const { id, version } = await world.active(await world.pricedDraft());
    const before = await filesOf(id);
    const kind = await world.paperKind();
    const answers = await Promise.all(
      [1, 2].map(() => specialist.paper(`/contracts/${id}`, version, kind)),
    );
    expect(answers.map(({ status }) => status).sort()).toEqual([201, 409]);
    expect(await filesOf(id)).toBe(before + 1);
  });
});

describe('the days one contract covers', () => {
  it('belong to one contract of the client for a service, two signed at once included', async () => {
    const clientId = await world.client();
    const pair = [
      await world.approved(await world.pricedDraft({ clientId })),
      await world.approved(await world.pricedDraft({ clientId, startsOn: inDays(-50) })),
    ];
    const answers = await Promise.all(
      pair.map(({ id, version }) => manager.signed(`/contracts/${id}`, version, inDays(-1))),
    );
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
    const lost = answers.findIndex(({ status }) => status === 409);
    const loser = pair[lost];
    const winner = pair[1 - lost];
    const answer = answers[lost];
    if (loser === undefined || winner === undefined || answer === undefined)
      throw new Error('pair');
    refused(answer, 409, 'MARKETING_PERIOD_TAKEN', { message: winner.code });
    // Nothing of the refused signing stays: no state, no number, no file.
    expect(await world.contractOf(loser.id)).toMatchObject({ status: 'approved', papers: [] });
    expect(await filesOf(loser.id)).toBe(0);
    expect(await filesOf(winner.id)).toBe(1);

    // For another service of the same client the days are free.
    const other = await world.service('atm');
    const beside = await world.active(await world.draft({ clientId, serviceIds: [other] }));
    expect(beside.status).toBe('active');
  });

  it('end with a termination, which another contract may follow and a later one not', async () => {
    const clientId = await world.client();
    const first = await world.active(await world.pricedDraft({ clientId }));
    const path = `/contracts/${first.id}/termination`;
    const end = (terminatedOn: string, version: number) =>
      manager.post(path, { terminatedOn, reason: 'اتفاق الطرفين', version });
    refused(await end(inDays(-101), first.version), 422, 'MARKETING_DATES_INVALID', {
      field: 'terminatedOn',
      code: 'beforeContract',
    });
    refused(await end(inDays(900), first.version), 422, 'MARKETING_DATES_INVALID', {
      code: 'afterEnd',
    });
    const ended = done<MarketingContractDetailDto>(await end(inDays(-20), first.version));
    expect(ended).toMatchObject({
      status: 'terminated',
      terminatedOn: inDays(-20),
      termEndsOn: inDays(-20),
    });
    expect(ended.tables[0]?.inForceToday).toBe(false);

    const next = await world.active(await world.pricedDraft({ clientId, startsOn: inDays(-19) }));
    refused(await end(inDays(-10), ended.version), 409, 'MARKETING_PERIOD_TAKEN', {
      message: next.code,
    });
    // An earlier last day takes nobody's.
    expect(done<MarketingContractDetailDto>(await end(inDays(-30), ended.version))).toMatchObject({
      terminatedOn: inDays(-30),
    });
    refused(
      await specialist.post(`/contracts/${first.id}/annexes`, {
        kind: 'correction',
        subject: 'تصحيح',
        effectiveFrom: inDays(-5),
        changesPrices: false,
      }),
      422,
      'MARKETING_DATES_INVALID',
      { field: 'effectiveFrom', code: 'afterLastDay' },
    );
  });

  it('are not taken by a last day moved later while another contract is signed', async () => {
    const clientId = await world.client();
    const first = await world.active(await world.pricedDraft({ clientId }));
    const ended = done<MarketingContractDetailDto>(
      await manager.post(`/contracts/${first.id}/termination`, {
        terminatedOn: inDays(-20),
        reason: 'اتفاق',
        version: first.version,
      }),
    );
    const next = await world.approved(await world.pricedDraft({ clientId, startsOn: inDays(-19) }));
    const answers = await Promise.all([
      manager.post(`/contracts/${first.id}/termination`, {
        terminatedOn: inDays(-5),
        reason: 'اتفاق',
        version: ended.version,
      }),
      manager.signed(`/contracts/${next.id}`, next.version, inDays(-1)),
    ]);
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
  });
});

describe('an annex', () => {
  it('that is active prices from its own day, and a correction of that day wins', async () => {
    const contract = await world.active(await world.pricedDraft());
    const from = inDays(-10);
    const first = await world.annex(contract.id, { effectiveFrom: from });
    const second = await world.annex(contract.id, { effectiveFrom: from, kind: 'correction' });
    const active = await world.active(first);
    expect(active).toMatchObject({ status: 'active', no: 1 });
    const seen = await world.contractOf(contract.id);
    expect(seen.tables.map(({ annexNo, inForceToday }) => [annexNo, inForceToday])).toEqual([
      [null, false],
      [1, true],
      [2, false],
    ]);

    // The second was copied before the first became active, so it would undo it.
    refused(
      await specialist.post(`/annexes/${second.id}/submission`, { version: second.version }),
      409,
      'MARKETING_PRICE_TABLE_OUTDATED',
    );
    const stale = await world.tableOf(second.priceTableId ?? '');
    expect(stale.outdated).toBe(true);
    const copied = done<MarketingPriceTableDto>(
      await specialist.post(`/price-tables/${stale.id}/base`, {
        version: stale.version,
        increaseBasisPoints: 10_000,
      }),
    );
    expect(copied).toMatchObject({ outdated: false, base: { id: first.priceTableId } });
    expect(copied.rows[0]?.lines[0]?.price).toBe(14);
    await world.active(await world.annexOf(second.id));
    expect((await world.contractOf(contract.id)).tables.find((t) => t.inForceToday)?.annexNo).toBe(
      2,
    );
  });

  it('approved against a table that is no longer the latest is not signed', async () => {
    const contract = await world.active(await world.pricedDraft());
    const slow = await world.approved(await world.annex(contract.id));
    await world.active(await world.annex(contract.id, { effectiveFrom: inDays(-15) }));
    const res = await manager.signed(`/annexes/${slow.id}`, slow.version, inDays(-1));
    refused(res, 409, 'MARKETING_PRICE_TABLE_OUTDATED');
    expect(await filesOf(slow.id)).toBe(0);
  });

  it('names a later table that is active already', async () => {
    const contract = await world.active(await world.pricedDraft());
    const later = await world.active(await world.annex(contract.id, { effectiveFrom: inDays(-2) }));
    const earlier = await world.annex(contract.id, { effectiveFrom: inDays(-30) });
    expect(await world.tableOf(earlier.priceTableId ?? '')).toMatchObject({
      outdated: false,
      laterTable: { id: later.priceTableId, effectiveFrom: inDays(-2), annexNo: 1 },
    });
  });

  it('gives the contract’s end by its date, whatever order they were signed in', async () => {
    const contract = await world.active(await world.pricedDraft());
    const ending = (effectiveFrom: string, newEndsOn: string) =>
      world.annex(contract.id, { effectiveFrom, newEndsOn, changesPrices: false });
    const old = await ending(inDays(-20), inDays(400));
    const recent = await ending(inDays(-10), inDays(700));
    await world.active(recent);
    expect((await world.contractOf(contract.id)).annexEndsOn).toBe(inDays(700));
    await world.active(old);
    expect((await world.contractOf(contract.id)).annexEndsOn).toBe(inDays(700));
    // Of two of one date, the one that became active last.
    await world.active(await ending(inDays(-10), inDays(500)));
    expect((await world.contractOf(contract.id)).annexEndsOn).toBe(inDays(500));
  });

  it('stays in a contract that ended, and starts on none of the days after it', async () => {
    const contract = await world.active(await world.pricedDraft());
    const annex = await world.annex(contract.id, { effectiveFrom: inDays(-5) });
    const { version } = await world.contractOf(contract.id);
    done(
      await manager.post(`/contracts/${contract.id}/termination`, {
        terminatedOn: inDays(-6),
        reason: 'اتفاق',
        version,
      }),
    );
    refused(
      await specialist.post(`/annexes/${annex.id}/submission`, { version: annex.version }),
      422,
      'MARKETING_DATES_INVALID',
      { field: 'effectiveFrom', code: 'afterLastDay' },
    );
  });
});

describe('a contract signed before the system', () => {
  it('is registered only up to the last day set, and its annexes with it', async () => {
    const registrar = await world.holder('registrar', {
      keys: ['marketingContract.view', 'marketingContract.register', 'marketingPrice.view'],
    });
    const made = await world.pricedDraft();
    const register = (
      document: MarketingContractDetailDto | MarketingAnnexDetailDto,
      day: string,
    ) => registrar.signed(world.pathOf(document), document.version, day, 'registration');
    refused(await register(made, inDays(-90)), 422, 'MARKETING_REGISTRATION_CLOSED', {
      code: 'closed',
    });
    expect((await world.contractOf(made.id, registrar)).acts).not.toContain('register');

    await world.setting(MarketingSettingKeys.LastRegisteredSigningDay, inDays(-60));
    refused(await register(made, inDays(-59)), 422, 'MARKETING_REGISTRATION_CLOSED', {
      code: 'afterLastDay',
    });
    expect((await world.contractOf(made.id, registrar)).acts).toContain('register');
    // What a submission is refused for, a registration is too.
    refused(await register(await world.draft(), inDays(-90)), 422, 'MARKETING_PRICE_TABLE_INVALID');

    const active = done<MarketingContractDetailDto>(await register(made, inDays(-90)));
    expect(active).toMatchObject({
      status: 'active',
      registered: true,
      signedOn: inDays(-90),
      trail: null,
    });
    const annex = await world.annex(made.id, { effectiveFrom: inDays(-70) });
    expect(done<MarketingAnnexDetailDto>(await register(annex, inDays(-75)))).toMatchObject({
      status: 'active',
      registered: true,
    });

    const approved = await world.active(await world.pricedDraft());
    const late = await world.annex(approved.id);
    refused(await register(late, inDays(-90)), 422, 'MARKETING_REGISTRATION_CLOSED', {
      code: 'contractNotRegistered',
    });
    await world.setting(MarketingSettingKeys.LastRegisteredSigningDay, '');
  });
});

describe('management’s list of waiting decisions', () => {
  it('shows a contract once it reaches the general manager, with no price, and takes a decision', async () => {
    const boss = await world.holder('boss', {
      keys: ['executiveDecision.view', 'marketingContract.view', 'marketingContract.approveFinal'],
    });
    const listed = async (id: string): Promise<ExecutiveDecisionDto | undefined> => {
      const res = await boss.anywhere('/executive/decisions?pageSize=100');
      return done<ExecutiveDecisionDto[]>(res).find((row) => row.id === id);
    };
    const waiting = await world.submitted(await world.pricedDraft({}, world.prices(7313)));
    expect(await listed(waiting.id)).toBeUndefined();
    await world.decided(manager, waiting);
    const row = await listed(waiting.id);
    expect(row).toMatchObject({
      number: waiting.code,
      detail: {
        kind: 'marketingContract',
        title: waiting.title,
        clientName: { ar: waiting.client.name.ar },
      },
      path: `/marketing/contracts/${waiting.id}`,
      mayDecide: true,
    });
    expect(JSON.stringify(row)).not.toContain('7313');
    // A note about it opens the contract, which who decides it may open.
    const desk = decisionDesks().find(
      ({ requestType }) => requestType === MARKETING_APPROVAL_TYPES.contract,
    );
    expect(desk?.recordOf?.(waiting.id)).toEqual({
      moduleId: 'marketing',
      entityType: 'contract',
      entityId: waiting.id,
    });
    const res = await boss.send(
      `/executive/decisions/${MARKETING_APPROVAL_TYPES.contract}/${waiting.id}/decide`,
      { decision: 'approved', comment: null, version: row?.version },
    );
    expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
    expect((await world.contractOf(waiting.id)).status).toBe('approved');
    expect(await listed(waiting.id)).toBeUndefined();
  });
});

describe('the end of a term', () => {
  const noon = (day: string): Date => new Date(`${day}T10:00:00Z`);

  it('is told once, a rerun and a later day included, and again for the next term', async () => {
    const contract = await world.active(
      await world.pricedDraft({
        startsOn: '2026-01-01',
        termMonths: 12,
        renewal: { mode: 'automatic', noticeDays: 60, increaseBasisPoints: 1000, note: null },
      }),
    );
    const toldOf = () => told(MarketingTemplates.TermEnding, contract.id);
    // Thirty days of warning before the sixty the contract asks for.
    await sweepContractsEnding(noon('2026-10-01'));
    expect(await toldOf()).toEqual([]);
    await sweepContractsEnding(noon('2026-10-02'));
    await sweepContractsEnding(noon('2026-10-02'));
    await sweepContractsEnding(noon('2026-11-20'));
    // Every signer once: another case made one beside the manager.
    const signers = await toldOf();
    expect(signers).toContain(manager.userId);
    expect(new Set(signers).size).toBe(signers.length);
    await sweepContractsEnding(noon('2027-06-01'));
    expect(await toldOf()).toHaveLength(signers.length);
    await sweepContractsEnding(noon('2027-10-02'));
    expect(await toldOf()).toHaveLength(signers.length * 2);
  });

  it('moves with a renewal, its prices raised and rounded to the piaster', async () => {
    const contract = await world.active(
      await world.pricedDraft({ startsOn: inDays(-360), endsOn: inDays(5) }, world.prices(7.25)),
    );
    expect(contract.standing).toBe('endingSoon');
    const renewal = await world.annex(contract.id, {
      kind: 'renewal',
      subject: 'تجديد',
      effectiveFrom: addDaysYmd(contract.endsOn, 1),
      newEndsOn: inDays(370),
      increaseBasisPoints: 1000,
    });
    expect((await world.tableOf(renewal.priceTableId ?? '')).rows[0]?.lines[0]?.price).toBe(7.98);
    await world.active(renewal);
    const renewed = await world.contractOf(contract.id);
    expect(renewed).toMatchObject({ annexEndsOn: inDays(370), standing: null });
    // The renewal's prices count from its own first day.
    expect(renewed.tables.map(({ inForceToday }) => inForceToday)).toEqual([true, false]);
  });
});

it('leaves no contract half active', async () => {
  const halves = await MarketingContractModel.countDocuments({
    $or: [
      { status: { $in: ['active', 'terminated'] }, activationNo: null },
      { status: { $nin: ['active', 'terminated'] }, activationNo: { $ne: null } },
      { status: 'active', 'papers.isSignedCopy': { $ne: true } },
    ],
  });
  expect(halves).toBe(0);
});
