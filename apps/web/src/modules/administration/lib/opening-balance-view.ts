// How the opening balances' screens read one (P5 plan §6.6, §9.4): pure, so a spec proves each rule
// without a browser, after `lib/stock-adjustment-view.ts`.
//
//   • THE ACTS COME FROM THE RECORD (design §13.4 rule 1): the edit's page, and the dialogs of the posting
//     and the cancel.
//   • QUANTITIES ARE SUMMED UNIT BY UNIT, for the poster to check against the counted sheet: boxes and
//     pieces never make one number. No cost is summed (OD-37 A).
import {
  ADMINISTRATION_OPENING_BALANCE_ACTIONS,
  type AdministrationAvailableActionDto,
  type AdministrationOpeningBalanceAction,
  type AdministrationOpeningBalanceDetailDto,
  type AdministrationOpeningBalanceLineDto,
} from '@ecms/contracts';

/** A listed act the record has a button for. */
export type OpeningBalanceAct = AdministrationAvailableActionDto & {
  key: AdministrationOpeningBalanceAction;
};

/** The record's buttons: what the server listed, in the contracts' order. */
export const openingBalanceActs = ({
  availableActions,
}: Pick<AdministrationOpeningBalanceDetailDto, 'availableActions'>): OpeningBalanceAct[] =>
  ADMINISTRATION_OPENING_BALANCE_ACTIONS.flatMap((key) =>
    availableActions.flatMap((act): OpeningBalanceAct[] =>
      act.key === key ? [{ ...act, key }] : [],
    ),
  );

/** What the lines hold in each unit they were counted in, a unit where its first line stands. */
export const quantitiesByUnit = (
  lines: readonly Pick<AdministrationOpeningBalanceLineDto, 'qty' | 'unitId' | 'unitName'>[],
): Pick<AdministrationOpeningBalanceLineDto, 'qty' | 'unitId' | 'unitName'>[] => {
  const units = new Map<string, Pick<AdministrationOpeningBalanceLineDto, 'qty' | 'unitName'>>();
  for (const { unitId, unitName, qty } of lines) {
    const before = units.get(unitId);
    units.set(unitId, { unitName, qty: (before?.qty ?? 0) + qty });
  }
  return [...units].map(([unitId, sum]) => ({ unitId, ...sum }));
};
