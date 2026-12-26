// The annex form's state (design §5.6, §7.1), mirroring the contracts: what the dialog holds, what its days
// break beside the contract's, the body a create sends and the fields an edit changes. Pure.
//
// A RENEWAL opens filled in, for the person to change: the day after the term now running, one more term
// when the contract has one, and prices raised by the contract's own increase. The kind and whether the
// annex changes prices are chosen when it is made, and never after.
import {
  marketingAnnexDateProblem,
  marketingRenewalDraft,
  type CreateMarketingAnnex,
  type MarketingAnnexDetailDto,
  type MarketingAnnexKind,
  type MarketingContractDates,
  type MarketingContractDetailDto,
  type MarketingDateProblem,
  type UpdateMarketingAnnex,
} from '@ecms/contracts';
import { INCREASE_MAX, basisPointsOf, percentText } from './agreement-view';

export interface AnnexForm {
  kind: MarketingAnnexKind;
  subject: string;
  notes: string;
  effectiveFrom: string;
  newEndsOn: string;
  changesPrices: boolean;
  increase: string;
}

/** A new annex of a contract. `mayPrice`: whoever makes a price table writes its prices. */
export const newAnnexForm = (
  contract: MarketingContractDetailDto,
  kind: MarketingAnnexKind,
  mayPrice: boolean,
  today: string,
): AnnexForm => {
  const blank: AnnexForm = {
    kind,
    subject: '',
    notes: '',
    effectiveFrom: '',
    newEndsOn: '',
    // A correction is for a table entered wrongly.
    changesPrices: mayPrice && kind === 'correction',
    increase: '',
  };
  if (kind !== 'renewal') return blank;
  const { increaseBasisPoints } = contract.renewal;
  const draft = marketingRenewalDraft({ ...contract, increaseBasisPoints }, today);
  const raises = mayPrice && increaseBasisPoints !== null;
  return {
    ...blank,
    effectiveFrom: draft.effectiveFrom,
    newEndsOn: draft.newEndsOn ?? '',
    changesPrices: raises,
    increase: raises ? percentText(increaseBasisPoints) : '',
  };
};

export const annexFormFrom = (annex: MarketingAnnexDetailDto): AnnexForm => ({
  kind: annex.kind,
  subject: annex.subject,
  notes: annex.notes ?? '',
  effectiveFrom: annex.effectiveFrom,
  newEndsOn: annex.newEndsOn ?? '',
  changesPrices: annex.priceTableId !== null,
  increase: '',
});

/** What its days lack or break, as the server would say it; null before a first day is typed. */
export const annexDates = (
  form: AnnexForm,
  contract: MarketingContractDates,
): MarketingDateProblem | null =>
  form.effectiveFrom === ''
    ? null
    : marketingAnnexDateProblem(
        {
          kind: form.kind,
          effectiveFrom: form.effectiveFrom,
          newEndsOn: form.newEndsOn === '' ? null : form.newEndsOn,
        },
        contract,
      );

export const increaseWrong = (form: Pick<AnnexForm, 'increase'>): boolean =>
  Number.isNaN(basisPointsOf(form.increase, INCREASE_MAX));

const orNull = (value: string): string | null => (value.trim() === '' ? null : value.trim());

export const annexCreateBody = (form: AnnexForm, seesPrices: boolean): CreateMarketingAnnex => ({
  kind: form.kind,
  subject: form.subject.trim(),
  notes: seesPrices ? orNull(form.notes) : null,
  effectiveFrom: form.effectiveFrom,
  newEndsOn: orNull(form.newEndsOn),
  changesPrices: form.changesPrices,
  increaseBasisPoints: form.changesPrices ? basisPointsOf(form.increase, INCREASE_MAX) : null,
});

/** What an edit changes, and nothing else. */
export const annexChanges = (
  form: AnnexForm,
  annex: MarketingAnnexDetailDto,
): Omit<UpdateMarketingAnnex, 'version'> => {
  const notes = orNull(form.notes);
  const newEndsOn = orNull(form.newEndsOn);
  return {
    ...(form.subject.trim() === annex.subject ? {} : { subject: form.subject.trim() }),
    ...(annex.pricesShown && notes !== annex.notes ? { notes } : {}),
    ...(form.effectiveFrom === annex.effectiveFrom ? {} : { effectiveFrom: form.effectiveFrom }),
    ...(newEndsOn === annex.newEndsOn ? {} : { newEndsOn }),
  };
};
