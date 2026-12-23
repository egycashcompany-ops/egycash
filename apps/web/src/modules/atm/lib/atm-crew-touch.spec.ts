// The rules of the ATM crew screens' phone and tablet view (docs/12-planning/atm-crew-board.md §23).
// Every id, name and line below is invented.
import { describe, expect, it } from 'vitest';
import { type AtmCrewSectorDto } from '@ecms/contracts';
import { ROSTER_BREAKPOINTS } from '../../fleet/lib/roster-layout';
import { type CrewSlot } from '../../operations/lib/crew-plan';
import { type AtmPlanRow, vehiclelessAtmRow } from './atm-crew-plan';
import {
  ATM_CREW_TABLE_FROM,
  TOUCH_TIMES,
  atmMissing,
  matchesTouchSearch,
  seatAtm,
  touchLineGroups,
  withoutSeated,
} from './atm-crew-touch';

const row = (
  n: number,
  people: Partial<Record<CrewSlot, string>> = {},
  over: Partial<AtmPlanRow> = {},
): AtmPlanRow => ({
  ...vehiclelessAtmRow(n),
  slots: {
    captain: people.captain === undefined ? [] : [people.captain],
    specialist1: people.specialist1 === undefined ? [] : [people.specialist1],
    specialist2: people.specialist2 === undefined ? [] : [people.specialist2],
  },
  ...over,
});
const seats = (rows: readonly AtmPlanRow[]): (string | null)[][] =>
  rows.map(({ slots }) =>
    [slots.captain, slots.specialist1, slots.specialist2].map((s) => s[0] ?? null),
  );

const line = (id: string, name: string, isActive = true) => ({
  id,
  name,
  isActive,
  formerKeys: [],
});
const sector = (
  id: string,
  name: string,
  lines: ReturnType<typeof line>[],
  isActive = true,
): AtmCrewSectorDto => ({ id, name, nameEn: null, isActive, lines }) as unknown as AtmCrewSectorDto;

it('the table begins at 1280px, where Fleet’s boards change', () => {
  expect(ATM_CREW_TABLE_FROM).toBe(1280);
  expect(ATM_CREW_TABLE_FROM).toBe(ROSTER_BREAKPOINTS.desktop);
});

describe('one search box', () => {
  it('finds the van, the line or somebody, folded, and everything for a blank box', () => {
    const texts = ['ATM-T01', 'قطاع تجريبي', null, 'خط الأول', 'أحمد تجريبي'];
    for (const typed of ['t01', 'الاول', 'احمد', '', '  ']) {
      expect(matchesTouchSearch(texts, typed), typed).toBe(true);
    }
    expect(matchesTouchSearch(texts, 'محمود')).toBe(false);
  });
});

describe('what a card is short of', () => {
  it('nothing while nobody is on it, as the table’s ⚠', () => {
    expect(atmMissing(row(1), true)).toEqual([]);
  });

  it('its line where the branch has lines, its leader, one specialist or two', () => {
    expect(atmMissing(row(1, { captain: 'a' }), true)).toEqual(['line', 'specialists']);
    expect(atmMissing(row(1, { captain: 'a' }), false)).toEqual(['specialists']);
    expect(atmMissing(row(1, { specialist1: 'b' }, { direction: 'خط' }), true)).toEqual([
      'leader',
      'specialist',
    ]);
    expect(
      atmMissing(
        row(1, { captain: 'a', specialist1: 'b', specialist2: 'c' }, { direction: 'خط' }),
        true,
      ),
    ).toEqual([]);
  });
});

describe('a pick into a slot', () => {
  const rows = [
    row(1, { captain: 'a', specialist1: 'b' }),
    row(2, { captain: 'c' }),
    row(3, { captain: 'd' }, { shift: 'evening' }),
  ];
  const [first, second] = rows as [AtmPlanRow, AtmPlanRow];

  it('takes the place of whoever sits there, who goes back to the free', () => {
    expect(seats(seatAtm(rows, first.key, 'captain', 'z'))[0]).toEqual(['z', 'b', null]);
  });

  it('moves somebody off a row of the same shift, and leaves his seat of the other one', () => {
    expect(seats(seatAtm(rows, first.key, 'captain', 'c'))).toEqual([
      ['c', 'b', null],
      [null, null, null],
      ['d', null, null],
    ]);
    expect(seats(seatAtm(rows, second.key, 'captain', 'd'))).toEqual([
      ['a', 'b', null],
      ['d', null, null],
      ['d', null, null],
    ]);
  });

  it('leaves the seat somebody was picked up from, though its shift is another', () => {
    const [, , third] = rows as [AtmPlanRow, AtmPlanRow, AtmPlanRow];
    const from = { key: third.key, slot: 'captain' as const };
    expect(seats(seatAtm(rows, second.key, 'captain', 'd', from))).toEqual([
      ['a', 'b', null],
      ['d', null, null],
      [null, null, null],
    ]);
  });

  it('is judged with that seat empty; an empty one is the rows as they are', () => {
    expect(seats(withoutSeated(rows, first.key, 'captain'))[0]).toEqual([null, 'b', null]);
    expect(withoutSeated(rows, first.key, 'specialist2')).toBe(rows);
  });
});

describe('the lists', () => {
  it('the half hours run from the morning shift’s start round the day', () => {
    expect(TOUCH_TIMES).toHaveLength(48);
    expect(new Set(TOUCH_TIMES).size).toBe(48);
    expect([TOUCH_TIMES[0], TOUCH_TIMES[37], TOUCH_TIMES[38], TOUCH_TIMES[47]]).toEqual([
      '05:00',
      '23:30',
      '00:00',
      '04:30',
    ]);
  });

  it('the lines under their sectors: the active ones, and the row’s own sector though stopped', () => {
    const sectors = [
      sector('s1', 'شمال', [line('l1', 'خط أول'), line('l2', 'خط ثان', false)]),
      sector('s2', 'جنوب', []),
      sector('s3', 'قديم', [line('l3', 'خط أول قديم')], false),
    ];
    const names = (held: string | null, search: string): [string, string[]][] =>
      touchLineGroups(sectors, held, search).map((group) => [
        group.sector.id,
        group.lines.map((one) => one.id),
      ]);
    expect(names(null, '')).toEqual([
      ['s1', ['l1']],
      ['s2', []],
    ]);
    expect(names('s3', 'اول')).toEqual([
      ['s1', ['l1']],
      ['s3', ['l3']],
    ]);
    // A sector named in the search shows all of its lines.
    expect(names(null, 'شمال')).toEqual([['s1', ['l1']]]);
    expect(names(null, 'ثان')).toEqual([]);
  });
});
