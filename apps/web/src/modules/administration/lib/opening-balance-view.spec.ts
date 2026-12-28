// How the opening balances' screens read one (P5 plan §6.6, §9.4), proven by its rules: the acts drawn
// here, as the server listed them; and what the lines hold, unit by unit, for whoever posts to check.
import { describe, expect, it } from 'vitest';
import { ADMINISTRATION_OPENING_BALANCE_ACTIONS } from '@ecms/contracts';
import { act } from '../purchase-request-fixtures';
import { openingCancelled, openingDraft, openingLine, openingPosted } from '../stock-fixtures';
import { openingBalanceActs, quantitiesByUnit } from './opening-balance-view';

const OPEN = 'administrationStock.openBalance';

describe('the record’s buttons', () => {
  it('are the listed acts in the contracts’ order, a held one with its reason', () => {
    const held = act('post', OPEN, 'separationOfDuties');
    const listed = [act('cancel', OPEN), held, act('edit', OPEN)];
    const acts = openingBalanceActs(openingDraft({ availableActions: listed }));
    expect(acts.map(({ key }) => key)).toEqual([...ADMINISTRATION_OPENING_BALANCE_ACTIONS]);
    expect(acts[1]).toEqual(held);
  });

  it('leave out an act this page has no button for, and are none once the opening ended', () => {
    const unknown = openingDraft({ availableActions: [act('reopen', OPEN), act('post', OPEN)] });
    expect(openingBalanceActs(unknown).map(({ key }) => key)).toEqual(['post']);
    expect(openingBalanceActs(openingPosted())).toEqual([]);
    expect(openingBalanceActs(openingCancelled())).toEqual([]);
  });
});

describe('the quantities by unit', () => {
  const ream = { ar: 'رزمة', en: 'Ream' };
  const box = { ar: 'علبة', en: 'Box' };

  it('are summed unit by unit, each where its first line stands, and never across units', () => {
    expect(
      quantitiesByUnit([
        openingLine({ unitId: 'u-box', unitName: box, qty: 12 }),
        openingLine({ unitId: 'u-ream', unitName: ream, qty: 40 }),
        openingLine({ unitId: 'u-box', unitName: box, qty: 3 }),
      ]),
    ).toEqual([
      { unitId: 'u-box', unitName: box, qty: 15 },
      { unitId: 'u-ream', unitName: ream, qty: 40 },
    ]);
    expect(quantitiesByUnit([])).toEqual([]);
  });

  it('tell two units apart by the unit, not by its name, and keep one that has no name', () => {
    expect(
      quantitiesByUnit([
        openingLine({ unitId: 'u-1', unitName: box, qty: 1 }),
        openingLine({ unitId: 'u-2', unitName: box, qty: 2 }),
        openingLine({ unitId: 'u-3', unitName: null, qty: 4 }),
      ]).map(({ unitId, qty }) => [unitId, qty]),
    ).toEqual([
      ['u-1', 1],
      ['u-2', 2],
      ['u-3', 4],
    ]);
  });
});
