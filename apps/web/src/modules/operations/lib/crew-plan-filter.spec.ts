// «لوحة التشغيلة»'s three new filters (Round 24): «انه يقدر يفلتر ب كود عربيه و كمان ادخل اسم قائد او
// اخصائى او الكود بتاع اى حد فيهم وكمان افلتر ب الاتجاه».
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { translate } from '../../../platform/localization/i18n';
import {
  EMPTY_ROW_FILTER,
  NO_DIRECTION,
  NO_VAN,
  directionFilterOptions,
  directionParts,
  hidesAnyOf,
  isRowFiltering,
  matchesPerson,
  matchesRowFilter,
  vanFilterOptions,
  type PlanRowFilter,
} from './crew-plan-filter';
import { loadStandingIntoPlan, vehiclelessRow, type PlanRow } from './crew-plan';

const read = (rel: string): string =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

const row = (key: string, over: Partial<PlanRow> = {}): PlanRow => ({
  ...vehiclelessRow(0),
  key,
  ...over,
});
const van = (code: string, over: Partial<PlanRow> = {}): PlanRow =>
  row(`van:v-${code}`, { vehicleId: `v-${code}`, vehicleCode: code, onRoster: true, ...over });

const PEOPLE: Record<string, { fullNameAr: string; code: string }> = {
  a: { fullNameAr: 'أحمد سمير', code: '1203' },
  b: { fullNameAr: 'محمود علي', code: '88' },
  c: { fullNameAr: 'هشام يوسف', code: '450' },
};
const memberOf = (employeeId: string) => PEOPLE[employeeId];
const AREAS = ['المعادي', 'حلوان', 'مدينة نصر', 'شبرا/الخيمة'];

const ROWS = [
  van('150', {
    slots: { captain: ['a'], specialist1: ['b'], specialist2: [] },
    direction: 'المعادي - حلوان',
  }),
  van('9', {
    slots: { captain: [], specialist1: [], specialist2: ['c'] },
    direction: 'شبرا/الخيمة',
  }),
  van('24', { direction: null }),
  row('loose:x', {
    slots: { captain: ['c'], specialist1: [], specialist2: [] },
    direction: 'مدينة نصر',
  }),
];

const shown = (filter: Partial<PlanRowFilter>): string[] =>
  ROWS.filter((one) =>
    matchesRowFilter(one, { ...EMPTY_ROW_FILTER, ...filter }, { memberOf, areaNames: AREAS }),
  ).map((one) => one.key);

describe('the van — by code, and «بدون سيارة»', () => {
  it('lists the board’s vans by code, numbers in number order', () => {
    expect(vanFilterOptions(ROWS).map((option) => option.label)).toEqual(['9', '24', '150']);
  });

  it('shows the vans picked (OR), and the rows without a van under «بدون سيارة»', () => {
    expect(shown({ vans: ['v-9', 'v-150'] })).toEqual(['van:v-150', 'van:v-9']);
    expect(shown({ vans: [NO_VAN] })).toEqual(['loose:x']);
    expect(shown({})).toHaveLength(ROWS.length);
  });
});

describe('the person — a captain’s or a specialist’s name or code', () => {
  it('finds a name folded as the pools fold it, and a code in either keyboard’s digits', () => {
    expect(shown({ person: 'احمد' })).toEqual(['van:v-150']);
    expect(shown({ person: 'محمود' })).toEqual(['van:v-150']);
    expect(shown({ person: '٤٥٠' })).toEqual(['van:v-9', 'loose:x']);
    expect(shown({ person: 'لا أحد' })).toEqual([]);
    // Somebody the roster no longer names is matched by nothing — never by an id.
    expect(
      matchesPerson(
        row('r', { slots: { captain: ['zz'], specialist1: [], specialist2: [] } }),
        'zz',
        memberOf,
      ),
    ).toBe(false);
  });

  // atm-crew-board.md §27 — «اسم الشهرة»: an ATM person's alone.
  it('finds a nickname, folded, for whoever carries one', () => {
    const led = row('r', { slots: { captain: ['a'], specialist1: [], specialist2: [] } });
    const called = (): { fullNameAr: string; code: string; nickname: string } => ({
      fullNameAr: 'أحمد سمير',
      code: '1203',
      nickname: 'أبو علي',
    });
    expect(matchesPerson(led, 'ابو على', called)).toBe(true);
    expect(matchesPerson(led, 'سمير', called)).toBe(true);
    expect(matchesPerson(led, 'ابو على', memberOf)).toBe(false);
  });
});

