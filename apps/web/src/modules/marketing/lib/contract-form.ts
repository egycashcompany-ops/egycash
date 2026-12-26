// The contract form's state (design §5.5), mirroring the contracts: what the dialog holds as text, what is
// missing or does not fit, the body a create sends and the fields an edit changes. Pure.
//
// THE END is worked out from the term and may be typed over. The box is empty while the end is the term's
// own, so changing the term or the start moves it; a day typed there stays.
//
// THE WITHHELD TEXTS (§8) are held only for a reader who sees prices, and sent only by one: the server
// refuses them from anybody else, and keeps what the contract had.
import {
  BASIS_POINTS_IN_WHOLE,
  MARKETING_CONTRACT_MAX_TERM_MONTHS,
  marketingContractDateProblem,
  marketingTermEnd,
  type CreateMarketingContract,
  type MarketingClientRefDto,
  type MarketingContractDetailDto,
  type MarketingDateProblem,
  type MarketingRenewal,
  type MarketingRenewalMode,
  type MarketingSignatory,
  type UpdateMarketingContract,
} from '@ecms/contracts';
import { INCREASE_MAX, basisPointsOf, percentText, wholeNumberOf } from './agreement-view';

/** The contracts' bounds, so a long value stops at the box rather than at a 400. */
export const TITLE_MAX = 200;
export const REFERENCE_MAX = 100;
export const LONG_TEXT_MAX = 4000;
export const RENEWAL_NOTE_MAX = 1000;
export const SIGNATORY_MAX = 200;
const NOTICE_MAX = 3650;

export interface SignatoryRow {
  name: string;
  role: string;
}
export const EMPTY_SIGNATORY: SignatoryRow = { name: '', role: '' };

export interface ContractForm {
  client: MarketingClientRefDto | null;
  serviceIds: string[];
  title: string;
  clientReference: string;
  startsOn: string;
  termMonths: string;
  /** Empty: the term's own end. */
  endsOn: string;
  renewalMode: MarketingRenewalMode | '';
  noticeDays: string;
  increase: string;
  renewalNote: string;
  vat: string;
  paymentTerms: string;
  penalties: string;
  notes: string;
  ourSignatory: SignatoryRow;
  clientSignatories: SignatoryRow[];
}

const signatoryRow = (signatory: MarketingSignatory | null): SignatoryRow => ({
  name: signatory?.name ?? '',
  role: signatory?.role ?? '',
});

export const contractFormFrom = (contract: MarketingContractDetailDto | null): ContractForm => ({
  client: contract?.client ?? null,
  serviceIds: contract?.services.map((service) => service.id) ?? [],
  title: contract?.title ?? '',
  clientReference: contract?.clientReference ?? '',
  startsOn: contract?.startsOn ?? '',
  termMonths: contract === null || contract.termMonths === null ? '' : String(contract.termMonths),
  endsOn:
    contract === null ||
    (contract.termMonths !== null &&
      marketingTermEnd(contract.startsOn, contract.termMonths) === contract.endsOn)
      ? ''
      : contract.endsOn,
  renewalMode: contract?.renewal.mode ?? '',
  noticeDays:
    contract === null || contract.renewal.noticeDays === null
      ? ''
      : String(contract.renewal.noticeDays),
  increase: percentText(contract?.renewal.increaseBasisPoints ?? null),
  renewalNote: contract?.renewal.note ?? '',
  vat: percentText(contract?.vatBasisPoints ?? null),
  paymentTerms: contract?.paymentTerms ?? '',
  penalties: contract?.penalties ?? '',
  notes: contract?.notes ?? '',
  ourSignatory: signatoryRow(contract?.ourSignatory ?? null),
  clientSignatories: contract?.clientSignatories.map(signatoryRow) ?? [],
});

const termOf = (form: ContractForm): number | null =>
  wholeNumberOf(form.termMonths, 1, MARKETING_CONTRACT_MAX_TERM_MONTHS);

/** The end the term gives, once there is a start and a term; what the end's box offers. */
export const workedOutEnd = (form: ContractForm): string | null => {
  const term = termOf(form);
  return form.startsOn === '' || term === null || Number.isNaN(term)
    ? null
    : marketingTermEnd(form.startsOn, term);
};

export interface ContractRequired {
  client: boolean;
  services: boolean;
  title: boolean;
  startsOn: boolean;
  renewalMode: boolean;
  /** A signatory with a role and no name. */
  ourSignatory: boolean;
  clientSignatories: boolean[];
}

