// The table on the screen: units and rows put in and taken out, two people's changes laid over each other,
// which areas a row covers, what each cell says, and what changed since the copy.
import { describe, expect, it } from 'vitest';
import { type MarketingPriceRow, type MarketingPrices } from '@ecms/contracts';
import { AREA, CURRENCY, PRICES, SERVICE_ID, ar, priceTable, priceWords } from '../screen-fixtures';
import {
  areaChain,
  coveredInside,
  heldOf,
  lineTexts,
  mergedPrices,
  newPriceKey,
  priceText,
  problemText,
  removedSince,
  routeText,
  rowTitle,
  samePrices,
  unitTexts,
  unpricedAreas,
  unsavedOf,
  was,
  withRow,
  withUnit,
  withoutRow,
  withoutUnit,
} from './price-table';

const WORDS = priceWords();
const { areas } = WORDS;
const [EGP, USD] = PRICES.units as [
  MarketingPrices['units'][number],
  MarketingPrices['units'][number],
];
const ROW = PRICES.rows[0] as MarketingPriceRow;
const LINE = ROW.lines[0] as MarketingPriceRow['lines'][number];

describe('what is unsaved', () => {
  const opened = priceTable();
  const typed = { opened, prices: withoutUnit(PRICES, 'usd') };

  it('is what was typed, while the table may still be written', () => {
    expect(unsavedOf(typed, opened)).toBe(typed);
    expect(heldOf(typed, opened)).toBe(typed);
    // Sent for approval meanwhile: the page reads the table as it is kept, not as it was typed over.
    expect(unsavedOf(typed, priceTable({ mayEdit: false, status: 'underApproval' }))).toBeNull();
  });

  it('is nothing once the prices are as they were, so newer ones reach the page', () => {
    const back = { opened, prices: PRICES };
    const newer = priceTable({ version: 6, rows: [] });
    expect(unsavedOf(back, newer)).toBeNull();
    expect(heldOf(back, newer)).toEqual({
      opened: newer,
      prices: { units: newer.units, rows: [] },
    });
    expect(unsavedOf(null, newer)).toBeNull();
  });
});

describe('units and rows', () => {
  it('go in at the end, replace the one with their key, and a unit goes with its prices', () => {
    const more = withUnit(PRICES, { ...EGP, key: 'new', name: 'مليون' });
    expect(more.units.map((unit) => unit.key)).toEqual(['egp', 'usd', 'new']);
    expect(withUnit(PRICES, { ...EGP, name: 'آخر' }).units[0]?.name).toBe('آخر');
    const less = withoutUnit(PRICES, 'usd');
    expect(less.units.map((unit) => unit.key)).toEqual(['egp']);
    expect(less.rows[0]?.lines.map((line) => line.unitKey)).toEqual(['egp']);
    expect(withRow(PRICES, { ...ROW, key: 'b' }).rows).toHaveLength(2);
    expect(withoutRow(PRICES, 'capital').rows).toEqual([]);
  });

  it('are the same whatever order their fields were written in', () => {
    const turned = Object.fromEntries(Object.entries(EGP).reverse()) as typeof EGP;
    expect(samePrices({ ...PRICES, units: [turned, USD] }, PRICES)).toBe(true);
    expect(samePrices(withoutUnit(PRICES, 'usd'), PRICES)).toBe(false);
  });

  it('have a key nobody else makes, that the contract takes', () => {
    const keys = Array.from({ length: 50 }, newPriceKey);
    expect(new Set(keys).size).toBe(50);
    expect(keys.every((key) => /^[A-Za-z0-9_-]{1,40}$/u.test(key))).toBe(true);
  });
});

describe('two people’s changes', () => {
  it('stand together: what each added stays, and what either removed goes', () => {
    const mine = withRow(withUnit(PRICES, { ...EGP, name: 'اسمي' }), { ...ROW, key: 'mine' });
    const theirs = withRow(withoutUnit(PRICES, 'usd'), { ...ROW, key: 'theirs' });
    const both = mergedPrices(PRICES, mine, theirs);
    expect(both.units.map((unit) => unit.name)).toEqual(['اسمي']);
    expect(both.rows.map((row) => row.key)).toEqual(['capital', 'theirs', 'mine']);
    // A unit they removed leaves no price behind, in this reader's new row either.
    expect(both.rows.flatMap((row) => row.lines.map((line) => line.unitKey))).not.toContain('usd');
  });

  it('keep this reader’s own over the same row, and what this reader removed stays removed', () => {
    const mine = withRow(PRICES, { ...ROW, name: 'اسمي' });
    const theirs = withRow(PRICES, { ...ROW, name: 'اسمهم' });
    expect(mergedPrices(PRICES, mine, theirs).rows[0]?.name).toBe('اسمي');
    expect(mergedPrices(PRICES, withoutRow(PRICES, 'capital'), theirs).rows).toEqual([]);
    expect(mergedPrices(PRICES, PRICES, theirs)).toEqual(theirs);
  });
});

