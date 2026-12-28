// Who an RFQ tells, and what it says (P3 plan §11; P3.8): each notice's template, audience, one
// variable and record, whole; the close's sent only while an offer may still be awarded, and
// swallowed when anything of it fails, so the act it follows stands; the award's, to whoever may write
// its order (P4.8); and the sweep's own, which throws, keyed so that it is sent once. The platform and the quotations' read are mocked: who holds
// a key at a scope, which files Files still has, and what a key already used does, are the
// integration suite's.
import type { AdministrationQuotationStatus, AdministrationRfqStatus } from '@ecms/contracts';
import { Types } from 'mongoose';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdministrationRfqDoc } from './rfq.model';

const mocks = vi.hoisted(() => ({
  notify: vi.fn(),
  holders: vi.fn(),
  ofRfq: vi.fn(),
  statesOf: vi.fn(),
}));
vi.mock('../../../../platform/notifications', () => ({
  notificationsService: { notify: mocks.notify },
}));
vi.mock('../../../../platform/rbac', () => ({
  rbacService: { listUserIdsWithPermission: mocks.holders },
}));
vi.mock('../../../../platform/files', () => ({ fileService: { statesOf: mocks.statesOf } }));
vi.mock('../quotations/index', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  administrationQuotationService: { ofRfq: mocks.ofRfq },
}));
vi.mock('../../../../platform/audit', () => ({ auditService: { record: vi.fn() } }));
vi.mock('../../../../platform/realtime', () => ({ publishAuditedChange: vi.fn() }));

const { notifyAwaitingAward, notifyAwaitingOrder, sendBiddingDue } = await import('./rfq-notices');

const RFQ = '64a0000000000000000000f9';
const ISSUER = '64a0000000000000000000a1';
const CLOSER = '64a0000000000000000000a2';
const AWARDER = '64a0000000000000000000a3';
const BRANCH = '64a0000000000000000000b1';
const FILE = '64a0000000000000000000d1';
const GONE = '64a0000000000000000000d2';
const NUMBER = 'RFQ-2026-000001';

/** An RFQ with what a notice must leave out: a subject, a supplier's name, who closed it. */
const rfq = (
  status: AdministrationRfqStatus,
  over: Partial<AdministrationRfqDoc> = {},
): AdministrationRfqDoc =>
  ({
    _id: new Types.ObjectId(RFQ),
    number: NUMBER,
    branchId: new Types.ObjectId(BRANCH),
    status,
    subject: 'ورق تصوير',
    invitedSuppliers: [{ code: 'SUP-00001', name: { ar: 'مكتبة النخيل', en: 'Palm Stationers' } }],
    issuedByUserId: new Types.ObjectId(ISSUER),
    biddingClosedByUserId: new Types.ObjectId(CLOSER),
    ...over,
  }) as unknown as AdministrationRfqDoc;

const said = {
  data: { number: NUMBER },
  entityRef: { moduleId: 'administration', entityType: 'rfq', entityId: RFQ },
};

/** One offer of the RFQ: in hand, valid through 2026-11-29, its file in Files. */
const offer = (
  status: AdministrationQuotationStatus = 'received',
  validUntil = '2026-11-29',
  fileId = FILE,
) => ({
  status,
  validUntil: new Date(`${validUntil}T00:00:00.000Z`),
  quotationFile: { fileId: new Types.ObjectId(fileId) },
});
/** The files Files still has, answered as `statesOf` does: one it lacks is not in the answer. */
const filed = (has: Record<string, object>): void => {
  mocks.statesOf.mockImplementation((ids: string[]) =>
    Promise.resolve(new Map(Object.entries(has).filter(([id]) => ids.includes(id)))),
  );
};
/** Who holds `key`, at organization scope or over the RFQ's branch. */
const holding = (held: Record<string, string[]>): void => {
  mocks.holders.mockImplementation((key: string, scope: string, branchId = '') =>
    Promise.resolve(held[[key, scope, branchId].filter((part) => part !== '').join(' ')] ?? []),
  );
};
const AWARDERS = 'administrationRfq.award organization';
const READERS = `administrationRfq.view branch ${BRANCH}`;