export const contractRequired = (form: ContractForm): ContractRequired => ({
  client: form.client !== null,
  services: form.serviceIds.length > 0,
  title: form.title.trim() !== '',
  startsOn: form.startsOn !== '',
  renewalMode: form.renewalMode !== '',
  ourSignatory: form.ourSignatory.name.trim() !== '' || form.ourSignatory.role.trim() === '',
  clientSignatories: form.clientSignatories.map((row) => row.name.trim() !== ''),
});

/** What the dates lack or break, as the server would say it; null while the form is not filled in. */
export const contractDates = (form: ContractForm): MarketingDateProblem | null => {
  if (form.startsOn === '' || form.renewalMode === '') return null;
  const term = termOf(form);
  if (Number.isNaN(term)) return null;
  return marketingContractDateProblem({
    startsOn: form.startsOn,
    endsOn: form.endsOn === '' ? workedOutEnd(form) : form.endsOn,
    termMonths: term,
    renewalMode: form.renewalMode,
  });
};

/** The number boxes that hold something they do not take. */
export const contractNumberProblems = (
  form: ContractForm,
): Record<'termMonths' | 'noticeDays' | 'increase' | 'vat', boolean> => ({
  termMonths: Number.isNaN(termOf(form)),
  noticeDays: Number.isNaN(wholeNumberOf(form.noticeDays, 0, NOTICE_MAX)),
  increase: Number.isNaN(basisPointsOf(form.increase, INCREASE_MAX)),
  vat: Number.isNaN(basisPointsOf(form.vat, BASIS_POINTS_IN_WHOLE)),
});

const orNull = (value: string): string | null => (value.trim() === '' ? null : value.trim());
const signatoryOf = (row: SignatoryRow): MarketingSignatory | null =>
  row.name.trim() === '' ? null : { name: row.name.trim(), role: orNull(row.role) };

/** The form once every required value is in. */
export type FilledContractForm = ContractForm & {
  client: MarketingClientRefDto;
  renewalMode: MarketingRenewalMode;
};
export const isFilled = (form: ContractForm): form is FilledContractForm =>
  form.client !== null && form.renewalMode !== '';

const renewalOf = (form: FilledContractForm, seesPrices: boolean): MarketingRenewal => ({
  mode: form.renewalMode,
  noticeDays: wholeNumberOf(form.noticeDays, 0, NOTICE_MAX),
  increaseBasisPoints: basisPointsOf(form.increase, INCREASE_MAX),
  note: seesPrices ? orNull(form.renewalNote) : null,
});

export const contractCreateBody = (
  form: FilledContractForm,
  seesPrices: boolean,
): CreateMarketingContract => ({
  clientId: form.client.id,
  serviceIds: form.serviceIds,
  title: form.title.trim(),
  clientReference: orNull(form.clientReference),
  startsOn: form.startsOn,
  termMonths: termOf(form),
  endsOn: form.endsOn === '' ? null : form.endsOn,
  renewal: renewalOf(form, seesPrices),
  vatBasisPoints: basisPointsOf(form.vat, BASIS_POINTS_IN_WHOLE),
  paymentTerms: seesPrices ? orNull(form.paymentTerms) : null,
  penalties: seesPrices ? orNull(form.penalties) : null,
  notes: seesPrices ? orNull(form.notes) : null,
  ourSignatory: signatoryOf(form.ourSignatory),
  clientSignatories: form.clientSignatories.flatMap((row) => signatoryOf(row) ?? []),
});

/** What an edit changes, and nothing else; an emptied optional box is `null`. */
export const contractChanges = (
  form: FilledContractForm,
  contract: MarketingContractDetailDto,
): Omit<UpdateMarketingContract, 'version'> => {
  const before = contractFormFrom(contract);
  if (!isFilled(before)) return {};
  const was = contractCreateBody(before, contract.pricesShown);
  const now = contractCreateBody(form, contract.pricesShown);
  const changes = Object.fromEntries(
    Object.entries(now).filter(
      ([field, value]) =>
        JSON.stringify(value) !== JSON.stringify(was[field as keyof CreateMarketingContract]),
    ),
  ) as Omit<UpdateMarketingContract, 'version'>;
  // An end the term gives is worked out again from the term as it now is.
  if (now.endsOn === null && (changes.termMonths !== undefined || changes.startsOn !== undefined)) {
    changes.endsOn = null;
  }
  return changes;
};
