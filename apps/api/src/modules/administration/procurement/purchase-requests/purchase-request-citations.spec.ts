// "Which RFQs cite this purchase request?" (OD-28.3; P3 plan §7.7, §7.8, §12.1): the registry with no
// registrant, with one and with one that fails, and the statuses each question keeps — the queue's
// hint, which a cancelled RFQ leaves, and the cancel of a request, which an awarded one no longer
// refuses. What an RFQ answers is its own feature's (`rfq-citations.spec.ts`).
import {
  ADMINISTRATION_RFQ_STATUSES,
  RFQ_CITES_LINES,
  RFQ_HOLDS_PR,
  type AdministrationRfqStatus,
} from '@ecms/contracts';
import { describe, expect, it, vi } from 'vitest';
import type { RfqCitation } from './purchase-request-citations';

const REQUEST = '64a0000000000000000000f1';
const OTHER = '64a0000000000000000000f2';

describe('the registry', () => {
  /** A fresh copy of the module, so no other case's registrant is in it. */
  const fresh = async () => {
    vi.resetModules();
    return import('./purchase-request-citations');
  };

  it('answers no citation while no feature has registered', async () => {
    const { rfqCitationsOf } = await fresh();
    expect(await rfqCitationsOf([REQUEST])).toEqual([]);
  });

  it('asks its registrant for the requests it was given — and nobody for none', async () => {
    const { registerRfqCitationReader, rfqCitationsOf } = await fresh();
    const citation: RfqCitation = {
      purchaseRequestId: REQUEST,
      prLineId: '64a0000000000000000000e1',
      rfqId: '64a0000000000000000000d9',
      number: null,
      status: 'draft',
      awarded: false,
    };
    const asked = vi.fn(() => Promise.resolve([citation]));
    registerRfqCitationReader(asked);
    expect(await rfqCitationsOf([REQUEST, OTHER])).toEqual([citation]);
    expect(asked).toHaveBeenCalledExactlyOnceWith([REQUEST, OTHER]);
    expect(await rfqCitationsOf([])).toEqual([]);
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it('fails when its registrant fails — a cancel that could not ask must not go through', async () => {
    const { registerRfqCitationReader, rfqCitationsOf } = await fresh();
    registerRfqCitationReader(() => Promise.reject(new Error('the read failed')));
    await expect(rfqCitationsOf([REQUEST])).rejects.toThrow('the read failed');
  });
});

describe('each question keeps its own statuses (P3 plan §7.7, §7.8)', () => {
  const where = (set: Readonly<Record<AdministrationRfqStatus, boolean>>) =>
    ADMINISTRATION_RFQ_STATUSES.filter((status) => set[status]);

  it('the hint names every RFQ but a cancelled one; the cancel is refused before an award alone', () => {
    expect(where(RFQ_CITES_LINES)).toEqual(['draft', 'issued', 'evaluating', 'awarded']);
    expect(where(RFQ_HOLDS_PR)).toEqual(['draft', 'issued', 'evaluating']);
  });
});