beforeEach(() => {
  vi.resetAllMocks();
  // The last instant of 2026-11-29 in Cairo (UTC+2 in November).
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-29T21:59:59.999Z') });
  mocks.notify.mockResolvedValue([]);
  mocks.ofRfq.mockResolvedValue([offer()]);
  filed({ [FILE]: { status: 'active', scanStatus: 'clean' } });
  holding({ [AWARDERS]: [CLOSER, AWARDER], [READERS]: [AWARDER, ISSUER, CLOSER] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('bidding closed', () => {
  it('tells the holders of `.award` at organization scope the number, the closer among them, and opens the RFQ', async () => {
    await notifyAwaitingAward(rfq('evaluating'));
    expect(mocks.notify.mock.calls).toEqual([
      [
        {
          template: 'administration.rfq.awaitingAward',
          to: { userIds: [CLOSER, AWARDER] },
          ...said,
        },
      ],
    ]);
    expect(mocks.ofRfq).toHaveBeenCalledWith(RFQ);
  });

  it('leaves out who may award it and not open it, over its own branch', async () => {
    holding({
      [AWARDERS]: [CLOSER, AWARDER],
      [READERS]: [AWARDER],
      // Another branch's reader, and the key at a narrower scope, are never asked for.
      'administrationRfq.view branch 64a0000000000000000000b2': [CLOSER],
      [`administrationRfq.award branch ${BRANCH}`]: [ISSUER],
    });
    await notifyAwaitingAward(rfq('evaluating'));
    expect(mocks.notify.mock.calls.map(([input]) => (input as { to: unknown }).to)).toEqual([
      { userIds: [AWARDER] },
    ]);
  });

  it.each([
    ['none was recorded', []],
    ['every one was withdrawn', [offer('withdrawn')]],
    ['every one has expired', [offer('received', '2026-11-28'), offer('withdrawn')]],
    ['the file of the only one was deleted', [offer('received', '2026-11-29', GONE)]],
    [
      'the file of the only one in hand was deleted',
      [offer('withdrawn'), offer('received', '2026-11-28'), offer('received', '2026-11-29', GONE)],
    ],
  ])('tells nobody when no offer may be awarded: %s', async (_, offers) => {
    mocks.ofRfq.mockResolvedValue(offers);
    await notifyAwaitingAward(rfq('evaluating'));
    expect(mocks.notify).not.toHaveBeenCalled();
  });

  it.each([
    ['archived', { status: 'archived', scanStatus: 'clean' }],
    ['found infected', { status: 'active', scanStatus: 'blocked' }],
    ['still being scanned', { status: 'active', scanStatus: 'pending' }],
  ])('counts an offer whose file Files still has, %s', async (_, state) => {
    filed({ [FILE]: state });
    await notifyAwaitingAward(rfq('evaluating'));
    expect(mocks.notify).toHaveBeenCalledOnce();
  });

  it('takes one offer in hand as enough, through its last day in Cairo', async () => {
    mocks.ofRfq.mockResolvedValue([
      offer('withdrawn'),
      offer('received', '2026-11-28'),
      offer('received', '2026-11-29', GONE),
      offer(),
    ]);
    await notifyAwaitingAward(rfq('evaluating'));
    expect(mocks.notify).toHaveBeenCalledOnce();
    vi.setSystemTime(new Date('2026-11-29T22:00:00.000Z'));
    await notifyAwaitingAward(rfq('evaluating'));
    expect(mocks.notify).toHaveBeenCalledOnce();
  });

  it.each([
    ['its offers cannot be read', mocks.ofRfq],
    ['their files cannot be read', mocks.statesOf],
    ['its audience cannot be read', mocks.holders],
    ['it cannot be sent', mocks.notify],
  ])('is swallowed when %s: the close it follows was rightly recorded', async (_, fails) => {
    fails.mockRejectedValueOnce(new Error('unavailable'));
    await expect(notifyAwaitingAward(rfq('evaluating'))).resolves.toBeUndefined();
    expect(fails).toHaveBeenCalled();
  });
});

describe('awarded (P4 plan §11.1; P4.8)', () => {
  it('tells the holders of the order’s `.create` at organization scope who may open the RFQ, whoever awarded it among them', async () => {
    holding({
      'administrationPurchaseOrder.create organization': [AWARDER, CLOSER, ISSUER],
      [READERS]: [CLOSER, ISSUER],
      // Writing the order is central: a holder over the branch alone cannot.
      [`administrationPurchaseOrder.create branch ${BRANCH}`]: [AWARDER],
    });
    await notifyAwaitingOrder(rfq('awarded'));
    expect(mocks.notify.mock.calls).toEqual([
      [
        {
          template: 'administration.rfq.awaitingOrder',
          to: { userIds: [CLOSER, ISSUER] },
          ...said,
        },
      ],
    ]);
  });

  it.each([
    ['its audience cannot be read', mocks.holders],
    ['it cannot be sent', mocks.notify],
  ])('is swallowed when %s: the award it follows was rightly recorded', async (_, fails) => {
    fails.mockRejectedValueOnce(new Error('unavailable'));
    await expect(notifyAwaitingOrder(rfq('awarded'))).resolves.toBeUndefined();
    expect(fails).toHaveBeenCalled();
  });
});

describe('a response day over with bidding still open', () => {
  it('tells whoever issued the RFQ alone, under a key with no day in it', async () => {
    await sendBiddingDue(rfq('issued'));
    expect(mocks.notify.mock.calls).toEqual([
      [
        { template: 'administration.rfq.biddingDue', to: { userId: ISSUER }, ...said },
        { idempotencyKey: `administration.rfq.biddingDue:${RFQ}` },
      ],
    ]);
  });

  it('throws when it cannot be sent, so that the run it is part of fails and is retried', async () => {
    mocks.notify.mockRejectedValueOnce(new Error('notifications unavailable'));
    await expect(sendBiddingDue(rfq('issued'))).rejects.toThrow('notifications unavailable');
  });
});

it('an RFQ with no number tells nobody, nor does a reminder with nobody to tell', async () => {
  await notifyAwaitingAward(rfq('draft', { number: null }));
  await notifyAwaitingOrder(rfq('draft', { number: null }));
  await sendBiddingDue(rfq('draft', { number: null }));
  await sendBiddingDue(rfq('issued', { issuedByUserId: null }));
  expect(mocks.notify).not.toHaveBeenCalled();
});
