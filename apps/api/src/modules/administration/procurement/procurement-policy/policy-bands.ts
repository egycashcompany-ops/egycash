// The policy's value bands, read and numbered (P4 plan §6.4). Pure: which chains are set is the
// service's to read. A band's APPROVAL NUMBER names the approval type of the purchase orders that fall
// in it, and stays the band's own whatever is added or removed beside it: were it the band's place, a
// band put in the middle would hand each later band's chain to the next one.
import { ADMINISTRATION_POLICY_MAX_BANDS, type AdministrationPolicyBand } from '@ecms/contracts';
import type {
  AdministrationProcurementPolicyDoc,
  AdministrationQuotationBandSub,
} from './procurement-policy.model';

/** A stored band with its approval number, which every band read through here has. */
export type NumberedBand = Required<AdministrationQuotationBandSub>;

/** The policy's bands in their order; one saved before the numbers existed has its place's. */
export const policyBandsOf = ({
  quotationBands,
}: Pick<AdministrationProcurementPolicyDoc, 'quotationBands'>): NumberedBand[] =>
  quotationBands.map(({ upToMinor, minimumQuotations, approvalBand }, place) => ({
    upToMinor,
    minimumQuotations,
    approvalBand: approvalBand ?? place + 1,
  }));

/** The band a total falls in, its limit included: the first that reaches it (OD-18 A, OD-23 A). */
export const bandFor = <B extends { upToMinor: number | null }>(
  bands: readonly B[],
  totalMinor: number,
): B => {
  const band = bands.find(({ upToMinor }) => upToMinor === null || totalMinor <= upToMinor);
  if (band === undefined) throw new Error('the procurement policy has no open band');
  return band;
};

/** The approval numbers taken: by the bands stored now, and by the chains set, active or not. */
export interface TakenNumbers {
  stored: ReadonlySet<number>;
  charted: ReadonlySet<number>;
}

/**
 * The bands sent, each with its number. One that is stored keeps its own. A new one, and one that was
 * removed under an open page, takes the lowest that no band sent holds and no chain is set for, so
 * its orders are refused until somebody says who decides them (OD-19 A), and are never decided by the
 * chain of a band removed long ago. When every free number has a chain, it takes the lowest free one,
 * whose chain the page then shows.
 */
export const numberedBands = (
  bands: readonly AdministrationPolicyBand[],
  { stored, charted }: TakenNumbers,
): (AdministrationPolicyBand & { approvalBand: number })[] => {
  const free = new Set(Array.from({ length: ADMINISTRATION_POLICY_MAX_BANDS }, (_, i) => i + 1));
  const own = bands.map(({ approvalBand }) =>
    approvalBand !== null && stored.has(approvalBand) ? approvalBand : null,
  );
  for (const number of own) if (number !== null) free.delete(number);
  return bands.map((band, index) => {
    const lowest = [...free];
    const approvalBand = own[index] ?? lowest.find((number) => !charted.has(number)) ?? lowest[0];
    if (approvalBand === undefined) {
      throw new Error('the procurement policy has more bands than numbers');
    }
    free.delete(approvalBand);
    return { ...band, approvalBand };
  });
};
