// The policy's value bands (P4 plan §6.4): the number a band saved before the numbers existed reads
// as, the band a total falls in, and the number each band is saved with: its own while it is there,
// and a new one's lowest that holds no other band and no chain.
import { ADMINISTRATION_POLICY_MAX_BANDS } from '@ecms/contracts';
import { describe, expect, it } from 'vitest';
import { bandFor, numberedBands, policyBandsOf } from './policy-bands';

/** A band as it is sent: with its number, or null for a new one. */
const band = (upTo: number | null, approvalBand: number | null = null) => ({
  upTo,
  minimumQuotations: 1,
  approvalBand,
});
/** The numbers saved, over a policy that holds every number sent unless `stored` says less. */
const numbers = (
  sent: ReturnType<typeof band>[],
  charted: readonly number[] = [],
  stored: readonly number[] = sent.flatMap(({ approvalBand }) => approvalBand ?? []),
) =>
  numberedBands(sent, { stored: new Set(stored), charted: new Set(charted) }).map(
    ({ approvalBand }) => approvalBand,
  );

describe('the policy’s bands as they are read', () => {
  it('a band keeps its own number, and one saved without reads as its place', () => {
    expect(
      policyBandsOf({
        quotationBands: [
          { upToMinor: 100, minimumQuotations: 1, approvalBand: 5 },
          { upToMinor: null, minimumQuotations: 3, approvalBand: 1 },
        ],
      }).map(({ approvalBand }) => approvalBand),
    ).toEqual([5, 1]);
    expect(
      policyBandsOf({
        quotationBands: [
          { upToMinor: 100, minimumQuotations: 1 },
          { upToMinor: null, minimumQuotations: 3 },
        ],
      }),
    ).toEqual([
      { upToMinor: 100, minimumQuotations: 1, approvalBand: 1 },
      { upToMinor: null, minimumQuotations: 3, approvalBand: 2 },
    ]);
  });
});

describe('the band of a total (OD-18 A, OD-23 A)', () => {
  const bands = [
    { upToMinor: 1_000_00, minimumQuotations: 1 },
    { upToMinor: 25_000_00, minimumQuotations: 2 },
    { upToMinor: null, minimumQuotations: 3 },
  ];

  it('is the first that reaches it, its limit included; past the last limit, the open one', () => {
    expect(
      [0, 999_99, 1_000_00, 1_000_01, 25_000_00, 25_000_01, 1e15].map(
        (total) => bandFor(bands, total).minimumQuotations,
      ),
    ).toEqual([1, 1, 1, 2, 2, 3, 3]);
    expect(bandFor(bands.slice(-1), 1e15).minimumQuotations).toBe(3);
    expect(() => bandFor(bands.slice(0, 1), 1e15)).toThrow('no open band');
  });
});

describe('the number each band is saved with', () => {
  it('stays the band’s own, wherever another is added or taken out', () => {
    expect(numbers([band(100, 2), band(500), band(null, 1)])).toEqual([2, 3, 1]);
    expect(numbers([band(null, 2)])).toEqual([2]);
  });

  it('is the lowest free one for each new band, never one that a later band holds', () => {
    expect(numbers([band(100), band(500), band(null, 1)])).toEqual([2, 3, 1]);
    // Band 1 taken out and another put in: with no chain set for it, its number is free again.
    expect(numbers([band(100), band(null, 2)])).toEqual([1, 2]);
  });

  it('passes over a number a chain is set for, until every free one has a chain', () => {
    expect(numbers([band(100), band(null, 2)], [1, 2])).toEqual([3, 2]);
    const all = Array.from({ length: ADMINISTRATION_POLICY_MAX_BANDS }, (_, i) => i + 1);
    expect(numbers([band(100), band(500), band(null, 1)], all)).toEqual([2, 3, 1]);
  });

  it('is a new one for a band removed under an open page: its old number, and chain, are not brought back', () => {
    expect(numbers([band(100, 4), band(null, 1)], [], [1])).toEqual([2, 1]);
    // The number it asks for may be the lowest free one: a chain set for it still passes it over.
    expect(numbers([band(100, 2), band(null, 1)], [2], [1])).toEqual([3, 1]);
  });

  it('fills a policy of ten with the ten numbers', () => {
    const ten = Array.from({ length: ADMINISTRATION_POLICY_MAX_BANDS }, (_, i) => band(i + 1));
    expect(numbers(ten)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('keeps each band’s limit and minimum', () => {
    expect(
      numberedBands([{ ...band(9.5), minimumQuotations: 4 }], {
        stored: new Set(),
        charted: new Set(),
      }),
    ).toEqual([{ upTo: 9.5, minimumQuotations: 4, approvalBand: 1 }]);
  });
});
