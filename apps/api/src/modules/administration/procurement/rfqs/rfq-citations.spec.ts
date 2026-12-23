// The RFQ's answer to "which RFQs cite this purchase request?" (OD-28.3; P3 plan §7.8, §12.1): what
// one RFQ says of each source, and the reader it registers. The registry itself and each question's
// own statuses are the purchase request's (`purchase-request-citations.spec.ts`). The repository is
// mocked: which rows a query finds is the integration suite's.
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RfqCitation } from '../purchase-requests/index';
import { type RfqCitationRow } from './rfq.repository';

const mocks = vi.hoisted(() => ({ citing: vi.fn(), registered: vi.fn() }));
vi.mock('./rfq.repository', () => ({ administrationRfqRepository: { citing: mocks.citing } }));
vi.mock('../purchase-requests/index', () => ({ registerRfqCitationReader: mocks.registered }));

const { citationsOf } = await import('./rfq-citations');
const reader = mocks.registered.mock.calls[0]?.[0] as (ids: string[]) => Promise<RfqCitation[]>;

const id = (n: number): Types.ObjectId => new Types.ObjectId(n.toString(16).padStart(24, '0'));
const REQUEST = String(id(1));
const OTHER = String(id(2));

const rfq = (over: Partial<RfqCitationRow> = {}): RfqCitationRow =>
  ({
    _id: id(9),
    number: null,
    status: 'draft',
    lines: [
      {
        _id: id(91),
        sources: [
          { purchaseRequestId: id(1), prLineId: id(11), qty: 1 },
          { purchaseRequestId: id(2), prLineId: id(21), qty: 1 },
        ],
      },
      { _id: id(92), sources: [{ purchaseRequestId: id(1), prLineId: id(12), qty: 1 }] },
    ],
    awards: [],
    ...over,
  }) as unknown as RfqCitationRow;

describe('the RFQs’ answer', () => {
  beforeEach(() => {
    mocks.citing.mockReset();
  });

  it('is one citation per source naming a request asked about, whatever else its line cites', () => {
    expect(
      citationsOf(rfq(), new Set([REQUEST])).map((c) => `${c.purchaseRequestId}/${c.prLineId}`),
    ).toEqual([`${REQUEST}/${String(id(11))}`, `${REQUEST}/${String(id(12))}`]);
    expect(citationsOf(rfq(), new Set([OTHER]))).toEqual([
      {
        purchaseRequestId: OTHER,
        prLineId: String(id(21)),
        rfqId: String(id(9)),
        number: null,
        status: 'draft',
        awarded: false,
      },
    ]);
  });

  it('says `awarded` of the lines the award chose an offer for, and of no other', () => {
    const awarded = rfq({
      number: 'RFQ-2026-000003',
      status: 'awarded',
      awards: [{ rfqLineId: id(92) }] as unknown as RfqCitationRow['awards'],
    });
    expect(citationsOf(awarded, new Set([REQUEST])).map((c) => c.awarded)).toEqual([false, true]);
  });

  it('registers one reader, which reads the RFQs of every status and flattens them in order', async () => {
    expect(mocks.registered).toHaveBeenCalledTimes(1);
    mocks.citing.mockResolvedValue([rfq({ _id: id(8), status: 'cancelled' }), rfq()]);
    const answered = await reader([OTHER]);
    expect(mocks.citing).toHaveBeenCalledExactlyOnceWith([OTHER]);
    expect(answered.map((c) => `${c.rfqId}:${c.status}`)).toEqual([
      `${String(id(8))}:cancelled`,
      `${String(id(9))}:draft`,
    ]);
  });
});
