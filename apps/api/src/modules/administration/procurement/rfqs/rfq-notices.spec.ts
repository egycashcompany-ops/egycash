// Who an RFQ tells, and what it says (P3 plan §11; P3.8): each notice's template, audience, one
// variable and record, whole; the close's swallowed when it fails, so the act it follows stands;
// and the sweep's own, which throws, keyed so that it is sent once. The platform is mocked: who holds
// a key at organization scope, and what a key already used does, are the integration suite's.
import type { AdministrationRfqStatus } from '@ecms/contracts';
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdministrationRfqDoc } from './rfq.model';

const mocks = vi.hoisted(() => ({ notify: vi.fn() }));
vi.mock('../../../../platform/notifications', () => ({
  notificationsService: { notify: mocks.notify },
}));
vi.mock('../../../../platform/audit', () => ({ auditService: { record: vi.fn() } }));
vi.mock('../../../../platform/realtime', () => ({ publishAuditedChange: vi.fn() }));

const { notifyAwaitingAward, sendBiddingDue } = await import('./rfq-notices');

const RFQ = '64a0000000000000000000f9';
const ISSUER = '64a0000000000000000000a1';
const CLOSER = '64a0000000000000000000a2';
const NUMBER = 'RFQ-2026-000001';

/** An RFQ with what a notice must leave out: a subject, a supplier's name, who closed it. */
const rfq = (
  status: AdministrationRfqStatus,
  over: Partial<AdministrationRfqDoc> = {},
): AdministrationRfqDoc =>
  ({
    _id: new Types.ObjectId(RFQ),
    number: NUMBER,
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

beforeEach(() => {
  vi.resetAllMocks();
  mocks.notify.mockResolvedValue([]);
});

describe('bidding closed', () => {
  it('tells the holders of `.award` at organization scope the number, and opens the RFQ', async () => {
    await notifyAwaitingAward(rfq('evaluating'));
    // The whole call: an audience by key and scope leaves nobody out, the closer among them.
    expect(mocks.notify.mock.calls).toEqual([
      [
        {
          template: 'administration.rfq.awaitingAward',
          to: { permission: 'administrationRfq.award', scope: 'organization' },
          ...said,
        },
      ],
    ]);
  });

  it('is swallowed when it cannot be sent: the close it follows was rightly recorded', async () => {
    mocks.notify.mockRejectedValueOnce(new Error('unknown template'));
    await expect(notifyAwaitingAward(rfq('evaluating'))).resolves.toBeUndefined();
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
  await sendBiddingDue(rfq('draft', { number: null }));
  await sendBiddingDue(rfq('issued', { issuedByUserId: null }));
  expect(mocks.notify).not.toHaveBeenCalled();
});