describe('the direction — each area a direction names, and «بدون اتجاه»', () => {
  it('splits a direction as the save does, but never an area whose name holds a separator', () => {
    expect(directionParts('المعادي - حلوان', AREAS).map((part) => part.label)).toEqual([
      'المعادي',
      'حلوان',
    ]);
    expect(directionParts('شبرا/الخيمة', AREAS).map((part) => part.label)).toEqual(['شبرا/الخيمة']);
    expect(directionParts(null, AREAS)).toEqual([]);
    expect(directionFilterOptions(ROWS, AREAS).map((option) => option.label)).toEqual([
      'المعادي',
      'حلوان',
      'شبرا/الخيمة',
      'مدينة نصر',
    ]);
  });

  it('a row of two areas is found under each; «بدون اتجاه» finds the rows with none', () => {
    const helwan = directionParts('حلوان', AREAS)[0]?.value as string;
    expect(shown({ directions: [helwan] })).toEqual(['van:v-150']);
    expect(shown({ directions: [NO_DIRECTION] })).toEqual(['van:v-24']);
  });

  it('Round 28 — a direction typed by hand is offered and found by its own words, no crash', () => {
    // «عاوز الاتجاه اقدر اكتبه بايدى لو مش موجود فى الليست»: the save keeps such a text as typed.
    const rows = [
      ...ROWS,
      van('31', { direction: 'طريق السويس' }),
      van('32', { direction: 'المعادي - طريق السويس' }),
    ];
    const labels = directionFilterOptions(rows, AREAS).map((option) => option.label);
    expect(labels).toEqual(expect.arrayContaining(['طريق السويس', 'المعادي']));
    // Each area once: the free text and the area beside it are two entries, never doubled.
    expect(labels.filter((label) => label === 'طريق السويس')).toHaveLength(1);
    const suez = directionParts('طريق السويس', AREAS)[0]?.value as string;
    const maadi = directionParts('المعادي', AREAS)[0]?.value as string;
    const found = (directions: string[]) =>
      rows
        .filter((one) =>
          matchesRowFilter(
            one,
            { ...EMPTY_ROW_FILTER, directions },
            { memberOf, areaNames: AREAS },
          ),
        )
        .map((one) => one.key);
    expect(found([suez])).toEqual(['van:v-31', 'van:v-32']);
    // The area it names beside its own words still finds it.
    expect(found([maadi])).toEqual(['van:v-150', 'van:v-32']);
  });
});

describe('AND-ed, view only', () => {
  it('a row is shown when it passes every filter set', () => {
    const maadi = directionParts('المعادي', AREAS)[0]?.value as string;
    expect(shown({ vans: ['v-150', NO_VAN], person: 'هشام' })).toEqual(['loose:x']);
    expect(shown({ vans: ['v-150'], directions: [maadi], person: '1203' })).toEqual(['van:v-150']);
    expect(shown({ vans: ['v-150'], person: 'هشام' })).toEqual([]);
    expect(isRowFiltering(EMPTY_ROW_FILTER)).toBe(false);
    expect(isRowFiltering({ ...EMPTY_ROW_FILTER, person: '  ' })).toBe(false);
    expect(isRowFiltering({ ...EMPTY_ROW_FILTER, vans: [NO_VAN] })).toBe(true);
  });

  it('the page: between the day and the type, in that order — filtering the table only, the chips the whole day', () => {
    const page = read('../pages/CrewBoardPage.tsx');
    const bar = page.slice(page.indexOf('data-crew-plan-bar="true"'));
    const at = (needle: string): number => bar.indexOf(needle);
    expect(at('<DayBox')).toBeLessThan(at("t('operations.crewPlan.filter.van')"));
    expect(at("t('operations.crewPlan.filter.van')")).toBeLessThan(
      at("t('operations.crewPlan.filter.person')"),
    );
    expect(at("t('operations.crewPlan.filter.person')")).toBeLessThan(
      at("t('operations.crewPlan.filter.direction')"),
    );
    expect(at("t('operations.crewPlan.filter.direction')")).toBeLessThan(
      at("t('operations.crewPlan.typeAll')"),
    );
    // The save is built from every row, the table from the filtered ones; the strip from every row.
    expect(page).toContain('const changes = planChanges(rows, serverRows);');
    expect(page).toContain('rows={shown as PlanRow[]}');
    expect(page).toContain('const strip = shiftTypeStrip(shiftTypes, rows);');
    expect(translate('ar', 'operations.crewPlan.filter.shown', { shown: '٥', total: '٤٨' })).toBe(
      'المعروض ٥ من ٤٨',
    );
    expect(translate('ar', 'operations.crewPlan.countsHint')).toContain('كل صفوف اليوم');
  });
});

// Round 28b critic — once a filled van takes its standing «الاتجاه», «بدون اتجاه» hid it at the press:
// «حفظ (N)» counted changes the planner could not see, though the toggle asks him to review them.
describe('the standing crew’s load is shown — the filters go when they would hide it', () => {
  const AREAS_HERE = ['المعادي', 'حلوان'];
  const noDirection: PlanRowFilter = { ...EMPTY_ROW_FILTER, directions: [NO_DIRECTION] };
  const isShownBy =
    (filter: PlanRowFilter) =>
    (candidate: PlanRow): boolean =>
      matchesRowFilter(candidate, filter, { memberOf: () => undefined, areaNames: AREAS_HERE });
  const board = [van('1'), van('2'), van('3', { direction: 'حلوان' })];
  const load = loadStandingIntoPlan(
    board,
    [
      {
        vehicleId: 'v-1',
        captainEmployeeIds: ['a'],
        specialist1EmployeeIds: [],
        specialist2EmployeeIds: [],
        direction: 'المعادي',
      },
      {
        vehicleId: 'v-2',
        captainEmployeeIds: ['b'],
        specialist1EmployeeIds: [],
        specialist2EmployeeIds: [],
        direction: null,
      },
    ],
    AREAS_HERE,
  );

  it('says when a filter hides a row the load filled — «بدون اتجاه» and the van that took one', () => {
    expect(load.filledKeys).toEqual(['van:v-1', 'van:v-2']);
    expect(load.rows.filter(isShownBy(noDirection)).map((r) => r.key)).toEqual(['van:v-2']);
    expect(hidesAnyOf(load.rows, load.filledKeys, isShownBy(noDirection))).toBe(true);
    expect(hidesAnyOf(load.rows, load.filledKeys, isShownBy(EMPTY_ROW_FILTER))).toBe(false);
  });

  it('a row it did not fill, hidden, keeps the filters', () => {
    // Van 3 holds its own «حلوان»: hidden by «بدون اتجاه», but not the load's — van 2 is shown.
    expect(hidesAnyOf(load.rows, ['van:v-2'], isShownBy(noDirection))).toBe(false);
    expect(hidesAnyOf(load.rows, [], isShownBy(noDirection))).toBe(false);
  });
});
