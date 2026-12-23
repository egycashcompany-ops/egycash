// What a tile says of a figure. The promises: a hidden or unread figure never shows a number; a
// share says what it is out of; a count's limit is one branch's and is not held against the sum.
import { describe, expect, it } from 'vitest';
import { translate } from '../../../platform/localization/i18n';
import { companyOf, figureOfBranches } from './figure-fixture';
import {
  alertText,
  branchNamer,
  filedUnder,
  figureView,
  unplacedIn,
  valueIn,
  type Translate,
} from './figure-view';

const t: Translate = (key, params) => translate('en', key, params);
const nameOf = (branchId: string | null): string | null => (branchId === 'cairo' ? 'Cairo' : null);
const AT = { branchId: '', period: 'day', runningHour: null, nameOf } as const;

const shipments = figureOfBranches(
  'shipmentsDelivered',
  [
    { branchId: 'cairo', value: 40, of: 43 },
    { branchId: 'tanta', value: 5, of: 14 },
    { branchId: null, value: 1, of: 3 },
  ],
  {
    previous: {
      total: { value: 48, of: 50 },
      byBranch: [{ branchId: 'cairo', value: 44, of: 45 }],
    },
  },
);

describe('figureView', () => {
  it('says a counted share as its count, what it is out of, and what it was before', () => {
    expect(figureView(t, 'en', shipments, AT)).toEqual({
      value: '46',
      caption: 'of 60 · Yesterday: 48',
      level: 'ok',
    });
  });

  it('reads one branch where one is chosen', () => {
    const view = figureView(t, 'en', shipments, { ...AT, branchId: 'tanta' });
    expect(view.value).toBe('5');
    expect(view.level).toBe('critical');
  });

  it('shows no number for a figure hidden from the reader, or not read', () => {
    for (const state of ['hidden', 'unavailable'] as const) {
      const view = figureView(t, 'en', { ...shipments, state }, AT);
      expect(view.value).toBeUndefined();
      expect(view.level).toBeNull();
      expect(view.caption).toBe(translate('en', `executive.figure.${state}`));
    }
  });

  it('holds a count to one branch’s limit, never the branches added up', () => {
    const licences = figureOfBranches('vehicleLicencesDue', [
      { branchId: 'cairo', value: 2, of: null },
      { branchId: 'tanta', value: 2, of: null },
    ]);
    expect(figureView(t, 'en', licences, AT)).toMatchObject({ value: '4', level: null });
    expect(figureView(t, 'en', licences, { ...AT, branchId: 'tanta' }).level).toBe('ok');
  });

  it('says a whole-company figure is that, on a branch’s page', () => {
    const gold = figureOfBranches('goldHeld', null, { total: { value: 14_000, of: null } });
    const view = figureView(t, 'en', gold, { ...AT, branchId: 'tanta' });
    expect(view.value).toBe('14 kg');
    expect(view.caption).toContain('The whole company');
  });

  it('says whom a branch’s work is counted with, and never a zero in its name', () => {
    const atm = figureOfBranches('atmReplenished', [{ branchId: 'cairo', value: 8, of: 9 }], {
      filedUnder: [{ branchId: 'tanta', into: 'cairo' }],
    });
    expect(figureView(t, 'en', atm, { ...AT, branchId: 'tanta' })).toEqual({
      caption: 'With Cairo',
      level: null,
    });
  });

  it('shows the largest currency held and names the others beside it', () => {
    const vault = figureOfBranches('vaultHeld', null, {
      money: [
        { currency: 'EGP', amount: 1_500_000 },
        { currency: 'USD', amount: 2_000 },
      ],
    });
    const view = figureView(t, 'en', vault, AT);
    expect(view.value).toContain('1,500,000');
    expect(view.caption).toContain('EGP');
    expect(view.caption).toMatch(/USD: 2,000/);
  });

  it('has a line under an empty vault', () => {
    expect(figureView(t, 'en', figureOfBranches('vaultHeld', null), AT).caption).toBe('Right now');
  });
});

describe('a branch’s own row', () => {
  it('is a zero where the figure is split and has nothing for it, and null where it is not split', () => {
    expect(valueIn(shipments, 'cairo')).toMatchObject({ value: 40, of: 43 });
    expect(valueIn(figureOfBranches('goldHeld', null), 'cairo')).toBeNull();
  });

  it('tells what no branch holds, and nothing where that is nothing', () => {
    expect(unplacedIn(shipments)).toMatchObject({ value: 1, of: 3 });
    expect(
      unplacedIn(figureOfBranches('accidents', [{ branchId: null, value: 0, of: null }])),
    ).toBeNull();
  });

  it('names the branch another one’s work is counted under', () => {
    const filed = { ...shipments, filedUnder: [{ branchId: 'tanta', into: 'cairo' }] };
    expect(filedUnder(filed, 'tanta')).toBe('cairo');
    expect(filedUnder(filed, 'cairo')).toBeNull();
  });
});

describe('alertText', () => {
  it('says what is left of a share, and names the branch unless told not to', () => {
    const alert = { figure: 'shipmentsDelivered', value: { value: 5, of: 14 } } as const;
    expect(alertText(t, 'en', alert, 'Tanta')).toBe('Tanta: shipments not delivered: 9 of 14');
    expect(alertText(t, 'en', alert, null)).toBe('shipments not delivered: 9 of 14');
  });
});

describe('branchNamer', () => {
  it('knows the branches it was given and no other', () => {
    const nameOf = branchNamer(companyOf([]), 'ar');
    expect(nameOf('tanta')).toBe('طنطا');
    expect(nameOf('gone')).toBeNull();
    expect(nameOf(null)).toBeNull();
  });
});
