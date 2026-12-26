// «جرّب السعر»: the boxes handed to the rule itself, and each charge's working in words whose figures make
// its amount. The rule's own cases are held where it is (`packages/contracts`).
import { describe, expect, it } from 'vitest';
import { type MarketingCharged } from '@ecms/contracts';
import { AREA, CURRENCY, PRICES, priceWords } from '../screen-fixtures';
import {
  EMPTY_TRIAL,
  cartonsWrong,
  chargeText,
  rateWrong,
  ratedCurrencies,
  tryPrice,
} from './price-trial';

const WORDS = priceWords();
const inside = { ...EMPTY_TRIAL, fromAreaId: AREA.cairo, toAreaId: AREA.pyramids };

describe('a trial', () => {
  it('takes no cartons or a whole number of them, and says so of anything else', () => {
    expect(['', '0', '12', '1.5'].map(cartonsWrong)).toEqual([false, false, false, true]);
  });

  it('answers nothing until both ends are chosen and something is carried', () => {
    expect(tryPrice(EMPTY_TRIAL, PRICES, WORDS)).toBeNull();
    expect(tryPrice(inside, PRICES, WORDS)).toBeNull();
    expect(tryPrice({ ...inside, pounds: '1' }, PRICES, { ...WORDS, currencies: null })).toBeNull();
  });

  it('prices an area by the one around it, and counts a part of a unit whole', () => {
    // 25,500 pounds are 26 units at 2 each.
    expect(tryPrice({ ...inside, pounds: '25500' }, PRICES, WORDS)).toMatchObject({
      outcome: 'priced',
      totalPounds: 52,
      charges: [{ rowKey: 'capital', unitKey: 'egp', billedUnits: 26, pounds: 52 }],
    });
  });

  it('needs a rate for a price in another currency, and is priced once it is typed', () => {
    const dollars = { ...inside, foreignId: CURRENCY.dollar, foreign: '1000' };
    expect(tryPrice(dollars, PRICES, WORDS)).toMatchObject({
      outcome: 'unpriced',
      reason: 'noRate',
      currencyIds: [CURRENCY.dollar],
    });
    // Ten units at half a dollar, at fifty pounds a dollar.
    expect(
      tryPrice({ ...dollars, rates: { [CURRENCY.dollar]: '50' } }, PRICES, WORDS),
    ).toMatchObject({ outcome: 'priced', totalPounds: 250 });
    expect(rateWrong('0')).toBe(true);
    expect(rateWrong('')).toBe(false);
  });

  it('asks a rate for the currencies the table names and the one tried', () => {
    const { currencies } = WORDS;
    expect(ratedCurrencies(PRICES, EMPTY_TRIAL, currencies ?? []).map(({ id }) => id)).toEqual([
      CURRENCY.dollar,
    ]);
    expect(ratedCurrencies({ units: [], rows: [] }, EMPTY_TRIAL, currencies ?? [])).toEqual([]);
  });

  it('says there is no price between areas no row covers', () => {
    expect(
      tryPrice({ ...inside, toAreaId: AREA.delta, pounds: '1000' }, PRICES, WORDS),
    ).toMatchObject({ outcome: 'unpriced', reason: 'noRoute' });
  });
});

describe('a charge’s working', () => {
  const chargesOf = (form: typeof inside): MarketingCharged[] => {
    const answer = tryPrice(form, PRICES, WORDS);
    return answer?.outcome === 'priced' ? answer.charges : [];
  };
  const working = (form: typeof inside): { name: string; working: string }[] =>
    chargesOf(form).map((charge) => chargeText(charge, PRICES, WORDS));

  it('shows the units and the price that make it, and the minimum where that is what counts', () => {
    expect(working({ ...inside, pounds: '25500' })[0]?.name).toBe('ألف جنيه');
    expect(working({ ...inside, pounds: '25500' })[0]?.working).toMatch(/^عدد الوحدات 26 × /u);
    expect(working({ ...inside, pounds: '3000' })[0]?.working).toMatch(
      /^عدد الوحدات 3، وتُحسب بالحد الأدنى 10 × /u,
    );
  });

  it('shows the rate it was turned to pounds at', () => {
    const [charge] = working({
      ...inside,
      foreignId: CURRENCY.dollar,
      foreign: '1000',
      rates: { [CURRENCY.dollar]: '50' },
    });
    expect(charge?.working).toContain('× 50 (سعر شراء دولار)');
  });
});