describe('areas', () => {
  it('are read as themselves, then as the areas around them', () => {
    expect(areaChain(AREA.pyramids, areas)).toEqual([AREA.pyramids, AREA.giza]);
    const ring = [
      { ...areas[0], id: 'a', insideAreaId: 'b' },
      { ...areas[0], id: 'b', insideAreaId: 'a' },
    ] as unknown as typeof areas;
    expect(areaChain('a', ring)).toEqual(['a', 'b']);
  });

  it('inside one a row names are covered by it, until a row names them', () => {
    expect(coveredInside(ROW, PRICES, areas).map((area) => area.id)).toEqual([AREA.pyramids]);
    const own = withRow(PRICES, {
      ...ROW,
      key: 'own',
      route: { fromAreaIds: [AREA.pyramids], toAreaIds: [AREA.cairo], bothWays: true },
    });
    expect(coveredInside(ROW, own, areas)).toEqual([]);
  });

  it('without a price are the ones no row pays for', () => {
    const ids = (prices: MarketingPrices): string[] =>
      unpricedAreas(prices, SERVICE_ID, areas).map((area) => area.id);
    expect(ids(PRICES)).toEqual([AREA.delta]);
    expect(ids(withRow(PRICES, { ...ROW, key: 'all', route: null }))).toEqual([]);
    expect(ids({ ...PRICES, rows: [{ ...ROW, lines: [] }] })).toHaveLength(4);
    // A row of cartons alone prices no money.
    const cartons = withUnit(PRICES, {
      key: 'box',
      name: 'كرتونة',
      measure: 'cartons',
      size: 1,
      roundUp: true,
    });
    const delta = {
      ...ROW,
      key: 'delta',
      route: { fromAreaIds: [AREA.delta], toAreaIds: [AREA.delta], bothWays: true },
      lines: [{ ...LINE, unitKey: 'box' }],
    };
    expect(ids(withRow(cartons, delta))).toEqual([AREA.delta]);
  });
});

describe('what the cells say', () => {
  it('money by its currency, the pound as money is written', () => {
    expect(priceText(2, CURRENCY.pound, WORDS)).toContain('ج.م');
    expect(priceText(2, CURRENCY.dollar, WORDS)).toContain('دولار');
    expect(priceText(2, 'gone', WORDS)).toContain(ar('marketing.prices.unknownCurrency'));
  });

  it('a route by its areas: inside them, between two groups, one way, everywhere', () => {
    expect(routeText(ROW.route, WORDS)).toBe('داخل القاهرة، الجيزة');
    const route = { fromAreaIds: [AREA.cairo], toAreaIds: [AREA.delta], bothWays: true };
    expect(routeText(route, WORDS)).toBe('بين (القاهرة) و(الدلتا)');
    expect(routeText({ ...route, bothWays: false }, WORDS)).toBe('من (القاهرة) إلى (الدلتا)');
    expect(routeText(null, WORDS)).toBe('كل المناطق');
    expect(rowTitle({ ...ROW, name: 'العاصمة' }, WORDS)).toBe('العاصمة');
  });

  it('a unit: what it counts, its size, whose money, and what a part of one is', () => {
    expect(unitTexts(EGP, WORDS)).toMatchObject({
      measure: 'القيمة',
      currencies: 'جنيه مصري',
      fraction: 'يُحسب وحدة كاملة',
    });
    expect(unitTexts(USD, WORDS).currencies).toBe('باقي العملات');
    const box = { key: 'b', name: 'س', measure: 'cartons' as const, size: 1, roundUp: true };
    expect(unitTexts(box, WORDS)).toEqual({
      measure: 'عدد الكراتين',
      size: 'كرتونة واحدة',
      currencies: '—',
      fraction: '—',
    });
  });

  it('a price: each unit, or a first block then each, and the least it counts', () => {
    expect(lineTexts(LINE, WORDS).minimum).toBe('الحد الأدنى 10 وحدات');
    const block = {
      ...LINE,
      charge: 'firstThenEach' as const,
      minimumUnits: 0,
      first: { units: 5, price: 100 },
    };
    expect(lineTexts(block, WORDS)).toMatchObject({ minimum: null });
    expect(lineTexts(block, WORDS).price).toMatch(/^أول 5 وحدات بمبلغ .*100.*، ثم .*2.* للوحدة$/u);
  });

  it('what changed since the copy, and what is gone', () => {
    expect([was('2', '3'), was('2', '2'), was('2', null)]).toEqual(['3', null, null]);
    const base = { ...PRICES, id: 'x', effectiveFrom: '2026-01-01' };
    expect(removedSince(base, withoutRow(withoutUnit(PRICES, 'usd'), 'capital'), WORDS)).toEqual({
      units: ['مئة دولار'],
      rows: ['داخل القاهرة، الجيزة'],
    });
    expect(removedSince(null, PRICES, WORDS)).toEqual({ units: [], rows: [] });
  });

  it('a problem names the rows and the units it is about', () => {
    const { services } = priceTable();
    const about = {
      rowKey: 'capital',
      unitKey: 'egp',
      otherRowKey: 'capital',
      otherUnitKey: 'usd',
      serviceId: null,
    };
    const text = problemText({ problem: 'linesMeet', ...about }, PRICES, services, WORDS);
    expect(text).toContain('«ألف جنيه» و«مئة دولار»');
    expect(text).toContain('«داخل القاهرة، الجيزة» المال نفسه مرتين');
    expect(
      problemText(
        { ...about, problem: 'serviceUnpriced', serviceId: SERVICE_ID },
        PRICES,
        services,
        WORDS,
      ),
    ).toContain('نقل أموال');
  });

  it('says a row’s service left the contract, which has no name for it any more', () => {
    const text = problemText(
      { problem: 'serviceNotPriced', rowKey: 'capital', serviceId: 'gone' } as Parameters<
        typeof problemText
      >[0],
      PRICES,
      priceTable().services,
      WORDS,
    );
    expect(text).toBe(ar('marketing.prices.problems.serviceGone', { row: 'داخل القاهرة، الجيزة' }));
    expect(text).not.toContain('—»');
  });
});
