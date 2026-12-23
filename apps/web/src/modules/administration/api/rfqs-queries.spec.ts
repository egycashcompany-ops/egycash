// How an RFQ's reads keep themselves (P3 plan §9.4; P3.W2). No signal says that a file's scan has
// answered, so a read that shows files asks again while one is pending: soon after it is first seen,
// then less often, and soon again for a file that came later. The specs have no DOM, so each hook is
// called for the options it hands the query, and those are asked what they would do.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdministrationQuotationFileDto } from '@ecms/contracts';
import { awardedRfq, quotation, quotationFile, rfqDetail, signedCopy } from '../rfq-fixtures';

vi.mock('@tanstack/react-query', async (original) => ({
  ...(await original<object>()),
  useQuery: (options: unknown) => options,
  useQueryClient: () => ({}),
}));

const { useRfq, useRfqComparison, useRfqQuotations } = await import('./rfqs-queries');

interface Options {
  enabled: boolean;
  refetchInterval: (query: { state: { data: unknown } }) => number | false;
}
const optionsOf = (hook: unknown): Options => hook as Options;

const START = Date.parse('2026-12-20T09:00:00.000Z');

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('a read that shows files asks again while one is being scanned', () => {
  const READS = [
    {
      name: 'the record, for its signed copy',
      hook: useRfq as (id: string) => unknown,
      data: (file: AdministrationQuotationFileDto): unknown =>
        awardedRfq({ awardSignedCopy: signedCopy({ ...file }) }),
    },
    {
      name: 'the quotations, for theirs',
      hook: useRfqQuotations as (id: string) => unknown,
      data: (file: AdministrationQuotationFileDto): unknown => [
        quotation({ quotationFile: quotationFile({ fileId: 'f-clean' }) }),
        quotation({ id: 'q-2', quotationFile: file }),
      ],
    },
  ];

  it.each(READS)('$name', ({ hook, data }) => {
    const { refetchInterval } = optionsOf(hook('rfq-1'));
    const query = { state: { data: undefined as unknown } };
    const shows = (fileId: string, scanStatus: 'pending' | 'clean'): number | false => {
      query.state.data = data(quotationFile({ fileId, scanStatus }));
      return refetchInterval(query);
    };
    expect(refetchInterval(query)).toBe(false);
    expect(shows('f-1', 'pending')).toBe(5_000);
    // The wait is counted from when that file was first seen pending, not from each answer.
    vi.setSystemTime(START + 20_000);
    expect(shows('f-1', 'pending')).toBe(20_000);
    expect(shows('f-1', 'clean')).toBe(false);
    // Once none is pending the wait is forgotten: the same file pending again starts it anew.
    vi.setSystemTime(START + 60_000);
    expect(shows('f-1', 'pending')).toBe(5_000);
    vi.setSystemTime(START + 80_000);
    expect(shows('f-2', 'pending')).toBe(5_000);
  });

  it('no more than one read’s wait is another’s', () => {
    const { refetchInterval } = optionsOf(useRfq('rfq-1'));
    const data = awardedRfq({ awardSignedCopy: signedCopy({ scanStatus: 'pending' }) });
    expect(refetchInterval({ state: { data } })).toBe(5_000);
    vi.setSystemTime(START + 20_000);
    expect(refetchInterval({ state: { data } })).toBe(5_000);
  });

  it('and a record without a signed copy still asks at its response time alone', () => {
    const { refetchInterval } = optionsOf(useRfq('rfq-1'));
    expect(refetchInterval({ state: { data: rfqDetail() } })).toBe(false);
  });
});

describe('the quotations and their comparison are read', () => {
  it('once the RFQ is out and has an address, and not before', () => {
    for (const hook of [useRfqQuotations, useRfqComparison]) {
      expect(optionsOf(hook('rfq-1')).enabled).toBe(true);
      expect(optionsOf(hook('rfq-1', true)).enabled).toBe(true);
      expect(optionsOf(hook('rfq-1', false)).enabled).toBe(false);
      expect(optionsOf(hook('', true)).enabled).toBe(false);
    }
  });
});
